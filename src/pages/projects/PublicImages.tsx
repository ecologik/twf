import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { addPublicImages, removePublicImage, type PublicImage } from '../../lib/driveFolders'
import DriveDialog from './DriveDialog'

/**
 * Photos picked for the project's public page, from its Drive folder. Each pick
 * is copied into the private project-images bucket straight away (no Save
 * needed), like the cover. Where they show on /public is decided later.
 */
export default function PublicImages({ projectId, folderId }: { projectId: string; folderId: string | null }) {
  const [images, setImages] = useState<PublicImage[] | null>(null)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [picking, setPicking] = useState(false)
  const [adding, setAdding] = useState(0)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('project_public_images')
      .select('*')
      .eq('project_id', projectId)
      .order('sort_order')
      .order('created_at')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        setImages((data as PublicImage[]) ?? [])
      })
  }, [projectId])

  // The bucket is private; show each photo through a short-lived signed URL.
  useEffect(() => {
    const missing = (images ?? []).map((i) => i.path).filter((p) => !urls[p])
    if (!missing.length) return
    supabase.storage
      .from('project-images')
      .createSignedUrls(missing, 3600)
      .then(({ data }) => {
        const next: Record<string, string> = {}
        for (const d of data ?? []) if (d.path && d.signedUrl) next[d.path] = d.signedUrl
        setUrls((u) => ({ ...u, ...next }))
      })
  }, [images, urls])

  async function add(fileIds: string[]) {
    setPicking(false)
    setError(null)
    setAdding(fileIds.length)
    try {
      // A few at a time, so each batch shows up as it lands.
      for (let i = 0; i < fileIds.length; i += 5) {
        const r = await addPublicImages(projectId, fileIds.slice(i, i + 5))
        setImages((cur) => [...(cur ?? []), ...r.images])
        if (r.errors.length) {
          setError(`${r.errors.length === 1 ? 'One photo' : `${r.errors.length} photos`} couldn't be added: ${r.errors[0].error}`)
        }
        setAdding((n) => Math.max(0, n - 5))
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setAdding(0)
  }

  async function remove(img: PublicImage) {
    setBusyId(img.id)
    setError(null)
    try {
      await removePublicImage(img.id)
      setImages((cur) => (cur ?? []).filter((i) => i.id !== img.id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusyId(null)
  }

  async function saveCaption(img: PublicImage, caption: string) {
    const value = caption.trim() || null
    if (value === img.caption) return
    setImages((cur) => (cur ?? []).map((i) => (i.id === img.id ? { ...i, caption: value } : i)))
    const { error } = await supabase.from('project_public_images').update({ caption: value }).eq('id', img.id)
    if (error) setError(`Couldn't save the caption: ${error.message}`)
  }

  return (
    <div className="public-images">
      <div className="public-images-head">
        <strong>Public photos</strong>
        <button type="button" onClick={() => setPicking(true)} disabled={!folderId || adding > 0}>
          {adding > 0 ? `Adding ${adding}…` : '+ Add photos from Drive'}
        </button>
      </div>
      {!folderId && <p className="muted small">Set the Google Drive folder first, then pick photos from it.</p>}
      {images === null ? (
        <p className="muted small">Loading…</p>
      ) : images.length === 0 ? (
        folderId && <p className="muted small">No photos picked yet. They're saved as soon as you add them.</p>
      ) : (
        <ul className="public-images-grid">
          {images.map((img) => (
            <li key={img.id}>
              {urls[img.path] ? <img src={urls[img.path]} alt={img.caption ?? ''} /> : <span className="public-images-blank" />}
              <input
                defaultValue={img.caption ?? ''}
                placeholder="Caption (optional)"
                aria-label="Caption"
                onBlur={(e) => saveCaption(img, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
              />
              <button type="button" className="link-button small" onClick={() => remove(img)} disabled={busyId === img.id}>
                {busyId === img.id ? 'Removing…' : 'Remove'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="error small">{error}</p>}
      {picking && folderId && (
        <DriveDialog
          mode="images"
          start={folderId}
          already={(images ?? []).map((i) => i.drive_file_id)}
          onClose={() => setPicking(false)}
          onPick={(files) => add(files.map((f) => f.id))}
        />
      )}
    </div>
  )
}
