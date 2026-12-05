import { supabase } from './supabase'

/** A tag as stored in a note's body: @[Name](person id) */
export const TAG_RE = /@\[([^\]]+)\]\(([0-9a-f-]{36})\)/gi

/** "@[Marcus Reyes](uuid)" -> "@Marcus Reyes" */
export const plainNote = (body: string) => body.replace(TAG_RE, '@$1')

/** Fired when tags are marked read, so the bell refreshes. */
export const TAGS_SEEN_EVENT = 'twf:tags-seen'

/** Marks the signed-in user's tags read (on these notes, or all of them). */
export async function markTagsSeen(noteIds?: string[]) {
  const { error } = await supabase.rpc('mark_note_tags_seen', noteIds ? { p_note_ids: noteIds } : {})
  if (!error) window.dispatchEvent(new Event(TAGS_SEEN_EVENT))
  return error
}
