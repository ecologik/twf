import type { Role } from '../people/links'

/** A row of public.programs. */
export type Program = {
  id: string
  name: string
  description: string | null
  created_at: string
  updated_at: string
}

export const PROGRAM_COLUMNS = 'id, name, description, created_at, updated_at'

/** A row of public.program_people: a person on a program, with the role they get on its projects. */
export type ProgramPerson = {
  id: string
  program_id: string
  person_id: string
  role: Role
  note: string | null
  created_at: string
}

export const PROGRAM_PERSON_COLUMNS = 'id, program_id, person_id, role, note, created_at'
