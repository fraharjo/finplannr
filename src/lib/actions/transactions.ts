'use server';

import { revalidatePath } from 'next/cache';
import {
  getJakartaYearMonth,
  isValidUuid,
  type CashflowCategoryDTO,
  type CashflowEntryDTO,
} from './entries-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  fetchWalletById,
  getCallerContext,
  mapEntryRow,
  mapWalletRow,
  toInt,
  updateWalletBalanceWithVersion,
  WALLET_COLUMNS,
  type RawEntryRow,
  type RawWalletRow,
  type ServerSupabaseClient,
} from './server-context';
import {
  cleanOptionalNote,
  getJakartaDateString,
  parseYearMonthFromDate,
  type PaymentMethod,
  type TransactionDTO,
  type TransactionKind,
} from './transactions-rules';
import type { WalletDTO } from './wallets-rules';

export type RecordTransactionInput =
  | {
      kind: 'income';
      walletId: string;
      amount: number;
      expectedWalletVersion?: number;
      entryId?: string | null;
      paymentMethod?: PaymentMethod | null;
      merchantOrNote?: string | null;
      txDate?: string;
      scope?: 'shared' | 'personal';
    }
  | {
      kind: 'expense';
      paymentMethod: 'cash' | 'debit' | 'qris';
      walletId: string;
      amount: number;
      expectedWalletVersion?: number;
      entryId?: string | null;
      merchantOrNote?: string | null;
      txDate?: string;
      scope?: 'shared' | 'personal';
    }
  | {
      kind: 'expense';
      paymentMethod: 'credit_card';
      amount: number;
      targetEntryId?: string | null;
      expectedEntryVersion?: number;
      entryId?: string | null;
      merchantOrNote?: string | null;
      txDate?: string;
      scope?: 'shared' | 'personal';
    }
  | {
      kind: 'transfer';
      fromWalletId: string;
      toWalletId: string;
      amount: number;
      adminFee?: number;
      expectedFromWalletVersion?: number;
      expectedToWalletVersion?: number;
      entryId?: string | null;
      merchantOrNote?: string | null;
      txDate?: string;
    }
  | {
      kind: 'cc_payment';
      fromWalletId: string;
      amount: number;
      targetEntryId?: string | null;
      expectedWalletVersion?: number;
      expectedEntryVersion?: number;
      merchantOrNote?: string | null;
      txDate?: string;
    };

export interface RecordTransactionResult {
  ok: boolean;
  conflict?: boolean;
  transaction?: TransactionDTO;
  adminFeeTransaction?: TransactionDTO | null;
  wallet?: WalletDTO;
  targetWallet?: WalletDTO;
  targetEntry?: CashflowEntryDTO;
  error?: string;
}

export interface AdjustWalletBalanceInput {
  walletId: string;
  actualBalance: number;
  expectedVersion?: number;
  txDate?: string;
}

export interface AdjustWalletBalanceResult {
  ok: boolean;
  conflict?: boolean;
  wallet?: WalletDTO;
  latestWallet?: WalletDTO;
  delta?: number;
  transaction?: TransactionDTO | null;
  error?: string;
}

interface RawTransactionRow {
  id: string;
  household_id: string;
  snapshot_id: string | null;
  wallet_id: string | null;
  target_wallet_id: string | null;
  target_entry_id: string | null;
  entry_id: string | null;
  kind: TransactionKind;
  payment_method: PaymentMethod | null;
  merchant_or_note: string | null;
  amount: number | string;
  admin_fee: number | string;
  tx_date: string;
  created_by: string | null;
  created_at: string;
}

