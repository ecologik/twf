import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useReasons, type Reason } from '../people/reasons'

/** /admin/reasons: the "why we spoke" reasons staff tag Activity log entries with. */
export default function Reasons() {
  const { reasons, error: loadError, add, reload } = useReasons()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [used, setUsed] = useState<Map<string, number>>(new Map())
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setDrafts(Object.fromEntries(reasons.map((r) => [r.id, r.name])))
    supabase
      .from('person_activity_reasons')
      .select('reason_id')
      .then(({ data }) => {
        const m = new Map<string, number>()
        for (const t of (data ?? []) as { reason_id: string }[]) m.set(t.reason_id, (m.get(t.reason_id) ?? 0) + 1)
        setUsed(m)
      })
  }, [reasons])

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await fn()
    if (error) setError(error.message.includes('activity_reasons_name') ? 'There is already a reason with that name.' : error.message)
    await reload()
    setBusy(false)
  }

  /** Swap a reason with its neighbour (up = -1, down = +1). */
  function move(i: number, dir: -1 | 1) {
    const a = reasons[i]
    const b = reasons[i + dir]
    if (!b) return
    // Renumber the whole list so equal sort_orders can't get stuck.
    const order = reasons.map((r) => r.id)
    order[i] = b.id
    order[i + dir] = a.id
    run(async () => {
      for (const [n, id] of order.entries()) {
        const { error } = await supabase.from('activity_reasons').update({ sort_order: (n + 1) * 10 }).eq('id', id)
        if (error) return { error }
      }
      return { error: null }
    })
  }

  async function create() {
    if (!adding.trim()) return
    setBusy(true)
    setError(null)
    try {
      await add(adding)
      setAdding('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const changed = (r: Reason) => drafts[r.id] !== undefined && drafts[r.id].trim() !== r.name

  return (
    <>
      <h1>Reasons</h1>
      <p className="muted">
        Why staff spoke with someone. Each <Link to="/people">person</Link>'s Activity log entries can carry any of
        these, and the People page filters by them (for example, everyone who has shown interest in volunteering).
        Staff can also add a reason straight from the Activity log.
      </p>
      {(error || loadError) && <p className="error">{error ?? loadError}</p>}

      <table className="list practice-table">
        <thead>
          <tr>
            <th>Order</th>
            <th>Name</th>
            <th className="num">Entries</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {reasons.map((r, i) => (
            <tr key={r.id}>
              <td className="reasons-order">
                <button type="button" className="icon-button" disabled={busy || i === 0} onClick={() => move(i, -1)} aria-label={`Move ${r.name} up`}>
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-button"
                  disabled={busy || i === reasons.length - 1}
                  onClick={() => move(i, 1)}
                  aria-label={`Move ${r.name} down`}
                >
                  ↓
                </button>
              </td>
              <td>
                <input
                  value={drafts[r.id] ?? r.name}
                  maxLength={60}
                  onChange={(e) => setDrafts({ ...drafts, [r.id]: e.target.value })}
                  aria-label="Name"
                />
              </td>
              <td className="num">
                {used.get(r.id) ? (
                  <Link to={`/people?reason=${r.id}`}>{used.get(r.id)}</Link>
                ) : (
                  <span className="muted">0</span>
                )}
              </td>
              <td className="actions">
                {changed(r) && (
                  <button
                    className="primary"
                    disabled={busy || !drafts[r.id].trim()}
                    onClick={() =>
                      run(() => supabase.from('activity_reasons').update({ name: drafts[r.id].trim() }).eq('id', r.id))
                    }
                  >
                    Save
                  </button>
                )}
                <button
                  disabled={busy}
                  onClick={() => {
                    const n = used.get(r.id) ?? 0
                    if (
                      window.confirm(
                        n
                          ? `Delete “${r.name}”? It comes off the ${n} Activity log ${n === 1 ? 'entry' : 'entries'} that have it.`
                          : `Delete “${r.name}”?`,
                      )
                    )
                      run(() => supabase.from('activity_reasons').delete().eq('id', r.id))
                  }}
                >
                  Delete
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td />
            <td>
              <input
                value={adding}
                maxLength={60}
                onChange={(e) => setAdding(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && create()}
                placeholder="New reason, e.g. Speaker"
                aria-label="New reason"
              />
            </td>
            <td />
            <td className="actions">
              <button className="primary" disabled={busy || !adding.trim()} onClick={create}>
                Add
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  )
}
