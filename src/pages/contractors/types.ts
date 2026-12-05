/** Vendor ratings, in the order the buttons show them (mirrors a check in the database). */
export const RATINGS = [
  { id: 'preferred', name: 'Preferred', tip: 'First call for new work: 90%+ on time, change orders under 7%, insurance current' },
  { id: 'approved', name: 'Approved', tip: 'Fine to hire; no standing concerns' },
  { id: 'watch', name: 'Watch', tip: 'Hire with care: late work, heavy change orders or lapsed insurance' },
] as const

export type Rating = (typeof RATINGS)[number]['id']
export const ratingName = (id: string) => RATINGS.find((r) => r.id === id)?.name ?? id

/** Thresholds the watchlist and the suggested rating use. */
export const ON_TIME_MIN = 85 // % on time, below this is a concern
export const INVOICE_MAX_DAYS = 28 // average days to invoice, above this is a concern
export const INSURANCE_WARN_DAYS = 60 // insurance expiring within this many days is flagged

/** A row of public.contractors. */
export type Contractor = {
  id: string
  name: string
  short_name: string | null
  city: string | null
  state: string | null
  phone: string | null
  email: string | null
  partner_since: number | null
  insurance_expires: string | null // yyyy-mm-dd
  coi_drive_file_id: string | null
  coi_file_name: string | null
  w9_drive_file_id: string | null
  w9_file_name: string | null
  invoice_days: number | null
  on_time_pct: number | null
  change_order_pct: number | null
  contracted_fy: number | null
  rating: Rating
  notes: string | null
  /** Logo: object path in the contractor-logos bucket (uploaded separately from Save). */
  logo_path: string | null
  created_at: string
  updated_at: string
}

/** The columns the panel's Save writes (everything but id, timestamps and the logo, which saves on upload). */
export type ContractorDraft = Omit<Contractor, 'id' | 'created_at' | 'updated_at' | 'logo_path'>

export const CONTRACTOR_COLUMNS =
  'id, name, short_name, city, state, phone, email, partner_since, insurance_expires, coi_drive_file_id, coi_file_name, w9_drive_file_id, w9_file_name, invoice_days, on_time_pct, change_order_pct, contracted_fy, rating, notes, logo_path, created_at, updated_at'

export const emptyContractor = (): ContractorDraft => ({
  name: '',
  short_name: null,
  city: null,
  state: null,
  phone: null,
  email: null,
  partner_since: null,
  insurance_expires: null,
  coi_drive_file_id: null,
  coi_file_name: null,
  w9_drive_file_id: null,
  w9_file_name: null,
  invoice_days: null,
  on_time_pct: null,
  change_order_pct: null,
  contracted_fy: null,
  rating: 'approved',
  notes: null,
})

/** Numeric columns can arrive from the database as strings; make them numbers. */
export function normalize(c: Contractor): Contractor {
  const n = (v: unknown) => (v == null || v === '' ? null : Number(v))
  return { ...c, on_time_pct: n(c.on_time_pct), change_order_pct: n(c.change_order_pct), contracted_fy: n(c.contracted_fy) }
}

/** Whole days from today to a yyyy-mm-dd date (negative = in the past). */
export function daysUntil(date: string) {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date()
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86_400_000)
}

export function fmtDate(date: string, long = false) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', long
    ? { month: 'short', day: 'numeric', year: 'numeric' }
    : { month: '2-digit', day: '2-digit', year: '2-digit' })
}

export const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
export const moneyK = (n: number) => (n >= 1000 ? `$${Math.round(n / 1000).toLocaleString('en-US')}K` : money(n))
export const pct = (n: number) => `${Number(n.toFixed(1))}%`

export type InsuranceState = 'missing' | 'expired' | 'expiring' | 'current'

export function insuranceState(c: Pick<Contractor, 'insurance_expires'>): InsuranceState {
  if (!c.insurance_expires) return 'missing'
  const d = daysUntil(c.insurance_expires)
  return d < 0 ? 'expired' : d <= INSURANCE_WARN_DAYS ? 'expiring' : 'current'
}

/** The rating the numbers point to, with why; staff make the final call. */
export function suggestRating(c: Contractor): { rating: Rating; why: string } | null {
  const ins = insuranceState(c)
  if (ins === 'expired') return { rating: 'watch', why: 'insurance has lapsed' }
  if (c.on_time_pct != null && c.on_time_pct < ON_TIME_MIN)
    return { rating: 'watch', why: `on-time completion is ${pct(c.on_time_pct)}, under the ${ON_TIME_MIN}% threshold` }
  if (c.change_order_pct != null && c.change_order_pct > 10)
    return { rating: 'watch', why: `change orders are ${pct(c.change_order_pct)} of contracted value` }
  if (c.on_time_pct == null || c.change_order_pct == null) return null
  if (c.on_time_pct >= 90 && c.change_order_pct < 7 && ins !== 'missing')
    return {
      rating: 'preferred',
      why: `${pct(c.on_time_pct)} on time, ${pct(c.change_order_pct)} change orders, insurance current`,
    }
  return { rating: 'approved', why: `${pct(c.on_time_pct)} on time, ${pct(c.change_order_pct)} change orders` }
}

/** Watchlist entries for a company, worst first ('critical' or 'warning'). */
export function concerns(c: Contractor): { sev: 'critical' | 'warning'; text: string }[] {
  const out: { sev: 'critical' | 'warning'; text: string }[] = []
  const ins = insuranceState(c)
  if (ins === 'expired') {
    const d = -daysUntil(c.insurance_expires!)
    out.push({ sev: 'critical', text: `Certificate of insurance expired ${d} day${d === 1 ? '' : 's'} ago` })
  } else if (ins === 'expiring') {
    out.push({ sev: 'warning', text: `Insurance expires ${fmtDate(c.insurance_expires!)}` })
  } else if (ins === 'missing') {
    out.push({ sev: 'warning', text: 'No insurance expiry recorded' })
  }
  if (!c.w9_drive_file_id) out.push({ sev: 'warning', text: 'No W-9 on file' })
  if (c.on_time_pct != null && c.on_time_pct < ON_TIME_MIN)
    out.push({ sev: 'warning', text: `On-time completion ${pct(c.on_time_pct)}, below the ${ON_TIME_MIN}% threshold` })
  if (c.invoice_days != null && c.invoice_days > INVOICE_MAX_DAYS)
    out.push({ sev: 'warning', text: `Average ${c.invoice_days} days to invoice` })
  return out
}
