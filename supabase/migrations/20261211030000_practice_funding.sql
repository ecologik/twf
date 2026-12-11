-- Money per practice on a project.
--
-- 1. project_practice_budgets: how much of a project's money is planned for
--    each practice (the project's Funding tab, "Money by practice"). Ideally
--    the plans add up to the project's value.
-- 2. practice_type on each spending line item (funding_spending and
--    project_other_spending): what the money was actually spent on. Null =
--    not put against a practice (and always null for spend-downs that aren't
--    on a project).
--
-- Year-end reports read spent-per-practice from the line items by date.

create table public.project_practice_budgets (
  project_id     uuid not null references public.projects (id) on delete cascade,
  practice_type  text not null references public.practice_types (id) on delete cascade on update cascade,
  amount         numeric(14, 2) not null check (amount >= 0),
  note           text check (length(note) <= 2000),
  created_at     timestamptz not null default now(),
  primary key (project_id, practice_type)
);

comment on table public.project_practice_budgets is
  'Money planned for each practice on a project. Spending per practice is funding_spending / project_other_spending.practice_type.';

create index project_practice_budgets_type_idx on public.project_practice_budgets (practice_type);

alter table public.project_practice_budgets enable row level security;

create policy "project_practice_budgets: admins read" on public.project_practice_budgets
  for select to authenticated using (public.is_admin());
create policy "project_practice_budgets: admins insert" on public.project_practice_budgets
  for insert to authenticated with check (public.is_admin());
create policy "project_practice_budgets: admins update" on public.project_practice_budgets
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "project_practice_budgets: admins delete" on public.project_practice_budgets
  for delete to authenticated using (public.is_admin());

revoke all on public.project_practice_budgets from anon, authenticated;
grant select, delete on public.project_practice_budgets to authenticated;
grant insert (project_id, practice_type, amount, note) on public.project_practice_budgets to authenticated;
grant update (amount, note) on public.project_practice_budgets to authenticated;

-- Which practice each payment went to.
alter table public.funding_spending
  add column practice_type text references public.practice_types (id) on delete set null on update cascade;
alter table public.project_other_spending
  add column practice_type text references public.practice_types (id) on delete set null on update cascade;

-- A spend-down that isn't on a project has no practice.
alter table public.funding_spending
  add constraint funding_spending_practice_needs_project check (practice_type is null or project_id is not null);

create index funding_spending_practice_idx on public.funding_spending (practice_type) where practice_type is not null;
create index project_other_spending_practice_idx on public.project_other_spending (practice_type) where practice_type is not null;

grant insert (practice_type), update (practice_type) on public.funding_spending to authenticated;
grant insert (practice_type), update (practice_type) on public.project_other_spending to authenticated;
