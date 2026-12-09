-- Monitoring stage and maintenance tasks.
--
-- Some programs end at "Closed out"; others have a Monitoring (maintenance)
-- stage after it, where a project is finished but still needs a site visit
-- or some upkeep every year or few years.
--
--   * stages.is_monitoring marks such a stage. A monitoring stage always
--     counts as closed out too (is_closed must be true), so reports, counts
--     and "open projects" treat those projects as closed.
--   * A project on a monitoring stage gets a Monitoring tab: recurring
--     maintenance_tasks (what, how often, next due date, owner, estimated
--     cost). Marking one done adds a maintenance_logs row (date, notes, cost,
--     photos) and a trigger moves the task's next due date forward.
--   * The maintenance-reminders Edge Function (run daily by pg_cron, see
--     docs/maintenance-reminders.md) emails each task's owner once, 30 days
--     before it's due (or as soon as it's found, if it's already closer).
--
-- The reserve (money set aside for upkeep) comes with the Funding section.
--
-- Admin only, like projects.

-- 1. Stages: the Monitoring flag ------------------------------------------

alter table public.stages
  add column is_monitoring boolean not null default false;

comment on column public.stages.is_monitoring is
  'Monitoring/maintenance stage: counts as closed out and opens the project''s Monitoring tab.';

-- Existing stages called "Monitoring" become monitoring stages (and closed out).
update public.stages
set is_monitoring = true, is_closed = true
where lower(btrim(name)) in ('monitoring', 'maintenance', 'monitoring & maintenance', 'maintenance & monitoring');

alter table public.stages
  add constraint stages_monitoring_is_closed check (not is_monitoring or is_closed);

grant update (is_monitoring) on public.stages to authenticated;

-- When a project moves to another list, a monitoring project prefers a
-- monitoring stage, and a closed-out one a closed (not monitoring) stage.
-- Otherwise the same as before (same name, else closed, else same step).
create or replace function public.fit_stage(p_from uuid, p_program uuid, p_exclude uuid default null)
returns uuid
language plpgsql
volatile -- sees rows deleted earlier in the same statement
security invoker
set search_path = ''
as $$
declare
  list uuid := public.stage_list_of(p_program, p_exclude);
  from_name text;
  from_list uuid;
  from_closed boolean;
  from_monitoring boolean;
  from_pos integer;
  n integer;
  result uuid;
begin
  -- Already on a stage of its list.
  if p_from is not null and p_from is distinct from p_exclude and exists (
    select 1 from public.stages s where s.id = p_from and s.program_id is not distinct from list
  ) then
    return p_from;
  end if;

  select s.name, s.program_id, s.is_closed, s.is_monitoring
    into from_name, from_list, from_closed, from_monitoring
  from public.stages s where s.id = p_from;
  if found then
    -- Same name in the new list.
    select s.id into result
    from public.stages s
    where s.program_id is not distinct from list
      and s.id is distinct from p_exclude
      and lower(btrim(s.name)) = lower(btrim(from_name))
    limit 1;
    if result is not null then
      return result;
    end if;

    -- A closed-out project stays closed out (a monitoring one stays in monitoring if it can).
    if from_closed and p_from is distinct from p_exclude then
      select s.id into result
      from public.stages s
      where s.program_id is not distinct from list and s.id is distinct from p_exclude and s.is_closed
      order by (s.is_monitoring = from_monitoring) desc, s.sort_order, s.id
      limit 1;
      if result is not null then
        return result;
      end if;
    end if;

    -- Same step (0-based) in the new list; a deleted stage's projects go back one.
    select count(*) into from_pos
    from public.stages s, public.stages f
    where f.id = p_from
      and s.program_id is not distinct from from_list
      and (s.sort_order, s.id) < (f.sort_order, f.id);
    if p_from = p_exclude then
      from_pos := greatest(from_pos - 1, 0);
    end if;
    -- (an open project only lands on an open stage, if the list has any)
    select count(*) into n
    from public.stages s
    where s.program_id is not distinct from list and s.id is distinct from p_exclude
      and (from_closed or not s.is_closed);
    select s.id into result
    from public.stages s
    where s.program_id is not distinct from list and s.id is distinct from p_exclude
      and (from_closed or not s.is_closed)
    order by s.sort_order, s.id
    offset least(from_pos, greatest(n - 1, 0))
    limit 1;
    if result is not null then
      return result;
    end if;
  end if;

  -- Otherwise the first stage of the list.
  select s.id into result
  from public.stages s
  where s.program_id is not distinct from list and s.id is distinct from p_exclude
  order by s.sort_order, s.id
  limit 1;
  return result;
end;
$$;

-- 2. Maintenance tasks ----------------------------------------------------

create table public.maintenance_tasks (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete cascade,
  title            text not null check (length(btrim(title)) > 0 and length(title) <= 200),
  details          text check (length(details) <= 5000),
  -- How often, in months (12 = yearly, 36 = every 3 years). Null = once.
  every_months     integer check (every_months between 1 and 240),
  next_due         date not null,
  -- Staff member who gets the reminder email.
  owner_id         uuid references public.people (id) on delete set null,
  est_cost         numeric(12, 2) check (est_cost >= 0),
  -- False once a one-time task is done (or a recurring one is stopped).
  active           boolean not null default true,
  -- The next_due date the reminder email went out for, and how it went.
  reminded_for     date,
  reminder_status  text,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now()
);

