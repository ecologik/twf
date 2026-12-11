import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

/** The setup lists that the rest of the dashboard picks from. Admins only. */
export const SETTINGS_ITEMS = [
  { path: '/programs', label: 'Programs', hint: 'Programs, their people and their stages' },
  { path: '/admin/users', label: 'Users', hint: 'Who can sign in, and their role' },
  { path: '/admin/practices', label: 'Practices', hint: 'Practice types and their map colours' },
  { path: '/admin/stages', label: 'Stages', hint: 'Project stages, default and per program' },
  { path: '/admin/reasons', label: 'Reasons', hint: '"Why we spoke" choices for the activity log' },
]

/** "Settings" dropdown in the navy top bar. */
export default function SettingsMenu() {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()
  const active = SETTINGS_ITEMS.some((i) => pathname.startsWith(i.path))

  // Close after picking a page.
  useEffect(() => setOpen(false), [pathname])

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return
    const click = (e: MouseEvent) => box.current && !box.current.contains(e.target as Node) && setOpen(false)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', click)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', click)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  return (
    <div className="settings-menu" ref={box}>
      <button
        type="button"
        className={`settings-menu-button${active ? ' active' : ''}`}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        Settings
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M1 3l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && (
        <div className="settings-menu-list">
          {SETTINGS_ITEMS.map((i) => (
            <NavLink key={i.path} to={i.path}>
              <strong>{i.label}</strong>
              <span>{i.hint}</span>
            </NavLink>
          ))}
        </div>
      )}
    </div>
  )
}