function mapTransactionRow(row: RawTransactionRow): TransactionDTO {
  return {
    id: row.id,
    householdId: row.household_id,
    snapshotId: row.snapshot_id,
    walletId: row.wallet_id,
    targetWalletId: row.target_wallet_id,
    targetEntryId: row.target_entry_id,
    entryId: row.entry_id,
    kind: row.kind,
    paymentMethod: row.payment_method,
    merchantOrNote: row.merchant_or_note,
    amount: toInt(row.amount),
    adminFee: toInt(row.admin_fee),
    txDate: row.tx_date,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function revalidateFinancePaths() {
  revalidatePath('/kekayaan');
  revalidatePath('/cashflow');
  revalidatePath('/transaksi/baru');
  revalidatePath('/check-up');
  revalidatePath('/');
}

async function resolveTransactionDateAndSnapshot(
  supabase: ServerSupabaseClient,
  householdId: string,
  rawTxDate?: string,
): Promise<{ txDate: string; snapshotId: string | null } | { error: string }> {
  const txDate = rawTxDate?.trim() || getJakartaDateString();
  const parsed = parseYearMonthFromDate(txDate);
  if (!parsed) {
    return { error: 'Tanggal transaksi tidak valid.' };
  }
  const snapshotId = await ensureSnapshotId(
    supabase,
    householdId,
    parsed.year,
    parsed.month,
  );
  if (!snapshotId) {
    return { error: 'Gagal menyiapkan periode bulan transaksi.' };
  }
  return { txDate, snapshotId };
}

async function validateOptionalCashflowEntryId(
  supabase: ServerSupabaseClient,
  householdId: string,
  entryId: string | null | undefined,
): Promise<{ ok: true; entryId: string | null } | { ok: false; error: string }> {
  if (!entryId) {
    return { ok: true, entryId: null };
  }
  if (!isValidUuid(entryId)) {
    return { ok: false, error: 'Pos cashflow tidak valid.' };
  }
  const { data } = await supabase
    .from('entries')
    .select('id')
    .eq('id', entryId)
    .eq('household_id', householdId)
    .eq('is_deleted', false)
    .maybeSingle();

  if (!data?.id) {
    return { ok: false, error: 'Pos cashflow tidak ditemukan.' };
  }
  return { ok: true, entryId: data.id as string };
}

async function resolveCreditCardDebtEntry(
  supabase: ServerSupabaseClient,
  params: {
    householdId: string;
    snapshotId: string;
    targetEntryId?: string | null;
  },
): Promise<{ entry: CashflowEntryDTO; replacedDeletedTarget?: boolean } | { error: string }> {
  let replacedDeletedTarget = false;

  if (params.targetEntryId) {
    if (!isValidUuid(params.targetEntryId)) {
      return { error: 'Pos utang kartu kredit tidak valid.' };
    }
    const { data } = await supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('id', params.targetEntryId)
      .eq('household_id', params.householdId)
      .maybeSingle();

    if (data && !(data as RawEntryRow).is_deleted) {
      return { entry: mapEntryRow(data as RawEntryRow) };
    }
    // Target entry was deleted or missing; fall back to resolving/recreating active Kartu Kredit entry.
    replacedDeletedTarget = true;
  }

  const { data: debtShortCat } = await supabase
    .from('categories')
    .select('id')
    .eq('household_id', params.householdId)
    .eq('section', 'neraca')
    .eq('group_key', 'debt_short')
    .maybeSingle();

  if (!debtShortCat?.id) {
    return { error: 'Kelompok Utang Jangka Pendek tidak ditemukan.' };
  }

  const { data: existingCc } = await supabase
    .from('entries')
    .select(ENTRY_COLUMNS)
    .eq('household_id', params.householdId)
    .eq('snapshot_id', params.snapshotId)
    .eq('category_id', debtShortCat.id as string)
    .eq('name', 'Kartu Kredit')
    .eq('is_deleted', false)
    .maybeSingle();

  if (existingCc) {
    return { entry: mapEntryRow(existingCc as RawEntryRow), replacedDeletedTarget };
  }

  const { data: insertedCc, error: insertError } = await supabase
    .from('entries')
    .insert({
      snapshot_id: params.snapshotId,
      year: null,
      household_id: params.householdId,
      category_id: debtShortCat.id as string,
      name: 'Kartu Kredit',
      amount: 0,
      is_mortgage: false,
    })
    .select(ENTRY_COLUMNS)
    .single();

  if (insertError || !insertedCc) {
    return { error: 'Gagal menyiapkan pos utang Kartu Kredit.' };
  }
  return { entry: mapEntryRow(insertedCc as RawEntryRow), replacedDeletedTarget };
}

async function updateEntryAmountWithVersion(
  supabase: ServerSupabaseClient,
  params: {
    entryId: string;
    householdId: string;
    userId: string;
    nextAmount: number;
    expectedVersion: number;
  },
): Promise<
  | { ok: true; entry: CashflowEntryDTO }
  | { ok: false; conflict: boolean; latest?: CashflowEntryDTO; error: string }
> {
  const { data: updated, error } = await supabase
    .from('entries')
    .update({
      amount: Math.max(0, Math.round(params.nextAmount)),
      version: params.expectedVersion + 1,
      updated_by: params.userId,
    })
    .eq('id', params.entryId)
    .eq('household_id', params.householdId)
    .eq('version', params.expectedVersion)
    .eq('is_deleted', false)
    .select(ENTRY_COLUMNS)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      conflict: false,
      error: 'Gagal memperbarui utang kartu kredit.',
    };
  }

  if (!updated) {
    const { data: latestRaw } = await supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('id', params.entryId)
      .eq('household_id', params.householdId)
      .maybeSingle();

    if (!latestRaw) {
      return {
        ok: false,
        conflict: false,
        error: 'Pos utang kartu kredit tidak ditemukan.',
      };
    }

    const latest = mapEntryRow(latestRaw as RawEntryRow);
    return {
      ok: false,
      conflict: true,
      latest,
      error: latest.isDeleted
        ? 'Pos Kartu Kredit baru saja dihapus oleh pasangan Anda. Kirim ulang untuk membuat pos baru.'
        : 'Data utang kartu kredit telah diubah oleh pasangan Anda. Nilai terbaru dimuat.',
    };
  }

  return { ok: true, entry: mapEntryRow(updated as RawEntryRow) };
}

