-- Public site: show each public project's picked photos in its drawer.
--
-- public_projects() gains photos (path + caption, in order). The
-- project-images bucket stays private: anyone may read (sign URLs for) a photo
-- only while it belongs to a project with is_public = true.

drop function if exists public.public_projects();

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
    p.stage,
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

comment on function public.public_projects() is
  'The public map''s only view of projects: safe columns of is_public projects. Callable without signing in.';

revoke all on function public.public_projects() from public;
grant execute on function public.public_projects() to anon, authenticated;

create or replace function public.is_public_image(object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.project_public_images i
    join public.projects p on p.id = i.project_id
    where p.is_public and i.path = object_name
  )
$$;

revoke all on function public.is_public_image(text) from public;
grant execute on function public.is_public_image(text) to anon, authenticated;

create policy "project-images: anyone reads public projects' photos"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'project-images' and public.is_public_image(name));
