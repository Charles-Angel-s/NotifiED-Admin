-- Run once in the Supabase SQL Editor to enable event poster uploads.
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'event-posters',
  'event-posters',
  true,
  5242880,
  array['image/png', 'image/jpeg', 'image/webp']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Event posters are publicly readable" on storage.objects;
create policy "Event posters are publicly readable"
on storage.objects for select to public
using (bucket_id = 'event-posters');

drop policy if exists "Organizers upload their event posters" on storage.objects;
create policy "Organizers upload their event posters"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'event-posters'
  and (storage.foldername(name))[1] = auth.uid()::text
  and public.is_organizer()
);
