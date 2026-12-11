// drive-folders: lists Google Drive folders for the dashboard's "Browse Drive"
// dialog, through one Google service account that TWF's projects folder (or
// shared drive) is shared with. Staff never sign in to Google for this, so it
// works the same for Google and email+password users.
//
// POST with the caller's Supabase session (JWT verified). Only admins get an
// answer. Every folder or file must be the root or inside it, so browsing
// never leaves TWF's projects folder.
//
//   { parent?, images? }            list a folder (default DRIVE_ROOT_FOLDER_ID):
//     -> { folder: { id, name }, root, folders: [{ id, name }],
//          images?: [{ id, name, thumb }] }   thumb is a small data: URL
//   { parent?, files: true }        the same, plus the folder's other files (W-9s etc.)
//     -> { ..., files: [{ id, name, mimeType, modifiedTime }] }
//   { action: 'cover', projectId, fileId }
//     copies that Drive image into the project-covers bucket and sets
//     projects.cover_path / cover_drive_file_id  -> { cover_path }
//   { action: 'clear-cover', projectId }  removes the cover -> { cover_path: null }
//   { action: 'save-map', folderId, name, png }   png is base64; saves it in the
//     folder's "Maps" sub-folder (made if missing) -> { file: { id, name, url } }
//   { action: 'save-invoice', folderId, name, mimeType, data }   data is base64
//     (PDF, image, Word/Excel); saves it in the folder's "Invoices" sub-folder
//     (made if missing) -> { file: { id, name, url } }
//   { action: 'maps', folderId }   the Maps sub-folder and its newest images
//     -> { folder: { id, url } | null, files: [{ id, name, url, modified, thumb }] }
//
// Writing needs the service account to be a Contributor (or above) on the
// shared drive; with Viewer, save-map fails and everything else still works.
//   { action: 'add-public-images', projectId, fileIds: [...] }  (up to 20)
//     copies those Drive images into the project-images bucket and adds
//     project_public_images rows  -> { images: [rows], errors: [{ fileId, error }] }
//   { action: 'remove-public-image', imageId }  deletes the row and its copy -> {}
//
// Secrets (Supabase dashboard > Edge Functions > Secrets), see docs/drive-setup.md:
//   GOOGLE_SERVICE_ACCOUNT  the service account's whole JSON key file
//   DRIVE_ROOT_FOLDER_ID    folder (or shared drive) ID where browsing starts
// SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided
// automatically. The service role is used only for copying images in (and
// removing them), after the admin check.

import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const FOLDER = 'application/vnd.google-apps.folder'
const DRIVE = 'https://www.googleapis.com/drive/v3'
const ID = /^[A-Za-z0-9_-]{10,}$/

// ---- Google access token from the service account (cached while warm) ----

let cached: { token: string; expires: number } | null = null

const b64url = (data: ArrayBuffer | string) =>
  btoa(typeof data === 'string' ? data : String.fromCharCode(...new Uint8Array(data)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')

async function googleToken(): Promise<string> {
  if (cached && cached.expires > Date.now() + 60_000) return cached.token
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT')
  if (!raw) throw new Error('Drive browsing is not set up yet (GOOGLE_SERVICE_ACCOUNT secret missing).')
  const sa = JSON.parse(raw) as { client_email: string; private_key: string; token_uri?: string }

  const now = Math.floor(Date.now() / 1000)
  const tokenUri = sa.token_uri ?? 'https://oauth2.googleapis.com/token'
  const unsigned =
    b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) +
    '.' +
    b64url(
      JSON.stringify({
        iss: sa.client_email,
        scope: 'https://www.googleapis.com/auth/drive',
        aud: tokenUri,
        iat: now,
        exp: now + 3600,
      }),
    )
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))

  const r = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${b64url(sig)}`,
    }),
  })
  const body = await r.json()
  if (!r.ok) throw new Error(`Google sign-in for the service account failed: ${body.error_description ?? body.error}`)
  cached = { token: body.access_token, expires: Date.now() + Number(body.expires_in) * 1000 }
  return cached.token
}

async function drive(path: string, params: Record<string, string>) {
  const url = `${DRIVE}/${path}?${new URLSearchParams({ supportsAllDrives: 'true', ...params })}`
  const r = await fetch(url, { headers: { Authorization: `Bearer ${await googleToken()}` } })
  const body = await r.json()
  if (!r.ok) {
    const msg = body?.error?.message ?? r.statusText
    throw Object.assign(new Error(msg), { status: r.status })
  }
  return body
}

type DriveFile = { id: string; name: string; mimeType: string; parents?: string[]; thumbnailLink?: string; size?: string }

const getFile = (id: string): Promise<DriveFile> =>
  drive(`files/${id}`, { fields: 'id,name,mimeType,parents,thumbnailLink,size' })

const UUID = /^[0-9a-f-]{36}$/i
const COVER_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']

/** Fetches a Drive thumbnail at the given size (longest side), with the service account's token. */
async function thumbnail(link: string, size: number): Promise<{ bytes: Uint8Array; type: string } | null> {
  const r = await fetch(link.replace(/=s\d+$/, '') + `=s${size}`, {
    headers: { Authorization: `Bearer ${await googleToken()}` },
  })
  const type = (r.headers.get('content-type') ?? '').split(';')[0]
  if (!r.ok || !type.startsWith('image/')) return null
  return { bytes: new Uint8Array(await r.arrayBuffer()), type }
}

function dataUrl(bytes: Uint8Array, type: string) {
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:${type};base64,${btoa(bin)}`
}

