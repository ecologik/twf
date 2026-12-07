import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { pickContact } from '../contractors/data'
import InsuranceCell from '../contractors/InsuranceCell'
import { Logo, useLogoUrls } from '../contractors/logos'
import { fmtDate, insuranceState, ratingName, type Contractor } from '../contractors/types'
import { LINK_COLUMNS, type ProjectPerson } from '../people/links'
import type { Person } from '../people/types'


/**
 * "Contractors on this project", under the People card. A company is on a
 * project when one of its people is on it in the Contractor role, so adding a
 * contractor person shows their company here, and adding a company here puts
 * the people you tick (its main contact ticked to start with) on the
 * project's People. A company already here can be picked again to add more
 * of its people.
 */
export default function ProjectContractors({
  projectId,
  links,
  people,
  companies,
  onAdded,
  onRemoved,
}: {
  projectId: string
  links: ProjectPerson[]
  people: Person[]
  companies: Contractor[]
  onAdded: (l: ProjectPerson) => void
  onRemoved: (ids: string[]) => void
}) {
  const [adding, setAdding] = useState(false)
  const [companyId, setCompanyId] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const personById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people])
  const peopleOf = (cid: string) => people.filter((p) => p.record_type === 'contractor' && p.contractor_id === cid)
  const contractorLinks = useMemo(() => links.filter((l) => l.role === 'contractor'), [links])

  // Companies on the project, with the people who put them there.
  const onProject = useMemo(() => {
    const m = new Map<string, { company: Contractor; via: Person[]; linkIds: string[] }>()
    for (const l of contractorLinks) {
      const p = personById.get(l.person_id)
      const c = p?.contractor_id ? companies.find((x) => x.id === p.contractor_id) : undefined
      if (!p || !c) continue
      if (!m.has(c.id)) m.set(c.id, { company: c, via: [], linkIds: [] })
      m.get(c.id)!.via.push(p)
      m.get(c.id)!.linkIds.push(l.id)
    }
    return [...m.values()].sort((a, b) => a.company.name.localeCompare(b.company.name))
  }, [contractorLinks, personById, companies])
  const orphans = contractorLinks
    .map((l) => personById.get(l.person_id))
    .filter((p): p is Person => !!p && !p.contractor_id)
  const logoUrl = useLogoUrls(onProject.map((x) => x.company.logo_path))

  const isOn = (personId: string) => contractorLinks.some((l) => l.person_id === personId)
  const staff = companyId ? peopleOf(companyId) : []
  const toAdd = picked.filter((id) => !isOn(id))

  function chooseCompany(id: string) {
    setCompanyId(id)
    setError(null)
    // Start with the main contact ticked, unless the company is already here (then nobody new).
    const list = id ? peopleOf(id) : []
    const first = list.some((p) => isOn(p.id)) ? undefined : pickContact(list)
    setPicked(first ? [first.id] : [])
  }

  const toggle = (id: string) => setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))

  async function add() {
    if (!toAdd.length) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('project_people')
      .insert(toAdd.map((person_id) => ({ project_id: projectId, person_id, role: 'contractor' })))
      .select(LINK_COLUMNS)
    setBusy(false)
    if (error) setError(error.code === '23505' ? 'Someone picked is already on this project as Contractor.' : error.message)
    else {
      for (const row of (data ?? []) as ProjectPerson[]) onAdded(row)
      setCompanyId('')
      setPicked([])
      setAdding(false)
    }
  }

  async function remove(row: (typeof onProject)[number]) {
    const names = row.via.map((p) => p.name).join(', ')
    if (!window.confirm(`Take ${row.company.name} off this project? This also takes ${names} off its People as Contractor.`)) return
    setError(null)
    const { error } = await supabase.from('project_people').delete().in('id', row.linkIds)
    if (error) setError(error.message)
    else onRemoved(row.linkIds)
  }

  return (
    <section className="card people-tab project-contractors">
      <div className="people-tab-head">
        <div>
          <h2 className="card-title">Contractors on this project</h2>
          <p className="muted small">
            Companies whose people are on this project as Contractor. Adding a company puts the people you tick (its main contact to start with) on People too. Take extra people off with × on People; the last one from each company stays until the company comes off here.
          </p>
        </div>
        {!adding && (
          <button type="button" onClick={() => setAdding(true)}>
            + Add contractor
          </button>
        )}
      </div>

      {adding && (
        <div className="pp-add">
          <div className="pc-add-row">
            <select value={companyId} onChange={(e) => chooseCompany(e.target.value)} aria-label="Company" autoFocus>
              <option value="">Choose a company…</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{onProject.some((x) => x.company.id === c.id) ? ' (on this project)' : ''}
                </option>
              ))}
            </select>
            <button type="button" className="primary" onClick={add} disabled={busy || !toAdd.length}>
              {toAdd.length > 1 ? `Add ${toAdd.length} people` : 'Add'}
            </button>
            <button type="button" onClick={() => { setAdding(false); setCompanyId(''); setPicked([]); setError(null) }}>
              Cancel
            </button>
          </div>
          {companyId && staff.length > 0 && (
            <div className="pc-pick" role="group" aria-label="People at the company to put on this project">
              {staff.map((p) => {
                const on = isOn(p.id)
                return (
                  <label key={p.id} className="check small">
                    <input type="checkbox" checked={on || picked.includes(p.id)} disabled={on} onChange={() => toggle(p.id)} />
                    {p.name}
                    {p.title && <span className="muted"> · {p.title}</span>}
                    {on && <span className="muted"> · already on this project</span>}
                  </label>
                )
              })}
            </div>
          )}
          {companyId && staff.length === 0 && (
            <p className="warn-text small">
              Nobody at this company yet. Add its people in the company panel on <Link to="/contractors">Contractors</Link>, then add it here.
            </p>
          )}
          {companies.length === 0 && (
            <p className="muted small">
              No companies yet. Add them on <Link to="/contractors">Contractors</Link>.
            </p>
          )}
        </div>
      )}

      {error && <p className="error small">{error}</p>}
      {onProject.length === 0 && orphans.length === 0 && !adding && (
        <p className="muted">No contractor on this project yet.</p>
      )}

      {onProject.length > 0 && (
        <ul className="project-people pc-list">
          {onProject.map((row) => {
            const c = row.company
            const ins = insuranceState(c)
            return (
              <li key={c.id}>
                <div className="pp-person">
                  <Logo name={c.name} url={logoUrl(c.logo_path)} size={40} />
                  <div className="pp-who">
                    <Link to={`/contractors?contractor=${c.id}`}>
                      <strong>{c.name}</strong>
                    </Link>
                    <span className="muted small">
                      {row.via.map((p) => p.name).join(', ')} · {ratingName(c.rating)}
                    </span>
                  </div>
                </div>
                <span className="small nowrap">
                  {ins === 'current' ? (
                    <span className="ok-text">✓ COI current to {fmtDate(c.insurance_expires!)}</span>
                  ) : (
                    <>
                      <InsuranceCell c={c} />
                      {ins === 'expired' && <div className="muted">Blocks federal reimbursement</div>}
                    </>
                  )}
                </span>
                <button
                  type="button"
                  className="icon-button small-x"
                  onClick={() => remove(row)}
                  aria-label={`Take ${c.name} off the project`}
                  title="Take off this project"
                >
                  ×
                </button>
              </li>
            )
          })}
        </ul>
      )}

      {orphans.length > 0 && (
        <p className="warn-text small pc-orphans">
          ⚠ {orphans.map((p, i) => (
            <span key={p.id}>
              {i > 0 && ', '}
              <Link to={`/people?person=${p.id}`}>{p.name}</Link>
            </span>
          ))}{' '}
          {orphans.length === 1 ? 'is' : 'are'} on this project as Contractor with no company matched.
        </p>
      )}
    </section>
  )
}
