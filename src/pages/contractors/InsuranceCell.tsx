import { fmtDate, insuranceState, type Contractor } from './types'

/** Insurance expiry with a flag: expired, expiring soon, or not recorded. */
export default function InsuranceCell({ c }: { c: Contractor }) {
  const s = insuranceState(c)
  if (s === 'missing') return <span className="warn-text">⚠ Not recorded</span>
  if (s === 'expired') return <span className="crit-text">⊘ Expired {fmtDate(c.insurance_expires!)}</span>
  if (s === 'expiring') return <span className="warn-text">⚠ {fmtDate(c.insurance_expires!)}</span>
  return <span>{fmtDate(c.insurance_expires!)}</span>
}
