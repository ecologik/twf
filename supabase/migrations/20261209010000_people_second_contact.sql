-- Two phones and two emails per person (Jon, 2026-12-09).
--
-- The existing columns keep their names and become the first of each pair:
--   people.email = Work email     people.phone = Mobile phone
-- so every number and address already typed in lands in Work email / Mobile.
-- personal_email and other_phone are new and start empty.
--
-- Note emails (notify-tags) go to the work email, else the personal one.
-- The tag bell finds "you" by either email.

alter table public.people
  add column personal_email text,
  add column other_phone    text;

comment on column public.people.email is 'Work email. Note emails go here first.';
comment on column public.people.personal_email is 'Personal email. Note emails go here when there is no work email.';
comment on column public.people.phone is 'Mobile phone.';
comment on column public.people.other_phone is 'Other phone (home, office, landline).';

grant update (personal_email, other_phone) on public.people to authenticated;

create or replace function public.my_note_tags()
returns table (
  note_id      uuid,
  project_id   uuid,
  project_name text,
  author_name  text,
  body         text,
  created_at   timestamptz,
  seen_at      timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.project_id, p.name, n.author_name, n.body, n.created_at,
         case when bool_or(t.seen_at is null) then null else max(t.seen_at) end
    from public.project_note_tags t
    join public.people pe on pe.id = t.person_id
    join public.project_notes n on n.id = t.note_id
    join public.projects p on p.id = n.project_id
   where public.is_admin()
     and (select lower(email) from public.profiles where id = auth.uid())
         in (lower(pe.email), lower(pe.personal_email))
   group by n.id, p.name
   order by n.created_at desc
   limit 30
$$;

create or replace function public.mark_note_tags_seen(p_note_ids uuid[] default null)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.project_note_tags t
     set seen_at = now()
    from public.people pe
   where pe.id = t.person_id
     and t.seen_at is null
     and public.is_admin()
     and (select lower(email) from public.profiles where id = auth.uid())
         in (lower(pe.email), lower(pe.personal_email))
     and (p_note_ids is null or t.note_id = any (p_note_ids))
$$;
