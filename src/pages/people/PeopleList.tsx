import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { driveFileUrl } from '../../lib/driveFolders'
import { supabase } from '../../lib/supabase'
import { ROLES, roleName, type ProjectPerson } from './links'
import PersonPanel from './PersonPanel'
import RecentActivity from './RecentActivity'
import { PersonFlags } from './flags'
import { ColumnPicker, useListColumns, type ColumnDef } from '../../components/ColumnPicker'
import { Avatar, usePhotoUrls } from './photos'
import { ReasonChips, useReasons } from './reasons'
import { GroupBar, GroupChip, usePeopleGroups } from './groups'
import {
  PERSON_COLUMNS,
  RECORD_TYPES,
  cityLine,
  needsW9,
  recordTypeName,
  unmatchedContractor,
  type Company,
  type Person,
  type RecordType,
} from './types'

const LIST_COLUMNS: ColumnDef[] = [
  { id: 'name', label: 'Name', always: true },
  { id: 'type', label: 'Type' },
  { id: 'organization', label: 'Organization' },
  { id: 'address', label: 'Address' },
  { id: 'projects', label: 'Projects' },
  { id: 'roles', label: 'Roles held' },
  { id: 'reasons', label: 'Why we spoke' },
  { id: 'groups', label: 'Groups' },
  { id: 'w9', label: 'W-9' },
  { id: 'contact', label: 'Contact' },
  { id: 'mobile', label: 'Mobile phone', default: false },
  { id: 'other_phone', label: 'Other phone', default: false },
  { id: 'work_email', label: 'Work email', default: false },
  { id: 'personal_email', label: 'Personal email', default: false },
  { id: 'updated', label: 'Last updated', default: false },
]

