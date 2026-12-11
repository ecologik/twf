import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** public.funding_sources: a bucket of money (§319, LARE, TWF funds…). */
export type FundingSource = {
  id: string
  code: string
  name: string
  funder: string | null
  color: string
  report_cycle: string | null
  notes: string | null
  sort_order: number
  active: boolean
}

/** public.funding_budgets: the money in a source for a period (usually a year). */
export type FundingBudget = {
  id: string
  source_id: string
  label: string
  /** YYYY-MM-DD */
  starts_on: string
  ends_on: string
  amount: number
  notes: string | null
}

/** public.funding_allocations: a project's committed share of a budget. */
export type FundingAllocation = {
  id: string
  project_id: string
  budget_id: string
  amount: number
  is_reserve: boolean
  note: string | null
  created_at: string
}

/** public.funding_spending: money spent from a budget. project_id null = not on a project. */
export type FundingSpend = {
  id: string
  budget_id: string
  project_id: string | null
  spent_on: string
  amount: number
  description: string | null
  /** practice_types id it was spent on; null = not put against a practice. */
  practice_type: string | null
  /** Invoice saved in the project's Drive folder (Invoices), if one was attached. */
  invoice_drive_file_id: string | null
  invoice_file_name: string | null
  author_id: string | null
  author_name: string | null
  created_at: string
}

/**
 * public.project_other_funding: one-off money on a project from outside TWF's
 * funding sources (a landowner's cost share, in-kind work…). Adds to the
 * project's value; never counts against a budget.
 */
export type OtherFunding = {
  id: string
  project_id: string
  name: string
  kind: OtherKind
  amount: number
  /** Sum of its spending line items (project_other_spending), worked out here. */
  spent: number
  note: string | null
  created_at: string
}

/** public.project_other_spending: money spent from a one-off on a date. */
export type OtherSpend = {
  id: string
  other_funding_id: string
  spent_on: string
  amount: number
  description: string | null
  /** practice_types id it was spent on; null = not put against a practice. */
  practice_type: string | null
  invoice_drive_file_id: string | null
  invoice_file_name: string | null
  author_name: string | null
  created_at: string
}

/** Mirrors the check on project_other_funding.kind. */
export const OTHER_KINDS = [
  { id: 'cost_share', label: 'Cost share' },
  { id: 'in_kind', label: 'In-kind' },
  { id: 'grant', label: 'Grant' },
  { id: 'other', label: 'Other' },
] as const
export type OtherKind = (typeof OTHER_KINDS)[number]['id']
export const otherKindLabel = (k: string) => OTHER_KINDS.find((x) => x.id === k)?.label ?? k

export const OTHER_COLUMNS = 'id, project_id, name, kind, amount, note, created_at'
export const OTHER_SPEND_COLUMNS = 'id, other_funding_id, spent_on, amount, description, practice_type, invoice_drive_file_id, invoice_file_name, author_name, created_at'

/**
 * A project's one-off funding and its spending. `missing` is true when the
 * tables aren't there yet (migrations not run), so the Funding tab can say so
 * without breaking.
 */
export function useOtherFunding(projectId: string) {
  const [rows, setRows] = useState<OtherFunding[] | null>(null)
  const [spends, setSpends] = useState<OtherSpend[]>([])
  const [missing, setMissing] = useState(false)

  const reload = useCallback(async () => {
    const { data, error } = await supabase
      .from('project_other_funding')
      .select(OTHER_COLUMNS)
      .eq('project_id', projectId)
      .order('created_at')
    const funds = (data ?? []) as Omit<OtherFunding, 'spent'>[]
    const sp = funds.length
      ? await supabase
          .from('project_other_spending')
          .select(OTHER_SPEND_COLUMNS)
          .in('other_funding_id', funds.map((f) => f.id))
      : { data: [], error: null }
    if (error || sp.error) {
      setMissing(true)
      setRows([])
      setSpends([])
      return
    }
    const lines = ((sp.data ?? []) as OtherSpend[]).map((x) => ({ ...x, amount: Number(x.amount) }))
    const spentBy = new Map<string, number>()
    for (const l of lines) spentBy.set(l.other_funding_id, (spentBy.get(l.other_funding_id) ?? 0) + l.amount)
    setMissing(false)
    setSpends(lines)
    setRows(funds.map((x) => ({ ...x, amount: Number(x.amount), spent: spentBy.get(x.id) ?? 0 })))
  }, [projectId])

  useEffect(() => {
    reload()
  }, [reload])

  return { rows, spends, missing, reload }
}

export const SOURCE_COLUMNS = 'id, code, name, funder, color, report_cycle, notes, sort_order, active'
export const BUDGET_COLUMNS = 'id, source_id, label, starts_on, ends_on, amount, notes'
export const ALLOCATION_COLUMNS = 'id, project_id, budget_id, amount, is_reserve, note, created_at'
export const SPEND_COLUMNS = 'id, budget_id, project_id, spent_on, amount, description, practice_type, invoice_drive_file_id, invoice_file_name, author_id, author_name, created_at'

export const REPORT_CYCLES = ['Monthly', 'Quarterly', 'Semi-annual', 'Annual']

export type FundingData = {
  sources: FundingSource[]
  budgets: FundingBudget[]
  allocations: FundingAllocation[]
  spending: FundingSpend[]
}

