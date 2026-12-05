import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { LINK_COLUMNS, ROLES, defaultRole, roleName, roleOrder, type ProjectPerson, type Role } from './links'
import type { RecordType } from './types'

type ProjectName = { id: string; name: string }

/**
 * The "Projects" part of a person's side panel: the projects they're on, in
 * what role and why, and a way to put them on another one. Saves straight away
 * (separately from the panel's Save button).
 */
export default function PersonProjects({
  personId,
  recordType,
  onChange,
}: {
  personId: string
  recordType: RecordType
  onChange?: (links: ProjectPerson[]) => void
}) {
  const [links, setLinks] = useState<ProjectPerson[] | null>(null)
  const [projects, setProjects] = useState<ProjectName[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [role, setRole] = useState<Role>(defaultRole(recordType))
  const [note, setNote] = useState('')

  useEffect(() => {
    supabase
      .from('project_people')
      .select(LINK_COLUMNS)
      .eq('person_id', personId)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setLinks((data ?? []) as ProjectPerson[])
      })
    supabase
      .from('projects')
      .select('id, name')
      .order('name')
      .then(({ data }) => setProjects((data ?? []) as ProjectName[]))
  }, [personId])

  const name = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  const sorted = [...(links ?? [])].sort(
    (a, b) => (name.get(a.project_id) ?? '').localeCompare(name.get(b.project_id) ?? '') || roleOrder(a.role) - roleOrder(b.role),
  )
  const term = q.trim().toLowerCase()
  const has = (projectId: string) => (links ?? []).some((l) => l.project_id === projectId && l.role === role)
  const matches = projects.filter((p) => !term || p.name.toLowerCase().includes(term)).slice(0, 40)

  function set(next: ProjectPerson[]) {
    setLinks(next)
    onChange?.(next)
  }

  async function add(projectId: string) {
    setError(null)
    const { data, error } = await supabase
      .from('project_people')
      .insert({ project_id: projectId, person_id: personId, role, note: note.trim() || null })
      .select(LINK_COLUMNS)
      .single()
    if (error) return setError(error.message)
    set([...(links ?? []), data as ProjectPerson])
    setQ('')
    setNote('')
  }

  async function remove(l: ProjectPerson) {
    if (!window.confirm(`Take them off “${name.get(l.project_id)}” (${roleName(l.role)})?`)) return
    setError(null)
    const { error } = await supabase.from('project_people').delete().eq('id', l.id)
    if (error) setError(error.message)
    else set((links ?? []).filter((x) => x.id !== l.id))
  }

  return (
    <section>
      <div className="person-section-head">
        <h3 className="person-section">Projects{links && links.length > 0 ? ` (${links.length})` : ''}</h3>
        {!adding && (
          <button type="button" className="link-button small" onClick={() => setAdding(true)}>
            + Add to a project
          </button>
        )}
      </div>
      {error && <p className="error small">{error}</p>}
      {links === null && !error && <p className="muted small">Loading…</p>}
      {links && links.length === 0 && !adding && <p className="muted small">Not on any project yet.</p>}
      {sorted.length > 0 && (
        <ul className="person-projects">
          {sorted.map((l) => (
            <li key={l.id}>
              <div>
                <Link to={`/projects/${l.project_id}?tab=people`}>{name.get(l.project_id) ?? '…'}</Link>
                {l.note && <div className="muted small">{l.note}</div>}
              </div>
              <span className={`role-chip role-${l.role}`}>{roleName(l.role)}</span>
              <button type="button" className="icon-button small-x" onClick={() => remove(l)} aria-label="Take off this project" title="Take off this project">
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="pp-add">
          <div className="pp-add-row">
            <select value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role">
              {ROLES.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search projects…" aria-label="Search projects" autoFocus />
            <button type="button" onClick={() => setAdding(false)}>Done</button>
          </div>
          <input
            className="pp-add-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Why are they on this project? (optional)"
            aria-label="Why they're on this project"
          />
          <div className="pp-add-list short">
            {matches.map((p) => (
              <button type="button" key={p.id} className="pp-add-item" onClick={() => add(p.id)} disabled={has(p.id)}>
                <span>{p.name}</span>
                <span className="small muted">{has(p.id) ? `Already ${roleName(role)}` : `+ as ${roleName(role)}`}</span>
              </button>
            ))}
            {matches.length === 0 && <p className="muted small">No projects match.</p>}
          </div>
        </div>
      )}
    </section>
  )
}
