-- Spending against a project's one-off funding (cost share, in-kind…), as
-- dated line items like funding_spending, so "Spending on this project" can
-- be paid from a one-off as well as from a TWF budget. It never touches a
-- TWF budget, /funding or the Overview's money tiles.
--
-- Replaces the typed-in project_other_funding.spent: any amount already
-- typed there becomes one line item dated the day the one-off was added,
-- then the column goes. Deploy the frontend right after running this.

create table public.project_other_spending (
  id                uuid primary key default gen_random_uuid(),
  other_funding_id  uuid not null references public.project_other_funding (id) on delete cascade,
  spent_on          date not null default current_date,
  amount            numeric(14, 2) not null check (amount > 0),
  description       text check (length(description) <= 500),
  author_id         uuid references public.profiles (id) on delete set null default auth.uid(),
  author_name       text,
  created_at        timestamptz not null default now()
);

comment on table public.project_other_spending is
  'Money spent from a project''s one-off funding (project_other_funding) on a date.';

create index project_other_spending_funding on public.project_other_spending (other_funding_id, spent_on desc);

-- Same author/created_at stamping as funding_spending.
create trigger project_other_spending_before_insert
  before insert on public.project_other_spending
  for each row execute function public.funding_spending_before_insert();

alter table public.project_other_spending enable row level security;

create policy "project_other_spending: admins read" on public.project_other_spending
  for select to authenticated using (public.is_admin());
create policy "project_other_spending: admins insert" on public.project_other_spending
  for insert to authenticated with check (public.is_admin());
create policy "project_other_spending: admins update" on public.project_other_spending
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "project_other_spending: admins delete" on public.project_other_spending
  for delete to authenticated using (public.is_admin());

-- Carry over anything typed into the old "spent so far" box.
insert into public.project_other_spending (other_funding_id, spent_on, amount, description)
select id, created_at::date, spent, 'Spent before line items (moved from "spent so far")'
from public.project_other_funding
where spent > 0;

alter table public.project_other_funding drop column spent;
