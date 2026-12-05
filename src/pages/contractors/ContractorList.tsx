import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ContractorPanel from './ContractorPanel'
import { ColumnPicker, useListColumns, type ColumnDef } from '../../components/ColumnPicker'
import { driveFileUrl } from '../../lib/driveFolders'
import InsuranceCell from './InsuranceCell'
import { Logo, useLogoUrls } from './logos'
import { useContractorData } from './data'
import {
  INVOICE_MAX_DAYS,
  ON_TIME_MIN,
  concerns,
  money,
  moneyK,
  pct,
  ratingName,
  type Contractor,
} from './types'

const LIST_COLUMNS: ColumnDef[] = [
  { id: 'name', label: 'Firm', always: true },
  { id: 'people', label: 'People' },
  { id: 'practices', label: 'Practices' },
  { id: 'active', label: 'Active projects' },
  { id: 'fy', label: 'This FY' },
  { id: 'on_time', label: 'On-time' },
  { id: 'invoice', label: 'Days to invoice' },
  { id: 'change_orders', label: 'Change orders', default: false },
  { id: 'insurance', label: 'Insurance' },
  { id: 'w9', label: 'W-9', default: false },
  { id: 'contact', label: 'Contact', default: false },
  { id: 'rating', label: 'Rating' },
]

