import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useStages } from '../../lib/stages'
import SourceForm from './SourceForm'
import PeriodFilter, { inPeriod, periodLabel, usePeriod } from './PeriodFilter'
import SpendingLog from './SpendingLog'
import { exportSpending } from './exportSheet'
import { BudgetBar, BudgetLegend, BudgetLine } from './parts'
import {
  BUDGET_COLUMNS,
  budgetStats,
  daysUntil,
  defaultBudget,
  isCurrent,
  money,
  niceDate,
  parseMoney,
  pct,
  todayIso,
  useFunding,
  type FundingBudget,
} from './data'

type ProjectRow = { id: string; name: string; stage_id: string | null; program_id: string | null }

/** Form for a new or existing budget (label, dates, amount). */
function BudgetForm({
  sourceId,
  budget,
  suggest,
  onSaved,
  onCancel,
  onDelete,
}: {
  sourceId: string
  budget: FundingBudget | null
  suggest: { label: string; starts_on: string; ends_on: string }
  onSaved: (b: FundingBudget) => void
  onCancel?: () => void
  onDelete?: () => void
}) {
  const [label, setLabel] = useState(budget?.label ?? suggest.label)
  const [starts, setStarts] = useState(budget?.starts_on ?? suggest.starts_on)
  const [ends, setEnds] = useState(budget?.ends_on ?? suggest.ends_on)
  const [amount, setAmount] = useState(budget ? String(budget.amount) : '')
  const [notes, setNotes] = useState(budget?.notes ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    const n = parseMoney(amount)
    if (n == null || n < 0) return setError('Enter the budget amount.')
    if (!label.trim()) return setError('Give the budget a name, like 2026.')
    if (ends < starts) return setError('The end date is before the start date.')
    setBusy(true)
    setError(null)
    const row = { label: label.trim(), starts_on: starts, ends_on: ends, amount: n, notes: notes.trim() || null }
    const q = budget
      ? supabase.from('funding_budgets').update(row).eq('id', budget.id)
      : supabase.from('funding_budgets').insert({ ...row, source_id: sourceId })
    const { data, error } = await q.select(BUDGET_COLUMNS).single()
    setBusy(false)
    if (error) return setError(error.message)
    onSaved({ ...(data as FundingBudget), amount: Number((data as FundingBudget).amount) })
  }

  return (
    <form className="mt-form fund-budget-form" onSubmit={save}>
      <div className="fund-form-grid">
        <label>
          Budget
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="2026" required />
        </label>
        <label>
          Amount
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="$150,000" required />
        </label>
        <label>
          From
          <input type="date" value={starts} onChange={(e) => setStarts(e.target.value)} required />
        </label>
        <label>
          To
          <input type="date" value={ends} onChange={(e) => setEnds(e.target.value)} required />
        </label>
        <label className="span4">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="Grant agreement number, award letter…" />
        </label>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : budget ? 'Save budget' : 'Add budget'}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
        )}
        {onDelete && (
          <button type="button" className="danger" onClick={onDelete} disabled={busy}>
            Delete budget
          </button>
        )}
      </div>
    </form>
  )
}

