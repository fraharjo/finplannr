-- FinPlannr v1 initial schema, RLS policies, and household RPCs
-- Mirrors canonical category/bucket definitions in src/lib/finance/seed-categories.ts

create extension if not exists pgcrypto;

-- ============================================================================
-- 1. Tables
-- ============================================================================

create table public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) > 0),
  created_at timestamptz not null default now()
);

create table public.household_members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  display_name text,
  avatar_url text,
  joined_at timestamptz not null default now(),
  constraint household_members_user_id_key unique (user_id)
);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  token text not null unique,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days'),
  used_at timestamptz,
  used_by uuid references auth.users(id) on delete set null
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  section text not null check (section in ('cashflow_monthly', 'cashflow_annual', 'neraca')),
  group_key text not null,
  group_label text not null,
  resume_bucket text not null check (
    resume_bucket in (
      'income',
      'savings',
      'insurance',
      'household',
      'social',
      'lifestyle',
      'debt_installment',
      'asset_liquid',
      'asset_invest',
      'asset_nonliquid',
      'debt_short',
      'debt_long'
    )
  ),
  is_default boolean not null default false,
  is_hidden boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint categories_household_section_group_key unique (household_id, section, group_key)
);

create table public.snapshots (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  year integer not null check (year >= 2000 and year <= 2100),
  month integer not null check (month >= 1 and month <= 12),
  created_at timestamptz not null default now(),
  constraint snapshots_household_year_month_key unique (household_id, year, month)
);

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  snapshot_id uuid references public.snapshots(id) on delete cascade,
  year integer check (year is null or (year >= 2000 and year <= 2100)),
  household_id uuid not null references public.households(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  amount bigint not null default 0 check (amount >= 0),
  is_mortgage boolean not null default false,
  is_deleted boolean not null default false,
  deleted_by uuid references auth.users(id) on delete set null,
  deleted_at timestamptz,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint entries_scope_check check (snapshot_id is not null or year is not null)
);

create table public.wallets (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  type text not null check (type in ('cash', 'bank', 'ewallet')),
  balance bigint not null default 0,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  snapshot_id uuid references public.snapshots(id) on delete set null,
  wallet_id uuid references public.wallets(id) on delete set null,
  target_wallet_id uuid references public.wallets(id) on delete set null,
  target_entry_id uuid references public.entries(id) on delete set null,
  entry_id uuid references public.entries(id) on delete set null,
  kind text not null check (kind in ('income', 'expense', 'transfer', 'cc_payment', 'adjustment')),
  payment_method text check (
    payment_method is null
    or payment_method in ('cash', 'debit', 'qris', 'credit_card', 'bank_transfer')
  ),
  merchant_or_note text,
  amount bigint not null check (kind = 'adjustment' or amount >= 0),
  admin_fee bigint not null default 0 check (admin_fee >= 0),
  tx_date date not null default (timezone('Asia/Jakarta', now())::date),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- 2. Indexes
-- ============================================================================

create index idx_household_members_household_id on public.household_members(household_id);
create index idx_invitations_household_id on public.invitations(household_id);
create index idx_categories_household_section on public.categories(household_id, section, sort_order);
create index idx_entries_household_snapshot on public.entries(household_id, snapshot_id);
create index idx_entries_household_year on public.entries(household_id, year) where snapshot_id is null;
create index idx_entries_category_id on public.entries(category_id);
create index idx_wallets_household_id on public.wallets(household_id);
create index idx_transactions_household_snapshot_date on public.transactions(household_id, snapshot_id, tx_date desc);
create index idx_transactions_wallet_id on public.transactions(wallet_id);

-- ============================================================================
-- 3. Triggers for updated_at & membership protection
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger trg_entries_set_updated_at
before update on public.entries
for each row
execute function public.set_updated_at();

create trigger trg_wallets_set_updated_at
before update on public.wallets
for each row
execute function public.set_updated_at();

create or replace function public.guard_household_member_immutable_fields()
returns trigger
language plpgsql
as $$
begin
  if (
    new.role is distinct from old.role
    or new.household_id is distinct from old.household_id
    or new.user_id is distinct from old.user_id
  ) then
    if coalesce(current_setting('finplannr.allow_membership_mutation', true), '') <> 'true'
       and auth.uid() is not null then
      raise exception 'Role, household_id, and user_id can only be changed via membership RPCs';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_guard_household_member_immutable_fields
before update on public.household_members
for each row
execute function public.guard_household_member_immutable_fields();

-- ============================================================================
-- 4. RLS Helper Functions
-- ============================================================================

create or replace function public.current_user_household_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select hm.household_id
  from public.household_members hm
  where hm.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.is_household_owner(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = auth.uid()
      and hm.role = 'owner'
  );
$$;

-- ============================================================================
-- 5. Row Level Security (RLS)
-- ============================================================================

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.invitations enable row level security;
alter table public.categories enable row level security;
alter table public.snapshots enable row level security;
alter table public.entries enable row level security;
alter table public.wallets enable row level security;
alter table public.transactions enable row level security;

-- households
create policy households_select_own
  on public.households for select
  to authenticated
  using (id = public.current_user_household_id());

create policy households_update_owner
  on public.households for update
  to authenticated
  using (id = public.current_user_household_id() and public.is_household_owner(id))
  with check (id = public.current_user_household_id() and public.is_household_owner(id));

create policy households_delete_owner
  on public.households for delete
  to authenticated
  using (id = public.current_user_household_id() and public.is_household_owner(id));

-- household_members (inserts must go through create_household_with_owner / accept_invitation)
create policy household_members_select_own
  on public.household_members for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy household_members_update_self
  on public.household_members for update
  to authenticated
  using (household_id = public.current_user_household_id() and user_id = auth.uid())
  with check (household_id = public.current_user_household_id() and user_id = auth.uid());

create policy household_members_delete_self_or_owner
  on public.household_members for delete
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (user_id = auth.uid() or public.is_household_owner(household_id))
  );

