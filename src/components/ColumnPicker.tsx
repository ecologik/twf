import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/context'
import { supabase } from '../lib/supabase'

export type ListName = 'projects' | 'people' | 'contractors' | 'programs'

export type ColumnDef = {
  id: string
  label: string
  /** Shown until the user changes it. Defaults to true. */
  default?: boolean
  /** Always shown and can't be turned off (the name column). */
  always?: boolean
}

/** What the user changed from the defaults: column id -> shown. */
type Choices = Record<string, boolean>

const cacheKey = (userId: string | undefined, list: ListName) => `twf.columns.${userId ?? 'anon'}.${list}`

function readCache(key: string): Choices {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/**
 * Which columns of a list the signed-in user sees. Choices are saved per user
 * in Supabase (public.user_list_columns), so they follow the user to any
 * computer; a localStorage copy makes the page draw right away.
 */
export function useListColumns(list: ListName, columns: ColumnDef[]) {
  const { session } = useAuth()
  const userId = session?.user.id
  const key = cacheKey(userId, list)
  const [choices, setChoices] = useState<Choices>(() => readCache(key))

  useEffect(() => {
    if (!userId) return
    let live = true
    supabase
      .from('user_list_columns')
      .select('columns')
      .eq('user_id', userId)
      .eq('list', list)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!live || error) return // table not there yet: the local copy still works
        const saved = (data?.columns ?? {}) as Choices
        setChoices(saved)
        localStorage.setItem(key, JSON.stringify(saved))
      })
    return () => {
      live = false
    }
  }, [key, userId, list])

  const save = useCallback(
    (next: Choices) => {
      setChoices(next)
      localStorage.setItem(key, JSON.stringify(next))
      if (!userId) return
      const done = Object.keys(next).length
        ? supabase
            .from('user_list_columns')
            .upsert({ user_id: userId, list, columns: next, updated_at: new Date().toISOString() })
        : supabase.from('user_list_columns').delete().eq('user_id', userId).eq('list', list)
      done.then(({ error }) => error && console.warn('Column choice not saved:', error.message))
    },
    [key, userId, list],
  )

  const shown = useMemo(() => {
    const s = new Set<string>()
    for (const c of columns) if (c.always || (choices[c.id] ?? c.default ?? true)) s.add(c.id)
    return s
  }, [columns, choices])

  const toggle = (id: string) => {
    const col = columns.find((c) => c.id === id)
    if (!col || col.always) return
    const on = !shown.has(id)
    const next = { ...choices }
    if (on === (col.default ?? true)) delete next[id]
    else next[id] = on
    save(next)
  }

  return {
    /** Is this column shown? */
    show: (id: string) => shown.has(id),
    picker: { columns, shown, toggle, reset: () => save({}), changed: Object.keys(choices).length > 0 },
  }
}

function ColumnsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M15 4v16" />
    </svg>
  )
}

/** "Columns" button with a checkbox per column. Pass it useListColumns(...).picker. */
export function ColumnPicker({
  columns,
  shown,
  toggle,
  reset,
  changed,
}: ReturnType<typeof useListColumns>['picker']) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <div className="column-picker" ref={box}>
      <button
        type="button"
        className={`column-picker-button${changed ? ' active' : ''}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
      >
        <ColumnsIcon /> Columns
        <span className="pill-count">
          {shown.size}/{columns.length}
        </span>
      </button>
      {open && (
        <div className="column-picker-menu" role="group" aria-label="Columns to show">
          <div className="column-picker-head">Show columns</div>
          {columns.map((c) => (
            <label key={c.id} className={c.always ? 'always' : undefined} title={c.always ? 'Always shown' : undefined}>
              <input type="checkbox" checked={shown.has(c.id)} disabled={c.always} onChange={() => toggle(c.id)} />
              {c.label}
            </label>
          ))}
          <button type="button" className="link" onClick={reset} disabled={!changed}>
            Reset to defaults
          </button>
        </div>
      )}
    </div>
  )
}
