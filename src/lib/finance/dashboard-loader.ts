import {
  getJakartaYearMonth,
  normalizeEntryName,
} from '@/lib/actions/entries-rules';
import {
  isValidWorkspaceMode,
  parseOnboardingMeta,
  type OnboardingMetadata,
  type WorkspaceMode,
} from '@/lib/actions/household-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  mapEntryRow,
  mapWalletRow,
  toInt,
  WALLET_COLUMNS,
  type RawEntryRow,
  type RawWalletRow,
} from '@/lib/actions/server-context';
import type {
  PaymentMethod,
  TransactionKind,
} from '@/lib/actions/transactions-rules';
import { calculateRatios } from '@/lib/finance/ratios';
import { calculateResume, toRatioInput } from '@/lib/finance/resume';
import type {
  CashflowBucket,
  CashflowEntry,
  CategorySection,
  CheckUpResult,
  NeracaSummary,
  ResumeBucket,
  ResumeResult,
} from '@/lib/finance/types';
import { createClient } from '@/lib/supabase/server';

export interface ExpenseRealizationItem {
  entryId: string;
  entryName: string;
  groupLabel: string;
  plannedAmount: number;
  actualAmount: number;
}

export interface RecentTransactionItem {
  id: string;
  kind: TransactionKind;
  paymentMethod: PaymentMethod | null;
  merchantOrNote: string | null;
  amount: number;
  adminFee: number;
  txDate: string;
  walletName: string | null;
  targetWalletName: string | null;
  entryName: string | null;
}

export interface PrimaryWalletSummary {
  id: string;
  name: string;
  balance: number;
  version: number;
}

export interface DashboardData {
  householdId: string;
  householdName: string;
  workspaceMode: WorkspaceMode;
  onboardingMeta: OnboardingMetadata;
  primaryWallet: PrimaryWalletSummary | null;
  year: number;
  month: number;
  isActiveMonth: boolean;
  snapshotId: string | null;
  hasFilledCashflow: boolean;
  hasFilledMonthlyCashflow: boolean;
  hasNonZeroNeracaOrWallet: boolean;
  canCopyPreviousMonth: boolean;
  previousPeriod: { year: number; month: number };
  walletsTotal: number;
  resume: ResumeResult;
  checkUp: CheckUpResult;
  realization: {
    hasLinkedExpenses: boolean;
    totalActual: number;
    actualTotalExpenses: number;
    actualTotalIncome: number;
    totalPlannedForTracked: number;
    totalPlannedOutflow: number;
    items: ExpenseRealizationItem[];
  };
  recentTransactions: RecentTransactionItem[];
}

interface RawCategoryRow {
  id: string;
  section: CategorySection;
  group_key: string;
  group_label: string;
  resume_bucket: ResumeBucket;
}

interface RawSnapshotRow {
  id: string;
  year: number;
  month: number;
}

interface RawTransactionRow {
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
}

