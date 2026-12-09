import type { Role } from '../auth/context'

export type Section = {
  path: string
  label: string
  /** Who sees it. The database enforces this too; this is only for the menu. */
  roles: Role[]
  /** One line shown on the placeholder page until the real page is built. */
  blurb: string
}

/** Sections in the grey second row, in order. A divider goes before `Board`. */
export const SECTIONS: Section[] = [
  { path: '/', label: 'Overview', roles: ['admin'], blurb: 'Projects, practices, load reductions and funding, rolled up.' },
  { path: '/projects', label: 'Projects', roles: ['admin'], blurb: 'Every practice from planning to close-out, with milestones, owners and site visits.' },
  { path: '/programs', label: 'Programs', roles: ['admin'], blurb: 'The programs projects belong to, and the people each one puts on its projects.' },
  { path: '/map', label: 'Map', roles: ['admin'], blurb: 'Every project\'s mapped practices on one map, filtered by practice type.' },
  { path: '/people', label: 'People', roles: ['admin'], blurb: 'Landowners, partners, contacts and the projects each one is on.' },
  { path: '/contractors', label: 'Contractors', roles: ['admin'], blurb: 'Companies, insurance expiry, invoicing and on-time record.' },
  { path: '/calculator', label: 'Calculator', roles: ['admin'], blurb: 'Load-reduction estimates for planned practices.' },
  { path: '/funding', label: 'Funding', roles: ['admin'], blurb: 'Funding sources (§319, LARE, TWF funds), their budgets, what each project gets and other spending.' },
  { path: '/public', label: 'Public', roles: ['admin'], blurb: 'The public map: projects marked "Show on public site", open to everyone without signing in.' },
  { path: '/board', label: 'Board', roles: ['admin', 'board'], blurb: 'Project rundown and donor sheets.' },
]
