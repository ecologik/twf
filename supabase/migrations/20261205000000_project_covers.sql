-- Project cover images, picked from the project's Google Drive folder.
--
-- The drive-folders Edge Function (service account) copies the picked image
-- into the private "project-covers" Storage bucket and sets these columns with
-- the service role. Staff can't write them directly (no update grant), and
-- only admins can read the bucket, through signed URLs.

alter table public.projects
  add column cover_path text,          -- object path in the project-covers bucket
  add column cover_drive_file_id text  -- the Drive file it was copied from
    check (cover_drive_file_id is null or cover_drive_file_id ~ '^[A-Za-z0-9_-]{10,}$');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('project-covers', 'project-covers', false, 10485760, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

-- Admins may read (sign URLs for) covers. Writes happen only in the function.
create policy "project-covers: admins read"
  on storage.objects for select to authenticated
  using (bucket_id = 'project-covers' and public.is_admin());
