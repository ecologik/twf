import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { LINK_COLUMNS, ROLES, defaultRole, roleName, roleOrder, typeForRole, type ProjectPerson, type Role } from '../people/links'
import { PERSON_COLUMNS, needsW9, recordTypeName, type Person } from '../people/types'
import { Avatar, usePhotoUrls } from '../people/photos'
import { CONTRACTOR_COLUMNS, normalize, type Contractor } from '../contractors/types'
import ProjectContractors from './ProjectContractors'

/** A project's People tab: who is on it, in what role, and why. */
export default function PeopleTab({ projectId, onCount }: { projectId: string; onCount?: (n: number) => void }) {
  const [links, setLinks] = useState<ProjectPerson[] | null>(null)
  const [people, setPeople] = useState<Person[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [companies, setCompanies] = useState<Contractor[]>([])
  const [programNames, setProgramNames] = useState<Map<string, string>>(new Map())

  useEffect(() => {
    supabase
      .from('project_people')
      .select(LINK_COLUMNS)
      .eq('project_id', projectId)
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setLinks((data ?? []) as ProjectPerson[])
      })
    supabase
      .from('people')
      .select(PERSON_COLUMNS)
      .order('name')
      .then(({ data }) => setPeople((data ?? []) as Person[]))
    supabase
      .from('contractors')
      .select(CONTRACTOR_COLUMNS)
      .order('name')
      .then(({ data }) => setCompanies(((data ?? []) as Contractor[]).map(normalize)))
    supabase
      .from('programs')
      .select('id, name')
      .then(({ data }) => setProgramNames(new Map((data ?? []).map((p) => [p.id as string, p.name as string]))))
  }, [projectId])

  useEffect(() => {
    if (links) onCount?.(links.length)
  }, [links, onCount])

  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const photoUrl = usePhotoUrls(people.map((p) => p.photo_path))
  const sorted = useMemo(
    () =>
      [...(links ?? [])].sort(
        (a, b) =>
          roleOrder(a.role) - roleOrder(b.role) ||
          (byId.get(a.person_id)?.name ?? '').localeCompare(byId.get(b.person_id)?.name ?? ''),
      ),
    [links, byId],
  )

  async function update(link: ProjectPerson, change: Partial<Pick<ProjectPerson, 'role' | 'note'>>) {
    setError(null)
    const before = links
    setLinks((l) => (l ?? []).map((x) => (x.id === link.id ? { ...x, ...change } : x)))
    const { error } = await supabase.from('project_people').update(change).eq('id', link.id)
    if (error) {
      setLinks(before)
      setError(
        error.code === '23505' ? `${byId.get(link.person_id)?.name} already has that role here.` : error.message,
      )
    }
  }

  async function remove(link: ProjectPerson) {
    const name = byId.get(link.person_id)?.name ?? 'this person'
    if (!window.confirm(`Take ${name} (${roleName(link.role)}) off this project?`)) return
    setError(null)
    const { error } = await supabase.from('project_people').delete().eq('id', link.id)
    if (error) setError(error.message)
    else setLinks((l) => (l ?? []).filter((x) => x.id !== link.id))
  }

  return (
    <>
    <section className="card people-tab">
      <div className="people-tab-head">
        <div>
          <h2 className="card-title">People</h2>
          <p className="muted small">Landowners, partners and contractors on this project, and why each one is on it.</p>
        </div>
        {!adding && (
          <button type="button" className="primary" onClick={() => setAdding(true)}>
            + Add person
          </button>
        )}
      </div>

      {adding && (
        <AddPerson
          projectId={projectId}
          people={people}
          links={links ?? []}
          onPersonCreated={(p) => setPeople((ps) => [...ps, p].sort((a, b) => a.name.localeCompare(b.name)))}
          onAdded={(l) => setLinks((ls) => [...(ls ?? []), l])}
          onClose={() => setAdding(false)}
        />
      )}

      {error && <p className="error small">{error}</p>}
      {links === null && !error && <p className="muted">Loading…</p>}
      {links && links.length === 0 && !adding && <p className="muted">Nobody is on this project yet.</p>}

      {sorted.length > 0 && (
        <ul className="project-people">
          {sorted.map((l) => {
            const p = byId.get(l.person_id)
            return (
              <li key={l.id}>
                <div className="pp-person">
                <Avatar name={p?.name ?? '?'} url={photoUrl(p?.photo_path)} size={40} />
                <div className="pp-who">
                  <Link to={`/people?person=${l.person_id}`}>
                    <strong>{p?.name ?? '…'}</strong>
                  </Link>
                  <span className="muted small">
                    {[p && recordTypeName(p.record_type), p?.organization ?? p?.title].filter(Boolean).join(' · ')}
                  </span>
                  {p && (p.email || p.phone) && (
                    <span className="small">
                      {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
                      {p.email && p.phone && <span className="muted"> · </span>}
                      {p.phone && <span className="muted">{p.phone}</span>}
                    </span>
                  )}
                  {l.program_id && programNames.has(l.program_id) && (
                    <span className="muted small">From the {programNames.get(l.program_id)} program</span>
                  )}
                  {p && needsW9(p) && !p.w9_drive_file_id && l.role !== 'contact' && (
                    <span className="w9-missing small">⚠ No W-9</span>
                  )}
                </div>
                </div>
                <select
                  className={`role-select role-${l.role}`}
                  value={l.role}
                  onChange={(e) => update(l, { role: e.target.value as Role })}
                  aria-label="Role on this project"
                >
                  {ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <NoteInput value={l.note} onSave={(note) => update(l, { note })} />
                <button
                  type="button"
                  className="icon-button small-x"
                  onClick={() => remove(l)}
                  aria-label={`Take ${p?.name ?? 'this person'} off the project`}
                  title="Take off this project"
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>

    {links && (
      <ProjectContractors
        projectId={projectId}
        links={links}
        people={people}
        companies={companies}
        onAdded={(l) => setLinks((ls) => [...(ls ?? []), l])}
        onRemoved={(ids) => setLinks((ls) => (ls ?? []).filter((x) => !ids.includes(x.id)))}
      />
    )}
    </>
  )
}

/** "Why they're on this project", saved when the box loses focus. */
function NoteInput({ value, onSave }: { value: string | null; onSave: (v: string | null) => void }) {
  const [text, setText] = useState(value ?? '')
  useEffect(() => setText(value ?? ''), [value])
  return (
    <input
      className="pp-note"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = text.trim() || null
        if (v !== (value ?? null)) onSave(v)
      }}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      placeholder="Why are they on this project?"
      aria-label="Why they're on this project"
    />
  )
}

function AddPerson({
  projectId,
  people,
  links,
  onPersonCreated,
  onAdded,
  onClose,
}: {
  projectId: string
  people: Person[]
  links: ProjectPerson[]
  onPersonCreated: (p: Person) => void
  onAdded: (l: ProjectPerson) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [role, setRole] = useState<Role | ''>('') // '' = from their record type
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const has = (personId: string, r: Role) => links.some((l) => l.person_id === personId && l.role === r)
  const term = q.trim().toLowerCase()
  const matches = people
    .filter((p) => !term || [p.name, p.organization, p.title].some((v) => v?.toLowerCase().includes(term)))
    .slice(0, 40)
  const exact = people.some((p) => p.name.toLowerCase() === term)

  async function add(p: Person) {
    const r = role || defaultRole(p.record_type)
    if (has(p.id, r)) {
      setError(`${p.name} is already on this project as ${roleName(r)}.`)
      return
    }
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('project_people')
      .insert({ project_id: projectId, person_id: p.id, role: r, note: note.trim() || null })
      .select(LINK_COLUMNS)
      .single()
    setBusy(false)
    if (error) setError(error.message)
    else {
      onAdded(data as ProjectPerson)
      setQ('')
      setNote('')
    }
  }

  async function createAndAdd() {
    const r = role || 'landowner'
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('people')
      .insert({ name: q.trim(), record_type: typeForRole(r) })
      .select(PERSON_COLUMNS)
      .single()
    setBusy(false)
    if (error) return setError(error.message)
    onPersonCreated(data as Person)
    await add({ ...(data as Person) })
  }

  return (
    <div className="pp-add">
      <div className="pp-add-row">
        <select value={role} onChange={(e) => setRole(e.target.value as Role | '')} aria-label="Role">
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
        <button type="button" onClick={onClose}>Done</button>
      </div>
      <input
        className="pp-add-note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Why are they on this project? (optional, e.g. met at the coffee shop, wants updates)"
        aria-label="Why they're on this project"
      />
      {error && <p className="error small">{error}</p>}
      <div className="pp-add-list">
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
        {term && !exact && (
          <button type="button" className="pp-add-item new" onClick={createAndAdd} disabled={busy}>
            <span>
              + New person “<strong>{q.trim()}</strong>”
            </span>
            <span className="small muted">as {roleName(role || 'landowner')}; fill in their details on People</span>
          </button>
        )}
        {!term && people.length === 0 && <p className="muted small">No people yet.</p>}
      </div>
    </div>
  )
}
