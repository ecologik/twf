-- Stages per program.
--
-- Until now every project moved through the same seven stages (a check on
-- projects.stage). TWF's programs each have their own steps, so stages are now
-- rows admins edit on /admin/stages:
--
--   * The default list (program_id is null) holds the seven stages from before.
--     Projects with no program use it, and so does any program that has no
--     stages of its own yet.
--   * A program gets its own list when an admin gives it one (the page starts
--     it as a copy of the default list). Deleting all of a program's stages
--     puts its projects back on the default list.
--
-- projects.stage (text) becomes projects.stage_id. The database keeps every
-- project on a stage of its own list: when its program changes, when a stage
-- is deleted, or when its program gets its own list, the project moves to the
-- stage with the same name, else the one at the same step (a deleted stage's
-- projects move back one step). is_closed marks the stage(s) that count as
-- "closed out" (left off when people are added to a program's open projects).
--
-- Admin only, like programs.

create table public.stages (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid references public.programs (id) on delete cascade,
  name        text not null check (length(btrim(name)) > 0),
  sort_order  integer not null default 100,
  is_closed   boolean not null default false,
  created_at  timestamptz not null default now()
);

comment on table public.stages is
  'Project stages. program_id null = the default list (projects with no program, or whose program has no stages of its own).';

create unique index stages_name_key
  on public.stages (coalesce(program_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(btrim(name)));
create index stages_program_idx on public.stages (program_id, sort_order);

alter table public.stages enable row level security;

create policy "stages: admins read"
  on public.stages for select to authenticated
  using (public.is_admin());

create policy "stages: admins insert"
  on public.stages for insert to authenticated
  with check (public.is_admin());

create policy "stages: admins update"
  on public.stages for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

create policy "stages: admins delete"
  on public.stages for delete to authenticated
  using (public.is_admin());

revoke all on public.stages from anon, authenticated;
grant select, insert, delete on public.stages to authenticated;
grant update (name, sort_order, is_closed) on public.stages to authenticated;

-- The default list: the seven stages projects used until now.
insert into public.stages (program_id, name, sort_order, is_closed) values
  (null, 'Planning',         10, false),
  (null, 'Design & permits', 20, false),
  (null, 'Contracted',       30, false),
  (null, 'Construction',     40, false),
  (null, 'Installed',        50, false),
  (null, 'Monitoring',       60, false),
  (null, 'Closed out',       70, true);

-- Which list a program's projects use: the program's own, or (null) the default.
create or replace function public.stage_list_of(p_program uuid, p_exclude uuid default null)
returns uuid
language sql
volatile -- sees rows deleted earlier in the same statement
security invoker
set search_path = ''
as $$
  select case
    when p_program is not null
     and p_program is distinct from nullif(current_setting('twf.default_for', true), '')::uuid
     and exists (
      select 1 from public.stages s where s.program_id = p_program and s.id is distinct from p_exclude
    ) then p_program
  end
$$;

-- The stage a project should be on, given the stage it is on (or was asked to
-- go to) and its program. p_exclude is a stage being deleted.
create or replace function public.fit_stage(p_from uuid, p_program uuid, p_exclude uuid default null)
returns uuid
language plpgsql
volatile -- sees rows deleted earlier in the same statement
security invoker
set search_path = ''
as $$
declare
  list uuid := public.stage_list_of(p_program, p_exclude);
  from_name text;
  from_list uuid;
  from_closed boolean;
  from_pos integer;
  n integer;
  result uuid;
begin
  -- Already on a stage of its list.
  if p_from is not null and p_from is distinct from p_exclude and exists (
    select 1 from public.stages s where s.id = p_from and s.program_id is not distinct from list
  ) then
    return p_from;
  end if;

  select s.name, s.program_id, s.is_closed into from_name, from_list, from_closed from public.stages s where s.id = p_from;
  if found then
    -- Same name in the new list.
    select s.id into result
    from public.stages s
    where s.program_id is not distinct from list
      and s.id is distinct from p_exclude
      and lower(btrim(s.name)) = lower(btrim(from_name))
    limit 1;
    if result is not null then
      return result;
    end if;

    -- A closed-out project stays closed out.
    if from_closed and p_from is distinct from p_exclude then
      select s.id into result
      from public.stages s
      where s.program_id is not distinct from list and s.id is distinct from p_exclude and s.is_closed
      order by s.sort_order, s.id
      limit 1;
      if result is not null then
        return result;
      end if;
    end if;

    -- Same step (0-based) in the new list; a deleted stage's projects go back one.
    select count(*) into from_pos
    from public.stages s, public.stages f
    where f.id = p_from
      and s.program_id is not distinct from from_list
      and (s.sort_order, s.id) < (f.sort_order, f.id);
    if p_from = p_exclude then
      from_pos := greatest(from_pos - 1, 0);
    end if;
    -- (an open project only lands on an open stage, if the list has any)
    select count(*) into n
    from public.stages s
    where s.program_id is not distinct from list and s.id is distinct from p_exclude
      and (from_closed or not s.is_closed);
    select s.id into result
    from public.stages s
    where s.program_id is not distinct from list and s.id is distinct from p_exclude
      and (from_closed or not s.is_closed)
    order by s.sort_order, s.id
    offset least(from_pos, greatest(n - 1, 0))
    limit 1;
    if result is not null then
      return result;
    end if;
  end if;

  -- Otherwise the first stage of the list.
  select s.id into result
  from public.stages s
  where s.program_id is not distinct from list and s.id is distinct from p_exclude
  order by s.sort_order, s.id
  limit 1;
  return result;
end;
$$;

-- Projects: stage_id replaces stage.
alter table public.projects
  add column stage_id uuid references public.stages (id);

update public.projects p
set stage_id = s.id
from public.stages s
where s.program_id is null
  and s.name = case p.stage
    when 'planning' then 'Planning'
    when 'design' then 'Design & permits'
    when 'contracted' then 'Contracted'
    when 'construction' then 'Construction'
    when 'installed' then 'Installed'
    when 'monitoring' then 'Monitoring'
    when 'closed' then 'Closed out'
  end;

-- Keep each project on a stage of its program's list. New projects start on
-- the list's first stage.
create or replace function public.projects_fit_stage()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  -- While a stage is being deleted (stages_before_delete), it doesn't count.
  new.stage_id := public.fit_stage(
    new.stage_id, new.program_id, nullif(current_setting('twf.deleting_stage', true), '')::uuid
  );
  if new.stage_id is null then
    raise exception 'There are no stages to put this project on. Add one on the Stages page.';
  end if;
  return new;
end;
$$;

create trigger projects_fit_stage
  before insert or update of program_id, stage_id on public.projects
  for each row execute function public.projects_fit_stage();

-- Any project left without a stage (none expected) goes to the first one.
update public.projects set stage_id = null where stage_id is null;

alter table public.projects alter column stage_id set not null;
create index projects_stage_id_idx on public.projects (stage_id);
grant update (stage_id) on public.projects to authenticated;

-- Deleting a stage moves its projects first (same name / one step back in
-- their list). The default list must keep at least one stage.
create or replace function public.stages_before_delete()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.program_id is null
     and not exists (select 1 from public.stages s where s.program_id is null and s.id <> old.id) then
    raise exception 'The default list needs at least one stage.';
  end if;
  perform set_config('twf.deleting_stage', old.id::text, true);
  update public.projects p
  set stage_id = public.fit_stage(old.id, p.program_id, old.id)
  where p.stage_id = old.id;
  perform set_config('twf.deleting_stage', '', true);
  return old;
end;
$$;

create trigger stages_before_delete
  before delete on public.stages
  for each row execute function public.stages_before_delete();

-- When a program gets its first stage(s), its projects move from the default
-- list onto the program's own list (same name, else same step).
create or replace function public.stages_after_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.program_id is not null then
    update public.projects p
    set stage_id = public.fit_stage(p.stage_id, p.program_id)
    where p.program_id = new.program_id
      and p.stage_id not in (select s.id from public.stages s where s.program_id = new.program_id);
  end if;
  return null;
end;
$$;

create trigger stages_after_insert
  after insert on public.stages
  for each row execute function public.stages_after_insert();

-- "Go back to the default stages" for a program: its projects move onto the
-- default list (same name, else closed out, else same step), then its own
-- stages are deleted. Runs as the caller, so only admins can use it.
create or replace function public.use_default_stages(p_program uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform set_config('twf.default_for', p_program::text, true);
  update public.projects p
  set stage_id = public.fit_stage(p.stage_id, p.program_id)
  where p.program_id = p_program;
  delete from public.stages s where s.program_id = p_program;
  perform set_config('twf.default_for', '', true);
end;
$$;

revoke all on function public.use_default_stages(uuid) from public, anon;
grant execute on function public.use_default_stages(uuid) to authenticated;

-- The public map shows the stage's name.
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
  -- [{ "name": "Cover crop", "color": "#..." }], from the map shapes and load model entries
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
      select jsonb_agg(jsonb_build_object('name', t.name, 'color', t.color) order by t.sort_order, t.name)
      from public.practice_types t
      where t.id in (
        select f ->> 'practice'
        from jsonb_array_elements(coalesce(p.map_shapes -> 'features', '[]'::jsonb)) f
        union
        select e.practice_type from public.load_model_entries e where e.project_id = p.id
      )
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

-- The old text column (and its check and index) goes.
alter table public.projects drop column stage;
