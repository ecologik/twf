# Maintenance reminders (daily email)

Projects at a Monitoring stage have a Monitoring tab with recurring maintenance
tasks. Each task's owner (a staff person on /people) is emailed once, 30 days
before the task is due (or straight away if it's already closer than that or
overdue). The email comes from the `maintenance-reminders` Edge Function,
which a `pg_cron` job in the database calls once a day.

## One-time setup

1. **Run the migration** `supabase/migrations/20261209020000_maintenance.sql`
   in the Supabase SQL Editor (if not done already).

2. **Make a secret** so only the cron job can call the function. In the SQL
   Editor:

   ```sql
   select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'maintenance_cron_secret');
   select decrypted_secret from vault.decrypted_secrets where name = 'maintenance_cron_secret';
   ```

   Copy the value the second line shows.

3. **Give the function the same secret and deploy it** (PowerShell, in
   `twf-dash`):

   ```powershell
   npx -y supabase secrets set CRON_SECRET=<the value you copied>
   npx -y supabase functions deploy maintenance-reminders --no-verify-jwt
   ```

   It reuses `SENDGRID_API_KEY`, `NOTES_FROM` and `SITE_URL`, which are
   already set for `notify-tags`.

4. **Schedule it.** In the SQL Editor (Database → Extensions: `pg_cron` and
   `pg_net` must be on; the first two lines turn them on):

   ```sql
   create extension if not exists pg_cron;
   create extension if not exists pg_net;

   select cron.schedule(
     'maintenance-reminders',
     '0 13 * * *',  -- every day at 13:00 UTC (8 AM Eastern in winter, 9 AM in summer)
     $$
     select net.http_post(
       url := 'https://jhowpquqdmdjwviqnjll.supabase.co/functions/v1/maintenance-reminders',
       headers := jsonb_build_object(
         'Content-Type', 'application/json',
         'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'maintenance_cron_secret')
       ),
       body := '{}'::jsonb
     );
     $$
   );
   ```

   The job shows up in the dashboard under Integrations → Cron, where you can
   also pause it or see its runs.

## Checking it

- Run it now: `select cron.schedule(...)` doesn't run it immediately, so
  paste just the `select net.http_post(...)` part into the SQL Editor.
- `select * from net._http_response order by created desc limit 5;` shows
  the function's answer (`{"checked": n, "results": [...]}`).
- Each task row records `reminded_for` (the due date the email was for) and
  `reminder_status` (`sent`, `no owner`, `no email`, `deceased`,
  `no communication`, or a SendGrid error). The Monitoring tab shows
  "reminder sent" under the due date.

## Rules

- One email per task per due date. Marking the task done (which moves the due
  date forward), or changing its due date or owner, earns a fresh reminder.
- Tasks without an owner, and owners marked Deceased or No communication, are
  never emailed.
- To stop the emails: `select cron.unschedule('maintenance-reminders');`

## Send one now (test)

Each task on the Monitoring tab has **Send reminder now** under its due date.
It emails that task's owner straight away, whatever the date, and shows the
result in the same spot ("Reminder sent to …", or why it wasn't sent). It
uses the same function, so it also proves the function is deployed and
SendGrid works. The daily job is a separate thing: check it with the
queries below.

## When an email didn't come

Under each task's due date the Monitoring tab says where its reminder
stands. "Reminder goes out at the next 8 AM run" means the daily job hasn't
picked it up yet: a task added or edited after that morning's run waits for
the next one. Otherwise, in the SQL Editor:

```sql
-- 1. Is the job scheduled?
select jobid, jobname, schedule, active from cron.job;

-- 2. Did it run, and did the call go out?
select status, return_message, start_time
from cron.job_run_details order by start_time desc limit 5;

-- 3. What did the function answer? 403 = CRON_SECRET doesn't match the
--    Vault secret; 404 = the function isn't deployed.
select created, status_code, content from net._http_response order by created desc limit 5;

-- 4. The task: who owns it, their emails, and what the last try recorded.
select t.title, t.next_due, t.reminded_for, t.reminder_status,
       p.name, p.record_type, p.email, p.personal_email
from public.maintenance_tasks t left join public.people p on p.id = t.owner_id
where t.active order by t.next_due;
```

A "SendGrid 403" status usually means the from address
(`NOTES_FROM`, default no-reply@watershedfoundation.org) isn't on a verified
SendGrid domain or sender. "sent to …" means SendGrid took it: check spam,
and SendGrid's Activity feed.
