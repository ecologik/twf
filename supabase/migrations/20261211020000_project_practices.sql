-- Practices on a project: one row per practice type (public.practice_types)
-- the project uses. This is the one place to ask "which practices does this
-- project do?", so later features (funding per practice, rollups) can join it.
--
-- A row exists while something holds it:
--   from_load_model  a load model entry on the project has this practice_type
--   from_map         a shape on the project's Map tab has properties.practice
--   picked           staff picked it by hand on the project's Overview
-- The database keeps from_load_model and from_map in step (triggers below);
-- staff only write picked and is_primary. A row nothing holds is deleted.
-- is_primary marks the project's main practice (at most one per project).

create table public.project_practices (
  project_id       uuid not null references public.projects (id) on delete cascade,
  practice_type    text not null references public.practice_types (id) on delete cascade on update cascade,
  picked           boolean not null default false,
  from_load_model  boolean not null default false,
  from_map         boolean not null default false,
  is_primary       boolean not null default false,
  created_at       timestamptz not null default now(),
  primary key (project_id, practice_type)
);

comment on table public.project_practices is
  'Practice types a project uses: from its load model entries, its map shapes, or picked by staff. is_primary = main practice.';

create index project_practices_type_idx on public.project_practices (practice_type);
create unique index project_practices_one_primary on public.project_practices (project_id) where is_primary;

-- RLS: admins only, like projects. Never a bare "to authenticated".
alter table public.project_practices enable row level security;

create policy "project_practices: admins read"
  on public.project_practices for select to authenticated
  using (public.is_admin());

create policy "project_practices: admins insert"
  on public.project_practices for insert to authenticated
  with check (public.is_admin());

create policy "project_practices: admins update"
  on public.project_practices for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on public.project_practices from anon, authenticated;
grant select on public.project_practices to authenticated;
grant insert (project_id, practice_type, picked, is_primary) on public.project_practices to authenticated;
grant update (picked, is_primary) on public.project_practices to authenticated;

-- Recompute the load model and map flags of one project's practices.
create or replace function public.sync_project_practices(pid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  shapes jsonb;
begin
  select coalesce(p.map_shapes -> 'features', '[]'::jsonb) into shapes
  from public.projects p where p.id = pid;
  if not found then
    return; -- project is being deleted
  end if;

  with src as (
    select e.practice_type as t, true as lm, false as mp
    from public.load_model_entries e
    where e.project_id = pid and e.practice_type is not null
    union all
    select f -> 'properties' ->> 'practice', false, true
    from jsonb_array_elements(shapes) f
    where f -> 'properties' ->> 'practice' is not null
  ), agg as (
    select s.t, bool_or(s.lm) as lm, bool_or(s.mp) as mp
    from src s
    join public.practice_types pt on pt.id = s.t
    group by s.t
  )
  insert into public.project_practices (project_id, practice_type, from_load_model, from_map)
  select pid, a.t, a.lm, a.mp from agg a
  on conflict (project_id, practice_type) do update
    set from_load_model = excluded.from_load_model,
        from_map = excluded.from_map;

  -- Rows whose source went away.
  update public.project_practices pp
     set from_load_model = exists (
           select 1 from public.load_model_entries e
           where e.project_id = pid and e.practice_type = pp.practice_type),
         from_map = exists (
           select 1 from jsonb_array_elements(shapes) f
           where f -> 'properties' ->> 'practice' = pp.practice_type)
   where pp.project_id = pid;

  delete from public.project_practices pp
   where pp.project_id = pid
     and not pp.picked and not pp.from_load_model and not pp.from_map;
end;
$$;

revoke all on function public.sync_project_practices(uuid) from public, anon, authenticated;

-- Load model entries added, retagged, moved or deleted.
create or replace function public.load_model_entries_sync_practices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op in ('INSERT', 'UPDATE') then
    perform public.sync_project_practices(new.project_id);
  end if;
  if tg_op = 'DELETE' or (tg_op = 'UPDATE' and old.project_id <> new.project_id) then
    perform public.sync_project_practices(old.project_id);
  end if;
  return null;
end;
$$;

create trigger load_model_entries_sync_practices
  after insert or delete or update of practice_type, project_id on public.load_model_entries
  for each row execute function public.load_model_entries_sync_practices();

-- Map shapes saved.
create or replace function public.projects_sync_practices()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.sync_project_practices(new.id);
  return null;
end;
$$;

create trigger projects_sync_practices
  after insert or update of map_shapes on public.projects
  for each row execute function public.projects_sync_practices();

-- Staff unpick a practice: drop the row if nothing else holds it.
-- Marking one primary clears the project's other primary.
create or replace function public.project_practices_tidy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and not new.picked and not new.from_load_model and not new.from_map then
    delete from public.project_practices
     where project_id = new.project_id and practice_type = new.practice_type;
  end if;
  return null;
end;
$$;

create trigger project_practices_tidy
  after update of picked on public.project_practices
  for each row execute function public.project_practices_tidy();

create or replace function public.project_practices_one_primary()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_primary and (tg_op = 'INSERT' or not old.is_primary) then
    update public.project_practices
       set is_primary = false
     where project_id = new.project_id
       and practice_type <> new.practice_type
       and is_primary;
  end if;
  return new;
end;
$$;

create trigger project_practices_one_primary
  before insert or update of is_primary on public.project_practices
  for each row execute function public.project_practices_one_primary();

-- Fill it in for the projects that already exist.
do $$ begin perform public.sync_project_practices(p.id) from public.projects p; end $$;

-- Public map: practice types now come from project_practices (main practice
-- first). Same columns as before.
create or replace function public.public_projects()
returns table (
  id             uuid,
  name           text,
  description    text,
  latitude       double precision,
  longitude      double precision,
  stage          text,
  huc10_name     text,
  huc8_name      text,
  -- [{ "name": "Cover crop", "color": "#..." }], main practice first
  practices      jsonb,
  sediment_tons  numeric,
  phosphorus_lb  numeric,
  nitrogen_lb    numeric,
  -- object path in the project-covers bucket; sign it with createSignedUrls
  cover_path     text,
  -- [{ "path": "...", "caption": "..." }] in the project-images bucket, in order
  photos         jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id,
    p.name,
    p.description,
    p.latitude,
    p.longitude,
    (select st.name from public.stages st where st.id = p.stage_id),
    p.huc10_name,
    p.huc8_name,
    coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'color', t.color)
                       order by pp.is_primary desc, t.sort_order, t.name)
      from public.project_practices pp
      join public.practice_types t on t.id = pp.practice_type
      where pp.project_id = p.id
    ), '[]'::jsonb),
    l.sediment_tons,
    l.phosphorus_lb,
    l.nitrogen_lb,
    p.cover_path,
    coalesce((
      select jsonb_agg(jsonb_build_object('path', i.path, 'caption', i.caption) order by i.sort_order, i.created_at)
      from public.project_public_images i
      where i.project_id = p.id
    ), '[]'::jsonb)
  from public.projects p
  left join lateral (
    select sum(e.sediment_tons) as sediment_tons,
           sum(e.phosphorus_lb) as phosphorus_lb,
           sum(e.nitrogen_lb)   as nitrogen_lb
    from public.load_model_entries e
    where e.project_id = p.id
  ) l on true
  where p.is_public
    and p.latitude is not null
    and p.longitude is not null
  order by p.name;
$$;
