import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
  CashflowSection,
} from '@/lib/actions/entries-rules';
import {
  parseOnboardingMeta,
  type OnboardingMetadata,
} from '@/lib/actions/household-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  mapEntryRow,
  type RawEntryRow,
} from '@/lib/actions/server-context';
import { getCategoryPosSpec } from '@/lib/finance/cashflow-suggestions';
import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';
import type { ResumeBucket } from '@/lib/finance/types';
import { createClient } from '@/lib/supabase/server';

export interface CashflowPageData {
  householdId: string;
  householdName: string;
  monthlyEstimateRange: OnboardingMetadata['monthlyEstimateRange'];
  snapshotId: string;
  year: number;
  month: number;
  actualMonthlyExpenseTotal: number;
  actualExpenseByCategory: Record<string, number>;
  uncategorizedExpense: { count: number; total: number };
  categories: CashflowCategoryDTO[];
  monthlyEntries: CashflowEntryDTO[];
  annualEntries: CashflowEntryDTO[];
  previousMonthEntries: CashflowEntryDTO[];
  historicalNamesByCategory: Record<string, string[]>;
}

interface RawCategoryRow {
  id: string;
  section: CashflowSection;
  group_key: string;
  group_label: string;
  resume_bucket: ResumeBucket;
  is_default: boolean;
  is_hidden: boolean;
  sort_order: number;
}

function mapCategoryRow(row: RawCategoryRow): CashflowCategoryDTO {
  return {
    id: row.id,
    section: row.section,
    groupKey: row.group_key,
    groupLabel: row.group_label,
    resumeBucket: row.resume_bucket,
    isDefault: Boolean(row.is_default),
    isHidden: Boolean(row.is_hidden),
    sortOrder: row.sort_order,
  };
}

