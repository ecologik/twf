import { useEffect, useMemo, useState } from 'react'
import { usePracticeTypes, type PracticeType } from '../../lib/practices'
import { supabase } from '../../lib/supabase'
import { CONTRACTOR_COLUMNS, normalize, type Contractor } from './types'

/** A contractor person, with the company they're matched to (or null). */
export type CompanyPerson = { id: string; name: string; title: string | null; contractor_id: string | null; photo_path: string | null }

/** A project a company is on (through one of its people in the Contractor role). */
export type BookProject = { id: string; name: string; stage: ProjectStage; via: string[] }

/** A project's stage (embedded from public.stages). */
export type ProjectStage = { name: string; is_closed: boolean } | null

type ProjectRow = { id: string; name: string; stage: ProjectStage; map_shapes: { features?: { properties?: { practice?: unknown } }[] } | null }

/**
 * Everything the Contractors page shows: the companies, the contractor people,
 * and, per company, the projects its people are on as Contractor and the
 * practice types of those projects (from map shapes and load model entries,
 * as on the Projects list).
 */
export function useContractorData() {
  const [contractors, setContractors] = useState<Contractor[] | null>(null)
  const [people, setPeople] = useState<CompanyPerson[]>([])
  const [links, setLinks] = useState<{ project_id: string; person_id: string }[]>([])
  const [projects, setProjects] = useState<ProjectRow[]>([])
  const [loadTypes, setLoadTypes] = useState<{ project_id: string; practice_type: string | null }[]>([])
  const [error, setError] = useState<string | null>(null)
  const { types } = usePracticeTypes()

  useEffect(() => {
    supabase
      .from('contractors')
      .select(CONTRACTOR_COLUMNS)
      .order('name')
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setContractors(((data ?? []) as Contractor[]).map(normalize))
      })
    supabase
      .from('people')
      .select('id, name, title, contractor_id, photo_path')
      .eq('record_type', 'contractor')
      .order('name')
      .then(({ data }) => setPeople((data ?? []) as CompanyPerson[]))
    supabase
      .from('project_people')
      .select('project_id, person_id')
      .eq('role', 'contractor')
      .then(({ data }) => setLinks(data ?? []))
    supabase
      .from('projects')
      .select('id, name, map_shapes, stage:stages(name, is_closed)')
      .order('name')
      .then(({ data }) => setProjects((data ?? []) as unknown as ProjectRow[]))
    supabase
      .from('load_model_entries')
      .select('project_id, practice_type')
      .then(({ data }) => setLoadTypes(data ?? []))
  }, [])

  const derived = useMemo(() => {
    const personById = new Map(people.map((p) => [p.id, p]))
    const projectById = new Map(projects.map((p) => [p.id, p]))
    const peopleOf = new Map<string, CompanyPerson[]>()
    for (const p of people) if (p.contractor_id) {
      if (!peopleOf.has(p.contractor_id)) peopleOf.set(p.contractor_id, [])
      peopleOf.get(p.contractor_id)!.push(p)
    }
    // Practice types per project.
    const typesOfProject = new Map<string, Set<string>>()
    const addType = (id: string, t: unknown) => {
      if (typeof t !== 'string' || !t) return
      if (!typesOfProject.has(id)) typesOfProject.set(id, new Set())
      typesOfProject.get(id)!.add(t)
    }
    for (const p of projects) for (const f of p.map_shapes?.features ?? []) addType(p.id, f.properties?.practice)
    for (const l of loadTypes) addType(l.project_id, l.practice_type)

    const book = new Map<string, BookProject[]>()
    for (const l of links) {
      const person = personById.get(l.person_id)
      const project = projectById.get(l.project_id)
      if (!person?.contractor_id || !project) continue
      if (!book.has(person.contractor_id)) book.set(person.contractor_id, [])
      const list = book.get(person.contractor_id)!
      const have = list.find((b) => b.id === project.id)
      if (have) {
        if (!have.via.includes(person.name)) have.via.push(person.name)
      } else list.push({ id: project.id, name: project.name, stage: project.stage, via: [person.name] })
    }
    for (const list of book.values()) list.sort((a, b) => a.name.localeCompare(b.name))

    const order = new Map(types.map((t, i) => [t.id, i]))
    const typeById = new Map(types.map((t) => [t.id, t]))
    const practicesOf = (companyId: string): PracticeType[] => {
      const s = new Set<string>()
      for (const b of book.get(companyId) ?? []) for (const t of typesOfProject.get(b.id) ?? []) s.add(t)
      return [...s].filter((t) => order.has(t)).sort((a, b) => order.get(a)! - order.get(b)!).map((t) => typeById.get(t)!)
    }
    return {
      peopleOf: (id: string) => peopleOf.get(id) ?? [],
      bookOf: (id: string) => book.get(id) ?? [],
      activeOf: (id: string) => (book.get(id) ?? []).filter((b) => !b.stage?.is_closed).length,
      practicesOf,
      unmatched: people.filter((p) => !p.contractor_id),
    }
  }, [people, links, projects, loadTypes, types])

  return { contractors, setContractors, people, setPeople, error, ...derived }
}

/**
 * Who to put on a project first for a company: an owner, else a principal or
 * president, else the first person (by name).
 */
export function pickContact<T extends { title: string | null }>(list: T[]): T | undefined {
  return (
    list.find((p) => /owner/i.test(p.title ?? '')) ??
    list.find((p) => /principal|president/i.test(p.title ?? '')) ??
    list[0]
  )
}
