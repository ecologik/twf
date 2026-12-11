import { useState } from 'react'
import { money, pct } from '../funding/data'

export type PieSlice = {
  key: string
  label: string
  /** Small text after the label, e.g. "Cost share". */
  sub?: string
  value: number
  color: string
  /** One-off funding is drawn hatched, so it reads apart from TWF's sources without relying on colour. */
  hatched?: boolean
}

/** Greys for one-off funding, in fixed order (TWF sources keep their own colours). */
export const ONE_OFF_COLORS = ['#6b7785', '#9aa5b1', '#4d5864', '#b8c0c8']

const R = 70
const INNER = 44
const C = 80

function arc(a0: number, a1: number) {
  // Angles in turns from 12 o'clock, clockwise.
  const p = (a: number, r: number) => [C + r * Math.sin(a * 2 * Math.PI), C - r * Math.cos(a * 2 * Math.PI)]
  const large = a1 - a0 > 0.5 ? 1 : 0
  const [x0, y0] = p(a0, R)
  const [x1, y1] = p(a1, R)
  const [x2, y2] = p(a1, INNER)
  const [x3, y3] = p(a0, INNER)
  return `M${x0} ${y0}A${R} ${R} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${INNER} ${INNER} 0 ${large} 0 ${x3} ${y3}Z`
}

/**
 * A donut of where a project's money comes from: one slice per TWF funding
 * source plus one per one-off source, with a legend that doubles as the table
 * (amount and share), so nothing depends on colour alone.
 */
export default function FundingPie({ slices }: { slices: PieSlice[] }) {
  const [hover, setHover] = useState<string | null>(null)
  const shown = slices.filter((s) => s.value > 0)
  const total = shown.reduce((a, s) => a + s.value, 0)
  if (!total) return null

  let at = 0
  const arcs = shown.map((s) => {
    const a0 = at
    at += s.value / total
    return { s, a0, a1: at }
  })
  const focus = shown.find((s) => s.key === hover)

  return (
    <div className="fund-pie">
      <svg viewBox="0 0 160 160" role="img" aria-label={`Funding by source, ${money(total)} in all`}>
        <defs>
          {shown
            .filter((s) => s.hatched)
            .map((s) => (
              <pattern key={s.key} id={`fp-${s.key}`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="6" height="6" fill={s.color} />
                <rect width="2.2" height="6" fill="rgba(255,255,255,0.45)" />
              </pattern>
            ))}
        </defs>
        {shown.length === 1 ? (
          <circle cx={C} cy={C} r={(R + INNER) / 2} fill="none" stroke={shown[0].hatched ? `url(#fp-${shown[0].key})` : shown[0].color} strokeWidth={R - INNER} />
        ) : (
          arcs.map(({ s, a0, a1 }) => (
            <path
              key={s.key}
              d={arc(a0, a1)}
              fill={s.hatched ? `url(#fp-${s.key})` : s.color}
              stroke="var(--surface)"
              strokeWidth={2}
              opacity={hover && hover !== s.key ? 0.45 : 1}
              onMouseEnter={() => setHover(s.key)}
              onMouseLeave={() => setHover(null)}
            >
              <title>{`${s.label}: ${money(s.value)} (${pct(s.value, total)}%)`}</title>
            </path>
          ))
        )}
        <text x={C} y={C - 4} textAnchor="middle" className="fund-pie-big">
          {focus ? `${pct(focus.value, total)}%` : money(total)}
        </text>
        <text x={C} y={C + 13} textAnchor="middle" className="fund-pie-small">
          {focus ? focus.label.slice(0, 18) : 'project total'}
        </text>
      </svg>
      <ul className="fund-pie-legend">
        {shown.map((s) => (
          <li
            key={s.key}
            className={hover === s.key ? 'on' : undefined}
            onMouseEnter={() => setHover(s.key)}
            onMouseLeave={() => setHover(null)}
          >
            <i style={{ background: s.hatched ? `repeating-linear-gradient(135deg, ${s.color} 0 3px, color-mix(in srgb, ${s.color} 55%, white) 3px 5px)` : s.color }} />
            <span className="fund-pie-name">
              <strong>{s.label}</strong>
              {s.sub && <span className="muted small"> {s.sub}</span>}
            </span>
            <span className="mono">{money(s.value)}</span>
            <span className="muted small mono">{pct(s.value, total)}%</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
