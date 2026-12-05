import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import InsuranceCell from '../contractors/InsuranceCell'
import { Logo, useLogoUrls } from '../contractors/logos'
import { fmtDate, insuranceState, ratingName, type Contractor } from '../contractors/types'
import { LINK_COLUMNS, type ProjectPerson } from '../people/links'
import type { Person } from '../people/types'

/** Best guess at who to put on a project for a company: an owner, else a principal, else the first person. */
function pickContact(list: Person[]) {
  return (
    list.find((p) => /owner/i.test(p.title ?? '')) ??
    list.find((p) => /principal|president/i.test(p.title ?? '')) ??
    list[0]
  )
}

/**
 * "Contractors on this project", under the People card. A company is on a
 * project when one of its people is on it in the Contractor role, so adding a
 * contractor person shows their company here, and adding a company here puts
 * its owner (or a person you pick) on the project's People.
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
  const [personId, setPersonId] = useState('')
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

  const choosable = companies.filter((c) => !onProject.some((x) => x.company.id === c.id))
  const staff = companyId ? peopleOf(companyId) : []

  function chooseCompany(id: string) {
    setCompanyId(id)
    setError(null)
    setPersonId(id ? pickContact(peopleOf(id))?.id ?? '' : '')
  }

  async function add() {
    if (!personId) return
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('project_people')
      .insert({ project_id: projectId, person_id: personId, role: 'contractor' })
      .select(LINK_COLUMNS)
      .single()
    setBusy(false)
    if (error) setError(error.code === '23505' ? 'They are already on this project as Contractor.' : error.message)
    else {
      onAdded(data as ProjectPerson)
      setCompanyId('')
      setPersonId('')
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
            Companies whose people are on this project as Contractor. Adding a company puts its owner on People too.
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
              {choosable.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            {companyId && staff.length > 0 && (
              <select value={personId} onChange={(e) => setPersonId(e.target.value)} aria-label="Person at the company">
                {staff.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}{p.title ? ` (${p.title})` : ''}</option>
                ))}
              </select>
            )}
            <button type="button" className="primary" onClick={add} disabled={busy || !personId}>
              Add
            </button>
            <button type="button" onClick={() => { setAdding(false); setCompanyId(''); setError(null) }}>
              Cancel
            </button>
          </div>
          {companyId && staff.length === 0 && (
            <p className="warn-text small">
              Nobody at this company is on People yet. Add the owner on <Link to="/people">People</Link> as a
              Contractor and pick this company, then add it here.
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
