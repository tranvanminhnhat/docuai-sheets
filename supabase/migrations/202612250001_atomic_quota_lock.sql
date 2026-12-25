-- Atomic monthly quota reservation & release RPCs
-- Prevents multi-device / concurrent batch race conditions from exceeding plan limits.
-- Looks up the caller's plan directly in public.subscriptions so clients cannot spoof limits.

create or replace function public.claim_monthly_usage_slot(target_period text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_id uuid := auth.uid();
  active_plan text := 'free';
  plan_limit integer := 30;
  next_count integer;
begin
  if caller_id is null then
    raise exception 'Not authenticated';
  end if;
  if target_period !~ '^[0-9]{4}-[0-9]{2}$' then
    raise exception 'Invalid period format';
  end if;

  select case
    when s.status = 'active' then s.plan
    else 'free'
  end
  into active_plan
  from public.subscriptions s
  where s.user_id = caller_id;

  plan_limit := case coalesce(active_plan, 'free')
    when 'starter' then 300
    when 'business' then 1500
    else 30
  end;

  -- Ensure the row exists without incrementing past zero
  insert into public.usage_monthly (user_id, period_month, extracted_count, updated_at)
  values (caller_id, target_period, 0, now())
  on conflict (user_id, period_month) do nothing;

  -- Atomically claim 1 slot only if strictly under plan_limit
  update public.usage_monthly
  set
    extracted_count = extracted_count + 1,
    updated_at = now()
  where user_id = caller_id
    and period_month = target_period
    and extracted_count < plan_limit
  returning extracted_count into next_count;

  -- Returns NULL if quota is already exhausted
  return next_count;
end;
$$;

create or replace function public.release_monthly_usage_slot(target_period text)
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

  update public.usage_monthly
  set
    extracted_count = greatest(0, extracted_count - 1),
    updated_at = now()
  where user_id = caller_id
    and period_month = target_period
  returning extracted_count into next_count;

  return coalesce(next_count, 0);
end;
$$;

revoke all on function public.claim_monthly_usage_slot(text) from public, anon;
revoke all on function public.release_monthly_usage_slot(text) from public, anon;
grant execute on function public.claim_monthly_usage_slot(text) to authenticated;
grant execute on function public.release_monthly_usage_slot(text) to authenticated;
