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
