import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { ACTIVITY_KINDS, kindName, longDate, reasonIds, today, type ActivityKind } from './PersonActivity'
import { ReasonChips, useReasons } from './reasons'
import { Avatar, usePhotoUrls } from './photos'

type Entry = {
  id: string
  person_id: string
  kind: ActivityKind
  happened_on: string
  body: string
  author_name: string | null
  created_at: string
  people: { name: string; photo_path: string | null } | null
  person_activity_reasons: { reason_id: string }[]
}

const RANGES = [
  { days: 7, label: 'Last 7 days' },
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
  { days: 0, label: 'All time' },
] as const

const RANGE_KEY = 'twf.recent-activity-days'
const OPEN_KEY = 'twf.recent-activity-open'
const FIRST = 5
const MAX = 200

/** YYYY-MM-DD for `days` days before today (browser's time zone). */
function daysAgo(days: number) {
  const [y, m, d] = today().split('-').map(Number)
  const t = new Date(y, m - 1, d - days)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/** "Today", "Yesterday", "3 days ago", else the date. */
function whenText(ymd: string) {
  if (ymd === today()) return 'Today'
  if (ymd === daysAgo(1)) return 'Yesterday'
  for (let n = 2; n < 7; n++) if (ymd === daysAgo(n)) return `${n} days ago`
  return longDate(ymd)
}

/**
 * The People page's "Recent activity" card: everyone's Activity log entries,
 * newest first by the date they happened, for the last 7/30/90 days or all
 * time, filterable by kind. Clicking a name opens that person's panel.
 * `refresh` changes whenever an entry is added or deleted in a panel.
 */
export default function RecentActivity({ refresh, onOpen }: { refresh: number; onOpen: (personId: string) => void }) {
  const [days, setDays] = useState<number>(() => Number(localStorage.getItem(RANGE_KEY) ?? 30))
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) !== '0')
  const [kind, setKind] = useState<ActivityKind | ''>('')
  const [reason, setReason] = useState('')
  const { reasons, reload: reloadReasons } = useReasons()
  const [all, setAll] = useState(false)
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let q = supabase
      .from('person_activities')
      .select('id, person_id, kind, happened_on, body, author_name, created_at, people(name, photo_path), person_activity_reasons(reason_id)')
      .order('happened_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(MAX)
    if (days) q = q.gte('happened_on', daysAgo(days))
    q.then(({ data, error }) => {
      if (error) return setError(error.message)
      setError(null)
      setEntries((data ?? []) as unknown as Entry[])
    })
  }, [days, refresh])
  // A reason may have been added in a person's panel.
  useEffect(() => {
    if (refresh) reloadReasons()
  }, [refresh, reloadReasons])

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of entries ?? []) m.set(e.kind, (m.get(e.kind) ?? 0) + 1)
    return m
  }, [entries])
  const reasonCounts = useMemo(() => {
    const m = new Map<string, number>()
    for (const e of entries ?? []) for (const id of reasonIds(e)) m.set(id, (m.get(id) ?? 0) + 1)
    return m
  }, [entries])
  const filtered = useMemo(
    () =>
      (entries ?? []).filter((e) => (!kind || e.kind === kind) && (!reason || reasonIds(e).includes(reason))),
    [entries, kind, reason],
  )
  const shown = all ? filtered : filtered.slice(0, FIRST)
  const photoUrl = usePhotoUrls(shown.map((e) => e.people?.photo_path ?? null))

  const toggle = () => {
    localStorage.setItem(OPEN_KEY, open ? '0' : '1')
    setOpen(!open)
  }
  const range = RANGES.find((r) => r.days === days) ?? RANGES[1]

  return (
    <section className="card recent-activity">
      <div className="recent-head">
        <button type="button" className="link-button recent-toggle" onClick={toggle} aria-expanded={open}>
          <span className="recent-caret">{open ? '▾' : '▸'}</span>
          <h2 className="card-title">Recent activity</h2>
          {entries && (
            <span className="muted small">
              {entries.length >= MAX ? `${MAX}+` : entries.length} {entries.length === 1 ? 'entry' : 'entries'} ·{' '}
              {range.label.toLowerCase()}
            </span>
          )}
        </button>
        {open && (
          <select
            value={days}
            onChange={(e) => {
              const v = Number(e.target.value)
              localStorage.setItem(RANGE_KEY, String(v))
              setDays(v)
              setAll(false)
            }}
            aria-label="How far back"
          >
            {RANGES.map((r) => (
              <option key={r.days} value={r.days}>{r.label}</option>
            ))}
          </select>
        )}
      </div>

      {open && (
        <>
          {error && <p className="error small">{error}</p>}
          {entries === null && !error && <p className="muted small">Loading…</p>}
          {entries && entries.length > 0 && (
            <div className="pill-row recent-kinds" role="group" aria-label="Filter by kind">
              <button type="button" className={`pill${kind === '' ? ' on' : ''}`} onClick={() => setKind('')}>
                All <span className="pill-count">{entries.length}</span>
              </button>
              {ACTIVITY_KINDS.map((k) => (
                <button
                  type="button"
                  key={k.id}
                  className={`pill${kind === k.id ? ' on' : ''}`}
                  onClick={() => setKind(kind === k.id ? '' : k.id)}
                  disabled={!counts.get(k.id)}
                >
                  {k.name} <span className="pill-count">{counts.get(k.id) ?? 0}</span>
                </button>
              ))}
            </div>
          )}
          {entries && entries.length > 0 && reasons.some((r) => reasonCounts.get(r.id)) && (
            <div className="pill-row recent-reasons" role="group" aria-label="Filter by reason">
              <span className="pill-label">Why</span>
              {reasons
                .filter((r) => reasonCounts.get(r.id) || reason === r.id)
                .map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className={`pill${reason === r.id ? ' on' : ''}`}
                    aria-pressed={reason === r.id}
                    onClick={() => setReason(reason === r.id ? '' : r.id)}
                  >
                    {r.name} <span className="pill-count">{reasonCounts.get(r.id) ?? 0}</span>
                  </button>
                ))}
            </div>
          )}
          {entries && filtered.length === 0 && (
            <p className="muted small">
              {entries.length === 0
                ? `Nothing logged ${days ? `in the ${range.label.toLowerCase()}` : 'yet'}. Open a person and use their Activity log.`
                : 'Nothing like that in this range.'}
            </p>
          )}
          {shown.length > 0 && (
            <ul className="recent-list">
              {shown.map((e) => (
                <li key={e.id}>
                  <button type="button" className="recent-item" onClick={() => onOpen(e.person_id)}>
                    <Avatar name={e.people?.name ?? '?'} url={photoUrl(e.people?.photo_path ?? null)} size={32} />
                    <span className="recent-main">
                      <span className="recent-meta">
                        <strong>{e.people?.name ?? 'Unknown'}</strong>
                        <span className={`activity-kind kind-${e.kind}`}>{kindName(e.kind)}</span>
                        <ReasonChips reasons={reasons} ids={reasonIds(e)} />
                        <span className="muted small">
                          {whenText(e.happened_on)} · {e.author_name ?? 'Someone'}
                        </span>
                      </span>
                      <span className="recent-body">{e.body}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {filtered.length > FIRST && (
            <button type="button" className="link-button small recent-more" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${filtered.length}`}
            </button>
          )}
        </>
      )}
    </section>
  )
}
