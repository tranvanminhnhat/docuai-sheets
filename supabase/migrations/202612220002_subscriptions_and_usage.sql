-- Free-First SMB Plans, Monthly Usage Quota & Upgrade Requests

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'starter', 'business')),
  status text not null default 'active' check (status in ('active', 'past_due', 'canceled')),
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.usage_monthly (
  user_id uuid not null references auth.users (id) on delete cascade,
  period_month text not null check (period_month ~ '^[0-9]{4}-[0-9]{2}$'),
  extracted_count integer not null default 0 check (extracted_count >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_month)
);

create table if not exists public.upgrade_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  requested_plan text not null check (requested_plan in ('starter', 'business')),
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'declined')),
  created_at timestamptz not null default now()
);

create index if not exists upgrade_requests_user_created_at_idx
  on public.upgrade_requests (user_id, created_at desc);

alter table public.subscriptions enable row level security;
alter table public.usage_monthly enable row level security;
alter table public.upgrade_requests enable row level security;

-- Subscriptions: users can ONLY read their own plan (never self-upgrade!)
drop policy if exists "Users read only their own subscription" on public.subscriptions;
create policy "Users read only their own subscription"
  on public.subscriptions
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Usage: users can ONLY read their own usage (increment happens via SECURITY DEFINER RPC)
drop policy if exists "Users read only their own usage" on public.usage_monthly;
create policy "Users read only their own usage"
  on public.usage_monthly
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Upgrade requests: users can read and create their own requests
drop policy if exists "Users read their own upgrade requests" on public.upgrade_requests;
create policy "Users read their own upgrade requests"
  on public.upgrade_requests
  for select
  to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users create their own upgrade requests" on public.upgrade_requests;
create policy "Users create their own upgrade requests"
  on public.upgrade_requests
  for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on public.subscriptions from anon, authenticated;
revoke all on public.usage_monthly from anon, authenticated;
revoke all on public.upgrade_requests from anon, authenticated;

grant select on public.subscriptions to authenticated;
grant select on public.usage_monthly to authenticated;
grant select, insert on public.upgrade_requests to authenticated;

-- Atomic helper RPC so the authenticated server route can increment ONLY the caller's usage count
create or replace function public.increment_monthly_usage(target_period text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  next_count integer;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if target_period !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Invalid period format';
  end if;

  insert into public.usage_monthly (user_id, period_month, extracted_count, updated_at)
  values (caller_id, target_period, 1, now())
  on conflict (user_id, period_month)
  do update set
    extracted_count = public.usage_monthly.extracted_count + 1,
    updated_at = now()
  returning extracted_count into next_count;

  return next_count;
end;
$$;

revoke all on function public.increment_monthly_usage(text) from public, anon;
grant execute on function public.increment_monthly_usage(text) to authenticated;
