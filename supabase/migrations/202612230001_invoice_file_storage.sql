-- Private per-account invoice file storage for side-by-side verification

alter table public.invoices
  add column if not exists source_file_path text,
  add column if not exists source_mime_type text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoice-files',
  'invoice-files',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf']
)
on conflict (id) do nothing;

-- Strict per-user folder isolation: <auth.uid()>/<filename>
drop policy if exists "Users upload only to their own invoice folder" on storage.objects;
create policy "Users upload only to their own invoice folder"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'invoice-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users read only their own invoice files" on storage.objects;
create policy "Users read only their own invoice files"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'invoice-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users delete only their own invoice files" on storage.objects;
create policy "Users delete only their own invoice files"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'invoice-files'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
