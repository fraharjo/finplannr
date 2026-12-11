import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';
import type { ResumeBucket } from '@/lib/finance/types';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
  CashflowSection,
} from '@/lib/actions/entries-rules';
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

interface RawEntryRow {
  id: string;
  snapshot_id: string | null;
  year: number | null;
  household_id: string;
  category_id: string;
  name: string;
  amount: number | string;
  is_mortgage: boolean;
  is_deleted: boolean;
  deleted_by: string | null;
  deleted_at: string | null;
  version: number;
  updated_at: string;
}

const ENTRY_COLUMNS =
  'id, snapshot_id, year, household_id, category_id, name, amount, is_mortgage, is_deleted, deleted_by, deleted_at, version, updated_at';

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

function mapEntryRow(row: RawEntryRow): CashflowEntryDTO {
  const numericAmount =
    typeof row.amount === 'string' ? Number.parseInt(row.amount, 10) : row.amount;

  return {
    id: row.id,
    snapshotId: row.snapshot_id,
    year: row.year,
    householdId: row.household_id,
    categoryId: row.category_id,
    name: row.name,
    amount: Number.isFinite(numericAmount) ? numericAmount : 0,
    isMortgage: Boolean(row.is_mortgage),
    isDeleted: Boolean(row.is_deleted),
    deletedBy: row.deleted_by,
    deletedAt: row.deleted_at,
    version: row.version,
    updatedAt: row.updated_at,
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
      .in('section', ['cashflow_monthly', 'cashflow_annual'])
      .order('sort_order', { ascending: true }),
  ]);

  let categoryRows = (initialCategories ?? []) as RawCategoryRow[];
  if (categoryRows.length === 0) {
    await supabase.rpc('seed_household_defaults', {
      p_household_id: householdId,
    });
    const { data: seededCategories } = await supabase
      .from('categories')
      .select(
        'id, section, group_key, group_label, resume_bucket, is_default, is_hidden, sort_order',
      )
      .eq('household_id', householdId)
      .in('section', ['cashflow_monthly', 'cashflow_annual'])
      .order('sort_order', { ascending: true });
    categoryRows = (seededCategories ?? []) as RawCategoryRow[];
  }

  // Ensure snapshot exists for requested year & month
  let snapshotId: string | null = null;
  const { data: existingSnapshot } = await supabase
    .from('snapshots')
    .select('id')
    .eq('household_id', householdId)
    .eq('year', params.year)
    .eq('month', params.month)
    .maybeSingle();

  if (existingSnapshot?.id) {
    snapshotId = existingSnapshot.id as string;
  } else {
    const { data: createdSnapshot } = await supabase
      .from('snapshots')
      .insert({
        household_id: householdId,
        year: params.year,
        month: params.month,
      })
      .select('id')
      .single();

    if (createdSnapshot?.id) {
      snapshotId = createdSnapshot.id as string;
    } else {
      const { data: retrySnapshot } = await supabase
        .from('snapshots')
        .select('id')
        .eq('household_id', householdId)
        .eq('year', params.year)
        .eq('month', params.month)
        .maybeSingle();
      snapshotId = (retrySnapshot?.id as string | undefined) ?? null;
    }
  }

  if (!snapshotId) {
    throw new Error('Failed to resolve monthly snapshot');
  }

  // Seed missing default items for this snapshot / year only if a category has zero rows (including soft-deleted)
  const [{ data: existingMonthlyMeta }, { data: existingAnnualMeta }] =
    await Promise.all([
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
    await supabase.from('entries').insert(seedPayloads);
  }

  const [{ data: monthlyRows }, { data: annualRows }] = await Promise.all([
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
