import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

/** Why staff spoke with someone (public.activity_reasons), admin-editable. */
export type Reason = { id: string; name: string; sort_order: number }

const byOrder = (a: Reason, b: Reason) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)

/** The reasons list, plus `add(name)` which creates one (or returns the existing one with that name). */
export function useReasons() {
  const [reasons, setReasons] = useState<Reason[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('activity_reasons').select('id, name, sort_order')
    if (error) setError(error.message)
    else setReasons(((data ?? []) as Reason[]).sort(byOrder))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const add = useCallback(
    async (raw: string): Promise<Reason> => {
      const name = raw.trim().replace(/\s+/g, ' ')
      const same = reasons.find((r) => r.name.toLowerCase() === name.toLowerCase())
      if (same) return same
      const sort_order = Math.max(0, ...reasons.map((r) => r.sort_order)) + 10
      const { data, error } = await supabase
        .from('activity_reasons')
        .insert({ name, sort_order })
        .select('id, name, sort_order')
        .single()
      if (error) throw new Error(error.message)
      const r = data as Reason
      setReasons((prev) => [...prev, r].sort(byOrder))
      return r
    },
    [reasons],
  )

  return { reasons, error, add, reload: load }
}

/** Reason names for a list of ids, in the list's order (unknown ids are skipped). */
export const reasonNames = (reasons: Reason[], ids: string[]) => reasons.filter((r) => ids.includes(r.id))

/** Reasons shown as small chips on an entry. */
export function ReasonChips({ reasons, ids }: { reasons: Reason[]; ids: string[] }) {
  const list = reasonNames(reasons, ids)
  if (!list.length) return null
  return (
    <span className="reason-chips">
      {list.map((r) => (
        <span key={r.id} className="reason-chip">{r.name}</span>
      ))}
    </span>
  )
}

/**
 * Toggle pills for every reason, plus "+ New reason" that adds one to the
 * list (and ticks it). `onToggle` gets the reason id.
 */
export function ReasonPicker({
  reasons,
  selected,
  onToggle,
  onAdd,
  disabled,
}: {
  reasons: Reason[]
  selected: string[]
  onToggle: (id: string) => void
  onAdd: (name: string) => Promise<Reason>
  disabled?: boolean
}) {
  const [adding, setAdding] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    if (!adding?.trim()) return setAdding(null)
    setError(null)
    try {
      const r = await onAdd(adding)
      if (!selected.includes(r.id)) onToggle(r.id)
      setAdding(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="reason-picker">
      <span className="pill-label">Why</span>
      {reasons.map((r) => {
        const on = selected.includes(r.id)
        return (
          <button
            key={r.id}
            type="button"
            className={`pill reason-pill${on ? ' on' : ''}`}
            aria-pressed={on}
            disabled={disabled}
            onClick={() => onToggle(r.id)}
          >
            {on ? '✓ ' : ''}{r.name}
          </button>
        )
      })}
      {adding === null ? (
        <button type="button" className="link-button small" onClick={() => setAdding('')} disabled={disabled}>
          + New reason
        </button>
      ) : (
        <span className="reason-new">
          <input
            autoFocus
            value={adding}
            maxLength={60}
            onChange={(e) => setAdding(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                create()
              }
              if (e.key === 'Escape') setAdding(null)
            }}
            placeholder="e.g. Speaker"
            aria-label="New reason"
          />
          <button type="button" className="primary small-button" onClick={create} disabled={!adding.trim()}>
            Add
          </button>
          <button type="button" className="link-button small" onClick={() => setAdding(null)}>
            Cancel
          </button>
        </span>
      )}
      <Link to="/admin/reasons" className="small reason-edit-link">Edit list</Link>
      {error && <span className="error small">{error}</span>}
    </div>
  )
}
