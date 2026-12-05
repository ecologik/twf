-- Column picker on the Projects, People and Contractors lists.
--
-- One row per user per list, holding which columns they turned on or off
-- ({"location": false, "email": true}). Columns not mentioned use the list's
-- default, so a column added later just appears (or not) as designed.
-- Each admin only ever sees and changes their own rows.

create table public.user_list_columns (
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list       text not null check (list in ('projects', 'people', 'contractors')),
  columns    jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, list)
);

alter table public.user_list_columns enable row level security;

create policy "Admins read their own column choices"
  on public.user_list_columns for select
  using (user_id = auth.uid() and public.is_admin());

create policy "Admins save their own column choices"
  on public.user_list_columns for insert
  with check (user_id = auth.uid() and public.is_admin());

create policy "Admins change their own column choices"
  on public.user_list_columns for update
  using (user_id = auth.uid() and public.is_admin())
  with check (user_id = auth.uid() and public.is_admin());

create policy "Admins reset their own column choices"
  on public.user_list_columns for delete
  using (user_id = auth.uid() and public.is_admin());
