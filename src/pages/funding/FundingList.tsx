import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import SourceForm from './SourceForm'
import { BudgetBar, BudgetLegend, BudgetLine, SourceTag } from './parts'
import { budgetStats, daysUntil, defaultBudget, isCurrent, money, moneyShort, niceDate, pct, useFunding } from './data'

/** /funding: every funding source with its current budget, and the totals across them. */
export default function FundingList() {
  const { data, error, reload } = useFunding()
  const [adding, setAdding] = useState(false)
  const [showRetired, setShowRetired] = useState(false)
  const navigate = useNavigate()

  const cards = useMemo(() => {
    if (!data) return []
    return data.sources.map((s) => {
      const b = defaultBudget(data.budgets, s.id)
      const stats = b ? budgetStats(b, data.allocations, data.spending) : null
      const budgets = data.budgets.filter((x) => x.source_id === s.id).length
      return { source: s, stats, budgets }
    })
  }, [data])

  /** Totals over budgets running today. */
  const totals = useMemo(() => {
    const t = { amount: 0, projects: 0, other: 0, spent: 0, remaining: 0, n: 0, projectIds: new Set<string>() }
    if (!data) return t
    for (const b of data.budgets) {
      if (!isCurrent(b)) continue
      const s = budgetStats(b, data.allocations, data.spending)
      t.amount += b.amount
      t.projects += s.projects
      t.other += s.other
      t.spent += s.spent
      t.remaining += s.remaining
      t.n++
      for (const l of s.lines) t.projectIds.add(l.projectId)
    }
    return t
  }, [data])

  const visible = cards.filter((c) => c.source.active || showRetired)
  const retired = cards.length - cards.filter((c) => c.source.active).length

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Funding</h1>
          <p className="muted page-intro">
            Each funding source has a budget per year (or grant period). Money allocated to a project on its Funding tab,
            and anything spent from a source that isn't on a project, comes out of that budget.
          </p>
        </div>
        <div className="form-actions">
          {!adding && (
            <button className="primary" onClick={() => setAdding(true)}>
              + Add funding source
            </button>
          )}
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!data && !error && <p className="muted">Loading…</p>}

      {adding && data && (
        <SourceForm
          source={null}
          nextSort={Math.max(0, ...data.sources.map((s) => s.sort_order)) + 10}
          onCancel={() => setAdding(false)}
          onSaved={(s) => navigate(`/funding/${s.id}`)}
        />
      )}

      {data && (
        <>
          <section className="mt-summary fund-summary" aria-label="Current budgets">
            <div className="mt-stat">
              <span className="mt-stat-label">Budgets running now</span>
              <span className="mt-stat-value">{totals.n ? moneyShort(totals.amount) : '—'}</span>
              <span className="muted small">
                {totals.n ? `${totals.n} ${totals.n === 1 ? 'budget' : 'budgets'} that include today` : 'Add a budget to a source below'}
              </span>
            </div>
            <div className="mt-stat">
              <span className="mt-stat-label">Committed to projects</span>
              <span className="mt-stat-value">{moneyShort(totals.projects)}</span>
              <span className="muted small">
                {totals.projectIds.size} {totals.projectIds.size === 1 ? 'project' : 'projects'}
              </span>
            </div>
            <div className="mt-stat">
              <span className="mt-stat-label">Spent so far</span>
              <span className="mt-stat-value">{moneyShort(totals.spent)}</span>
              <span className="muted small">
                {pct(totals.spent, totals.amount)}% of budgets · {money(totals.other)} not on a project
              </span>
            </div>
            <div className="mt-stat">
              <span className="mt-stat-label">Not yet committed</span>
              <span className={`mt-stat-value${totals.remaining < 0 ? ' fund-over' : ''}`}>{moneyShort(totals.remaining)}</span>
              <span className="muted small">free to allocate or spend</span>
            </div>
          </section>

          <div className="fund-cards">
            {visible.map(({ source: s, stats, budgets }) => {
              const left = stats ? daysUntil(stats.budget.ends_on) : 0
              return (
                <Link key={s.id} to={`/funding/${s.id}`} className={`card fund-card${s.active ? '' : ' retired'}`}>
                  <div className="fund-card-head">
                    <div>
                      <h2>
                        <SourceTag source={s} />
                      </h2>
                      <div className="fund-card-name">{s.name}</div>
                      <div className="muted small">
                        {[s.funder, s.report_cycle && `${s.report_cycle} reporting`, !s.active && 'Retired'].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                    {stats && (
                      <div className="fund-card-budget">
                        <strong>{money(stats.budget.amount)}</strong>
                        <span className="muted small">
                          {stats.budget.label} · {isCurrent(stats.budget) ? `${left} days left` : left < 0 ? 'ended' : `starts ${niceDate(stats.budget.starts_on)}`}
                        </span>
                      </div>
                    )}
                  </div>
                  {stats ? (
                    <>
                      <BudgetBar stats={stats} color={s.color} />
                      <BudgetLine stats={stats} />
                      <div className="fund-card-facts small">
                        <span>
                          <b>{money(stats.projects)}</b> to {stats.lines.length} {stats.lines.length === 1 ? 'project' : 'projects'}
                        </span>
                        <span>
                          <b>{money(stats.other)}</b> spent off-project
                        </span>
                        <span>
                          <b>{money(stats.spent)}</b> spent in all
                        </span>
                        {budgets > 1 && <span className="muted">{budgets} budgets on file</span>}
                      </div>
                    </>
                  ) : (
                    <p className="muted small fund-card-empty">No budget yet. Open it to add this year's amount.</p>
                  )}
                </Link>
              )
            })}
          </div>
          {visible.length > 0 && <BudgetLegend color="var(--muted)" />}
          {retired > 0 && (
            <button type="button" className="link-button small" onClick={() => setShowRetired(!showRetired)}>
              {showRetired ? 'Hide' : 'Show'} {retired} retired {retired === 1 ? 'source' : 'sources'}
            </button>
          )}
          {data.sources.length === 0 && (
            <p className="muted">
              No funding sources yet. Run the funding migration, or add one. <button className="link-button" onClick={reload}>Reload</button>
            </p>
          )}
        </>
      )}
    </>
  )
}
