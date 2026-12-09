import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import {
  budgetStats,
  defaultBudget,
  money,
  niceDate,
  parseMoney,
  todayIso,
  useFunding,
  type FundingAllocation,
  type FundingBudget,
  type FundingSpend,
} from '../funding/data'
import { SourceTag } from '../funding/parts'

/**
 * A project's Funding tab: how much it gets from each source's budget
 * (allocations, which count against that budget straight away) and what has
 * actually been spent on it.
 */
export default function FundingTab({ projectId, onCount }: { projectId: string; onCount?: (n: number) => void }) {
  // Allocations and spending for this project; sources and budgets for all.
  const { data, error, reload } = useFunding(projectId)
  // Every allocation and spend (all projects), to show what's left in each budget.
  const all = useFunding()
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Add funding
  const [adding, setAdding] = useState(false)
  const [sourceId, setSourceId] = useState('')
  const [budgetId, setBudgetId] = useState('')
  const [amount, setAmount] = useState('')
  const [reserve, setReserve] = useState(false)
  const [note, setNote] = useState('')

  // Edit an allocation
  const [editing, setEditing] = useState<string | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editNote, setEditNote] = useState('')

  // Record spending
  const [spending, setSpending] = useState(false)
  const [spendBudget, setSpendBudget] = useState('')
  const [spentOn, setSpentOn] = useState(todayIso())
  const [spendAmount, setSpendAmount] = useState('')
  const [spendWhat, setSpendWhat] = useState('')

  const sources = useMemo(() => data?.sources ?? [], [data])
  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources])
  const budgetById = useMemo(() => new Map((data?.budgets ?? []).map((b) => [b.id, b])), [data])
  const allocations = useMemo(() => data?.allocations ?? [], [data])
  const spends = useMemo(() => data?.spending ?? [], [data])

  useEffect(() => {
    if (data) onCount?.(new Set(allocations.map((a) => a.budget_id)).size)
  }, [data, allocations, onCount])

  /** What's left in a budget across every project and spend-down. */
  const leftIn = (b: FundingBudget) => (all.data ? budgetStats(b, all.data.allocations, all.data.spending).remaining : null)

  /** One row per budget this project has money from. */
  const rows = useMemo(() => {
    const m = new Map<string, { budget: FundingBudget; allocs: FundingAllocation[]; spent: number; spends: FundingSpend[] }>()
    for (const a of allocations) {
      const b = budgetById.get(a.budget_id)
      if (!b) continue
      const r = m.get(b.id) ?? { budget: b, allocs: [], spent: 0, spends: [] }
      r.allocs.push(a)
      m.set(b.id, r)
    }
    for (const s of spends) {
      const b = budgetById.get(s.budget_id)
      if (!b) continue
      const r = m.get(b.id) ?? { budget: b, allocs: [], spent: 0, spends: [] }
      r.spent += s.amount
      r.spends.push(s)
      m.set(b.id, r)
    }
    return [...m.values()].sort(
      (a, b) =>
        (sourceById.get(a.budget.source_id)?.sort_order ?? 0) - (sourceById.get(b.budget.source_id)?.sort_order ?? 0) ||
        (a.budget.starts_on < b.budget.starts_on ? 1 : -1),
    )
  }, [allocations, spends, budgetById, sourceById])

  const allocated = allocations.reduce((a, x) => a + x.amount, 0)
  const reserveTotal = allocations.filter((a) => a.is_reserve).reduce((a, x) => a + x.amount, 0)
  const spent = spends.reduce((a, x) => a + x.amount, 0)

  const budgetsFor = (sid: string) =>
    (data?.budgets ?? []).filter((b) => b.source_id === sid).sort((a, b) => (a.starts_on < b.starts_on ? 1 : -1))

  function startAdd() {
    const first = sources.find((s) => s.active && budgetsFor(s.id).length) ?? sources.find((s) => s.active)
    setSourceId(first?.id ?? '')
    setBudgetId(first && data ? defaultBudget(data.budgets, first.id)?.id ?? '' : '')
    setAmount('')
    setReserve(false)
    setNote('')
    setAdding(true)
    setMsg(null)
  }

  async function run(q: PromiseLike<{ error: { message: string; code?: string } | null }>, after?: () => void) {
    setBusy(true)
    setMsg(null)
    const { error } = await q
    setBusy(false)
    if (error) {
      setMsg(error.code === '23505' ? 'This project already has money from that budget. Change its amount instead.' : error.message)
      return
    }
    after?.()
    reload()
    all.reload()
  }

  function add(e: FormEvent) {
    e.preventDefault()
    const n = parseMoney(amount)
    if (!budgetId) return setMsg('Pick a budget. A source needs one before money can be allocated from it.')
    if (n == null || n < 0) return setMsg('Enter an amount.')
    run(
      supabase
        .from('funding_allocations')
        .insert({ project_id: projectId, budget_id: budgetId, amount: n, is_reserve: reserve, note: note.trim() || null }),
      () => setAdding(false),
    )
  }

  function saveEdit(a: FundingAllocation) {
    const n = parseMoney(editAmount)
    if (n == null || n < 0) return setMsg('Enter an amount.')
    run(supabase.from('funding_allocations').update({ amount: n, note: editNote.trim() || null }).eq('id', a.id), () => setEditing(null))
  }

  function remove(a: FundingAllocation) {
    const s = sourceById.get(budgetById.get(a.budget_id)?.source_id ?? '')
    if (!confirm(`Take ${money(a.amount)} of ${s?.code ?? 'funding'} off this project? It goes back into the budget.`)) return
    run(supabase.from('funding_allocations').delete().eq('id', a.id))
  }

  function startSpend() {
    setSpendBudget(rows.find((r) => r.allocs.length)?.budget.id ?? '')
    setSpentOn(todayIso())
    setSpendAmount('')
    setSpendWhat('')
    setSpending(true)
    setMsg(null)
  }

  function recordSpend(e: FormEvent) {
    e.preventDefault()
    const n = parseMoney(spendAmount)
    if (!spendBudget) return setMsg('Pick which funding it was paid from.')
    if (n == null || n <= 0) return setMsg('Enter how much was spent.')
    run(
      supabase
        .from('funding_spending')
        .insert({ budget_id: spendBudget, project_id: projectId, spent_on: spentOn, amount: n, description: spendWhat.trim() || null }),
      () => setSpending(false),
    )
  }

  function removeSpend(s: FundingSpend) {
    if (!confirm(`Remove ${money(s.amount)} spent on ${niceDate(s.spent_on)}?`)) return
    run(supabase.from('funding_spending').delete().eq('id', s.id))
  }

  if (error) return <p className="error">Couldn't load funding: {error}</p>
  if (!data) return <p className="muted">Loading…</p>

  const pickedBudget = budgetById.get(budgetId)
  const pickedLeft = pickedBudget ? leftIn(pickedBudget) : null
  const budgetLabel = (b: FundingBudget) => `${sourceById.get(b.source_id)?.code ?? ''} ${b.label}`

  return (
    <div className="mt-tab">
      <section className="mt-summary" aria-label="Funding summary">
        <div className="mt-stat">
          <span className="mt-stat-label">Allocated</span>
          <span className="mt-stat-value">{allocated ? money(allocated) : '—'}</span>
          <span className="muted small">
            from {rows.length} {rows.length === 1 ? 'budget' : 'budgets'}
          </span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Spent</span>
          <span className="mt-stat-value">{spent ? money(spent) : '—'}</span>
          <span className="muted small">{allocated ? `${Math.round((spent / allocated) * 100)}% of allocated` : 'nothing recorded'}</span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Left to spend</span>
          <span className={`mt-stat-value${allocated - spent < 0 ? ' fund-over' : ''}`}>{allocated ? money(allocated - spent) : '—'}</span>
          <span className="muted small">{allocated - spent < 0 ? 'spent more than allocated' : 'allocated, not spent yet'}</span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Maintenance reserve</span>
          <span className="mt-stat-value">{reserveTotal ? money(reserveTotal) : '—'}</span>
          <span className="muted small">set aside for upkeep (Monitoring tab)</span>
        </div>
      </section>

      {msg && <p className="error">{msg}</p>}

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Funding sources</h2>
          {!adding && (
            <button type="button" className="primary" onClick={startAdd} disabled={!sources.length}>
              + Add funding
            </button>
          )}
        </div>
        <p className="muted small mt-intro">
          Money allocated here counts against the source's budget straight away, whether or not it has been spent yet.
        </p>

        {adding && (
          <form className="mt-form" onSubmit={add}>
            <div className="fund-form-grid">
              <label>
                Source
                <select
                  value={sourceId}
                  onChange={(e) => {
                    setSourceId(e.target.value)
                    setBudgetId(defaultBudget(data.budgets, e.target.value)?.id ?? '')
                  }}
                >
                  {sources
                    .filter((s) => s.active)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} · {s.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Budget
                <select value={budgetId} onChange={(e) => setBudgetId(e.target.value)}>
                  {budgetsFor(sourceId).length === 0 && <option value="">No budget yet</option>}
                  {budgetsFor(sourceId).map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label} ({niceDate(b.starts_on)} – {niceDate(b.ends_on)})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="$25,000" autoFocus />
              </label>
              <label className="span3">
                Note
                <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="Optional: cost-share agreement, what it pays for…" />
              </label>
              <label className="check span3">
                <input type="checkbox" checked={reserve} onChange={(e) => setReserve(e.target.checked)} />
                Maintenance reserve (money set aside for upkeep after it's built)
              </label>
            </div>
            {sourceId && budgetsFor(sourceId).length === 0 ? (
              <p className="warn-text small">
                {sourceById.get(sourceId)?.code} has no budget yet.{' '}
                <Link to={`/funding/${sourceId}`}>Add one on its Funding page</Link>.
              </p>
            ) : (
              pickedBudget &&
              pickedLeft != null && (
                <p className="muted small">
                  {money(pickedLeft)} left in {budgetLabel(pickedBudget)} before this.
                  {(parseMoney(amount) ?? 0) > pickedLeft && <span className="warn-text"> This is more than what's left.</span>}
                </p>
              )
            )}
            <div className="form-actions">
              <button type="submit" className="primary" disabled={busy || !budgetId}>
                {busy ? 'Saving…' : 'Add funding'}
              </button>
              <button type="button" onClick={() => setAdding(false)} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}

        {rows.length === 0 && !adding ? (
          <p className="muted small">No funding on this project yet.</p>
        ) : (
          rows.length > 0 && (
            <div className="table-scroll">
              <table className="list co-table fund-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Budget</th>
                    <th className="num">Allocated</th>
                    <th className="num">Spent</th>
                    <th className="num">Left</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => {
                    const s = sourceById.get(r.budget.source_id)
                    const alloc = r.allocs.reduce((a, x) => a + x.amount, 0)
                    const over = r.spent > alloc
                    const left = leftIn(r.budget)
                    return [
                      ...r.allocs.map((a, i) => (
                        <tr key={a.id}>
                          <td>
                            {s && (
                              <Link to={`/funding/${s.id}?budget=${r.budget.id}`} className="plain-link">
                                <SourceTag source={s} name={i === 0} />
                              </Link>
                            )}
                            {a.is_reserve && <span className="fund-reserve">Maintenance reserve</span>}
                            {a.note && editing !== a.id && <div className="muted small">{a.note}</div>}
                          </td>
                          <td className="small">
                            {r.budget.label}
                            {left != null && i === 0 && (
                              <div className={`small ${left < 0 ? 'fund-over' : 'muted'}`}>
                                {left < 0 ? `budget ${money(-left)} over` : `${money(left)} left in budget`}
                              </div>
                            )}
                          </td>
                          {editing === a.id ? (
                            <td colSpan={4}>
                              <div className="fund-inline-edit">
                                <input value={editAmount} onChange={(e) => setEditAmount(e.target.value)} inputMode="decimal" aria-label="Amount" autoFocus />
                                <input value={editNote} onChange={(e) => setEditNote(e.target.value)} placeholder="Note" aria-label="Note" />
                                <button type="button" className="primary" onClick={() => saveEdit(a)} disabled={busy}>
                                  Save
                                </button>
                                <button type="button" onClick={() => setEditing(null)}>
                                  Cancel
                                </button>
                              </div>
                            </td>
                          ) : (
                            <>
                              <td className="num mono">{money(a.amount)}</td>
                              <td className="num mono">{i === 0 ? money(r.spent) : ''}</td>
                              <td className={`num mono${over && i === 0 ? ' fund-over' : ''}`}>
                                {i === 0 ? (over ? `${money(r.spent - alloc)} over` : money(alloc - r.spent)) : ''}
                              </td>
                              <td className="nowrap">
                                <button
                                  type="button"
                                  className="link-button small"
                                  onClick={() => {
                                    setEditing(a.id)
                                    setEditAmount(String(a.amount))
                                    setEditNote(a.note ?? '')
                                  }}
                                >
                                  Change
                                </button>{' '}
                                <button type="button" className="icon-button small-x" title="Take off this project" aria-label="Take off this project" onClick={() => remove(a)}>
                                  ×
                                </button>
                              </td>
                            </>
                          )}
                        </tr>
                      )),
                      ...(r.allocs.length === 0 && s
                        ? [
                            <tr key={r.budget.id}>
                              <td>
                                <SourceTag source={s} name />
                                <div className="warn-text small">Spent without an allocation</div>
                              </td>
                              <td className="small">{r.budget.label}</td>
                              <td className="num mono">—</td>
                              <td className="num mono">{money(r.spent)}</td>
                              <td className="num mono fund-over">{money(r.spent)} over</td>
                              <td />
                            </tr>,
                          ]
                        : []),
                    ]
                  })}
                  <tr className="fund-total">
                    <td>Total</td>
                    <td />
                    <td className="num mono">{money(allocated)}</td>
                    <td className="num mono">{money(spent)}</td>
                    <td className={`num mono${allocated - spent < 0 ? ' fund-over' : ''}`}>{money(allocated - spent)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Spending on this project</h2>
          {!spending && (
            <button type="button" onClick={startSpend} disabled={!rows.length}>
              + Record spending
            </button>
          )}
        </div>
        <p className="muted small mt-intro">
          Invoices and payments, each paid from one of the budgets above. {rows.length ? '' : 'Add funding first.'}
        </p>
        {spending && (
          <form className="fund-spend-form" onSubmit={recordSpend}>
            <label>
              Paid from
              <select value={spendBudget} onChange={(e) => setSpendBudget(e.target.value)}>
                {rows.map((r) => (
                  <option key={r.budget.id} value={r.budget.id}>
                    {budgetLabel(r.budget)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Date
              <input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} required />
            </label>
            <label>
              Amount
              <input value={spendAmount} onChange={(e) => setSpendAmount(e.target.value)} inputMode="decimal" placeholder="$4,800" required autoFocus />
            </label>
            <label className="grow">
              What for
              <input value={spendWhat} onChange={(e) => setSpendWhat(e.target.value)} maxLength={500} placeholder="Contractor invoice #1042, seed mix…" />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setSpending(false)} disabled={busy}>
              Cancel
            </button>
          </form>
        )}
        {spends.length === 0 ? (
          <p className="muted small">Nothing spent yet.</p>
        ) : (
          <ul className="fund-log">
            {spends.map((s) => {
              const b = budgetById.get(s.budget_id)
              const src = b ? sourceById.get(b.source_id) : null
              return (
                <li key={s.id}>
                  <span className="fund-log-date mono small">{niceDate(s.spent_on)}</span>
                  <span className="fund-log-what">
                    {src && <SourceTag source={src} />} <span className="muted small">{b?.label}</span>
                    {s.description && <span className="small"> · {s.description}</span>}
                    {s.author_name && <span className="muted small"> · {s.author_name}</span>}
                  </span>
                  <span className="mono fund-log-amount">{money(s.amount)}</span>
                  <button type="button" className="icon-button small-x" title="Remove" aria-label="Remove this spending" onClick={() => removeSpend(s)}>
                    ×
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}
