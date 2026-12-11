import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

export type PracticeType = { id: string; name: string; color: string; sort_order: number }

/** Colour for shapes with no practice set (and for a practice that was deleted). */
export const UNSET_COLOR = '#f6c445'

let cache: Promise<PracticeType[]> | null = null

export function loadPracticeTypes(force = false): Promise<PracticeType[]> {
  if (!cache || force) {
    cache = Promise.resolve(
      supabase.from('practice_types').select('id, name, color, sort_order').order('sort_order').order('name'),
    ).then(({ data, error }) => {
      if (error) {
        cache = null
        throw error
      }
      return (data ?? []) as PracticeType[]
    })
  }
  return cache
}

/** The practice types, loaded once per page visit and shared between components. */
export function usePracticeTypes() {
  const [types, setTypes] = useState<PracticeType[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    loadPracticeTypes().then(
      (t) => live && setTypes(t),
      (e) => live && setError(e.message ?? String(e)),
    )
    return () => {
      live = false
    }
  }, [])
  return { types, error }
}

/** Turns a name into an id, e.g. "Grassed waterway" -> "grassed-waterway". */
export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

/** public.project_practices rows of one project (see PracticesCard). */
export type ProjectPracticeRow = {
  practice_type: string
  picked: boolean
  from_load_model: boolean
  from_map: boolean
  is_primary: boolean
}

/** One project's practices, main practice first, then in the admin list's order. */
export function useProjectPractices(projectId: string) {
  const { types } = usePracticeTypes()
  const [rows, setRows] = useState<ProjectPracticeRow[] | null>(null)
  const reload = useCallback(async () => {
    const { data } = await supabase
      .from('project_practices')
      .select('practice_type, picked, from_load_model, from_map, is_primary')
      .eq('project_id', projectId)
    setRows((data ?? []) as ProjectPracticeRow[])
  }, [projectId])
  useEffect(() => {
    reload()
  }, [reload])
  const order = new Map(types.map((t, i) => [t.id, i]))
  const sorted = (rows ?? [])
    .filter((r) => order.has(r.practice_type))
    .sort((a, b) => Number(b.is_primary) - Number(a.is_primary) || order.get(a.practice_type)! - order.get(b.practice_type)!)
  return { types, rows: rows ? sorted : null, reload }
}
