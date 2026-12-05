import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { driveFileUrl } from '../../lib/driveFolders'
import { supabase } from '../../lib/supabase'
import { stageName } from '../projects/stages'
import DriveDialog from '../projects/DriveDialog'
import type { CompanyPerson, useContractorData } from './data'
import InsuranceCell from './InsuranceCell'
import { Logo, removeLogo, uploadLogo, useLogoUrls } from './logos'
import {
  CONTRACTOR_COLUMNS,
  normalize,
  RATINGS,
  emptyContractor,
  fmtDate,
  insuranceState,
  money,
  pct,
  ratingName,
  suggestRating,
  type Contractor,
  type ContractorDraft,
} from './types'

/** Remembers the Drive folder insurance certificates and W-9s were last picked from. */
const COI_FOLDER_KEY = 'twf.coi-folder'
const W9_FOLDER_KEY = 'twf.w9-folder'

const blank = (v: string | null) => (v == null || v.trim() === '' ? null : v.trim())

type TextKey = 'name' | 'short_name' | 'city' | 'state' | 'phone' | 'email' | 'notes'
type NumKey = 'partner_since' | 'invoice_days' | 'on_time_pct' | 'change_order_pct' | 'contracted_fy'

/**
 * Side panel for adding or editing one contracting company, fixed to the
 * browser's right edge (same look as the person panel). Matching people to the
 * company saves straight away; everything else saves with Save.
 */
