-- Programs: TWF's funded programs (e.g. a cost-share or a lake initiative)
-- that projects belong to. Admins add and edit them on /programs.
--
-- Each program has its own people (public.program_people), each with the role
-- they take on a project (lead, farmer, landowner, contractor, contact, as on
-- project_people). A project has one program (projects.program_id). Setting or
-- changing a project's program copies that program's people onto the project
-- (project_people), marked with the program they came from
-- (project_people.program_id). After that they are ordinary project people:
-- staff can re-role or remove them per project.
--
-- Admin only, like projects and people.

create table public.programs (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0),
  description text,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.programs is
  'TWF programs. Each project belongs to one (projects.program_id); program_people are copied onto its projects.';

create unique index programs_name_key on public.programs (lower(btrim(name)));

create trigger programs_touch_updated_at
  before update on public.programs
  for each row execute function public.touch_updated_at();

alter table public.programs enable row level security;

create policy "programs: admins read"
  on public.programs for select to authenticated
  using (public.is_admin());

create policy "programs: admins insert"
  on public.programs for insert to authenticated
  with check (public.is_admin());

create policy "programs: admins update"
  on public.programs for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "programs: admins delete"
  on public.programs for delete to authenticated
  using (public.is_admin());

revoke all on public.programs from anon, authenticated;
grant select, insert, delete on public.programs to authenticated;
grant update (name, description) on public.programs to authenticated;

-- People on a program, with the role they get on the program's projects.
create table public.program_people (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid not null references public.programs (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  role        text not null default 'contact'
              check (role in ('lead', 'farmer', 'landowner', 'contractor', 'contact')),
  note        text,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  unique (program_id, person_id, role)
);

comment on table public.program_people is
  'People on a program, with the role they get on its projects. Copied into project_people when a project gets the program.';

create index program_people_program on public.program_people (program_id);
create index program_people_person on public.program_people (person_id);

alter table public.program_people enable row level security;

create policy "program_people: admins read"
  on public.program_people for select to authenticated
  using (public.is_admin());

create policy "program_people: admins insert"
  on public.program_people for insert to authenticated
  with check (public.is_admin());

create policy "program_people: admins update"
  on public.program_people for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "program_people: admins delete"
  on public.program_people for delete to authenticated
  using (public.is_admin());

revoke all on public.program_people from anon, authenticated;
grant select, insert, delete on public.program_people to authenticated;
grant update (role, note) on public.program_people to authenticated;

-- A project's program. Deleting a program leaves its projects without one.
alter table public.projects
  add column program_id uuid references public.programs (id) on delete set null;

create index projects_program_idx on public.projects (program_id);

grant update (program_id) on public.projects to authenticated;

-- Which program put a person on a project (null = added by hand).
alter table public.project_people
  add column program_id uuid references public.programs (id) on delete set null;

-- When a project gets a program (new project, or the program changed), copy
-- the program's people onto it. Anyone already on the project in that role is
-- left as they are. Runs as the caller, so project_people's admin-only
-- policies still apply.
create or replace function public.copy_program_people()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$
begin
  if new.program_id is not null
     and (tg_op = 'INSERT' or new.program_id is distinct from old.program_id) then
    insert into public.project_people (project_id, person_id, role, note, program_id)
    select new.id, pp.person_id, pp.role, pp.note, new.program_id
    from public.program_people pp
    where pp.program_id = new.program_id
    on conflict (project_id, person_id, role) do nothing;
  end if;
  return null;
end;
$$;

create trigger projects_copy_program_people
  after insert or update of program_id on public.projects
  for each row execute function public.copy_program_people();

-- The Programs list gets a column picker too.
alter table public.user_list_columns drop constraint user_list_columns_list_check;
alter table public.user_list_columns
  add constraint user_list_columns_list_check check (list in ('projects', 'people', 'contractors', 'programs'));
