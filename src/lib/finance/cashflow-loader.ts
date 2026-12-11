import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
  CashflowSection,
} from '@/lib/actions/entries-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  mapEntryRow,
  type RawEntryRow,
} from '@/lib/actions/server-context';
import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';
import type { ResumeBucket } from '@/lib/finance/types';
import { createClient } from '@/lib/supabase/server';

export interface CashflowPageData {
  householdId: string;
  householdName: string;
  snapshotId: string;
  year: number;
  month: number;
  categories: CashflowCategoryDTO[];
  monthlyEntries: CashflowEntryDTO[];
  annualEntries: CashflowEntryDTO[];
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
      .in('section', ['cashflow_monthly', 'cashflow_annual'])
      .order('sort_order', { ascending: true }),
  ]);

  if (householdError) {
    throw new Error('Failed to load household');
  }
  if (categoriesError) {
    throw new Error('Failed to load cashflow categories');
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

  const snapshotId = await ensureSnapshotId(
    supabase,
    householdId,
    params.year,
    params.month,
  );
  if (!snapshotId) {
    throw new Error('Failed to resolve monthly snapshot');
  }

  // Seed missing default items for this snapshot / year only if a category has zero rows (including soft-deleted)
  const [
    { data: existingMonthlyMeta, error: existingMonthlyMetaError },
    { data: existingAnnualMeta, error: existingAnnualMetaError },
  ] = await Promise.all([
    supabase
      .from('entries')
      .select('category_id')
      .eq('household_id', householdId)
      .eq('snapshot_id', snapshotId),
    supabase
      .from('entries')
      .select('category_id')
      .eq('household_id', householdId)
      .is('snapshot_id', null)
      .eq('year', params.year),
  ]);

  if (existingMonthlyMetaError || existingAnnualMetaError) {
    throw new Error('Failed to inspect existing cashflow entries');
  }

  const monthlyCategoryIdsWithRows = new Set(
    (existingMonthlyMeta ?? []).map((row) => row.category_id as string),
  );
  const annualCategoryIdsWithRows = new Set(
    (existingAnnualMeta ?? []).map((row) => row.category_id as string),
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
      for (const item of spec.defaultItems) {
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

  if (seedPayloads.length > 0) {
    const { error: seedInsertError } = await supabase
      .from('entries')
      .insert(seedPayloads);
    if (seedInsertError && seedInsertError.code !== '23505') {
      throw new Error('Failed to seed default cashflow entries');
    }
  }

  const [
    { data: monthlyRows, error: monthlyError },
    { data: annualRows, error: annualError },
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

  return {
    status: 'ready',
    data: {
      householdId,
      householdName: (household?.name as string | undefined) ?? 'Rumah Tangga',
      snapshotId,
      year: params.year,
      month: params.month,
      categories: categoryRows.map(mapCategoryRow),
      monthlyEntries: ((monthlyRows ?? []) as RawEntryRow[]).map(mapEntryRow),
      annualEntries: ((annualRows ?? []) as RawEntryRow[]).map(mapEntryRow),
    },
  };
}
