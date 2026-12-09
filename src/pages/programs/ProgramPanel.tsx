import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { ROLES, defaultRole, roleName, roleOrder, type Role } from '../people/links'
import { recordTypeName, type Person } from '../people/types'
import type { ProgramProject, useProgramData } from './data'
import { PROGRAM_COLUMNS, PROGRAM_PERSON_COLUMNS, type Program, type ProgramPerson } from './types'

/**
 * Side panel for adding or editing one program (same look as the person and
 * contractor panels). Name and description save with Save; people and
 * projects save straight away.
 */
export default function ProgramPanel({
  program,
  data,
  onClose,
  onSaved,
  onDeleted,
}: {
  program: Program | null
  data: ReturnType<typeof useProgramData>
  onClose: () => void
  onSaved: (p: Program) => void
  onDeleted: (id: string) => void
}) {
  const [name, setName] = useState(program?.name ?? '')
  const [description, setDescription] = useState(program?.description ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = name !== (program?.name ?? '') || description !== (program?.description ?? '')

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('A program name is needed.')
    setSaving(true)
    setError(null)
    const row = { name: name.trim(), description: description.trim() || null }
    const q = program
      ? supabase.from('programs').update(row).eq('id', program.id)
      : supabase.from('programs').insert(row)
    const { data: saved, error } = await q.select(PROGRAM_COLUMNS).single()
    setSaving(false)
    if (error) setError(error.code === '23505' ? 'There is already a program with that name.' : error.message)
    else onSaved(saved as Program)
  }

  async function remove() {
    if (!program) return
    const n = data.projectsOf(program.id).length
    const msg = `Delete the “${program.name}” program?${
      n ? ` Its ${n} project${n === 1 ? ' is' : 's are'} left without a program; people already on them stay.` : ''
    } This can't be undone.`
    if (!window.confirm(msg)) return
    setSaving(true)
    const { error } = await supabase.from('programs').delete().eq('id', program.id)
    setSaving(false)
    if (error) return setError(error.message)
    data.setMembers((prev) => prev.filter((m) => m.program_id !== program.id))
    data.setProjects((prev) => prev.map((p) => (p.program_id === program.id ? { ...p, program_id: null } : p)))
    onDeleted(program.id)
  }

  return (
    <>
      <div className="person-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="person-panel" role="dialog" aria-label={program ? program.name : 'New program'}>
        <form onSubmit={save} className="person-panel-form">
          <div className="person-panel-head">
            <div className="person-panel-title">
              <div className="person-panel-eyebrow">Program</div>
              <h2>{name.trim() || (program ? program.name : 'New program')}</h2>
              {program && (
                <div className="muted small">
                  {data.membersOf(program.id).length} people · {data.projectsOf(program.id).length} projects
                </div>
              )}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
          </div>

          <div className="person-panel-body">
            <section>
              <h3 className="person-section">Program</h3>
              <div className="person-grid">
                <label className="span-all">
                  Name
                  <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus={!program} />
                </label>
                <label className="span-all">
                  Description
                  <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={4} />
                </label>
              </div>
            </section>

            {program ? (
              <>
                <ProgramPeople program={program} data={data} onError={setError} />
                <ProgramProjects program={program} data={data} onError={setError} />
              </>
            ) : (
              <p className="muted small">Add the program first, then put people and projects on it.</p>
            )}
          </div>

          <div className="person-panel-foot">
            {error && <p className="error small">{error}</p>}
            <div className="form-actions">
              {program && (
                <button type="button" className="danger-link" onClick={remove} disabled={saving}>
                  Delete
                </button>
              )}
              <span className="spacer" />
              <button type="button" onClick={onClose}>{dirty && program ? 'Discard' : 'Close'}</button>
              <button type="submit" className="primary" disabled={saving || (!!program && !dirty)}>
                {saving ? 'Saving…' : program ? 'Save' : 'Add program'}
              </button>
            </div>
          </div>
        </form>
      </aside>
    </>
  )
}

