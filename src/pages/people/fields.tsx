import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** A row of public.person_fields: a label staff made up and its value on one person. */
export type PersonField = { id: string; person_id: string; label: string; value: string; sort_order: number }

export const FIELD_COLUMNS = 'id, person_id, label, value, sort_order'

/**
 * The "Other details" part of a person's side panel: any number of label +
 * value pairs staff make up (Church, Spouse, Acres farmed, ...). Labels
 * already used on anyone are suggested. Saves straight away, field by field.
 */
export function PersonFields({ personId, onChange }: { personId: string; onChange?: () => void }) {
  const [fields, setFields] = useState<PersonField[] | null>(null)
  const [labels, setLabels] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [label, setLabel] = useState('')
  const [value, setValue] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    supabase
      .from('person_fields')
      .select(FIELD_COLUMNS)
      .eq('person_id', personId)
      .order('sort_order')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setFields((data ?? []) as PersonField[])
      })
    supabase
      .from('person_fields')
      .select('label')
      .then(({ data }) => {
        const seen = new Map<string, string>()
        for (const r of (data ?? []) as { label: string }[]) seen.set(r.label.trim().toLowerCase(), r.label.trim())
        setLabels([...seen.values()].sort((a, b) => a.localeCompare(b)))
      })
  }, [personId])

  const listId = `field-labels-${personId}`
  const used = useMemo(() => new Set((fields ?? []).map((f) => f.label.toLowerCase())), [fields])
  const suggestions = labels.filter((l) => !used.has(l.toLowerCase()))

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const l = label.trim().replace(/\s+/g, ' ')
    if (!l) return setError('Give the detail a label, like “Church”.')
    setError(null)
    const sort_order = Math.max(0, ...(fields ?? []).map((f) => f.sort_order)) + 10
    const { data, error } = await supabase
      .from('person_fields')
      .insert({ person_id: personId, label: l, value: value.trim(), sort_order })
      .select(FIELD_COLUMNS)
      .single()
    if (error) return setError(error.message)
    setFields((prev) => [...(prev ?? []), data as PersonField])
    if (!labels.some((x) => x.toLowerCase() === l.toLowerCase())) setLabels((prev) => [...prev, l].sort((a, b) => a.localeCompare(b)))
    setLabel('')
    setValue('')
    setAdding(false)
    onChange?.()
  }

  async function update(f: PersonField, patch: Partial<Pick<PersonField, 'label' | 'value'>>) {
    const next = { ...f, ...patch }
    next.label = next.label.trim().replace(/\s+/g, ' ')
    next.value = next.value.trim()
    if (!next.label) return setError('A detail needs a label.')
    if (next.label === f.label && next.value === f.value) return
    setError(null)
    const { error } = await supabase.from('person_fields').update({ label: next.label, value: next.value }).eq('id', f.id)
    if (error) return setError(error.message)
    setFields((prev) => (prev ?? []).map((x) => (x.id === f.id ? next : x)))
    onChange?.()
  }

  async function remove(f: PersonField) {
    if (!window.confirm(`Remove “${f.label}”?`)) return
    setError(null)
    const { error } = await supabase.from('person_fields').delete().eq('id', f.id)
    if (error) return setError(error.message)
    setFields((prev) => (prev ?? []).filter((x) => x.id !== f.id))
    onChange?.()
  }

  const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault()
      e.currentTarget.blur()
    }
  }

  return (
    <section>
      <div className="person-section-head">
        <h3 className="person-section">Other details</h3>
        {!adding && (
          <button type="button" className="link-button small" onClick={() => setAdding(true)}>
            + Add a detail
          </button>
        )}
      </div>
      <datalist id={listId}>
        {suggestions.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      {error && <p className="error small">{error}</p>}
      {fields === null && !error && <p className="muted small">Loading…</p>}
      {fields && fields.length === 0 && !adding && (
        <p className="muted small">Anything that has no box of its own: make up a label (Church, Spouse, Acres farmed…) and fill in the value.</p>
      )}
      {fields && fields.length > 0 && (
        <div className="person-fields">
          {fields.map((f) => (
            <div key={f.id} className="person-field">
              <input
                className="person-field-label"
                defaultValue={f.label}
                maxLength={60}
                list={listId}
                aria-label="Label"
                onBlur={(e) => update(f, { label: e.target.value })}
                onKeyDown={blurOnEnter}
              />
              <input
                defaultValue={f.value}
                maxLength={1000}
                aria-label={f.label}
                onBlur={(e) => update(f, { value: e.target.value })}
                onKeyDown={blurOnEnter}
              />
              <button type="button" className="icon-button small-x" onClick={() => remove(f)} aria-label={`Remove ${f.label}`} title="Remove">
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      {adding && (
        <div className="person-field person-field-new">
          <input
            className="person-field-label"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            maxLength={60}
            list={listId}
            placeholder="Label, e.g. Church"
            aria-label="New detail's label"
            autoFocus
          />
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            maxLength={1000}
            placeholder="Value"
            aria-label="New detail's value"
            onKeyDown={(e) => e.key === 'Enter' && add(e)}
          />
          <span className="form-actions">
            <button type="button" className="primary" onClick={add} disabled={!label.trim()}>Add</button>
            <button type="button" onClick={() => setAdding(false)}>Cancel</button>
          </span>
        </div>
      )}
    </section>
  )
}
