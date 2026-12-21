create table if not exists public.user_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  webhook_url text,
  sheet_view_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_file_name text not null default 'Document',
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  status text not null default 'extracted'
    check (status in ('extracted', 'exported')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists invoices_user_created_at_idx
  on public.invoices (user_id, created_at desc);

alter table public.user_settings enable row level security;
alter table public.invoices enable row level security;

drop policy if exists "Users manage only their own settings" on public.user_settings;
create policy "Users manage only their own settings"
  on public.user_settings
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users manage only their own invoices" on public.invoices;
create policy "Users manage only their own invoices"
  on public.invoices
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on public.user_settings from anon;
revoke all on public.invoices from anon;
grant select, insert, update, delete on public.user_settings to authenticated;
grant select, insert, update, delete on public.invoices to authenticated;