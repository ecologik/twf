// notify-tags: emails the people tagged in a project note.
//
// The Notes tab calls it with { note_id } right after posting a note. Admins
// only (JWT checks on; the caller must pass public.is_admin()). Each tag is
// claimed atomically (project_note_tags.emailed_at), so calling it twice never
// sends twice. Tagged people with no email address get email_status 'no email';
// people marked Deceased or No communication on their People record are never
// emailed (email_status 'deceased' / 'no communication').
//
// Staff get a link to the project's notes; everyone else (landowners,
// farmers, contractors) can't sign in, so they get the note text only. Replies
// go to the note's author.
//
// Only runs when the author ticks "Email the tagged people" on the composer;
// otherwise tags are saved with no email.
//
// Subject: "<Project name> Note". From: NOTES_FROM (default
// no-reply@watershedfoundation.org, on TWF's SendGrid-authenticated domain).
// Reply-To: the signed-in user who posted the note.
//
// Secrets: SENDGRID_API_KEY (shared with notify-signup), NOTES_FROM
// (optional), NOTIFY_FROM_NAME (optional), SITE_URL. SUPABASE_URL, SUPABASE_ANON_KEY and
// SUPABASE_SERVICE_ROLE_KEY are provided automatically.

import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** "@[Marcus Reyes](uuid)" -> "@Marcus Reyes" */
const plainBody = (body: string) => body.replace(/@\[([^\]]+)\]\([0-9a-f-]{36}\)/gi, '@$1')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const userClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: isAdmin, error: roleError } = await userClient.rpc('is_admin')
  if (roleError || !isAdmin) return json({ error: 'Admins only' }, 403)
  const { data: caller } = await userClient.auth.getUser()

  let noteId: string | undefined
  try {
    noteId = (await req.json())?.note_id
  } catch {
    return json({ error: 'bad body' }, 400)
  }
  if (!noteId || !/^[0-9a-f-]{36}$/i.test(noteId)) return json({ error: 'note_id required' }, 400)

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })

  const { data: note, error: noteError } = await admin
    .from('project_notes')
    .select('id, project_id, body, author_id, author_name, projects(name)')
    .eq('id', noteId)
    .maybeSingle()
  if (noteError) return json({ error: noteError.message }, 500)
  if (!note) return json({ error: 'no such note' }, 404)

  // Claim every tag on this note that hasn't been emailed yet.
  const { data: claimed, error: claimError } = await admin
    .from('project_note_tags')
    .update({ emailed_at: new Date().toISOString() })
    .eq('note_id', noteId)
    .is('emailed_at', null)
    .select('person_id, people(name, email, personal_email, record_type, deceased, no_communication)')
  if (claimError) return json({ error: claimError.message }, 500)
  if (!claimed?.length) return json({ results: [] })

  const from = Deno.env.get('NOTES_FROM') || 'no-reply@watershedfoundation.org'
  const key = Deno.env.get('SENDGRID_API_KEY')
  const siteUrl = (Deno.env.get('SITE_URL') ?? 'https://twf.ecologik.net').replace(/\/$/, '')
  const projectName = (note.projects as { name?: string } | null)?.name ?? 'a project'
  const author = note.author_name ?? 'Someone'

  // Replies go to whoever is signed in and sending (the note's author).
  let replyTo: string | null = caller?.user?.email ?? null
  if (!replyTo && note.author_id) {
    const { data: p } = await admin.from('profiles').select('email').eq('id', note.author_id).maybeSingle()
    replyTo = p?.email ?? null
  }

  const text = plainBody(note.body)
  const results: { person_id: string; status: string }[] = []

  for (const tag of claimed) {
    const person = tag.people as {
      name: string
      email: string | null
      personal_email: string | null
      record_type: string
      deceased: boolean | null
      no_communication: boolean | null
    } | null
    // Work email first, else personal.
    const to = person?.email || person?.personal_email || null
    let status: string
    if (person?.deceased) status = 'deceased'
    else if (person?.no_communication) status = 'no communication'
    else if (!person || !to) status = 'no email'
    else if (!key) status = 'email not set up (SENDGRID_API_KEY)'
    else {
      const link = person.record_type === 'staff' ? `${siteUrl}/projects/${note.project_id}?tab=notes` : null
      const subject = `${projectName} Note`
      const plain =
        `${author} tagged you in a note on ${projectName}:\n\n${text}\n\n` +
        (link ? `Open the project: ${link}\n\n` : '') +
        `Reply to this email to answer ${author}.\n— The Watershed Foundation`
      const html =
        `<p><strong>${escapeHtml(author)}</strong> tagged you in a note on <strong>${escapeHtml(projectName)}</strong>:</p>` +
        `<blockquote style="margin:0 0 1em;padding:0.5em 1em;border-left:3px solid #56724a;white-space:pre-wrap">${escapeHtml(text)}</blockquote>` +
        (link ? `<p><a href="${link}">Open the project</a></p>` : '') +
        `<p style="color:#666">Reply to this email to answer ${escapeHtml(author)}.<br>The Watershed Foundation</p>`

      const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: to, name: person.name }] }],
          from: { email: from, name: Deno.env.get('NOTIFY_FROM_NAME') ?? 'TWF Dashboard' },
          ...(replyTo ? { reply_to: { email: replyTo, name: author } } : {}),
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
    await admin
      .from('project_note_tags')
      .update({ email_status: status })
      .eq('note_id', noteId)
      .eq('person_id', tag.person_id)
    results.push({ person_id: tag.person_id, status })
  }

  return json({ results })
})
