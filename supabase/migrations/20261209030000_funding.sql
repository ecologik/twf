-- Funding: sources (buckets), their budgets, what each project gets from
-- them, and spending.
--
--   * funding_sources: one row per bucket (§319, LARE, TWF funds to start;
--     admins add more). Code, name, funder, colour, reporting cycle.
--   * funding_budgets: the money in a bucket for a period. Usually a year
--     ("2026", Jan 1 to Dec 31) but the dates are free, so a 3-year §319
--     award fits too.
--   * funding_allocations: a project's share of one budget (the amount
--     committed to it). is_reserve marks money set aside for the project's
--     upkeep (shown on its Monitoring tab).
--   * funding_spending: money actually spent from a budget, on a date.
--     project_id set = spending on that project (against its allocation);
--     project_id null = a spend-down not tied to a project (e.g. $1,200 of
--     LARE for TWF tee shirts).
--
-- A budget's money is "used" by its allocations plus its non-project
-- spending; what's left is the budget minus that. A project that spends more
-- than it was allocated uses the larger figure (the frontend does the sums).
--
-- Admin only, like projects.

-- 1. Sources --------------------------------------------------------------

create table public.funding_sources (
  id            uuid primary key default gen_random_uuid(),
  -- Short label shown everywhere: "§319", "LARE", "TWF".
  code          text not null check (length(btrim(code)) between 1 and 20),
  name          text not null check (length(btrim(name)) between 1 and 200),
  funder        text check (length(funder) <= 200),
  color         text not null default '#56724a' check (color ~ '^#[0-9a-fA-F]{6}$'),
  report_cycle  text check (length(report_cycle) <= 60),
  notes         text check (length(notes) <= 5000),
  sort_order    integer not null default 0,
  -- An old source is retired rather than deleted, so its history stays.
  active        boolean not null default true,
  created_at    timestamptz not null default now()
);

comment on table public.funding_sources is
  'Funding buckets (§319, LARE, TWF funds, ...). Budgets per period are in funding_budgets.';

create unique index funding_sources_code on public.funding_sources (lower(btrim(code)));

insert into public.funding_sources (code, name, funder, color, report_cycle, sort_order) values
  ('§319', 'EPA Section 319', 'IDEM (U.S. EPA Section 319 nonpoint source grant)', '#2a78d6', 'Quarterly', 10),
  ('LARE', 'Lake and River Enhancement', 'Indiana DNR', '#1baf7a', 'Semi-annual', 20),
  ('TWF', 'The Watershed Foundation funds', 'TWF (donor and board funds)', '#eda100', 'Annual', 30);

-- 2. Budgets --------------------------------------------------------------

create table public.funding_budgets (
  id          uuid primary key default gen_random_uuid(),
  source_id   uuid not null references public.funding_sources (id) on delete restrict,
  label       text not null check (length(btrim(label)) between 1 and 60),
  starts_on   date not null,
  ends_on     date not null,
  amount      numeric(14, 2) not null check (amount >= 0),
  notes       text check (length(notes) <= 5000),
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);

comment on table public.funding_budgets is
  'Money in a funding source for a period (usually a year). Allocations and spending point here.';

create index funding_budgets_source on public.funding_budgets (source_id, starts_on desc);

-- 3. Allocations ----------------------------------------------------------

create table public.funding_allocations (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  budget_id   uuid not null references public.funding_budgets (id) on delete restrict,
  amount      numeric(14, 2) not null check (amount >= 0),
  -- Money set aside for upkeep after the project is built.
  is_reserve  boolean not null default false,
  note        text check (length(note) <= 2000),
  created_at  timestamptz not null default now(),
  unique (project_id, budget_id, is_reserve)
);

comment on table public.funding_allocations is
  'A project''s committed share of one funding budget. is_reserve = set aside for maintenance.';

create index funding_allocations_budget on public.funding_allocations (budget_id);

-- 4. Spending -------------------------------------------------------------

