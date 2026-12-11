import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import type { PracticeType, ProjectPracticeRow } from '../../lib/practices'
import { money, parseMoney } from '../funding/data'

type PlanRow = { practice_type: string; amount: number; note: string | null }
type Line = { id: string; spent_on: string; amount: number; practice_type: string | null; other_funding_id?: string }

const NONE = '__none__'

/**
 * "Money by practice" on a project's Funding tab: how much of the project's
 * money is planned for each practice (project_practice_budgets) and how much
 * has been spent on it (spending line items tagged with a practice), by year
 * or all time.
 */
export default function PracticeMoney({
  projectId,
  value,
  lines,
  types,
  practices,
  onChanged,
}: {
  projectId: string
  /** The project's whole value (TWF allocations + one-offs). */
  value: number
  /** Every spending line item on the project (TWF budgets and one-offs). */
  lines: Line[]
  types: PracticeType[]
  /** The project's practices (project_practices), main one first. */
  practices: ProjectPracticeRow[]
  /** Payments were changed here (reload the spending). */
  onChanged?: () => void
}) {
  const [plans, setPlans] = useState<PlanRow[] | null>(null)
  const [missing, setMissing] = useState(false)
  const [year, setYear] = useState<string | null>(null) // null = all time
  const [editing, setEditing] = useState<string | null>(null)
  const [amount, setAmount] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('project_practice_budgets')
      .select('practice_type, amount, note')
      .eq('project_id', projectId)
    if (error) return setMissing(true)
    setPlans(((data ?? []) as PlanRow[]).map((p) => ({ ...p, amount: Number(p.amount) })))
  }, [projectId])

  useEffect(() => {
    load()
  }, [load])

  const typeById = useMemo(() => new Map(types.map((t) => [t.id, t])), [types])
  const years = useMemo(() => [...new Set(lines.map((l) => l.spent_on.slice(0, 4)))].sort().reverse(), [lines])
  const shown = year ? lines.filter((l) => l.spent_on.startsWith(year)) : lines

  const planOf = new Map((plans ?? []).map((p) => [p.practice_type, p.amount]))
  const spentOf = new Map<string, number>()
  for (const l of shown) {
    const k = l.practice_type && typeById.has(l.practice_type) ? l.practice_type : NONE
    spentOf.set(k, (spentOf.get(k) ?? 0) + l.amount)
  }

  // The project's practices first, then any that only have a plan or spending.
  const onProject = new Set(practices.map((p) => p.practice_type))
  const extra = types.filter((t) => !onProject.has(t.id) && (planOf.has(t.id) || spentOf.has(t.id))).map((t) => t.id)
  const ids = [...practices.map((p) => p.practice_type), ...extra]
  const primary = practices.find((p) => p.is_primary)?.practice_type

  const planned = [...planOf.values()].reduce((a, v) => a + v, 0)
  const spentAll = shown.reduce((a, l) => a + l.amount, 0)
  const unassigned = spentOf.get(NONE) ?? 0

  async function savePlan(id: string) {
    const n = amount.trim() === '' ? 0 : parseMoney(amount)
    if (n == null || n < 0) return setMsg('Enter an amount.')
    setBusy(true)
    setMsg(null)
    const q = supabase.from('project_practice_budgets')
    const { error } =
      n === 0
        ? await q.delete().eq('project_id', projectId).eq('practice_type', id)
        : planOf.has(id)
          ? await q.update({ amount: n }).eq('project_id', projectId).eq('practice_type', id)
          : await q.insert({ project_id: projectId, practice_type: id, amount: n })
    setBusy(false)
    if (error) return setMsg(error.message)
    setEditing(null)
    load()
  }

  /** Take a practice that's no longer on the project off this card: its plan goes and its payments become "no practice". */
  async function removeRow(id: string, name: string) {
    const tagged = lines.filter((l) => l.practice_type === id)
    const p = planOf.get(id) ?? 0
    const parts = [
      p ? `its plan of ${money(p)}` : '',
      tagged.length ? `${tagged.length} ${tagged.length === 1 ? 'payment' : 'payments'} (${money(tagged.reduce((a, l) => a + l.amount, 0))}) go back to "No practice"` : '',
    ].filter(Boolean)
    if (!confirm(`Remove ${name} from Money by practice? ${parts.join(', and ')}.`)) return
    setBusy(true)
    setMsg(null)
    const twf = tagged.filter((l) => !l.other_funding_id).map((l) => l.id)
    const one = tagged.filter((l) => l.other_funding_id).map((l) => l.id)
    const results = await Promise.all([
      supabase.from('project_practice_budgets').delete().eq('project_id', projectId).eq('practice_type', id),
      twf.length ? supabase.from('funding_spending').update({ practice_type: null }).in('id', twf) : null,
      one.length ? supabase.from('project_other_spending').update({ practice_type: null }).in('id', one) : null,
    ])
    setBusy(false)
    const err = results.find((r) => r?.error)?.error
    if (err) setMsg(err.message)
    load()
    if (tagged.length) onChanged?.()
  }

  if (missing)
    return (
      <section className="card mt-card">
        <h2 className="card-title">Money by practice</h2>
        <p className="warn-text small">Needs the 20261211030000_practice_funding.sql migration run in Supabase.</p>
      </section>
    )

  return (
    <section className="card mt-card">
      <div className="mt-head">
        <h2 className="card-title">Money by practice</h2>
        {years.length > 0 && (
          <div className="pill-row pm-years" role="group" aria-label="Spent in">
            <button type="button" className={`pill${year === null ? ' on' : ''}`} aria-pressed={year === null} onClick={() => setYear(null)}>
              All time
            </button>
            {years.map((y) => (
              <button key={y} type="button" className={`pill${year === y ? ' on' : ''}`} aria-pressed={year === y} onClick={() => setYear(y)}>
                {y}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="muted small mt-intro">
        Plan how the project's money splits across its practices, then put each payment against a practice under Spending on this project.
        The practices are the ones on the Overview tab.
      </p>
      {msg && <p className="error small">{msg}</p>}

      {ids.length === 0 && !unassigned ? (
        <p className="muted small">No practices on this project yet. Pick them on the Overview tab, or they come in from the Load model and Map tabs.</p>
      ) : (
        <div className="table-scroll">
          <table className="list co-table fund-table pm-table">
            <thead>
              <tr>
                <th>Practice</th>
                <th className="num">Planned</th>
                <th className="num">{year ? `Spent in ${year}` : 'Spent'}</th>
                {!year && <th className="num">Left</th>}
                <th className="pm-bar-col" aria-label="Spent of planned" />
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {ids.map((id) => {
                const t = typeById.get(id)
                const p = planOf.get(id) ?? 0
                const s = spentOf.get(id) ?? 0
                const over = !year && s > p && p > 0
                return (
                  <tr key={id}>
                    <td>
                      <span className="type-tag">
                        <span className="dot" style={{ background: t?.color }} />
                        <strong>{t?.name ?? id}</strong>
                        {id === primary && <span className="practice-primary">Primary</span>}
                      </span>
                      {!onProject.has(id) && <div className="muted small">No longer on the project's practices</div>}
                    </td>
                    <td className="num mono">
                      {editing === id ? (
                        <span className="fund-inline-edit pm-edit">
                          <input
                            className="fund-money"
                            value={amount}
                            onChange={(e) => setAmount(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                savePlan(id)
                              }
                              if (e.key === 'Escape') setEditing(null)
                            }}
                            inputMode="decimal"
                            placeholder="$0"
                            aria-label={`Planned for ${t?.name ?? id}`}
                            autoFocus
                          />
                          <button type="button" className="primary" onClick={() => savePlan(id)} disabled={busy}>
                            Save
                          </button>
                          <button type="button" onClick={() => setEditing(null)}>
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="link-button pm-plan"
                          onClick={() => {
                            setEditing(id)
                            setAmount(p ? String(p) : '')
                            setMsg(null)
                          }}
                          title="Set how much is planned for this practice"
                        >
                          {p ? money(p) : 'Set'}
                        </button>
                      )}
                    </td>
                    <td className="num mono">{s ? money(s) : '—'}</td>
                    {!year && (
                      <td className={`num mono${over ? ' fund-over' : ''}`}>{p ? (over ? `${money(s - p)} over` : money(p - s)) : '—'}</td>
                    )}
                    <td className="pm-bar-col">
                      {p > 0 && (
                        <span className="pm-bar" title={`${Math.round((s / p) * 100)}% of planned`}>
                          <span style={{ width: `${Math.min(100, (s / p) * 100)}%`, background: t?.color }} />
                        </span>
                      )}
                    </td>
                    <td className="pm-x">
                      {!onProject.has(id) && (
                        <button
                          type="button"
                          className="icon-button small-x"
                          title="Remove from Money by practice"
                          aria-label={`Remove ${t?.name ?? id}`}
                          disabled={busy}
                          onClick={() => removeRow(id, t?.name ?? id)}
                        >
                          ×
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
              {unassigned > 0 && (
                <tr className="fund-other">
                  <td>
                    <span className="muted">Not put against a practice</span>
                    <div className="muted small">Pick a practice on these payments below.</div>
                  </td>
                  <td className="num mono">—</td>
                  <td className="num mono">{money(unassigned)}</td>
                  {!year && <td />}
                  <td />
                  <td />
                </tr>
              )}
              <tr className="fund-total">
                <td>Total</td>
                <td className="num mono">{money(planned)}</td>
                <td className="num mono">{money(spentAll)}</td>
                {!year && <td className={`num mono${planned - (spentAll - unassigned) < 0 ? ' fund-over' : ''}`}>{money(planned - (spentAll - unassigned))}</td>}
                <td />
                <td />
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {value > 0 && plans && (
        <p className={`small ${Math.abs(value - planned) < 0.005 ? 'muted' : planned > value ? 'warn-text' : 'muted'}`}>
          {Math.abs(value - planned) < 0.005
            ? `✓ The whole project value (${money(value)}) is planned across its practices.`
            : planned > value
              ? `Planned ${money(planned)}: ${money(planned - value)} more than the project value (${money(value)}).`
              : `Planned ${money(planned)} of the project's ${money(value)}. ${money(value - planned)} isn't planned for a practice yet.`}
        </p>
      )}
    </section>
  )
}