export async function loadCashflowPageData(params: {
  year: number;
  month: number;
}): Promise<
  | { status: 'unauthenticated' }
  | { status: 'no_household' }
  | { status: 'ready'; data: CashflowPageData }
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

  const prevYear = params.month === 1 ? params.year - 1 : params.year;
  const prevMonth = params.month === 1 ? 12 : params.month - 1;

  const [
    { data: household, error: householdError },
    { data: initialCategories, error: categoriesError },
    resolvedSnapshotId,
    { data: prevSnapshotRow },
    { data: historicalRows },
  ] = await Promise.all([
    supabase
      .from('households')
      .select('name, onboarding_meta')
      .eq('id', householdId)
      .maybeSingle(),
    supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .in('section', ['cashflow_monthly', 'cashflow_annual'])
      .order('sort_order', { ascending: true }),
    ensureSnapshotId(supabase, householdId, params.year, params.month),
    supabase
      .from('snapshots')
      .select('id')
      .eq('household_id', householdId)
      .eq('year', prevYear)
      .eq('month', prevMonth)
      .maybeSingle(),
    supabase
      .from('entries')
      .select('category_id, name, snapshot_id')
      .eq('household_id', householdId)
      .eq('is_deleted', false)
      .gt('amount', 0)
      .limit(250),
  ]);

  if (householdError) {
    throw new Error('Failed to load household');
  }
  if (categoriesError) {
    throw new Error('Failed to load cashflow categories');
  }
  if (!resolvedSnapshotId) {
    throw new Error('Failed to resolve monthly snapshot');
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
    const { data: seededCategories, error: seededCategoriesError } =
      await supabase
        .from('categories')
        .select(
          'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
        )
        .eq('household_id', householdId)
        .in('section', ['cashflow_monthly', 'cashflow_annual'])
        .order('sort_order', { ascending: true });
    if (seededCategoriesError) {
      throw new Error('Failed to load seeded cashflow categories');
    }
    categoryRows = (seededCategories ?? []) as RawCategoryRow[];
  }

  // Fetch all entries (including soft-deleted) once; only seed & re-query when default categories have zero rows
  const [
    { data: initialMonthlyRows, error: initialMonthlyError },
    { data: initialAnnualRows, error: initialAnnualError },
    { data: expenseTxRows, error: expenseTxError },
  ] = await Promise.all([
    supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('household_id', householdId)
      .eq('snapshot_id', snapshotId)
      .order('created_at', { ascending: true }),
    supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('household_id', householdId)
      .is('snapshot_id', null)
      .eq('year', params.year)
      .order('created_at', { ascending: true }),
    supabase
      .from('transactions')
      .select('amount, entry_id')
      .eq('household_id', householdId)
      .eq('snapshot_id', snapshotId)
      .eq('kind', 'expense'),
  ]);

  if (initialMonthlyError || initialAnnualError || expenseTxError) {
    throw new Error('Failed to load cashflow entries');
  }

  const actualMonthlyExpenseTotal = (expenseTxRows ?? []).reduce(
    (sum, row) => sum + Number(row.amount ?? 0),
    0,
  );

  const allMonthlyRows = (initialMonthlyRows ?? []) as RawEntryRow[];
  const allAnnualRows = (initialAnnualRows ?? []) as RawEntryRow[];

  const monthlyCategoryIdsWithRows = new Set(
    allMonthlyRows.map((row) => row.category_id),
  );
  const annualCategoryIdsWithRows = new Set(
    allAnnualRows.map((row) => row.category_id),
  );

  const seedPayloads: Array<Record<string, unknown>> = [];
  for (const cat of categoryRows) {
    if (!cat.is_default) {
      continue;
    }
    const spec = DEFAULT_CATEGORIES.find(
      (item) =>
        item.section === cat.section && item.groupKey === cat.group_key,
    );
    if (!spec || spec.defaultItems.length === 0) {
      continue;
    }

    if (
      cat.section === 'cashflow_monthly' &&
      !monthlyCategoryIdsWithRows.has(cat.id)
    ) {
      const leanItems = getCategoryPosSpec(cat.group_key).defaultItems;
      const itemsToSeed = leanItems.length > 0 ? leanItems : spec.defaultItems;
      if (cat.group_key === 'children_pets') {
        continue;
      }
      for (const item of itemsToSeed) {
        seedPayloads.push({
          snapshot_id: snapshotId,
          year: null,
          household_id: householdId,
          category_id: cat.id,
          name: item.name,
          amount: 0,
          is_mortgage: Boolean(item.isMortgage),
        });
      }
    } else if (
      cat.section === 'cashflow_annual' &&
      !annualCategoryIdsWithRows.has(cat.id)
    ) {
      for (const item of spec.defaultItems) {
        seedPayloads.push({
          snapshot_id: null,
          year: params.year,
          household_id: householdId,
          category_id: cat.id,
          name: item.name,
          amount: 0,
          is_mortgage: Boolean(item.isMortgage),
        });
      }
    }
  }

  let monthlyRows: RawEntryRow[];
  let annualRows: RawEntryRow[];

  if (seedPayloads.length > 0) {
    const { error: seedInsertError } = await supabase
      .from('entries')
      .insert(seedPayloads);
    if (seedInsertError && seedInsertError.code !== '23505') {
      throw new Error('Failed to seed default cashflow entries');
    }

    const [
      { data: reloadedMonthlyRows, error: monthlyError },
      { data: reloadedAnnualRows, error: annualError },
    ] = await Promise.all([
      supabase
        .from('entries')
        .select(ENTRY_COLUMNS)
        .eq('household_id', householdId)
        .eq('snapshot_id', snapshotId)
        .eq('is_deleted', false)
        .order('created_at', { ascending: true }),
      supabase
        .from('entries')
        .select(ENTRY_COLUMNS)
        .eq('household_id', householdId)
        .is('snapshot_id', null)
        .eq('year', params.year)
        .eq('is_deleted', false)
        .order('created_at', { ascending: true }),
    ]);

    if (monthlyError || annualError) {
      throw new Error('Failed to load cashflow entries');
    }

    monthlyRows = (reloadedMonthlyRows ?? []) as RawEntryRow[];
    annualRows = (reloadedAnnualRows ?? []) as RawEntryRow[];
  } else {
    monthlyRows = allMonthlyRows.filter((row) => !row.is_deleted);
    annualRows = allAnnualRows.filter((row) => !row.is_deleted);
  }

  let previousMonthEntries: CashflowEntryDTO[] = [];
  if (prevSnapshotRow?.id) {
    const { data: prevRows } = await supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('household_id', householdId)
      .eq('snapshot_id', prevSnapshotRow.id as string)
      .eq('is_deleted', false);
    previousMonthEntries = ((prevRows ?? []) as RawEntryRow[]).map(mapEntryRow);
  }

  const historicalNamesByCategory: Record<string, string[]> = {};
  for (const row of (historicalRows ?? []) as Array<{
    category_id: string;
    name: string;
  }>) {
    if (!row.category_id || !row.name) continue;
    const list = historicalNamesByCategory[row.category_id] ?? [];
    if (!list.includes(row.name)) {
      list.push(row.name);
      historicalNamesByCategory[row.category_id] = list;
    }
  }

  const onboardingMeta = parseOnboardingMeta(
    (household as { onboarding_meta?: unknown } | null)?.onboarding_meta,
  );

  const entryCategoryById = new Map(
    monthlyRows.map((row) => [row.id, row.category_id]),
  );
  const actualExpenseByCategory: Record<string, number> = {};
  let uncategorizedCount = 0;
  let uncategorizedTotal = 0;
  for (const tx of (expenseTxRows ?? []) as Array<{
    amount: number | string;
    entry_id?: string | null;
  }>) {
    const amt = Number(tx.amount ?? 0);
    if (amt <= 0) continue;
    const catId = tx.entry_id ? entryCategoryById.get(tx.entry_id) : undefined;
    if (!catId) {
      uncategorizedCount += 1;
      uncategorizedTotal += amt;
      continue;
    }
    actualExpenseByCategory[catId] =
      (actualExpenseByCategory[catId] ?? 0) + amt;
  }

  return {
    status: 'ready',
    data: {
      householdId,
      householdName: (household?.name as string | undefined) ?? 'Rumah Tangga',
      monthlyEstimateRange: onboardingMeta.monthlyEstimateRange,
      snapshotId,
      year: params.year,
      month: params.month,
      actualMonthlyExpenseTotal,
      actualExpenseByCategory,
      uncategorizedExpense: {
        count: uncategorizedCount,
        total: uncategorizedTotal,
      },
      categories: categoryRows.map(mapCategoryRow),
      monthlyEntries: monthlyRows.map(mapEntryRow),
      annualEntries: annualRows.map(mapEntryRow),
      previousMonthEntries,
      historicalNamesByCategory,
    },
  };
}
