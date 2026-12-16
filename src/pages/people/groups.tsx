import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

/** Kinds of people group, in the order drop-downs show them (mirrors a check in the database). */
export const GROUP_KINDS = [
  { id: 'family', name: 'Family' },
  { id: 'farm', name: 'Farm' },
  { id: 'other', name: 'Other' },
] as const

export type GroupKind = (typeof GROUP_KINDS)[number]['id']

export const groupKindName = (id: string) => GROUP_KINDS.find((k) => k.id === id)?.name ?? id

/** A row of public.people_groups: a family, a farm, ... that ties people together. */
export type PeopleGroup = { id: string; name: string; kind: GroupKind; note: string | null }

/** A row of public.people_group_members. `relation` = how they fit (Son, Tenant, ...). */
export type GroupMember = { group_id: string; person_id: string; relation: string | null }

const GROUP_COLUMNS = 'id, name, kind, note'
const byName = (a: PeopleGroup, b: PeopleGroup) => a.name.localeCompare(b.name)

/** Every group and every membership (small tables, read whole). */
export function usePeopleGroups() {
  const [groups, setGroups] = useState<PeopleGroup[]>([])
  const [members, setMembers] = useState<GroupMember[]>([])
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [g, m] = await Promise.all([
      supabase.from('people_groups').select(GROUP_COLUMNS),
      supabase.from('people_group_members').select('group_id, person_id, relation'),
    ])
    const problem = g.error ?? m.error
    if (problem) return setError(problem.message)
    setError(null)
    setGroups(((g.data ?? []) as PeopleGroup[]).sort(byName))
    setMembers((m.data ?? []) as GroupMember[])
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return { groups, members, error, reload: load, setGroups }
}

/** Creates a group, or returns the existing one with that name (case ignored). */
export async function createGroup(groups: PeopleGroup[], raw: string, kind: GroupKind): Promise<PeopleGroup> {
  const name = raw.trim().replace(/\s+/g, ' ')
  const same = groups.find((g) => g.name.toLowerCase() === name.toLowerCase())
  if (same) return same
  const { data, error } = await supabase.from('people_groups').insert({ name, kind }).select(GROUP_COLUMNS).single()
  if (error) throw new Error(error.message)
  return data as PeopleGroup
}

/** A group as a small chip, coloured by kind. */
export function GroupChip({ group, onClick }: { group: PeopleGroup; onClick?: () => void }) {
  const label = (
    <>
      <span className="group-chip-kind">{groupKindName(group.kind)}</span> {group.name}
    </>
  )
  return onClick ? (
    <button
      type="button"
      className={`group-chip group-${group.kind}`}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      title={`Show everyone in ${group.name}`}
    >
      {label}
    </button>
  ) : (
    <span className={`group-chip group-${group.kind}`}>{label}</span>
  )
}

type Named = { id: string; name: string }

/**
 * The "Groups" part of a person's side panel: the families, farms, ... they
 * belong to, who else is in each one, and a way to add them to another group
 * or start a new one. Saves straight away (separately from the panel's Save).
 */
