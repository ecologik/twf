import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { driveFileUrl } from '../../lib/driveFolders'
import { supabase } from '../../lib/supabase'
import DriveDialog from '../projects/DriveDialog'
import type { ProjectPerson } from './links'
import PersonActivity from './PersonActivity'
import PersonProjects from './PersonProjects'
import { PersonGroups } from './groups'
import { PersonFields } from './fields'
import { PersonFlags } from './flags'
import { Avatar, removePersonPhoto, uploadPersonPhoto, usePhotoUrls } from './photos'
import {
  PERSON_COLUMNS,
  RECORD_TYPES,
  emptyPerson,
  needsW9,
  recordTypeName,
  unmatchedContractor,
  type Company,
  type Person,
  type PersonDraft,
  type RecordType,
} from './types'

/** Remembers the Drive folder W-9s were last picked from, so the next pick starts there. */
const W9_FOLDER_KEY = 'twf.w9-folder'

const blank = (v: string) => (v.trim() === '' ? null : v.trim())

/**
 * Side panel for adding or editing one person, fixed to the browser's right edge.
 * `person` null = a new person. Calls onSaved with the saved row, onDeleted with its id.
 */
export default function PersonPanel({
  person,
  newType,
  companies = [],
  onClose,
  onSaved,
  onDeleted,
  onLinksChange,
  onPhotoChange,
  onActivityChange,
  onGroupsChange,
  onFieldsChange,
  onOpenPerson,
  onShowGroup,
}: {
  person: Person | null
  newType?: RecordType
  /** Contracting companies, for matching a contractor person to one. */
  companies?: Company[]
  onLinksChange?: (personId: string, links: ProjectPerson[]) => void
  onPhotoChange?: (personId: string, path: string | null) => void
  /** Called after an Activity log entry is added or deleted. */
  onActivityChange?: () => void
  /** Called after the person joins or leaves a group (or a group is made). */
  onGroupsChange?: () => void
  /** Called after an Other details field is added, changed or removed. */
  onFieldsChange?: () => void
  /** Opens another person's panel (from a group's member list). */
  onOpenPerson?: (id: string) => void
  /** Filters the list to one group (from a group chip). */
  onShowGroup?: (groupId: string) => void
  onClose: () => void
  onSaved: (p: Person) => void
  onDeleted: (id: string) => void
}) {
  const [draft, setDraft] = useState<PersonDraft>(() => (person ? toDraft(person) : emptyPerson(newType)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState(false)
  const [photoPath, setPhotoPath] = useState(person?.photo_path ?? null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [photoError, setPhotoError] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const photoUrl = usePhotoUrls([photoPath])
  // Partners belong to a program (a program_people row with role 'partner'),
  // picked where everyone else types their organization.
  const [programs, setPrograms] = useState<Company[]>([])
  const [savedProgram, setSavedProgram] = useState<string | null>(null)
  const [partnerProgram, setPartnerProgram] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('programs')
      .select('id, name')
      .order('name')
      .then(({ data }) => setPrograms((data ?? []) as Company[]))
    if (!person) return
    supabase
      .from('program_people')
      .select('program_id')
      .eq('person_id', person.id)
      .eq('role', 'partner')
      .order('created_at')
      .limit(1)
      .then(({ data }) => {
        const id = (data?.[0]?.program_id as string | undefined) ?? null
        setSavedProgram(id)
        setPartnerProgram(id)
      })
  }, [person])

  async function pickPhoto(file: File | undefined) {
    if (!file || !person) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      const path = await uploadPersonPhoto(person.id, file, photoPath)
      setPhotoPath(path)
      onPhotoChange?.(person.id, path)
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : String(e))
    }
    setPhotoBusy(false)
    if (fileInput.current) fileInput.current.value = ''
  }

  async function dropPhoto() {
    if (!person || !photoPath || !window.confirm('Remove this photo?')) return
    setPhotoBusy(true)
    setPhotoError(null)
    try {
      await removePersonPhoto(person.id, photoPath)
      setPhotoPath(null)
      onPhotoChange?.(person.id, null)
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : String(e))
    }
    setPhotoBusy(false)
  }

  const original = person ? toDraft(person) : emptyPerson(newType)
  const isPartner = draft.record_type === 'partner'
  const dirty =
    JSON.stringify(draft) !== JSON.stringify(original) || (isPartner ? partnerProgram : null) !== savedProgram

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !browsing && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [browsing, onClose])

  const set = <K extends keyof PersonDraft>(k: K, v: PersonDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const text = (k: 'name' | 'title' | 'organization' | 'email' | 'personal_email' | 'phone' | 'other_phone' | 'street' | 'city' | 'state' | 'zip') => ({
    value: draft[k] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value),
  })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.name.trim()) {
      setError('A name is needed.')
      return
    }
    setSaving(true)
    setError(null)
    const isContractor = draft.record_type === 'contractor'
    const company = isContractor ? companies.find((c) => c.id === draft.contractor_id) : undefined
    const program = isPartner ? programs.find((g) => g.id === partnerProgram) : undefined
    const row = {
      ...draft,
      // Only contractors belong to a company; their organization follows the company's name.
      contractor_id: isContractor ? draft.contractor_id : null,
      name: draft.name.trim(),
      title: blank(draft.title ?? ''),
      // A partner's organization follows their program's name.
      organization: company ? company.name : program ? program.name : blank(draft.organization ?? ''),
      email: blank(draft.email ?? ''),
      personal_email: blank(draft.personal_email ?? ''),
      phone: blank(draft.phone ?? ''),
      other_phone: blank(draft.other_phone ?? ''),
      street: blank(draft.street ?? ''),
      city: blank(draft.city ?? ''),
      state: blank(draft.state ?? '')?.toUpperCase() ?? null,
      zip: blank(draft.zip ?? ''),
    }
    const q = person
      ? supabase.from('people').update(row).eq('id', person.id)
      : supabase.from('people').insert(row)
    const { data, error } = await q.select(PERSON_COLUMNS).single()
    if (error) {
      setSaving(false)
      return setError(error.message)
    }
    const next = isPartner ? partnerProgram : null
    if (next !== savedProgram) {
      const problem = await movePartner((data as Person).id, savedProgram, next)
      if (problem) {
        setSaving(false)
        return setError(`Saved, but the program didn't change: ${problem}`)
      }
    }
    setSaving(false)
    onSaved(data as Person)
  }

  /**
   * Moves a partner from one program to another (either can be null): takes
   * them off the old program and puts them on the new one, and on its projects
   * that aren't closed out. Projects they're already on stay as they are.
   */
  async function movePartner(personId: string, from: string | null, to: string | null): Promise<string | null> {
    if (from) {
      const { error } = await supabase
        .from('program_people')
        .delete()
        .eq('person_id', personId)
        .eq('program_id', from)
        .eq('role', 'partner')
      if (error) return error.message
    }
    if (to) {
      const { error } = await supabase
        .from('program_people')
        .upsert({ program_id: to, person_id: personId, role: 'partner' }, { onConflict: 'program_id,person_id,role', ignoreDuplicates: true })
      if (error) return error.message
      const { data: projects } = await supabase
        .from('projects')
        .select('id, stages!inner(is_closed)')
        .eq('program_id', to)
        .eq('stages.is_closed', false)
      if (projects?.length) {
        const { error } = await supabase.from('project_people').upsert(
          projects.map((x) => ({ project_id: x.id, person_id: personId, role: 'partner', program_id: to })),
          { onConflict: 'project_id,person_id,role', ignoreDuplicates: true },
        )
        if (error) return error.message
      }
    }
    setSavedProgram(to)
    return null
  }

  async function remove() {
    if (!person || !window.confirm(`Delete “${person.name}”? This can't be undone.`)) return
    setSaving(true)
    const { error } = await supabase.from('people').delete().eq('id', person.id)
    setSaving(false)
    if (error) setError(error.message)
    else onDeleted(person.id)
  }

  const company = companies.find((c) => c.id === draft.contractor_id)
  const program = programs.find((g) => g.id === partnerProgram)
  const eyebrow = [recordTypeName(draft.record_type), draft.title].filter(Boolean).join(' · ')

  return (
    <>
      <div className="person-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="person-panel" role="dialog" aria-label={person ? person.name : 'New person'}>
        <form onSubmit={save} className="person-panel-form">
          <div className="person-panel-head">
            <button
              type="button"
              className="avatar-button"
              onClick={() => person && fileInput.current?.click()}
              disabled={!person || photoBusy}
              title={person ? (photoPath ? 'Change photo' : 'Upload a photo') : 'Add the person first'}
            >
              <Avatar name={draft.name || '?'} url={photoUrl(photoPath)} size={72} />
            </button>
            <div className="person-panel-title">
              <div className="person-panel-eyebrow">{eyebrow}</div>
              <h2>{draft.name.trim() || (person ? person.name : 'New person')}</h2>
              {draft.record_type === 'contractor' && company ? (
                <div className="small">
                  <Link to={`/contractors?contractor=${company.id}`}>{company.name}</Link>
                </div>
              ) : draft.record_type === 'contractor' ? (
                <div className="muted small">No company matched</div>
              ) : isPartner && program ? (
                <div className="small">
                  <Link to={`/programs?program=${program.id}`}>{program.name}</Link>
                </div>
              ) : isPartner ? (
                <div className="muted small">No program picked</div>
              ) : (
                draft.organization && <div className="muted small">{draft.organization}</div>
              )}
              <PersonFlags person={draft} />
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
          </div>

          <div className="person-panel-body">
            {unmatchedContractor(draft) && (
              <div className="unmatched-note">
                <strong className="warn-text">⚠ Not matched to a company</strong>
                <p className="muted small">
                  A contractor has to belong to a contracting company: that is what carries the insurance certificate,
                  the W-9 and the contract. Pick it under Contractor company below
                  {companies.length === 0 && <>, after adding it on <Link to="/contractors">Contractors</Link></>}.
                </p>
              </div>
            )}

            <section>
              <h3 className="person-section">Photo</h3>
              {person ? (
                <div className="photo-row">
                  <div className="stack">
                    <div className="form-actions">
                      <button type="button" onClick={() => fileInput.current?.click()} disabled={photoBusy}>
                        {photoBusy ? 'Saving…' : photoPath ? 'Change photo…' : 'Upload photo…'}
                      </button>
                      {photoPath && (
                        <button type="button" className="link-button small" onClick={dropPhoto} disabled={photoBusy}>
                          Remove
                        </button>
                      )}
                    </div>
                    <span className="muted small">JPEG or PNG. Saved straight away, shrunk to 600px.</span>
                    {photoError && <span className="error small">{photoError}</span>}
                  </div>
                  <input
                    ref={fileInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => pickPhoto(e.target.files?.[0])}
                  />
                </div>
              ) : (
                <p className="muted small">Add the person first, then upload their photo.</p>
              )}
            </section>

            <section>
              <h3 className="person-section">Person</h3>
              <div className="person-grid">
                <label>
                  Name
                  <input {...text('name')} required autoFocus={!person} />
                </label>
                <label>
                  Title / role
                  <input {...text('title')} placeholder="e.g. Producer, Owner" />
                </label>
                <label>
                  Record type
                  <select value={draft.record_type} onChange={(e) => set('record_type', e.target.value as RecordType)}>
                    {RECORD_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </label>
                {draft.record_type === 'contractor' ? (
                  <label>
                    Contractor company
                    <select
                      value={draft.contractor_id ?? ''}
                      onChange={(e) => set('contractor_id', e.target.value || null)}
                    >
                      <option value="">— not matched —</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    </select>
                  </label>
                ) : isPartner ? (
                  <label>
                    Program
                    <select value={partnerProgram ?? ''} onChange={(e) => setPartnerProgram(e.target.value || null)}>
                      <option value="">— no program —</option>
                      {programs.map((g) => (
                        <option key={g.id} value={g.id}>{g.name}</option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label>
                    Organization
                    <input {...text('organization')} placeholder="Company, farm or agency" />
                  </label>
                )}
                {isPartner && (
                  <p className="muted small field-help span-all">
                    {programs.length === 0 ? (
                      <>Add the program on <Link to="/programs">Programs</Link> first. </>
                    ) : (
                      'Saving puts them on this program, and as Partner on its projects that aren\'t closed out.'
                    )}
                  </p>
                )}
                <label>
                  Mobile phone
                  <input type="tel" {...text('phone')} />
                </label>
                <label>
                  Other phone
                  <input type="tel" {...text('other_phone')} />
                </label>
                <label>
                  Work email
                  <input type="email" {...text('email')} />
                </label>
                <label>
                  Personal email
                  <input type="email" {...text('personal_email')} />
                </label>
                <div className="person-checks span-all">
                  <label className="check">
                    <input type="checkbox" checked={draft.deceased} onChange={(e) => set('deceased', e.target.checked)} />
                    Deceased
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={draft.no_communication}
                      onChange={(e) => set('no_communication', e.target.checked)}
                    />
                    No communication
                  </label>
                </div>
                {(draft.deceased || draft.no_communication) && (
                  <p className="muted small field-help span-all">
                    Note emails skip them, even when they're tagged.
                  </p>
                )}
              </div>
            </section>

            {person ? (
              <PersonGroups
                personId={person.id}
                personName={person.name}
                onChange={onGroupsChange}
                onOpenPerson={onOpenPerson}
                onShowGroup={onShowGroup}
              />
            ) : (
              <section>
                <h3 className="person-section">Groups</h3>
                <p className="muted small">Add the person first, then put them in a family, farm or other group.</p>
              </section>
            )}

            {person && <PersonFields personId={person.id} onChange={onFieldsChange} />}

            {person ? (
              <PersonActivity personId={person.id} onChange={onActivityChange} />
            ) : (
              <section>
                <h3 className="person-section">Activity log</h3>
                <p className="muted small">Add the person first, then log calls, emails, visits and events.</p>
              </section>
            )}

            <section>
              <h3 className="person-section">Address</h3>
              <div className="person-grid address">
                <label className="span-all">
                  Street
                  <input {...text('street')} autoComplete="off" />
                </label>
                <label>
                  City
                  <input {...text('city')} autoComplete="off" />
                </label>
                <label>
                  State
                  <input {...text('state')} maxLength={2} autoComplete="off" />
                </label>
                <label>
                  ZIP
                  <input {...text('zip')} inputMode="numeric" maxLength={10} autoComplete="off" />
                </label>
              </div>
            </section>

            <section>
              <h3 className="person-section">Paperwork</h3>
              <div className="w9-row">
                <div className="w9-label">
                  <strong>W-9</strong>
                  {draft.w9_drive_file_id ? (
                    <a href={driveFileUrl(draft.w9_drive_file_id)} target="_blank" rel="noreferrer" className="small">
                      {draft.w9_file_name ?? 'Open in Drive'} ↗
                    </a>
                  ) : (
                    <span className="small muted">
                      {needsW9(draft) ? 'Not on file' : `Not usually needed for ${isPartner ? 'partners' : 'staff'}`}
                    </span>
                  )}
                </div>
                <div className="form-actions">
                  <button type="button" onClick={() => setBrowsing(true)}>
                    {draft.w9_drive_file_id ? 'Change…' : 'Choose from Drive…'}
                  </button>
                  {draft.w9_drive_file_id && (
                    <button
                      type="button"
                      className="link-button small"
                      onClick={() => setDraft((d) => ({ ...d, w9_drive_file_id: null, w9_file_name: null }))}
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
              <p className="muted small field-help">
                The W-9 stays in Google Drive. Only the link is saved here, and it opens for people who can see that Drive folder.
              </p>
            </section>

            {person && (
              <PersonProjects
                personId={person.id}
                recordType={person.record_type}
                onChange={(links) => onLinksChange?.(person.id, links)}
              />
            )}
          </div>

          <div className="person-panel-foot">
            {error && <p className="error small">{error}</p>}
            <div className="form-actions">
              {person && (
                <button type="button" className="danger-link" onClick={remove} disabled={saving}>
                  Delete
                </button>
              )}
              <span className="spacer" />
              <button type="button" onClick={onClose}>{dirty ? 'Discard' : 'Close'}</button>
              <button type="submit" className="primary" disabled={saving || (!!person && !dirty)}>
                {saving ? 'Saving…' : person ? 'Save' : 'Add person'}
              </button>
            </div>
          </div>
        </form>
      </aside>

      {browsing && (
        <DriveDialog
          mode="file"
          title={`Choose ${draft.name.trim() || 'this person'}'s W-9`}
          rememberKey={W9_FOLDER_KEY}
          onClose={() => setBrowsing(false)}
          onPick={(f) => {
            setDraft((d) => ({ ...d, w9_drive_file_id: f.id, w9_file_name: f.name }))
            setBrowsing(false)
          }}
        />
      )}
    </>
  )
}

function toDraft(p: Person): PersonDraft {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, updated_at, photo_path, ...rest } = p
  return rest
}
