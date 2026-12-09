-- FAKE funding: budgets for §319, LARE and TWF funds, allocations on the fake
-- projects, some project spending and two spend-downs, so the Funding pages,
-- project Funding tabs and the Overview's money tiles have something to show.
-- Run by hand in the SQL Editor after the funding migration and
-- fake_projects.sql. Never a migration. Run it once: it stops if any budget
-- already exists.

do $$
declare
  y int := extract(year from current_date)::int;
  b319 uuid; blare uuid; btwf uuid;
begin
  if exists (select 1 from public.funding_budgets) then
    raise notice 'Budgets already exist; fake funding not added.';
    return;
  end if;

  insert into public.funding_budgets (source_id, label, starts_on, ends_on, amount, notes)
  select id, 'Phase III', make_date(y - 1, 10, 1), make_date(y + 1, 9, 30), 2100000, 'FAKE: 3-year §319 award'
  from public.funding_sources where code = '§319' returning id into b319;

  insert into public.funding_budgets (source_id, label, starts_on, ends_on, amount, notes)
  select id, y::text, make_date(y, 1, 1), make_date(y, 12, 31), 450000, 'FAKE'
  from public.funding_sources where code = 'LARE' returning id into blare;

  insert into public.funding_budgets (source_id, label, starts_on, ends_on, amount, notes)
  select id, y::text, make_date(y, 1, 1), make_date(y, 12, 31), 300000, 'FAKE'
  from public.funding_sources where code = 'TWF' returning id into btwf;

  -- Every project gets money from one to three budgets.
  with p as (select id, row_number() over (order by name) as n from public.projects)
  insert into public.funding_allocations (project_id, budget_id, amount, is_reserve)
  select p.id, x.budget, x.amount, x.reserve
  from p cross join lateral (values
    (b319,  (40000 + (p.n * 7919) % 90000)::numeric, false, p.n % 3 <> 0),
    (blare, (15000 + (p.n * 4721) % 40000)::numeric, false, p.n % 2 = 0),
    (btwf,  (8000 + (p.n * 2311) % 25000)::numeric,  false, p.n % 4 <> 1),
    (btwf,  (2500 + (p.n * 977) % 6000)::numeric,    true,  p.n % 5 = 0)
  ) as x(budget, amount, reserve, keep)
  where x.keep and x.budget is not null;

  -- Spending: up to three payments per allocation, spread over the last 18 months.
  insert into public.funding_spending (budget_id, project_id, spent_on, amount, description)
  select a.budget_id, a.project_id,
         greatest(b.starts_on, current_date - ((k * 97 + (abs(hashtext(a.id::text)) % 120)) % 540)),
         round(a.amount * (0.15 + (abs(hashtext(a.id::text || k)) % 25) / 100.0)),
         (array['Contractor invoice', 'Seed and plant material', 'Cost-share payment'])[k]
  from public.funding_allocations a
  join public.funding_budgets b on b.id = a.budget_id
  cross join generate_series(1, 3) as k
  where not a.is_reserve and abs(hashtext(a.id::text || 'n')) % 4 >= k - 1;

  insert into public.funding_spending (budget_id, project_id, spent_on, amount, description) values
    (blare, null, current_date - 40, 1200, 'TWF tee shirts for volunteer day'),
    (b319, null, current_date - 120, 3450, 'Landowner workshop: hall rental and lunch');
end $$;