/** /funding/:id: one source, its budgets, the projects using it and its spend-downs. */
export default function SourcePage() {
  const { id } = useParams()
  const { data, error, reload } = useFunding()
  const [msg, setError] = useState<string | null>(null)
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const stageLists = useStages()
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(false)
  const [budgetForm, setBudgetForm] = useState<'new' | 'edit' | null>(null)
  const [period, setPeriod] = usePeriod()
  // Spend-down form
  const [spentOn, setSpentOn] = useState(todayIso())
  const [amount, setAmount] = useState('')
  const [what, setWhat] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase
      .from('projects')
      .select('id, name, stage_id, program_id')
      .then(({ data }) => setProjects((data ?? []) as ProjectRow[]))
  }, [])
  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects])

  const source = data?.sources.find((s) => s.id === id) ?? null
  const budgets = useMemo(
    () => (data?.budgets ?? []).filter((b) => b.source_id === id).sort((a, b) => (a.starts_on < b.starts_on ? 1 : -1)),
    [data, id],
  )
  const picked = params.get('budget')
  const budget = budgets.find((b) => b.id === picked) ?? (data && id ? defaultBudget(data.budgets, id) : null)
  const stats = budget && data ? budgetStats(budget, data.allocations, data.spending) : null
  const spending = (data?.spending ?? []).filter((s) => budget && s.budget_id === budget.id)
  const budgetIds = new Set(budgets.map((b) => b.id))
  const sourceSpending = (data?.spending ?? []).filter((x) => budgetIds.has(x.budget_id))
  const periodItems = sourceSpending.filter((x) => inPeriod(x.spent_on, period))
  const periodTotal = periodItems.reduce((a, x) => a + x.amount, 0)
  const periodOnProjects = periodItems.filter((x) => x.project_id).reduce((a, x) => a + x.amount, 0)
  const periodBudgets = budgets
    .filter((b) => periodItems.some((x) => x.budget_id === b.id))
    .map((b) => b.label)
    .join(', ')
  const projectNames = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const otherCount = spending.filter((s) => !s.project_id).length

  /** Next budget suggestion: the year after the newest one, or this year. */
  const suggest = useMemo(() => {
    const newest = budgets[0]
    const y = newest ? Number(newest.ends_on.slice(0, 4)) + (newest.ends_on.slice(5) === '12-31' ? 1 : 0) : Number(todayIso().slice(0, 4))
    return { label: String(y), starts_on: `${y}-01-01`, ends_on: `${y}-12-31` }
  }, [budgets])

  if (error) return <p className="error">{error}</p>
  if (!data) return <p className="muted">Loading…</p>
  if (!source)
    return (
      <p className="muted">
        That funding source doesn't exist. <Link to="/funding">All funding</Link>
      </p>
    )

  const pickBudget = (b: string) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev)
        n.set('budget', b)
        return n
      },
      { replace: true },
    )

  async function deleteBudget() {
    if (!budget || !stats) return
    if (stats.lines.length || spending.length)
      return setError(`${budget.label} still has project allocations or spending. Remove those first.`)
    if (!confirm(`Delete the ${budget.label} budget for ${source!.code}?`)) return
    const { error } = await supabase.from('funding_budgets').delete().eq('id', budget.id)
    if (error) return setError(error.message)
    setBudgetForm(null)
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      n.delete('budget')
      return n
    }, { replace: true })
    reload()
  }

  async function spendDown(e: FormEvent) {
    e.preventDefault()
    if (!budget) return
    const n = parseMoney(amount)
    if (n == null || n <= 0) return setError('Enter how much was spent.')
    if (!what.trim()) return setError('Say what the money was for.')
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('funding_spending')
      .insert({ budget_id: budget.id, project_id: null, spent_on: spentOn, amount: n, description: what.trim() })
    setBusy(false)
    if (error) return setError(error.message)
    setAmount('')
    setWhat('')
    reload()
  }

  async function removeSpend(sid: string, label: string) {
    if (!confirm(`Remove "${label}"? The money goes back into the budget.`)) return
    const { error } = await supabase.from('funding_spending').delete().eq('id', sid)
    if (error) return setError(error.message)
    reload()
  }

  const after = (b: FundingBudget) =>
    isCurrent(b) ? `${daysUntil(b.ends_on)} days left` : b.ends_on < todayIso() ? 'ended' : `starts ${niceDate(b.starts_on)}`

  return (
    <div className="fund-page">
      <p className="small">
        <Link to="/funding">← All funding</Link>
      </p>
      {editing ? (
        <SourceForm
          source={source}
          onCancel={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            reload()
          }}
        />
      ) : (
        <div className="page-head">
          <div>
            <h1 className="fund-title">
              <span className="swatch big" style={{ background: source.color }} />
              {source.code} <span className="fund-title-name">{source.name}</span>
            </h1>
            <p className="muted">
              {[source.funder, source.report_cycle && `${source.report_cycle} reporting`, !source.active && 'Retired'].filter(Boolean).join(' · ')}
            </p>
            {source.notes && <p className="small fund-notes">{source.notes}</p>}
          </div>
          <div className="form-actions">
            <button onClick={() => setEditing(true)}>Edit source</button>
          </div>
        </div>
      )}

      {msg && <p className="error">{msg}</p>}
      <div className="pill-row fund-budget-pills" role="group" aria-label="Budget">
        <span className="pill-label">Budget</span>
        {budgets.map((b) => (
          <button
            key={b.id}
            className={`pill${budget?.id === b.id ? ' on' : ''}`}
            aria-pressed={budget?.id === b.id}
            onClick={() => {
              pickBudget(b.id)
              setBudgetForm(null)
            }}
            title={`${niceDate(b.starts_on)} – ${niceDate(b.ends_on)}`}
          >
            {b.label} <span className="pill-count">{money(b.amount)}</span>
          </button>
        ))}
        {budgetForm !== 'new' && (
          <button className="pill" onClick={() => setBudgetForm('new')}>
            + Add budget
          </button>
        )}
      </div>

      {(budgetForm === 'new' || budgets.length === 0) && (
        <section className="card mt-card">
          <h2 className="card-title">{budgets.length ? `New ${source.code} budget` : `Add ${source.code}'s first budget`}</h2>
          <p className="muted small mt-intro">
            Usually one per year. Use the grant's own dates if it runs longer (a 3-year award is one budget).
          </p>
          <BudgetForm
            key={suggest.label}
            sourceId={source.id}
            budget={null}
            suggest={suggest}
            onCancel={budgets.length ? () => setBudgetForm(null) : undefined}
            onSaved={(b) => {
              setBudgetForm(null)
              pickBudget(b.id)
              reload()
            }}
          />
        </section>
      )}

      {budget && stats && budgetForm !== 'new' && (
        <>
          <section className="card mt-card fund-overview">
            <div className="mt-head">
              <h2 className="card-title">
                {budget.label} budget{' '}
                <span className="muted small">
                  {niceDate(budget.starts_on)} – {niceDate(budget.ends_on)} · {after(budget)}
                </span>
              </h2>
              {budgetForm !== 'edit' && <button onClick={() => setBudgetForm('edit')}>Edit budget</button>}
            </div>
            {budgetForm === 'edit' && (
              <BudgetForm
                key={budget.id}
                sourceId={source.id}
                budget={budget}
                suggest={suggest}
                onCancel={() => setBudgetForm(null)}
                onDelete={deleteBudget}
                onSaved={() => {
                  setBudgetForm(null)
                  reload()
                }}
              />
            )}
            {budget.notes && <p className="small muted mt-intro">{budget.notes}</p>}
            <div className="fund-stats">
              <div>
                <span className="mt-stat-label">Budget</span>
                <span className="mt-stat-value">{money(budget.amount)}</span>
              </div>
              <div>
                <span className="mt-stat-label">Committed to projects</span>
                <span className="mt-stat-value">{money(stats.projects)}</span>
                <span className="muted small">
                  {stats.lines.length} {stats.lines.length === 1 ? 'project' : 'projects'}
                </span>
              </div>
              <div>
                <span className="mt-stat-label">Spent, not on a project</span>
                <span className="mt-stat-value">{money(stats.other)}</span>
                <span className="muted small">
                  {otherCount} {otherCount === 1 ? 'spend-down' : 'spend-downs'}
                </span>
              </div>
              <div>
                <span className="mt-stat-label">Left</span>
                <span className={`mt-stat-value${stats.remaining < 0 ? ' fund-over' : ''}`}>{money(stats.remaining)}</span>
                <span className="muted small">{pct(Math.max(stats.remaining, 0), budget.amount)}% of the budget</span>
              </div>
            </div>
            <BudgetBar stats={stats} color={source.color} />
            <BudgetLine stats={stats} />
            <BudgetLegend color={source.color} />
            <p className="muted small mt-intro">
              Actually spent so far: <strong>{money(stats.spent)}</strong> ({pct(stats.spent, budget.amount)}% of the budget),
              {' '}{money(stats.spent - stats.other)} on projects and {money(stats.other)} off-project.
            </p>
          </section>

          <section className="card mt-card">
            <div className="mt-head">
              <h2 className="card-title">Projects using {source.code}</h2>
              <span className="muted small">Allocate from a project's Funding tab</span>
            </div>
            {stats.lines.length === 0 ? (
              <p className="muted small">No project has money from this budget yet.</p>
            ) : (
              <div className="table-scroll">
                <table className="list co-table fund-table">
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Stage</th>
                      <th className="num">Allocated</th>
                      <th className="num">Spent</th>
                      <th className="num">Left on project</th>
                      {period && <th className="num">Spent in {periodLabel(period)}</th>}
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {stats.lines.map((l) => {
                      const p = projectById.get(l.projectId)
                      const over = l.spent > l.allocated
                      return (
                        <tr key={l.projectId}>
                          <td>
                            <Link to={`/projects/${l.projectId}?tab=funding`}>
                              <strong>{p?.name ?? 'Project'}</strong>
                            </Link>
                            {l.reserve > 0 && (
                              <span className="fund-reserve" title="Set aside for maintenance">
                                {money(l.reserve)} reserve
                              </span>
                            )}
                          </td>
                          <td className="small muted">{p ? stageLists.name(p.stage_id) : ''}</td>
                          <td className="num mono">{money(l.allocated)}</td>
                          <td className="num mono">{money(l.spent)}</td>
                          <td className={`num mono${over ? ' fund-over' : ''}`}>
                            {over ? `${money(l.spent - l.allocated)} over` : money(l.allocated - l.spent)}
                          </td>
                          {period && (
                            <td className="num mono">
                              {money(periodItems.filter((x) => x.project_id === l.projectId).reduce((a, x) => a + x.amount, 0))}
                            </td>
                          )}
                          <td>
                            <span className={`meter${over ? ' warn' : ''}`}>
                              <i style={{ width: `${Math.min(100, pct(l.spent, l.allocated || l.spent))}%` }} />
                            </span>
                          </td>
                        </tr>
                      )
                    })}
                    <tr className="fund-total">
                      <td>Total</td>
                      <td />
                      <td className="num mono">{money(stats.lines.reduce((a, l) => a + l.allocated, 0))}</td>
                      <td className="num mono">{money(stats.lines.reduce((a, l) => a + l.spent, 0))}</td>
                      <td />
                      {period && <td className="num mono">{money(periodOnProjects)}</td>}
                      <td />
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card mt-card">
            <div className="mt-head">
              <h2 className="card-title">Spend down {source.code}</h2>
            </div>
            <p className="muted small mt-intro">
              Money spent from {source.code} that isn't for one project (outreach, supplies, tee shirts…). It comes straight
              out of the {budget.label} budget. Spending on a project is recorded on that project's Funding tab.
            </p>
            <form className="fund-spend-form" onSubmit={spendDown}>
              <label>
                Date
                <input type="date" value={spentOn} onChange={(e) => setSpentOn(e.target.value)} required />
              </label>
              <label>
                Amount
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="$1,200" required />
              </label>
              <label className="grow">
                What for
                <input value={what} onChange={(e) => setWhat(e.target.value)} maxLength={500} placeholder="TWF tee shirts for volunteer day" required />
              </label>
              <button type="submit" className="primary" disabled={busy}>
                {busy ? 'Saving…' : 'Spend down'}
              </button>
            </form>
            {stats.remaining > 0 && parseMoney(amount) != null && (parseMoney(amount) ?? 0) > stats.remaining && (
              <p className="warn-text small">That's more than the {money(stats.remaining)} left in this budget.</p>
            )}

          </section>

          <section className="card mt-card fund-period-card" aria-label="Spending by period">
            <div className="mt-head">
              <h2 className="card-title">{source.code} spending by period</h2>
              <button
                type="button"
                onClick={() => exportSpending(data, period, projectNames, [source.id], `TWF ${source.code}`)}
                disabled={periodItems.length === 0}
                title="Line items and totals by project, as an Excel file"
              >
                ⤓ Export spreadsheet
              </button>
            </div>
            <PeriodFilter period={period} onChange={setPeriod} dates={sourceSpending.map((x) => x.spent_on)} />
            <div className="fund-stats">
              <div>
                <span className="mt-stat-label">Expended in {periodLabel(period)}</span>
                <span className="mt-stat-value">{money(periodTotal)}</span>
              </div>
              <div>
                <span className="mt-stat-label">On projects</span>
                <span className="mt-stat-value">{money(periodOnProjects)}</span>
              </div>
              <div>
                <span className="mt-stat-label">Not on a project</span>
                <span className="mt-stat-value">{money(periodTotal - periodOnProjects)}</span>
              </div>
              <div>
                <span className="mt-stat-label">Budgets</span>
                <span className="mt-stat-value small-value">{periodBudgets || '—'}</span>
              </div>
            </div>
            <SpendingLog items={periodItems} data={data} projectNames={projectNames} onRemove={(x) => removeSpend(x.id, x.description ?? money(x.amount))} />
          </section>
        </>
      )}
    </div>
  )
}

