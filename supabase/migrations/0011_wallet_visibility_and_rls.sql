-- FinPlannr Wave 4: Atomic Single-Transaction Recurring Bill Payment & Undo RPCs
-- Note: Wallet/Transaction RLS remains household-scoped per product decision.

alter table public.recurring_bills
  add column if not exists previous_paid_period text;

alter table public.recurring_bills
  add column if not exists last_paid_tx_id uuid references public.transactions(id) on delete set null;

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
       for update;

    if not found then
      raise exception 'Dompet pembayaran tidak ditemukan';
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
        update public.wallets
           set balance = case
                 when v_tx.kind = 'income' then greatest(0, balance - v_tx.amount)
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

revoke all on function public.record_recurring_bill_payment(uuid, text, date, uuid) from public;
grant execute on function public.record_recurring_bill_payment(uuid, text, date, uuid) to authenticated;

revoke all on function public.undo_recurring_bill_payment(uuid, text) from public;
grant execute on function public.undo_recurring_bill_payment(uuid, text) to authenticated;
