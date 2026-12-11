import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { supabase } from '../../lib/supabase'
import {
  INTERVALS,
  LOG_COLUMNS,
  REMIND_DAYS,
  SUGGESTED_TASKS,
  TASK_COLUMNS,
  addMonths,
  daysUntil,
  dueState,
  dueText,
  everyLabel,
  money,
  niceDate,
  outlook,
  removeMaintenancePhotos,
  todayIso,
  uploadMaintenancePhotos,
  useMaintenancePhotoUrls,
  yearlyUpkeep,
  type MaintenanceLog,
  type MaintenanceTask,
} from './maintenance'

type Staff = { id: string; name: string; email: string | null; personal_email: string | null }

type Draft = {
  title: string
  details: string
  every_months: string // '' = one time
  next_due: string
  owner_id: string
  est_cost: string
}

const emptyDraft = (): Draft => ({
  title: '',
  details: '',
  every_months: '12',
  next_due: addMonths(todayIso(), 12),
  owner_id: '',
  est_cost: '',
})

const toDraft = (t: MaintenanceTask): Draft => ({
  title: t.title,
  details: t.details ?? '',
  every_months: t.every_months?.toString() ?? '',
  next_due: t.next_due,
  owner_id: t.owner_id ?? '',
  est_cost: t.est_cost?.toString() ?? '',
})

const costOrNull = (s: string) => {
  const n = Number(s.replace(/[$,\s]/g, ''))
  return s.trim() === '' || !Number.isFinite(n) || n < 0 ? null : n
}

/**
 * A project's Monitoring tab: recurring maintenance tasks (site visits, upkeep)
 * with a next due date, an owner who is emailed 30 days ahead, and an
 * estimated cost. "Mark done" logs a visit (notes, cost, photos) and moves the
 * next due date forward. Shown on projects at a Monitoring stage (and on any
 * project that already has tasks).
 */