export default function PeopleList() {
  const cols = useListColumns('people', LIST_COLUMNS)
  const show = cols.show
  const [people, setPeople] = useState<Person[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [type, setType] = useState<RecordType | ''>('') // '' = all
  const [search, setSearch] = useState('')
  const [activityTick, setActivityTick] = useState(0)
  const { reasons, reload: reloadReasons } = useReasons()
  const [tags, setTags] = useState<{ reason_id: string; person_activities: { person_id: string } | null }[]>([])
  const { groups, members, reload: reloadGroups, setGroups } = usePeopleGroups()
  const [fields, setFields] = useState<{ person_id: string; label: string; value: string }[]>([])
  const [fieldsTick, setFieldsTick] = useState(0)
  const [companies, setCompanies] = useState<Company[]>([])
  const [links, setLinks] = useState<Pick<ProjectPerson, 'project_id' | 'person_id' | 'role'>[]>([])
  // The side panel: a person's id, 'new', or closed. Kept in ?person= so a project page can link here.
  const [params, setParams] = useSearchParams()
  const open = params.get('person')
  const reason = params.get('reason') ?? '' // '' = any; kept in ?reason= so a filtered list can be shared
  const setParam = (key: string, v: string | null) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (v) next.set(key, v)
        else next.delete(key)
        return next
      },
      { replace: true },
    )
  const setOpen = (v: string | null) => setParam('person', v)
  const setReason = (v: string) => setParam('reason', v || null)
  const group = params.get('group') ?? '' // '' = any; kept in ?group=
  const setGroup = (v: string) => setParam('group', v || null)

  useEffect(() => {
    supabase
      .from('people')
      .select(PERSON_COLUMNS)
      .order('name')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setPeople((data ?? []) as Person[])
      })
    supabase
      .from('contractors')
      .select('id, name')
      .order('name')
      .then(({ data }) => setCompanies((data ?? []) as Company[]))
    supabase
      .from('project_people')
      .select('project_id, person_id, role')
      .then(({ data }) => setLinks((data ?? []) as typeof links))
  }, [])

  // Reasons on everyone's Activity log entries, for the "Why we spoke" filter and column.
  useEffect(() => {
    supabase
      .from('person_activity_reasons')
      .select('reason_id, person_activities(person_id)')
      .then(({ data }) => setTags((data ?? []) as unknown as typeof tags))
    if (activityTick) reloadReasons()
  }, [activityTick, reloadReasons])

  /** Per person: the reasons on any of their log entries. */
  const personReasons = useMemo(() => {
    const m = new Map<string, Set<string>>()
    for (const t of tags) {
      const id = t.person_activities?.person_id
      if (!id) continue
      if (!m.has(id)) m.set(id, new Set())
      m.get(id)!.add(t.reason_id)
    }
    return m
  }, [tags])
  const reasonPeople = useMemo(() => {
    const m = new Map<string, number>()
    for (const set of personReasons.values()) for (const r of set) m.set(r, (m.get(r) ?? 0) + 1)
    return m
  }, [personReasons])

  /** Per person: how many projects, and which roles they hold (in role order). */
  const onProjects = useMemo(() => {
    const m = new Map<string, { projects: Set<string>; roles: Set<string> }>()
    for (const l of links) {
      if (!m.has(l.person_id)) m.set(l.person_id, { projects: new Set(), roles: new Set() })
      m.get(l.person_id)!.projects.add(l.project_id)
      m.get(l.person_id)!.roles.add(l.role)
    }
    return m
  }, [links])

  // Other details (label + value pairs), so search finds them too.
  useEffect(() => {
    supabase
      .from('person_fields')
      .select('person_id, label, value')
      .then(({ data }) => setFields((data ?? []) as typeof fields))
  }, [fieldsTick])
  const personFieldText = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const f of fields) {
      if (!m.has(f.person_id)) m.set(f.person_id, [])
      m.get(f.person_id)!.push(`${f.label}: ${f.value}`)
    }
    return m
  }, [fields])

  /** Per person: the groups they're in, by name. */
  const personGroups = useMemo(() => {
    const byId = new Map(groups.map((g) => [g.id, g]))
    const m = new Map<string, typeof groups>()
    for (const x of members) {
      const g = byId.get(x.group_id)
      if (!g) continue
      if (!m.has(x.person_id)) m.set(x.person_id, [])
      m.get(x.person_id)!.push(g)
    }
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name))
    return m
  }, [groups, members])
  const groupSize = useMemo(() => {
    const m = new Map<string, number>()
    for (const x of members) m.set(x.group_id, (m.get(x.group_id) ?? 0) + 1)
    return m
  }, [members])
  const currentGroup = groups.find((g) => g.id === group)

  const counts = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of people ?? []) m.set(p.record_type, (m.get(p.record_type) ?? 0) + 1)
    return m
  }, [people])

  const companyName = useMemo(() => new Map(companies.map((c) => [c.id, c.name])), [companies])
  const unmatched = useMemo(() => (people ?? []).filter(unmatchedContractor), [people])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    const order = new Map(RECORD_TYPES.map((t, i) => [t.id as string, i]))
    return (people ?? [])
      .filter((p) => !type || p.record_type === type)
      .filter((p) => !reason || personReasons.get(p.id)?.has(reason))
      .filter((p) => !group || personGroups.get(p.id)?.some((g) => g.id === group))
      .filter(
        (p) =>
          !q ||
          [p.name, p.title, p.organization, p.contractor_id ? companyName.get(p.contractor_id) : null, p.email, p.personal_email, p.phone, p.other_phone, p.street, p.city, ...(personGroups.get(p.id) ?? []).map((g) => g.name), ...(personFieldText.get(p.id) ?? [])]
            .some((v) => v?.toLowerCase().includes(q)),
      )
      .sort((a, b) => (order.get(a.record_type)! - order.get(b.record_type)!) || a.name.localeCompare(b.name))
  }, [people, type, search, companyName, reason, personReasons, group, personGroups, personFieldText])

  const missingW9 = useMemo(() => (people ?? []).filter((p) => needsW9(p) && !p.w9_drive_file_id).length, [people])
  const photoUrl = usePhotoUrls((people ?? []).map((p) => p.photo_path))
  const current = open && open !== 'new' ? (people ?? []).find((p) => p.id === open) ?? null : null

  function saved(p: Person) {
    setPeople((prev) => {
      const list = prev ?? []
      return list.some((x) => x.id === p.id) ? list.map((x) => (x.id === p.id ? p : x)) : [...list, p]
    })
    setOpen(null)
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>People</h1>
          <p className="muted page-intro">
            Staff, farmers, landowners and the people at each contracting company. One record per person, however
            many projects they turn up on.
          </p>
        </div>
        <div className="form-actions">
          <ColumnPicker {...cols.picker} />
          {people && (
            <span className="count-chip">
              {people.length} {people.length === 1 ? 'person' : 'people'}
            </span>
          )}
          <button className="primary" onClick={() => setOpen('new')}>+ Add person</button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {people === null && !error && <p className="muted">Loading…</p>}

      {people && <RecentActivity refresh={activityTick} onOpen={setOpen} />}

      {unmatched.length > 0 && (
        <div className="card unmatched-card">
          <strong className="warn-text">
            ⚠ {unmatched.length} contractor{unmatched.length === 1 ? '' : 's'} not matched to a company
          </strong>
          <p className="muted small">
            {unmatched.map((p) => p.name).join(', ')}: a person recorded as a contractor has to belong to a contracting
            company, or the invoice has nowhere to go and the insurance check has nothing to check.
          </p>
          <div className="form-actions">
            {unmatched.map((p) => (
              <button key={p.id} type="button" onClick={() => setOpen(p.id)}>
                Match {p.name.split(' ')[0]}
              </button>
            ))}
          </div>
        </div>
      )}

      {people && people.length > 0 && (
        <div className="list-filters people-filters">
          <input
            type="search"
            className="people-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search people…"
            aria-label="Search people"
          />
          <div className="pill-row" role="group" aria-label="Filter by record type">
            <button type="button" className={`pill${type === '' ? ' on' : ''}`} onClick={() => setType('')}>
              All
            </button>
            {RECORD_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`pill${type === t.id ? ' on' : ''}`}
                onClick={() => setType(type === t.id ? '' : t.id)}
                aria-pressed={type === t.id}
              >
                {t.name}
                <span className="pill-count">{counts.get(t.id) ?? 0}</span>
              </button>
            ))}
          </div>
          <label className="reason-filter">
            <span className="muted small">Why we spoke</span>
            <select value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Filter by why we spoke">
              <option value="">Any reason</option>
              {reasons.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({reasonPeople.get(r.id) ?? 0})
                </option>
              ))}
            </select>
          </label>
          {groups.length > 0 && (
            <label className="reason-filter">
              <span className="muted small">Group</span>
              <select value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Filter by group">
                <option value="">Any group</option>
                {groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({groupSize.get(g.id) ?? 0})
                  </option>
                ))}
              </select>
            </label>
          )}
          {missingW9 > 0 && (
            <span className="muted small">
              {missingW9} without a W-9
            </span>
          )}
        </div>
      )}

      {people && currentGroup && (
        <GroupBar
          group={currentGroup}
          count={groupSize.get(currentGroup.id) ?? 0}
          onChanged={(g) => setGroups((prev) => prev.map((x) => (x.id === g.id ? g : x)).sort((a, b) => a.name.localeCompare(b.name)))}
          onDeleted={() => {
            setGroup('')
            reloadGroups()
          }}
          onClear={() => setGroup('')}
        />
      )}

      {people && (
        people.length === 0 ? (
          <p className="muted">No people yet. Add the first one, or run the sample data in supabase/seed/fake_people.sql.</p>
        ) : shown.length === 0 ? (
          <p className="muted">
            Nobody matches.
            {reason && ' The reason filter looks at everyone\'s Activity log: tag entries with a reason to have them show up here.'}
          </p>
        ) : (
          <table className="list people-table">
            <thead>
              <tr>
                <th>Name</th>
                {show('type') && <th>Type</th>}
                {show('organization') && <th>Organization</th>}
                {show('address') && <th>Address</th>}
                {show('projects') && <th className="num">Projects</th>}
                {show('roles') && <th>Roles held</th>}
                {show('reasons') && <th>Why we spoke</th>}
                {show('groups') && <th>Groups</th>}
                {show('w9') && <th>W-9</th>}
                {show('contact') && <th>Contact</th>}
                {show('mobile') && <th>Mobile phone</th>}
                {show('other_phone') && <th>Other phone</th>}
                {show('work_email') && <th>Work email</th>}
                {show('personal_email') && <th>Personal email</th>}
                {show('updated') && <th>Last updated</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => (
                <tr
                  key={p.id}
                  className={`clickable${open === p.id ? ' selected' : ''}${p.deceased ? ' deceased' : ''}`}
                  onClick={() => setOpen(p.id)}
                >
                  <td>
                    <div className="person-cell">
                      <Avatar name={p.name} url={photoUrl(p.photo_path)} />
                      <div>
                        <button type="button" className="link-button person-name" onClick={() => setOpen(p.id)}>
                          <strong>{p.name}</strong>
                        </button>
                        {p.title && <div className="muted small">{p.title}</div>}
                        <PersonFlags person={p} />
                      </div>
                    </div>
                  </td>
                  {show('type') && (
                  <td>
                    <span className="type-chip">{recordTypeName(p.record_type)}</span>
                  </td>
                  )}
                  {show('organization') && (
                  <td>
                    {p.record_type === 'contractor' ? (
                      p.contractor_id && companyName.has(p.contractor_id) ? (
                        <Link
                          to={`/contractors?contractor=${p.contractor_id}`}
                          className="company-link"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {companyName.get(p.contractor_id)}
                        </Link>
                      ) : (
                        <span className="warn-text small">⚠ No company</span>
                      )
                    ) : (
                      p.organization ?? <span className="muted">—</span>
                    )}
                  </td>
                  )}
                  {show('address') && (
                  <td className="small nowrap">
                    {p.street || cityLine(p) ? (
                      <>
                        {p.street && <div>{p.street}</div>}
                        <div className="muted">{cityLine(p)}</div>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  )}
                  {show('projects') && (
                  <td className="num">{onProjects.get(p.id)?.projects.size ?? 0}</td>
                  )}
                  {show('roles') && (
                  <td>
                    <span className="role-chips">
                      {ROLES.filter((r) => onProjects.get(p.id)?.roles.has(r.id)).map((r) => (
                        <span key={r.id} className={`role-chip role-${r.id}`}>{roleName(r.id)}</span>
                      ))}
                    </span>
                  </td>
                  )}
                  {show('reasons') && (
                  <td>
                    <ReasonChips reasons={reasons} ids={[...(personReasons.get(p.id) ?? [])]} />
                  </td>
                  )}
                  {show('groups') && (
                  <td>
                    <span className="group-chips">
                      {(personGroups.get(p.id) ?? []).map((g) => (
                        <GroupChip key={g.id} group={g} onClick={() => setGroup(g.id)} />
                      ))}
                    </span>
                  </td>
                  )}
                  {show('w9') && (
                  <td className="small" onClick={(e) => p.w9_drive_file_id && e.stopPropagation()}>
                    <W9Status person={p} />
                  </td>
                  )}
                  {show('contact') && (
                  <td className="small">
                    <ContactLines person={p} />
                  </td>
                  )}
                  {show('mobile') && <td className="small nowrap">{p.phone ?? <span className="muted">—</span>}</td>}
                  {show('other_phone') && <td className="small nowrap">{p.other_phone ?? <span className="muted">—</span>}</td>}
                  {show('work_email') && <td className="small">{p.email ?? <span className="muted">—</span>}</td>}
                  {show('personal_email') && <td className="small">{p.personal_email ?? <span className="muted">—</span>}</td>}
                  {show('updated') && <td className="muted small nowrap">{shortDate(p.updated_at)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )
      )}

      {/* Wait for the list, so a ?person= link opens that person rather than an empty form. */}
      {open && people && (open === 'new' || current) && (
        <PersonPanel
          key={open}
          person={current}
          newType={type || undefined}
          companies={companies}
          onClose={() => setOpen(null)}
          onSaved={saved}
          onActivityChange={() => setActivityTick((n) => n + 1)}
          onGroupsChange={reloadGroups}
          onFieldsChange={() => setFieldsTick((n) => n + 1)}
          onOpenPerson={setOpen}
          onShowGroup={(id) =>
            setParams(
              (prev) => {
                const next = new URLSearchParams(prev)
                next.set('group', id)
                next.delete('person')
                return next
              },
              { replace: true },
            )
          }
          onPhotoChange={(personId, path) =>
            setPeople((prev) => (prev ?? []).map((x) => (x.id === personId ? { ...x, photo_path: path } : x)))
          }
          onLinksChange={(personId, mine) =>
            setLinks((all) => [...all.filter((l) => l.person_id !== personId), ...mine])
          }
          onDeleted={(id) => {
            setPeople((prev) => (prev ?? []).filter((x) => x.id !== id))
            setOpen(null)
          }}
        />
      )}
    </>
  )
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

function W9Status({ person }: { person: Person }) {
  if (person.w9_drive_file_id) {
    return (
      <a
        className="w9-on-file"
        href={driveFileUrl(person.w9_drive_file_id)}
        target="_blank"
        rel="noreferrer"
        title={person.w9_file_name ? `Open ${person.w9_file_name} in Drive` : 'Open in Drive'}
      >
        ✓ On file
      </a>
    )
  }
  if (!needsW9(person)) return <span className="muted">n/a</span>
  return <span className="w9-missing">⚠ Missing</span>
}

/** The Contact cell: work and personal email, then mobile and other phone, each labelled. */
function ContactLines({ person: p }: { person: Person }) {
  const lines = [
    p.email && <div key="we">{p.email}</div>,
    p.personal_email && <div key="pe">{p.personal_email} <span className="muted">(personal)</span></div>,
    p.phone && <div key="m" className="muted">{p.phone} (mobile)</div>,
    p.other_phone && <div key="o" className="muted">{p.other_phone} (other)</div>,
  ].filter(Boolean)
  return lines.length ? <>{lines}</> : <span className="muted">—</span>
}
