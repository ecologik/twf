-- Who is on each project, in what role, and why.
--
-- One row per person per role on a project (the same person can be, say,
-- both the landowner and the farmer). `note` is the free-text "why they're on
-- this project" (e.g. "met at the coffee shop, wants updates").
--
-- Admin only, like projects and people.

create table public.project_people (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  role        text not null default 'contact'
              check (role in ('lead', 'farmer', 'landowner', 'contractor', 'contact')),
  note        text,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (project_id, person_id, role)
);

comment on table public.project_people is
  'Links people to projects with a role (lead, farmer, landowner, contractor, contact) and a note on why.';

create index project_people_project on public.project_people (project_id);
create index project_people_person on public.project_people (person_id);

alter table public.project_people enable row level security;

create policy "project_people: admins read"
  on public.project_people for select to authenticated
  using (public.is_admin());

create policy "project_people: admins insert"
  on public.project_people for insert to authenticated
  with check (public.is_admin());

create policy "project_people: admins update"
  on public.project_people for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "project_people: admins delete"
  on public.project_people for delete to authenticated
  using (public.is_admin());

revoke all on public.project_people from anon, authenticated;
grant select, insert, delete on public.project_people to authenticated;
grant update (role, note) on public.project_people to authenticated;
