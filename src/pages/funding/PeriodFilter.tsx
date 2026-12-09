import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { niceDate, todayIso } from './data'

/** A date window, both ends included (YYYY-MM-DD). */
export type Period = { from: string; to: string }

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate() // m is 1-12
const ISO = /^\d{4}-\d{2}-\d{2}$/

export const inPeriod = (iso: string, p: Period | null) => !p || (p.from <= iso && iso <= p.to)

export function periodLabel(p: Period | null): string {
  if (!p) return 'All time'
  const [fy, fm, fd] = p.from.split('-').map(Number)
  const [ty, tm, td] = p.to.split('-').map(Number)
  if (fd === 1 && td === lastDay(ty, tm)) {
    if (fy === ty && fm === 1 && tm === 12) return String(fy)
    if (fy === ty && fm % 3 === 1 && tm === fm + 2) return `Q${(fm + 2) / 3} ${fy}`
    if (fy === ty && fm === tm) return `${MONTHS[fm - 1]} ${fy}`
    return `${MONTHS[fm - 1]} ${fy === ty ? '' : `${fy} `}– ${MONTHS[tm - 1]} ${ty}`.replace('  ', ' ')
  }
  return `${niceDate(p.from)} – ${niceDate(p.to)}`
}

/** For file names: 2026-Q3, 2026, 2026-01-01_to_2026-06-30, all-time. */
export function periodSlug(p: Period | null): string {
  if (!p) return 'all-time'
  const l = periodLabel(p)
  const q = l.match(/^Q(\d) (\d{4})$/)
  if (q) return `${q[2]}-Q${q[1]}`
  if (/^\d{4}$/.test(l)) return l
  return `${p.from}_to_${p.to}`
}

/** The period in the URL (?from=&to=), or null for "all time". */
export function usePeriod(): [Period | null, (p: Period | null) => void] {
  const [params, setParams] = useSearchParams()
  const from = params.get('from')
  const to = params.get('to')
  const period = from && to && ISO.test(from) && ISO.test(to) && from <= to ? { from, to } : null
  const set = (p: Period | null) =>
    setParams(
      (prev) => {
        const n = new URLSearchParams(prev)
        if (p) {
          n.set('from', p.from)
          n.set('to', p.to)
        } else {
          n.delete('from')
          n.delete('to')
        }
        return n
      },
      { replace: true },
    )
  return [period, set]
}

/**
 * Pick a window of time: quick pills for each year and each quarter of the
 * chosen year, and a two-handled month slider for anything else.
 * `dates` are the dates the data covers (sets the slider's range).
 */
export default function PeriodFilter({
  period,
  onChange,
  dates,
  allLabel = 'All time',
}: {
  period: Period | null
  onChange: (p: Period | null) => void
  dates: string[]
  allLabel?: string
}) {
  const today = todayIso()
  // Months from the earliest date (or Jan of last year) to the latest (or this December).
  const months = useMemo(() => {
    const all = [...dates, today, `${Number(today.slice(0, 4)) - 1}-01-01`, `${today.slice(0, 4)}-12-31`].filter((d) => ISO.test(d)).sort()
    const [sy, sm] = all[0].split('-').map(Number)
    const [ey, em] = all[all.length - 1].split('-').map(Number)
    const out: { y: number; m: number }[] = []
    for (let y = sy, m = sm; y < ey || (y === ey && m <= em); m === 12 ? (y++, (m = 1)) : m++) out.push({ y, m })
    return out
  }, [dates, today])
  const years = [...new Set(months.map((x) => x.y))]

  const idxOf = (iso: string) => {
    const [y, m] = iso.split('-').map(Number)
    const i = months.findIndex((x) => x.y === y && x.m === m)
    return i < 0 ? (iso < `${months[0].y}-${pad(months[0].m)}-01` ? 0 : months.length - 1) : i
  }
  const lo = period ? idxOf(period.from) : 0
  const hi = period ? idxOf(period.to) : months.length - 1
  const fromMonth = (i: number) => `${months[i].y}-${pad(months[i].m)}-01`
  const toMonth = (i: number) => `${months[i].y}-${pad(months[i].m)}-${pad(lastDay(months[i].y, months[i].m))}`
  const setRange = (a: number, b: number) => onChange({ from: fromMonth(Math.min(a, b)), to: toMonth(Math.max(a, b)) })

  const label = periodLabel(period)
  const shownYear = period ? Number(period.to.slice(0, 4)) : Number(today.slice(0, 4))
  const year = (y: number): Period => ({ from: `${y}-01-01`, to: `${y}-12-31` })
  const quarter = (y: number, q: number): Period => ({ from: `${y}-${pad(q * 3 - 2)}-01`, to: `${y}-${pad(q * 3)}-${pad(lastDay(y, q * 3))}` })
  const same = (a: Period | null, b: Period | null) => (a?.from ?? '') === (b?.from ?? '') && (a?.to ?? '') === (b?.to ?? '')
  const curQ = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1

  return (
    <div className="period">
      <div className="period-row">
        <span className="pill-label">Period</span>
        <div className="pill-row" role="group" aria-label="Year">
          <button className={`pill${!period ? ' on' : ''}`} aria-pressed={!period} onClick={() => onChange(null)}>
            {allLabel}
          </button>
          {years.map((y) => (
            <button key={y} className={`pill${same(period, year(y)) ? ' on' : ''}`} aria-pressed={same(period, year(y))} onClick={() => onChange(year(y))}>
              {y}
            </button>
          ))}
        </div>
        <div className="pill-row" role="group" aria-label={`Quarters of ${shownYear}`}>
          {[1, 2, 3, 4].map((q) => {
            const p = quarter(shownYear, q)
            const future = shownYear > Number(today.slice(0, 4)) || (shownYear === Number(today.slice(0, 4)) && q > curQ)
            return (
              <button
                key={q}
                className={`pill${same(period, p) ? ' on' : ''}`}
                aria-pressed={same(period, p)}
                onClick={() => onChange(p)}
                title={`${niceDate(p.from)} – ${niceDate(p.to)}`}
                disabled={future}
              >
                Q{q} {shownYear}
              </button>
            )
          })}
        </div>
        <strong className="period-label">{label}</strong>
      </div>
      <div className="period-slider">
        <span className="period-end small muted">{MONTHS[months[0].m - 1]} {months[0].y}</span>
        <div className="range2" style={{ ['--lo' as string]: `${(lo / Math.max(1, months.length - 1)) * 100}%`, ['--hi' as string]: `${(hi / Math.max(1, months.length - 1)) * 100}%` }}>
          <div className="range2-track" />
          <input
            type="range"
            min={0}
            max={months.length - 1}
            value={lo}
            // When both handles meet at the far right, the start handle must stay grabbable.
            style={lo === months.length - 1 ? { zIndex: 2 } : undefined}
            aria-label="Start month"
            aria-valuetext={`${MONTHS[months[lo].m - 1]} ${months[lo].y}`}
            onChange={(e) => setRange(Math.min(Number(e.target.value), hi), hi)}
          />
          <input
            type="range"
            min={0}
            max={months.length - 1}
            value={hi}
            aria-label="End month"
            aria-valuetext={`${MONTHS[months[hi].m - 1]} ${months[hi].y}`}
            onChange={(e) => setRange(lo, Math.max(Number(e.target.value), lo))}
          />
        </div>
        <span className="period-end small muted">{MONTHS[months[months.length - 1].m - 1]} {months[months.length - 1].y}</span>
      </div>
    </div>
  )
}
