import { useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import { supabase } from '../../lib/supabase'

/** Kinds of activity, in the order the drop-down shows them (mirrors a check in the database). */
export const ACTIVITY_KINDS = [
  { id: 'in_person', name: 'In person' },
  { id: 'email', name: 'Email' },
  { id: 'phone', name: 'Phone' },
  { id: 'event', name: 'Event' },
] as const

export type ActivityKind = (typeof ACTIVITY_KINDS)[number]['id']

export const kindName = (id: string) => ACTIVITY_KINDS.find((k) => k.id === id)?.name ?? id

type Activity = {
  id: string
  person_id: string
  kind: ActivityKind
  happened_on: string
  body: string
  author_id: string | null
  author_name: string | null
  created_at: string
}

const COLUMNS = 'id, person_id, kind, happened_on, body, author_id, author_name, created_at'

/** Today in the browser's time zone, as YYYY-MM-DD. */
export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** "Dec 7, 2026" from a YYYY-MM-DD date (read as a local date, not UTC midnight). */
export const longDate = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

const newestFirst = (a: Activity, b: Activity) =>
  b.happened_on.localeCompare(a.happened_on) || b.created_at.localeCompare(a.created_at)

/**
 * The person panel's Activity log: what happened, when and how (in person,
 * email, phone, event), newest first, with who logged it. Entries save
 * straight away (not part of the panel's Save); authors can delete their own.
 */
export default function PersonActivity({ personId, onChange }: { personId: string; onChange?: () => void }) {
  const { profile } = useAuth()
  const [items, setItems] = useState<Activity[] | null>(null)
  const [kind, setKind] = useState<ActivityKind>('in_person')
  const [date, setDate] = useState(today)
  const [body, setBody] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('person_activities')
      .select(COLUMNS)
      .eq('person_id', personId)
      .order('happened_on', { ascending: false })
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) return setError(error.message)
        setItems((data ?? []) as Activity[])
      })
  }, [personId])

  async function add() {
    if (!body.trim()) return
    if (!date) return setError('Pick the date it happened.')
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('person_activities')
      .insert({ person_id: personId, kind, happened_on: date, body: body.trim() })
      .select(COLUMNS)
      .single()
    setBusy(false)
    if (error) return setError(error.message)
    setItems((prev) => [...(prev ?? []), data as Activity].sort(newestFirst))
    onChange?.()
    setBody('')
    setDate(today())
  }

  async function remove(a: Activity) {
    if (!window.confirm('Delete this entry?')) return
    setError(null)
    const { error } = await supabase.from('person_activities').delete().eq('id', a.id)
    if (error) setError(error.message)
    else {
      setItems((prev) => (prev ?? []).filter((x) => x.id !== a.id))
      onChange?.()
    }
  }

  return (
    <section>
      <h3 className="person-section">Activity log{items && items.length > 0 ? ` (${items.length})` : ''}</h3>
      <div className="activity-add">
        <div className="activity-add-row">
          <select value={kind} onChange={(e) => setKind(e.target.value as ActivityKind)} aria-label="What kind">
            {ACTIVITY_KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.name}</option>
            ))}
          </select>
          <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} aria-label="Date it happened" />
        </div>
        <textarea
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              add()
            }
          }}
          placeholder="What happened? e.g. Talked after church about the cover crop cost-share."
          aria-label="What happened"
        />
        <div className="activity-add-row end">
          <span className="muted small">Saved straight away.</span>
          <button type="button" className="primary" onClick={add} disabled={busy || !body.trim()}>
            {busy ? 'Adding…' : 'Add to log'}
          </button>
        </div>
      </div>
      {error && <p className="error small">{error}</p>}
      {items === null && !error && <p className="muted small">Loading…</p>}
      {items && items.length === 0 && <p className="muted small">Nothing logged yet.</p>}
      {items && items.length > 0 && (
        <ul className="activity-list">
          {items.map((a) => (
            <li key={a.id}>
              <div className="activity-meta">
                <span className={`activity-kind kind-${a.kind}`}>{kindName(a.kind)}</span>
                <strong className="small">{longDate(a.happened_on)}</strong>
                <span className="muted small">· {a.author_name ?? 'Someone'}</span>
                {a.author_id && a.author_id === profile?.id && (
                  <button type="button" className="icon-button small-x activity-delete" onClick={() => remove(a)} aria-label="Delete this entry" title="Delete this entry">
                    ×
                  </button>
                )}
              </div>
              <p className="activity-body">{a.body}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
