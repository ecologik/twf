import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { REPORT_CYCLES, SOURCE_COLUMNS, type FundingSource } from './data'

/** Add or edit a funding source (name, short code, funder, colour, reporting). */
export default function SourceForm({
  source,
  nextSort,
  onSaved,
  onCancel,
}: {
  source: FundingSource | null
  nextSort?: number
  onSaved: (s: FundingSource) => void
  onCancel: () => void
}) {
  const [code, setCode] = useState(source?.code ?? '')
  const [name, setName] = useState(source?.name ?? '')
  const [funder, setFunder] = useState(source?.funder ?? '')
  const [color, setColor] = useState(source?.color ?? '#7a5ab8')
  const [cycle, setCycle] = useState(source?.report_cycle ?? '')
  const [notes, setNotes] = useState(source?.notes ?? '')
  const [active, setActive] = useState(source?.active ?? true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!code.trim() || !name.trim()) return setError('Give it a short code and a name.')
    setBusy(true)
    setError(null)
    const row = {
      code: code.trim(),
      name: name.trim(),
      funder: funder.trim() || null,
      color,
      report_cycle: cycle.trim() || null,
      notes: notes.trim() || null,
      active,
    }
    const q = source
      ? supabase.from('funding_sources').update(row).eq('id', source.id)
      : supabase.from('funding_sources').insert({ ...row, sort_order: nextSort ?? 100 })
    const { data, error } = await q.select(SOURCE_COLUMNS).single()
    setBusy(false)
    if (error) return setError(error.code === '23505' ? 'Another source already uses that code.' : error.message)
    onSaved(data as FundingSource)
  }

  return (
    <form className="card fund-form" onSubmit={save}>
      <h2 className="card-title">{source ? `Edit ${source.code}` : 'Add a funding source'}</h2>
      <div className="fund-form-grid">
        <label>
          Short code
          <input value={code} onChange={(e) => setCode(e.target.value)} maxLength={20} placeholder="e.g. CWI" required />
        </label>
        <label className="span2">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="Clean Water Indiana" required />
        </label>
        <label>
          Colour
          <input type="color" value={color} onChange={(e) => setColor(e.target.value)} />
        </label>
        <label className="span2">
          Funder
          <input value={funder} onChange={(e) => setFunder(e.target.value)} maxLength={200} placeholder="Who the money comes from" />
        </label>
        <label>
          Reporting
          <input list="report-cycles" value={cycle} onChange={(e) => setCycle(e.target.value)} maxLength={60} placeholder="Quarterly" />
          <datalist id="report-cycles">
            {REPORT_CYCLES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
        <label className="span3">
          Notes
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={5000} placeholder="Grant number, project officer, match rules…" />
        </label>
        {source && (
          <label className="check">
            <input type="checkbox" checked={!active} onChange={(e) => setActive(!e.target.checked)} />
            Retired (hidden when adding funding to a project; its history stays)
          </label>
        )}
      </div>
      {error && <p className="error">{error}</p>}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : source ? 'Save' : 'Add source'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
      </div>
    </form>
  )
}