async function listImages(parent: string) {
  const page = await drive('files', {
    q: `'${parent}' in parents and mimeType contains 'image/' and trashed = false`,
    fields: 'files(id,name,thumbnailLink)',
    orderBy: 'modifiedTime desc',
    pageSize: '60',
    includeItemsFromAllDrives: 'true',
  })
  const files = page.files as DriveFile[]
  const out: { id: string; name: string; thumb: string | null }[] = []
  for (let i = 0; i < files.length; i += 8) {
    out.push(
      ...(await Promise.all(
        files.slice(i, i + 8).map(async (f) => {
          const t = f.thumbnailLink ? await thumbnail(f.thumbnailLink, 320).catch(() => null) : null
          return { id: f.id, name: f.name, thumb: t ? dataUrl(t.bytes, t.type) : null }
        }),
      )),
    )
  }
  return out
}

/** A folder's files other than sub-folders (PDFs, images, docs), newest first. */
async function listFiles(parent: string) {
  const page = await drive('files', {
    q: `'${parent}' in parents and mimeType != '${FOLDER}' and trashed = false`,
    fields: 'files(id,name,mimeType,modifiedTime)',
    orderBy: 'modifiedTime desc',
    pageSize: '200',
    includeItemsFromAllDrives: 'true',
  })
  return (page.files as (DriveFile & { modifiedTime?: string })[]).map((f) => ({
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime ?? null,
  }))
}

const serviceClient = () =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

class UserError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

/**
 * Checks a Drive file is an image inside the root and gets a web copy of it:
 * a 1600px thumbnail is a web-friendly JPEG/PNG even for HEIC or huge camera
 * files; falls back to the original if Drive has no thumbnail.
 */
async function webImage(fileId: string, root: string): Promise<{ bytes: Uint8Array; type: string; ext: string }> {
  const file = await getFile(fileId)
  if (!file.mimeType.startsWith('image/')) throw new UserError('That file is not an image.', 400)
  if (!(await insideRoot(file, root))) throw new UserError("That image is outside TWF's projects folder.", 403)

  let img = file.thumbnailLink ? await thumbnail(file.thumbnailLink, 1600).catch(() => null) : null
  if (!img && COVER_TYPES.includes(file.mimeType) && Number(file.size ?? 0) < 10_000_000) {
    const r = await fetch(`${DRIVE}/files/${fileId}?alt=media&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${await googleToken()}` },
    })
    if (r.ok) img = { bytes: new Uint8Array(await r.arrayBuffer()), type: file.mimeType }
  }
  if (!img || !COVER_TYPES.includes(img.type)) {
    throw new UserError("Drive couldn't give a web image for that file. Try a JPEG or PNG.", 422)
  }
  return { ...img, ext: img.type.split('/')[1].replace('jpeg', 'jpg') }
}