async function insertTransactionRow(
  supabase: ServerSupabaseClient,
  payload: {
    householdId: string;
    snapshotId: string | null;
    walletId: string | null;
    targetWalletId: string | null;
    targetEntryId: string | null;
    entryId: string | null;
    kind: TransactionKind;
    paymentMethod: PaymentMethod | null;
    merchantOrNote: string | null;
    amount: number;
    adminFee: number;
    txDate: string;
    createdBy: string;
    scope?: 'shared' | 'personal';
  },
): Promise<TransactionDTO | null> {
  const baseRow = {
    household_id: payload.householdId,
    snapshot_id: payload.snapshotId,
    wallet_id: payload.walletId,
    target_wallet_id: payload.targetWalletId,
    target_entry_id: payload.targetEntryId,
    entry_id: payload.entryId,
    kind: payload.kind,
    payment_method: payload.paymentMethod,
    merchant_or_note: payload.merchantOrNote,
    amount: payload.amount,
    admin_fee: payload.adminFee,
    tx_date: payload.txDate,
    created_by: payload.createdBy,
  };

  const { data, error } =
    payload.scope === 'personal'
      ? await supabase
          .from('transactions')
          .insert({
            ...baseRow,
            scope: 'personal',
            owner_user_id: payload.createdBy,
          })
          .select('*')
          .single()
      : await supabase.from('transactions').insert(baseRow).select('*').single();

  if (error || !data) {
    return null;
  }
  return mapTransactionRow(data as RawTransactionRow);
}

/**
 * Records a financial transaction and applies its atomic balance / debt effect:
 * 1. `income`: increases wallet balance (version-checked)
 * 2. `expense` (`cash` | `debit` | `qris`): decreases wallet balance (version-checked) & logs expense
 * 3. `expense` (`credit_card`): increments `Kartu Kredit` short-term debt entry (version-checked) & logs expense
 * 4. `transfer` (Tarik Tunai): decreases Bank by `amount + adminFee`, increases Cash by `amount`,
 *    does NOT record `amount` as expense, and records an expense only for `adminFee > 0`
 * 5. `cc_payment` (Bayar Kartu Kredit): decreases Bank by `amount` and decreases `Kartu Kredit`
 *    debt (`Math.max(0, current - amount)`) without recording an expense
 */
