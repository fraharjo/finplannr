-- FinPlannr Wave 6: Harden Wallet/Transaction RLS, Atomic Transaction RPCs, & Safe Undo

-- 1. Tighten transactions RLS:
--    - Enforce wallet ownership on INSERT and UPDATE (WITH CHECK)
--    - Allow household members to see transfers touching any shared wallet
drop policy if exists transactions_insert_own on public.transactions;
create policy transactions_insert_own
  on public.transactions for insert
  to authenticated
  with check (
    household_id = public.current_user_household_id()
    and (
      scope = 'shared'
      or owner_user_id is null
      or owner_user_id = auth.uid()
    )
    and public.can_view_wallet_transactions(wallet_id)
    and public.can_view_wallet_transactions(target_wallet_id)
  );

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
    and (
      (
        kind = 'transfer'
        and (
          public.can_view_wallet_transactions(wallet_id)
          or public.can_view_wallet_transactions(target_wallet_id)
        )
      )
      or (
        kind <> 'transfer'
        and public.can_view_wallet_transactions(wallet_id)
        and public.can_view_wallet_transactions(target_wallet_id)
      )
    )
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
    and public.can_view_wallet_transactions(wallet_id)
    and public.can_view_wallet_transactions(target_wallet_id)
  );

-- 2. Harden recurring bill payment & undo RPCs:
--    - Enforce wallet ownership (shared or owner_user_id = auth.uid())
--    - Reject undo of income when current wallet balance < income amount
create or replace function public.record_recurring_bill_payment(
  p_bill_id uuid,
  p_period_key text,
  p_tx_date date,
  p_wallet_id uuid default null
)
returns public.recurring_bills
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid := public.current_user_household_id();
  v_bill public.recurring_bills;
  v_wallet_id uuid;
  v_wallet_balance bigint;
  v_tx_id uuid;
  v_snapshot_id uuid;
  v_year integer := extract(year from p_tx_date)::integer;
  v_month integer := extract(month from p_tx_date)::integer;
  v_next_paid integer;
begin
  if v_user_id is null or v_household_id is null then
    raise exception 'Authentication and household membership required';
  end if;

  select *
    into v_bill
    from public.recurring_bills
   where id = p_bill_id
     and household_id = v_household_id
     for update;

  if not found then
    raise exception 'Tagihan tidak ditemukan';
  end if;

  if v_bill.total_installments is not null
     and v_bill.paid_installments >= v_bill.total_installments then
    raise exception 'Cicilan ini sudah lunas seluruh tenornya';
  end if;

  if v_bill.last_paid_period = p_period_key then
    raise exception 'Tagihan ini sudah dicatat lunas untuk bulan ini';
  end if;

  v_wallet_id := coalesce(p_wallet_id, v_bill.wallet_id);

  if v_wallet_id is not null then
    select balance
      into v_wallet_balance
      from public.wallets
     where id = v_wallet_id
       and household_id = v_household_id
       and (
         scope = 'shared'
         or owner_user_id is null
         or owner_user_id = v_user_id
       )
       for update;

    if not found then
      raise exception 'Dompet pembayaran tidak ditemukan atau bukan milik Anda';
    end if;

    if v_bill.kind = 'expense' and v_wallet_balance < v_bill.amount then
      raise exception 'Saldo dompet tidak mencukupi';
    end if;

    select id
      into v_snapshot_id
      from public.snapshots
     where household_id = v_household_id
       and year = v_year
       and month = v_month
     limit 1;

    if v_snapshot_id is null then
      insert into public.snapshots (household_id, year, month)
      values (v_household_id, v_year, v_month)
      on conflict (household_id, year, month) do nothing;

      select id
        into v_snapshot_id
        from public.snapshots
       where household_id = v_household_id
         and year = v_year
         and month = v_month
       limit 1;
    end if;

    update public.wallets
       set balance = case
             when v_bill.kind = 'income' then balance + v_bill.amount
             else balance - v_bill.amount
           end,
           version = version + 1
     where id = v_wallet_id
       and household_id = v_household_id;

    insert into public.transactions (
      household_id,
      snapshot_id,
      wallet_id,
      entry_id,
      kind,
      payment_method,
      merchant_or_note,
      amount,
      admin_fee,
      tx_date,
      created_by
    )
    values (
      v_household_id,
      v_snapshot_id,
      v_wallet_id,
      v_bill.entry_id,
      v_bill.kind,
      case when v_bill.kind = 'expense' then 'debit' else null end,
      v_bill.title,
      v_bill.amount,
      0,
      p_tx_date,
      v_user_id
    )
    returning id into v_tx_id;
  end if;

  v_next_paid := case
    when v_bill.total_installments is not null
      then least(v_bill.total_installments, v_bill.paid_installments + 1)
    else v_bill.paid_installments + 1
  end;

  update public.recurring_bills
     set previous_paid_period = v_bill.last_paid_period,
         last_paid_period = p_period_key,
         last_paid_tx_id = v_tx_id,
         paid_installments = v_next_paid
   where id = p_bill_id
     and household_id = v_household_id
     and (last_paid_period is null or last_paid_period <> p_period_key)
  returning * into v_bill;

  if not found then
    raise exception 'Tagihan ini sudah dicatat lunas untuk bulan ini';
  end if;

  return v_bill;
