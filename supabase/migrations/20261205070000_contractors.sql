-- Contractors: the contracting companies doing the work. Individual people at
-- each company stay in public.people (record_type 'contractor') and point at
-- their company through people.contractor_id.
--
-- What matters per company: the certificate of insurance (expired insurance
-- blocks reimbursement on federal awards), how fast they invoice, their
-- on-time record, change orders, and a vendor rating staff set. There are no invoices or
-- contracts in the database yet, so invoicing days, on-time %, change orders
-- and the contracted value this fiscal year are typed in by staff for now.
--
-- Certificate of insurance and the company's W-9: picked from TWF's Google Drive through the
-- drive-folders Edge Function, like a person's W-9. Only the Drive file IDs
-- and names are stored; the documents stay in Drive.
--
-- Admin only, like people.

create table public.contractors (
  id                uuid primary key default gen_random_uuid(),
  name              text not null check (length(btrim(name)) > 0),
  short_name        text,     -- for the chart, e.g. "Frakes"
  city              text,
  state             text,
  phone             text,
  email             text,
  partner_since     int  check (partner_since between 1900 and 2100),
  insurance_expires date,
  coi_drive_file_id text check (coi_drive_file_id ~ '^[A-Za-z0-9_-]{10,}$'),
  coi_file_name     text,
  w9_drive_file_id  text check (w9_drive_file_id ~ '^[A-Za-z0-9_-]{10,}$'),  -- the company's W-9
  w9_file_name      text,
  invoice_days      int  check (invoice_days >= 0),            -- average days to invoice
  on_time_pct       numeric(5,1) check (on_time_pct between 0 and 100),
  change_order_pct  numeric(5,1) check (change_order_pct >= 0),  -- change orders, % of contracted value
  contracted_fy     numeric(12,2) check (contracted_fy >= 0),  -- contracted this fiscal year, $
  rating            text not null default 'approved'
                    check (rating in ('preferred', 'approved', 'watch')),
  notes             text,
  created_by        uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

comment on table public.contractors is
  'TWF contracting companies. People at each company are public.people rows with contractor_id set.';

create unique index contractors_name_key on public.contractors (lower(btrim(name)));

create trigger contractors_touch_updated_at
  before update on public.contractors
  for each row execute function public.touch_updated_at();

alter table public.contractors enable row level security;

create policy "contractors: admins read"
  on public.contractors for select to authenticated
  using (public.is_admin());

create policy "contractors: admins insert"
  on public.contractors for insert to authenticated
  with check (public.is_admin());

create policy "contractors: admins update"
  on public.contractors for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "contractors: admins delete"
  on public.contractors for delete to authenticated
  using (public.is_admin());

revoke all on public.contractors from anon, authenticated;
grant select, insert, delete on public.contractors to authenticated;
grant update (name, short_name, city, state, phone, email, partner_since, insurance_expires,
               coi_drive_file_id, coi_file_name, w9_drive_file_id, w9_file_name,
               invoice_days, on_time_pct, change_order_pct, contracted_fy, rating, notes)
  on public.contractors to authenticated;

-- A contractor person resolves to their company. Deleting a company leaves
-- its people in place, unmatched (the People page then flags them).
alter table public.people
  add column contractor_id uuid references public.contractors (id) on delete set null;

create index people_contractor_idx on public.people (contractor_id);

grant update (contractor_id) on public.people to authenticated;
