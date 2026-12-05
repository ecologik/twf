import { supabase } from './supabase'

/**
 * Drive folders through the drive-folders Edge Function, which uses TWF's
 * service account (docs/drive-setup.md). Staff don't sign in to Google:
 * anyone who is an admin here can browse the folder TWF shared with it.
 */

export type DriveFolder = { id: string; name: string }
export type DriveImage = { id: string; name: string; thumb: string | null }
export type DriveFile = { id: string; name: string; mimeType: string; modifiedTime: string | null }
export type DriveListing = {
  folder: DriveFolder
  root: boolean
  folders: DriveFolder[]
  images?: DriveImage[]
  files?: DriveFile[]
}

/**
 * Lists a folder's sub-folders, plus its images with small thumbnails
 * (`what` = 'images') or all its other files (`what` = 'files').
 */
export const listDriveFolders = (parent?: string, what?: 'images' | 'files') =>
  call<DriveListing>({ ...(parent ? { parent } : {}), ...(what ? { [what]: true } : {}) })

/** Opens a Drive file in Google's viewer (needs the viewer's own access to it). */
export const driveFileUrl = (id: string) => `https://drive.google.com/file/d/${id}/view`

/** Copies a Drive image in as the project's cover; resolves with the new cover_path. */
export const setProjectCover = (projectId: string, fileId: string) =>
  call<{ cover_path: string }>({ action: 'cover', projectId, fileId }).then((r) => r.cover_path)

export const clearProjectCover = (projectId: string) => call({ action: 'clear-cover', projectId })

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('drive-folders', { body })
  if (error) {
    // The function's own message (e.g. "not set up yet") is in the response body.
    let msg = error.message
    try {
      const body = await (error as { context?: Response }).context?.json()
      if (body?.error) msg = body.error
    } catch {
      /* keep the generic message */
    }
    throw new Error(msg)
  }
  return data as T
}

/** A photo picked for a project's public page (a row of project_public_images). */
export type PublicImage = {
  id: string
  project_id: string
  path: string
  drive_file_id: string
  caption: string | null
  sort_order: number
  created_at: string
}

/** Copies Drive images in as the project's public photos; already-picked ones are skipped. */
export const addPublicImages = (projectId: string, fileIds: string[]) =>
  call<{ images: PublicImage[]; errors: { fileId: string; error: string }[] }>({
    action: 'add-public-images',
    projectId,
    fileIds,
  })

export const removePublicImage = (imageId: string) => call({ action: 'remove-public-image', imageId })

/** Saves a map PNG into the project folder's "Maps" sub-folder (made if missing). */
export async function saveMapToDrive(folderId: string, name: string, png: Blob) {
  const b64 = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(png)
  })
  return call<{ file: { id: string; name: string; url: string } }>({ action: 'save-map', folderId, name, png: b64 }).then(
    (r) => r.file,
  )
}

export type SavedMaps = { folder: { id: string; url: string } | null; files: { id: string; name: string; url: string; modified: string; thumb: string | null }[] }

/** The project folder's Maps sub-folder and its newest few images. */
export const listSavedMaps = (folderId: string) => call<SavedMaps>({ action: 'maps', folderId })