end;
$$;

create or replace function public.undo_recurring_bill_payment(
  p_bill_id uuid,
  p_period_key text
)
returns public.recurring_bills
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid := public.current_user_household_id();
  v_bill public.recurring_bills;
  v_tx record;
  v_wallet_balance bigint;
begin
  if v_user_id is null or v_household_id is null then
    raise exception 'Authentication and household membership required';
  end if;

  select *
    into v_bill
    from public.recurring_bills
   where id = p_bill_id
     and household_id = v_household_id
     for update;

  if not found then
    raise exception 'Tagihan tidak ditemukan';
  end if;

  if v_bill.last_paid_period is distinct from p_period_key then
    raise exception 'Tidak ada pembayaran bulan ini yang dapat dibatalkan';
  end if;

  if v_bill.last_paid_tx_id is not null then
    select id, kind, amount, wallet_id
      into v_tx
      from public.transactions
     where id = v_bill.last_paid_tx_id
       and household_id = v_household_id
       for update;

    if found then
      if v_tx.wallet_id is not null then
        select balance
          into v_wallet_balance
          from public.wallets
         where id = v_tx.wallet_id
           and household_id = v_household_id
           and (
             scope = 'shared'
             or owner_user_id is null
             or owner_user_id = v_user_id
           )
           for update;

        if not found then
          raise exception 'Dompet terkait bukan milik Anda';
        end if;

        if v_tx.kind = 'income' and v_wallet_balance < v_tx.amount then
          raise exception 'Saldo dompet tidak mencukupi untuk membatalkan pemasukan ini';
        end if;

        update public.wallets
           set balance = case
                 when v_tx.kind = 'income' then balance - v_tx.amount
                 else balance + v_tx.amount
               end,
               version = version + 1
         where id = v_tx.wallet_id
           and household_id = v_household_id;
      end if;

      delete from public.transactions
       where id = v_tx.id
         and household_id = v_household_id;
    end if;
  end if;

  update public.recurring_bills
     set last_paid_period = v_bill.previous_paid_period,
         previous_paid_period = null,
         last_paid_tx_id = null,
         paid_installments = greatest(0, v_bill.paid_installments - 1)
   where id = p_bill_id
     and household_id = v_household_id
     and last_paid_period = p_period_key
  returning * into v_bill;

  return v_bill;
end;
$$;

