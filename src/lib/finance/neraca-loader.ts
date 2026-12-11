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

  const { data: existingMeta } = await supabase
    .from('entries')
    .select('category_id')
    .eq('household_id', params.householdId)
    .eq('snapshot_id', params.snapshotId)
    .in('category_id', Array.from(neracaCatIds));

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
    await supabase.from('entries').insert(seedPayloads);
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

  const { data: membership } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership?.household_id) {
    return { status: 'no_household' };
  }

  const householdId = membership.household_id as string;

  const [{ data: household }, { data: initialCategories }] = await Promise.all([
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
  ]);

  let categoryRows = (initialCategories ?? []) as RawCategoryRow[];
  if (categoryRows.length === 0) {
    await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    const { data: seeded } = await supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .eq('section', 'neraca')
      .order('sort_order', { ascending: true });
    categoryRows = (seeded ?? []) as RawCategoryRow[];
  }

  const snapshotId = await ensureSnapshotId(
    supabase,
    householdId,
    params.year,
    params.month,
  );
  if (!snapshotId) {
    throw new Error('Failed to resolve monthly snapshot for Neraca');
  }

  await seedMissingNeracaEntries(supabase, {
    householdId,
    snapshotId,
    categories: categoryRows,
  });

  const neracaCatIds = categoryRows.map((c) => c.id);

  const [{ data: entryRows }, { data: walletRows }] = await Promise.all([
    neracaCatIds.length > 0
      ? supabase
          .from('entries')
          .select(ENTRY_COLUMNS)
          .eq('household_id', householdId)
          .eq('snapshot_id', snapshotId)
          .eq('is_deleted', false)
          .in('category_id', neracaCatIds)
          .order('created_at', { ascending: true })
      : Promise.resolve({ data: [] as RawEntryRow[] }),
    supabase
      .from('wallets')
      .select(WALLET_COLUMNS)
      .eq('household_id', householdId)
      .order('created_at', { ascending: true }),
  ]);

  const activePeriod = getJakartaYearMonth();
  const isActiveMonth =
    params.year === activePeriod.year && params.month === activePeriod.month;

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
      entries: ((entryRows ?? []) as RawEntryRow[]).map(mapEntryRow),
      wallets: ((walletRows ?? []) as RawWalletRow[]).map(mapWalletRow),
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

  const { data: membership } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership?.household_id) {
    return { status: 'no_household' };
  }

  const householdId = membership.household_id as string;
  const { year, month } = getJakartaYearMonth();
  const defaultTxDate = getJakartaDateString();

  const [{ data: household }, { data: initialCategories }] = await Promise.all([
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

  let allCategories = (initialCategories ?? []) as RawCategoryRow[];
  if (allCategories.length === 0) {
    await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    const { data: seeded } = await supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .in('section', ['cashflow_monthly', 'neraca'])
      .order('sort_order', { ascending: true });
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

  const [{ data: walletRows }, { data: ccRows }, { data: cashflowEntryRows }] =
    await Promise.all([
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
        : Promise.resolve({ data: null }),
      cashflowCatIds.length > 0
        ? supabase
            .from('entries')
            .select(ENTRY_COLUMNS)
            .eq('household_id', householdId)
            .eq('snapshot_id', snapshotId)
            .eq('is_deleted', false)
            .in('category_id', cashflowCatIds)
            .order('created_at', { ascending: true })
        : Promise.resolve({ data: [] as RawEntryRow[] }),
    ]);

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
