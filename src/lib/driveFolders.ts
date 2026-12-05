import { supabase } from './supabase'

/**
 * Drive folders through the drive-folders Edge Function, which uses TWF's
 * service account (docs/drive-setup.md). Staff don't sign in to Google:
 * anyone who is an admin here can browse the folder TWF shared with it.
 */

export type DriveFolder = { id: string; name: string }
export type DriveImage = { id: string; name: string; thumb: string | null }
export type DriveListing = { folder: DriveFolder; root: boolean; folders: DriveFolder[]; images?: DriveImage[] }

/** Lists a folder's sub-folders (and, with `images`, its images with small thumbnails). */
export const listDriveFolders = (parent?: string, images = false) =>
  call<DriveListing>({ ...(parent ? { parent } : {}), ...(images ? { images: true } : {}) })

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
