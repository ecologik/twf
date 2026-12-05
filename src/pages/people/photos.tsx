import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const BUCKET = 'people-photos'
const MAX = 600 // longest side, px

// Signed URLs already fetched this session, so the list, panel and project tab share them.
const urlCache = new Map<string, string>()

/** Signed URLs for people's photo paths (missing ones fetched in one batch). */
export function usePhotoUrls(paths: (string | null | undefined)[]) {
  const key = [...new Set(paths.filter(Boolean) as string[])].sort().join('|')
  const [, bump] = useState(0)
  useEffect(() => {
    const missing = key ? key.split('|').filter((p) => !urlCache.has(p)) : []
    if (!missing.length) return
    let live = true
    supabase.storage
      .from(BUCKET)
      .createSignedUrls(missing, 6 * 3600)
      .then(({ data }) => {
        for (const d of data ?? []) if (d.path && d.signedUrl) urlCache.set(d.path, d.signedUrl)
        if (live) bump((n) => n + 1)
      })
    return () => {
      live = false
    }
  }, [key])
  return (path: string | null | undefined) => (path ? urlCache.get(path) ?? null : null)
}

/** Shrinks a picked image to a JPEG of at most MAX px on its longest side. */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.')
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't read that image. Try a JPEG or PNG.")
  })
  const scale = Math.min(1, MAX / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare that image."))), 'image/jpeg', 0.85),
  )
}

/** Uploads a new photo for a person, points people.photo_path at it and removes the old one. Resolves with the new path. */
export async function uploadPersonPhoto(personId: string, file: File, oldPath: string | null): Promise<string> {
  const blob = await shrink(file)
  const path = `${personId}/${Date.now()}.jpg`
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' })
  if (up.error) throw new Error(up.error.message)
  const { error } = await supabase.from('people').update({ photo_path: path }).eq('id', personId)
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw new Error(error.message)
  }
  urlCache.set(path, URL.createObjectURL(blob))
  if (oldPath) await supabase.storage.from(BUCKET).remove([oldPath])
  return path
}

export async function removePersonPhoto(personId: string, path: string) {
  const { error } = await supabase.from('people').update({ photo_path: null }).eq('id', personId)
  if (error) throw new Error(error.message)
  await supabase.storage.from(BUCKET).remove([path])
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

/** Round photo, or the person's initials until one is uploaded. */
export function Avatar({ name, url, size = 36 }: { name: string; url: string | null; size?: number }) {
  return url ? (
    <img className="avatar" src={url} alt="" width={size} height={size} style={{ width: size, height: size }} />
  ) : (
    <span className="avatar avatar-initials" style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {initials(name) || '?'}
    </span>
  )
}