/** Everything in the four funding tables (admins only; they're small). */
export function useFunding(projectId?: string) {
  const [data, setData] = useState<FundingData | null>(null)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    let alloc = supabase.from('funding_allocations').select(ALLOCATION_COLUMNS)
    let spend = supabase.from('funding_spending').select(SPEND_COLUMNS).order('spent_on', { ascending: false }).order('created_at', { ascending: false })
    if (projectId) {
      alloc = alloc.eq('project_id', projectId)
      spend = spend.eq('project_id', projectId)
    }
    const [s, b, a, sp] = await Promise.all([
      supabase.from('funding_sources').select(SOURCE_COLUMNS).order('sort_order').order('code'),
      supabase.from('funding_budgets').select(BUDGET_COLUMNS).order('starts_on', { ascending: false }),
      alloc,
      spend,
    ])
    const err = s.error ?? b.error ?? a.error ?? sp.error
    if (err) {
      setError(err.message)
      return
    }
    setError(null)
    setData({
      sources: (s.data ?? []) as FundingSource[],
      budgets: ((b.data ?? []) as FundingBudget[]).map((x) => ({ ...x, amount: Number(x.amount) })),
      allocations: ((a.data ?? []) as FundingAllocation[]).map((x) => ({ ...x, amount: Number(x.amount) })),
      spending: ((sp.data ?? []) as FundingSpend[])
        .map((x) => ({ ...x, amount: Number(x.amount) }))
        .sort((a, b) => (a.spent_on === b.spent_on ? (a.created_at < b.created_at ? 1 : -1) : a.spent_on < b.spent_on ? 1 : -1)),
    })
  }, [projectId])

  useEffect(() => {
    reload()
  }, [reload])

  return { data, error, reload, setError }
}

// ---- dates and money -------------------------------------------------------

export const todayIso = () => new Date().toLocaleDateString('en-CA')

export function niceDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  return new Date(`${iso}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function daysUntil(iso: string, from = todayIso()): number {
  return Math.round((new Date(`${iso}T12:00:00`).getTime() - new Date(`${from}T12:00:00`).getTime()) / 86_400_000)
}

/** $12,345 (cents only when there are some). */
export const money = (n: number, cents = Math.round(n * 100) % 100 !== 0) =>
  `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })}`

/** $1.2M / $340K / $900, for tiles. */
export function moneyShort(n: number): string {
  const a = Math.abs(n)
  const sign = n < 0 ? '−' : ''
  if (a >= 1e6) return `${sign}$${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace(/\.?0+$/, '')}M`
  if (a >= 1e4) return `${sign}$${Math.round(a / 1e3)}K`
  return money(n, false)
}

/** A typed amount ("12,500", "$1200.50") as a number, or null. */
export function parseMoney(s: string): number | null {
  const t = s.replace(/[$,\s]/g, '')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null
}

export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0)

// ---- sums ------------------------------------------------------------------

export function isCurrent(b: FundingBudget, today = todayIso()): boolean {
  return b.starts_on <= today && today <= b.ends_on
}

/** The budget to show first for a source: the one running today, else the newest. */
export function defaultBudget(budgets: FundingBudget[], sourceId: string): FundingBudget | null {
  const mine = budgets.filter((b) => b.source_id === sourceId).sort((a, b) => (a.starts_on < b.starts_on ? 1 : -1))
  return mine.find((b) => isCurrent(b)) ?? mine.find((b) => b.starts_on > todayIso()) ?? mine[0] ?? null
}

export type ProjectLine = {
  projectId: string
  allocated: number
  reserve: number
  spent: number
  /** What the project takes out of the budget: the larger of allocated and spent. */
  used: number
}

export type BudgetStats = {
  budget: FundingBudget
  /** Committed to projects (each project counts the larger of its allocation and its spending). */
  projects: number
  /** Spent with no project (spend-downs). */
  other: number
  /** projects + other */
  used: number
  remaining: number
  /** Every dollar actually spent (project spending + spend-downs). */
  spent: number
  lines: ProjectLine[]
}

export function budgetStats(budget: FundingBudget, allocations: FundingAllocation[], spending: FundingSpend[]): BudgetStats {
  const lines = new Map<string, ProjectLine>()
  const line = (id: string) => {
    if (!lines.has(id)) lines.set(id, { projectId: id, allocated: 0, reserve: 0, spent: 0, used: 0 })
    return lines.get(id)!
  }
  for (const a of allocations) {
    if (a.budget_id !== budget.id) continue
    const l = line(a.project_id)
    l.allocated += a.amount
    if (a.is_reserve) l.reserve += a.amount
  }
  let other = 0
  let spent = 0
  for (const s of spending) {
    if (s.budget_id !== budget.id) continue
    spent += s.amount
    if (s.project_id) line(s.project_id).spent += s.amount
    else other += s.amount
  }
  let projects = 0
  for (const l of lines.values()) {
    l.used = Math.max(l.allocated, l.spent)
    projects += l.used
  }
  const used = projects + other
  return {
    budget,
    projects,
    other,
    used,
    remaining: budget.amount - used,
    spent,
    lines: [...lines.values()].sort((a, b) => b.used - a.used),
  }
}

/** Calendar quarter key "2026 Q3" for a date. */
export function quarterOf(iso: string): string {
  const y = iso.slice(0, 4)
  const q = Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1
  return `${y} Q${q}`
}

/** The last n calendar quarters, oldest first, ending with this one. */
export function lastQuarters(n: number, today = todayIso()): string[] {
  let y = Number(today.slice(0, 4))
  let q = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    out.unshift(`${y} Q${q}`)
    q--
    if (q === 0) {
      q = 4
      y--
    }
  }
  return out
}
