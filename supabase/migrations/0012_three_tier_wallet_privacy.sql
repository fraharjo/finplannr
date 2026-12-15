-- FinPlannr Wave 5: 3-Tier Wallet Privacy (shared / balance_only / personal) with Strict Household RLS

-- 1. Expand wallets.scope check constraint to include 'balance_only'
do $$
declare
  v_constraint_name text;
begin
  select c.conname
    into v_constraint_name
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
   where n.nspname = 'public'
     and t.relname = 'wallets'
     and c.contype = 'c'
     and pg_get_constraintdef(c.oid) ilike '%scope%';

  if v_constraint_name is not null then
    execute format('alter table public.wallets drop constraint %I', v_constraint_name);
  end if;
end $$;

alter table public.wallets
  add constraint wallets_scope_check
  check (scope in ('shared', 'balance_only', 'personal'));

-- 2. Security-definer helper so transaction RLS can check wallet visibility
--    even when the wallet row itself is hidden by wallets RLS.
create or replace function public.can_view_wallet_transactions(p_wallet_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_wallet_id is null then true
    else exists (
      select 1
      from public.wallets w
      where w.id = p_wallet_id
        and w.household_id = public.current_user_household_id()
        and (
          w.scope = 'shared'
          or w.owner_user_id is null
          or w.owner_user_id = auth.uid()
        )
    )
  end;
$$;

revoke all on function public.can_view_wallet_transactions(uuid) from public;
grant execute on function public.can_view_wallet_transactions(uuid) to authenticated;

-- 3. Strict RLS on wallets (always preserving household_id membership check):
--    - shared: all household members can view/update/delete
--    - balance_only: all household members can view name & balance; only owner can update/delete
--    - personal: only owner can view/update/delete
drop policy if exists wallets_select_own on public.wallets;
create policy wallets_select_own
  on public.wallets for select
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope in ('shared', 'balance_only')
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
  );

drop policy if exists wallets_update_own on public.wallets;
create policy wallets_update_own
  on public.wallets for update
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
  )
  with check (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
  );

drop policy if exists wallets_delete_own on public.wallets;
create policy wallets_delete_own
  on public.wallets for delete
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
  );

-- 4. Strict RLS on transactions (always preserving household_id membership check):
--    Hide transactions marked personal by another user OR linked to a personal/balance_only wallet owned by another user.
drop policy if exists transactions_select_own on public.transactions;
create policy transactions_select_own
  on public.transactions for select
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
    and public.can_view_wallet_transactions(wallet_id)
    and public.can_view_wallet_transactions(target_wallet_id)
  );

drop policy if exists transactions_update_own on public.transactions;
create policy transactions_update_own
  on public.transactions for update
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
    and public.can_view_wallet_transactions(wallet_id)
    and public.can_view_wallet_transactions(target_wallet_id)
  )
  with check (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
  );

drop policy if exists transactions_delete_own on public.transactions;
create policy transactions_delete_own
  on public.transactions for delete
  to authenticated
  using (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
    and public.can_view_wallet_transactions(wallet_id)
    and public.can_view_wallet_transactions(target_wallet_id)
  );
