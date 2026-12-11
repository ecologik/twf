import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import LocationDialog from '../../map/LocationDialog'
import type { LatLng } from '../../map/MapPicker'
import PinIcon from '../../map/PinIcon'
import { hucLabel, lookupHuc, type HucInfo } from '../../map/huc'
import DriveDialog from './DriveDialog'
import { clearProjectCover, setProjectCover } from '../../lib/driveFolders'
import { driveFolderId, driveFolderUrl } from './drive'
import MapTab from './MapTab'
import LoadModelTab from './LoadModelTab'
import PeopleTab from './PeopleTab'
import NotesTab from './NotesTab'
import MonitoringTab from './MonitoringTab'
import FundingTab from './FundingTab'
import PublicImages from './PublicImages'
import ProgramCard from './ProgramCard'
import PracticesCard from './PracticesCard'
import type { FeatureCollection } from 'geojson'
import StageBar from './StageBar'
import { useStages } from '../../lib/stages'
import ProjectTabs, { PROJECT_TABS, TabPlaceholder, type TabKey } from './ProjectTabs'
import { PROJECT_COLUMNS, type Project } from './types'

/** A number from a text box, or null if it is empty or not a number. */
function parseCoord(s: string): number | null {
  const n = Number(s.trim())
  return s.trim() === '' || !Number.isFinite(n) ? null : n
}

function wordCount(s: string): number {
  const t = s.trim()
  return t ? t.split(/\s+/).length : 0
}

