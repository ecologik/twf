-- People: reasons on Activity log entries (why we spoke: Volunteer, Potential
-- project, Donor, ...).
--
-- activity_reasons: the list staff pick from. Admins add, rename, reorder and
-- delete reasons (in the Activity log itself and at /admin/reasons).
--
-- person_activity_reasons: which reasons an entry has (any number). Any admin
-- can add or take off a reason on any entry, so old entries can be tagged
-- later. Deleting a reason takes it off every entry.
--
-- The People page filters people by reason: anyone with at least one entry
-- carrying it ("everyone who has shown interest in volunteering").
--
-- Admin only, like person_activities.

create table public.activity_reasons (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0 and length(name) <= 60),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

comment on table public.activity_reasons is 'Why staff spoke with a person (Activity log reasons). Admin-editable list.';

create unique index activity_reasons_name on public.activity_reasons (lower(btrim(name)));

insert into public.activity_reasons (name, sort_order) values
  ('Volunteer', 10),
  ('Potential project', 20),
  ('Donor', 30);

alter table public.activity_reasons enable row level security;

create policy "activity_reasons: admins read"
  on public.activity_reasons for select to authenticated
  using (public.is_admin());

create policy "activity_reasons: admins insert"
  on public.activity_reasons for insert to authenticated
  with check (public.is_admin());

create policy "activity_reasons: admins update"
  on public.activity_reasons for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "activity_reasons: admins delete"
  on public.activity_reasons for delete to authenticated
  using (public.is_admin());

revoke all on public.activity_reasons from anon, authenticated;
grant select, delete on public.activity_reasons to authenticated;
grant insert (name, sort_order), update (name, sort_order) on public.activity_reasons to authenticated;

create table public.person_activity_reasons (
  activity_id  uuid not null references public.person_activities (id) on delete cascade,
  reason_id    uuid not null references public.activity_reasons (id) on delete cascade,
  primary key (activity_id, reason_id)
);

comment on table public.person_activity_reasons is 'Reasons on each Activity log entry (any number per entry).';

create index person_activity_reasons_reason on public.person_activity_reasons (reason_id);

alter table public.person_activity_reasons enable row level security;

create policy "person_activity_reasons: admins read"
  on public.person_activity_reasons for select to authenticated
  using (public.is_admin());

create policy "person_activity_reasons: admins insert"
  on public.person_activity_reasons for insert to authenticated
  with check (public.is_admin());

create policy "person_activity_reasons: admins delete"
  on public.person_activity_reasons for delete to authenticated
  using (public.is_admin());

revoke all on public.person_activity_reasons from anon, authenticated;
grant select, insert, delete on public.person_activity_reasons to authenticated;
