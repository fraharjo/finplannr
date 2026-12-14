import { createClient } from '@/lib/supabase/server';
import type { CashflowEntryDTO } from './entries-rules';
import type { WalletDTO, WalletType } from './wallets-rules';

export type ServerSupabaseClient = Awaited<ReturnType<typeof createClient>>;

export interface RawWalletRow {
  id: string;
  household_id: string;
  name: string;
  type: WalletType;
  balance: number | string;
  version: number;
  updated_at: string;
  scope?: 'shared' | 'balance_only' | 'personal' | null;
  owner_user_id?: string | null;
}

export interface RawEntryRow {
  id: string;
  snapshot_id: string | null;
  year: number | null;
  household_id: string;
  category_id: string;
  name: string;
  amount: number | string;
  is_mortgage: boolean;
  is_one_time?: boolean;
  is_deleted: boolean;
  deleted_by: string | null;
  deleted_at: string | null;
  version: number;
  updated_at: string;
}

export const WALLET_COLUMNS =
  'id, household_id, name, type, balance, version, updated_at';

export const ENTRY_COLUMNS =
  'id, snapshot_id, year, household_id, category_id, name, amount, is_mortgage, is_one_time, is_deleted, deleted_by, deleted_at, version, updated_at';

export function toInt(value: number | string): number {
  const numeric =
    typeof value === 'string' ? Number.parseInt(value, 10) : value;
  return Number.isFinite(numeric) ? numeric : 0;
}

export function mapWalletRow(row: RawWalletRow): WalletDTO {
  return {
    id: row.id,
    householdId: row.household_id,
    name: row.name,
    type: row.type,
    balance: toInt(row.balance),
    version: row.version,
    updatedAt: row.updated_at,
    scope:
      row.scope === 'personal' || row.scope === 'balance_only'
        ? row.scope
        : 'shared',
    ownerUserId: row.owner_user_id ?? null,
  };
}

export function isMissingScopeColumnError(error: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!error) return false;
  if (error.code === '42703' || error.code === 'PGRST204') return true;
  const msg = (error.message ?? '').toLowerCase();
  return (
    (msg.includes('scope') || msg.includes('owner_user_id')) &&
    (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}

export function mapEntryRow(row: RawEntryRow): CashflowEntryDTO {
  return {
    id: row.id,
    snapshotId: row.snapshot_id,
    year: row.year,
    householdId: row.household_id,
    categoryId: row.category_id,
    name: row.name,
    amount: toInt(row.amount),
    isMortgage: Boolean(row.is_mortgage),
    isOneTime: Boolean(row.is_one_time),
    isDeleted: Boolean(row.is_deleted),
    deletedBy: row.deleted_by,
    deletedAt: row.deleted_at,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

export async function getCallerContext(): Promise<
  | {
      supabase: ServerSupabaseClient;
      userId: string;
      householdId: string;
    }
  | { error: string }
> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const { data: membership, error: memberError } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (memberError || !membership?.household_id) {
    return { error: 'Anda belum tergabung dalam rumah tangga.' };
  }

  return {
    supabase,
    userId: user.id,
    householdId: membership.household_id as string,
  };
}

export async function ensureSnapshotId(
  supabase: ServerSupabaseClient,
  householdId: string,
  year: number,
  month: number,
): Promise<string | null> {
  const { data: existing, error: existingError } = await supabase
    .from('snapshots')
    .select('id')
    .eq('household_id', householdId)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  if (existingError) {
    return null;
  }

  if (existing?.id) {
    return existing.id as string;
  }

  const { data: inserted, error: insertError } = await supabase
    .from('snapshots')
    .insert({ household_id: householdId, year, month })
    .select('id')
    .single();

  if (!insertError && inserted?.id) {
    return inserted.id as string;
  }

  if (insertError && insertError.code !== '23505') {
    return null;
  }

  const { data: fallback, error: fallbackError } = await supabase
    .from('snapshots')
    .select('id')
    .eq('household_id', householdId)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  if (fallbackError) {
    return null;
  }

  return (fallback?.id as string | undefined) ?? null;
}

export async function fetchWalletById(
  supabase: ServerSupabaseClient,
  walletId: string,
  householdId: string,
): Promise<WalletDTO | null> {
  const { data } = await supabase
    .from('wallets')
    .select(WALLET_COLUMNS)
    .eq('id', walletId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (!data) {
    return null;
  }
  return mapWalletRow(data as RawWalletRow);
}

export async function updateWalletBalanceWithVersion(
  supabase: ServerSupabaseClient,
  params: {
    walletId: string;
    householdId: string;
    nextBalance: number;
    expectedVersion: number;
  },
): Promise<
  | { ok: true; wallet: WalletDTO }
  | { ok: false; conflict: boolean; latest?: WalletDTO; error: string }
> {
  const { data: updated, error } = await supabase
    .from('wallets')
    .update({
      balance: params.nextBalance,
      version: params.expectedVersion + 1,
    })
    .eq('id', params.walletId)
    .eq('household_id', params.householdId)
    .eq('version', params.expectedVersion)
    .select(WALLET_COLUMNS)
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      conflict: false,
      error: 'Gagal memperbarui saldo dompet. Silakan coba lagi.',
    };
  }

  if (!updated) {
    const latest = await fetchWalletById(
      supabase,
      params.walletId,
      params.householdId,
    );
    if (!latest) {
      return {
        ok: false,
        conflict: false,
        error: 'Dompet tidak ditemukan.',
      };
    }
    return {
      ok: false,
      conflict: true,
      latest,
      error:
        'Saldo dompet baru saja diubah oleh pasangan Anda. Nilai terbaru telah dimuat.',
    };
  }

  return { ok: true, wallet: mapWalletRow(updated as RawWalletRow) };
}
