import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'

type ProgramName = { id: string; name: string }

/**
 * The project's program. On a new project it is part of the form (the
 * database puts the program's people on the project when it is added). On a
 * saved project it saves straight away: the database copies the new
 * program's people onto the project, and staff are asked whether the people
 * the old program brought should come off.
 */
export default function ProgramCard({
  projectId,
  programId,
  onChange,
  onPrograms,
  onPeopleChanged,
}: {
  /** null while the project is new (not saved yet). */
  projectId: string | null
  programId: string | null
  onChange: (id: string | null) => void
  /** How many programs exist (a new project must pick one when there are any). */
  onPrograms?: (n: number) => void
  onPeopleChanged?: () => void
}) {
  const [programs, setPrograms] = useState<ProgramName[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    supabase
      .from('programs')
      .select('id, name')
      .order('name')
      .then(({ data, error }) => {
        if (error) return setError(error.message)
        setPrograms((data ?? []) as ProgramName[])
        onPrograms?.((data ?? []).length)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const nameOf = (id: string | null) => programs?.find((p) => p.id === id)?.name ?? 'the program'

  async function change(next: string | null) {
    if (!projectId) return onChange(next)
    const before = programId
    setError(null)
    setStatus(null)
    setBusy(true)

    // People the old program put on this project: ask whether they come off.
    let dropOld = false
    if (before) {
      const { count } = await supabase
        .from('project_people')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId)
        .eq('program_id', before)
      if (count)
        dropOld = window.confirm(
          `Also take off the ${count} ${count === 1 ? 'person' : 'people'} that “${nameOf(before)}” put on this project? ` +
            'Cancel keeps them on.',
        )
    }

    // The database copies the new program's people onto the project.
    const { error } = await supabase.from('projects').update({ program_id: next }).eq('id', projectId)
    if (error) {
      setBusy(false)
      return setError(`Couldn't change the program: ${error.message}`)
    }
    onChange(next)
    if (dropOld && before) {
      const { error } = await supabase.from('project_people').delete().eq('project_id', projectId).eq('program_id', before)
      if (error) setError(`The program changed, but the old program's people couldn't be taken off: ${error.message}`)
    }
    if (next) {
      const { count } = await supabase
        .from('project_people')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId)
        .eq('program_id', next)
      setStatus(
        count
          ? `${count} ${count === 1 ? 'person' : 'people'} from “${nameOf(next)}” ${count === 1 ? 'is' : 'are'} on the project (People tab).`
          : `Saved. “${nameOf(next)}” has nobody on it yet.`,
      )
    } else setStatus('Saved without a program.')
    setBusy(false)
    onPeopleChanged?.()
  }

  return (
    <section className="card stack program-card">
      <label>
        Program
        <select
          value={programId ?? ''}
          disabled={busy || programs === null}
          onChange={(e) => change(e.target.value || null)}
          aria-invalid={!projectId && !!programs?.length && !programId}
        >
          <option value="">{programs?.length ? 'Choose a program…' : 'No programs yet'}</option>
          {programs?.map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </select>
      </label>
      <p className="muted small field-help">
        {projectId
          ? "Picking a program puts its people on this project. Change or remove them on the People tab."
          : "The program's people are put on the project when it is added."}{' '}
        <Link to={programId ? `/programs?program=${programId}` : '/programs'}>
          {programId ? 'Open the program' : 'Manage programs'}
        </Link>
      </p>
      {busy && <p className="muted small">Saving…</p>}
      {status && <p className="saved-note small" role="status">✓ {status}</p>}
      {error && <p className="error small">{error}</p>}
    </section>
  )
}
