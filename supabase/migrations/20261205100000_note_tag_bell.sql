-- The bell in the top bar: notes you've been tagged in.
--
-- A signed-in admin is "you" in the People list when a people row has the same
-- email as their login (case ignored). seen_at marks a tag read. Both functions
-- only ever touch the caller's own tags.

alter table public.project_note_tags add column seen_at timestamptz;

create index project_note_tags_unseen on public.project_note_tags (person_id) where seen_at is null;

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
     and lower(pe.email) = (select lower(email) from public.profiles where id = auth.uid())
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
     and lower(pe.email) = (select lower(email) from public.profiles where id = auth.uid())
     and (p_note_ids is null or t.note_id = any (p_note_ids))
$$;

revoke execute on function public.my_note_tags() from public, anon;
revoke execute on function public.mark_note_tags_seen(uuid[]) from public, anon;
grant execute on function public.my_note_tags() to authenticated;
grant execute on function public.mark_note_tags_seen(uuid[]) to authenticated;
