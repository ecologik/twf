import { useEffect, useRef, useState } from 'react'
import { listDriveFolders, type DriveFolder, type DriveListing } from '../../lib/driveFolders'

/**
 * Pop-up for choosing a project's Drive folder, starting at TWF's projects
 * folder. Click a folder to open it; "Use this folder" picks the one shown.
 * Render it only while it should be open.
 */
export default function DriveFolderDialog({
  onClose,
  onPick,
}: {
  onClose: () => void
  onPick: (f: DriveFolder) => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [trail, setTrail] = useState<DriveFolder[]>([])
  const [listing, setListing] = useState<DriveListing | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  async function open(id?: string, newTrail?: DriveFolder[]) {
    setLoading(true)
    setError(null)
    setFilter('')
    try {
      const l = await listDriveFolders(id)
      setListing(l)
      setTrail(newTrail ?? [l.folder])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(false)
  }

  useEffect(() => {
    open()
  }, [])

  const shown = (listing?.folders ?? []).filter((f) => f.name.toLowerCase().includes(filter.trim().toLowerCase()))

  return (
    <dialog
      ref={ref}
      className="location-dialog drive-dialog"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="location-dialog-body">
        <div className="location-dialog-head">
          <h2>Choose this project's folder</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Close">×</button>
        </div>

        <nav className="drive-trail small" aria-label="Folder path">
          {trail.map((f, i) => (
            <span key={f.id}>
              {i > 0 && <span className="muted"> › </span>}
              {i < trail.length - 1 ? (
                <button type="button" className="link-button" onClick={() => open(f.id, trail.slice(0, i + 1))}>
                  {f.name}
                </button>
              ) : (
                <strong>{f.name}</strong>
              )}
            </span>
          ))}
        </nav>

        {listing && listing.folders.length > 8 && (
          <input
            className="drive-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter folders…"
            aria-label="Filter folders"
          />
        )}

        <div className="drive-list">
          {loading && <p className="muted small">Loading…</p>}
          {!loading && error && <p className="error small">{error}</p>}
          {!loading && !error && shown.length === 0 && (
            <p className="muted small">{filter ? 'No folders match.' : 'No folders inside this one.'}</p>
          )}
          {!loading &&
            !error &&
            shown.map((f) => (
              <button type="button" key={f.id} className="drive-row" onClick={() => open(f.id, [...trail, f])}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <span>{f.name}</span>
              </button>
            ))}
        </div>

        <div className="location-dialog-foot">
          <span className="muted small">Open a folder, then use it.</span>
          <div className="form-actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="primary"
              disabled={loading || !!error || !listing || listing.root}
              title={listing?.root ? 'Open the project’s own folder first' : undefined}
              onClick={() => listing && onPick(listing.folder)}
            >
              Use this folder
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
