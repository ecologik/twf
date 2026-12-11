// maintenance-reminders: emails each maintenance task's owner before it's due.
//
// Run once a day by pg_cron (see docs/maintenance-reminders.md). For every
// active task due within REMIND_DAYS (30) days, or already overdue, that
// hasn't had a reminder for its current due date, it claims the task
// atomically (maintenance_tasks.reminded_for = next_due, so it never sends
// twice) and emails the owner through SendGrid. When the task is done its due
// date moves forward and the next reminder goes out 30 days before that.
// Changing a task's due date or owner also earns a fresh reminder. A task
// added (or edited) after the day's run gets its email on the next run.
//
// reminder_status records: sent to <address> / no owner / no email /
// deceased / no communication / SendGrid <code>: <reason>.
//
// Auth: deployed with --no-verify-jwt. Two ways in:
//   * the daily job: header x-cron-secret matching the CRON_SECRET secret
//     (pg_cron reads it from Vault);
//   * "Send reminder now" on the Monitoring tab: a signed-in admin's JWT and
//     { task_id }. That sends one task's reminder straight away, even if one
//     already went out, and records the result the same way.
//
// Secrets: SENDGRID_API_KEY (shared with notify-signup), CRON_SECRET,
// NOTES_FROM (optional, default no-reply@watershedfoundation.org),
// NOTIFY_FROM_NAME (optional), SITE_URL. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

const REMIND_DAYS = 30

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

const isoDay = (d: Date) => d.toISOString().slice(0, 10)

const nice = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

function every(months: number | null) {
  if (months == null) return 'one time'
  if (months === 12) return 'every year'
  if (months % 12 === 0) return `every ${months / 12} years`
  return months === 1 ? 'every month' : `every ${months} months`
}

type Person = {
  name: string
  email: string | null
  personal_email: string | null
  deceased: boolean | null
  no_communication: boolean | null
}

type Task = {
  id: string
  project_id: string
  title: string
  details: string | null
  every_months: number | null
  next_due: string
  est_cost: number | null
  reminded_for: string | null
  owner: Person | null
  projects: { name: string } | null
}

const TASK_SELECT =
  'id, project_id, title, details, every_months, next_due, est_cost, reminded_for, owner:people(name, email, personal_email, deceased, no_communication), projects(name)'

/** Emails one task's owner. Returns the status to record. */
async function send(task: Task, today: Date): Promise<string> {
  const key = Deno.env.get('SENDGRID_API_KEY')
  const from = Deno.env.get('NOTES_FROM') || 'no-reply@watershedfoundation.org'
  const siteUrl = (Deno.env.get('SITE_URL') ?? 'https://twf.ecologik.net').replace(/\/$/, '')
  const person = task.owner
  const to = person?.email || person?.personal_email || null
  if (!person) return 'no owner'
  if (person.deceased) return 'deceased'
  if (person.no_communication) return 'no communication'
  if (!to) return 'no email'
  if (!key) return 'email not set up (SENDGRID_API_KEY)'

  const project = task.projects?.name ?? 'A project'
  const todayIso = isoDay(today)
  const overdue = task.next_due < todayIso
  const dueToday = task.next_due === todayIso
  const when = overdue ? `was due ${nice(task.next_due)}` : dueToday ? 'is due today' : `is due ${nice(task.next_due)}`
  const link = `${siteUrl}/projects/${task.project_id}?tab=monitoring`
  const subject = `${project}: ${task.title} ${overdue ? 'is overdue' : dueToday ? 'is due today' : `due ${nice(task.next_due)}`}`
  const cost = task.est_cost != null ? `Estimated cost: $${Number(task.est_cost).toLocaleString('en-US')}\n` : ''
  const plain =
    `${task.title} on ${project} ${when} (${every(task.every_months)}).\n\n` +
    (task.details ? `${task.details}\n\n` : '') +
    cost +
    `When it's done, open the project's Monitoring tab and click Mark done to log the visit:\n${link}\n\n` +
    `You're getting this because you're the task's owner.\n— TWF Dashboard`
  const html =
    `<p><strong>${escapeHtml(task.title)}</strong> on <strong>${escapeHtml(project)}</strong> ${escapeHtml(when)} ` +
    `(${escapeHtml(every(task.every_months))}).</p>` +
    (task.details
      ? `<blockquote style="margin:0 0 1em;padding:0.5em 1em;border-left:3px solid #56724a;white-space:pre-wrap">${escapeHtml(task.details)}</blockquote>`
      : '') +
    (cost ? `<p>${escapeHtml(cost.trim())}</p>` : '') +
    `<p>When it's done, open the project's Monitoring tab and click <em>Mark done</em> to log the visit.</p>` +
    `<p><a href="${link}">Open ${escapeHtml(project)}</a></p>` +
    `<p style="color:#666">You're getting this because you're the task's owner.<br>TWF Dashboard</p>`

  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to, name: person.name }] }],
      from: { email: from, name: Deno.env.get('NOTIFY_FROM_NAME') ?? 'TWF Dashboard' },
      subject,
      content: [
        { type: 'text/plain', value: plain },
        { type: 'text/html', value: html },
      ],
      tracking_settings: { click_tracking: { enable: false, enable_text: false } },
    }),
  })
  if (!res.ok) {
    const body = await res.text()
    console.error(body)
    // SendGrid says why (e.g. "The from address does not match a verified Sender Identity").
    let reason = ''
    try {
      reason = JSON.parse(body)?.errors?.[0]?.message ?? ''
    } catch {
      reason = body.slice(0, 120)
    }
    return `SendGrid ${res.status}${reason ? `: ${reason}` : ''}`.slice(0, 200)
  }
  return `sent to ${to}`
}

