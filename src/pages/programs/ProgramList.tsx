import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ColumnPicker, useListColumns, type ColumnDef } from '../../components/ColumnPicker'
import { roleName, roleOrder } from '../people/links'
import ProgramPanel from './ProgramPanel'
import { useProgramData } from './data'
import type { Program } from './types'

const LIST_COLUMNS: ColumnDef[] = [
  { id: 'name', label: 'Program', always: true },
  { id: 'description', label: 'Description' },
  { id: 'people', label: 'People' },
  { id: 'projects', label: 'Projects' },
]

const clip = (t: string, n = 140) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t)

/** /programs: the programs projects belong to, and the people each one brings onto its projects. */
export default function ProgramList() {
  const cols = useListColumns('programs', LIST_COLUMNS)
  const show = cols.show
  const data = useProgramData()
  const { programs, setPrograms, error, membersOf, projectsOf, personById, withoutProgram } = data
  const [params, setParams] = useSearchParams()
  const open = params.get('program')
  const setOpen = (v: string | null) => setParams(v ? { program: v } : {}, { replace: true })

  const rows = useMemo(() => (programs ?? []).slice().sort((a, b) => a.name.localeCompare(b.name)), [programs])
  const current = open && open !== 'new' ? rows.find((p) => p.id === open) ?? null : null

  function saved(p: Program) {
    setPrograms((prev) => {
      const list = prev ?? []
      return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]
    })
    // A new program stays open so people can be added straight away.
    setOpen(p.id)
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Programs</h1>
          <p className="muted page-intro">
            Every project belongs to a program. The people on a program are put on each of its projects when the
            project gets the program; after that they can be changed per project.
          </p>
        </div>
        <div className="form-actions">
          {programs && (
            <span className="count-chip">
              {programs.length} {programs.length === 1 ? 'program' : 'programs'}
            </span>
          )}
          <button className="primary" onClick={() => setOpen('new')}>+ Add program</button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {programs === null && !error && <p className="muted">Loading…</p>}

      {programs && programs.length > 0 && withoutProgram.length > 0 && (
        <div className="card unmatched-card">
          <strong className="warn-text">
            ⚠ {withoutProgram.length} project{withoutProgram.length === 1 ? ' has' : 's have'} no program
          </strong>
          <p className="muted small">Pick one on each project's Overview tab, or open a program below and add its projects.</p>
          <div className="co-people">
            {withoutProgram.map((p) => (
              <Link key={p.id} className="person-chip" to={`/projects/${p.id}`}>
                {p.name}
              </Link>
            ))}
          </div>
        </div>
      )}

      {programs &&
        (programs.length === 0 ? (
          <p className="muted">No programs yet. Add the first one.</p>
        ) : (
          <div className="card co-table-card">
            <div className="card-title-row">
              <h2 className="card-title">All programs</h2>
              <span className="card-title-actions">
                <span className="muted small">Click a program to edit it and its people</span>
                <ColumnPicker {...cols.picker} />
              </span>
            </div>
            <div className="table-scroll">
              <table className="list co-table">
                <thead>
                  <tr>
                    <th>Program</th>
                    {show('description') && <th>Description</th>}
                    {show('people') && <th>People</th>}
                    {show('projects') && <th>Projects</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const members = membersOf(p.id)
                      .slice()
                      .sort(
                        (a, b) =>
                          roleOrder(a.role) - roleOrder(b.role) ||
                          (personById.get(a.person_id)?.name ?? '').localeCompare(personById.get(b.person_id)?.name ?? ''),
                      )
                    const projects = projectsOf(p.id)
                    return (
                      <tr key={p.id} className={`clickable${open === p.id ? ' selected' : ''}`} onClick={() => setOpen(p.id)}>
                        <td>
                          <strong>{p.name}</strong>
                        </td>
                        {show('description') && (
                          <td className="muted small">{p.description ? clip(p.description) : '—'}</td>
                        )}
                        {show('people') && (
                          <td>
                            <span className="co-people">
                              {members.map((m) => (
                                <Link
                                  key={m.id}
                                  className="person-chip"
                                  to={`/people?person=${m.person_id}`}
                                  onClick={(e) => e.stopPropagation()}
                                  title={roleName(m.role)}
                                >
                                  {personById.get(m.person_id)?.name ?? '…'}
                                </Link>
                              ))}
                              {members.length === 0 && <span className="muted small">none</span>}
                            </span>
                          </td>
                        )}
                        {show('projects') && (
                          <td className="small">
                            {projects.length === 0 ? (
                              <span className="muted">none</span>
                            ) : (
                              <span title={projects.map((x) => x.name).join('\n')}>
                                {projects.length} project{projects.length === 1 ? '' : 's'}
                              </span>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}

      {open && programs && (open === 'new' || current) && (
        <ProgramPanel
          key={open}
          program={current}
          data={data}
          onClose={() => setOpen(null)}
          onSaved={saved}
          onDeleted={(id) => {
            setPrograms((prev) => (prev ?? []).filter((x) => x.id !== id))
            setOpen(null)
          }}
        />
      )}
    </>
  )
}
