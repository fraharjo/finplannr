import {
  getJakartaYearMonth,
  type CashflowCategoryDTO,
  type CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  mapEntryRow,
  mapWalletRow,
  WALLET_COLUMNS,
  type RawEntryRow,
  type RawWalletRow,
  type ServerSupabaseClient,
} from '@/lib/actions/server-context';
import { getJakartaDateString } from '@/lib/actions/transactions-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';
import type { NeracaBucket, ResumeBucket } from '@/lib/finance/types';
import { createClient } from '@/lib/supabase/server';

export interface NeracaCategoryDTO {
  id: string;
  section: 'neraca';
  groupKey: NeracaBucket | string;
  groupLabel: string;
  resumeBucket: ResumeBucket;
  isDefault: boolean;
  isHidden: boolean;
  sortOrder: number;
}

export interface NetWorthTrendPoint {
  year: number;
  month: number;
  label: string;
  netWorth: number;
}

export interface NeracaPageData {
  householdId: string;
  householdName: string;
  snapshotId: string;
  year: number;
  month: number;
  isActiveMonth: boolean;
  categories: NeracaCategoryDTO[];
  entries: CashflowEntryDTO[];
  wallets: WalletDTO[];
  netWorthHistory: NetWorthTrendPoint[];
  previousMonthNetWorth: number | null;
}

export interface NewTransactionPageData {
  householdId: string;
  householdName: string;
  snapshotId: string;
  year: number;
  month: number;
  defaultTxDate: string;
  wallets: WalletDTO[];
  creditCardDebtEntry: CashflowEntryDTO | null;
  cashflowCategories: CashflowCategoryDTO[];
  cashflowEntries: CashflowEntryDTO[];
}

interface RawCategoryRow {
  id: string;
  section: 'cashflow_monthly' | 'cashflow_annual' | 'neraca';
  group_key: string;
  group_label: string;
  resume_bucket: ResumeBucket;
  is_default: boolean;
  is_hidden: boolean;
  sort_order: number;
}

function mapNeracaCategoryRow(row: RawCategoryRow): NeracaCategoryDTO {
  return {
    id: row.id,
    section: 'neraca',
    groupKey: row.group_key,
    groupLabel: row.group_label,
    resumeBucket: row.resume_bucket,
    isDefault: Boolean(row.is_default),
    isHidden: Boolean(row.is_hidden),
    sortOrder: row.sort_order,
  };
}

async function seedMissingNeracaEntries(
  supabase: ServerSupabaseClient,
  params: {
    householdId: string;
    snapshotId: string;
    categories: RawCategoryRow[];
  },
) {
  const neracaCatIds = new Set(params.categories.map((c) => c.id));
  if (neracaCatIds.size === 0) {
    return;
  }

  const { data: existingMeta, error: existingMetaError } = await supabase
    .from('entries')
    .select('category_id')
    .eq('household_id', params.householdId)
    .eq('snapshot_id', params.snapshotId)
    .in('category_id', Array.from(neracaCatIds));

  if (existingMetaError) {
    throw new Error('Failed to inspect existing neraca entries');
  }

  const categoriesWithRows = new Set(
    (existingMeta ?? []).map((row) => row.category_id as string),
  );

  const seedPayloads: Array<Record<string, unknown>> = [];
  for (const cat of params.categories) {
    if (!cat.is_default || categoriesWithRows.has(cat.id)) {
      continue;
    }
    const spec = DEFAULT_CATEGORIES.find(
      (item) => item.section === 'neraca' && item.groupKey === cat.group_key,
    );
    if (!spec) {
      continue;
    }
    for (const item of spec.defaultItems) {
      if (item.isWalletSync) {
        continue;
      }
      seedPayloads.push({
        snapshot_id: params.snapshotId,
        year: null,
        household_id: params.householdId,
        category_id: cat.id,
        name: item.name,
        amount: 0,
        is_mortgage: false,
      });
    }
  }

  if (seedPayloads.length > 0) {
    const { error: seedInsertError } = await supabase
      .from('entries')
      .insert(seedPayloads);
    if (seedInsertError && seedInsertError.code !== '23505') {
      throw new Error('Failed to seed default neraca entries');
    }
  }
}

