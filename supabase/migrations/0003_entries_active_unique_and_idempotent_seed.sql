-- FinPlannr migration 0003: Partial unique indexes for active entries and
-- idempotent default entry seeding under concurrent first-visit requests.

-- ============================================================================
-- 1. Partial Unique Indexes on Active Entries (is_deleted = false)
-- ============================================================================

create unique index if not exists idx_entries_active_snapshot_unique_name
  on public.entries (household_id, snapshot_id, category_id, lower(trim(name)))
  where is_deleted = false and snapshot_id is not null;

create unique index if not exists idx_entries_active_annual_unique_name
  on public.entries (household_id, year, category_id, lower(trim(name)))
  where is_deleted = false and snapshot_id is null;

-- ============================================================================
-- 2. Idempotent seed_household_defaults() under concurrent seeding
-- ============================================================================

create or replace function public.seed_household_defaults(p_household_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now_jakarta timestamp := timezone('Asia/Jakarta', now());
  v_year integer := extract(year from v_now_jakarta)::integer;
  v_month integer := extract(month from v_now_jakarta)::integer;
  v_snapshot_id uuid;
  v_cat record;
begin
  if auth.uid() is not null and not exists (
    select 1
    from public.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = auth.uid()
  ) then
    raise exception 'Not authorized to seed this household';
  end if;

  if not exists (select 1 from public.households h where h.id = p_household_id) then
    raise exception 'Household not found';
  end if;

  -- Seed the 15 canonical groups matching src/lib/finance/seed-categories.ts verbatim.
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
  values
    (p_household_id, 'cashflow_monthly', 'income', 'Penghasilan', 'income', true, false, 1),
    (p_household_id, 'cashflow_monthly', 'savings', 'Tabungan & Investasi', 'savings', true, false, 2),
    (p_household_id, 'cashflow_monthly', 'insurance', 'Premi Asuransi', 'insurance', true, false, 3),
    (p_household_id, 'cashflow_monthly', 'household', 'Pengeluaran Rumah Tangga', 'household', true, false, 4),
    (p_household_id, 'cashflow_monthly', 'children_pets', 'Kebutuhan Anak/Hewan', 'household', true, false, 5),
    (p_household_id, 'cashflow_monthly', 'social', 'Keluarga / Sosial', 'social', true, false, 6),
    (p_household_id, 'cashflow_monthly', 'lifestyle', 'Pribadi / Lifestyle', 'lifestyle', true, false, 7),
    (p_household_id, 'cashflow_monthly', 'debt_installment', 'Cicilan / Angsuran', 'debt_installment', true, false, 8),
    (p_household_id, 'cashflow_annual', 'annual_income', 'Penghasilan Tahunan', 'income', true, false, 9),
    (p_household_id, 'cashflow_annual', 'annual_expense', 'Pengeluaran Tahunan', 'household', true, false, 10),
    (p_household_id, 'neraca', 'asset_liquid', 'Aset Lancar', 'asset_liquid', true, false, 11),
    (p_household_id, 'neraca', 'asset_invest', 'Aset Investasi', 'asset_invest', true, false, 12),
    (p_household_id, 'neraca', 'asset_nonliquid', 'Aset Tidak Lancar', 'asset_nonliquid', true, false, 13),
    (p_household_id, 'neraca', 'debt_short', 'Utang Jangka Pendek', 'debt_short', true, false, 14),
    (p_household_id, 'neraca', 'debt_long', 'Utang Jangka Panjang', 'debt_long', true, false, 15)
  on conflict (household_id, section, group_key) do nothing;

  -- Ensure current month snapshot exists
  insert into public.snapshots (household_id, year, month)
  values (p_household_id, v_year, v_month)
  on conflict (household_id, year, month) do nothing;

  select s.id
    into v_snapshot_id
    from public.snapshots s
   where s.household_id = p_household_id
     and s.year = v_year
     and s.month = v_month;

  -- Seed default line items for the initial snapshot / annual year if none exist yet for each category.
  for v_cat in
    select id, section, group_key
    from public.categories
    where household_id = p_household_id
      and is_default = true
    order by sort_order
  loop
    if v_cat.section in ('cashflow_monthly', 'neraca') then
      if not exists (
        select 1
        from public.entries e
        where e.household_id = p_household_id
          and e.snapshot_id = v_snapshot_id
          and e.category_id = v_cat.id
      ) then
        insert into public.entries (
          snapshot_id,
          year,
          household_id,
          category_id,
          name,
          amount,
          is_mortgage
        )
        select
          v_snapshot_id,
          null,
          p_household_id,
          v_cat.id,
          item.name,
          0,
          item.is_mortgage
        from (
          values
            -- cashflow_monthly: income
            ('cashflow_monthly', 'income', 'Gaji Suami', false),
            ('cashflow_monthly', 'income', 'Gaji Istri', false),
            ('cashflow_monthly', 'income', 'Penghasilan Lain-Lain', false),
            -- cashflow_monthly: savings
            ('cashflow_monthly', 'savings', 'Tabungan (Regular)', false),
            ('cashflow_monthly', 'savings', 'Tabungan Kesehatan', false),
            ('cashflow_monthly', 'savings', 'Tabungan Rumah/Kendaraan', false),
            ('cashflow_monthly', 'savings', 'Tabungan Pendidikan Anak', false),
            ('cashflow_monthly', 'savings', 'Reksadana', false),
            ('cashflow_monthly', 'savings', 'Pembelian Saham', false),
            ('cashflow_monthly', 'savings', 'Deposito', false),
            -- cashflow_monthly: insurance
            ('cashflow_monthly', 'insurance', 'Asuransi Jiwa', false),
            ('cashflow_monthly', 'insurance', 'Asuransi Kesehatan', false),
            ('cashflow_monthly', 'insurance', 'Asuransi Kendaraan', false),
            ('cashflow_monthly', 'insurance', 'Asuransi Rumah', false),
            ('cashflow_monthly', 'insurance', 'Asuransi Kecelakaan', false),
            ('cashflow_monthly', 'insurance', 'Asuransi Lain-lain', false),
            -- cashflow_monthly: household
            ('cashflow_monthly', 'household', 'Makan Keluarga', false),
            ('cashflow_monthly', 'household', 'Listrik', false),
            ('cashflow_monthly', 'household', 'Telepon', false),
            ('cashflow_monthly', 'household', 'Air/PAM', false),
            ('cashflow_monthly', 'household', 'Langganan TV & Wifi', false),
            ('cashflow_monthly', 'household', 'Gas', false),
            ('cashflow_monthly', 'household', 'Iuran Kebersihan/Keamanan', false),
            ('cashflow_monthly', 'household', 'Laundry', false),
            ('cashflow_monthly', 'household', 'Gaji PRT/Supir/Satpam', false),
            ('cashflow_monthly', 'household', 'Bensin', false),
            ('cashflow_monthly', 'household', 'Tol', false),
            ('cashflow_monthly', 'household', 'Parkir', false),
            ('cashflow_monthly', 'household', 'Kendaraan Umum', false),
            ('cashflow_monthly', 'household', 'Perawatan Kendaraan', false),
            ('cashflow_monthly', 'household', 'Arisan', false),
            ('cashflow_monthly', 'household', 'Lain-lain', false),
            -- cashflow_monthly: children_pets
            ('cashflow_monthly', 'children_pets', 'Uang Sekolah', false),
            ('cashflow_monthly', 'children_pets', 'Les Tambahan', false),
            ('cashflow_monthly', 'children_pets', 'Makan Siang', false),
            ('cashflow_monthly', 'children_pets', 'Jajan', false),
            ('cashflow_monthly', 'children_pets', 'Transportasi/Antar Jemput', false),
            ('cashflow_monthly', 'children_pets', 'Pakaian & Printilan', false),
            ('cashflow_monthly', 'children_pets', 'Kesehatan (Obat & Dokter)', false),
            ('cashflow_monthly', 'children_pets', 'Susu', false),
            ('cashflow_monthly', 'children_pets', 'Pampers', false),
            ('cashflow_monthly', 'children_pets', 'Mainan', false),
            ('cashflow_monthly', 'children_pets', 'Pulsa HP Anak', false),
            -- cashflow_monthly: social
            ('cashflow_monthly', 'social', 'Bantuan Keluarga/Orangtua', false),
            ('cashflow_monthly', 'social', 'Bantuan Adik/dll', false),
            ('cashflow_monthly', 'social', 'Hadiah Perkawinan/Ultah', false),
            ('cashflow_monthly', 'social', 'Arisan', false),
            ('cashflow_monthly', 'social', 'Sedekah/Zakat/Perpuluhan', false),
            ('cashflow_monthly', 'social', 'Lain-lain', false),
            -- cashflow_monthly: lifestyle
            ('cashflow_monthly', 'lifestyle', 'Hobi', false),
            ('cashflow_monthly', 'lifestyle', 'Fashion', false),
            ('cashflow_monthly', 'lifestyle', 'Aktivitas/Gym', false),
            ('cashflow_monthly', 'lifestyle', 'Kosmetik/Skincare', false),
            ('cashflow_monthly', 'lifestyle', 'Salon/Pijat', false),
            ('cashflow_monthly', 'lifestyle', 'Entertainment (Netflix/Spotify)', false),
            ('cashflow_monthly', 'lifestyle', 'Handphone', false),
            ('cashflow_monthly', 'lifestyle', 'Makan di luar/Ngopi', false),
            ('cashflow_monthly', 'lifestyle', 'Rokok', false),
            ('cashflow_monthly', 'lifestyle', 'Koran/Buku', false),
            ('cashflow_monthly', 'lifestyle', 'Top-up E-Wallet', false),
            ('cashflow_monthly', 'lifestyle', 'Subscriber', false),
            ('cashflow_monthly', 'lifestyle', 'Lain-lain', false),
            -- cashflow_monthly: debt_installment
            ('cashflow_monthly', 'debt_installment', 'Rumah/Apartemen', true),
            ('cashflow_monthly', 'debt_installment', 'Kendaraan', false),
            ('cashflow_monthly', 'debt_installment', 'Kartu Kredit', false),
            ('cashflow_monthly', 'debt_installment', 'KTA', false),
            ('cashflow_monthly', 'debt_installment', 'Lain-lain', false),
            -- neraca: asset_liquid ('Dompet' is live-synced from wallets in active month)
            ('neraca', 'asset_liquid', 'Deposito', false),
            ('neraca', 'asset_liquid', 'Nilai Tunai Asuransi', false),
            ('neraca', 'asset_liquid', 'Emas/Logam Berharga', false),
            -- neraca: asset_invest
            ('neraca', 'asset_invest', 'Reksadana Pasar Uang', false),
            ('neraca', 'asset_invest', 'Reksadana Pendapatan Tetap', false),
            ('neraca', 'asset_invest', 'Reksadana Campuran', false),
            ('neraca', 'asset_invest', 'Reksadana Saham', false),
            ('neraca', 'asset_invest', 'Obligasi', false),
            ('neraca', 'asset_invest', 'ORI', false),
            ('neraca', 'asset_invest', 'SBN/Sukuk', false),
            ('neraca', 'asset_invest', 'Portofolio Saham', false),
            -- neraca: asset_nonliquid
            ('neraca', 'asset_nonliquid', 'Perhiasan', false),
            ('neraca', 'asset_nonliquid', 'Piutang', false),
            ('neraca', 'asset_nonliquid', 'Barang Pribadi', false),
            ('neraca', 'asset_nonliquid', 'Rumah (ditempati)', false),
            ('neraca', 'asset_nonliquid', 'Rumah (tidak ditempati)', false),
            ('neraca', 'asset_nonliquid', 'Tanah', false),
            ('neraca', 'asset_nonliquid', 'Apartemen', false),
            ('neraca', 'asset_nonliquid', 'Nilai Bersih Bisnis', false),
            ('neraca', 'asset_nonliquid', 'Mobil', false),
            ('neraca', 'asset_nonliquid', 'Motor', false),
            -- neraca: debt_short
            ('neraca', 'debt_short', 'Kartu Kredit', false),
            ('neraca', 'debt_short', 'Pinjaman Pribadi', false),
            ('neraca', 'debt_short', 'Pinjaman Mobil', false),
            ('neraca', 'debt_short', 'Pinjaman KTA', false),
            ('neraca', 'debt_short', 'Pinjaman Lainnya', false),
            -- neraca: debt_long
            ('neraca', 'debt_long', 'Pinjaman Rumah', false),
            ('neraca', 'debt_long', 'Pinjaman Apartemen', false),
            ('neraca', 'debt_long', 'Pinjaman Lunak Perusahaan', false),
            ('neraca', 'debt_long', 'Pinjaman Lainnya', false)
        ) as item(section, group_key, name, is_mortgage)
        where item.section = v_cat.section
          and item.group_key = v_cat.group_key
        on conflict do nothing;
      end if;
    elsif v_cat.section = 'cashflow_annual' then
      if not exists (
        select 1
        from public.entries e
        where e.household_id = p_household_id
          and e.snapshot_id is null
          and e.year = v_year
          and e.category_id = v_cat.id
      ) then
        insert into public.entries (
          snapshot_id,
          year,
          household_id,
          category_id,
          name,
          amount,
          is_mortgage
        )
        select
          null,
          v_year,
          p_household_id,
          v_cat.id,
          item.name,
          0,
          false
        from (
          values
            ('cashflow_annual', 'annual_income', 'Bonus'),
            ('cashflow_annual', 'annual_income', 'Insentif'),
            ('cashflow_annual', 'annual_income', 'Uang Cuti'),
            ('cashflow_annual', 'annual_income', 'THR'),
            ('cashflow_annual', 'annual_expense', 'Asuransi Kendaraan'),
            ('cashflow_annual', 'annual_expense', 'Asuransi Rumah'),
            ('cashflow_annual', 'annual_expense', 'Asuransi Jiwa'),
            ('cashflow_annual', 'annual_expense', 'Belanja Hari Raya'),
            ('cashflow_annual', 'annual_expense', 'Uang Tahunan Sekolah Anak'),
            ('cashflow_annual', 'annual_expense', 'Liburan'),
            ('cashflow_annual', 'annual_expense', 'PBB'),
            ('cashflow_annual', 'annual_expense', 'STNK/Pajak Kendaraan'),
            ('cashflow_annual', 'annual_expense', 'Zakat Fitrah'),
            ('cashflow_annual', 'annual_expense', 'Qurban'),
            ('cashflow_annual', 'annual_expense', 'Lain-lain')
        ) as item(section, group_key, name)
        where item.section = v_cat.section
          and item.group_key = v_cat.group_key
        on conflict do nothing;
      end if;
    end if;
  end loop;
end;
$$;
