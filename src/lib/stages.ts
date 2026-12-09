import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'

/**
 * A project stage (public.stages). program_id null = the default list, used by
 * projects with no program and by programs that have no stages of their own.
 * Admins edit the lists on /admin/stages.
 */
export type Stage = {
  id: string
  program_id: string | null
  name: string
  sort_order: number
  /** Projects here count as closed out. */
  is_closed: boolean
  /** Monitoring/maintenance stage: also closed out, and opens the project's Monitoring tab. */
  is_monitoring: boolean
}

const byOrder = (a: Stage, b: Stage) => a.sort_order - b.sort_order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

let cache: Promise<Stage[]> | null = null

export function loadStages(force = false): Promise<Stage[]> {
  if (!cache || force) {
    cache = Promise.resolve(supabase.from('stages').select('id, program_id, name, sort_order, is_closed, is_monitoring')).then(
      ({ data, error }) => {
        if (error) {
          cache = null
          throw error
        }
        return ((data ?? []) as Stage[]).slice().sort(byOrder)
      },
    )
  }
  return cache
}

export type StageLists = {
  stages: Stage[]
  byId: Map<string, Stage>
  /** The list a program's projects use: its own stages, or the default list. */
  listFor: (programId: string | null | undefined) => Stage[]
  /** Whether the program has its own list. */
  hasOwn: (programId: string | null | undefined) => boolean
  name: (stageId: string | null | undefined) => string
  isClosed: (stageId: string | null | undefined) => boolean
  isMonitoring: (stageId: string | null | undefined) => boolean
}

export function stageLists(stages: Stage[]): StageLists {
  const byId = new Map(stages.map((s) => [s.id, s]))
  const lists = new Map<string | null, Stage[]>()
  for (const s of stages) {
    const l = lists.get(s.program_id) ?? []
    l.push(s)
    lists.set(s.program_id, l)
  }
  for (const l of lists.values()) l.sort(byOrder)
  const hasOwn = (p: string | null | undefined) => !!p && (lists.get(p)?.length ?? 0) > 0
  return {
    stages,
    byId,
    listFor: (p) => (hasOwn(p) ? lists.get(p!)! : lists.get(null) ?? []),
    hasOwn,
    name: (id) => (id && byId.get(id)?.name) || '—',
    isClosed: (id) => !!id && !!byId.get(id)?.is_closed,
    isMonitoring: (id) => !!id && !!byId.get(id)?.is_monitoring,
  }
}

/** Every stage list, loaded once per page visit and shared between components. */
export function useStages() {
  const [stages, setStages] = useState<Stage[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const reload = useCallback(async (force = true) => {
    try {
      setStages(await loadStages(force))
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e))
    }
    setLoaded(true)
  }, [])
  useEffect(() => {
    reload(false)
  }, [reload])
  const lists = useMemo(() => stageLists(stages), [stages])
  return { ...lists, error, loaded, reload }
}
