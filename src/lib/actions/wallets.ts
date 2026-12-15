'use server';

import { revalidatePath } from 'next/cache';
import { isValidUuid } from './entries-rules';
import {
  getCallerContext,
  isMissingScopeColumnError,
  mapWalletRow,
  WALLET_COLUMNS,
  type RawWalletRow,
} from './server-context';
import {
  cleanWalletName,
  hasDuplicateWalletName,
  isValidWalletType,
  type OwnershipScope,
  type WalletDTO,
  type WalletType,
} from './wallets-rules';

export interface CreateWalletInput {
  name: string;
  type: WalletType;
  initialBalance?: number;
  scope?: OwnershipScope;
}

export interface WalletMutationResult {
  ok: boolean;
  wallet?: WalletDTO;
  error?: string;
}

export interface DeleteWalletInput {
  id: string;
  expectedVersion?: number;
}

function revalidateWalletPaths() {
  revalidatePath('/kekayaan');
  revalidatePath('/transaksi/baru');
  revalidatePath('/check-up');
  revalidatePath('/');
}

/**
 * Creates a household wallet (`cash`, `bank`, or `ewallet`) without storing
 * sensitive bank account numbers, card numbers, or credentials.
 */
export async function createWallet(
  input: CreateWalletInput,
): Promise<WalletMutationResult> {
  const cleanedName = cleanWalletName(input.name ?? '');
  if (!cleanedName) {
    return { ok: false, error: 'Nama dompet wajib diisi.' };
  }
  if (cleanedName.length > 60) {
    return { ok: false, error: 'Nama dompet maksimal 60 karakter.' };
  }
  if (!isValidWalletType(input.type)) {
    return { ok: false, error: 'Jenis dompet tidak valid.' };
  }

  const rawBalance = input.initialBalance ?? 0;
  if (!Number.isFinite(rawBalance) || rawBalance < 0) {
    return { ok: false, error: 'Saldo awal tidak boleh negatif.' };
  }
  const initialBalance = Math.round(rawBalance);

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, householdId } = context;

  const { data: existingWallets } = await supabase
    .from('wallets')
    .select('id, name')
    .eq('household_id', householdId);

  if (
    hasDuplicateWalletName(
      (existingWallets ?? []) as Array<{ id: string; name: string }>,
      cleanedName,
    )
  ) {
    return {
      ok: false,
      error: 'Dompet dengan nama tersebut sudah ada.',
    };
  }

  const scope: OwnershipScope =
    input.scope === 'personal' || input.scope === 'balance_only'
      ? input.scope
      : 'shared';

  let { data: inserted, error: insertError } = await supabase
    .from('wallets')
    .insert({
      household_id: householdId,
      name: cleanedName,
      type: input.type,
      balance: initialBalance,
      version: 1,
      scope,
      owner_user_id: scope === 'shared' ? null : context.userId,
    })
    .select(`${WALLET_COLUMNS}, scope, owner_user_id`)
    .single();

  if (insertError && isMissingScopeColumnError(insertError)) {
    const fallback = await supabase
      .from('wallets')
      .insert({
        household_id: householdId,
        name: cleanedName,
        type: input.type,
        balance: initialBalance,
        version: 1,
      })
      .select(WALLET_COLUMNS)
      .single();
    inserted = fallback.data as typeof inserted;
    insertError = fallback.error;
  }

  if (insertError || !inserted) {
    return { ok: false, error: 'Gagal menambahkan dompet baru.' };
  }

  revalidateWalletPaths();
  return { ok: true, wallet: mapWalletRow(inserted as RawWalletRow) };
}

/**
 * Removes a wallet if its expected version matches and no race modified it.
 */
export async function deleteWallet(
  input: DeleteWalletInput,
): Promise<{ ok: boolean; conflict?: boolean; error?: string }> {
  if (!isValidUuid(input.id)) {
    return { ok: false, error: 'ID dompet tidak valid.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, householdId } = context;

  let query = supabase
    .from('wallets')
    .delete()
    .eq('id', input.id)
    .eq('household_id', householdId);

  if (
    typeof input.expectedVersion === 'number' &&
    Number.isInteger(input.expectedVersion)
  ) {
    query = query.eq('version', input.expectedVersion);
  }

  const { data: deleted, error } = await query.select('id').maybeSingle();
  if (error) {
    return { ok: false, error: 'Gagal menghapus dompet. Silakan coba lagi.' };
  }
  if (!deleted) {
    return {
      ok: false,
      conflict: true,
      error: 'Data dompet telah berubah. Muat ulang halaman sebelum menghapus.',
    };
  }

  revalidateWalletPaths();
  return { ok: true };
}
