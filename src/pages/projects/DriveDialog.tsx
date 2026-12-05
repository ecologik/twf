import { useEffect, useRef, useState } from 'react'
import { listDriveFolders, type DriveFile, type DriveFolder, type DriveImage, type DriveListing } from '../../lib/driveFolders'

/**
 * Pop-up for browsing TWF's Drive through the service account.
 *  - mode "folder": choose a project's folder, starting at TWF's projects folder.
 *  - mode "image": choose an image, starting in `start` (the project's folder);
 *    sub-folders can be opened, but not anything above `start`.
 *  - mode "images": the same, but several images can be ticked (across folders).
 *  - mode "file": choose any file (a W-9 PDF, say), starting at TWF's root, or
 *    in the folder last used with the same `rememberKey`.
 * Render it only while it should be open.
 */
export default function DriveDialog(
  props:
    | { mode: 'folder'; onClose: () => void; onPick: (f: DriveFolder) => void }
    | { mode: 'image'; start: string; onClose: () => void; onPick: (f: DriveImage) => void }
    | { mode: 'images'; start: string; already?: string[]; onClose: () => void; onPick: (f: DriveImage[]) => void }
    | { mode: 'file'; title: string; rememberKey?: string; onClose: () => void; onPick: (f: DriveFile) => void },
) {
  const { mode, onClose } = props
  const ref = useRef<HTMLDialogElement>(null)
  const [trail, setTrail] = useState<DriveFolder[]>([])
  const [listing, setListing] = useState<DriveListing | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [chosen, setChosen] = useState<DriveImage | null>(null)
  const [chosenFile, setChosenFile] = useState<DriveFile | null>(null)
  const rememberKey = props.mode === 'file' ? props.rememberKey : undefined
  // mode "images": everything ticked so far, kept while moving between folders.
  const [ticked, setTicked] = useState<DriveImage[]>([])
  const already = new Set(props.mode === 'images' ? props.already : [])

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  /** Opens a folder; resolves false if it couldn't be listed. */
  async function open(id?: string, newTrail?: DriveFolder[]): Promise<boolean> {
    setLoading(true)
    setError(null)
    setFilter('')
    setChosen(null)
    setChosenFile(null)
    let ok = false
    try {
      const l = await listDriveFolders(id, mode === 'folder' ? undefined : mode === 'file' ? 'files' : 'images')
      const t = newTrail ?? [l.folder]
      setListing(l)
      setTrail(t)
      if (rememberKey) localStorage.setItem(rememberKey, JSON.stringify(t))
      ok = true
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setLoading(false)
    return ok
  }

  useEffect(() => {
    if (props.mode === 'file') {
      // Start where the last pick was made, or at the root if that folder is gone.
      let saved: DriveFolder[] = []
      try {
        saved = rememberKey ? JSON.parse(localStorage.getItem(rememberKey) ?? '[]') : []
      } catch {
        /* ignore a broken saved trail */
      }
      if (saved.length > 1) open(saved[saved.length - 1].id, saved).then((ok) => ok || open())
      else open()
      return
    }
    open(mode === 'folder' ? undefined : props.start)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const match = (n: string) => n.toLowerCase().includes(filter.trim().toLowerCase())
  const folders = (listing?.folders ?? []).filter((f) => match(f.name))
  const images = (listing?.images ?? []).filter((f) => match(f.name))
  const files = (listing?.files ?? []).filter((f) => match(f.name))
  const count = (listing?.folders.length ?? 0) + (listing?.images?.length ?? 0) + (listing?.files?.length ?? 0)
  const ready = !loading && !error

  let canUse = false
  let use = () => {}
  if (props.mode === 'folder') {
    const { onPick } = props
    canUse = ready && !!listing && !listing.root
    use = () => listing && onPick(listing.folder)
  } else if (props.mode === 'file') {
    const { onPick } = props
    canUse = ready && !!chosenFile
    use = () => chosenFile && onPick(chosenFile)
  } else if (props.mode === 'image') {
    const { onPick } = props
    canUse = ready && !!chosen
    use = () => chosen && onPick(chosen)
  } else {
    const { onPick } = props
    canUse = ticked.length > 0
    use = () => onPick(ticked)
  }
  const isTicked = (f: DriveImage) => ticked.some((t) => t.id === f.id)
  const toggle = (f: DriveImage) => setTicked((t) => (isTicked(f) ? t.filter((x) => x.id !== f.id) : [...t, f]))

  return (
    <dialog
      ref={ref}
      className="location-dialog drive-dialog"
      onClose={onClose}
      onClick={(e) => e.target === ref.current && onClose()}
    >
      <div className="location-dialog-body">
        <div className="location-dialog-head">
          <h2>
            {props.mode === 'file'
              ? props.title
              : mode === 'folder'
                ? "Choose this project's folder"
                : mode === 'image'
                  ? 'Choose a cover image'
                  : 'Choose photos for the public site'}
          </h2>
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

        {count > 8 && (
          <input
            className="drive-filter"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={mode === 'folder' ? 'Filter folders…' : 'Filter by name…'}
            aria-label="Filter"
          />
        )}

        <div className="drive-list">
          {loading && <p className="muted small">Loading…</p>}
          {!loading && error && <p className="error small">{error}</p>}
          {ready && folders.length === 0 && images.length === 0 && files.length === 0 && (
            <p className="muted small">
              {filter
                ? 'Nothing matches.'
                : mode === 'folder'
                  ? 'No folders inside this one.'
                  : mode === 'file'
                    ? 'This folder is empty.'
                  : 'No images in this folder. Add some in Drive, then open this again.'}
            </p>
          )}
          {ready &&
            folders.map((f) => (
              <button type="button" key={f.id} className="drive-row" onClick={() => open(f.id, [...trail, f])}>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                </svg>
                <span>{f.name}</span>
              </button>
            ))}
          {ready &&
            files.map((f) => (
              <button
                type="button"
                key={f.id}
                className={'drive-row drive-file' + (chosenFile?.id === f.id ? ' chosen' : '')}
                onClick={() => setChosenFile(f)}
                onDoubleClick={() => props.mode === 'file' && props.onPick(f)}
                aria-pressed={chosenFile?.id === f.id}
              >
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
                  <path d="M14 3v5h5" />
                </svg>
                <span className="drive-file-name">{f.name}</span>
                {f.modifiedTime && (
                  <span className="muted small">{new Date(f.modifiedTime).toLocaleDateString()}</span>
                )}
              </button>
            ))}
          {ready && images.length > 0 && (
            <div className="drive-grid">
              {images.map((f) => {
                const added = already.has(f.id)
                const on = mode === 'images' ? isTicked(f) : chosen?.id === f.id
                return (
                  <button
                    type="button"
                    key={f.id}
                    className={'drive-thumb' + (on ? ' chosen' : '')}
                    onClick={() => (mode === 'images' ? toggle(f) : setChosen(f))}
                    onDoubleClick={() => props.mode === 'image' && props.onPick(f)}
                    aria-pressed={on}
                    disabled={added}
                    title={added ? `${f.name} (already added)` : f.name}
                  >
                    {on && mode === 'images' && <span className="drive-tick" aria-hidden="true">✓</span>}
                    {f.thumb ? <img src={f.thumb} alt="" /> : <span className="muted small">No preview</span>}
                    <span className="small">{added ? 'Already added' : f.name}</span>
                  </button>
                )
              })}
            </div>
          )}
        </div>

        <div className="location-dialog-foot">
          <span className="muted small">
            {mode === 'file'
              ? chosenFile
                ? chosenFile.name
                : 'Open folders to find the file, then click it.'
              : mode === 'folder'
              ? 'Open a folder, then use it.'
              : mode === 'images'
                ? ticked.length
                  ? `${ticked.length} selected`
                  : 'Click photos to select them. You can pick from more than one folder.'
                : chosen
                  ? chosen.name
                  : 'Click an image to select it.'}
          </span>
          <div className="form-actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="primary"
              disabled={!canUse}
              title={mode === 'folder' && listing?.root ? 'Open the project’s own folder first' : undefined}
              onClick={use}
            >
              {mode === 'file'
                ? 'Use this file'
                : mode === 'folder'
                ? 'Use this folder'
                : mode === 'image'
                  ? 'Use as cover'
                  : `Add ${ticked.length || ''} ${ticked.length === 1 ? 'photo' : 'photos'}`.replace('  ', ' ')}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