async function drivePost(url: string, init: { body: BodyInit; contentType: string }) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await googleToken()}`, 'Content-Type': init.contentType },
    body: init.body,
  })
  const body = await r.json()
  if (!r.ok) throw Object.assign(new Error(body?.error?.message ?? r.statusText), { status: r.status })
  return body
}

/** A named sub-folder of a project folder (Maps, Invoices), if it is there. */
async function findSub(folderId: string, sub: string): Promise<string | undefined> {
  const found = await drive('files', {
    q: `'${folderId}' in parents and name = '${sub}' and mimeType = '${FOLDER}' and trashed = false`,
    fields: 'files(id)',
    includeItemsFromAllDrives: 'true',
  })
  return found.files[0]?.id
}

/** The project's Maps folder and its newest few images (for links on the Map tab). */
async function listMaps(folderId: string, root: string) {
  const folder = await getFile(folderId)
  if (folder.mimeType !== FOLDER || !(await insideRoot(folder, root))) return json({ folder: null, files: [] })
  const mapsId = await findSub(folderId, 'Maps')
  if (!mapsId) return json({ folder: null, files: [] })
  const page = await drive('files', {
    q: `'${mapsId}' in parents and mimeType contains 'image/' and trashed = false`,
    fields: 'files(id,name,webViewLink,createdTime,thumbnailLink)',
    orderBy: 'createdTime desc',
    pageSize: '6',
    includeItemsFromAllDrives: 'true',
  })
  type F = { id: string; name: string; webViewLink: string; createdTime: string; thumbnailLink?: string }
  const files = await Promise.all(
    (page.files as F[]).map(async (f) => {
      // A just-uploaded file may not have a thumbnail yet; the page shows its name instead.
      const t = f.thumbnailLink ? await thumbnail(f.thumbnailLink, 320).catch(() => null) : null
      return { id: f.id, name: f.name, url: f.webViewLink, modified: f.createdTime, thumb: t ? dataUrl(t.bytes, t.type) : null }
    }),
  )
  return json({ folder: { id: mapsId, url: `https://drive.google.com/drive/folders/${mapsId}` }, files })
}

/** Uploads a file into `<project folder>/<sub>`, making the sub-folder if it isn't there. */
async function saveToSub(folderId: string, sub: string, name: string, mimeType: string, b64: string, root: string) {
  const folder = await getFile(folderId)
  if (folder.mimeType !== FOLDER) return json({ error: "The project's Drive link isn't a folder." }, 400)
  if (!(await insideRoot(folder, root))) {
    return json({ error: "The project's Drive folder is outside TWF's projects folder, so nothing was saved there." }, 403)
  }

  let subId = await findSub(folderId, sub)
  if (!subId) {
    subId = (
      await drivePost(`${DRIVE}/files?supportsAllDrives=true&fields=id`, {
        contentType: 'application/json',
        body: JSON.stringify({ name: sub, mimeType: FOLDER, parents: [folderId] }),
      })
    ).id
  }

  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
  const boundary = 'twf' + crypto.randomUUID()
  const meta = JSON.stringify({ name, mimeType, parents: [subId] })
  const enc = new TextEncoder()
  const body = new Blob([
    enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`),
    enc.encode(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`),
    bytes,
    enc.encode(`\r\n--${boundary}--`),
  ])
  const file = await drivePost(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,webViewLink',
    { contentType: `multipart/related; boundary=${boundary}`, body },
  )
  return json({ file: { id: file.id, name: file.name, url: file.webViewLink } })
}

/** Invoice file types staff can attach (PDF, images, Word, Excel). */
const INVOICE_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/heic',
  'image/webp',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]

/** Copies a Drive image into the project-covers bucket and points the project at it. */
async function setCover(projectId: string, fileId: string | null, root: string) {
  const admin = serviceClient()
  const { data: project, error } = await admin.from('projects').select('id, cover_path').eq('id', projectId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!project) return json({ error: 'That project was not found.' }, 404)

  let path: string | null = null
  if (fileId) {
    const img = await webImage(fileId, root)
    path = `${projectId}/${fileId}-${Date.now()}.${img.ext}`
    const up = await admin.storage.from('project-covers').upload(path, img.bytes, { contentType: img.type })
    if (up.error) throw new Error(up.error.message)
  }

  const { error: updError } = await admin
    .from('projects')
    .update({ cover_path: path, cover_drive_file_id: fileId })
    .eq('id', projectId)
  if (updError) throw new Error(updError.message)
  if (project.cover_path) await admin.storage.from('project-covers').remove([project.cover_path])
  return json({ cover_path: path })
}