/** The people on a program, with the role they get on its projects. Saves straight away. */
function ProgramPeople({
  program,
  data,
  onError,
}: {
  program: Program
  data: ReturnType<typeof useProgramData>
  onError: (e: string | null) => void
}) {
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [role, setRole] = useState<Role | ''>('') // '' = from their record type
  const [note, setNote] = useState('')
  const [toProjects, setToProjects] = useState(true)
  const [busy, setBusy] = useState(false)
  const [added, setAdded] = useState<string | null>(null)

  const members = data
    .membersOf(program.id)
    .slice()
    .sort(
      (a, b) =>
        roleOrder(a.role) - roleOrder(b.role) ||
        (data.personById.get(a.person_id)?.name ?? '').localeCompare(data.personById.get(b.person_id)?.name ?? ''),
    )
  // Projects a newly added person can also be put on: the program's projects that aren't closed out.
  const openProjects = data.projectsOf(program.id).filter((p) => !p.stage?.is_closed)
  const has = (personId: string, r: Role) => members.some((m) => m.person_id === personId && m.role === r)
  const term = q.trim().toLowerCase()
  const matches = data.people
    .filter((p) => !term || [p.name, p.organization, p.title].some((v) => v?.toLowerCase().includes(term)))
    .slice(0, 40)

  async function add(p: Person) {
    const r = role || defaultRole(p.record_type)
    if (has(p.id, r)) return
    setBusy(true)
    onError(null)
    setAdded(null)
    const { data: row, error } = await supabase
      .from('program_people')
      .insert({ program_id: program.id, person_id: p.id, role: r, note: note.trim() || null })
      .select(PROGRAM_PERSON_COLUMNS)
      .single()
    if (error) {
      setBusy(false)
      return onError(error.message)
    }
    data.setMembers((prev) => [...prev, row as ProgramPerson])
    let msg = `Added ${p.name} as ${roleName(r)}.`
    if (toProjects && openProjects.length) {
      const { error } = await supabase.from('project_people').upsert(
        openProjects.map((x) => ({
          project_id: x.id,
          person_id: p.id,
          role: r,
          note: note.trim() || null,
          program_id: program.id,
        })),
        { onConflict: 'project_id,person_id,role', ignoreDuplicates: true },
      )
      if (error) onError(`${p.name} is on the program, but couldn't be put on its projects: ${error.message}`)
      else msg = `Added ${p.name} as ${roleName(r)}, and to ${openProjects.length} project${openProjects.length === 1 ? '' : 's'}.`
    }
    setBusy(false)
    setAdded(msg)
    setQ('')
    setNote('')
  }

  async function changeRole(m: ProgramPerson, r: Role) {
    onError(null)
    const { error } = await supabase.from('program_people').update({ role: r }).eq('id', m.id)
    if (error)
      onError(error.code === '23505' ? `${data.personById.get(m.person_id)?.name} already has that role here.` : error.message)
    else data.setMembers((prev) => prev.map((x) => (x.id === m.id ? { ...x, role: r } : x)))
  }

  async function remove(m: ProgramPerson) {
    const who = data.personById.get(m.person_id)?.name ?? 'this person'
    if (!window.confirm(`Take ${who} off the program? They stay on any projects they're already on.`)) return
    onError(null)
    const { error } = await supabase.from('program_people').delete().eq('id', m.id)
    if (error) onError(error.message)
    else data.setMembers((prev) => prev.filter((x) => x.id !== m.id))
  }

  return (
    <section>
      <div className="person-section-head">
        <h3 className="person-section">People ({members.length})</h3>
        {!adding && (
          <button type="button" className="link-button small" onClick={() => setAdding(true)}>
            + Add person
          </button>
        )}
      </div>
      <p className="muted small field-help">
        Put on each project that gets this program, in the role shown. Change or remove them per project afterwards.
      </p>

      {adding && (
        <div className="pp-add">
          <div className="pp-add-row">
            <select value={role} onChange={(e) => setRole(e.target.value as Role | '')} aria-label="Role on projects">
              <option value="">Role from their type</option>
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search people…"
              aria-label="Search people"
              autoFocus
            />
            <button type="button" onClick={() => { setAdding(false); setAdded(null) }}>Done</button>
          </div>
          <input
            className="pp-add-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why are they on this program? (optional, copied to its projects)"
            aria-label="Why they're on this program"
          />
          {openProjects.length > 0 && (
            <label className="check small">
              <input type="checkbox" checked={toProjects} onChange={(e) => setToProjects(e.target.checked)} />
              Also put them on this program's {openProjects.length} open project{openProjects.length === 1 ? '' : 's'}
            </label>
          )}
          {added && <p className="ok-text small" role="status">✓ {added}</p>}
          <div className="pp-add-list short">
            {matches.map((p) => {
              const r = role || defaultRole(p.record_type)
              const already = has(p.id, r)
              return (
                <button type="button" key={p.id} className="pp-add-item" onClick={() => add(p)} disabled={busy || already}>
                  <span>
                    <strong>{p.name}</strong>
                    <span className="muted small"> {recordTypeName(p.record_type)}{p.organization ? ` · ${p.organization}` : ''}</span>
                  </span>
                  <span className="small muted">{already ? `Already ${roleName(r)}` : `+ as ${roleName(r)}`}</span>
                </button>
              )
            })}
            {matches.length === 0 && (
              <p className="muted small">
                Nobody matches. Add new people on <Link to="/people">People</Link> first.
              </p>
            )}
          </div>
        </div>
      )}

      {members.length === 0 ? (
        !adding && <p className="muted small">Nobody on this program yet.</p>
      ) : (
        <ul className="person-projects">
          {members.map((m) => {
            const p = data.personById.get(m.person_id)
            return (
              <li key={m.id}>
                <span className="pp-who">
                  <Link to={`/people?person=${m.person_id}`}>{p?.name ?? '…'}</Link>
                  {(m.note || p?.organization) && <span className="muted small">{m.note ?? p?.organization}</span>}
                </span>
                <select
                  className={`role-select role-${m.role}`}
                  value={m.role}
                  onChange={(e) => changeRole(m, e.target.value as Role)}
                  aria-label="Role on the program's projects"
                >
                  {ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-button small-x"
                  onClick={() => remove(m)}
                  aria-label={`Take ${p?.name ?? 'this person'} off the program`}
                  title="Take off this program"
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** The projects in a program, and a way to add one that has no program yet. */
function ProgramProjects({
  program,
  data,
  onError,
}: {
  program: Program
  data: ReturnType<typeof useProgramData>
  onError: (e: string | null) => void
}) {
  const [busy, setBusy] = useState(false)
  const projects = data.projectsOf(program.id)
  const n = data.membersOf(program.id).length

  async function addProject(id: string) {
    setBusy(true)
    onError(null)
    // The database copies the program's people onto the project when its program is set.
    const { error } = await supabase.from('projects').update({ program_id: program.id }).eq('id', id)
    setBusy(false)
    if (error) onError(error.message)
    else {
      // The database moved it onto this program's stages.
      const { data: row } = await supabase.from('projects').select('stage:stages(name, is_closed)').eq('id', id).maybeSingle()
      const stage = (row as unknown as { stage: ProgramProject['stage'] } | null)?.stage ?? null
      data.setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, program_id: program.id, stage } : p)))
    }
  }

  return (
    <section>
      <h3 className="person-section">Projects ({projects.length})</h3>
      <p className="muted small">
        <Link to={`/admin/stages?program=${program.id}`}>Stages for this program's projects</Link>
      </p>
      {projects.length === 0 ? (
        <p className="muted small">No projects in this program yet.</p>
      ) : (
        <ul className="co-book">
          {projects.map((p) => (
            <li key={p.id}>
              <Link to={`/projects/${p.id}`}>{p.name}</Link>
              <span className="muted small">{p.stage?.name ?? '—'}</span>
            </li>
          ))}
        </ul>
      )}
      {data.withoutProgram.length > 0 && (
        <label className="co-match">
          <span className="muted small">
            Add a project that has no program{n ? ` (puts this program's ${n} ${n === 1 ? 'person' : 'people'} on it)` : ''}
          </span>
          <select value="" disabled={busy} onChange={(e) => e.target.value && addProject(e.target.value)}>
            <option value="">Choose a project…</option>
            {data.withoutProgram.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
      )}
      <p className="muted small field-help">To move a project from another program, change it on the project's Overview tab.</p>
    </section>
  )
}
