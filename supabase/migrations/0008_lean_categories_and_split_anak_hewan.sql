-- FinPlannr: Lean Cashflow category labels, split Kebutuhan Anak & Hewan Peliharaan,
-- and trim unused 0-amount legacy rows to match the streamlined default table.

-- 1. Rename monthly category labels to lean labels
update public.categories
set group_label = case group_key
  when 'household' then 'Kebutuhan pokok'
  when 'debt_installment' then 'Tempat tinggal & cicilan'
  when 'savings' then 'Tabungan'
  when 'insurance' then 'Proteksi'
  when 'social' then 'Sosial'
  when 'lifestyle' then 'Gaya hidup'
  when 'children_pets' then 'Kebutuhan Anak'
  else group_label
end
where section = 'cashflow_monthly'
  and group_key in (
    'household',
    'debt_installment',
    'savings',
    'insurance',
    'social',
    'lifestyle',
    'children_pets'
  );

-- 2. Add separate 'Hewan Peliharaan' ('pets') category for every household
insert into public.categories (
  household_id,
  section,
  group_key,
  group_label,
  resume_bucket,
  is_default,
  is_hidden,
  sort_order
)
select
  h.id,
  'cashflow_monthly',
  'pets',
  'Hewan Peliharaan',
  'household',
  false,
  coalesce(not ((h.onboarding_meta->'situations') ? 'has_pets'), true),
  9
from public.households h
where not exists (
  select 1
  from public.categories c
  where c.household_id = h.id
    and c.section = 'cashflow_monthly'
    and c.group_key = 'pets'
);

-- 3. Soft-delete unused (amount = 0) legacy monthly rows that are NOT in the lean defaults
update public.entries e
set
  is_deleted = true,
  deleted_at = now()
from public.categories c
where e.category_id = c.id
  and c.section = 'cashflow_monthly'
  and e.snapshot_id is not null
  and e.is_deleted = false
  and e.amount = 0
  and not (
    (c.group_key = 'income' and e.name in ('Gaji Utama', 'Gaji Suami', 'Penghasilan Tambahan', 'Penghasilan Lain-Lain'))
    or (c.group_key = 'household' and e.name in ('Makan & Belanja Dapur', 'Makan & Minum', 'Makan Keluarga', 'Transportasi', 'Listrik', 'Air', 'Air/PAM', 'Internet & Pulsa', 'Langganan TV & Wifi'))
    or (c.group_key = 'debt_installment' and e.name in ('Sewa/Kos atau KPR', 'Rumah/Apartemen', 'Rumah/Apartemen (KPR)', 'Cicilan Kendaraan', 'Kendaraan', 'Kartu Kredit/Paylater', 'Kartu Kredit'))
    or (c.group_key = 'savings' and e.name in ('Dana Darurat', 'Tabungan/Investasi', 'Tabungan (Regular)', 'Tabungan'))
    or (c.group_key = 'insurance' and e.name in ('BPJS/Asuransi Kesehatan', 'Asuransi Kesehatan'))
    or (c.group_key = 'social' and e.name in ('Bantuan Orang Tua', 'Bantuan Keluarga/Orangtua', 'Zakat/Sedekah', 'Sedekah/Zakat/Perpuluhan'))
    or (c.group_key = 'lifestyle' and e.name in ('Hiburan & Langganan', 'Entertainment (Netflix/Spotify)'))
  );

-- 4. Hide Kebutuhan Anak ('children_pets') & Hewan Peliharaan ('pets') when empty/unused
update public.categories c
set is_hidden = true
where c.section = 'cashflow_monthly'
  and c.group_key in ('children_pets', 'pets')
  and not exists (
    select 1
    from public.entries e
    where e.category_id = c.id
      and e.is_deleted = false
      and e.amount > 0
  );

-- 5. Ensure create_household_with_onboarding creates 'pets' & applies lean labels for new signups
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

  -- Apply lean category labels
  update public.categories
  set group_label = case group_key
    when 'household' then 'Kebutuhan pokok'
    when 'debt_installment' then 'Tempat tinggal & cicilan'
    when 'savings' then 'Tabungan'
    when 'insurance' then 'Proteksi'
    when 'social' then 'Sosial'
    when 'lifestyle' then 'Gaya hidup'
    when 'children_pets' then 'Kebutuhan Anak'
    else group_label
  end
  where household_id = v_household_id
    and section = 'cashflow_monthly';

  -- Ensure separate 'Hewan Peliharaan' category exists
  insert into public.categories (
    household_id,
    section,
    group_key,
    group_label,
    resume_bucket,
    is_default,
    is_hidden,
    sort_order
  )
  select
    v_household_id,
    'cashflow_monthly',
    'pets',
    'Hewan Peliharaan',
    'household',
    false,
    true,
    9
  where not exists (
    select 1 from public.categories
    where household_id = v_household_id
      and section = 'cashflow_monthly'
      and group_key = 'pets'
  );

  if p_mode in ('solo', 'explore') then
    perform public.apply_solo_entry_labels(v_household_id);
  end if;

  return v_household_id;
end;
$$;

revoke all on function public.create_household_with_onboarding(text, text, jsonb, text, text) from public;
grant execute on function public.create_household_with_onboarding(text, text, jsonb, text, text) to authenticated;
