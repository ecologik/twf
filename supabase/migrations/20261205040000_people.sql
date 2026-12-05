-- People: one record per person (staff, farmers, landowners, contractors),
-- however many projects they turn up on. Linking people to projects comes later.
--
-- W-9: staff pick the person's W-9 from TWF's Google Drive through the
-- drive-folders Edge Function (service account, read-only). Only the Drive
-- file's ID and name are stored here; the W-9 itself stays in Drive, so only
-- people with access to that Drive folder can open it.
--
-- Admin only, like projects.

create table public.people (
  id               uuid primary key default gen_random_uuid(),
  record_type      text not null default 'landowner'
                   check (record_type in ('staff', 'farmer', 'landowner', 'contractor')),
  name             text not null check (length(btrim(name)) > 0),
  title            text,   -- title / role, e.g. "Watershed Coordinator", "Producer"
  organization     text,   -- company or organisation
  email            text,
  phone            text,
  street           text,
  city             text,
  state            text,
  zip              text,
  w9_drive_file_id text check (w9_drive_file_id ~ '^[A-Za-z0-9_-]{10,}$'),
  w9_file_name     text,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

comment on table public.people is
  'TWF people (staff, farmers, landowners, contractors). w9_drive_file_id points at the W-9 in Google Drive.';

create index people_name_idx on public.people (lower(name));

create trigger people_touch_updated_at
  before update on public.people
  for each row execute function public.touch_updated_at();

alter table public.people enable row level security;

create policy "people: admins read"
  on public.people for select to authenticated
  using (public.is_admin());

create policy "people: admins insert"
  on public.people for insert to authenticated
  with check (public.is_admin());

create policy "people: admins update"
  on public.people for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "people: admins delete"
  on public.people for delete to authenticated
  using (public.is_admin());

revoke all on public.people from anon, authenticated;
grant select, insert, delete on public.people to authenticated;
grant update (record_type, name, title, organization, email, phone, street, city, state, zip,
               w9_drive_file_id, w9_file_name)
  on public.people to authenticated;
