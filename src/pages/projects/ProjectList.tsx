import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { latLngBounds } from 'leaflet'
import { MapContainer, Marker, Popup } from 'react-leaflet'
import { supabase } from '../../lib/supabase'
import { UNSET_COLOR, usePracticeTypes } from '../../lib/practices'
import BaseLayers from '../../map/BaseLayers'
import HucFilter from '../../map/HucFilter'
import { hucLabel, lookupHuc, matchesHuc } from '../../map/huc'
import { DEFAULT_CENTER, DEFAULT_ZOOM } from '../../map/leaflet'
import { StageCell } from './StageBar'
import { useStages } from '../../lib/stages'
import { PROJECT_COLUMNS, type Project } from './types'
import { ColumnPicker, useListColumns, type ColumnDef } from '../../components/ColumnPicker'

const LIST_COLUMNS: ColumnDef[] = [
  { id: 'name', label: 'Project', always: true },
  { id: 'location', label: 'Location' },
  { id: 'description', label: 'Description', default: false },
  { id: 'stage', label: 'Stage' },
  { id: 'program', label: 'Program' },
  { id: 'huc10', label: 'Watershed (HUC-10)' },
  { id: 'huc8', label: 'Watershed (HUC-8)', default: false },
  { id: 'type', label: 'Project type' },
  { id: 'updated', label: 'Last updated', default: false },
  { id: 'public', label: 'Public' },
]

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const clip = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n).trimEnd()}…` : t)

const NONE = '__none__'

/** Folded-map icon for the Show map button. */
function MapIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" />
      <path d="M9 4v14M15 6v14" />
    </svg>
  )
}

export default function ProjectList() {
  const navigate = useNavigate()
  const [projects, setProjects] = useState<Project[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [huc, setHuc] = useState('')
  const [filling, setFilling] = useState<string | null>(null)
  const { types } = usePracticeTypes()
  const [practiceRows, setPracticeRows] = useState<{ project_id: string; practice_type: string; is_primary: boolean }[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set()) // practice type pills; empty = all
  const [stages, setStages] = useState<Set<string>>(new Set()) // stage pills (lower-case names); empty = all
  const stageLists = useStages()
  const [showMap, setShowMap] = useState(false)
  const [programNames, setProgramNames] = useState<Map<string, string>>(new Map())
  const cols = useListColumns('projects', LIST_COLUMNS)
  const show = cols.show

  useEffect(() => {
    supabase
      .from('projects')
      .select(PROJECT_COLUMNS)
      .order('name')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setProjects((data ?? []) as Project[])
      })
    supabase
      .from('project_practices')
      .select('project_id, practice_type, is_primary')
      .then(({ data }) => setPracticeRows(data ?? []))
    supabase
      .from('programs')
      .select('id, name')
      .then(({ data }) => setProgramNames(new Map((data ?? []).map((p) => [p.id as string, p.name as string]))))
  }, [])

  /**
   * A project's types: its practices (project_practices: from the load model,
   * the Map tab or picked on Overview), main practice first, then in the admin
   * list's order.
   */
  const typesOf = useMemo(() => {
    const m = new Map<string, string[]>()
    const primary = new Set<string>()
    for (const r of practiceRows) {
      if (!m.has(r.project_id)) m.set(r.project_id, [])
      m.get(r.project_id)!.push(r.practice_type)
      if (r.is_primary) primary.add(`${r.project_id}|${r.practice_type}`)
    }
    const order = new Map(types.map((t, i) => [t.id, i]))
    return (id: string) =>
      (m.get(id) ?? [])
        .filter((t) => order.has(t))
        .sort((a, b) => Number(primary.has(`${id}|${b}`)) - Number(primary.has(`${id}|${a}`)) || order.get(a)! - order.get(b)!)
  }, [practiceRows, types])

  /** Pills: each type that some project in the watershed has, plus "No type yet". */
  const inWatershed = useMemo(() => (projects ?? []).filter((p) => matchesHuc(p, huc)), [projects, huc])
  const pills = useMemo(() => {
    const count = new Map<string, number>()
    for (const p of inWatershed) {
      const ts = typesOf(p.id)
      for (const t of ts.length ? ts : [NONE]) count.set(t, (count.get(t) ?? 0) + 1)
    }
    return [
      ...types.filter((t) => count.has(t.id)).map((t) => ({ key: t.id, name: t.name, color: t.color, n: count.get(t.id)! })),
      ...(count.has(NONE) ? [{ key: NONE, name: 'No type yet', color: UNSET_COLOR, n: count.get(NONE)! }] : []),
    ]
  }, [inWatershed, typesOf, types])
  const typeName = useMemo(() => new Map(types.map((t) => [t.id, t])), [types])

  /**
   * Programs can have their own stages, so a pill is a stage name: same-named
   * stages from different lists count together. Pills follow each name's
   * earliest step.
   */
  const stageKey = useCallback((p: Project) => stageLists.name(p.stage_id).trim().toLowerCase(), [stageLists])
  const stagePills = useMemo(() => {
    const m = new Map<string, { id: string; name: string; n: number; step: number }>()
    for (const p of inWatershed) {
      const st = stageLists.byId.get(p.stage_id)
      if (!st) continue
      const key = stageKey(p)
      const step = stageLists.listFor(p.program_id).indexOf(st)
      const pill = m.get(key) ?? { id: key, name: st.name, n: 0, step }
      pill.n++
      pill.step = Math.min(pill.step, step)
      m.set(key, pill)
    }
    return [...m.values()].sort((a, b) => a.step - b.step || a.name.localeCompare(b.name))
  }, [inWatershed, stageLists, stageKey])

  const toggle = (set: Set<string>, key: string) => {
    const next = new Set(set)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    return next
  }

  // A project shows if it has any of the picked types.
  const shown = useMemo(
    () =>
      inWatershed.filter((p) => {
        if (stages.size && !stages.has(stageKey(p))) return false
        if (!picked.size) return true
        const ts = typesOf(p.id)
        return ts.length ? ts.some((t) => picked.has(t)) : picked.has(NONE)
      }),
    [inWatershed, picked, stages, typesOf, stageKey],
  )
  const pinned = useMemo(() => shown.filter((p) => p.latitude != null && p.longitude != null), [shown])
  /** Projects with a pin but no watershed yet (added before watersheds, or USGS was down). */
  const missing = useMemo(
    () => (projects ?? []).filter((p) => p.latitude != null && p.longitude != null && !p.huc10),
    [projects],
  )

  /** The Public column's checkbox saves straight away. */
  async function setPublic(p: Project, on: boolean) {
    setError(null)
    setProjects((prev) => (prev ?? []).map((x) => (x.id === p.id ? { ...x, is_public: on } : x)))
    const { error } = await supabase.from('projects').update({ is_public: on }).eq('id', p.id)
    if (error) {
      setProjects((prev) => (prev ?? []).map((x) => (x.id === p.id ? { ...x, is_public: !on } : x)))
      setError(`Couldn't change "${p.name}": ${error.message}`)
    }
  }

  async function fillMissing() {
    setError(null)
    let done = 0
    let notFound = 0
    for (const p of missing) {
      setFilling(`Looking up ${done + 1} of ${missing.length}…`)
      try {
        const h = await lookupHuc(p.latitude!, p.longitude!)
        if (!h) {
          notFound++
        } else {
          const { error } = await supabase.from('projects').update(h).eq('id', p.id)
          if (error) throw new Error(error.message)
          setProjects((prev) =>
            (prev ?? []).map((x) => (x.id === p.id ? { ...x, ...h, huc8: h.huc10.slice(0, 8) } : x)),
          )
        }
      } catch (e) {
        setError(`Stopped at “${p.name}”: ${e instanceof Error ? e.message : e}`)
        break
      }
      done++
    }
    setFilling(null)
    if (notFound) setError(`${notFound} ${notFound === 1 ? 'pin is' : 'pins are'} outside the US watershed map.`)
  }
  const bounds = useMemo(
    () => (pinned.length > 1 ? latLngBounds(pinned.map((p) => [p.latitude!, p.longitude!])).pad(0.15) : undefined),
    [pinned],
  )

  return (
    <>
      <div className="page-head">
        <h1>Projects</h1>
        <div className="form-actions">
          <ColumnPicker {...cols.picker} />
          <button
            type="button"
            className={`map-toggle${showMap ? ' active' : ''}`}
            onClick={() => setShowMap((v) => !v)}
            aria-pressed={showMap}
          >
            <MapIcon /> {showMap ? 'Hide map' : 'Show map'}
          </button>
          <button className="primary" onClick={() => navigate('/projects/new')}>+ New project</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {projects === null && !error && <p className="muted">Loading…</p>}

      {projects && projects.length > 0 && (
        <div className="list-filters">
          <HucFilter rows={projects} value={huc} onChange={setHuc} />
          {(huc || picked.size > 0 || stages.size > 0) && (
            <span className="muted small">
              {shown.length} of {projects.length} projects
            </span>
          )}
          {missing.length > 0 && (
            <button type="button" onClick={fillMissing} disabled={filling !== null}>
              {filling ?? `Find watersheds for ${missing.length} ${missing.length === 1 ? 'project' : 'projects'}`}
            </button>
          )}
        </div>
      )}

      {stagePills.length > 0 && (
        <div className="pill-row" role="group" aria-label="Filter by stage">
          <span className="pill-label">Stage</span>
          <button type="button" className={`pill${stages.size === 0 ? ' on' : ''}`} onClick={() => setStages(new Set())}>
            All
          </button>
          {stagePills.map((st) => (
            <button
              key={st.id}
              type="button"
              className={`pill${stages.has(st.id) ? ' on' : ''}`}
              onClick={() => setStages(toggle(stages, st.id))}
              aria-pressed={stages.has(st.id)}
            >
              {st.name}
              <span className="pill-count">{st.n}</span>
            </button>
          ))}
        </div>
      )}

      {pills.length > 0 && (
        <div className="pill-row" role="group" aria-label="Filter by project type">
          <span className="pill-label">Type</span>
          <button type="button" className={`pill${picked.size === 0 ? ' on' : ''}`} onClick={() => setPicked(new Set())}>
            All
          </button>
          {pills.map((p) => (
            <button
              key={p.key}
              type="button"
              className={`pill${picked.has(p.key) ? ' on' : ''}`}
              onClick={() => setPicked(toggle(picked, p.key))}
              aria-pressed={picked.has(p.key)}
            >
              <span className="swatch" style={{ background: p.color }} />
              {p.name}
              <span className="pill-count">{p.n}</span>
            </button>
          ))}
        </div>
      )}

      {projects && (
        <>
          {/* key: re-fit the map once the pins have loaded */}
          {showMap && (
          <MapContainer
            key={`${huc}:${pinned.length}`}
            className="map overview"
            bounds={bounds}
            center={bounds ? undefined : pinned[0] ? [pinned[0].latitude!, pinned[0].longitude!] : DEFAULT_CENTER}
            zoom={bounds ? undefined : DEFAULT_ZOOM}
            scrollWheelZoom={false}
          >
            <BaseLayers highlight={huc.startsWith('10:') ? huc.slice(3) : null} />
            {pinned.map((p) => (
              <Marker key={p.id} position={[p.latitude!, p.longitude!]}>
                <Popup>
                  <strong>{p.name}</strong>
                  {p.location && <div>{p.location}</div>}
                  <Link to={`/projects/${p.id}`}>Edit</Link>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
          )}

          {projects.length === 0 ? (
            <p className="muted">No projects yet.</p>
          ) : shown.length === 0 ? (
            <p className="muted">No projects match those filters.</p>
          ) : (
            <table className="list projects-table">
              <thead>
                <tr>
                  <th>Project</th>
                  {show('location') && <th>Location</th>}
                  {show('description') && <th>Description</th>}
                  {show('stage') && <th>Stage</th>}
                  {show('program') && <th>Program</th>}
                  {show('huc10') && <th>Watershed (HUC-10)</th>}
                  {show('huc8') && <th>Watershed (HUC-8)</th>}
                  {show('type') && <th>Project type</th>}
                  {show('updated') && <th>Last updated</th>}
                  {show('public') && <th className="public-col" title="Shown on the public map">Public</th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                    <td>
                      <Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()}>
                        <strong>{p.name}</strong>
                      </Link>
                    </td>
                    {show('location') && <td className="muted">{p.location ?? '—'}</td>}
                    {show('description') && (
                      <td className="muted small list-desc">{p.description ? clip(p.description) : '—'}</td>
                    )}
                    {show('stage') && (
                      <td>
                        <StageCell stageId={p.stage_id} list={stageLists.listFor(p.program_id)} />
                      </td>
                    )}
                    {show('program') && (
                      <td className="small">
                        {p.program_id && programNames.has(p.program_id) ? (
                          <Link to={`/programs?program=${p.program_id}`} onClick={(e) => e.stopPropagation()}>
                            {programNames.get(p.program_id)}
                          </Link>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    )}
                    {show('huc10') && <td className="muted small">{p.huc10 ? hucLabel(p.huc10_name, p.huc10) : '—'}</td>}
                    {show('huc8') && <td className="muted small">{p.huc8 ? hucLabel(p.huc8_name, p.huc8) : '—'}</td>}
                    {show('type') && (
                    <td>
                      {typesOf(p.id).length ? (
                        <span className="type-tags">
                          {typesOf(p.id).map((t) => (
                            <span key={t} className="type-tag">
                              <span className="swatch" style={{ background: typeName.get(t)?.color }} />
                              {typeName.get(t)?.name}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="muted small">—</span>
                      )}
                    </td>
                    )}
                    {show('updated') && <td className="muted small nowrap">{shortDate(p.updated_at)}</td>}
                    {show('public') && (
                    <td className="public-col" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={p.is_public}
                        onChange={(e) => setPublic(p, e.target.checked)}
                        aria-label={`Show ${p.name} on the public site`}
                        title={p.latitude == null ? 'Needs a location before it shows on the public map' : 'Show on the public map'}
                      />
                    </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </>
  )
}