create table public.funding_spending (
  id           uuid primary key default gen_random_uuid(),
  budget_id    uuid not null references public.funding_budgets (id) on delete restrict,
  -- Null = spent from the bucket but not on a project.
  project_id   uuid references public.projects (id) on delete cascade,
  spent_on     date not null default current_date,
  amount       numeric(14, 2) not null check (amount > 0),
  description  text check (length(description) <= 500),
  author_id    uuid references public.profiles (id) on delete set null default auth.uid(),
  author_name  text,
  created_at   timestamptz not null default now(),
  -- A spend-down that isn't on a project has to say what it was for.
  check (project_id is not null or length(btrim(coalesce(description, ''))) > 0)
);

comment on table public.funding_spending is
  'Money spent from a funding budget on a date. project_id null = not on a project (e.g. tee shirts).';

create index funding_spending_budget on public.funding_spending (budget_id, spent_on desc);
create index funding_spending_project on public.funding_spending (project_id, spent_on desc);

create or replace function public.funding_spending_before_insert()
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
  new.created_at := now();
  return new;
end;
$$;

create trigger funding_spending_before_insert
  before insert on public.funding_spending
  for each row execute function public.funding_spending_before_insert();

-- 5. Row level security: admins only --------------------------------------

alter table public.funding_sources enable row level security;
alter table public.funding_budgets enable row level security;
alter table public.funding_allocations enable row level security;
alter table public.funding_spending enable row level security;

create policy "funding_sources: admins read" on public.funding_sources
  for select to authenticated using (public.is_admin());
create policy "funding_sources: admins insert" on public.funding_sources
  for insert to authenticated with check (public.is_admin());
create policy "funding_sources: admins update" on public.funding_sources
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "funding_sources: admins delete" on public.funding_sources
  for delete to authenticated using (public.is_admin());

create policy "funding_budgets: admins read" on public.funding_budgets
  for select to authenticated using (public.is_admin());
create policy "funding_budgets: admins insert" on public.funding_budgets
  for insert to authenticated with check (public.is_admin());
create policy "funding_budgets: admins update" on public.funding_budgets
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "funding_budgets: admins delete" on public.funding_budgets
  for delete to authenticated using (public.is_admin());

create policy "funding_allocations: admins read" on public.funding_allocations
  for select to authenticated using (public.is_admin());
create policy "funding_allocations: admins insert" on public.funding_allocations
  for insert to authenticated with check (public.is_admin());
create policy "funding_allocations: admins update" on public.funding_allocations
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "funding_allocations: admins delete" on public.funding_allocations
  for delete to authenticated using (public.is_admin());

create policy "funding_spending: admins read" on public.funding_spending
  for select to authenticated using (public.is_admin());
create policy "funding_spending: admins insert" on public.funding_spending
  for insert to authenticated with check (public.is_admin());
create policy "funding_spending: admins update" on public.funding_spending
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "funding_spending: admins delete" on public.funding_spending
  for delete to authenticated using (public.is_admin());

revoke all on public.funding_sources, public.funding_budgets, public.funding_allocations, public.funding_spending
  from anon, authenticated;

grant select, delete on public.funding_sources, public.funding_budgets, public.funding_allocations, public.funding_spending
  to authenticated;
grant insert (code, name, funder, color, report_cycle, notes, sort_order, active) on public.funding_sources to authenticated;
grant update (code, name, funder, color, report_cycle, notes, sort_order, active) on public.funding_sources to authenticated;
grant insert (source_id, label, starts_on, ends_on, amount, notes) on public.funding_budgets to authenticated;
grant update (label, starts_on, ends_on, amount, notes) on public.funding_budgets to authenticated;
grant insert (project_id, budget_id, amount, is_reserve, note) on public.funding_allocations to authenticated;
grant update (amount, is_reserve, note) on public.funding_allocations to authenticated;
grant insert (budget_id, project_id, spent_on, amount, description) on public.funding_spending to authenticated;
grant update (spent_on, amount, description) on public.funding_spending to authenticated;
