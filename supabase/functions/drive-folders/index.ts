// drive-folders: lists Google Drive folders for the dashboard's "Browse Drive"
// dialog, through one Google service account that TWF's projects folder (or
// shared drive) is shared with. Staff never sign in to Google for this, so it
// works the same for Google and email+password users.
//
// POST { parent?: string } with the caller's Supabase session (JWT verified).
// Only admins get an answer. Returns the folder and its sub-folders:
//   { folder: { id, name }, root: boolean, folders: [{ id, name }] }
// With no parent it starts at DRIVE_ROOT_FOLDER_ID. A parent must be the root
// or inside it, so browsing never leaves TWF's projects folder.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets), see docs/drive-setup.md:
//   GOOGLE_SERVICE_ACCOUNT  the service account's whole JSON key file
//   DRIVE_ROOT_FOLDER_ID    folder (or shared drive) ID where browsing starts
// SUPABASE_URL and SUPABASE_ANON_KEY are provided automatically.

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
        scope: 'https://www.googleapis.com/auth/drive.readonly',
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

type DriveFile = { id: string; name: string; mimeType: string; parents?: string[] }

const getFile = (id: string): Promise<DriveFile> => drive(`files/${id}`, { fields: 'id,name,mimeType,parents' })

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

  let parent: string = root
  try {
    const p = (await req.json())?.parent
    if (p != null) parent = String(p)
  } catch {
    /* empty body: start at the root */
  }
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

    return json({ folder: { id: folder.id, name: folder.name }, root: parent === root, folders })
  } catch (e) {
    const status = (e as { status?: number }).status
    const msg = e instanceof Error ? e.message : String(e)
    if (status === 404) {
      return json({ error: "Drive can't find that folder. Check it is shared with the service account." }, 404)
    }
    return json({ error: msg }, 502)
  }
})
