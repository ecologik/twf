import { Fragment, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../auth/context'
import { roleName } from '../people/links'
import { recordTypeName } from '../people/types'
import { Avatar, usePhotoUrls } from '../people/photos'
import { markTagsSeen, TAG_RE } from '../../lib/noteTags'

type Note = {
  id: string
  project_id: string
  body: string
  author_id: string | null
  author_name: string | null
  created_at: string
  project_note_tags: Tag[]
}

type Tag = { person_id: string; emailed_at: string | null; email_status: string | null }

/** Someone who can be tagged: on this project, or staff. */
type Taggable = {
  id: string
  name: string
  email: string | null
  personal_email: string | null
  photo_path: string | null
  deceased: boolean
  no_communication: boolean
  label: string
}

const NOTE_COLUMNS = 'id, project_id, body, author_id, author_name, created_at, project_note_tags(person_id, emailed_at, email_status)'


const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const stamp = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString(undefined, { month: '2-digit', day: '2-digit', year: '2-digit' })} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
}

/** A project's Notes tab: post a note, tag people on the project (or staff), and they get an email. */
export default function NotesTab({ projectId, onCount }: { projectId: string; onCount?: (n: number) => void }) {
  const { profile } = useAuth()
  const [notes, setNotes] = useState<Note[] | null>(null)
  const [taggable, setTaggable] = useState<Taggable[]>([])
  const [staffCount, setStaffCount] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('project_notes')
      .select(NOTE_COLUMNS)
      .eq('project_id', projectId)
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) return setError(error.message)
        const rows = (data ?? []) as Note[]
        setNotes(rows)
        // Opening a project's notes reads any tags of yours on them (clears the bell).
        if (rows.some((n) => n.project_note_tags.length)) markTagsSeen(rows.map((n) => n.id))
      })
    Promise.all([
      supabase.from('project_people').select('person_id, role, people(id, name, email, personal_email, photo_path, record_type, deceased, no_communication)').eq('project_id', projectId),
      supabase.from('people').select('id, name, email, personal_email, photo_path, record_type, deceased, no_communication').eq('record_type', 'staff'),
    ]).then(([links, staff]) => {
      const map = new Map<string, Taggable>()
      type P = {
        id: string
        name: string
        email: string | null
        personal_email: string | null
        photo_path: string | null
        record_type: string
        deceased: boolean
        no_communication: boolean
      }
      for (const l of (links.data ?? []) as unknown as { role: string; people: P | null }[]) {
        const p = l.people
        if (!p) continue
        const had = map.get(p.id)
        map.set(p.id, { ...p, label: had ? `${had.label}, ${roleName(l.role)}` : roleName(l.role) })
      }
      const staffRows = (staff.data ?? []) as P[]
      for (const p of staffRows) if (!map.has(p.id)) map.set(p.id, { ...p, label: recordTypeName(p.record_type) })
      setStaffCount(staffRows.length)
      setTaggable([...map.values()].sort((a, b) => a.name.localeCompare(b.name)))
    })
  }, [projectId])

  useEffect(() => {
    if (notes) onCount?.(notes.length)
  }, [notes, onCount])

  const byId = useMemo(() => new Map(taggable.map((t) => [t.id, t])), [taggable])
  const photoUrl = usePhotoUrls(taggable.map((t) => t.photo_path))

  async function remove(note: Note) {
    if (!window.confirm('Delete this note?')) return
    setError(null)
    const { error } = await supabase.from('project_notes').delete().eq('id', note.id)
    if (error) setError(error.message)
    else setNotes((ns) => (ns ?? []).filter((n) => n.id !== note.id))
  }

  return (
    <section className="card notes-tab">
      <div className="notes-head">
        <h2 className="card-title">
          Notes {notes && <span className="muted small">{notes.length} on this project</span>}
        </h2>
        <span className="muted small">Type @ to tag someone</span>
      </div>

      <Composer
        projectId={projectId}
        taggable={taggable}
        photoUrl={photoUrl}
        postingAs={profile?.full_name || profile?.email || ''}
        onPosted={(n) => setNotes((ns) => [n, ...(ns ?? [])])}
        onTagStatus={(noteId, tags) =>
          setNotes((ns) => (ns ?? []).map((n) => (n.id === noteId ? { ...n, project_note_tags: tags } : n)))
        }
      />

      {error && <p className="error small">{error}</p>}
      {notes === null && !error && <p className="muted">Loading…</p>}
      {notes && notes.length === 0 && <p className="muted">No notes yet.</p>}

      {notes && notes.length > 0 && (
        <ul className="notes-list">
          {notes.map((n) => (
            <li key={n.id}>
              <Avatar name={n.author_name ?? '?'} url={null} size={34} />
              <div className="note-main">
                <div className="note-meta">
                  <strong>{n.author_name ?? 'Unknown'}</strong>
                  <span className="muted small">{stamp(n.created_at)}</span>
                  {n.author_id === profile?.id && (
                    <button type="button" className="link small note-delete" onClick={() => remove(n)}>
                      Delete
                    </button>
                  )}
                </div>
                <p className="note-body"><NoteBody body={n.body} /></p>
                {n.project_note_tags.length > 0 && (
                  <p className="note-tags muted small">{tagSummary(n.project_note_tags, n.body, byId)}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <p className="muted small notes-foot">
        Tick “Email the tagged people” to send them the note (replies come back to you). {staffCount} staff and everyone on this project's People
        tab can be tagged.
      </p>
    </section>
  )
}

/** The note's text with tags drawn as chips that open the person. */
function NoteBody({ body }: { body: string }) {
  const parts: ReactNode[] = []
  let last = 0
  for (const m of body.matchAll(TAG_RE)) {
    parts.push(body.slice(last, m.index))
    parts.push(
      <Link key={m.index} className="tag-chip" to={`/people?person=${m[2]}`}>
        @{m[1]}
      </Link>,
    )
    last = m.index! + m[0].length
  }
  parts.push(body.slice(last))
  return <>{parts.map((p, i) => <Fragment key={i}>{p}</Fragment>)}</>
}

/** "Emailed Marcus Reyes · No email address for Jim Ott" */
function tagSummary(tags: Tag[], body: string, byId: Map<string, Taggable>) {
  const nameInBody = new Map([...body.matchAll(TAG_RE)].map((m) => [m[2], m[1]]))
  const name = (id: string) => byId.get(id)?.name ?? nameInBody.get(id) ?? 'someone'
  const groups: Record<string, string[]> = {}
  for (const t of tags) {
    const s = !t.emailed_at
      ? 'Tagged (not emailed):'
      : t.email_status === 'sent'
        ? 'Emailed'
        : t.email_status === 'no email'
          ? 'No email address for'
          : t.email_status === 'no communication'
            ? 'Not emailed (no communication):'
            : t.email_status === 'deceased'
              ? 'Not emailed (deceased):'
              : t.email_status
                ? `Couldn't email (${t.email_status}):`
                : 'Emailing'
    ;(groups[s] ??= []).push(name(t.person_id))
  }
  return Object.entries(groups)
    .map(([s, names]) => `${s} ${names.join(', ')}`)
    .join(' · ')
}

function Composer({
  projectId,
  taggable,
  photoUrl,
  postingAs,
  onPosted,
  onTagStatus,
}: {
  projectId: string
  taggable: Taggable[]
  photoUrl: (p: string | null) => string | null
  postingAs: string
  onPosted: (n: Note) => void
  onTagStatus: (noteId: string, tags: Tag[]) => void
}) {
  const [text, setText] = useState('')
  // People picked from the @ list. A tag only counts if "@Name" is still in the text when posting.
  const [picked, setPicked] = useState<Taggable[]>([])
  const [query, setQuery] = useState<{ start: number; q: string } | null>(null)
  const [hi, setHi] = useState(0)
  const [busy, setBusy] = useState(false)
  const [sendEmail, setSendEmail] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const box = useRef<HTMLTextAreaElement>(null)

  const matches = useMemo(() => {
    if (!query) return []
    const q = query.q.toLowerCase()
    return taggable.filter((t) => t.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || t.name.toLowerCase().startsWith(q)).slice(0, 8)
  }, [query, taggable])

  // People picked from the @ list whose "@Name" is still in the text.
  const taggedNow = picked.filter((t) => new RegExp(`@${escapeRe(t.name)}(?![\\w\\]])`).test(text))
  const hasTags = taggedNow.length > 0

  /** Looks for "@word" right before the caret. */
  function findQuery(value: string, caret: number) {
    const m = /(^|\s)@([^\s@]*)$/.exec(value.slice(0, caret))
    setQuery(m ? { start: caret - m[2].length - 1, q: m[2] } : null)
    setHi(0)
  }

  function pick(t: Taggable) {
    if (!query) return
    const caret = box.current?.selectionStart ?? text.length
    const insert = `@${t.name} `
    const next = text.slice(0, query.start) + insert + text.slice(caret)
    setText(next)
    setPicked((p) => (p.some((x) => x.id === t.id) ? p : [...p, t]))
    setQuery(null)
    const pos = query.start + insert.length
    requestAnimationFrame(() => {
      box.current?.focus()
      box.current?.setSelectionRange(pos, pos)
    })
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (query && matches.length) {
      if (e.key === 'ArrowDown') return e.preventDefault(), setHi((h) => (h + 1) % matches.length)
      if (e.key === 'ArrowUp') return e.preventDefault(), setHi((h) => (h - 1 + matches.length) % matches.length)
      if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), pick(matches[hi])
      if (e.key === 'Escape') return e.preventDefault(), setQuery(null)
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      post()
    }
  }

  async function post() {
    const raw = text.trim()
    if (!raw || busy) return
    // Longest names first, so "@Ann Lee" isn't eaten by a tag for "@Ann".
    let body = raw
    const tagged: string[] = []
    for (const t of [...picked].sort((a, b) => b.name.length - a.name.length)) {
      const re = new RegExp(`@${escapeRe(t.name)}(?![\\w\\]])`, 'g')
      if (re.test(body)) {
        body = body.replace(re, `@[${t.name.replace(/[[\]]/g, '')}](${t.id})`)
        tagged.push(t.id)
      }
    }
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('project_notes')
      .insert({ project_id: projectId, body })
      .select('id, project_id, body, author_id, author_name, created_at')
      .single()
    if (error || !data) {
      setBusy(false)
      return setError(error?.message ?? "Couldn't post the note.")
    }
    let tags: Tag[] = []
    if (tagged.length) {
      const { error: tagError } = await supabase
        .from('project_note_tags')
        .insert(tagged.map((person_id) => ({ note_id: data.id, person_id })))
      if (tagError) setError(`The note posted, but tagging failed: ${tagError.message}`)
      else tags = tagged.map((person_id) => ({ person_id, emailed_at: null, email_status: null }))
    }
    onPosted({ ...(data as Omit<Note, 'project_note_tags'>), project_note_tags: tags })
    setText('')
    setPicked([])
    setBusy(false)
    const emailThem = sendEmail
    setSendEmail(false)

    if (tags.length && emailThem) {
      const { error: fnError } = await supabase.functions.invoke('notify-tags', { body: { note_id: data.id } })
      if (fnError) setError(`The note posted, but the emails didn't go out: ${fnError.message}`)
      const { data: fresh } = await supabase
        .from('project_note_tags')
        .select('person_id, emailed_at, email_status')
        .eq('note_id', data.id)
      if (fresh) onTagStatus(data.id, fresh as Tag[])
    }
  }

  return (
    <div className="note-composer">
      <div className="note-input-wrap">
        <textarea
          ref={box}
          rows={3}
          value={text}
          placeholder="What happened, what you decided, what you promised somebody. Type @ to tag a colleague."
          onChange={(e) => {
            setText(e.target.value)
            findQuery(e.target.value, e.target.selectionStart)
          }}
          onKeyDown={onKeyDown}
          onClick={(e) => findQuery(text, e.currentTarget.selectionStart)}
          onBlur={() => setTimeout(() => setQuery(null), 150)}
          aria-label="New note"
        />
        {query && (
          <div className="tag-menu" role="listbox">
            {matches.length === 0 ? (
              <p className="muted small">
                {taggable.length === 0
                  ? 'Nobody to tag yet. Add people on the People tab.'
                  : `Nobody on this project or staff matches “${query.q}”.`}
              </p>
            ) : (
              matches.map((t, i) => (
                <button
                  key={t.id}
                  type="button"
                  role="option"
                  aria-selected={i === hi}
                  className={i === hi ? 'tag-option on' : 'tag-option'}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(t)}
                  onMouseEnter={() => setHi(i)}
                >
                  <Avatar name={t.name} url={photoUrl(t.photo_path)} size={26} />
                  <span>
                    <strong>{t.name}</strong> <span className="muted small">{t.label}</span>
                  </span>
                  {t.deceased ? (
                    <span className="muted small tag-noemail">deceased</span>
                  ) : t.no_communication ? (
                    <span className="muted small tag-noemail">no communication</span>
                  ) : (
                    !t.email && !t.personal_email && <span className="muted small tag-noemail">no email</span>
                  )}
                </button>
              ))
            )}
          </div>
        )}
      </div>
      <div className="note-actions">
        <span className="muted small">{postingAs && `Posting as ${postingAs}`}</span>
        <label
          className={`note-email small${hasTags ? '' : ' muted'}`}
          title={hasTags ? 'Sends each tagged person this note. Replies come to your email.' : 'Tag someone with @ first'}
        >
          <input type="checkbox" checked={sendEmail && hasTags} disabled={!hasTags} onChange={(e) => setSendEmail(e.target.checked)} />
          Email the tagged {taggedNow.length === 1 ? 'person' : 'people'}
        </label>
        <button type="button" className="primary" onClick={post} disabled={busy || !text.trim()}>
          {busy ? 'Posting…' : 'Post note'}
        </button>
      </div>
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
