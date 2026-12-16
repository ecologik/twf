-- People: groups that tie people together, such as a family ("Hollis family")
-- or a farm ("Vogel Farms") and everyone connected with it.
--
-- people_groups: one row per group, with a kind (family, farm, other; mirrored
-- by GROUP_KINDS in src/pages/people/groups.tsx) and an optional note.
--
-- people_group_members: who is in each group (a person can be in any number
-- of groups), with an optional "how they fit" (Son, Tenant, Farm manager...).
-- Deleting a group or a person takes the memberships with it.
--
-- Admin only, like people.

create table public.people_groups (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) > 0 and length(name) <= 80),
  kind        text not null default 'family' check (kind in ('family', 'farm', 'other')),
  note        text check (length(note) <= 500),
  created_at  timestamptz not null default now()
);

comment on table public.people_groups is 'Groups of people (a family, a farm, ...). Admin only.';

create unique index people_groups_name on public.people_groups (lower(btrim(name)));

alter table public.people_groups enable row level security;

create policy "people_groups: admins read"
  on public.people_groups for select to authenticated
  using (public.is_admin());

create policy "people_groups: admins insert"
  on public.people_groups for insert to authenticated
  with check (public.is_admin());

create policy "people_groups: admins update"
  on public.people_groups for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "people_groups: admins delete"
  on public.people_groups for delete to authenticated
  using (public.is_admin());

revoke all on public.people_groups from anon, authenticated;
grant select, delete on public.people_groups to authenticated;
grant insert (name, kind, note), update (name, kind, note) on public.people_groups to authenticated;

create table public.people_group_members (
  group_id    uuid not null references public.people_groups (id) on delete cascade,
  person_id   uuid not null references public.people (id) on delete cascade,
  relation    text check (length(relation) <= 60),
  created_at  timestamptz not null default now(),
  primary key (group_id, person_id)
);

comment on table public.people_group_members is 'Who is in each people group, and how they fit (optional).';

create index people_group_members_person on public.people_group_members (person_id);

alter table public.people_group_members enable row level security;

create policy "people_group_members: admins read"
  on public.people_group_members for select to authenticated
  using (public.is_admin());

create policy "people_group_members: admins insert"
  on public.people_group_members for insert to authenticated
  with check (public.is_admin());

create policy "people_group_members: admins update"
  on public.people_group_members for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "people_group_members: admins delete"
  on public.people_group_members for delete to authenticated
  using (public.is_admin());

revoke all on public.people_group_members from anon, authenticated;
grant select, delete on public.people_group_members to authenticated;
grant insert (group_id, person_id, relation), update (relation) on public.people_group_members to authenticated;
