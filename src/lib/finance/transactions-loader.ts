import {
  isMissingScopeColumnError,
  mapWalletRow,
  toInt,
  WALLET_COLUMNS,
  type RawWalletRow,
} from '@/lib/actions/server-context';
import type {
  PaymentMethod,
  TransactionKind,
} from '@/lib/actions/transactions-rules';
import type {
  OwnershipScope,
  WalletDTO,
} from '@/lib/actions/wallets-rules';
import { createClient } from '@/lib/supabase/server';

export interface TransactionHistoryItem {
  id: string;
  kind: TransactionKind;
  paymentMethod: PaymentMethod | null;
  merchantOrNote: string | null;
  amount: number;
  adminFee: number;
  txDate: string;
  walletId: string | null;
  walletName: string | null;
  targetWalletName: string | null;
  entryId: string | null;
  entryName: string | null;
  scope: OwnershipScope;
}

export interface TransactionsPageData {
  householdName: string;
  wallets: WalletDTO[];
  transactions: TransactionHistoryItem[];
}

interface RawTxRow {
  id: string;
  kind: TransactionKind;
  payment_method: PaymentMethod | null;
  merchant_or_note: string | null;
  amount: number | string;
  admin_fee: number | string;
  tx_date: string;
  wallet_id: string | null;
  target_wallet_id: string | null;
  entry_id: string | null;
  scope?: 'shared' | 'personal' | null;
}

/**
 * Loads up to 200 recent transactions along with wallet and entry labels for `/transaksi`.
 */
export async function loadTransactionsPageData(): Promise<
  | { status: 'unauthenticated' }
  | { status: 'no_household' }
  | { status: 'ready'; data: TransactionsPageData }
> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { status: 'unauthenticated' };
  }

  const { data: membership, error: membershipError } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (membershipError) {
    throw new Error('Failed to load household membership');
  }

  if (!membership?.household_id) {
    return { status: 'no_household' };
  }

  const householdId = membership.household_id as string;

  const [
    { data: household },
    walletsRes,
    txRes,
  ] = await Promise.all([
    supabase
      .from('households')
      .select('name')
      .eq('id', householdId)
      .maybeSingle(),
    supabase
      .from('wallets')
      .select(`${WALLET_COLUMNS}, scope, owner_user_id`)
      .eq('household_id', householdId)
      .order('created_at', { ascending: true }),
    supabase
      .from('transactions')
      .select(
        'id, kind, payment_method, merchant_or_note, amount, admin_fee, tx_date, wallet_id, target_wallet_id, entry_id, scope',
      )
      .eq('household_id', householdId)
      .order('tx_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(200),
  ]);

  let walletRows = walletsRes.data;
  let walletError = walletsRes.error;
  let txRows = txRes.data;
  let txError = txRes.error;

  if (
    (walletError && isMissingScopeColumnError(walletError)) ||
    (txError && isMissingScopeColumnError(txError))
  ) {
    const [fallbackWallets, fallbackTxs] = await Promise.all([
      supabase
        .from('wallets')
        .select(WALLET_COLUMNS)
        .eq('household_id', householdId)
        .order('created_at', { ascending: true }),
      supabase
        .from('transactions')
        .select(
          'id, kind, payment_method, merchant_or_note, amount, admin_fee, tx_date, wallet_id, target_wallet_id, entry_id',
        )
        .eq('household_id', householdId)
        .order('tx_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
    ]);
    walletRows = fallbackWallets.data as typeof walletRows;
    walletError = fallbackWallets.error;
    txRows = fallbackTxs.data as typeof txRows;
    txError = fallbackTxs.error;
  }

  if (walletError || txError) {
    throw new Error('Failed to load transactions history');
  }

  const wallets = ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow);
  const walletNameById = new Map(wallets.map((w) => [w.id, w.name]));

  const rawTxs = (txRows ?? []) as RawTxRow[];
  const entryIds = Array.from(
    new Set(
      rawTxs
        .map((t) => t.entry_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const entryNameById = new Map<string, string>();
  if (entryIds.length > 0) {
    const { data: entryRows } = await supabase
      .from('entries')
      .select('id, name')
      .eq('household_id', householdId)
      .in('id', entryIds);
    for (const row of entryRows ?? []) {
      entryNameById.set(row.id as string, row.name as string);
    }
  }

  const transactions: TransactionHistoryItem[] = rawTxs.map((tx) => ({
    id: tx.id,
    kind: tx.kind,
    paymentMethod: tx.payment_method,
    merchantOrNote: tx.merchant_or_note,
    amount: toInt(tx.amount),
    adminFee: toInt(tx.admin_fee),
    txDate: tx.tx_date,
    walletId: tx.wallet_id,
    walletName: tx.wallet_id ? (walletNameById.get(tx.wallet_id) ?? null) : null,
    targetWalletName: tx.target_wallet_id
      ? (walletNameById.get(tx.target_wallet_id) ?? null)
      : null,
    entryId: tx.entry_id ?? null,
    entryName: tx.entry_id ? (entryNameById.get(tx.entry_id) ?? null) : null,
    scope: tx.scope === 'personal' ? 'personal' : 'shared',
  }));

  return {
    status: 'ready',
    data: {
      householdName: (household?.name as string | undefined) ?? 'Keuangan',
      wallets,
      transactions,
    },
  };
}