export async function loadDashboardData(params?: {
  year?: number;
  month?: number;
}): Promise<
  | { status: 'unauthenticated' }
  | { status: 'no_household' }
  | { status: 'ready'; data: DashboardData }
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
    console.error('[dashboard-loader] membershipError:', membershipError);
    throw new Error(
      `Failed to load household membership: ${membershipError.message ?? 'unknown'}`,
    );
  }

  if (!membership?.household_id) {
    return { status: 'no_household' };
  }

  const householdId = membership.household_id as string;
  const activePeriod = getJakartaYearMonth();
  const year = params?.year ?? activePeriod.year;
  const month = params?.month ?? activePeriod.month;
  const isActiveMonth =
    year === activePeriod.year && month === activePeriod.month;

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;

  const [
    { data: household, error: householdError },
    { data: initialCategories, error: categoriesError },
    { data: walletRows, error: walletsError },
    { data: snapshotRows, error: snapshotsError },
    { data: annualNonZeroRows, error: annualNonZeroError },
    { data: recentTxRows, error: recentTxError },
  ] = await Promise.all([
    supabase
      .from('households')
      .select('name, mode, onboarding_meta')
      .eq('id', householdId)
      .maybeSingle(),
    supabase
      .from('categories')
      .select('id, section, group_key, group_label, resume_bucket')
      .eq('household_id', householdId)
      .order('sort_order', { ascending: true }),
    supabase
      .from('wallets')
      .select(WALLET_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: true }),
    supabase
      .from('snapshots')
      .select('id, year, month')
      .eq('household_id', householdId)
      .order('year', { ascending: false })
      .order('month', { ascending: false }),
    supabase
      .from('entries')
      .select('id')
      .eq('household_id', householdId)
      .is('snapshot_id', null)
      .eq('year', year)
      .eq('is_deleted', false)
      .gt('amount', 0)
      .limit(1),
    supabase
      .from('transactions')
      .select(
        'id, kind, payment_method, merchant_or_note, amount, admin_fee, tx_date, wallet_id, target_wallet_id, entry_id',
      )
      .eq('household_id', householdId)
      .order('tx_date', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(5),
  ]);

  if (householdError) {
    throw new Error('Failed to load household');
  }
  if (categoriesError) {
    throw new Error('Failed to load household categories');
  }
  if (walletsError) {
    throw new Error('Failed to load household wallets');
  }
  if (snapshotsError) {
    throw new Error('Failed to load household snapshots');
  }
  if (annualNonZeroError) {
    throw new Error('Failed to load annual cashflow check');
  }
  if (recentTxError) {
    throw new Error('Failed to load recent transactions');
  }

  let categoryRows = (initialCategories ?? []) as RawCategoryRow[];
  if (categoryRows.length === 0) {
    const { error: seedError } = await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    if (seedError) {
      throw new Error('Failed to seed household default categories');
    }
    const { data: seededCategories, error: seededCategoriesError } =
      await supabase
        .from('categories')
        .select('id, section, group_key, group_label, resume_bucket')
        .eq('household_id', householdId)
        .order('sort_order', { ascending: true });
    if (seededCategoriesError) {
      throw new Error('Failed to load seeded household categories');
    }
    categoryRows = (seededCategories ?? []) as RawCategoryRow[];
  }

  const snapshots = (snapshotRows ?? []) as RawSnapshotRow[];
  const existingCurrentSnapshot = snapshots.find(
    (s) => s.year === year && s.month === month,
  );
  let currentSnapshotId: string | null = existingCurrentSnapshot?.id ?? null;
  if (!currentSnapshotId && isActiveMonth) {
    currentSnapshotId = await ensureSnapshotId(supabase, householdId, year, month);
    if (!currentSnapshotId) {
      throw new Error('Failed to resolve active monthly snapshot');
    }
  }
  const prevSnapshot = snapshots.find(
    (s) => s.year === prevYear && s.month === prevMonth,
  );

  const [
    { data: currentEntryRows, error: currentEntriesError },
    { data: linkedExpenseRows, error: linkedExpensesError },
    { data: prevEntryRows, error: prevEntriesError },
  ] = await Promise.all([
    currentSnapshotId
      ? supabase
          .from('entries')
          .select(ENTRY_COLUMNS)
          .eq('household_id', householdId)
          .eq('snapshot_id', currentSnapshotId)
          .eq('is_deleted', false)
      : Promise.resolve({ data: [] as RawEntryRow[], error: null }),
    currentSnapshotId
      ? supabase
          .from('transactions')
          .select('kind, entry_id, amount')
          .eq('household_id', householdId)
          .eq('snapshot_id', currentSnapshotId)
          .in('kind', ['income', 'expense'])
      : Promise.resolve({
          data: [] as Array<{
            kind: 'income' | 'expense';
            entry_id: string | null;
            amount: number | string;
          }>,
          error: null,
        }),
    prevSnapshot?.id
      ? supabase
          .from('entries')
          .select('category_id, amount')
          .eq('household_id', householdId)
          .eq('snapshot_id', prevSnapshot.id)
          .eq('is_deleted', false)
          .gt('amount', 0)
      : Promise.resolve({
          data: [] as Array<{ category_id: string; amount: number | string }>,
          error: null,
        }),
  ]);

  if (currentEntriesError || linkedExpensesError || prevEntriesError) {
    throw new Error('Failed to load snapshot entries or realization data');
  }

  const categoryById = new Map(categoryRows.map((c) => [c.id, c]));
  const currentEntries = ((currentEntryRows ?? []) as RawEntryRow[]).map(
    mapEntryRow,
  );
  const wallets = ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow);
  const walletsTotal = wallets.reduce((sum, wallet) => sum + wallet.balance, 0);

  const cashflowEntries: CashflowEntry[] = [];
  const neracaTotals: NeracaSummary = {
    assetLiquid: 0,
    assetInvest: 0,
    assetNonLiquid: 0,
    debtShort: 0,
    debtLong: 0,
  };

  let hasNonZeroNeracaEntry = false;

  for (const entry of currentEntries) {
    if (entry.isDeleted) {
      continue;
    }
    const category = categoryById.get(entry.categoryId);
    if (!category) {
      continue;
    }

    if (category.section === 'cashflow_monthly') {
      cashflowEntries.push({
        id: entry.id,
        name: entry.name,
        bucket: category.resume_bucket as CashflowBucket,
        amount: entry.amount,
        isMortgage: entry.isMortgage,
        section: 'cashflow_monthly',
        isDeleted: false,
      });
    } else if (category.section === 'neraca') {
      if (
        isActiveMonth &&
        category.group_key === 'asset_liquid' &&
        normalizeEntryName(entry.name) === 'dompet'
      ) {
        continue;
      }

      if (entry.amount > 0) {
        hasNonZeroNeracaEntry = true;
      }

      switch (category.group_key) {
        case 'asset_liquid':
          neracaTotals.assetLiquid += entry.amount;
          break;
        case 'asset_invest':
          neracaTotals.assetInvest += entry.amount;
          break;
        case 'asset_nonliquid':
          neracaTotals.assetNonLiquid += entry.amount;
          break;
        case 'debt_short':
          neracaTotals.debtShort += entry.amount;
          break;
        case 'debt_long':
          neracaTotals.debtLong += entry.amount;
          break;
      }
    }
  }

  if (isActiveMonth) {
    neracaTotals.assetLiquid += walletsTotal;
  }

  const resume = calculateResume(cashflowEntries, neracaTotals);
  const checkUp = calculateRatios(toRatioInput(resume));

  const hasFilledMonthlyCashflow = cashflowEntries.some((e) => e.amount > 0);
  const hasFilledCashflow =
    hasFilledMonthlyCashflow || (annualNonZeroRows ?? []).length > 0;
  const hasNonZeroNeracaOrWallet =
    hasNonZeroNeracaEntry || wallets.some((w) => w.balance !== 0);

  const copyableCategoryIds = new Set(
    categoryRows
      .filter(
        (c) => c.section === 'cashflow_monthly' || c.section === 'neraca',
      )
      .map((c) => c.id),
  );
  const prevHasCopyableData = (prevEntryRows ?? []).some(
    (row) =>
      copyableCategoryIds.has(row.category_id) && toInt(row.amount) > 0,
  );
  const canCopyPreviousMonth =
    isActiveMonth && !hasFilledMonthlyCashflow && prevHasCopyableData;

  // Build realization breakdown for all income/expense transactions in current snapshot
  const actualByEntryId = new Map<string, number>();
  let actualTotalExpenses = 0;
  let actualTotalIncome = 0;
  for (const row of linkedExpenseRows ?? []) {
    const amt = toInt(row.amount);
    if (amt <= 0) {
      continue;
    }
    if (row.kind === 'income') {
      actualTotalIncome += amt;
      continue;
    }
    actualTotalExpenses += amt;
    if (row.entry_id) {
      actualByEntryId.set(
        row.entry_id,
        (actualByEntryId.get(row.entry_id) ?? 0) + amt,
      );
    }
  }

  const entryById = new Map(currentEntries.map((e) => [e.id, e]));
  const realizationItems: ExpenseRealizationItem[] = [];
  for (const [entryId, actualAmount] of actualByEntryId.entries()) {
    const entry = entryById.get(entryId);
    const category = entry ? categoryById.get(entry.categoryId) : undefined;
    realizationItems.push({
      entryId,
      entryName: entry?.name ?? 'Pos pengeluaran',
      groupLabel: category?.group_label ?? 'Pengeluaran',
      plannedAmount: entry?.amount ?? 0,
      actualAmount,
    });
  }
  realizationItems.sort((a, b) => b.actualAmount - a.actualAmount);

  const totalActual = realizationItems.reduce(
    (sum, item) => sum + item.actualAmount,
    0,
  );
  const totalPlannedForTracked = realizationItems.reduce(
    (sum, item) => sum + item.plannedAmount,
    0,
  );

  // Build recent transactions list
  const walletNameById = new Map(wallets.map((w) => [w.id, w.name]));
  const txRows = (recentTxRows ?? []) as RawTransactionRow[];
  const missingEntryIds = txRows
    .map((tx) => tx.entry_id)
    .filter(
      (id): id is string => typeof id === 'string' && !entryById.has(id),
    );

  if (missingEntryIds.length > 0) {
    const { data: extraEntries, error: extraEntriesError } = await supabase
      .from('entries')
      .select('id, name')
      .eq('household_id', householdId)
      .in('id', Array.from(new Set(missingEntryIds)));
    if (extraEntriesError) {
      throw new Error('Failed to load transaction entry labels');
    }
    for (const row of extraEntries ?? []) {
      entryById.set(row.id as string, {
        id: row.id as string,
        snapshotId: null,
        year: null,
        householdId,
        categoryId: '',
        name: row.name as string,
        amount: 0,
        isMortgage: false,
        isDeleted: false,
        deletedBy: null,
        deletedAt: null,
        version: 1,
        updatedAt: '',
      });
    }
  }

  const recentTransactions: RecentTransactionItem[] = txRows.map((tx) => ({
    id: tx.id,
    kind: tx.kind,
    paymentMethod: tx.payment_method,
    merchantOrNote: tx.merchant_or_note,
    amount: toInt(tx.amount),
    adminFee: toInt(tx.admin_fee),
    txDate: tx.tx_date,
    walletName: tx.wallet_id ? (walletNameById.get(tx.wallet_id) ?? null) : null,
    targetWalletName: tx.target_wallet_id
      ? (walletNameById.get(tx.target_wallet_id) ?? null)
      : null,
    entryName: tx.entry_id ? (entryById.get(tx.entry_id)?.name ?? null) : null,
  }));

  const workspaceMode: WorkspaceMode = isValidWorkspaceMode(
    (household as { mode?: unknown } | null)?.mode,
  )
    ? ((household as { mode: WorkspaceMode }).mode)
    : 'household';
  const onboardingMeta = parseOnboardingMeta(
    (household as { onboarding_meta?: unknown } | null)?.onboarding_meta,
  );
  const firstWallet = wallets[0] ?? null;

  return {
    status: 'ready',
    data: {
      householdId,
      householdName: (household?.name as string | undefined) ?? 'Rumah Tangga',
      workspaceMode,
      onboardingMeta,
      primaryWallet: firstWallet
        ? {
            id: firstWallet.id,
            name: firstWallet.name,
            balance: firstWallet.balance,
            version: firstWallet.version,
          }
        : null,
      year,
      month,
      isActiveMonth,
      snapshotId: currentSnapshotId ?? null,
      hasFilledCashflow,
      hasFilledMonthlyCashflow,
      hasNonZeroNeracaOrWallet,
      canCopyPreviousMonth,
      previousPeriod: { year: prevYear, month: prevMonth },
      walletsTotal,
      resume,
      checkUp,
      realization: {
        hasLinkedExpenses: realizationItems.length > 0,
        totalActual,
        actualTotalExpenses,
        actualTotalIncome,
        totalPlannedForTracked,
        totalPlannedOutflow: resume.cashflow.totalOutflow,
        items: realizationItems,
      },
      recentTransactions,
    },
  };
}