export async function recordTransaction(
  input: RecordTransactionInput,
): Promise<RecordTransactionResult> {
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return { ok: false, error: 'Nominal transaksi harus lebih dari Rp 0.' };
  }
  const amount = Math.round(input.amount);

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, userId, householdId } = context;

  const dateInfo = await resolveTransactionDateAndSnapshot(
    supabase,
    householdId,
    input.txDate,
  );
  if ('error' in dateInfo) {
    return { ok: false, error: dateInfo.error };
  }
  const { txDate, snapshotId } = dateInfo;

  if (input.kind === 'income') {
    if (!isValidUuid(input.walletId)) {
      return { ok: false, error: 'Pilih dompet tujuan terlebih dahulu.' };
    }
    const entryCheck = await validateOptionalCashflowEntryId(
      supabase,
      householdId,
      input.entryId,
    );
    if (!entryCheck.ok) {
      return { ok: false, error: entryCheck.error };
    }

    const wallet = await fetchWalletById(supabase, input.walletId, householdId);
    if (!wallet) {
      return { ok: false, error: 'Dompet tujuan tidak ditemukan.' };
    }

    const expectedVersion = input.expectedWalletVersion ?? wallet.version;
    const walletUpdate = await updateWalletBalanceWithVersion(supabase, {
      walletId: wallet.id,
      householdId,
      nextBalance: wallet.balance + amount,
      expectedVersion,
    });
    if (!walletUpdate.ok) {
      return {
        ok: false,
        conflict: walletUpdate.conflict,
        wallet: walletUpdate.latest,
        error: walletUpdate.error,
      };
    }

    const paymentMethod: PaymentMethod =
      input.paymentMethod ?? (wallet.type === 'cash' ? 'cash' : 'bank_transfer');

    const tx = await insertTransactionRow(supabase, {
      householdId,
      snapshotId,
      walletId: wallet.id,
      targetWalletId: null,
      targetEntryId: null,
      entryId: entryCheck.entryId,
      kind: 'income',
      paymentMethod,
      merchantOrNote: cleanOptionalNote(input.merchantOrNote),
      amount,
      adminFee: 0,
      txDate,
      createdBy: userId,
      scope: input.scope,
    });

    if (!tx) {
      const rollback = await updateWalletBalanceWithVersion(supabase, {
        walletId: wallet.id,
        householdId,
        nextBalance: wallet.balance,
        expectedVersion: walletUpdate.wallet.version,
      });
      return {
        ok: false,
        wallet: rollback.ok
          ? rollback.wallet
          : (rollback.latest ?? walletUpdate.wallet),
        error: rollback.ok
          ? 'Gagal menyimpan catatan transaksi.'
          : 'Gagal menyimpan catatan transaksi dan pembatalan otomatis saldo dompet gagal; nilai terbaru telah dimuat.',
      };
    }

    revalidateFinancePaths();
    return { ok: true, transaction: tx, wallet: walletUpdate.wallet };
  }

  if (input.kind === 'expense' && input.paymentMethod !== 'credit_card') {
    if (!isValidUuid(input.walletId)) {
      return { ok: false, error: 'Pilih dompet pembayaran terlebih dahulu.' };
    }
    const entryCheck = await validateOptionalCashflowEntryId(
      supabase,
      householdId,
      input.entryId,
    );
    if (!entryCheck.ok) {
      return { ok: false, error: entryCheck.error };
    }

    const wallet = await fetchWalletById(supabase, input.walletId, householdId);
    if (!wallet) {
      return { ok: false, error: 'Dompet pembayaran tidak ditemukan.' };
    }

    const expectedVersion = input.expectedWalletVersion ?? wallet.version;
    const walletUpdate = await updateWalletBalanceWithVersion(supabase, {
      walletId: wallet.id,
      householdId,
      nextBalance: wallet.balance - amount,
      expectedVersion,
    });
    if (!walletUpdate.ok) {
      return {
        ok: false,
        conflict: walletUpdate.conflict,
        wallet: walletUpdate.latest,
        error: walletUpdate.error,
      };
    }

    const tx = await insertTransactionRow(supabase, {
      householdId,
      snapshotId,
      walletId: wallet.id,
      targetWalletId: null,
      targetEntryId: null,
      entryId: entryCheck.entryId,
      kind: 'expense',
      paymentMethod: input.paymentMethod,
      merchantOrNote: cleanOptionalNote(input.merchantOrNote),
      amount,
      adminFee: 0,
      txDate,
      createdBy: userId,
      scope: input.scope,
    });

    if (!tx) {
      const rollback = await updateWalletBalanceWithVersion(supabase, {
        walletId: wallet.id,
        householdId,
        nextBalance: wallet.balance,
        expectedVersion: walletUpdate.wallet.version,
      });
      return {
        ok: false,
        wallet: rollback.ok
          ? rollback.wallet
          : (rollback.latest ?? walletUpdate.wallet),
        error: rollback.ok
          ? 'Gagal menyimpan catatan pengeluaran.'
          : 'Gagal menyimpan catatan pengeluaran dan pembatalan otomatis saldo dompet gagal; nilai terbaru telah dimuat.',
      };
    }

    revalidateFinancePaths();
    return { ok: true, transaction: tx, wallet: walletUpdate.wallet };
  }

  if (input.kind === 'expense' && input.paymentMethod === 'credit_card') {
    const entryCheck = await validateOptionalCashflowEntryId(
      supabase,
      householdId,
      input.entryId,
    );
    if (!entryCheck.ok) {
      return { ok: false, error: entryCheck.error };
    }
    if (!snapshotId) {
      return { ok: false, error: 'Periode bulan tidak ditemukan.' };
    }

    const ccResolved = await resolveCreditCardDebtEntry(supabase, {
      householdId,
      snapshotId,
      targetEntryId: input.targetEntryId,
    });
    if ('error' in ccResolved) {
      return { ok: false, error: ccResolved.error };
    }
    const ccEntry = ccResolved.entry;

    const expectedEntryVersion = ccResolved.replacedDeletedTarget
      ? ccEntry.version
      : (input.expectedEntryVersion ?? ccEntry.version);
    const ccUpdate = await updateEntryAmountWithVersion(supabase, {
      entryId: ccEntry.id,
      householdId,
      userId,
      nextAmount: ccEntry.amount + amount,
      expectedVersion: expectedEntryVersion,
    });
    if (!ccUpdate.ok) {
      return {
        ok: false,
        conflict: ccUpdate.conflict,
        targetEntry: ccUpdate.latest,
        error: ccUpdate.error,
      };
    }

    const tx = await insertTransactionRow(supabase, {
      householdId,
      snapshotId,
      walletId: null,
      targetWalletId: null,
      targetEntryId: ccEntry.id,
      entryId: entryCheck.entryId,
      kind: 'expense',
      paymentMethod: 'credit_card',
      merchantOrNote: cleanOptionalNote(input.merchantOrNote),
      amount,
      adminFee: 0,
      txDate,
      createdBy: userId,
      scope: input.scope,
    });

    if (!tx) {
      const rollback = await updateEntryAmountWithVersion(supabase, {
        entryId: ccEntry.id,
        householdId,
        userId,
        nextAmount: ccEntry.amount,
        expectedVersion: ccUpdate.entry.version,
      });
      return {
        ok: false,
        targetEntry: rollback.ok
          ? rollback.entry
          : (rollback.latest ?? ccUpdate.entry),
        error: rollback.ok
          ? 'Gagal menyimpan catatan kartu kredit.'
          : 'Gagal menyimpan catatan kartu kredit dan pembatalan otomatis tagihan gagal; nilai terbaru telah dimuat.',
      };
    }

    revalidateFinancePaths();
    return { ok: true, transaction: tx, targetEntry: ccUpdate.entry };
  }

  if (input.kind === 'transfer') {
    if (!isValidUuid(input.fromWalletId) || !isValidUuid(input.toWalletId)) {
      return { ok: false, error: 'Pilih rekening asal dan dompet tujuan.' };
    }
    if (input.fromWalletId === input.toWalletId) {
      return { ok: false, error: 'Dompet asal dan tujuan harus berbeda.' };
    }

    const rawFee = input.adminFee ?? 0;
    if (!Number.isFinite(rawFee) || rawFee < 0) {
      return { ok: false, error: 'Biaya admin tidak boleh negatif.' };
    }
    const adminFee = Math.round(rawFee);

    const entryCheck = await validateOptionalCashflowEntryId(
      supabase,
      householdId,
      input.entryId,
    );
    if (!entryCheck.ok) {
      return { ok: false, error: entryCheck.error };
    }

    const [fromWallet, toWallet] = await Promise.all([
      fetchWalletById(supabase, input.fromWalletId, householdId),
      fetchWalletById(supabase, input.toWalletId, householdId),
    ]);

    if (!fromWallet || !toWallet) {
      return { ok: false, error: 'Dompet asal atau tujuan tidak ditemukan.' };
    }

    const expectedFromVersion =
      input.expectedFromWalletVersion ?? fromWallet.version;
    const expectedToVersion = input.expectedToWalletVersion ?? toWallet.version;

    const fromUpdate = await updateWalletBalanceWithVersion(supabase, {
      walletId: fromWallet.id,
      householdId,
      nextBalance: fromWallet.balance - (amount + adminFee),
      expectedVersion: expectedFromVersion,
    });
    if (!fromUpdate.ok) {
      return {
        ok: false,
        conflict: fromUpdate.conflict,
        wallet: fromUpdate.latest,
        error: fromUpdate.error,
      };
    }

    const toUpdate = await updateWalletBalanceWithVersion(supabase, {
      walletId: toWallet.id,
      householdId,
      nextBalance: toWallet.balance + amount,
      expectedVersion: expectedToVersion,
    });
    if (!toUpdate.ok) {
      // Compensating rollback on source bank wallet
      const rollback = await updateWalletBalanceWithVersion(supabase, {
        walletId: fromWallet.id,
        householdId,
        nextBalance: fromWallet.balance,
        expectedVersion: fromUpdate.wallet.version,
      });
      const restoredWallet = rollback.ok ? rollback.wallet : rollback.latest;
      return {
        ok: false,
        conflict: toUpdate.conflict,
        wallet: restoredWallet,
        targetWallet: toUpdate.latest,
        error: rollback.ok
          ? toUpdate.error
          : `${toUpdate.error} Pembatalan otomatis saldo rekening asal gagal; nilai terbaru telah dimuat.`,
      };
    }

    const transferNote =
      cleanOptionalNote(input.merchantOrNote) ?? 'Tarik tunai';

    const transferTx = await insertTransactionRow(supabase, {
      householdId,
      snapshotId,
      walletId: fromWallet.id,
      targetWalletId: toWallet.id,
      targetEntryId: null,
      entryId: null,
      kind: 'transfer',
      paymentMethod: 'bank_transfer',
      merchantOrNote: transferNote,
      amount,
      adminFee,
      txDate,
      createdBy: userId,
    });

    if (!transferTx) {
      const [fromRollback, toRollback] = await Promise.all([
        updateWalletBalanceWithVersion(supabase, {
          walletId: fromWallet.id,
          householdId,
          nextBalance: fromWallet.balance,
          expectedVersion: fromUpdate.wallet.version,
        }),
        updateWalletBalanceWithVersion(supabase, {
          walletId: toWallet.id,
          householdId,
          nextBalance: toWallet.balance,
          expectedVersion: toUpdate.wallet.version,
        }),
      ]);
      const rollbackFailed = !fromRollback.ok || !toRollback.ok;
      return {
        ok: false,
        wallet: fromRollback.ok
          ? fromRollback.wallet
          : (fromRollback.latest ?? fromUpdate.wallet),
        targetWallet: toRollback.ok
          ? toRollback.wallet
          : (toRollback.latest ?? toUpdate.wallet),
        error: rollbackFailed
          ? 'Gagal menyimpan catatan tarik tunai dan pembatalan otomatis saldo tidak lengkap; periksa saldo terbaru.'
          : 'Gagal menyimpan catatan tarik tunai.',
      };
    }

    let adminFeeTx: TransactionDTO | null = null;
    if (adminFee > 0) {
      adminFeeTx = await insertTransactionRow(supabase, {
        householdId,
        snapshotId,
        walletId: fromWallet.id,
        targetWalletId: null,
        targetEntryId: null,
        entryId: entryCheck.entryId,
        kind: 'expense',
        paymentMethod: 'bank_transfer',
        merchantOrNote: `Biaya admin: ${transferNote}`,
        amount: adminFee,
        adminFee: 0,
        txDate,
        createdBy: userId,
      });

      if (!adminFeeTx) {
        const { error: deleteTransferError } = await supabase
          .from('transactions')
          .delete()
          .eq('id', transferTx.id)
          .eq('household_id', householdId);

        const [fromRollback, toRollback] = await Promise.all([
          updateWalletBalanceWithVersion(supabase, {
            walletId: fromWallet.id,
            householdId,
            nextBalance: fromWallet.balance,
            expectedVersion: fromUpdate.wallet.version,
          }),
          updateWalletBalanceWithVersion(supabase, {
            walletId: toWallet.id,
            householdId,
            nextBalance: toWallet.balance,
            expectedVersion: toUpdate.wallet.version,
          }),
        ]);
        const rollbackFailed =
          Boolean(deleteTransferError) || !fromRollback.ok || !toRollback.ok;
        return {
          ok: false,
          wallet: fromRollback.ok
            ? fromRollback.wallet
            : (fromRollback.latest ?? fromUpdate.wallet),
          targetWallet: toRollback.ok
            ? toRollback.wallet
            : (toRollback.latest ?? toUpdate.wallet),
          error: rollbackFailed
            ? 'Gagal mencatat biaya admin dan pembatalan otomatis transaksi/saldo tidak lengkap; periksa riwayat dan saldo terbaru.'
            : 'Gagal mencatat biaya admin tarik tunai. Saldo dompet telah dikembalikan.',
        };
      }
    }

    revalidateFinancePaths();
    return {
      ok: true,
      transaction: transferTx,
      adminFeeTransaction: adminFeeTx,
      wallet: fromUpdate.wallet,
      targetWallet: toUpdate.wallet,
    };
  }

  // kind === 'cc_payment'
  if (!isValidUuid(input.fromWalletId)) {
    return { ok: false, error: 'Pilih rekening pembayaran terlebih dahulu.' };
  }
  if (!snapshotId) {
    return { ok: false, error: 'Periode bulan tidak ditemukan.' };
  }

  const fromWallet = await fetchWalletById(
    supabase,
    input.fromWalletId,
    householdId,
  );
  if (!fromWallet) {
    return { ok: false, error: 'Rekening pembayaran tidak ditemukan.' };
  }

  const ccResolved = await resolveCreditCardDebtEntry(supabase, {
    householdId,
    snapshotId,
    targetEntryId: input.targetEntryId,
  });
  if ('error' in ccResolved) {
    return { ok: false, error: ccResolved.error };
  }
  const ccEntry = ccResolved.entry;

  const expectedWalletVersion =
    input.expectedWalletVersion ?? fromWallet.version;
  const expectedEntryVersion = ccResolved.replacedDeletedTarget
    ? ccEntry.version
    : (input.expectedEntryVersion ?? ccEntry.version);

  const walletUpdate = await updateWalletBalanceWithVersion(supabase, {
    walletId: fromWallet.id,
    householdId,
    nextBalance: fromWallet.balance - amount,
    expectedVersion: expectedWalletVersion,
  });
  if (!walletUpdate.ok) {
    return {
      ok: false,
      conflict: walletUpdate.conflict,
      wallet: walletUpdate.latest,
      error: walletUpdate.error,
    };
  }

  const nextDebtAmount = Math.max(0, ccEntry.amount - amount);
  const ccUpdate = await updateEntryAmountWithVersion(supabase, {
    entryId: ccEntry.id,
    householdId,
    userId,
    nextAmount: nextDebtAmount,
    expectedVersion: expectedEntryVersion,
  });
  if (!ccUpdate.ok) {
    // Compensating rollback on bank wallet
    const rollback = await updateWalletBalanceWithVersion(supabase, {
      walletId: fromWallet.id,
      householdId,
      nextBalance: fromWallet.balance,
      expectedVersion: walletUpdate.wallet.version,
    });
    const restoredWallet = rollback.ok ? rollback.wallet : rollback.latest;
    return {
      ok: false,
      conflict: ccUpdate.conflict,
      wallet: restoredWallet,
      targetEntry: ccUpdate.latest,
      error: rollback.ok
        ? ccUpdate.error
        : `${ccUpdate.error} Pembatalan otomatis saldo rekening bank gagal; nilai terbaru telah dimuat.`,
    };
  }

  const tx = await insertTransactionRow(supabase, {
    householdId,
    snapshotId,
    walletId: fromWallet.id,
    targetWalletId: null,
    targetEntryId: ccEntry.id,
    entryId: null,
    kind: 'cc_payment',
    paymentMethod: 'bank_transfer',
    merchantOrNote:
      cleanOptionalNote(input.merchantOrNote) ?? 'Bayar Kartu Kredit',
    amount,
    adminFee: 0,
    txDate,
    createdBy: userId,
  });

  if (!tx) {
    const [walletRollback, entryRollback] = await Promise.all([
      updateWalletBalanceWithVersion(supabase, {
        walletId: fromWallet.id,
        householdId,
        nextBalance: fromWallet.balance,
        expectedVersion: walletUpdate.wallet.version,
      }),
      updateEntryAmountWithVersion(supabase, {
        entryId: ccEntry.id,
        householdId,
        userId,
        nextAmount: ccEntry.amount,
        expectedVersion: ccUpdate.entry.version,
      }),
    ]);
    const rollbackFailed = !walletRollback.ok || !entryRollback.ok;
    return {
      ok: false,
      wallet: walletRollback.ok
        ? walletRollback.wallet
        : (walletRollback.latest ?? walletUpdate.wallet),
      targetEntry: entryRollback.ok
        ? entryRollback.entry
        : (entryRollback.latest ?? ccUpdate.entry),
      error: rollbackFailed
        ? 'Gagal menyimpan pembayaran kartu kredit dan pembatalan otomatis tidak lengkap; periksa saldo terbaru.'
        : 'Gagal menyimpan catatan pembayaran kartu kredit.',
    };
  }

  revalidateFinancePaths();
  return {
    ok: true,
    transaction: tx,
    wallet: walletUpdate.wallet,
    targetEntry: ccUpdate.entry,
  };
}

