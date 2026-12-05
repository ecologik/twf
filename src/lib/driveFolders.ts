import { supabase } from './supabase'

/**
 * Drive folders through the drive-folders Edge Function, which uses TWF's
 * service account (docs/drive-setup.md). Staff don't sign in to Google:
 * anyone who is an admin here can browse the folder TWF shared with it.
 */

export type DriveFolder = { id: string; name: string }
export type DriveListing = { folder: DriveFolder; root: boolean; folders: DriveFolder[] }

export async function listDriveFolders(parent?: string): Promise<DriveListing> {
  const { data, error } = await supabase.functions.invoke('drive-folders', { body: parent ? { parent } : {} })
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
  return data as DriveListing
}
