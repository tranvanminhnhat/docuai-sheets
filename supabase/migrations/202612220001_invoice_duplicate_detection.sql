alter table public.invoices
  add column if not exists file_hash text,
  add column if not exists duplicate_key text,
  add column if not exists is_duplicate boolean not null default false,
  add column if not exists duplicate_of_id uuid references public.invoices (id) on delete set null;

create index if not exists invoices_user_file_hash_idx
  on public.invoices (user_id, file_hash);

create index if not exists invoices_user_duplicate_key_idx
  on public.invoices (user_id, duplicate_key);