/**
 * Reconciles a wallet's tracked balance to the user's actual balance (`version`-checked)
 * and logs an `adjustment` transaction with `merchant_or_note = 'Tidak tercatat'`
 * and the signed delta (`actualBalance - trackedBalance`).
 */
export async function adjustWalletBalance(
  input: AdjustWalletBalanceInput,
): Promise<AdjustWalletBalanceResult> {
  if (!isValidUuid(input.walletId)) {
    return { ok: false, error: 'ID dompet tidak valid.' };
  }
  if (!Number.isFinite(input.actualBalance) || input.actualBalance < 0) {
    return { ok: false, error: 'Saldo aktual tidak boleh negatif.' };
  }

  const actualBalance = Math.round(input.actualBalance);
  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, userId, householdId } = context;

  const dateInfo = await resolveTransactionDateAndSnapshot(
    supabase,
    householdId,
    input.txDate,
  );
  if ('error' in dateInfo) {
    return { ok: false, error: dateInfo.error };
  }
  const { txDate, snapshotId } = dateInfo;

  const wallet = await fetchWalletById(supabase, input.walletId, householdId);
  if (!wallet) {
    return { ok: false, error: 'Dompet tidak ditemukan.' };
  }

  if (
    typeof input.expectedVersion === 'number' &&
    wallet.version !== input.expectedVersion
  ) {
    return {
      ok: false,
      conflict: true,
      latestWallet: wallet,
      error:
        'Saldo dompet baru saja diubah oleh pasangan Anda. Nilai terbaru telah dimuat.',
    };
  }

  const expectedVersion = input.expectedVersion ?? wallet.version;
  const delta = actualBalance - wallet.balance;

  if (delta === 0) {
    return {
      ok: true,
      wallet,
      delta: 0,
      transaction: null,
    };
  }

  const walletUpdate = await updateWalletBalanceWithVersion(supabase, {
    walletId: wallet.id,
    householdId,
    nextBalance: actualBalance,
    expectedVersion,
  });

  if (!walletUpdate.ok) {
    return {
      ok: false,
      conflict: walletUpdate.conflict,
      latestWallet: walletUpdate.latest,
      error: walletUpdate.error,
    };
  }

  const tx = await insertTransactionRow(supabase, {
    householdId,
    snapshotId,
    walletId: wallet.id,
    targetWalletId: null,
    targetEntryId: null,
    entryId: null,
    kind: 'adjustment',
    paymentMethod: null,
    merchantOrNote: 'Tidak tercatat',
    amount: delta,
    adminFee: 0,
    txDate,
    createdBy: userId,
  });

  if (!tx) {
    const rollback = await updateWalletBalanceWithVersion(supabase, {
      walletId: wallet.id,
      householdId,
      nextBalance: wallet.balance,
      expectedVersion: walletUpdate.wallet.version,
    });
    const latestWallet = rollback.ok
      ? rollback.wallet
      : (rollback.latest ?? walletUpdate.wallet);
    return {
      ok: false,
      latestWallet,
      error: rollback.ok
        ? 'Gagal menyimpan catatan penyesuaian saldo.'
        : 'Gagal menyimpan catatan penyesuaian saldo dan pembatalan otomatis saldo gagal; nilai terbaru telah dimuat.',
    };
  }

  revalidateFinancePaths();
  return {
    ok: true,
    wallet: walletUpdate.wallet,
    delta,
    transaction: tx,
  };
}