/** "Send reminder now": one task, sent even if a reminder already went out. */
async function sendNow(admin: SupabaseClient, taskId: string) {
  const { data, error } = await admin.from('maintenance_tasks').select(TASK_SELECT).eq('id', taskId).maybeSingle()
  if (error) return json({ error: error.message }, 500)
  if (!data) return json({ error: 'no such task' }, 404)
  const task = data as unknown as Task
  const status = await send(task, new Date())
  await admin.from('maintenance_tasks').update({ reminded_for: task.next_due, reminder_status: status }).eq('id', task.id)
  return json({ results: [{ task_id: task.id, status }] })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const secret = Deno.env.get('CRON_SECRET')
  const fromCron = !!secret && req.headers.get('x-cron-secret') === secret
  if (!fromCron) {
    // A signed-in admin pressing "Send reminder now".
    const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: { persistSession: false },
    })
    const { data: isAdmin, error: roleError } = await userClient.rpc('is_admin')
    if (roleError || !isAdmin) return json({ error: 'forbidden' }, 403)
    let taskId: string | undefined
    try {
      taskId = (await req.json())?.task_id
    } catch {
      return json({ error: 'bad body' }, 400)
    }
    if (!taskId || !/^[0-9a-f-]{36}$/i.test(taskId)) return json({ error: 'task_id required' }, 400)
    return sendNow(admin, taskId)
  }

  const today = new Date()
  const horizon = isoDay(new Date(today.getTime() + REMIND_DAYS * 86_400_000))

  const { data, error } = await admin
    .from('maintenance_tasks')
    .select(TASK_SELECT)
    .eq('active', true)
    .lte('next_due', horizon)
  if (error) return json({ error: error.message }, 500)

  const results: { task_id: string; status: string }[] = []

  for (const task of (data ?? []) as unknown as Task[]) {
    if (task.reminded_for === task.next_due) continue

    // Claim it: only one run sends for this due date.
    const { data: claimed } = await admin
      .from('maintenance_tasks')
      .update({ reminded_for: task.next_due, reminder_status: 'sending' })
      .eq('id', task.id)
      .eq('next_due', task.next_due)
      .or(`reminded_for.is.null,reminded_for.neq.${task.next_due}`)
      .select('id')
    if (!claimed?.length) continue

    const status = await send(task, today)
    await admin.from('maintenance_tasks').update({ reminder_status: status }).eq('id', task.id)
    results.push({ task_id: task.id, status })
  }

  return json({ checked: data?.length ?? 0, results })
})
