-- Photos staff pick for a project's public page ("Show on public site").
--
-- Like covers, each photo is picked from the project's Google Drive folder and
-- copied by the drive-folders Edge Function (service role) into the private
-- "project-images" Storage bucket, which also inserts and deletes these rows.
-- Admins can read the rows and bucket and edit a caption. Where the photos
-- appear on /public is not decided yet, so nothing here is open to anon.

create table public.project_public_images (
  id            uuid primary key default gen_random_uuid(),
  project_id    uuid not null references public.projects (id) on delete cascade,
  path          text not null unique,  -- object path in the project-images bucket
  drive_file_id text not null check (drive_file_id ~ '^[A-Za-z0-9_-]{10,}$'),
  caption       text,
  sort_order    integer not null default 0,
  created_at    timestamptz not null default now(),
  unique (project_id, drive_file_id)
);

create index project_public_images_project on public.project_public_images (project_id, sort_order, created_at);

alter table public.project_public_images enable row level security;

create policy "project_public_images: admins read"
  on public.project_public_images for select to authenticated
  using (public.is_admin());

create policy "project_public_images: admins edit captions"
  on public.project_public_images for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Only the caption and order can be changed from the browser.
revoke all on public.project_public_images from anon, authenticated;
grant select on public.project_public_images to authenticated;
grant update (caption, sort_order) on public.project_public_images to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-images', 'project-images', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "project-images: admins read"
  on storage.objects for select to authenticated
  using (bucket_id = 'project-images' and public.is_admin());