export async function loadNeracaPageData(params: {
  year: number;
  month: number;
}): Promise<
  | { status: 'unauthenticated' }
  | { status: 'no_household' }
  | { status: 'ready'; data: NeracaPageData }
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
    { data: household, error: householdError },
    { data: initialCategories, error: categoriesError },
    resolvedSnapshotId,
    { data: walletRows, error: walletsError },
  ] = await Promise.all([
    supabase
      .from('households')
      .select('name')
      .eq('id', householdId)
      .maybeSingle(),
    supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .eq('section', 'neraca')
      .order('sort_order', { ascending: true }),
    ensureSnapshotId(supabase, householdId, params.year, params.month),
    supabase
      .from('wallets')
      .select(WALLET_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: true }),
  ]);

  if (householdError) {
    throw new Error('Failed to load household');
  }
  if (categoriesError) {
    throw new Error('Failed to load neraca categories');
  }
  if (!resolvedSnapshotId) {
    throw new Error('Failed to resolve monthly snapshot for Neraca');
  }
  if (walletsError) {
    throw new Error('Failed to load household wallets');
  }

  const snapshotId = resolvedSnapshotId;

  let categoryRows = (initialCategories ?? []) as RawCategoryRow[];
  if (categoryRows.length === 0) {
    const { error: seedError } = await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    if (seedError) {
      throw new Error('Failed to seed household default categories');
    }
    const { data: seeded, error: seededError } = await supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .eq('section', 'neraca')
      .order('sort_order', { ascending: true });
    if (seededError) {
      throw new Error('Failed to load seeded neraca categories');
    }
    categoryRows = (seeded ?? []) as RawCategoryRow[];
  }

  const neracaCatIds = categoryRows.map((c) => c.id);

  let entryRows: RawEntryRow[] = [];
  if (neracaCatIds.length > 0) {
    const { data: initialEntryRows, error: initialEntriesError } =
      await supabase
        .from('entries')
        .select(ENTRY_COLUMNS)
        .eq('household_id', householdId)
        .eq('snapshot_id', snapshotId)
        .in('category_id', neracaCatIds)
        .order('created_at', { ascending: true });

    if (initialEntriesError) {
      throw new Error('Failed to load neraca entries');
    }

    const allRows = (initialEntryRows ?? []) as RawEntryRow[];
    const categoriesWithRows = new Set(allRows.map((row) => row.category_id));
    const seedPayloads: Array<Record<string, unknown>> = [];

    for (const cat of categoryRows) {
      if (!cat.is_default || categoriesWithRows.has(cat.id)) {
        continue;
      }
      const spec = DEFAULT_CATEGORIES.find(
        (item) => item.section === 'neraca' && item.groupKey === cat.group_key,
      );
      if (!spec) {
        continue;
      }
      for (const item of spec.defaultItems) {
        if (item.isWalletSync) {
          continue;
        }
        seedPayloads.push({
          snapshot_id: snapshotId,
          year: null,
          household_id: householdId,
          category_id: cat.id,
          name: item.name,
          amount: 0,
          is_mortgage: false,
        });
      }
    }

    if (seedPayloads.length > 0) {
      const { error: seedInsertError } = await supabase
        .from('entries')
        .insert(seedPayloads);
      if (seedInsertError && seedInsertError.code !== '23505') {
        throw new Error('Failed to seed default neraca entries');
      }
      const { data: reloadedRows, error: reloadedError } = await supabase
        .from('entries')
        .select(ENTRY_COLUMNS)
        .eq('household_id', householdId)
        .eq('snapshot_id', snapshotId)
        .eq('is_deleted', false)
        .in('category_id', neracaCatIds)
        .order('created_at', { ascending: true });
      if (reloadedError) {
        throw new Error('Failed to load neraca entries');
      }
      entryRows = (reloadedRows ?? []) as RawEntryRow[];
    } else {
      entryRows = allRows.filter((row) => !row.is_deleted);
    }
  }

  const activePeriod = getJakartaYearMonth();
  const isActiveMonth =
    params.year === activePeriod.year && params.month === activePeriod.month;

  const mappedWallets = ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow);
  const walletBalanceTotal = mappedWallets.reduce(
    (sum, w) => sum + Math.max(0, w.balance),
    0,
  );

  // Build 6-12 month net worth trend & previous month delta
  const { data: recentSnapshots } = await supabase
    .from('snapshots')
    .select('id, year, month')
    .eq('household_id', householdId)
    .order('year', { ascending: false })
    .order('month', { ascending: false })
    .limit(12);

  const targetYm = params.year * 12 + params.month;
  const eligibleSnapshots = (recentSnapshots ?? [])
    .filter((s) => (s.year as number) * 12 + (s.month as number) <= targetYm)
    .slice(0, 12);

  const catBucketById = new Map(
    categoryRows.map((c) => [c.id, c.resume_bucket]),
  );

  let netWorthHistory: NetWorthTrendPoint[] = [];
  if (eligibleSnapshots.length > 0 && neracaCatIds.length > 0) {
    const snapIds = eligibleSnapshots.map((s) => s.id as string);
    const { data: histRows } = await supabase
      .from('entries')
      .select('snapshot_id, category_id, amount')
      .eq('household_id', householdId)
      .in('snapshot_id', snapIds)
      .in('category_id', neracaCatIds)
      .eq('is_deleted', false);

    const totalsBySnap = new Map<string, { assets: number; debt: number }>();
    for (const row of (histRows ?? []) as Array<{
      snapshot_id: string;
      category_id: string;
      amount: number | string;
    }>) {
      const bucket = catBucketById.get(row.category_id);
      if (!bucket) continue;
      const amt = Number(row.amount ?? 0);
      const curr = totalsBySnap.get(row.snapshot_id) ?? { assets: 0, debt: 0 };
      if (bucket === 'debt_short' || bucket === 'debt_long') {
        curr.debt += amt;
      } else {
        curr.assets += amt;
      }
      totalsBySnap.set(row.snapshot_id, curr);
    }

    const SHORT_MONTHS = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'Mei',
      'Jun',
      'Jul',
      'Agu',
      'Sep',
      'Okt',
      'Nov',
      'Des',
    ];

    netWorthHistory = [...eligibleSnapshots]
      .reverse()
      .map((snap) => {
        const sId = snap.id as string;
        const sYear = snap.year as number;
        const sMonth = snap.month as number;
        const sums = totalsBySnap.get(sId) ?? { assets: 0, debt: 0 };
        const extraWallet =
          sId === snapshotId && isActiveMonth ? walletBalanceTotal : 0;
        const hasRealData =
          sums.assets > 0 || sums.debt > 0 || extraWallet > 0;
        if (!hasRealData) {
          return null;
        }
        return {
          year: sYear,
          month: sMonth,
          label: `${SHORT_MONTHS[Math.max(0, sMonth - 1)]} ${String(sYear).slice(-2)}`,
          netWorth: sums.assets + extraWallet - sums.debt,
        };
      })
      .filter((pt): pt is NetWorthTrendPoint => pt !== null);
  }

  const prevYear = params.month === 1 ? params.year - 1 : params.year;
  const prevMonth = params.month === 1 ? 12 : params.month - 1;
  const prevPoint = netWorthHistory.find(
    (p) => p.year === prevYear && p.month === prevMonth,
  );

  return {
    status: 'ready',
    data: {
      householdId,
      householdName: (household?.name as string | undefined) ?? 'Rumah Tangga',
      snapshotId,
      year: params.year,
      month: params.month,
      isActiveMonth,
      categories: categoryRows.map(mapNeracaCategoryRow),
      entries: entryRows.map(mapEntryRow),
      wallets: mappedWallets,
      netWorthHistory,
      previousMonthNetWorth: prevPoint ? prevPoint.netWorth : null,
    },
  };
}

