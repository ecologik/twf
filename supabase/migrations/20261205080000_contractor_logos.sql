-- A logo for each contracting company, uploaded by admins from their computer.
--
-- The browser shrinks the image (to at most 400px, PNG so transparent logos
-- stay transparent) and uploads it to the private "contractor-logos" Storage
-- bucket at <contractor id>/<time>.png, then sets contractors.logo_path.
-- Only admins can read (through signed URLs) or write it.

alter table public.contractors add column logo_path text;  -- object path in the contractor-logos bucket

grant update (logo_path) on public.contractors to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('contractor-logos', 'contractor-logos', false, 5242880, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "contractor-logos: admins read"
  on storage.objects for select to authenticated
  using (bucket_id = 'contractor-logos' and public.is_admin());

create policy "contractor-logos: admins upload"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'contractor-logos' and public.is_admin());

create policy "contractor-logos: admins replace"
  on storage.objects for update to authenticated
  using (bucket_id = 'contractor-logos' and public.is_admin())
  with check (bucket_id = 'contractor-logos' and public.is_admin());

create policy "contractor-logos: admins delete"
  on storage.objects for delete to authenticated
  using (bucket_id = 'contractor-logos' and public.is_admin());
