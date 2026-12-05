-- Notes on a project, with @-tags for people on it.
--
-- A note's body is plain text. A tag is written into it as
--   @[Marcus Reyes](<person id>)
-- and the page shows it as a chip. Each tag also gets a row in
-- project_note_tags, which the notify-tags Edge Function uses to email the
-- tagged person once (emailed_at / email_status are set only by that function,
-- with the service role).
--
-- Admin only, like projects and people. Authors can delete their own notes.

create table public.project_notes (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  body        text not null check (length(trim(body)) > 0 and length(body) <= 10000),
  author_id   uuid references public.profiles (id) on delete set null default auth.uid(),
  author_name text,
  created_at  timestamptz not null default now()
);

comment on table public.project_notes is
  'Notes on a project. Tags are written in the body as @[Name](person id) and listed in project_note_tags.';

create index project_notes_project on public.project_notes (project_id, created_at desc);

-- The author is always whoever is signed in, and their name is kept with the
-- note so it still reads right if their profile changes.
create or replace function public.project_notes_set_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.author_id := auth.uid();
  new.author_name := (select coalesce(nullif(full_name, ''), email) from public.profiles where id = auth.uid());
  new.created_at := now();
  return new;
end;
$$;

create trigger project_notes_set_author
  before insert on public.project_notes
  for each row execute function public.project_notes_set_author();

create table public.project_note_tags (
  note_id      uuid not null references public.project_notes (id) on delete cascade,
  person_id    uuid not null references public.people (id) on delete cascade,
  emailed_at   timestamptz,  -- claimed/sent by notify-tags
  email_status text,         -- 'sent', 'no email', or an error
  primary key (note_id, person_id)
);

create index project_note_tags_person on public.project_note_tags (person_id);

alter table public.project_notes enable row level security;
alter table public.project_note_tags enable row level security;

create policy "project_notes: admins read"
  on public.project_notes for select to authenticated
  using (public.is_admin());

create policy "project_notes: admins insert"
  on public.project_notes for insert to authenticated
  with check (public.is_admin());

create policy "project_notes: authors delete"
  on public.project_notes for delete to authenticated
  using (public.is_admin() and author_id = auth.uid());

create policy "project_note_tags: admins read"
  on public.project_note_tags for select to authenticated
  using (public.is_admin());

create policy "project_note_tags: authors insert"
  on public.project_note_tags for insert to authenticated
  with check (
    public.is_admin()
    and exists (select 1 from public.project_notes n where n.id = note_id and n.author_id = auth.uid())
  );

revoke all on public.project_notes from anon, authenticated;
revoke all on public.project_note_tags from anon, authenticated;
grant select, delete on public.project_notes to authenticated;
grant insert (project_id, body) on public.project_notes to authenticated;
grant select on public.project_note_tags to authenticated;
grant insert (note_id, person_id) on public.project_note_tags to authenticated;