export default function ProjectForm() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()

  const [loaded, setLoaded] = useState(isNew)
  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')
  const [lat, setLat] = useState('')
  const [lng, setLng] = useState('')
  const [savedName, setSavedName] = useState('')
  const [driveLink, setDriveLink] = useState('')
  const [driveName, setDriveName] = useState<string | null>(null)
  const [browsing, setBrowsing] = useState(false)
  const [coverPath, setCoverPath] = useState<string | null>(null)
  const [coverUrl, setCoverUrl] = useState<string | null>(null)
  const [choosingCover, setChoosingCover] = useState(false)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverError, setCoverError] = useState<string | null>(null)
  const [mapShapes, setMapShapes] = useState<FeatureCollection | null>(null)
  const [loadCount, setLoadCount] = useState<number | null>(null)
  const [peopleCount, setPeopleCount] = useState<number | null>(null)
  const [notesCount, setNotesCount] = useState<number | null>(null)
  const [fundingCount, setFundingCount] = useState<number | null>(null)
  // Active maintenance tasks (null until counted).
  const [maintCount, setMaintCount] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [savedAt, setSavedAt] = useState<Date | null>(null)
  const [picking, setPicking] = useState(false)
  const [stageId, setStageId] = useState<string | null>(null)
  const stageLists = useStages()
  const [programName, setProgramName] = useState<string | null>(null)
  const [isPublic, setIsPublic] = useState(false)
  const [programId, setProgramId] = useState<string | null>(null)
  const [programCount, setProgramCount] = useState<number | null>(null)
  const [stageBusy, setStageBusy] = useState(false)
  const [stageError, setStageError] = useState<string | null>(null)
  // The pin's HUC-10 watershed, and which pin ("lat,lng") it was looked up for.
  const [huc, setHuc] = useState<HucInfo | null>(null)
  const [hucFor, setHucFor] = useState<string | null>(null)
  const [hucState, setHucState] = useState<'idle' | 'looking' | 'error'>('idle')
  const hucLookup = useRef<{ key: string; promise: Promise<HucInfo | null> } | null>(null)
  const [params, setParams] = useSearchParams()

  useEffect(() => {
    if (!programId) return setProgramName(null)
    supabase
      .from('programs')
      .select('name')
      .eq('id', programId)
      .maybeSingle()
      .then(({ data }) => setProgramName((data?.name as string) ?? null))
  }, [programId])
  const tabParam = params.get('tab')
  const tab: TabKey = PROJECT_TABS.some((t) => t.key === tabParam) ? (tabParam as TabKey) : 'overview'
  const setTab = (t: TabKey) => setParams(t === 'overview' ? {} : { tab: t }, { replace: true })

  useEffect(() => {
    if (isNew) return
    supabase
      .from('maintenance_tasks')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', id)
      .eq('active', true)
      .then(({ count }) => setMaintCount(count ?? 0))
  }, [id, isNew])

  useEffect(() => {
    if (isNew) return
    // Missing table (funding migration not run yet) just leaves no badge.
    // The badge counts budgets plus one-off funding (cost share etc.).
    Promise.all([
      supabase.from('funding_allocations').select('budget_id').eq('project_id', id),
      supabase.from('project_other_funding').select('id', { count: 'exact', head: true }).eq('project_id', id),
    ]).then(([a, o]) => setFundingCount(new Set((a.data ?? []).map((r) => r.budget_id as string)).size + (o.count ?? 0)))
  }, [id, isNew])

  useEffect(() => {
    if (isNew) return
    supabase
      .from('project_people')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', id)
      .then(({ count }) => setPeopleCount(count ?? null))
  }, [id, isNew])

  useEffect(() => {
    if (isNew) return
    supabase
      .from('projects')
      .select(PROJECT_COLUMNS)
      .eq('id', id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else if (!data) setError('That project was not found.')
        else {
          const p = data as Project
          setName(p.name)
          setSavedName(p.name)
          setStageId(p.stage_id)
          setIsPublic(!!p.is_public)
          setProgramId(p.program_id)
          setMapShapes(p.map_shapes)
          setDriveLink(p.drive_folder_id ? driveFolderUrl(p.drive_folder_id) : '')
          setCoverPath(p.cover_path)
          setLocation(p.location ?? '')
          setDescription(p.description ?? '')
          setLat(p.latitude?.toString() ?? '')
          setLng(p.longitude?.toString() ?? '')
          if (p.huc10 && p.latitude != null && p.longitude != null) {
            setHuc({ huc10: p.huc10, huc10_name: p.huc10_name, huc8_name: p.huc8_name })
            setHucFor(`${p.latitude},${p.longitude}`)
          }
        }
        setLoaded(true)
      })
  }, [id, isNew])

  const latN = parseCoord(lat)
  const lngN = parseCoord(lng)
  const pin: LatLng | null =
    latN != null && lngN != null && Math.abs(latN) <= 90 && Math.abs(lngN) <= 180 ? { lat: latN, lng: lngN } : null

  const pinKey = pin ? `${pin.lat},${pin.lng}` : ''

  /** Looks up the pin's watershed once per pin, sharing a lookup already under way. */
  const findHuc = useCallback((p: LatLng): Promise<HucInfo | null> => {
    const key = `${p.lat},${p.lng}`
    if (hucLookup.current?.key === key) return hucLookup.current.promise
    setHucState('looking')
    const promise = lookupHuc(p.lat, p.lng).then(
      (h) => {
        if (hucLookup.current?.key === key) {
          setHuc(h)
          setHucFor(key)
          setHucState('idle')
        }
        return h
      },
      (e) => {
        if (hucLookup.current?.key === key) {
          setHucState('error')
          hucLookup.current = null
        }
        throw e
      },
    )
    hucLookup.current = { key, promise }
    return promise
  }, [])

  // A new or moved pin (or an old project without a watershed yet) gets its
  // watershed looked up shortly after the coordinates stop changing.
  useEffect(() => {
    if (!loaded || !pin || hucFor === pinKey) return
    const t = setTimeout(() => findHuc(pin).catch(() => {}), 600)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, pinKey, hucFor, findHuc])

  const folderId = driveFolderId(driveLink)

  // Covers live in a private bucket; show them through a short-lived signed URL.
  useEffect(() => {
    if (!coverPath) return setCoverUrl(null)
    let live = true
    supabase.storage
      .from('project-covers')
      .createSignedUrl(coverPath, 3600)
      .then(({ data }) => live && setCoverUrl(data?.signedUrl ?? null))
    return () => {
      live = false
    }
  }, [coverPath])

  async function changeCover(fileId: string | null) {
    if (!id) return
    setChoosingCover(false)
    setCoverBusy(true)
    setCoverError(null)
    try {
      if (fileId) setCoverPath(await setProjectCover(id, fileId))
      else {
        await clearProjectCover(id)
        setCoverPath(null)
      }
    } catch (e) {
      setCoverError(e instanceof Error ? e.message : String(e))
    }
    setCoverBusy(false)
  }


  const onPick = useCallback((p: LatLng | null) => {
    setLat(p ? String(p.lat) : '')
    setLng(p ? String(p.lng) : '')
    setPicking(false)
  }, [])

  function onLatChange(v: string) {
    // Pasting "41.32, -85.78" (as copied from Google Maps) fills both boxes.
    const parts = v.split(',')
    if (parts.length === 2 && parseCoord(parts[0]) != null && parseCoord(parts[1]) != null) {
      setLat(parts[0].trim())
      setLng(parts[1].trim())
    } else setLat(v)
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Give the project a name.')
    if ((lat.trim() || lng.trim()) && !pin) return setError('Latitude and longitude need to be numbers, or both left empty.')
    if (driveLink.trim() && !folderId) return setError("That doesn't look like a Google Drive folder link.")
    if (isNew && programCount && !programId) return setError('Pick the program this project belongs to.')

    setBusy(true)
    setSavedAt(null)
    // Make sure the watershed matches the pin being saved. If USGS can't be
    // reached, save without one; it is looked up again next time the project opens.
    let h: HucInfo | null = null
    if (pin) {
      if (hucFor === pinKey) h = huc
      else h = await findHuc(pin).catch(() => null)
    }
    const row = {
      name: name.trim(),
      location: location.trim() || null,
      description: description.trim() || null,
      drive_folder_id: folderId,
      is_public: isPublic,
      latitude: pin?.lat ?? null,
      longitude: pin?.lng ?? null,
      huc10: h?.huc10 ?? null,
      huc10_name: h?.huc10_name ?? null,
      huc8_name: h?.huc8_name ?? null,
    }
    if (isNew) {
      // A new project opens on its own page, where the other tabs appear. The
      // database puts the program's people on it as it is added.
      const { data, error } = await supabase.from('projects').insert({ ...row, program_id: programId }).select('id').single()
      setBusy(false)
      if (error) setError(error.message)
      else navigate(`/projects/${data.id}`, { replace: true })
      return
    }
    const { error } = await supabase.from('projects').update(row).eq('id', id)
    setBusy(false)
    if (error) return setError(error.message)
    // Stay on the project and say it saved.
    setSavedName(row.name)
    setSavedAt(new Date())
  }

  // The "Saved" note goes away as soon as anything is changed again.
  useEffect(() => {
    setSavedAt(null)
  }, [name, location, description, lat, lng, driveLink, isPublic])

  /** The stage saves straight away, like the prototype's rail. */
  async function moveStage(next: string) {
    if (!id) return
    const before = stageId
    setStageId(next)
    setStageBusy(true)
    setStageError(null)
    const { error } = await supabase.from('projects').update({ stage_id: next }).eq('id', id)
    setStageBusy(false)
    if (error) {
      setStageId(before)
      setStageError(`Couldn't change the stage: ${error.message}`)
    }
  }

  async function remove() {
    if (!id || !window.confirm(`Delete “${name}”? This can't be undone.`)) return
    setBusy(true)
    const { error } = await supabase.from('projects').delete().eq('id', id)
    setBusy(false)
    if (error) setError(error.message)
    else navigate('/projects')
  }

  if (!loaded) return <p className="muted">Loading…</p>

  // The Monitoring tab: projects at a monitoring stage, or that already have tasks.
  const inMonitoring = stageLists.isMonitoring(stageId)
  const showMonitoring = inMonitoring || (maintCount ?? 0) > 0

  return (
    <>
      <p className="small"><Link to="/projects">← All projects</Link></p>
      <h1>{isNew ? 'New project' : name || 'Project'}</h1>

      {/* A new project gets the other tabs once it has been saved. */}
      {!isNew && (
        <StageBar
          stageId={stageId}
          list={stageLists.listFor(programId)}
          programId={programId}
          programName={stageLists.hasOwn(programId) ? programName : null}
          busy={stageBusy}
          error={stageError ?? stageLists.error}
          onChange={moveStage}
        />
      )}
      {!isNew && inMonitoring && maintCount === 0 && tab !== 'monitoring' && (
        <p className="mt-banner small">
          {savedName || name} is in {stageLists.name(stageId)}: it counts as closed out, and its upkeep is tracked on the{' '}
          <button type="button" className="link-button" onClick={() => setTab('monitoring')}>
            Monitoring tab
          </button>
          . Add its site visits and maintenance tasks there.
        </p>
      )}
      {!isNew && <ProjectTabs active={tab} onChange={setTab} hide={showMonitoring ? [] : ['monitoring']} counts={{ monitoring: maintCount || undefined, map: mapShapes?.features.length || undefined, load: loadCount || undefined, people: peopleCount || undefined, notes: notesCount || undefined, funding: fundingCount || undefined }} />}

      {tab === 'monitoring' && id && showMonitoring ? (
        <MonitoringTab projectId={id} stageName={stageLists.name(stageId)} inMonitoring={inMonitoring} onCount={setMaintCount} />
      ) : tab === 'map' && id ? (
        <MapTab
          projectId={id}
          projectName={savedName || name}
          center={pin ? [pin.lat, pin.lng] : null}
          initial={mapShapes}
          huc10={hucFor === pinKey ? huc?.huc10 ?? null : null}
          driveFolderId={folderId}
          onSaved={setMapShapes}
        />
      ) : tab === 'load' && id ? (
        <LoadModelTab projectId={id} onCount={setLoadCount} />
      ) : tab === 'people' && id ? (
        <PeopleTab projectId={id} onCount={setPeopleCount} />
      ) : tab === 'funding' && id ? (
        <FundingTab projectId={id} driveFolderId={folderId} onCount={setFundingCount} />
      ) : tab === 'notes' && id ? (
        <NotesTab projectId={id} onCount={setNotesCount} />
      ) : tab !== 'overview' && tab !== 'monitoring' ? (
        <TabPlaceholder tab={tab} />
      ) : (
        <form className="project-overview" onSubmit={save}>
          <div className="stack">
            <section className="card cover-card">
              <h2 className="card-title">Cover image</h2>
              {coverUrl ? (
                <div className="cover-image">
                  <img src={coverUrl} alt={`Cover for ${savedName || name}`} />
                  <div className="form-actions">
                    <button type="button" onClick={() => setChoosingCover(true)} disabled={coverBusy || !folderId}>
                      {coverBusy ? 'Saving…' : 'Change'}
                    </button>
                    <button type="button" onClick={() => changeCover(null)} disabled={coverBusy}>Remove</button>
                  </div>
                </div>
              ) : (
                <div className="cover-empty">
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <circle cx="9" cy="10" r="2" />
                    <path d="m21 16-5-5-9 9" />
                  </svg>
                  <strong>{coverBusy ? 'Saving cover…' : 'No cover yet'}</strong>
                  <p className="muted small">
                    {isNew
                      ? 'Save the project first, then pick a cover from its Drive folder.'
                      : folderId
                        ? "Pick an image from this project's Drive folder."
                        : 'Set the Google Drive folder below first, then pick a cover from it.'}
                  </p>
                  <div className="form-actions">
                    <button
                      type="button"
                      className="primary"
                      disabled={isNew || !folderId || coverBusy}
                      onClick={() => setChoosingCover(true)}
                    >
                      Choose from Drive
                    </button>
                  </div>
                </div>
              )}
              {coverError && <p className="error small">{coverError}</p>}
              {choosingCover && folderId && (
                <DriveDialog
                  mode="image"
                  start={folderId}
                  onClose={() => setChoosingCover(false)}
                  onPick={(f) => changeCover(f.id)}
                />
              )}
            </section>
            <section className="card drive-card">
              <h2 className="card-title">Google Drive folder</h2>
              <label>
                <span className="muted small">
                  Browse to the folder, or paste its link.
                </span>
                <input
                  value={driveLink}
                  onChange={(e) => {
                    setDriveLink(e.target.value)
                    setDriveName(null)
                  }}
                  placeholder="https://drive.google.com/drive/folders/…"
                  aria-invalid={!!driveLink.trim() && !folderId}
                />
              </label>
              <button type="button" className="drive-browse" onClick={() => setBrowsing(true)}>
                Browse Drive…
              </button>
              {browsing && (
                <DriveDialog
                  mode="folder"
                  onClose={() => setBrowsing(false)}
                  onPick={(f) => {
                    setDriveLink(driveFolderUrl(f.id))
                    setDriveName(f.name)
                    setBrowsing(false)
                  }}
                />
              )}
              {driveLink.trim() && !folderId && <p className="error small">That doesn't look like a Drive folder link.</p>}
              {folderId && (
                <a className="small" href={driveFolderUrl(folderId)} target="_blank" rel="noreferrer">
                  {driveName ? `Open “${driveName}” in Drive ↗` : 'Open in Drive ↗'}
                </a>
              )}
            </section>
          </div>

          <div className="stack">
            <section className="card stack">
              <label>
                Project name
                <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus={isNew} />
              </label>
              <label>
                Location
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Webster Lake, south tributary"
                />
              </label>
              <div className="coords">
                <label>
                  Latitude
                  <input value={lat} onChange={(e) => onLatChange(e.target.value)} inputMode="decimal" placeholder="41.32" />
                </label>
                <label>
                  Longitude
                  <input value={lng} onChange={(e) => setLng(e.target.value)} inputMode="decimal" placeholder="-85.78" />
                </label>
                <button
                  type="button"
                  className="icon-button pin-button"
                  onClick={() => setPicking(true)}
                  title="Pick the location on a map"
                  aria-label="Pick the location on a map"
                >
                  <PinIcon />
                </button>
              </div>
              <div className="huc-line">
                <span className="muted small">Watershed (HUC-10)</span>
                {!pin ? (
                  <span className="muted small">Set the location to find its watershed.</span>
                ) : hucState === 'looking' ? (
                  <span className="muted small">Looking it up…</span>
                ) : hucState === 'error' && hucFor !== pinKey ? (
                  <span className="small">
                    <span className="error">Couldn't reach the USGS watershed service.</span>{' '}
                    <button type="button" className="link" onClick={() => findHuc(pin).catch(() => {})}>
                      Try again
                    </button>
                  </span>
                ) : hucFor === pinKey && huc ? (
                  <span className="small">
                    <strong>{hucLabel(huc.huc10_name, huc.huc10)}</strong>
                    {huc.huc8_name && <span className="muted"> in {hucLabel(huc.huc8_name, huc.huc10.slice(0, 8))}</span>}
                  </span>
                ) : hucFor === pinKey ? (
                  <span className="muted small">The pin is outside the US watershed map.</span>
                ) : (
                  <span className="muted small">…</span>
                )}
              </div>
            </section>

            <ProgramCard
              projectId={id ?? null}
              programId={programId}
              onChange={(next) => {
                setProgramId(next)
                // The database moves the project onto the new program's stages.
                if (id)
                  supabase
                    .from('projects')
                    .select('stage_id')
                    .eq('id', id)
                    .maybeSingle()
                    .then(({ data }) => data && setStageId(data.stage_id as string))
              }}
              onPrograms={setProgramCount}
              onPeopleChanged={() =>
                id &&
                supabase
                  .from('project_people')
                  .select('id', { count: 'exact', head: true })
                  .eq('project_id', id)
                  .then(({ count }) => setPeopleCount(count ?? null))
              }
            />

            {id && <PracticesCard projectId={id} />}

            <section className="card field">
              <div className="field-head">
                <label htmlFor="project-description">
                  Description <span className="muted small">plain language, written once</span>
                </label>
                <span className="muted small">{wordCount(description)} {wordCount(description) === 1 ? 'word' : 'words'}</span>
              </div>
              <textarea
                id="project-description"
                rows={6}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <p className="muted small field-help">
                Used in the report package narrative and on the public project page, so it is worth writing for somebody
                outside the office.
              </p>
            </section>

            <section className="card public-card">
              <label className="check">
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                <strong>Show on public site</strong>
              </label>
              <p className="muted small">
                Puts a pin on the <Link to="/public">public map</Link> with the name, description, stage, watershed,
                practice types and load reduction. Nothing else about the project is public.
                {isPublic && !pin && ' It needs a location before the pin can appear.'}
              </p>
              {isPublic && (isNew ? (
                <p className="muted small">Add the project first, then you can pick photos for the public site.</p>
              ) : (
                id && <PublicImages projectId={id} folderId={folderId} />
              ))}
            </section>

            {error && <p className="error">{error}</p>}
            <div className="form-actions">
              <button type="submit" className="primary" disabled={busy}>{isNew ? 'Add project' : 'Save'}</button>
              {savedAt && (
                <span className="saved-note" role="status">
                  ✓ Saved at {savedAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                </span>
              )}
              {isNew && <button type="button" onClick={() => navigate('/projects')} disabled={busy}>Cancel</button>}
              {!isNew && <button type="button" className="danger" onClick={remove} disabled={busy}>Delete</button>}
            </div>
          </div>
        </form>
      )}

      {picking && (
        <LocationDialog
          value={pin}
          title={name.trim() ? `Location of ${name.trim()}` : 'Project location'}
          onClose={() => setPicking(false)}
          onSave={onPick}
        />
      )}
    </>
  )
}
