-- People: "Other details", staff's own label + value pairs on a person
-- (Church: St. Paul's, Spouse: Ann, Acres farmed: 640, ...). Any number per
-- person; labels are free text, and the panel suggests labels already used
-- on anyone so the same detail keeps the same name.
--
-- Admin only, like people. Deleting a person takes their details with them.

create table public.person_fields (
  id          uuid primary key default gen_random_uuid(),
  person_id   uuid not null references public.people (id) on delete cascade,
  label       text not null check (length(btrim(label)) > 0 and length(label) <= 60),
  value       text not null default '' check (length(value) <= 1000),
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.person_fields is 'Other details on a person: label + value pairs staff make up. Admin only.';

create index person_fields_person on public.person_fields (person_id, sort_order);

create or replace function public.person_fields_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger person_fields_touch
  before update on public.person_fields
  for each row execute function public.person_fields_touch();

alter table public.person_fields enable row level security;

create policy "person_fields: admins read"
  on public.person_fields for select to authenticated
  using (public.is_admin());

create policy "person_fields: admins insert"
  on public.person_fields for insert to authenticated
  with check (public.is_admin());

create policy "person_fields: admins update"
  on public.person_fields for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "person_fields: admins delete"
  on public.person_fields for delete to authenticated
  using (public.is_admin());

revoke all on public.person_fields from anon, authenticated;
grant select, delete on public.person_fields to authenticated;
grant insert (person_id, label, value, sort_order), update (label, value, sort_order) on public.person_fields to authenticated;
