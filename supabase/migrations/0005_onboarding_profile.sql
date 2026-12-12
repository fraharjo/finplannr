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

  if p_mode not in ('solo', 'household', 'explore') then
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

revoke all on function public.save_household_onboarding(uuid, text, jsonb) from public;
grant execute on function public.save_household_onboarding(uuid, text, jsonb) to authenticated;
