-- People: an activity log, plus "Deceased" and "No communication" flags.
--
-- person_activities: one row per contact with a person (talked at church,
-- phoned, emailed, met at a field day). Staff type what happened, the date it
-- happened (not the date it was logged) and its kind. Like project notes, a
-- trigger records who logged it and their name; authors can delete their own.
--
-- people.deceased / people.no_communication: checkboxes on every person.
-- The notify-tags Edge Function skips both when emailing tagged people.
--
-- Admin only, like people.

alter table public.people
  add column deceased         boolean not null default false,
  add column no_communication boolean not null default false;

comment on column public.people.deceased is 'Ticked when the person has died. No emails go to them.';
comment on column public.people.no_communication is 'Ticked when the person asked not to be contacted. No emails go to them.';

grant update (deceased, no_communication) on public.people to authenticated;

create table public.person_activities (
  id           uuid primary key default gen_random_uuid(),
  person_id    uuid not null references public.people (id) on delete cascade,
  kind         text not null check (kind in ('in_person', 'email', 'phone', 'event')),
  happened_on  date not null default current_date,
  body         text not null check (length(btrim(body)) > 0 and length(body) <= 10000),
  author_id    uuid references public.profiles (id) on delete set null default auth.uid(),
  author_name  text,
  created_at   timestamptz not null default now()
);

comment on table public.person_activities is
  'Activity log on a person: what happened, when (happened_on) and how (kind). author_* set by trigger.';

create index person_activities_person on public.person_activities (person_id, happened_on desc, created_at desc);

-- Whoever is signed in is the author; their name is kept with the entry.
-- (Signed-in users can't write author_name themselves: see the insert grant.
-- Only the SQL Editor, e.g. the sample data, can set it.)
create or replace function public.person_activities_set_author()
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

create trigger person_activities_set_author
  before insert on public.person_activities
  for each row execute function public.person_activities_set_author();

alter table public.person_activities enable row level security;

create policy "person_activities: admins read"
  on public.person_activities for select to authenticated
  using (public.is_admin());

create policy "person_activities: admins insert"
  on public.person_activities for insert to authenticated
  with check (public.is_admin());

create policy "person_activities: authors delete"
  on public.person_activities for delete to authenticated
  using (public.is_admin() and author_id = auth.uid());

revoke all on public.person_activities from anon, authenticated;
grant select, delete on public.person_activities to authenticated;
grant insert (person_id, kind, happened_on, body) on public.person_activities to authenticated;
