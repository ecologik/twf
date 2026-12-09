import { Link } from 'react-router-dom'
import type { Stage } from '../../lib/stages'

/** Little bars (one per stage in the project's list) and the stage name, for the Projects table. */
export function StageCell({ stageId, list }: { stageId: string; list: Stage[] }) {
  const step = list.findIndex((s) => s.id === stageId) + 1
  return (
    <span className="stage-cell">
      <span className="stage-mini" aria-hidden="true">
        {list.map((s, i) => (
          <span key={s.id} className={i < step ? 'on' : ''} />
        ))}
      </span>
      <span>{list[step - 1]?.name ?? '—'}</span>
    </span>
  )
}

/**
 * The project page's stage rail: the stages of the project's program (or the
 * default list). Click a step to move the project there.
 */
export default function StageBar({
  stageId,
  list,
  programId,
  programName,
  busy,
  error,
  onChange,
}: {
  stageId: string | null
  list: Stage[]
  programId: string | null
  /** Set when the program has its own stages. */
  programName?: string | null
  busy?: boolean
  error?: string | null
  onChange: (id: string) => void
}) {
  const step = list.findIndex((s) => s.id === stageId) + 1
  return (
    <section className="card stage-card">
      <div className="stage-head">
        <h2 className="card-title">Stage</h2>
        <span className="muted small">
          {step > 0 && `${step} of ${list.length} · `}
          {programName ? `${programName} stages` : 'Default stages'} · click a step to move the project ·{' '}
          <Link to={programId ? `/admin/stages?program=${programId}` : '/admin/stages'}>Edit stages</Link>
        </span>
      </div>
      <div className="stage-track" role="group" aria-label="Project stage" style={{ gridTemplateColumns: `repeat(${list.length}, 1fr)` }}>
        {list.map((s, i) => (
          <button
            key={s.id}
            type="button"
            className={`stage-seg ${i + 1 < step ? 'done' : i + 1 === step ? 'here' : 'todo'}`}
            aria-current={i + 1 === step ? 'step' : undefined}
            title={`Move to ${s.name}`}
            disabled={busy}
            onClick={() => i + 1 !== step && onChange(s.id)}
          >
            <span className="stage-fill" />
            <span className="stage-lab">{s.name}</span>
          </button>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
    </section>
  )
}
