// maintenance-reminders: emails each maintenance task's owner before it's due.
//
// Run once a day by pg_cron (see docs/maintenance-reminders.md). For every
// active task due within REMIND_DAYS (30) days, or already overdue, that
// hasn't had a reminder for its current due date, it claims the task
// atomically (maintenance_tasks.reminded_for = next_due, so it never sends
// twice) and emails the owner through SendGrid. When the task is done its due
// date moves forward and the next reminder goes out 30 days before that.
// Changing a task's due date or owner also earns a fresh reminder.
//
// reminder_status records: sent / no owner / no email / deceased /
// no communication / SendGrid <code>.
//
// Auth: deployed with --no-verify-jwt; the caller must send the header
// x-cron-secret matching the CRON_SECRET secret (pg_cron reads it from Vault).
//
// Secrets: SENDGRID_API_KEY (shared with notify-signup), CRON_SECRET,
// NOTES_FROM (optional, default no-reply@watershedfoundation.org),
// NOTIFY_FROM_NAME (optional), SITE_URL. SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from 'npm:@supabase/supabase-js@2'

const REMIND_DAYS = 30

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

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

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const secret = Deno.env.get('CRON_SECRET')
  if (!secret || req.headers.get('x-cron-secret') !== secret) return json({ error: 'forbidden' }, 403)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const today = new Date()
  const horizon = isoDay(new Date(today.getTime() + REMIND_DAYS * 86_400_000))

  const { data, error } = await admin
    .from('maintenance_tasks')
    .select(
      'id, project_id, title, details, every_months, next_due, est_cost, reminded_for, owner:people(name, email, personal_email, deceased, no_communication), projects(name)',
    )
    .eq('active', true)
    .lte('next_due', horizon)
  if (error) return json({ error: error.message }, 500)

  const key = Deno.env.get('SENDGRID_API_KEY')
  const from = Deno.env.get('NOTES_FROM') || 'no-reply@watershedfoundation.org'
  const siteUrl = (Deno.env.get('SITE_URL') ?? 'https://twf.ecologik.net').replace(/\/$/, '')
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

    const person = task.owner
    const to = person?.email || person?.personal_email || null
    let status: string
    if (!person) status = 'no owner'
    else if (person.deceased) status = 'deceased'
    else if (person.no_communication) status = 'no communication'
    else if (!to) status = 'no email'
    else if (!key) status = 'email not set up (SENDGRID_API_KEY)'
    else {
      const project = task.projects?.name ?? 'A project'
      const overdue = task.next_due < isoDay(today)
      const when = overdue ? `was due ${nice(task.next_due)}` : `is due ${nice(task.next_due)}`
      const link = `${siteUrl}/projects/${task.project_id}?tab=monitoring`
      const subject = `${project}: ${task.title} ${overdue ? 'is overdue' : `due ${nice(task.next_due)}`}`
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
      status = res.ok ? 'sent' : `SendGrid ${res.status}`
      if (!res.ok) console.error(await res.text())
    }
    await admin.from('maintenance_tasks').update({ reminder_status: status }).eq('id', task.id)
    results.push({ task_id: task.id, status })
  }

  return json({ checked: data?.length ?? 0, results })
})
