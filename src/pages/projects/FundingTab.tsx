import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import {
  budgetStats,
  defaultBudget,
  money,
  niceDate,
  OTHER_KINDS,
  otherKindLabel,
  parseMoney,
  todayIso,
  useFunding,
  useOtherFunding,
  type FundingAllocation,
  type FundingBudget,
  type FundingSpend,
  type OtherFunding,
  type OtherKind,
  type OtherSpend,
} from '../funding/data'
import { SourceTag } from '../funding/parts'
import FundingPie, { ONE_OFF_COLORS, type PieSlice } from './FundingPie'
import PracticeMoney from './PracticeMoney'
import { useProjectPractices } from '../../lib/practices'
import { driveFileUrl, INVOICE_ACCEPT, saveInvoiceToDrive } from '../../lib/driveFolders'

/**
 * A project's Funding tab: how much it gets from each source's budget
 * (allocations, which count against that budget straight away) and what has
 * actually been spent on it. One-off funding from outside TWF's sources
 * (cost share, in-kind…) sits in the same table and adds to the project's
 * value without touching any budget.
 */
export default function FundingTab({
  projectId,
  driveFolderId,
  onCount,
}: {
  projectId: string
  /** The project's Drive folder, where attached invoices are saved (Invoices sub-folder). */
  driveFolderId?: string | null
  onCount?: (n: number) => void
}) {
  // Allocations and spending for this project; sources and budgets for all.
  const { data, error, reload } = useFunding(projectId)
  // Every allocation and spend (all projects), to show what's left in each budget.
  const all = useFunding()
  // One-off funding not from a TWF source (project_other_funding).
  const other = useOtherFunding(projectId)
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

  // One-off funding: add (otherForm 'new') or change one (its id)
  const [otherForm, setOtherForm] = useState<string | null>(null)
  const [oName, setOName] = useState('')
  const [oKind, setOKind] = useState<OtherKind>('cost_share')
  const [oAmount, setOAmount] = useState('')
  const [oNote, setONote] = useState('')

  // Record spending
  const [spending, setSpending] = useState(false)
  const [spendBudget, setSpendBudget] = useState('')
  const [spentOn, setSpentOn] = useState(todayIso())
  const [spendAmount, setSpendAmount] = useState('')
  const [spendWhat, setSpendWhat] = useState('')
  const [spendPractice, setSpendPractice] = useState('')
  const [invoice, setInvoice] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  // Attaching an invoice to a payment already in the log.
  const attachInput = useRef<HTMLInputElement>(null)
  const [attachTo, setAttachTo] = useState<FundingSpend | OtherSpend | null>(null)

  // The project's practices (Overview tab), for Money by practice and tagging payments.
  const practices = useProjectPractices(projectId)
  const practiceRows = practices.rows ?? []
  const typeById = useMemo(() => new Map(practices.types.map((t) => [t.id, t])), [practices.types])

  const sources = useMemo(() => data?.sources ?? [], [data])
  const sourceById = useMemo(() => new Map(sources.map((s) => [s.id, s])), [sources])
  const budgetById = useMemo(() => new Map((data?.budgets ?? []).map((b) => [b.id, b])), [data])
  const allocations = useMemo(() => data?.allocations ?? [], [data])
  const spends = useMemo(() => data?.spending ?? [], [data])
  const others = useMemo(() => other.rows ?? [], [other.rows])

  useEffect(() => {
    if (data && other.rows) onCount?.(new Set(allocations.map((a) => a.budget_id)).size + other.rows.length)
  }, [data, allocations, other.rows, onCount])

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
  const otherAmount = others.reduce((a, x) => a + x.amount, 0)
  const otherSpent = others.reduce((a, x) => a + x.spent, 0)
  // The whole project: TWF's sources plus one-off funding.
  const value = allocated + otherAmount
  const spentAll = spent + otherSpent

  // Pie: one slice per TWF source (all its budgets together), then each one-off.
  const slices = useMemo<PieSlice[]>(() => {
    const bySource = new Map<string, number>()
    for (const a of allocations) {
      const sid = budgetById.get(a.budget_id)?.source_id
      if (sid) bySource.set(sid, (bySource.get(sid) ?? 0) + a.amount)
    }
    const twf = sources
      .filter((src) => bySource.has(src.id))
      .map((src) => ({ key: src.id, label: src.code, sub: src.name, value: bySource.get(src.id) ?? 0, color: src.color }))
    const one = others.map((o, i) => ({
      key: o.id,
      label: o.name,
      sub: otherKindLabel(o.kind),
      value: o.amount,
      color: ONE_OFF_COLORS[i % ONE_OFF_COLORS.length],
      hatched: true,
    }))
    return [...twf, ...one]
  }, [allocations, budgetById, sources, others])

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
    setOtherForm(null)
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
    other.reload()
  }

  function startOther(o?: OtherFunding) {
    setOtherForm(o ? o.id : 'new')
    setOName(o?.name ?? '')
    setOKind(o?.kind ?? 'cost_share')
    setOAmount(o ? String(o.amount) : '')
    setONote(o?.note ?? '')
    setAdding(false)
    setMsg(null)
  }

  function saveOther(e?: FormEvent) {
    e?.preventDefault()
    const n = parseMoney(oAmount)
    if (!oName.trim()) return setMsg('Say who or what the funding is from.')
    if (n == null || n < 0) return setMsg('Enter an amount.')
    const row = { name: oName.trim(), kind: oKind, amount: n, note: oNote.trim() || null }
    run(
      otherForm === 'new'
        ? supabase.from('project_other_funding').insert({ project_id: projectId, ...row })
        : supabase.from('project_other_funding').update(row).eq('id', otherForm ?? ''),
      () => setOtherForm(null),
    )
  }

  function removeOther(o: OtherFunding) {
    if (!confirm(`Take ${o.name} (${money(o.amount)}) off this project?${o.spent ? ` Its ${money(o.spent)} of spending goes too.` : ''}`)) return
    run(supabase.from('project_other_funding').delete().eq('id', o.id))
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
    const first = rows.find((r) => r.allocs.length)
    setSpendBudget(first ? `b:${first.budget.id}` : others[0] ? `o:${others[0].id}` : '')
    setSpentOn(todayIso())
    setSpendAmount('')
    setSpendWhat('')
    const main = practiceRows.find((p) => p.is_primary) ?? (practiceRows.length === 1 ? practiceRows[0] : null)
    setSpendPractice(main?.practice_type ?? '')
    setInvoice(null)
    setSpending(true)
    setMsg(null)
  }

  /** Saves an invoice into the project's Drive folder/Invoices, named "<date> <file name>". */
  async function uploadInvoice(file: File, date: string) {
    if (!driveFolderId) throw new Error("Set this project's Google Drive folder on the Overview tab first.")
    setUploading(true)
    try {
      const saved = await saveInvoiceToDrive(driveFolderId, `${date} ${file.name}`, file)
      return { invoice_drive_file_id: saved.id, invoice_file_name: saved.name }
    } finally {
      setUploading(false)
    }
  }

  async function recordSpend(e: FormEvent) {
    e.preventDefault()
    const n = parseMoney(spendAmount)
    if (!spendBudget) return setMsg('Pick which funding it was paid from.')
    if (n == null || n <= 0) return setMsg('Enter how much was spent.')
    const [kind, id] = [spendBudget.slice(0, 1), spendBudget.slice(2)]
    setMsg(null)
    let inv = {}
    if (invoice) {
      try {
        inv = await uploadInvoice(invoice, spentOn)
      } catch (err) {
        return setMsg(`The invoice couldn't be saved to Drive, so nothing was recorded: ${err instanceof Error ? err.message : err}`)
      }
    }
    const line = { spent_on: spentOn, amount: n, description: spendWhat.trim() || null, practice_type: spendPractice || null, ...inv }
    run(
      kind === 'o'
        ? supabase.from('project_other_spending').insert({ other_funding_id: id, ...line })
        : supabase.from('funding_spending').insert({ budget_id: id, project_id: projectId, ...line }),
      () => setSpending(false),
    )
  }

  async function attachInvoice(file: File) {
    const s = attachTo
    setAttachTo(null)
    if (!s) return
    setMsg(null)
    try {
      const inv = await uploadInvoice(file, s.spent_on)
      run(supabase.from('other_funding_id' in s ? 'project_other_spending' : 'funding_spending').update(inv).eq('id', s.id))
    } catch (err) {
      setMsg(`The invoice couldn't be saved to Drive: ${err instanceof Error ? err.message : err}`)
    }
  }

  /** The invoice link on a payment, or "Attach invoice". */
  const lineInvoice = (s: FundingSpend | OtherSpend) =>
    s.invoice_drive_file_id ? (
      <a className="small fund-invoice" href={driveFileUrl(s.invoice_drive_file_id)} target="_blank" rel="noreferrer" title="Open the invoice in Drive">
        {' · '}📎 {s.invoice_file_name ?? 'Invoice'}
      </a>
    ) : driveFolderId ? (
      <>
        {' · '}
        <button
          type="button"
          className="link-button small fund-invoice"
          disabled={busy || uploading}
          onClick={() => {
            setAttachTo(s)
            attachInput.current?.click()
          }}
        >
          Attach invoice
        </button>
      </>
    ) : null

  function setLinePractice(s: FundingSpend | OtherSpend, practice: string) {
    run(
      supabase
        .from('other_funding_id' in s ? 'project_other_spending' : 'funding_spending')
        .update({ practice_type: practice || null })
        .eq('id', s.id),
    )
  }

  /** Practice picker on a payment: the project's practices, plus its current one if that has left. */
  const linePractice = (s: FundingSpend | OtherSpend) => {
    const ids = practiceRows.map((p) => p.practice_type)
    if (s.practice_type && !ids.includes(s.practice_type)) ids.push(s.practice_type)
    const t = s.practice_type ? typeById.get(s.practice_type) : null
    return (
      <span className="pm-line">
        {t && <span className="dot" style={{ background: t.color }} />}
        <select
          className={`pm-line-select${s.practice_type ? '' : ' unset'}`}
          value={s.practice_type ?? ''}
          onChange={(e) => setLinePractice(s, e.target.value)}
          disabled={busy}
          aria-label="Practice this was spent on"
        >
          <option value="">No practice</option>
          {ids.map((id) => (
            <option key={id} value={id}>
              {typeById.get(id)?.name ?? id}
            </option>
          ))}
        </select>
      </span>
    )
  }

  function removeSpend(s: FundingSpend | OtherSpend) {
    if (!confirm(`Remove ${money(s.amount)} spent on ${niceDate(s.spent_on)}?`)) return
    run(supabase.from('other_funding_id' in s ? 'project_other_spending' : 'funding_spending').delete().eq('id', s.id))
  }

  if (error) return <p className="error">Couldn't load funding: {error}</p>
  if (!data || !other.rows) return <p className="muted">Loading…</p>

  const pickedBudget = budgetById.get(budgetId)
  const pickedLeft = pickedBudget ? leftIn(pickedBudget) : null
  // TWF-budget and one-off spending together, newest first.
  const log: (FundingSpend | OtherSpend)[] = [...spends, ...other.spends].sort((a, b) =>
    a.spent_on === b.spent_on ? (a.created_at < b.created_at ? 1 : -1) : a.spent_on < b.spent_on ? 1 : -1,
  )
  const budgetLabel = (b: FundingBudget) => `${sourceById.get(b.source_id)?.code ?? ''} ${b.label}`

  return (
    <div className="mt-tab">
      <section className="mt-summary" aria-label="Funding summary">
        <div className="mt-stat">
          <span className="mt-stat-label">{otherAmount ? 'Project value' : 'Allocated'}</span>
          <span className="mt-stat-value">{value ? money(value) : '—'}</span>
          <span className="muted small">
            {otherAmount
              ? `${money(allocated)} TWF sources + ${money(otherAmount)} one-off`
              : `from ${rows.length} ${rows.length === 1 ? 'budget' : 'budgets'}`}
          </span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Spent</span>
          <span className="mt-stat-value">{spentAll ? money(spentAll) : '—'}</span>
          <span className="muted small">{value ? `${Math.round((spentAll / value) * 100)}% of ${otherAmount ? 'project value' : 'allocated'}` : 'nothing recorded'}</span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Left to spend</span>
          <span className={`mt-stat-value${value - spentAll < 0 ? ' fund-over' : ''}`}>{value ? money(value - spentAll) : '—'}</span>
          <span className="muted small">{value - spentAll < 0 ? 'spent more than allocated' : 'allocated, not spent yet'}</span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Maintenance reserve</span>
          <span className="mt-stat-value">{reserveTotal ? money(reserveTotal) : '—'}</span>
          <span className="muted small">set aside for upkeep (Monitoring tab)</span>
        </div>
      </section>

      {msg && <p className="error">{msg}</p>}

      {value > 0 && (
        <section className="card mt-card">
          <h2 className="card-title">Where the money comes from</h2>
          <FundingPie slices={slices} />
        </section>
      )}

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Funding sources</h2>
          {!adding && !otherForm && (
            <div className="fund-head-actions">
              <button type="button" onClick={() => startOther()} disabled={other.missing} title="Cost share, in-kind or other money that isn't one of TWF's funding sources">
                + Add one-off
              </button>
              <button type="button" className="primary" onClick={startAdd} disabled={!sources.length}>
                + Add funding
              </button>
            </div>
          )}
        </div>
        <p className="muted small mt-intro">
          Money allocated from a TWF funding source counts against its budget straight away, whether or not it has been spent yet. One-off
          funding (a landowner's or partner's cost share, in-kind work) adds to the project's value without touching any budget.
        </p>
        {other.missing && (
          <p className="warn-text small">One-off funding needs the 20261211000000_project_other_funding.sql and 20261211010000_project_other_spending.sql migrations run in Supabase.</p>
        )}

        {otherForm === 'new' && (
          <form className="mt-form" onSubmit={saveOther}>
            <div className="fund-form-grid">
              <label className="span2">
                From
                <input value={oName} onChange={(e) => setOName(e.target.value)} maxLength={200} placeholder="Smith Farms cost share" autoFocus />
              </label>
              <label>
                Kind
                <select value={oKind} onChange={(e) => setOKind(e.target.value as OtherKind)}>
                  {OTHER_KINDS.map((k) => (
                    <option key={k.id} value={k.id}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Amount
                <input value={oAmount} onChange={(e) => setOAmount(e.target.value)} inputMode="decimal" placeholder="$15,000" />
              </label>
              <label className="span4">
                Note
                <input value={oNote} onChange={(e) => setONote(e.target.value)} maxLength={2000} placeholder="Optional: what it covers, agreement date…" />
              </label>
            </div>
            <p className="muted small">Not one of TWF's funding sources: it won't show on the Funding pages or use any budget. Record what's spent from it under Spending on this project.</p>
            <div className="form-actions">
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Add one-off funding'}
              </button>
              <button type="button" onClick={() => setOtherForm(null)} disabled={busy}>
                Cancel
              </button>
            </div>
          </form>
        )}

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

        {rows.length === 0 && others.length === 0 && !adding && !otherForm ? (
          <p className="muted small">No funding on this project yet.</p>
        ) : (
          (rows.length > 0 || others.length > 0) && (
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
                  {others.length > 0 && rows.length > 0 && (
                    <tr className="fund-subtotal">
                      <td>TWF funding sources</td>
                      <td />
                      <td className="num mono">{money(allocated)}</td>
                      <td className="num mono">{money(spent)}</td>
                      <td className={`num mono${allocated - spent < 0 ? ' fund-over' : ''}`}>{money(allocated - spent)}</td>
                      <td />
                    </tr>
                  )}
                  {others.map((o) => (
                    <tr key={o.id} className="fund-other">
                      <td>
                        <span className="fund-tag">
                          <span className="fund-offproject">{otherKindLabel(o.kind)}</span>
                          <strong>{o.name}</strong>
                        </span>
                        {o.note && otherForm !== o.id && <div className="muted small">{o.note}</div>}
                      </td>
                      <td className="small muted">One-off, not a TWF budget</td>
                      {otherForm === o.id ? (
                        <td colSpan={4}>
                          <form className="fund-inline-edit" onSubmit={saveOther}>
                            <input value={oName} onChange={(e) => setOName(e.target.value)} placeholder="From" aria-label="From" maxLength={200} autoFocus />
                            <select value={oKind} onChange={(e) => setOKind(e.target.value as OtherKind)} aria-label="Kind">
                              {OTHER_KINDS.map((k) => (
                                <option key={k.id} value={k.id}>
                                  {k.label}
                                </option>
                              ))}
                            </select>
                            <input className="fund-money" value={oAmount} onChange={(e) => setOAmount(e.target.value)} inputMode="decimal" placeholder="Amount" aria-label="Amount" />
                            <input value={oNote} onChange={(e) => setONote(e.target.value)} placeholder="Note" aria-label="Note" maxLength={2000} />
                            <button type="submit" className="primary" disabled={busy}>
                              Save
                            </button>
                            <button type="button" onClick={() => setOtherForm(null)}>
                              Cancel
                            </button>
                          </form>
                        </td>
                      ) : (
                        <>
                          <td className="num mono">{money(o.amount)}</td>
                          <td className="num mono">{money(o.spent)}</td>
                          <td className={`num mono${o.spent > o.amount ? ' fund-over' : ''}`}>
                            {o.spent > o.amount ? `${money(o.spent - o.amount)} over` : money(o.amount - o.spent)}
                          </td>
                          <td className="nowrap">
                            <button type="button" className="link-button small" onClick={() => startOther(o)}>
                              Change
                            </button>{' '}
                            <button type="button" className="icon-button small-x" title="Take off this project" aria-label="Take off this project" onClick={() => removeOther(o)}>
                              ×
                            </button>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                  <tr className="fund-total">
                    <td>{others.length ? 'Project total' : 'Total'}</td>
                    <td />
                    <td className="num mono">{money(value)}</td>
                    <td className="num mono">{money(spentAll)}</td>
                    <td className={`num mono${value - spentAll < 0 ? ' fund-over' : ''}`}>{money(value - spentAll)}</td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      {practices.rows && (
        <PracticeMoney
          projectId={projectId}
          value={value}
          lines={log}
          types={practices.types}
          practices={practiceRows}
          onChanged={() => {
            reload()
            other.reload()
          }}
        />
      )}

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Spending on this project</h2>
          {!spending && (
            <button type="button" onClick={startSpend} disabled={!rows.length && !others.length}>
              + Record spending
            </button>
          )}
        </div>
        <p className="muted small mt-intro">
          Invoices and payments, each paid from one of the funding sources above (a TWF budget or a one-off). {rows.length || others.length ? '' : 'Add funding first.'}
        </p>
        {spending && (
          <form className="fund-spend-form" onSubmit={recordSpend}>
            <label>
              Paid from
              <select value={spendBudget} onChange={(e) => setSpendBudget(e.target.value)}>
                {rows.length > 0 && (
                  <optgroup label="TWF budgets">
                    {rows.map((r) => (
                      <option key={r.budget.id} value={`b:${r.budget.id}`}>
                        {budgetLabel(r.budget)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {others.length > 0 && (
                  <optgroup label="One-off">
                    {others.map((o) => (
                      <option key={o.id} value={`o:${o.id}`}>
                        {o.name}
                      </option>
                    ))}
                  </optgroup>
                )}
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
            <label>
              Practice
              <select value={spendPractice} onChange={(e) => setSpendPractice(e.target.value)}>
                <option value="">{practiceRows.length ? 'No practice' : 'No practices yet'}</option>
                {practiceRows.map((p) => (
                  <option key={p.practice_type} value={p.practice_type}>
                    {typeById.get(p.practice_type)?.name ?? p.practice_type}
                  </option>
                ))}
              </select>
            </label>
            <label className="fund-invoice-pick">
              Invoice
              {driveFolderId ? (
                <input type="file" accept={INVOICE_ACCEPT} onChange={(e) => setInvoice(e.target.files?.[0] ?? null)} />
              ) : (
                <span className="muted small">Set the project's Drive folder on Overview to attach one.</span>
              )}
            </label>
            <button type="submit" className="primary" disabled={busy || uploading}>
              {uploading ? 'Saving invoice to Drive…' : busy ? 'Saving…' : 'Save'}
            </button>
            <button type="button" onClick={() => setSpending(false)} disabled={busy || uploading}>
              Cancel
            </button>
          </form>
        )}
        {log.length === 0 ? (
          <p className="muted small">Nothing spent yet.</p>
        ) : (
          <>
            <input
              ref={attachInput}
              type="file"
              accept={INVOICE_ACCEPT}
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) attachInvoice(f)
                else setAttachTo(null)
              }}
            />
            {uploading && !spending && <p className="muted small">Saving the invoice to Drive…</p>}
            <ul className="fund-log pm-log">
              {log.map((s) => {
                if ('other_funding_id' in s) {
                  const o = others.find((x) => x.id === s.other_funding_id)
                  return (
                    <li key={s.id}>
                      <span className="fund-log-date mono small">{niceDate(s.spent_on)}</span>
                      <span className="fund-log-what">
                        {o && <span className="fund-offproject">{otherKindLabel(o.kind)}</span>} <strong className="small">{o?.name}</strong>
                        {s.description && <span className="small"> · {s.description}</span>}
                        {s.author_name && <span className="muted small"> · {s.author_name}</span>}
                        {lineInvoice(s)}
                      </span>
                      {linePractice(s)}
                      <span className="mono fund-log-amount">{money(s.amount)}</span>
                      <button type="button" className="icon-button small-x" title="Remove" aria-label="Remove this spending" onClick={() => removeSpend(s)}>
                        ×
                      </button>
                    </li>
                  )
                }
                const b = budgetById.get(s.budget_id)
                const src = b ? sourceById.get(b.source_id) : null
                return (
                  <li key={s.id}>
                    <span className="fund-log-date mono small">{niceDate(s.spent_on)}</span>
                    <span className="fund-log-what">
                      {src && <SourceTag source={src} />} <span className="muted small">{b?.label}</span>
                      {s.description && <span className="small"> · {s.description}</span>}
                      {s.author_name && <span className="muted small"> · {s.author_name}</span>}
                        {lineInvoice(s)}
                    </span>
                    {linePractice(s)}
                    <span className="mono fund-log-amount">{money(s.amount)}</span>
                    <button type="button" className="icon-button small-x" title="Remove" aria-label="Remove this spending" onClick={() => removeSpend(s)}>
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </div>
  )
}