-- 3. Atomic single-DB-transaction RPCs for standard wallet transactions (delete & update)
create or replace function public.delete_wallet_transaction(p_transaction_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid := public.current_user_household_id();
  v_tx record;
  v_wallet_balance bigint;
  v_target_balance bigint;
begin
  if v_user_id is null or v_household_id is null then
    raise exception 'Authentication and household membership required';
  end if;

  select id, kind, amount, admin_fee, wallet_id, target_wallet_id, scope, owner_user_id
    into v_tx
    from public.transactions
   where id = p_transaction_id
     and household_id = v_household_id
     for update;

  if not found then
    raise exception 'Transaksi tidak ditemukan atau sudah dihapus';
  end if;

  if v_tx.kind not in ('income', 'expense', 'transfer') then
    raise exception 'Jenis transaksi ini tidak dapat dihapus langsung dari riwayat';
  end if;

  if v_tx.scope = 'personal' and v_tx.owner_user_id is not null and v_tx.owner_user_id <> v_user_id then
    raise exception 'Anda tidak memiliki akses untuk menghapus transaksi ini';
  end if;

  if v_tx.wallet_id is not null then
    select balance
      into v_wallet_balance
      from public.wallets
     where id = v_tx.wallet_id
       and household_id = v_household_id
       and (scope = 'shared' or owner_user_id is null or owner_user_id = v_user_id)
       for update;

    if not found then
      raise exception 'Dompet terkait tidak ditemukan atau bukan milik Anda';
    end if;

    if v_tx.kind = 'income' and v_wallet_balance < v_tx.amount then
      raise exception 'Saldo dompet tidak mencukupi untuk menghapus pemasukan ini';
    end if;

    update public.wallets
       set balance = case
             when v_tx.kind = 'income' then balance - v_tx.amount
             when v_tx.kind = 'expense' then balance + v_tx.amount
             else balance + v_tx.amount + coalesce(v_tx.admin_fee, 0)
           end,
           version = version + 1
     where id = v_tx.wallet_id
       and household_id = v_household_id;
  end if;

  if v_tx.kind = 'transfer' and v_tx.target_wallet_id is not null then
    select balance
      into v_target_balance
      from public.wallets
     where id = v_tx.target_wallet_id
       and household_id = v_household_id
       and (scope = 'shared' or owner_user_id is null or owner_user_id = v_user_id)
       for update;

    if not found then
      raise exception 'Dompet tujuan tidak ditemukan atau bukan milik Anda';
    end if;

    if v_target_balance < v_tx.amount then
      raise exception 'Saldo dompet tujuan tidak mencukupi untuk membatalkan transfer ini';
    end if;

    update public.wallets
       set balance = balance - v_tx.amount,
           version = version + 1
     where id = v_tx.target_wallet_id
       and household_id = v_household_id;
  end if;

  delete from public.transactions
   where id = p_transaction_id
     and household_id = v_household_id;
end;
$$;

create or replace function public.update_wallet_transaction(
  p_transaction_id uuid,
  p_amount bigint,
  p_note text,
  p_tx_date date
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid := public.current_user_household_id();
  v_tx record;
  v_delta bigint;
  v_wallet_balance bigint;
  v_next_balance bigint;
begin
  if v_user_id is null or v_household_id is null then
    raise exception 'Authentication and household membership required';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Nominal transaksi harus lebih dari Rp 0';
  end if;

  select id, kind, amount, wallet_id, scope, owner_user_id
    into v_tx
    from public.transactions
   where id = p_transaction_id
     and household_id = v_household_id
     for update;

  if not found then
    raise exception 'Transaksi tidak ditemukan';
  end if;

  if v_tx.kind not in ('income', 'expense') then
    raise exception 'Hanya transaksi pemasukan atau pengeluaran yang dapat diedit';
  end if;

  if v_tx.scope = 'personal' and v_tx.owner_user_id is not null and v_tx.owner_user_id <> v_user_id then
    raise exception 'Anda tidak memiliki akses untuk mengubah transaksi ini';
  end if;

  v_delta := p_amount - v_tx.amount;

  if v_delta <> 0 and v_tx.wallet_id is not null then
    select balance
      into v_wallet_balance
      from public.wallets
     where id = v_tx.wallet_id
       and household_id = v_household_id
       and (scope = 'shared' or owner_user_id is null or owner_user_id = v_user_id)
       for update;

    if not found then
      raise exception 'Dompet terkait tidak ditemukan atau bukan milik Anda';
    end if;

    v_next_balance := case
      when v_tx.kind = 'income' then v_wallet_balance + v_delta
      else v_wallet_balance - v_delta
    end;

    if v_next_balance < 0 then
      raise exception 'Saldo dompet tidak mencukupi untuk nominal baru ini';
    end if;

    update public.wallets
       set balance = v_next_balance,
           version = version + 1
     where id = v_tx.wallet_id
       and household_id = v_household_id;
  end if;

  update public.transactions
     set amount = p_amount,
         merchant_or_note = p_note,
         tx_date = p_tx_date
   where id = p_transaction_id
     and household_id = v_household_id;
end;
$$;

revoke all on function public.delete_wallet_transaction(uuid) from public;
grant execute on function public.delete_wallet_transaction(uuid) to authenticated;

revoke all on function public.update_wallet_transaction(uuid, bigint, text, date) from public;
grant execute on function public.update_wallet_transaction(uuid, bigint, text, date) to authenticated;
