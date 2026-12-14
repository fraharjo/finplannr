-- FinPlannr Wave 3: Ownership Scope (Pribadi vs Bersama) & Recurring Bills / Installments

-- 1. Ownership scope on wallets & transactions
alter table public.wallets
  add column if not exists scope text not null default 'shared'
  check (scope in ('shared', 'personal'));

alter table public.wallets
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

alter table public.transactions
  add column if not exists scope text not null default 'shared'
  check (scope in ('shared', 'personal'));

alter table public.transactions
  add column if not exists owner_user_id uuid references auth.users(id) on delete set null;

create index if not exists idx_wallets_household_scope
  on public.wallets(household_id, scope);

create index if not exists idx_transactions_household_scope_date
  on public.transactions(household_id, scope, tx_date desc);

-- 2. Recurring bills & installment tracker
create table if not exists public.recurring_bills (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 80),
  kind text not null default 'expense' check (kind in ('expense', 'income')),
  amount bigint not null check (amount > 0),
  due_day integer not null check (due_day between 1 and 31),
  wallet_id uuid references public.wallets(id) on delete set null,
  entry_id uuid references public.entries(id) on delete set null,
  total_installments integer check (total_installments is null or total_installments > 0),
  paid_installments integer not null default 0 check (paid_installments >= 0),
  last_paid_period text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_recurring_bills_household_active
  on public.recurring_bills(household_id, is_active, due_day asc);

drop trigger if exists trg_recurring_bills_set_updated_at on public.recurring_bills;
create trigger trg_recurring_bills_set_updated_at
  before update on public.recurring_bills
  for each row execute function public.set_updated_at();

alter table public.recurring_bills enable row level security;

drop policy if exists recurring_bills_select_own on public.recurring_bills;
create policy recurring_bills_select_own
  on public.recurring_bills for select
  to authenticated
  using (household_id = public.current_user_household_id());

drop policy if exists recurring_bills_insert_own on public.recurring_bills;
create policy recurring_bills_insert_own
  on public.recurring_bills for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

drop policy if exists recurring_bills_update_own on public.recurring_bills;
create policy recurring_bills_update_own
  on public.recurring_bills for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

drop policy if exists recurring_bills_delete_own on public.recurring_bills;
create policy recurring_bills_delete_own
  on public.recurring_bills for delete
  to authenticated
  using (household_id = public.current_user_household_id());

grant select, insert, update, delete on table public.recurring_bills to authenticated;
