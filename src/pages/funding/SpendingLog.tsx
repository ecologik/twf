import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { FundingData, FundingSpend } from './data'
import { money, niceDate } from './data'
import { SourceTag } from './parts'
import { usePracticeTypes } from '../../lib/practices'

const FIRST = 20

/** Spending line items, newest first, with On projects / Not on a project pills. */
export default function SpendingLog({
  items,
  data,
  projectNames,
  showSource,
  onRemove,
  title = 'Line items',
}: {
  items: FundingSpend[]
  data: FundingData
  projectNames: Map<string, string>
  showSource?: boolean
  /** Lets off-project spend-downs be removed. */
  onRemove?: (s: FundingSpend) => void
  title?: string
}) {
  const [filter, setFilter] = useState<'all' | 'projects' | 'other'>('all')
  const [all, setAll] = useState(false)
  const { types } = usePracticeTypes()
  const practiceById = new Map(types.map((t) => [t.id, t]))
  const budgetById = new Map(data.budgets.map((b) => [b.id, b]))
  const sourceById = new Map(data.sources.map((s) => [s.id, s]))
  const shown = items.filter((s) => (filter === 'all' ? true : filter === 'projects' ? !!s.project_id : !s.project_id))
  const list = all ? shown : shown.slice(0, FIRST)
  const sum = shown.reduce((a, x) => a + x.amount, 0)

  return (
    <>
      <div className="mt-head fund-log-head">
        <h3 className="card-title">
          {title} <span className="muted small">{shown.length} · {money(sum)}</span>
        </h3>
        <div className="pill-row" role="group" aria-label="Show">
          {(
            [
              ['all', 'All'],
              ['projects', 'On projects'],
              ['other', 'Not on a project'],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={`pill${filter === k ? ' on' : ''}`} aria-pressed={filter === k} onClick={() => setFilter(k)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      {shown.length === 0 ? (
        <p className="muted small">Nothing spent in this period.</p>
      ) : (
        <ul className="fund-log">
          {list.map((s) => {
            const b = budgetById.get(s.budget_id)
            const src = b ? sourceById.get(b.source_id) : null
            return (
              <li key={s.id}>
                <span className="fund-log-date mono small">{niceDate(s.spent_on)}</span>
                <span className="fund-log-what">
                  {showSource && src && (
                    <>
                      <SourceTag source={src} />{' '}
                    </>
                  )}
                  <span className="muted small">{b?.label} · </span>
                  {s.project_id ? (
                    <Link to={`/projects/${s.project_id}?tab=funding`}>{projectNames.get(s.project_id) ?? 'Project'}</Link>
                  ) : (
                    <span className="fund-offproject">Not on a project</span>
                  )}
                  {s.practice_type && practiceById.has(s.practice_type) && (
                    <span className="type-tag small pm-log-tag">
                      {' · '}
                      <span className="swatch" style={{ background: practiceById.get(s.practice_type)!.color }} />
                      {practiceById.get(s.practice_type)!.name}
                    </span>
                  )}
                  {s.description && <span className="small"> · {s.description}</span>}
                  {s.author_name && <span className="muted small"> · {s.author_name}</span>}
                </span>
                <span className="mono fund-log-amount">{money(s.amount)}</span>
                {onRemove && !s.project_id ? (
                  <button
                    type="button"
                    className="icon-button small-x"
                    title="Remove this spend-down"
                    aria-label="Remove this spend-down"
                    onClick={() => onRemove(s)}
                  >
                    ×
                  </button>
                ) : (
                  <span />
                )}
              </li>
            )
          })}
        </ul>
      )}
      {shown.length > FIRST && (
        <button type="button" className="link-button small fund-more" onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${shown.length}`}
        </button>
      )}
    </>
  )
}
