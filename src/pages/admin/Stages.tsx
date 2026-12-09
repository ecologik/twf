import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useStages, type Stage } from '../../lib/stages'

type ProgramName = { id: string; name: string }
type ProjectStageRow = { id: string; program_id: string | null; stage_id: string }
type Draft = { name: string; is_closed: boolean; is_monitoring: boolean }

/** Turns a database error into something staff can act on. */
function friendly(message: string) {
  if (/stages_name_key|duplicate key/i.test(message)) return 'That list already has a stage with that name.'
  return message
}

/**
 * /admin/stages: the stages projects move through. The default list is used
 * by projects with no program and by programs without stages of their own;
 * any program can be given its own list (started as a copy of the default).
 */
export default function Stages() {
  const [params, setParams] = useSearchParams()
  const programId = params.get('program')
  const stageLists = useStages()
  const [programs, setPrograms] = useState<ProgramName[] | null>(null)
  const [projects, setProjects] = useState<ProjectStageRow[]>([])
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [adding, setAdding] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const loadProjects = useCallback(async () => {
    const { data } = await supabase.from('projects').select('id, program_id, stage_id')
    setProjects((data ?? []) as ProjectStageRow[])
  }, [])

  useEffect(() => {
    supabase
      .from('programs')
      .select('id, name')
      .order('name')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        setPrograms((data ?? []) as ProgramName[])
      })
    loadProjects()
  }, [loadProjects])

  const program = programs?.find((p) => p.id === programId) ?? null
  const own = programId ? stageLists.hasOwn(programId) : true
  // The list being edited: the program's own, or the default list.
  const list: Stage[] = useMemo(
    () => (programId && !own ? [] : stageLists.stages.filter((s) => s.program_id === (programId ?? null))),
    [stageLists.stages, programId, own],
  )
  const defaults = stageLists.listFor(null)

  useEffect(() => {
    setDrafts(Object.fromEntries(list.map((s) => [s.id, { name: s.name, is_closed: s.is_closed, is_monitoring: s.is_monitoring }])))
  }, [list])

  const countOn = (stageId: string) => projects.filter((p) => p.stage_id === stageId).length
  const projectsIn = (pid: string | null) => projects.filter((p) => p.program_id === pid).length
  /** Projects using the default list: no program, or a program without its own stages. */
  const onDefault = projects.filter((p) => !stageLists.hasOwn(p.program_id)).length

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>) {
    setBusy(true)
    setError(null)
    const { error } = await fn()
    if (error) setError(friendly(error.message))
    await Promise.all([stageLists.reload(), loadProjects()])
    setBusy(false)
    return !error
  }

  const changed = (s: Stage) =>
    drafts[s.id] &&
    (drafts[s.id].name.trim() !== s.name ||
      drafts[s.id].is_closed !== s.is_closed ||
      drafts[s.id].is_monitoring !== s.is_monitoring)

  function save(s: Stage) {
    const d = drafts[s.id]
    if (!d.name.trim()) return setError('A stage needs a name.')
    run(() => supabase.from('stages').update({ name: d.name.trim(), is_closed: d.is_closed || d.is_monitoring, is_monitoring: d.is_monitoring }).eq('id', s.id))
  }

  /** Swaps a stage with its neighbour, then renumbers the list 10, 20, 30… */
  function move(i: number, dir: -1 | 1) {
    const order = list.slice()
    const j = i + dir
    if (j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    run(async () => {
      const updates = order
        .map((s, k) => ({ s, sort_order: (k + 1) * 10 }))
        .filter((x) => x.s.sort_order !== x.sort_order)
      for (const u of updates) {
        const { error } = await supabase.from('stages').update({ sort_order: u.sort_order }).eq('id', u.s.id)
        if (error) return { error }
      }
      return { error: null }
    })
  }

  function remove(s: Stage, i: number) {
    const n = countOn(s.id)
    const lastOfProgram = !!programId && list.length === 1
    if (!programId && list.length === 1) return setError('The default list needs at least one stage.')
    const to = lastOfProgram ? 'the default stages' : `“${(i > 0 ? list[i - 1] : list[1]).name}”`
    const msg =
      `Delete the stage “${s.name}”?` +
      (n ? ` The ${n} ${n === 1 ? 'project' : 'projects'} at this stage will move to ${to}.` : '') +
      (lastOfProgram ? ` It is ${program?.name ?? 'the program'}'s last stage, so its projects go back to the default stages.` : '')
    if (window.confirm(msg)) run(() => supabase.from('stages').delete().eq('id', s.id))
  }

  function add() {
    const name = adding.trim()
    if (!name) return
    const sort_order = Math.max(0, ...list.map((s) => s.sort_order)) + 10
    run(() => supabase.from('stages').insert({ program_id: programId, name, sort_order })).then(
      (ok) => ok && setAdding(''),
    )
  }

  /** Gives the program its own list, starting as a copy of the default one. */
  function makeOwn() {
    if (!programId) return
    run(() =>
      supabase.from('stages').insert(
        defaults.map((s) => ({ program_id: programId, name: s.name, sort_order: s.sort_order, is_closed: s.is_closed, is_monitoring: s.is_monitoring })),
      ),
    )
  }

  function revertToDefault() {
    if (!programId || !program) return
    const n = projectsIn(programId)
    if (
      window.confirm(
        `Delete ${program.name}'s own stages and use the default stages again?` +
          (n ? ` Its ${n} ${n === 1 ? 'project moves' : 'projects move'} to the default stage with the same name (or the same step).` : ''),
      )
    )
      run(() => supabase.rpc('use_default_stages', { p_program: programId }))
  }

  const pick = (id: string | null) => setParams(id ? { program: id } : {}, { replace: true })

  return (
    <>
      <h1>Stages</h1>
      <p className="muted">
        The steps a project moves through, shown as the Stage rail on each project. Each program can have its own list;
        programs without one, and projects with no program, use the default list.
      </p>
      {(error || stageLists.error) && <p className="error">{error ?? stageLists.error}</p>}

      <div className="stages-layout">
        <nav className="card stage-lists" aria-label="Stage lists">
          <button type="button" className={`stage-list-item${!programId ? ' on' : ''}`} onClick={() => pick(null)}>
            <strong>Default stages</strong>
            <span className="muted small">
              {stageLists.listFor(null).length} stages · {onDefault} {onDefault === 1 ? 'project' : 'projects'}
            </span>
          </button>
          <div className="stage-lists-head muted small">Programs</div>
          {programs?.length === 0 && (
            <p className="muted small">
              No programs yet. <Link to="/programs">Add one</Link>.
            </p>
          )}
          {programs?.map((p) => {
            const has = stageLists.hasOwn(p.id)
            const n = projectsIn(p.id)
            return (
              <button
                key={p.id}
                type="button"
                className={`stage-list-item${programId === p.id ? ' on' : ''}`}
                onClick={() => pick(p.id)}
              >
                <strong>{p.name}</strong>
                <span className="muted small">
                  {has ? `${stageLists.listFor(p.id).length} own stages` : 'Uses the default stages'} · {n}{' '}
                  {n === 1 ? 'project' : 'projects'}
                </span>
              </button>
            )
          })}
        </nav>

        <section className="card stack">
          <div className="stage-editor-head">
            <h2 className="card-title">{programId ? `${program?.name ?? 'Program'} stages` : 'Default stages'}</h2>
            {programId && own && (
              <button type="button" disabled={busy} onClick={revertToDefault}>
                Use the default stages instead
              </button>
            )}
          </div>

          {programId && !own ? (
            <>
              <p>
                {program?.name ?? 'This program'} uses the default stages. Give it its own list to add, rename, reorder
                or remove stages for its projects only.
              </p>
              <ol className="stage-preview">
                {defaults.map((s) => (
                  <li key={s.id}>
                    {s.name}
                    {s.is_monitoring ? (
                      <span className="muted small"> · monitoring (closed out)</span>
                    ) : (
                      s.is_closed && <span className="muted small"> · closed out</span>
                    )}
                  </li>
                ))}
              </ol>
              <div>
                <button type="button" className="primary" disabled={busy || !programs} onClick={makeOwn}>
                  Give {program?.name ?? 'this program'} its own stages
                </button>
                <p className="muted small field-help">
                  Starts as a copy of the default list. Its projects stay on the stage with the same name.
                </p>
              </div>
            </>
          ) : (
            <>
              <p className="muted small">
                {programId
                  ? `Projects in ${program?.name ?? 'this program'} move through these stages, in this order.`
                  : 'Used by projects with no program and by programs that have no stages of their own.'}{' '}
                Tick “Closed out” on the stage(s) where a project is finished: closed-out projects aren't counted as
                active, and people added to a program aren't put on them. Tick “Monitoring” on a stage after close-out
                where a finished project still needs upkeep: it counts as closed out too, and those projects get a
                Monitoring tab for recurring site visits and maintenance tasks.
              </p>
              <table className="list stage-table">
                <thead>
                  <tr>
                    <th>Step</th>
                    <th>Name</th>
                    <th>Closed out</th>
                    <th>Monitoring</th>
                    <th className="num">Projects</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {list.map((s, i) => (
                    <tr key={s.id}>
                      <td className="muted">{i + 1}</td>
                      <td>
                        <input
                          value={drafts[s.id]?.name ?? s.name}
                          onChange={(e) => setDrafts({ ...drafts, [s.id]: { ...drafts[s.id], name: e.target.value } })}
                          onKeyDown={(e) => e.key === 'Enter' && changed(s) && save(s)}
                          aria-label={`Name of step ${i + 1}`}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={(drafts[s.id]?.is_closed ?? s.is_closed) || (drafts[s.id]?.is_monitoring ?? s.is_monitoring)}
                          disabled={drafts[s.id]?.is_monitoring ?? s.is_monitoring}
                          onChange={(e) =>
                            setDrafts({ ...drafts, [s.id]: { ...drafts[s.id], is_closed: e.target.checked } })
                          }
                          aria-label={`${s.name} counts as closed out`}
                          title={(drafts[s.id]?.is_monitoring ?? s.is_monitoring) ? 'Monitoring stages always count as closed out' : undefined}
                        />
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={drafts[s.id]?.is_monitoring ?? s.is_monitoring}
                          onChange={(e) =>
                            setDrafts({
                              ...drafts,
                              [s.id]: {
                                ...drafts[s.id],
                                is_monitoring: e.target.checked,
                                is_closed: e.target.checked || drafts[s.id].is_closed,
                              },
                            })
                          }
                          aria-label={`${s.name} is a monitoring stage`}
                        />
                      </td>
                      <td className="num">{countOn(s.id)}</td>
                      <td className="actions">
                        {changed(s) && (
                          <button className="primary" disabled={busy} onClick={() => save(s)}>
                            Save
                          </button>
                        )}
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busy || i === 0}
                          onClick={() => move(i, -1)}
                          aria-label={`Move ${s.name} up`}
                          title="Move up"
                        >
                          ↑
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={busy || i === list.length - 1}
                          onClick={() => move(i, 1)}
                          aria-label={`Move ${s.name} down`}
                          title="Move down"
                        >
                          ↓
                        </button>
                        <button
                          type="button"
                          disabled={busy || (!programId && list.length === 1)}
                          onClick={() => remove(s, i)}
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td className="muted">{list.length + 1}</td>
                    <td colSpan={4}>
                      <input
                        value={adding}
                        onChange={(e) => setAdding(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && add()}
                        placeholder="New stage, e.g. Landowner agreement signed"
                        aria-label="New stage name"
                      />
                    </td>
                    <td className="actions">
                      <button className="primary" disabled={busy || !adding.trim()} onClick={add}>
                        Add
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </>
          )}
        </section>
      </div>
    </>
  )
}
