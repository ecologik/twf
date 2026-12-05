import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

const BUCKET = 'contractor-logos'
const MAX = 400 // longest side, px

// Signed URLs already fetched this session, shared by the list and the panel.
const urlCache = new Map<string, string>()

/** Signed URLs for companies' logo paths (missing ones fetched in one batch). */
export function useLogoUrls(paths: (string | null | undefined)[]) {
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

/** Shrinks a picked image to a PNG of at most MAX px on its longest side (PNG keeps transparency). */
async function shrink(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.')
  const img = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't read that image. Try a PNG or JPEG.")
  })
  const scale = Math.min(1, MAX / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(img.width * scale))
  canvas.height = Math.max(1, Math.round(img.height * scale))
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Couldn't prepare that image."))), 'image/png'),
  )
}

/** Uploads a new logo, points contractors.logo_path at it and removes the old one. Resolves with the new path. */
export async function uploadLogo(contractorId: string, file: File, oldPath: string | null): Promise<string> {
  const blob = await shrink(file)
  const path = `${contractorId}/${Date.now()}.png`
  const up = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/png' })
  if (up.error) throw new Error(up.error.message)
  const { error } = await supabase.from('contractors').update({ logo_path: path }).eq('id', contractorId)
  if (error) {
    await supabase.storage.from(BUCKET).remove([path])
    throw new Error(error.message)
  }
  urlCache.set(path, URL.createObjectURL(blob))
  if (oldPath) await supabase.storage.from(BUCKET).remove([oldPath])
  return path
}

export async function removeLogo(contractorId: string, path: string) {
  const { error } = await supabase.from('contractors').update({ logo_path: null }).eq('id', contractorId)
  if (error) throw new Error(error.message)
  await supabase.storage.from(BUCKET).remove([path])
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z0-9]/.test(w))
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

/** The company's logo on a white tile (logos are made for light backgrounds), or its initials. */
export function Logo({ name, url, size = 40 }: { name: string; url: string | null; size?: number }) {
  return url ? (
    <span className="co-logo" style={{ width: size, height: size }}>
      <img src={url} alt="" />
    </span>
  ) : (
    <span className="co-logo co-logo-initials" style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden="true">
      {initials(name) || '?'}
    </span>
  )
}
