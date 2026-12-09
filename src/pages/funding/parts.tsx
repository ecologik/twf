import type { BudgetStats, FundingSource } from './data'
import { money, pct } from './data'

/** Coloured square + code, e.g. ■ LARE. */
export function SourceTag({ source, name }: { source: Pick<FundingSource, 'code' | 'color' | 'name'>; name?: boolean }) {
  return (
    <span className="fund-tag" title={source.name}>
      <span className="swatch" style={{ background: source.color }} />
      <strong>{source.code}</strong>
      {name && <span className="muted"> {source.name}</span>}
    </span>
  )
}

/**
 * One budget as a bar: spent on projects (solid), committed to projects but
 * not spent yet (pale), spent off-project (striped), and what's left (empty).
 * Over budget, the bar fills and turns red at the end.
 */
export function BudgetBar({ stats, color, thin }: { stats: BudgetStats; color: string; thin?: boolean }) {
  const total = Math.max(stats.budget.amount, stats.used, 1)
  const projectSpent = stats.lines.reduce((a, l) => a + l.spent, 0)
  const projectCommitted = stats.projects - projectSpent
  const parts = [
    { key: 'spent', v: projectSpent, style: { background: color }, label: 'Spent on projects' },
    { key: 'committed', v: projectCommitted, style: { background: color, opacity: 0.4 }, label: 'Committed to projects, not spent yet' },
    {
      key: 'other',
      v: stats.other,
      style: { background: `repeating-linear-gradient(135deg, ${color} 0 4px, color-mix(in srgb, ${color} 45%, transparent) 4px 7px)` },
      label: 'Spent, not on a project',
    },
  ]
  return (
    <div className={`fund-bar${thin ? ' thin' : ''}`} role="img" aria-label={`${money(stats.used)} of ${money(stats.budget.amount)} used`}>
      {parts.map((p) =>
        p.v > 0 ? (
          <span key={p.key} style={{ ...p.style, width: `${(p.v / total) * 100}%` }} title={`${p.label}: ${money(p.v)}`} />
        ) : null,
      )}
      {stats.remaining < 0 && (
        <span className="fund-bar-over" style={{ width: `${(-stats.remaining / total) * 100}%` }} title={`Over budget by ${money(-stats.remaining)}`} />
      )}
    </div>
  )
}

export function BudgetLegend({ color }: { color: string }) {
  return (
    <div className="fund-legend small muted">
      <span><i style={{ background: color }} />Spent on projects</span>
      <span><i style={{ background: color, opacity: 0.4 }} />Committed, not spent</span>
      <span>
        <i style={{ background: `repeating-linear-gradient(135deg, ${color} 0 3px, color-mix(in srgb, ${color} 45%, transparent) 3px 5px)` }} />
        Spent, not on a project
      </span>
      <span><i className="empty" />Left</span>
    </div>
  )
}

/** Used / left line under a bar. */
export function BudgetLine({ stats }: { stats: BudgetStats }) {
  return (
    <div className="fund-bar-line small">
      <span>
        {money(stats.used)} used · {pct(stats.used, stats.budget.amount)}%
      </span>
      <span className={stats.remaining < 0 ? 'fund-over' : ''}>
        {stats.remaining < 0 ? `${money(-stats.remaining)} over budget` : `${money(stats.remaining)} left`}
      </span>
    </div>
  )
}
