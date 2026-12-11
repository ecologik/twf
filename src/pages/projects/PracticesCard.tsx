import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { usePracticeTypes } from '../../lib/practices'

export type ProjectPractice = {
  practice_type: string
  picked: boolean
  from_load_model: boolean
  from_map: boolean
  is_primary: boolean
}

/**
 * The practices this project uses (public.project_practices), as pills of
 * every practice type. Ones from the load model or the Map tab are on
 * automatically; staff click any other to add or remove it, and ★ marks the
 * main practice. Saves straight away.
 */
export default function PracticesCard({ projectId }: { projectId: string }) {
  const { types, error: typesError } = usePracticeTypes()
  const [rows, setRows] = useState<Map<string, ProjectPractice> | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('project_practices')
      .select('practice_type, picked, from_load_model, from_map, is_primary')
      .eq('project_id', projectId)
    if (error) return setError(error.message)
    setRows(new Map(((data ?? []) as ProjectPractice[]).map((r) => [r.practice_type, r])))
  }, [projectId])

  useEffect(() => {
    load()
  }, [load])

  async function run(key: string, op: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(key)
    setError(null)
    const { error } = await op()
    if (error) setError(`Couldn't save: ${error.message}`)
    await load()
    setBusy(null)
  }

  function toggle(id: string) {
    const r = rows?.get(id)
    const table = () => supabase.from('project_practices')
    if (!r) return run(id, () => table().insert({ project_id: projectId, practice_type: id, picked: true }))
    // A row the load model or map holds stays; clicking only adds or drops the hand pick.
    return run(id, () => table().update({ picked: !r.picked }).eq('project_id', projectId).eq('practice_type', id))
  }

  function setPrimary(id: string, on: boolean) {
    return run(`${id}-primary`, () =>
      supabase.from('project_practices').update({ is_primary: on }).eq('project_id', projectId).eq('practice_type', id),
    )
  }

  const selected = rows ? types.filter((t) => rows.has(t.id)).length : 0

  return (
    <section className="card practices-card">
      <div className="field-head">
        <h2 className="card-title">Practices</h2>
        <span className="muted small">saves as you click</span>
      </div>
      <p className="pill-label practices-count">
        {rows === null ? 'Loading…' : `${selected} selected`}
      </p>
      <div className="practice-pills" role="group" aria-label="Practices on this project">
        {types.map((t) => {
          const r = rows?.get(t.id)
          const on = !!r
          const auto = r && (r.from_load_model || r.from_map)
          const sources = [r?.from_load_model && 'load model', r?.from_map && 'Map tab'].filter(Boolean).join(' and ')
          return (
            <span key={t.id} className={`practice-pill${on ? ' on' : ''}${r?.is_primary ? ' primary' : ''}`}>
              <button
                type="button"
                className="practice-pill-main"
                aria-pressed={on}
                disabled={rows === null || busy !== null || (auto && !r?.picked)}
                onClick={() => toggle(t.id)}
                title={
                  auto && !r?.picked
                    ? `From the ${sources}. Remove it there to take it off.`
                    : on
                      ? auto
                        ? `Also from the ${sources}. Click to drop your own pick.`
                        : 'Click to remove'
                      : 'Click to add'
                }
              >
                <span className="dot" style={{ background: t.color }} />
                {t.name}
                {r?.from_load_model && <span className="practice-src" title="From the load model">LM</span>}
                {r?.from_map && <span className="practice-src" title="On the Map tab">Map</span>}
                {r?.is_primary && <span className="practice-primary">Primary</span>}
              </button>
              {on && (
                <button
                  type="button"
                  className="practice-star"
                  disabled={busy !== null}
                  onClick={() => setPrimary(t.id, !r!.is_primary)}
                  title={r!.is_primary ? 'Unmark as the main practice' : 'Make this the main practice'}
                  aria-label={r!.is_primary ? `Unmark ${t.name} as primary` : `Make ${t.name} the primary practice`}
                >
                  {r!.is_primary ? '★' : '☆'}
                </button>
              )}
            </span>
          )
        })}
      </div>
      <p className="muted small field-help">
        Practices from the Load model and Map tabs are added on their own (LM, Map). Click any other to add it, and ☆ to
        mark the main practice. <Link to="/admin/practices">Edit the practice list</Link>
      </p>
      {(error || typesError) && <p className="error small">{error ?? typesError}</p>}
    </section>
  )
}