export default function ContractorList() {
  const cols = useListColumns('contractors', LIST_COLUMNS)
  const show = cols.show
  const data = useContractorData()
  const { contractors, setContractors, setPeople, error, peopleOf, practicesOf, activeOf, unmatched } = data
  const [params, setParams] = useSearchParams()
  const open = params.get('contractor')
  const setOpen = (v: string | null) => setParams(v ? { contractor: v } : {}, { replace: true })

  const rows = useMemo(
    () =>
      (contractors ?? [])
        .slice()
        .sort((a, b) => (b.contracted_fy ?? 0) - (a.contracted_fy ?? 0) || a.name.localeCompare(b.name)),
    [contractors],
  )
  const totalFy = rows.reduce((a, c) => a + (c.contracted_fy ?? 0), 0)
  const maxFy = Math.max(1, ...rows.map((c) => c.contracted_fy ?? 0))
  const watch = useMemo(
    () =>
      rows
        .map((c) => ({ c, list: concerns(c) }))
        .filter((x) => x.list.length)
        .sort(
          (a, b) =>
            (a.list[0].sev === 'critical' ? 0 : 1) - (b.list[0].sev === 'critical' ? 0 : 1) ||
            a.c.name.localeCompare(b.c.name),
        ),
    [rows],
  )
  const logoUrl = useLogoUrls(rows.map((c) => c.logo_path))
  const current = open && open !== 'new' ? rows.find((c) => c.id === open) ?? null : null

  function saved(c: Contractor) {
    setContractors((prev) => {
      const list = prev ?? []
      return list.some((x) => x.id === c.id) ? list.map((x) => (x.id === c.id ? c : x)) : [...list, c]
    })
    setOpen(null)
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Contractors</h1>
          <p className="muted page-intro">
            The companies doing the work, and whether the paperwork that keeps a grant reimbursable is current. The
            people at each company live under <Link to="/people">People</Link>.
          </p>
        </div>
        <div className="form-actions">
          {contractors && (
            <span className="count-chip">
              {contractors.length} {contractors.length === 1 ? 'firm' : 'firms'}
              {totalFy > 0 && <> · {moneyK(totalFy)} contracted this FY</>}
            </span>
          )}
          <button className="primary" onClick={() => setOpen('new')}>+ Add contractor</button>
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {contractors === null && !error && <p className="muted">Loading…</p>}

      {unmatched.length > 0 && (
        <div className="card unmatched-card">
          <strong className="warn-text">
            ⚠ {unmatched.length} contractor{unmatched.length === 1 ? '' : 's'} not matched to a company
          </strong>
          <p className="muted small">
            {unmatched.map((p) => p.name).join(', ')}: a person recorded as a contractor has to belong to a company,
            or the invoice has nowhere to go and the insurance check has nothing to check.
          </p>
          <div className="form-actions">
            {unmatched.map((p) => (
              <Link key={p.id} className="button" to={`/people?person=${p.id}`}>
                Match {p.name.split(' ')[0]}
              </Link>
            ))}
          </div>
        </div>
      )}

      {contractors && contractors.length > 0 && (
        <div className="co-grid">
          <div className="card">
            <h2 className="card-title">Contracted value this fiscal year</h2>
            {totalFy === 0 ? (
              <p className="muted small">No contracted values entered yet.</p>
            ) : (
              <div className="co-bars">
                {rows
                  .filter((c) => (c.contracted_fy ?? 0) > 0)
                  .map((c) => (
                    <button key={c.id} type="button" className="co-bar-row" onClick={() => setOpen(c.id)} title={c.name}>
                      <span className="co-bar-label">{c.short_name || c.name}</span>
                      <span className="co-bar-track">
                        <i style={{ width: `${((c.contracted_fy ?? 0) / maxFy) * 100}%` }} />
                      </span>
                      <span className="co-bar-val">{moneyK(c.contracted_fy ?? 0)}</span>
                    </button>
                  ))}
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-title-row">
              <h2 className="card-title">Compliance watchlist</h2>
              <span className="muted small">insurance, W-9, on-time, invoicing</span>
            </div>
            {watch.length === 0 ? (
              <p className="muted small">Nothing to flag. Every company's insurance and paperwork is current.</p>
            ) : (
              <ul className="co-watch">
                {watch.map(({ c, list }) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => setOpen(c.id)}>
                      <span className={`co-watch-icon ${list[0].sev}`} aria-hidden="true">
                        {list[0].sev === 'critical' ? '⊘' : '⚠'}
                      </span>
                      <span className="co-watch-body">
                        <strong>{c.name}</strong>
                        <span className="muted small">{list.map((x) => x.text).join(' · ')}</span>
                      </span>
                      <span className="muted small nowrap">{activeOf(c.id)} active</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <p className="muted small field-help">
              Expired insurance blocks reimbursement on federal awards. Thresholds: {ON_TIME_MIN}% on time,{' '}
              {INVOICE_MAX_DAYS} days to invoice.
            </p>
          </div>
        </div>
      )}

      {contractors &&
        (contractors.length === 0 ? (
          <p className="muted">
            No contractors yet. Add the first one, or run the sample data in supabase/seed/fake_contractors.sql.
          </p>
        ) : (
          <div className="card co-table-card">
            <div className="card-title-row">
              <h2 className="card-title">All contractors</h2>
              <span className="card-title-actions">
                <span className="muted small">Click a firm for its project book</span>
                <ColumnPicker {...cols.picker} />
              </span>
            </div>
            <div className="table-scroll">
              <table className="list co-table">
                <thead>
                  <tr>
                    <th>Firm</th>
                    {show('people') && <th>People</th>}
                    {show('practices') && <th>Practices</th>}
                    {show('active') && <th className="num">Active</th>}
                    {show('fy') && <th className="num">This FY</th>}
                    {show('on_time') && <th>On-time</th>}
                    {show('invoice') && <th className="num" title="Average days to invoice">Invoice</th>}
                    {show('change_orders') && <th className="num">Change orders</th>}
                    {show('insurance') && <th>Insurance</th>}
                    {show('w9') && <th>W-9</th>}
                    {show('contact') && <th>Contact</th>}
                    {show('rating') && <th>Rating</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} className={`clickable${open === c.id ? ' selected' : ''}`} onClick={() => setOpen(c.id)}>
                      <td>
                        <div className="co-firm">
                          <Logo name={c.name} url={logoUrl(c.logo_path)} size={36} />
                          <div>
                            <strong>{c.name}</strong>
                            <div className="muted small">
                              {[[c.city, c.state].filter(Boolean).join(', '), c.partner_since && `partner since ${c.partner_since}`]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          </div>
                        </div>
                      </td>
                      {show('people') && (
                      <td>
                        <span className="co-people">
                          {peopleOf(c.id).map((p) => (
                            <Link
                              key={p.id}
                              className="person-chip"
                              to={`/people?person=${p.id}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              {p.name}
                            </Link>
                          ))}
                          {peopleOf(c.id).length === 0 && <span className="muted small">none</span>}
                        </span>
                      </td>
                      )}
                      {show('practices') && (
                      <td>
                        <span className="type-tags">
                          {practicesOf(c.id).map((t) => (
                            <span key={t.id} className="type-tag">
                              <span className="swatch" style={{ background: t.color }} />
                              {t.name}
                            </span>
                          ))}
                        </span>
                      </td>
                      )}
                      {show('active') && (
                      <td className="num">{activeOf(c.id)}</td>
                      )}
                      {show('fy') && (
                      <td className="num">{c.contracted_fy != null ? money(c.contracted_fy) : <span className="muted">—</span>}</td>
                      )}
                      {show('on_time') && (
                      <td>
                        {c.on_time_pct != null ? (
                          <span className="meter-row">
                            <span className={`meter${c.on_time_pct < ON_TIME_MIN ? ' warn' : ''}`}>
                              <i style={{ width: `${c.on_time_pct}%` }} />
                            </span>
                            <span className="small">{pct(c.on_time_pct)}</span>
                          </span>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                      )}
                      {show('invoice') && (
                      <td className={`num${c.invoice_days != null && c.invoice_days > INVOICE_MAX_DAYS ? ' warn-text' : ''}`}>
                        {c.invoice_days ?? <span className="muted">—</span>}
                      </td>
                      )}
                      {show('change_orders') && (
                        <td className="num">{c.change_order_pct != null ? pct(c.change_order_pct) : <span className="muted">—</span>}</td>
                      )}
                      {show('insurance') && (
                      <td className="nowrap">
                        <InsuranceCell c={c} />
                      </td>
                      )}
                      {show('w9') && (
                        <td className="small" onClick={(e) => c.w9_drive_file_id && e.stopPropagation()}>
                          {c.w9_drive_file_id ? (
                            <a className="w9-on-file" href={driveFileUrl(c.w9_drive_file_id)} target="_blank" rel="noreferrer">
                              ✓ On file
                            </a>
                          ) : (
                            <span className="w9-missing">⚠ Missing</span>
                          )}
                        </td>
                      )}
                      {show('contact') && (
                        <td className="small">
                          {c.email && <div>{c.email}</div>}
                          {c.phone && <div className="muted">{c.phone}</div>}
                          {!c.email && !c.phone && <span className="muted">—</span>}
                        </td>
                      )}
                      {show('rating') && (
                      <td>
                        <span className={`rating-chip rating-${c.rating}`}>{ratingName(c.rating)}</span>
                      </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}

      {open && contractors && (open === 'new' || current) && (
        <ContractorPanel
          key={open}
          contractor={current}
          data={data}
          onClose={() => setOpen(null)}
          onSaved={saved}
          onPeopleChange={setPeople}
          onLogoChange={(id, path) =>
            setContractors((prev) => (prev ?? []).map((x) => (x.id === id ? { ...x, logo_path: path } : x)))
          }
          onDeleted={(id) => {
            setContractors((prev) => (prev ?? []).filter((x) => x.id !== id))
            setPeople((prev) => prev.map((p) => (p.contractor_id === id ? { ...p, contractor_id: null } : p)))
            setOpen(null)
          }}
        />
      )}
    </>
  )
}
