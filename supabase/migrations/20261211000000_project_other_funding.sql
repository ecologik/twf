-- One-off funding on a project that isn't one of TWF's managed funding
-- sources: a landowner's or partner's cost share, in-kind work, a small grant
-- that only this project gets. It adds to the project's total value but never
-- touches a funding_budgets row, so it doesn't show on /funding or count
-- against TWF's budgets.
--
--   * name: who or what it is ("Smith Farms cost share").
--   * kind: cost_share, in_kind, grant or other (mirrored by OTHER_KINDS in
--     src/pages/funding/data.ts).
--   * amount: what it is worth to the project.
--   * spent: how much of it has been spent / delivered so far (typed in;
--     no dated line items, since TWF doesn't pay these out).
--
-- Admin only, like the other funding tables.

create table public.project_other_funding (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  name        text not null check (length(btrim(name)) between 1 and 200),
  kind        text not null default 'cost_share'
              check (kind in ('cost_share', 'in_kind', 'grant', 'other')),
  amount      numeric(14, 2) not null check (amount >= 0),
  spent       numeric(14, 2) not null default 0 check (spent >= 0),
  note        text check (length(note) <= 2000),
  created_at  timestamptz not null default now()
);

comment on table public.project_other_funding is
  'One-off funding on a project outside TWF''s funding sources (cost share, in-kind, ...). Adds to project value, not to any budget.';

create index project_other_funding_project on public.project_other_funding (project_id, created_at);

alter table public.project_other_funding enable row level security;

create policy "project_other_funding: admins read" on public.project_other_funding
  for select to authenticated using (public.is_admin());
create policy "project_other_funding: admins insert" on public.project_other_funding
  for insert to authenticated with check (public.is_admin());
create policy "project_other_funding: admins update" on public.project_other_funding
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "project_other_funding: admins delete" on public.project_other_funding
  for delete to authenticated using (public.is_admin());
