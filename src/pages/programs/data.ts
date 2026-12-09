import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { PERSON_COLUMNS, type Person } from '../people/types'
import { PROGRAM_COLUMNS, PROGRAM_PERSON_COLUMNS, type Program, type ProgramPerson } from './types'

/** A project as the Programs page needs it. */
export type ProgramProject = {
  id: string
  name: string
  program_id: string | null
  /** Embedded from public.stages. */
  stage: { name: string; is_closed: boolean } | null
}

/** Everything the Programs page shows: programs, their people and their projects. */
export function useProgramData() {
  const [programs, setPrograms] = useState<Program[] | null>(null)
  const [members, setMembers] = useState<ProgramPerson[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [projects, setProjects] = useState<ProgramProject[]>([])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('programs')
      .select(PROGRAM_COLUMNS)
      .order('name')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setPrograms((data ?? []) as Program[])
      })
    supabase
      .from('program_people')
      .select(PROGRAM_PERSON_COLUMNS)
      .then(({ data }) => setMembers((data ?? []) as ProgramPerson[]))
    supabase
      .from('people')
      .select(PERSON_COLUMNS)
      .order('name')
      .then(({ data }) => setPeople((data ?? []) as Person[]))
    supabase
      .from('projects')
      .select('id, name, program_id, stage:stages(name, is_closed)')
      .order('name')
      .then(({ data }) => setProjects((data ?? []) as unknown as ProgramProject[]))
  }, [])

  const derived = useMemo(() => {
    const group = <T extends { program_id: string | null }>(rows: T[]) => {
      const m = new Map<string, T[]>()
      for (const r of rows) if (r.program_id) {
        if (!m.has(r.program_id)) m.set(r.program_id, [])
        m.get(r.program_id)!.push(r)
      }
      return m
    }
    const membersOf = group(members)
    const projectsOf = group(projects)
    return {
      personById: new Map(people.map((p) => [p.id, p])),
      membersOf: (id: string) => membersOf.get(id) ?? [],
      projectsOf: (id: string) => projectsOf.get(id) ?? [],
      withoutProgram: projects.filter((p) => !p.program_id),
    }
  }, [members, people, projects])

  return { programs, setPrograms, members, setMembers, people, setPeople, projects, setProjects, error, ...derived }
}
