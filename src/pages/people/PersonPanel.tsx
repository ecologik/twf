import { useEffect, useState } from 'react'
import { driveFileUrl } from '../../lib/driveFolders'
import { supabase } from '../../lib/supabase'
import DriveDialog from '../projects/DriveDialog'
import type { ProjectPerson } from './links'
import PersonProjects from './PersonProjects'
import { PERSON_COLUMNS, RECORD_TYPES, emptyPerson, needsW9, recordTypeName, type Person, type PersonDraft, type RecordType } from './types'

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
  onClose,
  onSaved,
  onDeleted,
  onLinksChange,
}: {
  person: Person | null
  newType?: RecordType
  onLinksChange?: (personId: string, links: ProjectPerson[]) => void
  onClose: () => void
  onSaved: (p: Person) => void
  onDeleted: (id: string) => void
}) {
  const [draft, setDraft] = useState<PersonDraft>(() => (person ? toDraft(person) : emptyPerson(newType)))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState(false)

  const original = person ? toDraft(person) : emptyPerson(newType)
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !browsing && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [browsing, onClose])

  const set = <K extends keyof PersonDraft>(k: K, v: PersonDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const text = (k: 'name' | 'title' | 'organization' | 'email' | 'phone' | 'street' | 'city' | 'state' | 'zip') => ({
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
    const row = {
      ...draft,
      name: draft.name.trim(),
      title: blank(draft.title ?? ''),
      organization: blank(draft.organization ?? ''),
      email: blank(draft.email ?? ''),
      phone: blank(draft.phone ?? ''),
      street: blank(draft.street ?? ''),
      city: blank(draft.city ?? ''),
      state: blank(draft.state ?? '')?.toUpperCase() ?? null,
      zip: blank(draft.zip ?? ''),
    }
    const q = person
      ? supabase.from('people').update(row).eq('id', person.id)
      : supabase.from('people').insert(row)
    const { data, error } = await q.select(PERSON_COLUMNS).single()
    setSaving(false)
    if (error) setError(error.message)
    else onSaved(data as Person)
  }

  async function remove() {
    if (!person || !window.confirm(`Delete “${person.name}”? This can't be undone.`)) return
    setSaving(true)
    const { error } = await supabase.from('people').delete().eq('id', person.id)
    setSaving(false)
    if (error) setError(error.message)
    else onDeleted(person.id)
  }

  const eyebrow = [recordTypeName(draft.record_type), draft.title].filter(Boolean).join(' · ')

  return (
    <>
      <div className="person-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="person-panel" role="dialog" aria-label={person ? person.name : 'New person'}>
        <form onSubmit={save} className="person-panel-form">
          <div className="person-panel-head">
            <div>
              <div className="person-panel-eyebrow">{eyebrow}</div>
              <h2>{draft.name.trim() || (person ? person.name : 'New person')}</h2>
              {draft.organization && <div className="muted small">{draft.organization}</div>}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
          </div>

          <div className="person-panel-body">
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
                <label>
                  Organization
                  <input {...text('organization')} placeholder="Company, farm or agency" />
                </label>
                <label>
                  Email
                  <input type="email" {...text('email')} />
                </label>
                <label>
                  Phone
                  <input type="tel" {...text('phone')} />
                </label>
              </div>
            </section>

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
                      {needsW9(draft) ? 'Not on file' : 'Not usually needed for staff'}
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
  const { id, created_at, updated_at, ...rest } = p
  return rest
}
