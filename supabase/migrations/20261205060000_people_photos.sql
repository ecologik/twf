-- A photo for each person, uploaded by admins from their computer.
--
-- The browser shrinks the image (to at most 600px, JPEG) and uploads it to the
-- private "people-photos" Storage bucket at <person id>/<time>.jpg, then sets
-- people.photo_path. Only admins can read (through signed URLs) or write it.

alter table public.people add column photo_path text;  -- object path in the people-photos bucket

grant update (photo_path) on public.people to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('people-photos', 'people-photos', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "people-photos: admins read"
  on storage.objects for select to authenticated
  using (bucket_id = 'people-photos' and public.is_admin());

create policy "people-photos: admins upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'people-photos' and public.is_admin());

create policy "people-photos: admins replace"
  on storage.objects for update to authenticated
  using (bucket_id = 'people-photos' and public.is_admin())
  with check (bucket_id = 'people-photos' and public.is_admin());

create policy "people-photos: admins delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'people-photos' and public.is_admin());