comment on table public.maintenance_tasks is
  'Recurring upkeep on a project in a Monitoring stage. every_months null = one-time. reminded_for = next_due the 30-day email was sent for.';

create index maintenance_tasks_project on public.maintenance_tasks (project_id);
create index maintenance_tasks_due on public.maintenance_tasks (next_due) where active;

alter table public.maintenance_tasks enable row level security;

create policy "maintenance_tasks: admins read"
  on public.maintenance_tasks for select to authenticated
  using (public.is_admin());

create policy "maintenance_tasks: admins insert"
  on public.maintenance_tasks for insert to authenticated
  with check (public.is_admin());

create policy "maintenance_tasks: admins update"
  on public.maintenance_tasks for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "maintenance_tasks: admins delete"
  on public.maintenance_tasks for delete to authenticated
  using (public.is_admin());

revoke all on public.maintenance_tasks from anon, authenticated;
grant select, delete on public.maintenance_tasks to authenticated;
grant insert (project_id, title, details, every_months, next_due, owner_id, est_cost)
  on public.maintenance_tasks to authenticated;
grant update (title, details, every_months, next_due, owner_id, est_cost, active)
  on public.maintenance_tasks to authenticated;

-- A changed due date (or owner) earns a fresh reminder.
create or replace function public.maintenance_tasks_reset_reminder()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.next_due is distinct from old.next_due or new.owner_id is distinct from old.owner_id then
    new.reminded_for := null;
    new.reminder_status := null;
  end if;
  return new;
end;
$$;

create trigger maintenance_tasks_reset_reminder
  before update on public.maintenance_tasks
  for each row execute function public.maintenance_tasks_reset_reminder();

-- 3. Done log -------------------------------------------------------------

create table public.maintenance_logs (
  id           uuid primary key default gen_random_uuid(),
  task_id      uuid not null references public.maintenance_tasks (id) on delete cascade,
  project_id   uuid not null references public.projects (id) on delete cascade,
  done_on      date not null default current_date,
  notes        text check (length(notes) <= 10000),
  cost         numeric(12, 2) check (cost >= 0),
  -- Object paths in the maintenance-photos bucket.
  photo_paths  text[] not null default '{}',
  -- The due date this visit was for (set by trigger).
  was_due      date,
  author_id    uuid references public.profiles (id) on delete set null default auth.uid(),
  author_name  text,
  created_at   timestamptz not null default now()
);

comment on table public.maintenance_logs is
  'Each time a maintenance task was done: date, notes, actual cost, photos. Inserting one moves the task''s next_due forward.';

create index maintenance_logs_task on public.maintenance_logs (task_id, done_on desc);
create index maintenance_logs_project on public.maintenance_logs (project_id, done_on desc);

-- Author, project and was_due come from the session and the task.
create or replace function public.maintenance_logs_before_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.author_id := auth.uid();
  new.author_name := coalesce(
    (select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid()),
    new.author_name
  );
  select t.project_id, t.next_due into new.project_id, new.was_due
  from public.maintenance_tasks t where t.id = new.task_id;
  new.created_at := now();
  return new;
end;
$$;

create trigger maintenance_logs_before_insert
  before insert on public.maintenance_logs
  for each row execute function public.maintenance_logs_before_insert();

-- Done: a recurring task is next due one interval after the day it was done
-- (never earlier than it already was, so an old visit logged late doesn't pull
-- the schedule back); a one-time task is finished.
create or replace function public.maintenance_logs_after_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.maintenance_tasks t
  set next_due = case
        when t.every_months is null then t.next_due
        else greatest(t.next_due, (new.done_on + make_interval(months => t.every_months))::date)
      end,
      active = t.active and t.every_months is not null
  where t.id = new.task_id;
  return null;
end;
$$;

create trigger maintenance_logs_after_insert
  after insert on public.maintenance_logs
  for each row execute function public.maintenance_logs_after_insert();

alter table public.maintenance_logs enable row level security;

create policy "maintenance_logs: admins read"
  on public.maintenance_logs for select to authenticated
  using (public.is_admin());

create policy "maintenance_logs: admins insert"
  on public.maintenance_logs for insert to authenticated
  with check (public.is_admin());

create policy "maintenance_logs: admins update"
  on public.maintenance_logs for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "maintenance_logs: authors delete"
  on public.maintenance_logs for delete to authenticated
  using (public.is_admin() and author_id = auth.uid());

revoke all on public.maintenance_logs from anon, authenticated;
grant select, delete on public.maintenance_logs to authenticated;
grant insert (task_id, project_id, done_on, notes, cost, photo_paths) on public.maintenance_logs to authenticated;
grant update (notes, cost, photo_paths) on public.maintenance_logs to authenticated;

-- 4. Photos ---------------------------------------------------------------
-- The browser shrinks each photo (at most 1600px, JPEG) and uploads it to
-- <project id>/<task id>/<time>-<n>.jpg. Admins only, signed URLs.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('maintenance-photos', 'maintenance-photos', false, 10485760, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "maintenance-photos: admins read"
  on storage.objects for select to authenticated
  using (bucket_id = 'maintenance-photos' and public.is_admin());

create policy "maintenance-photos: admins upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'maintenance-photos' and public.is_admin());

create policy "maintenance-photos: admins delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'maintenance-photos' and public.is_admin());