export default function MonitoringTab({
  projectId,
  stageName,
  inMonitoring,
  onCount,
}: {
  projectId: string
  stageName: string
  /** The project is on a monitoring stage now. */
  inMonitoring: boolean
  onCount?: (n: number) => void
}) {
  const { profile } = useAuth()
  const [tasks, setTasks] = useState<MaintenanceTask[] | null>(null)
  const [logs, setLogs] = useState<MaintenanceLog[]>([])
  const [staff, setStaff] = useState<Staff[]>([])
  const [error, setError] = useState<string | null>(null)
  // 'new', a task id being edited, or null.
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [doing, setDoing] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [showFinished, setShowFinished] = useState(false)
  const [sending, setSending] = useState<string | null>(null)
  // Maintenance reserve allocated on the Funding tab (null: none, or funding not set up).
  const [reserve, setReserve] = useState<number | null>(null)

  const load = useCallback(async () => {
    const [t, l] = await Promise.all([
      supabase.from('maintenance_tasks').select(TASK_COLUMNS).eq('project_id', projectId).order('next_due'),
      supabase.from('maintenance_logs').select(LOG_COLUMNS).eq('project_id', projectId).order('done_on', { ascending: false }).order('created_at', { ascending: false }),
    ])
    if (t.error || l.error) setError((t.error ?? l.error)!.message)
    setTasks((t.data ?? []) as unknown as MaintenanceTask[])
    setLogs((l.data ?? []) as MaintenanceLog[])
  }, [projectId])

  useEffect(() => {
    supabase
      .from('funding_allocations')
      .select('amount')
      .eq('project_id', projectId)
      .eq('is_reserve', true)
      .then(({ data, error }) => setReserve(error || !data?.length ? null : data.reduce((a, r) => a + Number(r.amount), 0)))
  }, [projectId])

  useEffect(() => {
    load()
    supabase
      .from('people')
      .select('id, name, email, personal_email')
      .eq('record_type', 'staff')
      .order('name')
      .then(({ data }) => setStaff((data ?? []) as Staff[]))
  }, [load])

  const active = useMemo(() => (tasks ?? []).filter((t) => t.active), [tasks])
  const finished = useMemo(() => (tasks ?? []).filter((t) => !t.active), [tasks])
  useEffect(() => {
    if (tasks) onCount?.(active.length)
  }, [tasks, active.length, onCount])

  const taskById = useMemo(() => new Map((tasks ?? []).map((t) => [t.id, t])), [tasks])
  const lastDone = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of logs) if (!m.has(l.task_id) || l.done_on > m.get(l.task_id)!) m.set(l.task_id, l.done_on)
    return m
  }, [logs])

  const photoUrl = useMaintenancePhotoUrls(logs.flatMap((l) => l.photo_paths))

  function startNew(preset?: { title: string; every_months: number }) {
    const d = emptyDraft()
    if (preset) {
      d.title = preset.title
      d.every_months = String(preset.every_months)
      d.next_due = addMonths(todayIso(), preset.every_months)
    }
    if (staff.length === 1) d.owner_id = staff[0].id
    setDraft(d)
    setEditing('new')
    setDoing(null)
  }

  async function saveTask(e: FormEvent) {
    e.preventDefault()
    if (!draft.title.trim()) return setError('A task needs a name.')
    if (!draft.next_due) return setError('Pick the date it is next due.')
    const row = {
      title: draft.title.trim(),
      details: draft.details.trim() || null,
      every_months: draft.every_months ? Number(draft.every_months) : null,
      next_due: draft.next_due,
      owner_id: draft.owner_id || null,
      est_cost: costOrNull(draft.est_cost),
    }
    setBusy(true)
    setError(null)
    const { error } =
      editing === 'new'
        ? await supabase.from('maintenance_tasks').insert({ ...row, project_id: projectId })
        : await supabase.from('maintenance_tasks').update(row).eq('id', editing!)
    setBusy(false)
    if (error) return setError(error.message)
    setEditing(null)
    load()
  }

  async function deleteTask(t: MaintenanceTask) {
    const n = logs.filter((l) => l.task_id === t.id).length
    if (!window.confirm(`Delete “${t.title}”?${n ? ` Its ${n} logged ${n === 1 ? 'visit goes' : 'visits go'} too.` : ''}`)) return
    setBusy(true)
    const paths = logs.filter((l) => l.task_id === t.id).flatMap((l) => l.photo_paths)
    const { error } = await supabase.from('maintenance_tasks').delete().eq('id', t.id)
    if (!error) await removeMaintenancePhotos(paths)
    setBusy(false)
    if (error) return setError(error.message)
    setEditing(null)
    load()
  }

  async function setActive(t: MaintenanceTask, on: boolean) {
    setBusy(true)
    const patch: Partial<MaintenanceTask> = { active: on }
    if (on && t.next_due < todayIso()) patch.next_due = t.every_months ? addMonths(todayIso(), t.every_months) : todayIso()
    const { error } = await supabase.from('maintenance_tasks').update(patch).eq('id', t.id)
    setBusy(false)
    if (error) return setError(error.message)
    load()
  }

  async function deleteLog(l: MaintenanceLog) {
    if (!window.confirm('Delete this logged visit? The task keeps its current due date.')) return
    const { error } = await supabase.from('maintenance_logs').delete().eq('id', l.id)
    if (error) return setError(error.message)
    await removeMaintenancePhotos(l.photo_paths)
    load()
  }

  async function sendReminder(t: MaintenanceTask) {
    if (!t.owner_id) return setError(`“${t.title}” has no owner, so there's nobody to email. Click Edit to pick one.`)
    setSending(t.id)
    setError(null)
    const { data, error } = await supabase.functions.invoke('maintenance-reminders', { body: { task_id: t.id } })
    setSending(null)
    if (error) {
      // The function's own message, when it sent one.
      let detail = error.message
      try {
        const body = await (error as { context?: Response }).context?.json()
        if (body?.error) detail = body.error
      } catch {
        // keep error.message
      }
      setError(`Couldn't send the reminder: ${detail}`)
    } else {
      const status = (data as { results?: { status: string }[] })?.results?.[0]?.status
      if (status && !status.startsWith('sent')) setError(`Reminder not sent: ${status}`)
    }
    load()
  }

  if (!tasks) return <p className="muted">Loading…</p>

  const upkeep = yearlyUpkeep(active)
  const tenYears = outlook(active, 10)
  const noCost = active.filter((t) => t.est_cost == null).length
  const noOwner = active.filter((t) => !t.owner_id).length

  const taskForm = (
    <form className="mt-form" onSubmit={saveTask}>
      <div className="person-grid">
        <label className="span-all">
          Task
          <input
            value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })}
            placeholder="e.g. Annual site visit, Mow the buffer, Clear the outlet"
            required
            autoFocus
          />
        </label>
        <label>
          How often
          <select
            value={draft.every_months}
            onChange={(e) => setDraft({ ...draft, every_months: e.target.value })}
          >
            {INTERVALS.map((i) => (
              <option key={i.label} value={i.months ?? ''}>
                {i.label}
              </option>
            ))}
            {draft.every_months && !INTERVALS.some((i) => String(i.months) === draft.every_months) && (
              <option value={draft.every_months}>{everyLabel(Number(draft.every_months))}</option>
            )}
          </select>
        </label>
        <label>
          {draft.every_months ? 'Next due' : 'Due'}
          <input type="date" value={draft.next_due} onChange={(e) => setDraft({ ...draft, next_due: e.target.value })} required />
        </label>
        <label>
          Owner (gets the reminder)
          <select value={draft.owner_id} onChange={(e) => setDraft({ ...draft, owner_id: e.target.value })}>
            <option value="">Nobody yet</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {!s.email && !s.personal_email ? ' (no email)' : ''}
              </option>
            ))}
          </select>
        </label>
        <label>
          Estimated cost each time
          <input
            inputMode="decimal"
            value={draft.est_cost}
            onChange={(e) => setDraft({ ...draft, est_cost: e.target.value })}
            placeholder="$"
          />
        </label>
        <label className="span-all">
          Details
          <textarea
            rows={2}
            value={draft.details}
            onChange={(e) => setDraft({ ...draft, details: e.target.value })}
            placeholder="What to check or do, who to call, access notes"
          />
        </label>
      </div>
      {staff.length === 0 && (
        <p className="muted small field-help">
          Owners are staff on the <Link to="/people">People</Link> page. Add staff there to pick one.
        </p>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {editing === 'new' ? 'Add task' : 'Save'}
        </button>
        <button type="button" onClick={() => setEditing(null)} disabled={busy}>
          Cancel
        </button>
        {editing !== 'new' && taskById.get(editing!)?.every_months && (
          <button
            type="button"
            disabled={busy}
            title="Keeps the task and its visit log, but stops reminders"
            onClick={() => {
              setActive(taskById.get(editing!)!, false)
              setEditing(null)
            }}
          >
            Stop repeating
          </button>
        )}
        {editing !== 'new' && taskById.get(editing!) && (
          <button type="button" className="danger" onClick={() => deleteTask(taskById.get(editing!)!)} disabled={busy}>
            Delete task
          </button>
        )}
      </div>
    </form>
  )

  return (
    <div className="mt-tab">
      {!inMonitoring && (
        <p className="mt-banner small">
          This project isn't at a monitoring stage right now ({stageName}). Its tasks below still count and still send
          reminders.
        </p>
      )}
      {error && <p className="error">{error}</p>}

      <section className="mt-summary" aria-label="Upkeep summary">
        <div className="mt-stat">
          <span className="mt-stat-label">Next due</span>
          <span className="mt-stat-value">{active[0] ? niceDate(active[0].next_due) : '—'}</span>
          <span className="muted small">{active[0] ? active[0].title : 'No tasks yet'}</span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Yearly upkeep</span>
          <span className="mt-stat-value">{upkeep ? money(Math.round(upkeep), false) : '—'}</span>
          <span className="muted small">
            {noCost ? `${noCost} ${noCost === 1 ? 'task has' : 'tasks have'} no cost yet` : 'recurring tasks, per year'}
          </span>
        </div>
        <div className="mt-stat">
          <span className="mt-stat-label">Next 10 years</span>
          <span className="mt-stat-value">{tenYears ? money(Math.round(tenYears), false) : '—'}</span>
          <span className="muted small">every visit due by {niceDate(addMonths(todayIso(), 120))}</span>
        </div>
        <div className={`mt-stat${reserve == null ? ' mt-stat-pending' : ''}`}>
          <span className="mt-stat-label">Reserve set aside</span>
          <span className="mt-stat-value">{reserve == null ? '—' : money(Math.round(reserve), false)}</span>
          <span className="muted small">
            {reserve == null ? (
              <>
                None yet. Tick “Maintenance reserve” when adding funding on the{' '}
                <Link to={`/projects/${projectId}?tab=funding`}>Funding tab</Link>.
              </>
            ) : !tenYears ? (
              <Link to={`/projects/${projectId}?tab=funding`}>from the Funding tab</Link>
            ) : reserve >= tenYears ? (
              'covers the next 10 years'
            ) : (
              <span className="warn-text">{money(Math.round(tenYears - reserve), false)} short of the next 10 years</span>
            )}
          </span>
        </div>
      </section>

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Maintenance schedule</h2>
          {editing !== 'new' && (
            <button type="button" className="primary" onClick={() => startNew()}>
              + Add task
            </button>
          )}
        </div>
        <p className="muted small mt-intro">
          Recurring site visits and upkeep. Each task's owner is emailed {REMIND_DAYS} days before it's due. “Mark done”
          logs the visit and moves the next due date forward.
          {noOwner > 0 && ` ${noOwner} ${noOwner === 1 ? 'task has' : 'tasks have'} no owner, so nobody is reminded.`}
        </p>

        {editing === 'new' && taskForm}

        {active.length === 0 && editing !== 'new' && (
          <div className="mt-empty">
            <p>No maintenance tasks yet. Start with one of these, or add your own:</p>
            <div className="pill-row">
              {SUGGESTED_TASKS.map((s) => (
                <button key={s.title} type="button" className="pill" onClick={() => startNew(s)}>
                  + {s.title} <span className="pill-count">{everyLabel(s.every_months).toLowerCase()}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {active.length > 0 && (
          <ul className="mt-list">
            {active.map((t) => (
              <li key={t.id} className={`mt-task mt-${dueState(t)}`}>
                {editing === t.id ? (
                  taskForm
                ) : (
                  <>
                    <div className="mt-task-row">
                      <div className="mt-task-main">
                        <strong>{t.title}</strong>
                        <span className="muted small">
                          {everyLabel(t.every_months)}
                          {t.est_cost != null && ` · ${money(t.est_cost)} each time`}
                          {' · '}
                          {t.owner?.name ?? 'no owner'}
                          {lastDone.get(t.id) && ` · last done ${niceDate(lastDone.get(t.id))}`}
                        </span>
                        {t.details && <span className="small mt-details">{t.details}</span>}
                      </div>
                      <div className="mt-task-due">
                        <span className={`mt-due mt-due-${dueState(t)}`}>{dueText(t)}</span>
                        <span className="muted small">
                          {niceDate(t.next_due)}
                        </span>
                        <span className="muted small mt-reminder">
                          {reminderText(t)}
                          {' · '}
                          <button
                            type="button"
                            className="link-button"
                            disabled={sending === t.id}
                            onClick={() => sendReminder(t)}
                            title={t.owner ? `Email ${t.owner.name} about this task now` : 'Pick an owner first'}
                          >
                            {sending === t.id ? 'Sending…' : 'Send reminder now'}
                          </button>
                        </span>
                      </div>
                      <div className="mt-task-actions">
                        <button
                          type="button"
                          className={doing === t.id ? '' : 'primary'}
                          onClick={() => {
                            setDoing(doing === t.id ? null : t.id)
                            setEditing(null)
                          }}
                        >
                          {doing === t.id ? 'Cancel' : 'Mark done'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDraft(toDraft(t))
                            setEditing(t.id)
                            setDoing(null)
                          }}
                        >
                          Edit
                        </button>
                      </div>
                    </div>
                    {doing === t.id && (
                      <DoneForm
                        task={t}
                        projectId={projectId}
                        onCancel={() => setDoing(null)}
                        onDone={() => {
                          setDoing(null)
                          load()
                        }}
                      />
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {finished.length > 0 && (
          <div className="mt-finished">
            <button type="button" className="link-button small muted" onClick={() => setShowFinished(!showFinished)}>
              {showFinished ? 'Hide' : 'Show'} {finished.length} finished or stopped {finished.length === 1 ? 'task' : 'tasks'}
            </button>
            {showFinished && (
              <ul className="mt-list">
                {finished.map((t) => (
                  <li key={t.id} className="mt-task mt-done">
                    <div className="mt-task-row">
                      <div className="mt-task-main">
                        <strong>{t.title}</strong>
                        <span className="muted small">
                          {everyLabel(t.every_months)}
                          {lastDone.get(t.id) ? ` · done ${niceDate(lastDone.get(t.id))}` : ' · stopped'}
                        </span>
                      </div>
                      <div className="mt-task-actions">
                        <button type="button" disabled={busy} onClick={() => setActive(t, true)}>
                          {t.every_months ? 'Restart' : 'Reopen'}
                        </button>
                        <button type="button" disabled={busy} onClick={() => deleteTask(t)}>
                          Delete
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="card mt-card">
        <div className="mt-head">
          <h2 className="card-title">Visit log</h2>
          <span className="muted small">
            {logs.length} {logs.length === 1 ? 'visit' : 'visits'}
            {logs.some((l) => l.cost != null) &&
              ` · ${money(logs.reduce((s, l) => s + (l.cost ?? 0), 0))} spent`}
          </span>
        </div>
        {logs.length === 0 ? (
          <p className="muted small">Nothing logged yet. Use “Mark done” on a task after a visit.</p>
        ) : (
          <ul className="mt-log">
            {logs.map((l) => (
              <li key={l.id}>
                <div className="mt-log-head">
                  <strong>{taskById.get(l.task_id)?.title ?? 'Task'}</strong>
                  <span className="muted small">
                    {niceDate(l.done_on)}
                    {l.was_due && l.was_due !== l.done_on && ` (was due ${niceDate(l.was_due)})`}
                    {l.cost != null && ` · ${money(l.cost)}`}
                    {l.author_name && ` · ${l.author_name}`}
                  </span>
                  {l.author_id === profile?.id && (
                    <button type="button" className="icon-button small-x" onClick={() => deleteLog(l)} aria-label="Delete this visit" title="Delete">
                      ×
                    </button>
                  )}
                </div>
                {l.notes && <p className="mt-log-notes">{l.notes}</p>}
                {l.photo_paths.length > 0 && (
                  <div className="mt-photos">
                    {l.photo_paths.map((p) => {
                      const url = photoUrl(p)
                      return url ? (
                        <a key={p} href={url} target="_blank" rel="noreferrer">
                          <img src={url} alt="" loading="lazy" />
                        </a>
                      ) : (
                        <span key={p} className="mt-photo-wait" />
                      )
                    })}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

/** Where the task's reminder email stands for its current due date. */
function reminderText(t: MaintenanceTask): string {
  if (t.reminded_for === t.next_due && t.reminder_status) {
    const s = t.reminder_status
    return s.startsWith('sent') ? `Reminder ${s}` : s === 'sending' ? 'Reminder sending' : `Reminder not sent: ${s}`
  }
  if (!t.owner_id) return 'No owner, so no reminder'
  return daysUntil(t.next_due) <= REMIND_DAYS ? 'Reminder goes out at the next 8 AM run' : `Reminder ${REMIND_DAYS} days before`
}

/** "Mark done": date, notes, actual cost and photos for one visit. */
function DoneForm({
  task,
  projectId,
  onCancel,
  onDone,
}: {
  task: MaintenanceTask
  projectId: string
  onCancel: () => void
  onDone: () => void
}) {
  const [doneOn, setDoneOn] = useState(todayIso())
  const [notes, setNotes] = useState('')
  const [cost, setCost] = useState(task.est_cost?.toString() ?? '')
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const next = task.every_months ? addMonths(doneOn || todayIso(), task.every_months) : null
  const nextDue = next && next < task.next_due ? task.next_due : next

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!doneOn) return setError('Pick the date it was done.')
    setBusy(true)
    setError(null)
    let paths: string[] = []
    try {
      paths = await uploadMaintenancePhotos(projectId, task.id, files)
    } catch (err) {
      setBusy(false)
      return setError(err instanceof Error ? err.message : String(err))
    }
    const { error } = await supabase.from('maintenance_logs').insert({
      task_id: task.id,
      project_id: projectId,
      done_on: doneOn,
      notes: notes.trim() || null,
      cost: costOrNull(cost),
      photo_paths: paths,
    })
    setBusy(false)
    if (error) {
      await removeMaintenancePhotos(paths)
      return setError(error.message)
    }
    onDone()
  }

  return (
    <form className="mt-form mt-done-form" onSubmit={submit}>
      <div className="person-grid">
        <label>
          Done on
          <input type="date" value={doneOn} max={todayIso()} onChange={(e) => setDoneOn(e.target.value)} required />
        </label>
        <label>
          Actual cost
          <input inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="$" />
        </label>
        <label className="span-all">
          Notes
          <textarea
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="What you saw, what was done, anything to fix next time"
            autoFocus
          />
        </label>
        <label className="span-all">
          Photos
          <input type="file" accept="image/*" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
        </label>
      </div>
      <div className="form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Log visit'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </button>
        <span className="muted small">
          {nextDue ? `Next due ${niceDate(nextDue)}.` : 'This one-time task will be marked finished.'}
        </span>
      </div>
      {error && <p className="error small">{error}</p>}
    </form>
  )
}
