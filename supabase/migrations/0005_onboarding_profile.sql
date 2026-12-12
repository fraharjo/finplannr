-- FinPlannr v1.1: Guided Onboarding workspace mode & metadata

alter table public.households
  add column if not exists mode text not null default 'household'
  check (mode in ('solo', 'household', 'explore'));

alter table public.households
  add column if not exists onboarding_meta jsonb;

create or replace function public.save_household_onboarding(
  p_household_id uuid,
  p_mode text,
  p_onboarding_meta jsonb default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_mode is null or p_mode not in ('solo', 'household', 'explore') then
    raise exception 'Invalid workspace mode';
  end if;

  if not public.is_household_owner(p_household_id) then
    raise exception 'Only the household owner can update onboarding profile';
  end if;

  update public.households
  set
    mode = p_mode,
    onboarding_meta = p_onboarding_meta
  where id = p_household_id;
end;
$$;

create or replace function public.create_household_with_onboarding(
  p_name text,
  p_mode text default 'household',
  p_onboarding_meta jsonb default null,
  p_display_name text default null,
  p_avatar_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_household_id uuid;
begin
  if p_mode is null or p_mode not in ('solo', 'household', 'explore') then
    raise exception 'Invalid workspace mode';
  end if;

  v_household_id := public.create_household_with_owner(
    p_name,
    p_display_name,
    p_avatar_url
  );

  update public.households
  set
    mode = p_mode,
    onboarding_meta = p_onboarding_meta
  where id = v_household_id;

  return v_household_id;
end;
$$;

revoke all on function public.save_household_onboarding(uuid, text, jsonb) from public;
grant execute on function public.save_household_onboarding(uuid, text, jsonb) to authenticated;

revoke all on function public.create_household_with_onboarding(text, text, jsonb, text, text) from public;
grant execute on function public.create_household_with_onboarding(text, text, jsonb, text, text) to authenticated;
