import type { RecordType } from './types'

/** Roles a person can have on a project, in display order (mirrors a check in the database). */
export const ROLES = [
  { id: 'lead', name: 'Project lead' },
  { id: 'farmer', name: 'Farmer' },
  { id: 'landowner', name: 'Landowner' },
  { id: 'contractor', name: 'Contractor' },
  { id: 'partner', name: 'Partner' },
  { id: 'contact', name: 'Contact' },
] as const

export type Role = (typeof ROLES)[number]['id']

export const roleName = (id: string) => ROLES.find((r) => r.id === id)?.name ?? id
export const roleOrder = (id: string) => ROLES.findIndex((r) => r.id === id)

/** The role a person most likely has, from their record type (staff usually lead a project). */
export const defaultRole = (t: RecordType): Role => (t === 'staff' ? 'lead' : t)

/** The record type for a new person added straight from a role. */
export const typeForRole = (r: Role): RecordType => (r === 'lead' ? 'staff' : r === 'contact' ? 'landowner' : r)

/** A row of public.project_people. */
export type ProjectPerson = {
  id: string
  project_id: string
  person_id: string
  role: Role
  note: string | null
  /** The program that put them on the project (null = added by hand). */
  program_id: string | null
  created_at: string
}

export const LINK_COLUMNS = 'id, project_id, person_id, role, note, program_id, created_at'