-- invitations (updates must go through accept_invitation)
create policy invitations_select_own
  on public.invitations for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy invitations_insert_own
  on public.invitations for insert
  to authenticated
  with check (
    household_id = public.current_user_household_id()
    and (created_by is null or created_by = auth.uid())
  );

create policy invitations_delete_own
  on public.invitations for delete
  to authenticated
  using (household_id = public.current_user_household_id());

-- categories (built-in default groups cannot be hard-deleted; hide via is_hidden)
create policy categories_select_own
  on public.categories for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy categories_insert_own
  on public.categories for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

create policy categories_update_own
  on public.categories for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

create policy categories_delete_custom_only
  on public.categories for delete
  to authenticated
  using (household_id = public.current_user_household_id() and not is_default);

-- snapshots
create policy snapshots_select_own
  on public.snapshots for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy snapshots_insert_own
  on public.snapshots for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

create policy snapshots_update_own
  on public.snapshots for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

create policy snapshots_delete_own
  on public.snapshots for delete
  to authenticated
  using (household_id = public.current_user_household_id());

-- entries
create policy entries_select_own
  on public.entries for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy entries_insert_own
  on public.entries for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

create policy entries_update_own
  on public.entries for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

create policy entries_delete_own
  on public.entries for delete
  to authenticated
  using (household_id = public.current_user_household_id());

-- wallets
create policy wallets_select_own
  on public.wallets for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy wallets_insert_own
  on public.wallets for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

create policy wallets_update_own
  on public.wallets for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

create policy wallets_delete_own
  on public.wallets for delete
  to authenticated
  using (household_id = public.current_user_household_id());

-- transactions
create policy transactions_select_own
  on public.transactions for select
  to authenticated
  using (household_id = public.current_user_household_id());

create policy transactions_insert_own
  on public.transactions for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

create policy transactions_update_own
  on public.transactions for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

create policy transactions_delete_own
  on public.transactions for delete
  to authenticated
  using (household_id = public.current_user_household_id());

-- ============================================================================
-- 6. Seed & Household RPCs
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
          and item.group_key = v_cat.group_key;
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
          and item.group_key = v_cat.group_key;
      end if;
    end if;
  end loop;
end;
$$;