export default function ContractorPanel({
  contractor,
  data,
  onClose,
  onSaved,
  onDeleted,
  onPeopleChange,
  onLogoChange,
}: {
  contractor: Contractor | null
  data: ReturnType<typeof useContractorData>
  onClose: () => void
  onSaved: (c: Contractor) => void
  onDeleted: (id: string) => void
  onPeopleChange: (update: (prev: CompanyPerson[]) => CompanyPerson[]) => void
  onLogoChange?: (id: string, path: string | null) => void
}) {
  const original = contractor ? toDraft(contractor) : emptyContractor()
  const [draft, setDraft] = useState<ContractorDraft>(original)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState<'coi' | 'w9' | null>(null)
  const [matching, setMatching] = useState(false)
  const dirty = JSON.stringify(draft) !== JSON.stringify(original)
  const [logoPath, setLogoPath] = useState(contractor?.logo_path ?? null)
  const [logoBusy, setLogoBusy] = useState(false)
  const [logoError, setLogoError] = useState<string | null>(null)
  const logoInput = useRef<HTMLInputElement>(null)
  const logoUrl = useLogoUrls([logoPath])

  async function pickLogo(file: File | undefined) {
    if (!file || !contractor) return
    setLogoBusy(true)
    setLogoError(null)
    try {
      const path = await uploadLogo(contractor.id, file, logoPath)
      setLogoPath(path)
      onLogoChange?.(contractor.id, path)
    } catch (e) {
      setLogoError(e instanceof Error ? e.message : String(e))
    }
    setLogoBusy(false)
    if (logoInput.current) logoInput.current.value = ''
  }

  async function dropLogo() {
    if (!contractor || !logoPath || !window.confirm('Remove this logo?')) return
    setLogoBusy(true)
    setLogoError(null)
    try {
      await removeLogo(contractor.id, logoPath)
      setLogoPath(null)
      onLogoChange?.(contractor.id, null)
    } catch (e) {
      setLogoError(e instanceof Error ? e.message : String(e))
    }
    setLogoBusy(false)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !browsing && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [browsing, onClose])

  const set = <K extends keyof ContractorDraft>(k: K, v: ContractorDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const text = (k: TextKey) => ({
    value: draft[k] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value),
  })
  const num = (k: NumKey) => ({
    type: 'number',
    value: draft[k] ?? '',
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(k, e.target.value === '' ? null : Number(e.target.value)),
  })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!draft.name.trim()) {
      setError('A company name is needed.')
      return
    }
    setSaving(true)
    setError(null)
    const row = {
      ...draft,
      name: draft.name.trim(),
      short_name: blank(draft.short_name),
      city: blank(draft.city),
      state: blank(draft.state)?.toUpperCase() ?? null,
      phone: blank(draft.phone),
      email: blank(draft.email),
      notes: blank(draft.notes),
    }
    const q = contractor
      ? supabase.from('contractors').update(row).eq('id', contractor.id)
      : supabase.from('contractors').insert(row)
    const { data: saved, error } = await q.select(CONTRACTOR_COLUMNS).single()
    setSaving(false)
    if (error) setError(error.code === '23505' ? 'There is already a company with that name.' : error.message)
    else onSaved(normalize(saved as Contractor))
  }

  async function remove() {
    if (!contractor) return
    const n = data.peopleOf(contractor.id).length
    const msg = `Delete “${contractor.name}”?${n ? ` Its ${n} ${n === 1 ? 'person stays' : 'people stay'} under People, unmatched.` : ''} This can't be undone.`
    if (!window.confirm(msg)) return
    setSaving(true)
    const { error } = await supabase.from('contractors').delete().eq('id', contractor.id)
    setSaving(false)
    if (error) setError(error.message)
    else onDeleted(contractor.id)
  }

  async function match(personId: string, companyId: string | null) {
    setMatching(true)
    setError(null)
    const { error } = await supabase.from('people').update({ contractor_id: companyId }).eq('id', personId)
    setMatching(false)
    if (error) setError(error.message)
    else onPeopleChange((prev) => prev.map((p) => (p.id === personId ? { ...p, contractor_id: companyId } : p)))
  }

  // What the tiles, rating hint and compliance list show: the draft, so edits show straight away.
  const view: Contractor = { ...(contractor ?? ({} as Contractor)), ...draft }
  const hint = suggestRating(view)
  const ins = insuranceState(view)
  const people = contractor ? data.peopleOf(contractor.id) : []
  const book = contractor ? data.bookOf(contractor.id) : []
  const practices = contractor ? data.practicesOf(contractor.id) : []
  const place = [[draft.city, draft.state].filter(Boolean).join(', '), draft.partner_since && `working with TWF since ${draft.partner_since}`]
    .filter(Boolean)
    .join(' · ')
  const coiMail =
    draft.email &&
    `mailto:${draft.email}?subject=${encodeURIComponent('Updated certificate of insurance for The Watershed Foundation')}`

  return (
    <>
      <div className="person-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="person-panel" role="dialog" aria-label={contractor ? contractor.name : 'New contractor'}>
        <form onSubmit={save} className="person-panel-form">
          <div className="person-panel-head">
            <button
              type="button"
              className="avatar-button"
              onClick={() => contractor && logoInput.current?.click()}
              disabled={!contractor || logoBusy}
              title={contractor ? (logoPath ? 'Change logo' : 'Upload a logo') : 'Add the company first'}
            >
              <Logo name={draft.name || '?'} url={logoUrl(logoPath)} size={72} />
            </button>
            <div className="person-panel-title">
              <div className="person-panel-eyebrow">Contractor · {ratingName(draft.rating)}</div>
              <h2>{draft.name.trim() || (contractor ? contractor.name : 'New contractor')}</h2>
              {place && <div className="muted small">{place}</div>}
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
          </div>

          <div className="person-panel-body">
            {practices.length > 0 && (
              <span className="type-tags">
                {practices.map((t) => (
                  <span key={t.id} className="type-tag">
                    <span className="swatch" style={{ background: t.color }} />
                    {t.name}
                  </span>
                ))}
              </span>
            )}

            <section>
              <h3 className="person-section">Logo</h3>
              {contractor ? (
                <div className="stack">
                  <div className="form-actions">
                    <button type="button" onClick={() => logoInput.current?.click()} disabled={logoBusy}>
                      {logoBusy ? 'Saving…' : logoPath ? 'Change logo…' : 'Upload logo…'}
                    </button>
                    {logoPath && (
                      <button type="button" className="link-button small" onClick={dropLogo} disabled={logoBusy}>
                        Remove
                      </button>
                    )}
                  </div>
                  <span className="muted small">PNG, JPEG or WebP. Saved straight away, shrunk to 400px; transparent PNGs stay transparent.</span>
                  {logoError && <span className="error small">{logoError}</span>}
                </div>
              ) : (
                <p className="muted small">Add the company first, then upload its logo.</p>
              )}
              <input
                ref={logoInput}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={(e) => pickLogo(e.target.files?.[0])}
              />
            </section>

            <div className="co-tiles">
              <div className="co-tile">
                <span className="muted small">Contracted this FY</span>
                <strong>{draft.contracted_fy != null ? money(draft.contracted_fy) : '—'}</strong>
              </div>
              <div className="co-tile">
                <span className="muted small">On-time completion</span>
                <strong>{draft.on_time_pct != null ? pct(draft.on_time_pct) : '—'}</strong>
              </div>
            </div>

            <section>
              <h3 className="person-section">Vendor rating</h3>
              <div className="pill-row" role="group" aria-label="Vendor rating">
                {RATINGS.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={`pill${draft.rating === r.id ? ' on' : ''}`}
                    aria-pressed={draft.rating === r.id}
                    title={r.tip}
                    onClick={() => set('rating', r.id)}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
              {hint && (
                <p className="muted small field-help">
                  {hint.rating === draft.rating ? (
                    <>Matches the numbers: {hint.why}.</>
                  ) : (
                    <>
                      The numbers point to <strong>{ratingName(hint.rating)}</strong>: {hint.why}. Staff make the final call.
                    </>
                  )}
                </p>
              )}
            </section>

            <section>
              <h3 className="person-section">Compliance</h3>
              <div className="person-grid">
                <label>
                  Insurance expires
                  <input
                    type="date"
                    value={draft.insurance_expires ?? ''}
                    onChange={(e) => set('insurance_expires', e.target.value || null)}
                  />
                </label>
                <div className="co-ins-state small">
                  {ins === 'current' ? (
                    <span className="ok-text">✓ Current through {fmtDate(draft.insurance_expires!, true)}</span>
                  ) : (
                    <InsuranceCell c={view} />
                  )}
                </div>
              </div>
              <DocRow
                label="Certificate of insurance"
                id={draft.coi_drive_file_id}
                name={draft.coi_file_name}
                onPick={() => setBrowsing('coi')}
                onRemove={() => setDraft((d) => ({ ...d, coi_drive_file_id: null, coi_file_name: null }))}
              />
              <DocRow
                label="W-9 (company)"
                id={draft.w9_drive_file_id}
                name={draft.w9_file_name}
                onPick={() => setBrowsing('w9')}
                onRemove={() => setDraft((d) => ({ ...d, w9_drive_file_id: null, w9_file_name: null }))}
              />
              <p className="muted small field-help">
                Expired insurance blocks reimbursement on federal awards. Documents stay in Google Drive; only the link is
                saved here.
              </p>
            </section>

            <section>
              <h3 className="person-section">Performance</h3>
              <div className="person-grid">
                <label>
                  Contracted this FY ($)
                  <input {...num('contracted_fy')} min={0} step={100} />
                </label>
                <label>
                  On-time completion (%)
                  <input {...num('on_time_pct')} min={0} max={100} step={0.1} />
                </label>
                <label>
                  Days to invoice (average)
                  <input {...num('invoice_days')} min={0} step={1} />
                </label>
                <label>
                  Change orders (% of value)
                  <input {...num('change_order_pct')} min={0} step={0.1} />
                </label>
              </div>
              <p className="muted small field-help">Typed in for now; there are no invoices or contracts in the database yet.</p>
            </section>

            <section>
              <h3 className="person-section">Company</h3>
              <div className="person-grid">
                <label className="span-all">
                  Name
                  <input {...text('name')} required autoFocus={!contractor} />
                </label>
                <label>
                  Short name (chart)
                  <input {...text('short_name')} placeholder="e.g. Frakes" />
                </label>
                <label>
                  Partner since (year)
                  <input {...num('partner_since')} min={1900} max={2100} step={1} />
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
                  Email
                  <input type="email" {...text('email')} />
                </label>
                <label>
                  Phone
                  <input type="tel" {...text('phone')} />
                </label>
                <label className="span-all">
                  Notes
                  <textarea {...text('notes')} rows={3} />
                </label>
              </div>
            </section>

            {contractor && (
              <section>
                <h3 className="person-section">People here</h3>
                <div className="co-people">
                  {people.map((p) => (
                    <span key={p.id} className="person-chip">
                      <Link to={`/people?person=${p.id}`}>{p.name}</Link>
                      <button
                        type="button"
                        className="chip-x"
                        aria-label={`Unmatch ${p.name}`}
                        title="Unmatch from this company"
                        disabled={matching}
                        onClick={() => match(p.id, null)}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  {people.length === 0 && <span className="muted small">Nobody matched yet.</span>}
                </div>
                {data.unmatched.length > 0 && (
                  <label className="co-match">
                    <span className="muted small">Match an unmatched contractor</span>
                    <select value="" disabled={matching} onChange={(e) => e.target.value && match(e.target.value, contractor.id)}>
                      <option value="">Choose a person…</option>
                      {data.unmatched.map((p) => (
                        <option key={p.id} value={p.id}>{p.name}{p.title ? ` (${p.title})` : ''}</option>
                      ))}
                    </select>
                  </label>
                )}
              </section>
            )}

            {contractor && (
              <section>
                <h3 className="person-section">Project book ({book.length})</h3>
                {book.length === 0 ? (
                  <p className="muted small">
                    Not on any project yet. Put one of its people on a project as Contractor (project page, People tab).
                  </p>
                ) : (
                  <ul className="co-book">
                    {book.map((b) => (
                      <li key={b.id}>
                        <Link to={`/projects/${b.id}`}>{b.name}</Link>
                        <span className="muted small">
                          {stageName(b.stage)} · {b.via.join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div>

          <div className="person-panel-foot">
            {error && <p className="error small">{error}</p>}
            <div className="form-actions">
              {contractor && (
                <button type="button" className="danger-link" onClick={remove} disabled={saving}>
                  Delete
                </button>
              )}
              {contractor && coiMail && (ins === 'expired' || ins === 'expiring' || ins === 'missing') && (
                <a className="button small-button" href={coiMail}>Request updated COI</a>
              )}
              <span className="spacer" />
              <button type="button" onClick={onClose}>{dirty ? 'Discard' : 'Close'}</button>
              <button type="submit" className="primary" disabled={saving || (!!contractor && !dirty)}>
                {saving ? 'Saving…' : contractor ? 'Save' : 'Add contractor'}
              </button>
            </div>
          </div>
        </form>
      </aside>

      {browsing && (
        <DriveDialog
          mode="file"
          title={`Choose ${draft.name.trim() || 'this company'}'s ${browsing === 'coi' ? 'certificate of insurance' : 'W-9'}`}
          rememberKey={browsing === 'coi' ? COI_FOLDER_KEY : W9_FOLDER_KEY}
          onClose={() => setBrowsing(null)}
          onPick={(f) => {
            setDraft((d) =>
              browsing === 'coi'
                ? { ...d, coi_drive_file_id: f.id, coi_file_name: f.name }
                : { ...d, w9_drive_file_id: f.id, w9_file_name: f.name },
            )
            setBrowsing(null)
          }}
        />
      )}
    </>
  )
}

function DocRow({
  label,
  id,
  name,
  onPick,
  onRemove,
}: {
  label: string
  id: string | null
  name: string | null
  onPick: () => void
  onRemove: () => void
}) {
  return (
    <div className="w9-row co-doc-row">
      <div className="w9-label">
        <strong>{label}</strong>
        {id ? (
          <a href={driveFileUrl(id)} target="_blank" rel="noreferrer" className="small">
            {name ?? 'Open in Drive'} ↗
          </a>
        ) : (
          <span className="small w9-missing">⚠ Not on file</span>
        )}
      </div>
      <div className="form-actions">
        <button type="button" onClick={onPick}>{id ? 'Change…' : 'Choose from Drive…'}</button>
        {id && (
          <button type="button" className="link-button small" onClick={onRemove}>
            Remove
          </button>
        )}
      </div>
    </div>
  )
}

function toDraft(c: Contractor): ContractorDraft {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { id, created_at, updated_at, logo_path, ...rest } = c
  return rest
}