/** Copies Drive images into the project-images bucket as the project's public photos. */
async function addPublicImages(projectId: string, fileIds: string[], root: string) {
  const admin = serviceClient()
  const { data: project, error } = await admin.from('projects').select('id').eq('id', projectId).maybeSingle()
  if (error) throw new Error(error.message)
  if (!project) return json({ error: 'That project was not found.' }, 404)

  const { data: existing, error: exError } = await admin
    .from('project_public_images')
    .select('drive_file_id, sort_order')
    .eq('project_id', projectId)
  if (exError) throw new Error(exError.message)
  const have = new Set(existing.map((r) => r.drive_file_id))
  let order = existing.reduce((m, r) => Math.max(m, r.sort_order), 0)

  const images: unknown[] = []
  const errors: { fileId: string; error: string }[] = []
  for (const fileId of fileIds) {
    if (have.has(fileId)) continue // already picked
    try {
      const img = await webImage(fileId, root)
      const path = `${projectId}/${fileId}-${Date.now()}.${img.ext}`
      const up = await admin.storage.from('project-images').upload(path, img.bytes, { contentType: img.type })
      if (up.error) throw new Error(up.error.message)
      const { data: row, error: insError } = await admin
        .from('project_public_images')
        .insert({ project_id: projectId, path, drive_file_id: fileId, sort_order: ++order })
        .select()
        .single()
      if (insError) {
        await admin.storage.from('project-images').remove([path])
        throw new Error(insError.message)
      }
      images.push(row)
      have.add(fileId)
    } catch (e) {
      const status = (e as { status?: number }).status
      errors.push({
        fileId,
        error: status === 404 ? "Drive can't find that image." : e instanceof Error ? e.message : String(e),
      })
    }
  }
  return json({ images, errors })
}

async function removePublicImage(imageId: string) {
  const admin = serviceClient()
  const { data: row, error } = await admin.from('project_public_images').delete().eq('id', imageId).select('path').maybeSingle()
  if (error) throw new Error(error.message)
  if (row) await admin.storage.from('project-images').remove([row.path])
  return json({})
}