create or replace function public.create_household_with_owner(
  p_name text,
  p_display_name text default null,
  p_avatar_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if trim(coalesce(p_name, '')) = '' then
    raise exception 'Household name is required';
  end if;

  if exists (
    select 1 from public.household_members hm where hm.user_id = v_user_id
  ) then
    raise exception 'User already belongs to a household';
  end if;

  insert into public.households (name)
  values (trim(p_name))
  returning id into v_household_id;

  insert into public.household_members (
    household_id,
    user_id,
    role,
    display_name,
    avatar_url
  )
  values (
    v_household_id,
    v_user_id,
    'owner',
    nullif(trim(coalesce(p_display_name, '')), ''),
    nullif(trim(coalesce(p_avatar_url, '')), '')
  );

  perform public.seed_household_defaults(v_household_id);

  return v_household_id;
end;
$$;

create or replace function public.accept_invitation(
  p_token text,
  p_display_name text default null,
  p_avatar_url text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_invite public.invitations%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if trim(coalesce(p_token, '')) = '' then
    raise exception 'Invitation token is required';
  end if;

  if exists (
    select 1 from public.household_members hm where hm.user_id = v_user_id
  ) then
    raise exception 'User already belongs to a household';
  end if;

  select *
    into v_invite
    from public.invitations i
   where i.token = p_token
     for update;

  if not found then
    raise exception 'Invitation not found';
  end if;

  if v_invite.used_at is not null then
    raise exception 'Invitation has already been used';
  end if;

  if v_invite.expires_at <= now() then
    raise exception 'Invitation has expired';
  end if;

  insert into public.household_members (
    household_id,
    user_id,
    role,
    display_name,
    avatar_url
  )
  values (
    v_invite.household_id,
    v_user_id,
    'member',
    nullif(trim(coalesce(p_display_name, '')), ''),
    nullif(trim(coalesce(p_avatar_url, '')), '')
  );

  update public.invitations
     set used_at = now(),
         used_by = v_user_id
   where id = v_invite.id;

  return v_invite.household_id;
end;
$$;

create or replace function public.get_invitation_details(p_token text)
returns table (
  household_name text,
  status text,
  expires_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_invite public.invitations%rowtype;
  v_household_name text;
begin
  select *
    into v_invite
    from public.invitations i
   where i.token = p_token;

  if not found then
    return query select null::text, 'not_found'::text, null::timestamptz;
    return;
  end if;

  select h.name
    into v_household_name
    from public.households h
   where h.id = v_invite.household_id;

  if v_invite.used_at is not null then
    return query select v_household_name, 'used'::text, v_invite.expires_at;
    return;
  end if;

  if v_invite.expires_at <= now() then
    return query select v_household_name, 'expired'::text, v_invite.expires_at;
    return;
  end if;

  return query select v_household_name, 'valid'::text, v_invite.expires_at;
end;
$$;

create or replace function public.transfer_household_ownership(p_new_owner_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_caller_id uuid := auth.uid();
  v_household_id uuid;
begin
  if v_caller_id is null then
    raise exception 'Authentication required';
  end if;

  select hm.household_id
    into v_household_id
    from public.household_members hm
   where hm.user_id = v_caller_id
     and hm.role = 'owner';

  if v_household_id is null then
    raise exception 'Only the current household owner can transfer ownership';
  end if;

  if p_new_owner_user_id = v_caller_id then
    raise exception 'New owner must be another household member';
  end if;

  if not exists (
    select 1
    from public.household_members hm
    where hm.household_id = v_household_id
      and hm.user_id = p_new_owner_user_id
  ) then
    raise exception 'Target user is not a member of this household';
  end if;

  perform set_config('finplannr.allow_membership_mutation', 'true', true);

  update public.household_members
     set role = 'member'
   where household_id = v_household_id
     and user_id = v_caller_id;

  update public.household_members
     set role = 'owner'
   where household_id = v_household_id
     and user_id = p_new_owner_user_id;
end;
$$;

-- ============================================================================
-- 7. Function Grants
-- ============================================================================

revoke all on function public.current_user_household_id() from public;
revoke all on function public.is_household_owner(uuid) from public;
revoke all on function public.seed_household_defaults(uuid) from public;
revoke all on function public.create_household_with_owner(text, text, text) from public;
revoke all on function public.accept_invitation(text, text, text) from public;
revoke all on function public.get_invitation_details(text) from public;
revoke all on function public.transfer_household_ownership(uuid) from public;

grant execute on function public.current_user_household_id() to authenticated;
grant execute on function public.is_household_owner(uuid) to authenticated;
grant execute on function public.seed_household_defaults(uuid) to authenticated;
grant execute on function public.create_household_with_owner(text, text, text) to authenticated;
grant execute on function public.accept_invitation(text, text, text) to authenticated;
grant execute on function public.get_invitation_details(text) to anon, authenticated;
grant execute on function public.transfer_household_ownership(uuid) to authenticated;