/**
 * Deletes an income, expense, or transfer transaction and reverses its wallet balance impact
 * inside a single atomic DB transaction (`delete_wallet_transaction` RPC).
 */
export async function deleteTransaction(
  transactionId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isValidUuid(transactionId)) {
    return { ok: false, error: 'ID transaksi tidak valid.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase } = context;

  const { error } = await supabase.rpc('delete_wallet_transaction', {
    p_transaction_id: transactionId,
  });

  if (error) {
    const isMissingRpc = error.code === '42883' || error.code === 'PGRST202';
    return {
      ok: false,
      error: isMissingRpc
        ? 'Fungsi hapus transaksi belum aktif. Jalankan migrasi 0013_harden_wallet_rls_and_atomic_rpcs.sql di Supabase.'
        : error.message,
    };
  }

  revalidateFinancePaths();
  revalidatePath('/transaksi');
  return { ok: true };
}

/**
 * Updates an income or expense transaction's amount, note, or date and adjusts its wallet balance
 * inside a single atomic DB transaction (`update_wallet_transaction` RPC).
 */
export async function updateTransaction(input: {
  transactionId: string;
  amount: number;
  merchantOrNote?: string | null;
  txDate?: string;
  entryId?: string | null;
}): Promise<
  | {
      ok: true;
      amount: number;
      merchantOrNote: string | null;
      txDate: string;
      entryId?: string | null;
      entryName?: string | null;
    }
  | { ok: false; error: string }
> {
  if (!isValidUuid(input.transactionId)) {
    return { ok: false, error: 'ID transaksi tidak valid.' };
  }

  const nextAmount = Math.round(input.amount);
  if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
    return { ok: false, error: 'Nominal transaksi harus lebih dari Rp 0.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, householdId } = context;

  let nextEntryId: string | null | undefined;
  let nextEntryName: string | null | undefined;
  if (input.entryId !== undefined) {
    if (!input.entryId) {
      nextEntryId = null;
      nextEntryName = null;
    } else {
      if (!isValidUuid(input.entryId)) {
        return { ok: false, error: 'Pos budget tidak valid.' };
      }
      const { data: entryRow, error: entryError } = await supabase
        .from('entries')
        .select('id, name')
        .eq('id', input.entryId)
        .eq('household_id', householdId)
        .eq('is_deleted', false)
        .maybeSingle();

      if (entryError || !entryRow) {
        return {
          ok: false,
          error: 'Pos budget tidak ditemukan atau sudah dihapus.',
        };
      }
      nextEntryId = entryRow.id as string;
      nextEntryName = entryRow.name as string;
    }
  }

  const nextNote =
    input.merchantOrNote !== undefined
      ? cleanOptionalNote(input.merchantOrNote)
      : null;
  const nextDate =
    input.txDate && parseYearMonthFromDate(input.txDate)
      ? input.txDate
      : getJakartaDateString();

  const { error } = await supabase.rpc('update_wallet_transaction', {
    p_transaction_id: input.transactionId,
    p_amount: nextAmount,
    p_note: nextNote,
    p_tx_date: nextDate,
  });

  if (error) {
    const isMissingRpc = error.code === '42883' || error.code === 'PGRST202';
    return {
      ok: false,
      error: isMissingRpc
        ? 'Fungsi edit transaksi belum aktif. Jalankan migrasi 0013_harden_wallet_rls_and_atomic_rpcs.sql di Supabase.'
        : error.message,
    };
  }

  if (nextEntryId !== undefined) {
    const { error: entryUpdateError } = await supabase
      .from('transactions')
      .update({ entry_id: nextEntryId })
      .eq('id', input.transactionId)
      .eq('household_id', householdId);

    if (entryUpdateError) {
      return {
        ok: false,
        error: `Nominal tersimpan, tetapi gagal memperbarui pos budget: ${entryUpdateError.message}`,
      };
    }
  }

  revalidateFinancePaths();
  revalidatePath('/transaksi');
  return {
    ok: true,
    amount: nextAmount,
    merchantOrNote: nextNote,
    txDate: nextDate,
    ...(nextEntryId !== undefined
      ? { entryId: nextEntryId, entryName: nextEntryName ?? null }
      : {}),
  };
}

export interface TransactionSheetContextData {
  wallets: WalletDTO[];
  cashflowCategories: CashflowCategoryDTO[];
  cashflowEntries: CashflowEntryDTO[];
}

/**
 * Loads wallets and active-month cashflow categories/entries for the global
 * `+ Catat Transaksi` modal and Beranda quick-chat bar.
 */
export async function getTransactionSheetContext(): Promise<TransactionSheetContextData> {
  const context = await getCallerContext();
  if ('error' in context) {
    return { wallets: [], cashflowCategories: [], cashflowEntries: [] };
  }
  const { supabase, householdId } = context;
  const { year, month } = getJakartaYearMonth();

  const [{ data: walletRows }, { data: categoryRows }, { data: snapshotRow }] =
    await Promise.all([
      supabase
        .from('wallets')
        .select(`${WALLET_COLUMNS}, scope, owner_user_id`)
        .eq('household_id', householdId)
        .order('created_at', { ascending: true }),
      supabase
        .from('categories')
        .select(
          'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
        )
        .eq('household_id', householdId)
        .eq('section', 'cashflow_monthly')
        .eq('is_hidden', false)
        .order('sort_order', { ascending: true }),
      supabase
        .from('snapshots')
        .select('id')
        .eq('household_id', householdId)
        .eq('year', year)
        .eq('month', month)
        .maybeSingle(),
    ]);

  let entries: CashflowEntryDTO[] = [];
  if (snapshotRow?.id) {
    const { data: entryRows } = await supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('household_id', householdId)
      .eq('snapshot_id', snapshotRow.id)
      .eq('is_deleted', false)
      .order('created_at', { ascending: true });
    entries = ((entryRows ?? []) as RawEntryRow[]).map(mapEntryRow);
  }

  const cashflowCategories: CashflowCategoryDTO[] = (categoryRows ?? []).map(
    (row) => ({
      id: row.id as string,
      section: row.section as 'cashflow_monthly' | 'cashflow_annual',
      groupKey: row.group_key as string,
      groupLabel: row.group_label as string,
      resumeBucket: row.resume_bucket as CashflowCategoryDTO['resumeBucket'],
      isDefault: Boolean(row.is_default),
      isHidden: Boolean(row.is_hidden),
      sortOrder: (row.sort_order as number) ?? 0,
    }),
  );

  return {
    wallets: ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow),
    cashflowCategories,
    cashflowEntries: entries,
  };
}
