-- FinPlannr: Use solo-friendly default entry labels (Gaji Utama, Makan & Minum)
-- when workspace mode is 'solo' or 'explore'.

create or replace function public.apply_solo_entry_labels(p_household_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Rename 'Gaji Suami' -> 'Gaji Utama' if 'Gaji Utama' does not already exist
  update public.entries e
  set name = 'Gaji Utama'
  where e.household_id = p_household_id
    and e.is_deleted = false
    and e.name = 'Gaji Suami'
    and not exists (
      select 1
      from public.entries other
      where other.household_id = e.household_id
        and other.category_id = e.category_id
        and other.snapshot_id is not distinct from e.snapshot_id
        and other.year is not distinct from e.year
        and other.is_deleted = false
        and other.name = 'Gaji Utama'
    );

  -- Remove unused 'Gaji Istri' (only when still 0)
  update public.entries e
  set
    is_deleted = true,
    deleted_at = now()
  where e.household_id = p_household_id
    and e.is_deleted = false
    and e.name = 'Gaji Istri'
    and e.amount = 0;

  -- Rename 'Makan Keluarga' -> 'Makan & Minum' if not already present
  update public.entries e
  set name = 'Makan & Minum'
  where e.household_id = p_household_id
    and e.is_deleted = false
    and e.name = 'Makan Keluarga'
    and not exists (
      select 1
      from public.entries other
      where other.household_id = e.household_id
        and other.category_id = e.category_id
        and other.snapshot_id is not distinct from e.snapshot_id
        and other.year is not distinct from e.year
        and other.is_deleted = false
        and other.name = 'Makan & Minum'
    );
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

  if p_mode in ('solo', 'explore') then
    perform public.apply_solo_entry_labels(v_household_id);
  end if;

  return v_household_id;
end;
$$;

revoke all on function public.apply_solo_entry_labels(uuid) from public;
revoke all on function public.create_household_with_onboarding(text, text, jsonb, text, text) from public;
grant execute on function public.create_household_with_onboarding(text, text, jsonb, text, text) to authenticated;

-- Backfill existing solo/explore households created before 0006
do $$
declare
  r record;
begin
  for r in
    select id from public.households where mode in ('solo', 'explore')
  loop
    perform public.apply_solo_entry_labels(r.id);
  end loop;
end;
$$;