export function PersonGroups({
  personId,
  personName,
  onChange,
  onOpenPerson,
  onShowGroup,
}: {
  personId: string
  personName: string
  /** Called after any change, so the People list can refresh its Groups column. */
  onChange?: () => void
  onOpenPerson?: (id: string) => void
  onShowGroup?: (groupId: string) => void
}) {
  const { groups, members, error: loadError, reload } = usePeopleGroups()
  const [people, setPeople] = useState<Named[]>([])
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<GroupKind>('family')
  const [relation, setRelation] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    supabase
      .from('people')
      .select('id, name')
      .then(({ data }) => setPeople((data ?? []) as Named[]))
  }, [])

  const personNames = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people])
  const mine = members.filter((m) => m.person_id === personId)
  const myGroups = mine
    .map((m) => ({ m, g: groups.find((g) => g.id === m.group_id) }))
    .filter((x): x is { m: GroupMember; g: PeopleGroup } => !!x.g)
    .sort((a, b) => byName(a.g, b.g))
  const inGroup = new Set(mine.map((m) => m.group_id))
  const term = q.trim().toLowerCase()
  const matches = groups.filter((g) => !term || g.name.toLowerCase().includes(term)).slice(0, 40)
  const exact = groups.some((g) => g.name.toLowerCase() === term)
  const size = (groupId: string) => members.filter((m) => m.group_id === groupId).length

  async function changed() {
    await reload()
    onChange?.()
  }

  async function join(groupId: string) {
    setBusy(true)
    setError(null)
    const { error } = await supabase
      .from('people_group_members')
      .insert({ group_id: groupId, person_id: personId, relation: relation.trim() || null })
    setBusy(false)
    if (error) return setError(error.message)
    setQ('')
    setRelation('')
    setAdding(false)
    changed()
  }

  async function createAndJoin() {
    setBusy(true)
    setError(null)
    try {
      const g = await createGroup(groups, q, kind)
      await join(g.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  async function leave(g: PeopleGroup) {
    if (!window.confirm(`Take ${personName || 'them'} out of “${g.name}”?`)) return
    setError(null)
    const { error } = await supabase.from('people_group_members').delete().eq('group_id', g.id).eq('person_id', personId)
    if (error) setError(error.message)
    else changed()
  }

  async function saveRelation(m: GroupMember, value: string) {
    const next = value.trim() || null
    if (next === m.relation) return
    setError(null)
    const { error } = await supabase
      .from('people_group_members')
      .update({ relation: next })
      .eq('group_id', m.group_id)
      .eq('person_id', personId)
    if (error) setError(error.message)
    else changed()
  }

  return (
    <section>
      <div className="person-section-head">
        <h3 className="person-section">Groups{myGroups.length > 0 ? ` (${myGroups.length})` : ''}</h3>
        {!adding && (
          <button type="button" className="link-button small" onClick={() => setAdding(true)}>
            + Add to a group
          </button>
        )}
      </div>
      {(error || loadError) && <p className="error small">{error || loadError}</p>}
      {myGroups.length === 0 && !adding && (
        <p className="muted small">Not in a group. Groups tie people together, like a family or everyone on a farm.</p>
      )}
      {myGroups.length > 0 && (
        <ul className="person-groups">
          {myGroups.map(({ m, g }) => {
            const others = members.filter((x) => x.group_id === g.id && x.person_id !== personId)
            return (
              <li key={g.id}>
                <div className="person-group-head">
                  <GroupChip group={g} onClick={onShowGroup ? () => onShowGroup(g.id) : undefined} />
                  <input
                    className="group-relation"
                    defaultValue={m.relation ?? ''}
                    maxLength={60}
                    placeholder="How they fit, e.g. Son"
                    aria-label={`How ${personName} fits in ${g.name}`}
                    onBlur={(e) => saveRelation(m, e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), e.currentTarget.blur())}
                  />
                  <button type="button" className="icon-button small-x" onClick={() => leave(g)} aria-label="Take out of this group" title="Take out of this group">
                    ×
                  </button>
                </div>
                {g.note && <div className="muted small">{g.note}</div>}
                <div className="group-others small">
                  {others.length === 0 ? (
                    <span className="muted">Nobody else in it yet.</span>
                  ) : (
                    <>
                      <span className="muted">With </span>
                      {others.map((o, i) => (
                        <span key={o.person_id}>
                          {i > 0 && ', '}
                          {onOpenPerson ? (
                            <button type="button" className="link-button" onClick={() => onOpenPerson(o.person_id)}>
                              {personNames.get(o.person_id) ?? '…'}
                            </button>
                          ) : (
                            personNames.get(o.person_id) ?? '…'
                          )}
                          {o.relation && <span className="muted"> ({o.relation})</span>}
                        </span>
                      ))}
                    </>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {adding && (
        <div className="pp-add">
          <div className="pp-add-row">
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search groups, or type a new one…"
              aria-label="Search groups"
              autoFocus
            />
            <button type="button" onClick={() => setAdding(false)}>Done</button>
          </div>
          <input
            className="pp-add-note"
            value={relation}
            maxLength={60}
            onChange={(e) => setRelation(e.target.value)}
            placeholder="How they fit, e.g. Son, Tenant, Farm manager (optional)"
            aria-label="How they fit in the group"
          />
          <div className="pp-add-list short">
            {term && !exact && (
              <div className="pp-add-item new group-new">
                <span>
                  New group <strong>“{q.trim()}”</strong>
                </span>
                <span className="group-new-actions">
                  <select value={kind} onChange={(e) => setKind(e.target.value as GroupKind)} aria-label="Kind of group">
                    {GROUP_KINDS.map((k) => (
                      <option key={k.id} value={k.id}>{k.name}</option>
                    ))}
                  </select>
                  <button type="button" className="primary small-button" onClick={createAndJoin} disabled={busy}>
                    Create and add
                  </button>
                </span>
              </div>
            )}
            {matches.map((g) => (
              <button type="button" key={g.id} className="pp-add-item" onClick={() => join(g.id)} disabled={busy || inGroup.has(g.id)}>
                <span>
                  <GroupChip group={g} />
                </span>
                <span className="small muted">
                  {inGroup.has(g.id) ? 'Already in it' : `${size(g.id)} ${size(g.id) === 1 ? 'person' : 'people'} · + Add`}
                </span>
              </button>
            ))}
            {matches.length === 0 && !term && <p className="muted small">No groups yet. Type a name, like “Hollis family”, to start one.</p>}
          </div>
        </div>
      )}
    </section>
  )
}

/**
 * The bar above the People list when it's filtered to one group: its name,
 * kind and note, with Edit and Delete.
 */
export function GroupBar({
  group,
  count,
  onChanged,
  onDeleted,
  onClear,
}: {
  group: PeopleGroup
  count: number
  onChanged: (g: PeopleGroup) => void
  onDeleted: () => void
  onClear: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(group.name)
  const [kind, setKind] = useState<GroupKind>(group.kind)
  const [note, setNote] = useState(group.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    setName(group.name)
    setKind(group.kind)
    setNote(group.note ?? '')
    setEditing(false)
  }, [group])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return setError('A name is needed.')
    setBusy(true)
    setError(null)
    const { data, error } = await supabase
      .from('people_groups')
      .update({ name: name.trim().replace(/\s+/g, ' '), kind, note: note.trim() || null })
      .eq('id', group.id)
      .select(GROUP_COLUMNS)
      .single()
    setBusy(false)
    if (error) return setError(error.message.includes('people_groups_name') ? 'There is already a group with that name.' : error.message)
    onChanged(data as PeopleGroup)
  }

  async function remove() {
    if (!window.confirm(`Delete the group “${group.name}”? The people stay; only the group goes.`)) return
    setBusy(true)
    const { error } = await supabase.from('people_groups').delete().eq('id', group.id)
    setBusy(false)
    if (error) setError(error.message)
    else onDeleted()
  }

  return (
    <div className="card group-bar">
      {editing ? (
        <form onSubmit={save} className="group-edit">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Group name" autoFocus />
          <select value={kind} onChange={(e) => setKind(e.target.value as GroupKind)} aria-label="Kind of group">
            {GROUP_KINDS.map((k) => (
              <option key={k.id} value={k.id}>{k.name}</option>
            ))}
          </select>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Note (optional)" aria-label="Note" className="group-edit-note" />
          <button type="submit" className="primary" disabled={busy}>Save</button>
          <button type="button" onClick={() => setEditing(false)}>Cancel</button>
        </form>
      ) : (
        <div className="group-bar-row">
          <GroupChip group={group} />
          <span className="muted small">
            {count} {count === 1 ? 'person' : 'people'}
            {group.note && <> · {group.note}</>}
          </span>
          <span className="spacer" />
          <button type="button" className="link-button small" onClick={() => setEditing(true)}>Edit group</button>
          <button type="button" className="danger-link small" onClick={remove} disabled={busy}>Delete group</button>
          <button type="button" className="link-button small" onClick={onClear}>Show everyone</button>
        </div>
      )}
      {error && <p className="error small">{error}</p>}
    </div>
  )
}
