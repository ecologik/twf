import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** public.maintenance_tasks: recurring upkeep on a project in a Monitoring stage. */
export type MaintenanceTask = {
  id: string
  project_id: string
  title: string
  details: string | null
  /** Months between visits; null = once. */
  every_months: number | null
  /** YYYY-MM-DD */
  next_due: string
  owner_id: string | null
  est_cost: number | null
  active: boolean
  reminded_for: string | null
  reminder_status: string | null
  created_at: string
  owner?: { name: string } | null
}

export const TASK_COLUMNS =
  'id, project_id, title, details, every_months, next_due, owner_id, est_cost, active, reminded_for, reminder_status, created_at, owner:people(name)'

/** public.maintenance_logs: one row each time a task was done. */
export type MaintenanceLog = {
  id: string
  task_id: string
  project_id: string
  done_on: string
  notes: string | null
  cost: number | null
  photo_paths: string[]
  was_due: string | null
  author_id: string | null
  author_name: string | null
  created_at: string
}

export const LOG_COLUMNS = 'id, task_id, project_id, done_on, notes, cost, photo_paths, was_due, author_id, author_name, created_at'

/** How-often choices; months. Custom numbers still show through `everyLabel`. */
export const INTERVALS: { months: number | null; label: string }[] = [
  { months: null, label: 'One time' },
  { months: 1, label: 'Every month' },
  { months: 3, label: 'Every 3 months' },
  { months: 6, label: 'Every 6 months' },
  { months: 12, label: 'Every year' },
  { months: 24, label: 'Every 2 years' },
  { months: 36, label: 'Every 3 years' },
  { months: 60, label: 'Every 5 years' },
  { months: 120, label: 'Every 10 years' },
]

export function everyLabel(months: number | null): string {
  if (months == null) return 'One time'
  const known = INTERVALS.find((i) => i.months === months)
  if (known) return known.label
  return months % 12 === 0 ? `Every ${months / 12} years` : `Every ${months} months`
}

/** Starting points offered when a project has no tasks yet. */
export const SUGGESTED_TASKS: { title: string; every_months: number }[] = [
  { title: 'Annual site visit', every_months: 12 },
  { title: 'Photo monitoring', every_months: 12 },
  { title: 'Invasive species control', every_months: 12 },
  { title: 'Mowing / brush control', every_months: 36 },
]

/** Today as YYYY-MM-DD in the browser's time zone. */
export const todayIso = () => new Date().toLocaleDateString('en-CA')

const parse = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return { y, m, d }
}

/** Adds months the way Postgres does (Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const { y, m, d } = parse(iso)
  const target = new Date(y, m - 1 + months, 1)
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d, last))
  return target.toLocaleDateString('en-CA')
}

export function daysUntil(iso: string, from = todayIso()): number {
  const a = parse(from)
  const b = parse(iso)
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000)
}

export function niceDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const { y, m, d } = parse(iso)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** Days before the due date that the owner is emailed (the maintenance-reminders function uses the same). */
export const REMIND_DAYS = 30

export type DueState = 'overdue' | 'soon' | 'later' | 'done'

export function dueState(t: Pick<MaintenanceTask, 'next_due' | 'active'>): DueState {
  if (!t.active) return 'done'
  const n = daysUntil(t.next_due)
  return n < 0 ? 'overdue' : n <= REMIND_DAYS ? 'soon' : 'later'
}

export function dueText(t: Pick<MaintenanceTask, 'next_due' | 'active'>): string {
  if (!t.active) return 'Done'
  const n = daysUntil(t.next_due)
  if (n < 0) return `${-n} ${n === -1 ? 'day' : 'days'} overdue`
  if (n === 0) return 'Due today'
  if (n <= 60) return `Due in ${n} ${n === 1 ? 'day' : 'days'}`
  const months = Math.round(n / 30.4)
  return months < 24 ? `In ${months} months` : `In ${Math.round(n / 365)} years`
}

export const money = (n: number, cents = n % 1 !== 0) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 })

/** What the active tasks cost per year (recurring ones spread over their interval). */
export function yearlyUpkeep(tasks: MaintenanceTask[]): number {
  return tasks
    .filter((t) => t.active && t.every_months && t.est_cost)
    .reduce((sum, t) => sum + (t.est_cost! * 12) / t.every_months!, 0)
}

/** Estimated cost of every visit due in the next `years` years (from today). */
export function outlook(tasks: MaintenanceTask[], years = 10): number {
  const end = addMonths(todayIso(), years * 12)
  let sum = 0
  for (const t of tasks) {
    if (!t.active || !t.est_cost) continue
    let due = t.next_due
    let guard = 0
    while (due <= end && guard++ < 500) {
      sum += t.est_cost
      if (!t.every_months) break
      due = addMonths(due, t.every_months)
    }
  }
  return sum
}

// ---- Photos ---------------------------------------------------------------

const BUCKET = 'maintenance-photos'
const MAX = 1600 // longest side, px

const urlCache = new Map<string, string>()

/** Signed URLs for maintenance photo paths (missing ones fetched in one batch). */
export function useMaintenancePhotoUrls(paths: string[]) {
  const key = [...new Set(paths)].sort().join('|')
  const [, bump] = useState(0)
  useEffect(() => {
    const missing = key ? key.split('|').filter((p) => !urlCache.has(p)) : []
    if (!missing.length) return
    let live = true
    supabase.storage
      .from(BUCKET)
      .createSignedUrls(missing, 6 * 3600)
      .then(({ data }) => {
        for (const d of data ?? []) if (d.path && d.signedUrl) urlCache.set(d.path, d.signedUrl)
        if (live) bump((n) => n + 1)
      })
    return () => {
      live = false
    }
  }, [key])
  return (path: string) => urlCache.get(path) ?? null
}

async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name} is not an image.`)
  const img = await createImageBitmap(file).catch(() => {
    throw new Error(`This browser can't read ${file.name}. Try a JPEG or PNG.`)
  })
  const scale = Math.min(1, MAX / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare that image."))), 'image/jpeg', 0.85),
  )
}

/** Shrinks and uploads photos for a visit. Resolves with their paths. */
export async function uploadMaintenancePhotos(projectId: string, taskId: string, files: File[]): Promise<string[]> {
  const paths: string[] = []
  const stamp = Date.now()
  try {
    for (const [i, f] of files.entries()) {
      const blob = await shrink(f)
      const path = `${projectId}/${taskId}/${stamp}-${i + 1}.jpg`
      const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
      if (error) throw new Error(error.message)
      urlCache.set(path, URL.createObjectURL(blob))
      paths.push(path)
    }
  } catch (e) {
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
    throw e
  }
  return paths
}

export async function removeMaintenancePhotos(paths: string[]) {
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths)
}