/** True if `id` is the root or one of its descendants (walks up at most 20 levels). */
async function insideRoot(file: DriveFile, root: string): Promise<boolean> {
  let f = file
  for (let i = 0; i < 20; i++) {
    if (f.id === root) return true
    const up = f.parents?.[0]
    if (!up) return false
    if (up === root) return true
    f = await getFile(up)
  }
  return false
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  // Admins only (the same rule the projects table uses).
  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: isAdmin, error: roleError } = await userClient.rpc('is_admin')
  if (roleError || !isAdmin) return json({ error: 'Only admins can browse Drive.' }, 403)

  const root = Deno.env.get('DRIVE_ROOT_FOLDER_ID')?.trim()
  if (!root) return json({ error: 'Drive browsing is not set up yet (DRIVE_ROOT_FOLDER_ID secret missing).' }, 500)

  let body: Record<string, unknown> = {}
  try {
    body = (await req.json()) ?? {}
  } catch {
    /* empty body: list the root */
  }

  if (body.action === 'add-public-images' || body.action === 'remove-public-image') {
    try {
      if (body.action === 'remove-public-image') {
        const imageId = String(body.imageId ?? '')
        if (!UUID.test(imageId)) return json({ error: 'Bad image ID.' }, 400)
        return await removePublicImage(imageId)
      }
      const projectId = String(body.projectId ?? '')
      const fileIds = Array.isArray(body.fileIds) ? body.fileIds.map(String) : []
      if (!UUID.test(projectId)) return json({ error: 'Bad project ID.' }, 400)
      if (fileIds.length === 0 || fileIds.length > 20 || !fileIds.every((f) => ID.test(f))) {
        return json({ error: 'Pick between 1 and 20 images at a time.' }, 400)
      }
      return await addPublicImages(projectId, fileIds, root)
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  }

  if (body.action === 'cover' || body.action === 'clear-cover') {
    const projectId = String(body.projectId ?? '')
    const fileId = body.action === 'cover' ? String(body.fileId ?? '') : null
    if (!UUID.test(projectId)) return json({ error: 'Bad project ID.' }, 400)
    if (fileId !== null && !ID.test(fileId)) return json({ error: 'Bad file ID.' }, 400)
    try {
      return await setCover(projectId, fileId, root)
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, e.status)
      const status = (e as { status?: number }).status
      if (status === 404) return json({ error: "Drive can't find that image. Check it is shared with the service account." }, 404)
      return json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  }

  if (body.action === 'maps') {
    const folderId = String(body.folderId ?? '')
    if (!ID.test(folderId)) return json({ error: 'Bad folder ID.' }, 400)
    try {
      return await listMaps(folderId, root)
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  }

  if (body.action === 'save-map' || body.action === 'save-invoice') {
    const invoice = body.action === 'save-invoice'
    const folderId = String(body.folderId ?? '')
    const name = String(body.name ?? '').replace(/[\\/:*?"<>|\n\r]/g, '-').slice(0, 160)
    const data = String((invoice ? body.data : body.png) ?? '')
    const mimeType = invoice ? String(body.mimeType ?? '') : 'image/png'
    if (!ID.test(folderId)) return json({ error: 'Bad folder ID.' }, 400)
    if (!data || !name || (!invoice && !name.endsWith('.png'))) return json({ error: 'Missing file.' }, 400)
    if (invoice && !INVOICE_TYPES.includes(mimeType)) return json({ error: 'Attach a PDF, a photo, or a Word or Excel file.' }, 415)
    if (data.length > 20_000_000) return json({ error: 'That file is too large to save to Drive (15 MB at most).' }, 413)
    try {
      return await saveToSub(folderId, invoice ? 'Invoices' : 'Maps', name, mimeType, data, root)
    } catch (e) {
      const status = (e as { status?: number }).status
      if (status === 403) {
        return json({ error: "The service account can't add files to TWF's Drive yet. Give it Contributor access on the shared drive." }, 403)
      }
      if (status === 404) return json({ error: "Drive can't find the project's folder." }, 404)
      return json({ error: e instanceof Error ? e.message : String(e) }, 502)
    }
  }

  const parent = body.parent != null ? String(body.parent) : root
  if (!ID.test(parent)) return json({ error: 'Bad folder ID.' }, 400)

  try {
    const folder = await getFile(parent)
    if (parent === root) {
      // A shared drive's root folder is just called "Drive"; show the drive's name.
      try {
        folder.name = (await drive(`drives/${root}`, { fields: 'name' })).name
      } catch {
        /* a normal folder, not a shared drive */
      }
    }
    if (folder.mimeType !== FOLDER) return json({ error: 'That is not a folder.' }, 400)
    if (parent !== root && !(await insideRoot(folder, root))) {
      return json({ error: "That folder is outside TWF's projects folder." }, 403)
    }

    const folders: { id: string; name: string }[] = []
    let pageToken = ''
    do {
      const page = await drive('files', {
        q: `'${parent}' in parents and mimeType = '${FOLDER}' and trashed = false`,
        fields: 'nextPageToken, files(id,name)',
        orderBy: 'name_natural',
        pageSize: '1000',
        includeItemsFromAllDrives: 'true',
        ...(pageToken ? { pageToken } : {}),
      })
      folders.push(...page.files)
      pageToken = page.nextPageToken ?? ''
    } while (pageToken && folders.length < 5000)

    const images = body.images ? await listImages(parent) : undefined
    const files = body.files ? await listFiles(parent) : undefined
    return json({ folder: { id: folder.id, name: folder.name }, root: parent === root, folders, images, files })
  } catch (e) {
    const status = (e as { status?: number }).status
    const msg = e instanceof Error ? e.message : String(e)
    if (status === 404) {
      return json({ error: "Drive can't find that folder. Check it is shared with the service account." }, 404)
    }
    return json({ error: msg }, 502)
  }
})