export async function loadNewTransactionPageData(): Promise<
  | { status: 'unauthenticated' }
  | { status: 'no_household' }
  | { status: 'ready'; data: NewTransactionPageData }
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
  const { year, month } = getJakartaYearMonth();
  const defaultTxDate = getJakartaDateString();

  const [
    { data: household, error: householdError },
    { data: initialCategories, error: categoriesError },
  ] = await Promise.all([
    supabase
      .from('households')
      .select('name')
      .eq('id', householdId)
      .maybeSingle(),
    supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .in('section', ['cashflow_monthly', 'neraca'])
      .order('sort_order', { ascending: true }),
  ]);

  if (householdError) {
    throw new Error('Failed to load household');
  }
  if (categoriesError) {
    throw new Error('Failed to load household categories');
  }

  let allCategories = (initialCategories ?? []) as RawCategoryRow[];
  if (allCategories.length === 0) {
    const { error: seedError } = await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    if (seedError) {
      throw new Error('Failed to seed household default categories');
    }
    const { data: seeded, error: seededError } = await supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .in('section', ['cashflow_monthly', 'neraca'])
      .order('sort_order', { ascending: true });
    if (seededError) {
      throw new Error('Failed to load seeded household categories');
    }
    allCategories = (seeded ?? []) as RawCategoryRow[];
  }

  const snapshotId = await ensureSnapshotId(supabase, householdId, year, month);
  if (!snapshotId) {
    throw new Error('Failed to resolve active monthly snapshot');
  }

  const neracaCategories = allCategories.filter((c) => c.section === 'neraca');
  await seedMissingNeracaEntries(supabase, {
    householdId,
    snapshotId,
    categories: neracaCategories,
  });

  const cashflowMonthlyCategories = allCategories
    .filter((c) => c.section === 'cashflow_monthly')
    .map((c) => ({
      id: c.id,
      section: 'cashflow_monthly' as const,
      groupKey: c.group_key,
      groupLabel: c.group_label,
      resumeBucket: c.resume_bucket,
      isDefault: Boolean(c.is_default),
      isHidden: Boolean(c.is_hidden),
      sortOrder: c.sort_order,
    }));

  const debtShortCat = neracaCategories.find(
    (c) => c.group_key === 'debt_short',
  );
  const cashflowCatIds = cashflowMonthlyCategories.map((c) => c.id);

  const [
    { data: walletRows, error: walletsError },
    { data: ccRows, error: ccError },
    { data: cashflowEntryRows, error: cashflowEntriesError },
  ] = await Promise.all([
    supabase
      .from('wallets')
      .select(WALLET_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: true }),
    debtShortCat
      ? supabase
          .from('entries')
          .select(ENTRY_COLUMNS)
          .eq('household_id', householdId)
          .eq('snapshot_id', snapshotId)
          .eq('category_id', debtShortCat.id)
          .eq('name', 'Kartu Kredit')
          .eq('is_deleted', false)
          .maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    cashflowCatIds.length > 0
      ? supabase
          .from('entries')
          .select(ENTRY_COLUMNS)
          .eq('household_id', householdId)
          .eq('snapshot_id', snapshotId)
          .eq('is_deleted', false)
          .in('category_id', cashflowCatIds)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as RawEntryRow[], error: null }),
  ]);

  if (walletsError || ccError || cashflowEntriesError) {
    throw new Error('Failed to load transaction form data');
  }

  return {
    status: 'ready',
    data: {
      householdId,
      householdName: (household?.name as string | undefined) ?? 'Rumah Tangga',
      snapshotId,
      year,
      month,
      defaultTxDate,
      wallets: ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow),
      creditCardDebtEntry: ccRows ? mapEntryRow(ccRows as RawEntryRow) : null,
      cashflowCategories: cashflowMonthlyCategories,
      cashflowEntries: ((cashflowEntryRows ?? []) as RawEntryRow[]).map(
        mapEntryRow,
      ),
    },
  };
}
