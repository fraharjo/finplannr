'use server';

import { revalidatePath } from 'next/cache';
import { isValidUuid } from './entries-rules';
import {
  getCurrentJakartaPeriod,
  isMissingRecurringTableError,
  validateRecurringBillFields,
  type RecurringBillDTO,
} from './recurring-rules';
import { getCallerContext, toInt } from './server-context';
import { getJakartaDateString } from './transactions-rules';

interface RawRecurringRow {
  id: string;
  household_id: string;
  title: string;
  kind: 'expense' | 'income';
  amount: number | string;
  due_day: number;
  wallet_id: string | null;
  entry_id: string | null;
  total_installments: number | null;
  paid_installments: number;
  last_paid_period: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

const RECURRING_COLUMNS =
  'id, household_id, title, kind, amount, due_day, wallet_id, entry_id, total_installments, paid_installments, last_paid_period, is_active, created_at, updated_at';

function mapRecurringRow(row: RawRecurringRow): RecurringBillDTO {
  return {
    id: row.id,
    householdId: row.household_id,
    title: row.title,
    kind: row.kind,
    amount: toInt(row.amount),
    dueDay: row.due_day,
    walletId: row.wallet_id,
    entryId: row.entry_id,
    totalInstallments: row.total_installments,
    paidInstallments: row.paid_installments,
    lastPaidPeriod: row.last_paid_period,
    isActive: row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listRecurringBills(): Promise<{
  bills: RecurringBillDTO[];
  migrationPending: boolean;
}> {
  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { bills: [], migrationPending: false };
  }

  const { data, error } = await ctx.supabase
    .from('recurring_bills')
    .select(RECURRING_COLUMNS)
    .eq('household_id', ctx.householdId)
    .eq('is_active', true)
    .order('due_day', { ascending: true });

  if (error) {
    if (isMissingRecurringTableError(error)) {
      return { bills: [], migrationPending: true };
    }
    throw new Error(`Gagal memuat tagihan rutin: ${error.message}`);
  }

  return {
    bills: ((data ?? []) as RawRecurringRow[]).map(mapRecurringRow),
    migrationPending: false,
  };
}

export async function createRecurringBill(input: {
  title: string;
  kind: 'expense' | 'income';
  amount: number;
  dueDay: number;
  walletId?: string | null;
  entryId?: string | null;
  totalInstallments?: number | null;
  paidInstallments?: number;
}): Promise<
  { ok: true; bill: RecurringBillDTO } | { ok: false; message: string }
> {
  const validated = validateRecurringBillFields(input);
  if (!validated.ok) {
    return validated;
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const walletId =
    input.walletId && isValidUuid(input.walletId) ? input.walletId : null;
  const entryId =
    input.entryId && isValidUuid(input.entryId) ? input.entryId : null;

  const { data, error } = await ctx.supabase
    .from('recurring_bills')
    .insert({
      household_id: ctx.householdId,
      title: validated.data.title,
      kind: validated.data.kind,
      amount: validated.data.amount,
      due_day: validated.data.dueDay,
      wallet_id: walletId,
      entry_id: entryId,
      total_installments: validated.data.totalInstallments,
      paid_installments: validated.data.paidInstallments,
      is_active: true,
    })
    .select(RECURRING_COLUMNS)
    .single();

  if (error || !data) {
    if (isMissingRecurringTableError(error)) {
      return {
        ok: false,
        message:
          'Tabel tagihan rutin belum tersedia. Jalankan migrasi 0010_ownership_scope_and_recurring.sql di Supabase.',
      };
    }
    return {
      ok: false,
      message: `Gagal menyimpan tagihan: ${error?.message ?? 'Kesalahan tidak diketahui'}`,
    };
  }

  revalidatePath('/rutin');
  revalidatePath('/');
  return { ok: true, bill: mapRecurringRow(data as RawRecurringRow) };
}

export async function recordRecurringBillPayment(
  billId: string,
  overrideWalletId?: string | null,
): Promise<
  { ok: true; bill: RecurringBillDTO } | { ok: false; message: string }
> {
  if (!isValidUuid(billId)) {
    return { ok: false, message: 'ID tagihan tidak valid.' };
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { periodKey } = getCurrentJakartaPeriod();
  const txDate = getJakartaDateString();
  const walletParam =
    overrideWalletId && isValidUuid(overrideWalletId)
      ? overrideWalletId
      : null;

  const { data: rpcBill, error: rpcError } = await ctx.supabase.rpc(
    'record_recurring_bill_payment',
    {
      p_bill_id: billId,
      p_period_key: periodKey,
      p_tx_date: txDate,
      p_wallet_id: walletParam,
    },
  );

  if (rpcError) {
    const isMissingRpc =
      rpcError.code === '42883' || rpcError.code === 'PGRST202';
    return {
      ok: false,
      message: isMissingRpc
        ? 'Fungsi Catat 1-Klik belum aktif. Jalankan migrasi 0013_harden_wallet_rls_and_atomic_rpcs.sql di Supabase.'
        : rpcError.message,
    };
  }

  if (!rpcBill) {
    return { ok: false, message: 'Gagal mencatat pembayaran tagihan.' };
  }

  revalidatePath('/rutin');
  revalidatePath('/transaksi');
  revalidatePath('/');
  return { ok: true, bill: mapRecurringRow(rpcBill as RawRecurringRow) };
}

/**
 * Undoes the current month's 1-click recurring bill payment in one atomic DB transaction:
 * restores wallet balance, deletes the linked transaction, and reverts last_paid_period & tenor count.
 */
export async function undoRecurringBillPayment(
  billId: string,
): Promise<
  { ok: true; bill: RecurringBillDTO } | { ok: false; message: string }
> {
  if (!isValidUuid(billId)) {
    return { ok: false, message: 'ID tagihan tidak valid.' };
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { periodKey } = getCurrentJakartaPeriod();
  const { data: rpcBill, error: rpcError } = await ctx.supabase.rpc(
    'undo_recurring_bill_payment',
    {
      p_bill_id: billId,
      p_period_key: periodKey,
    },
  );

  if (rpcError) {
    const isMissingRpc =
      rpcError.code === '42883' || rpcError.code === 'PGRST202';
    return {
      ok: false,
      message: isMissingRpc
        ? 'Fitur Undo belum aktif. Jalankan migrasi 0013_harden_wallet_rls_and_atomic_rpcs.sql di Supabase.'
        : rpcError.message,
    };
  }

  if (!rpcBill) {
    return { ok: false, message: 'Gagal membatalkan pembayaran tagihan.' };
  }

  revalidatePath('/rutin');
  revalidatePath('/transaksi');
  revalidatePath('/');
  return { ok: true, bill: mapRecurringRow(rpcBill as RawRecurringRow) };
}

export async function deleteRecurringBill(
  billId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!isValidUuid(billId)) {
    return { ok: false, message: 'ID tagihan tidak valid.' };
  }

  const ctx = await getCallerContext();
  if ('error' in ctx) {
    return { ok: false, message: ctx.error };
  }

  const { error } = await ctx.supabase
    .from('recurring_bills')
    .delete()
    .eq('id', billId)
    .eq('household_id', ctx.householdId);

  if (error) {
    return { ok: false, message: `Gagal menghapus tagihan: ${error.message}` };
  }

  revalidatePath('/rutin');
  revalidatePath('/');
  return { ok: true };
}
