import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { markTagsSeen, plainNote, TAGS_SEEN_EVENT } from '../lib/noteTags'

type MyTag = {
  note_id: string
  project_id: string
  project_name: string
  author_name: string | null
  body: string
  created_at: string
  seen_at: string | null
}

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/**
 * Bell in the top bar: notes the signed-in user was tagged in. "You" are the
 * People record with your login email. Admins only (notes are admin only).
 */
export default function TagBell({ email }: { email: string }) {
  const [tags, setTags] = useState<MyTag[] | null>(null)
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const navigate = useNavigate()
  const location = useLocation()

  const load = useCallback(() => {
    supabase.rpc('my_note_tags').then(({ data, error }) => {
      if (!error) setTags((data ?? []) as MyTag[])
    })
  }, [])

  // On sign-in, on each page change, every 2 minutes, and when tags are read elsewhere.
  useEffect(load, [load, location.pathname])
  useEffect(() => {
    const t = window.setInterval(load, 120_000)
    window.addEventListener(TAGS_SEEN_EVENT, load)
    return () => {
      window.clearInterval(t)
      window.removeEventListener(TAGS_SEEN_EVENT, load)
    }
  }, [load])

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', click)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const unread = (tags ?? []).filter((t) => !t.seen_at).length

  function go(t: MyTag) {
    setOpen(false)
    if (!t.seen_at) markTagsSeen([t.note_id])
    navigate(`/projects/${t.project_id}?tab=notes`)
  }

  return (
    <div className="tag-bell" ref={box}>
      <button
        type="button"
        className="tag-bell-button"
        onClick={() => setOpen((o) => !o)}
        aria-label={unread ? `${unread} new tag${unread === 1 ? '' : 's'}` : 'Tags'}
        aria-expanded={open}
        title="Notes you were tagged in"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {unread > 0 && <span className="tag-bell-count">{unread > 9 ? '9+' : unread}</span>}
      </button>

      {open && (
        <div className="tag-bell-menu" role="dialog" aria-label="Notes you were tagged in">
          <div className="tag-bell-head">
            <strong>Tagged</strong>
            {unread > 0 && (
              <button type="button" className="link small" onClick={() => markTagsSeen()}>
                Mark all read
              </button>
            )}
          </div>
          {tags === null ? (
            <p className="muted small">Loading…</p>
          ) : tags.length === 0 ? (
            <p className="muted small">
              Nobody has tagged you yet. You're tagged as the person on the People page with the email {email}.
            </p>
          ) : (
            <ul>
              {tags.map((t) => (
                <li key={t.note_id}>
                  <button type="button" className={t.seen_at ? 'tag-bell-item' : 'tag-bell-item unread'} onClick={() => go(t)}>
                    <span className="small">
                      <strong>{t.author_name ?? 'Someone'}</strong> tagged you on <strong>{t.project_name}</strong>
                    </span>
                    <span className="tag-bell-snippet small">{plainNote(t.body)}</span>
                    <span className="muted small">{ago(t.created_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
