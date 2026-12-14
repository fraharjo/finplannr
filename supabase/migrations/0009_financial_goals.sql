-- FinPlannr Wave 2: Financial Goals (Tujuan Keuangan)

create table if not exists public.financial_goals (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 1 and 80),
  category text not null default 'custom' check (
    category in (
      'emergency_fund',
      'home',
      'education',
      'investment',
      'vacation',
      'debt_free',
      'custom'
    )
  ),
  target_amount bigint not null check (target_amount > 0),
  current_amount bigint not null default 0 check (current_amount >= 0),
  target_date date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_financial_goals_household_id
  on public.financial_goals(household_id, created_at desc);

drop trigger if exists trg_financial_goals_set_updated_at on public.financial_goals;
create trigger trg_financial_goals_set_updated_at
  before update on public.financial_goals
  for each row execute function public.set_updated_at();

alter table public.financial_goals enable row level security;

drop policy if exists financial_goals_select_own on public.financial_goals;
create policy financial_goals_select_own
  on public.financial_goals for select
  to authenticated
  using (household_id = public.current_user_household_id());

drop policy if exists financial_goals_insert_own on public.financial_goals;
create policy financial_goals_insert_own
  on public.financial_goals for insert
  to authenticated
  with check (household_id = public.current_user_household_id());

drop policy if exists financial_goals_update_own on public.financial_goals;
create policy financial_goals_update_own
  on public.financial_goals for update
  to authenticated
  using (household_id = public.current_user_household_id())
  with check (household_id = public.current_user_household_id());

drop policy if exists financial_goals_delete_own on public.financial_goals;
create policy financial_goals_delete_own
  on public.financial_goals for delete
  to authenticated
  using (household_id = public.current_user_household_id());

grant select, insert, update, delete on table public.financial_goals to authenticated;
