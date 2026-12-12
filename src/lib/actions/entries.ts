'use server';

import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import type { ResumeBucket } from '@/lib/finance/types';
import {
  cleanEntryName,
  hasDuplicateActiveEntryName,
  isMortgageCapableGroup,
  isOneTimeEntryName,
  isValidUuid,
  type CashflowEntryDTO,
  type CashflowSection,
} from './entries-rules';

export interface UpsertEntryInput {
  id?: string;
  expectedVersion?: number;
  categoryId?: string;
  section?: CashflowSection;
  snapshotId?: string | null;
  year?: number | null;
  month?: number | null;
  name?: string;
  amount?: number;
  isMortgage?: boolean;
  isOneTime?: boolean;
}

export interface SoftDeleteEntryInput {
  id: string;
  expectedVersion?: number;
}

export interface RestoreEntryInput {
  id: string;
}

export interface ToggleHideCategoryInput {
  categoryId: string;
  isHidden: boolean;
}

export interface EntryMutationResult {
  ok: boolean;
  conflict?: boolean;
  entry?: CashflowEntryDTO;
  latest?: CashflowEntryDTO;
  categoryUnhidden?: boolean;
  error?: string;
}

export interface ToggleHideCategoryResult {
  ok: boolean;
  categoryId?: string;
  isHidden?: boolean;
  error?: string;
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
  is_one_time?: boolean;
  is_deleted: boolean;
  deleted_by: string | null;
  deleted_at: string | null;
  version: number;
  updated_at: string;
}

interface RawCategoryRow {
  id: string;
  household_id: string;
  section: CashflowSection | 'neraca';
  group_key: string;
  resume_bucket: ResumeBucket;
  is_hidden: boolean;
}

const ENTRY_COLUMNS =
  'id, snapshot_id, year, household_id, category_id, name, amount, is_mortgage, is_one_time, is_deleted, deleted_by, deleted_at, version, updated_at';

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
    isOneTime: Boolean(row.is_one_time),
    isDeleted: Boolean(row.is_deleted),
    deletedBy: row.deleted_by,
    deletedAt: row.deleted_at,
    version: row.version,
    updatedAt: row.updated_at,
  };
}

async function getCallerContext(): Promise<{
  supabase: Awaited<ReturnType<typeof createClient>>;
  userId: string;
  householdId: string;
} | { error: string }> {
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

async function ensureSnapshotId(
  supabase: Awaited<ReturnType<typeof createClient>>,
  householdId: string,
  year: number,
  month: number,
): Promise<string | null> {
  const { data: existing } = await supabase
    .from('snapshots')
    .select('id')
    .eq('household_id', householdId)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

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

  const { data: fallback } = await supabase
    .from('snapshots')
    .select('id')
    .eq('household_id', householdId)
    .eq('year', year)
    .eq('month', month)
    .maybeSingle();

  return (fallback?.id as string | undefined) ?? null;
}

async function fetchScopeActiveEntries(
  supabase: Awaited<ReturnType<typeof createClient>>,
  params: {
    householdId: string;
    categoryId: string;
    snapshotId: string | null;
    year: number | null;
  },
): Promise<Array<{ id: string; name: string; isDeleted: boolean }>> {
  let query = supabase
    .from('entries')
    .select('id, name, is_deleted')
    .eq('household_id', params.householdId)
    .eq('category_id', params.categoryId)
    .eq('is_deleted', false);

  if (params.snapshotId) {
    query = query.eq('snapshot_id', params.snapshotId);
  } else {
    query = query.is('snapshot_id', null);
    if (params.year !== null) {
      query = query.eq('year', params.year);
    }
  }

  const { data } = await query;
  return (data ?? []).map((row) => ({
    id: row.id as string,
    name: row.name as string,
    isDeleted: Boolean(row.is_deleted),
  }));
}

async function fetchLatestEntry(
  supabase: Awaited<ReturnType<typeof createClient>>,
  entryId: string,
  householdId: string,
): Promise<CashflowEntryDTO | null> {
  const { data } = await supabase
    .from('entries')
    .select(ENTRY_COLUMNS)
    .eq('id', entryId)
    .eq('household_id', householdId)
    .maybeSingle();

  if (!data) {
    return null;
  }
  return mapEntryRow(data as RawEntryRow);
}

/**
 * Creates a new cashflow entry or updates an existing one with optimistic
 * concurrency checking (`version = expectedVersion`) (F3).
 */
export async function upsertEntryWithVersion(
  input: UpsertEntryInput,
): Promise<EntryMutationResult> {
  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }

  const { supabase, userId, householdId } = context;

  let normalizedAmount: number | undefined;
  if (input.amount !== undefined) {
    if (!Number.isFinite(input.amount) || input.amount < 0) {
      return { ok: false, error: 'Nominal tidak boleh negatif.' };
    }
    normalizedAmount = Math.round(input.amount);
  }

  // Update existing entry with optimistic version lock
  if (input.id) {
    if (!isValidUuid(input.id)) {
      return { ok: false, error: 'ID pos tidak valid.' };
    }
    if (
      typeof input.expectedVersion !== 'number' ||
      !Number.isInteger(input.expectedVersion) ||
      input.expectedVersion < 1
    ) {
      return { ok: false, error: 'Versi data tidak valid.' };
    }

    const updatePayload: Record<string, unknown> = {
      version: input.expectedVersion + 1,
      updated_by: userId,
    };

    if (normalizedAmount !== undefined) {
      updatePayload.amount = normalizedAmount;
    }

    let currentEntry: CashflowEntryDTO | null = null;
    if (input.isMortgage !== undefined || input.name !== undefined) {
      currentEntry = await fetchLatestEntry(supabase, input.id, householdId);
      if (!currentEntry) {
        return { ok: false, error: 'Pos tidak ditemukan.' };
      }
    }

    if (input.isMortgage !== undefined && currentEntry) {
      const { data: existingCategory, error: categoryError } = await supabase
        .from('categories')
        .select('group_key, resume_bucket')
        .eq('id', currentEntry.categoryId)
        .eq('household_id', householdId)
        .maybeSingle();

      if (categoryError || !existingCategory) {
        return { ok: false, error: 'Kelompok pos tidak ditemukan.' };
      }

      updatePayload.is_mortgage = isMortgageCapableGroup(
        existingCategory.group_key as string,
        existingCategory.resume_bucket as string,
      )
        ? Boolean(input.isMortgage)
        : false;
    }

    if (input.name !== undefined && currentEntry) {
      const cleaned = cleanEntryName(input.name);
      if (!cleaned) {
        return { ok: false, error: 'Nama pos wajib diisi.' };
      }
      if (cleaned.length > 120) {
        return { ok: false, error: 'Nama pos maksimal 120 karakter.' };
      }

      const scopeEntries = await fetchScopeActiveEntries(supabase, {
        householdId,
        categoryId: currentEntry.categoryId,
        snapshotId: currentEntry.snapshotId,
        year: currentEntry.year,
      });
      if (hasDuplicateActiveEntryName(scopeEntries, cleaned, input.id)) {
        return {
          ok: false,
          error: 'Pos dengan nama tersebut sudah ada di kelompok ini.',
        };
      }
      updatePayload.name = cleaned;
    }

    const { data: updated, error: updateError } = await supabase
      .from('entries')
      .update(updatePayload)
      .eq('id', input.id)
      .eq('household_id', householdId)
      .eq('version', input.expectedVersion)
      .eq('is_deleted', false)
      .select(ENTRY_COLUMNS)
      .maybeSingle();

    if (updateError) {
      return {
        ok: false,
        error: 'Gagal menyimpan perubahan. Silakan coba lagi.',
      };
    }

    if (!updated) {
      const latest = await fetchLatestEntry(supabase, input.id, householdId);
      if (!latest) {
        return { ok: false, error: 'Pos tidak ditemukan.' };
      }
      return {
        ok: false,
        conflict: true,
        latest,
        error: latest.isDeleted
          ? 'Pos ini baru saja dihapus oleh pasangan Anda.'
          : 'Data telah diubah oleh pasangan Anda. Nilai terbaru dimuat ulang.',
      };
    }

    // Skip revalidating /cashflow and /kekayaan on inline updates so Next.js 16
    // does not re-stream the active route's Flight payload while the user is typing.
    revalidatePath('/resume');
    revalidatePath('/check-up');
    revalidatePath('/');
    return { ok: true, entry: mapEntryRow(updated as RawEntryRow) };
  }

  // Create new entry
  if (!input.categoryId || !isValidUuid(input.categoryId)) {
    return { ok: false, error: 'Pilih kelompok pos terlebih dahulu.' };
  }

  const cleanedName = cleanEntryName(input.name ?? '');
  if (!cleanedName) {
    return { ok: false, error: 'Nama pos wajib diisi.' };
  }
  if (cleanedName.length > 120) {
    return { ok: false, error: 'Nama pos maksimal 120 karakter.' };
  }

  const { data: categoryData, error: categoryError } = await supabase
    .from('categories')
    .select('id, household_id, section, group_key, resume_bucket, is_hidden')
    .eq('id', input.categoryId)
    .eq('household_id', householdId)
    .maybeSingle();

  const category = categoryData as RawCategoryRow | null;
  if (categoryError || !category) {
    return { ok: false, error: 'Kelompok pos tidak ditemukan.' };
  }

  let resolvedSnapshotId: string | null = null;
  let resolvedYear: number | null = null;

  if (category.section === 'cashflow_annual') {
    if (
      typeof input.year !== 'number' ||
      !Number.isInteger(input.year) ||
      input.year < 2000 ||
      input.year > 2100
    ) {
      return { ok: false, error: 'Tahun cashflow tahunan tidak valid.' };
    }
    resolvedSnapshotId = null;
    resolvedYear = input.year;
  } else {
    if (input.snapshotId) {
      if (!isValidUuid(input.snapshotId)) {
        return { ok: false, error: 'Periode bulan cashflow tidak valid.' };
      }
      const { data: ownedSnapshot, error: snapshotError } = await supabase
        .from('snapshots')
        .select('id')
        .eq('id', input.snapshotId)
        .eq('household_id', householdId)
        .maybeSingle();

      if (snapshotError || !ownedSnapshot?.id) {
        return { ok: false, error: 'Periode bulan cashflow tidak ditemukan.' };
      }
      resolvedSnapshotId = ownedSnapshot.id as string;
    } else if (
      typeof input.year === 'number' &&
      typeof input.month === 'number' &&
      input.year >= 2000 &&
      input.year <= 2100 &&
      input.month >= 1 &&
      input.month <= 12
    ) {
      resolvedSnapshotId = await ensureSnapshotId(
        supabase,
        householdId,
        input.year,
        input.month,
      );
    }

    if (!resolvedSnapshotId) {
      return { ok: false, error: 'Periode bulan cashflow tidak valid.' };
    }
    resolvedYear = null;
  }

  const scopeEntries = await fetchScopeActiveEntries(supabase, {
    householdId,
    categoryId: category.id,
    snapshotId: resolvedSnapshotId,
    year: resolvedYear,
  });

  if (hasDuplicateActiveEntryName(scopeEntries, cleanedName)) {
    return {
      ok: false,
      error: 'Pos dengan nama tersebut sudah ada di kelompok ini.',
    };
  }

  const isMortgage = isMortgageCapableGroup(
    category.group_key,
    category.resume_bucket,
  )
    ? Boolean(input.isMortgage)
    : false;

  const isOneTime =
    input.isOneTime !== undefined
      ? Boolean(input.isOneTime)
      : isOneTimeEntryName(cleanedName);

  const { data: inserted, error: insertError } = await supabase
    .from('entries')
    .insert({
      snapshot_id: resolvedSnapshotId,
      year: resolvedYear,
      household_id: householdId,
      category_id: category.id,
      name: cleanedName,
      amount: normalizedAmount ?? 0,
      is_mortgage: isMortgage,
      is_one_time: isOneTime,
      updated_by: userId,
    })
    .select(ENTRY_COLUMNS)
    .single();

  if (insertError || !inserted) {
    return { ok: false, error: 'Gagal menambahkan pos baru.' };
  }

  let categoryUnhidden = false;
  if (category.is_hidden) {
    const { error: unhideError } = await supabase
      .from('categories')
      .update({ is_hidden: false })
      .eq('id', category.id)
      .eq('household_id', householdId);
    if (!unhideError) {
      categoryUnhidden = true;
    }
  }

  revalidatePath('/cashflow');
  revalidatePath('/kekayaan');
  revalidatePath('/check-up');
  revalidatePath('/');

  return {
    ok: true,
    entry: mapEntryRow(inserted as RawEntryRow),
    categoryUnhidden,
  };
}

/**
 * Soft-deletes a cashflow entry (`is_deleted = true`, `deleted_by`, `deleted_at`)
 * with optional optimistic version checking so Undo can restore it.
 */
export async function softDeleteEntry(
  input: SoftDeleteEntryInput,
): Promise<EntryMutationResult> {
  if (!isValidUuid(input.id)) {
    return { ok: false, error: 'ID pos tidak valid.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }

  const { supabase, userId, householdId } = context;

  let expectedVersion = input.expectedVersion;
  if (expectedVersion === undefined) {
    const existing = await fetchLatestEntry(supabase, input.id, householdId);
    if (!existing) {
      return { ok: false, error: 'Pos tidak ditemukan.' };
    }
    if (existing.isDeleted) {
      return { ok: true, entry: existing };
    }
    expectedVersion = existing.version;
  }

  const { data: deleted, error: deleteError } = await supabase
    .from('entries')
    .update({
      is_deleted: true,
      deleted_by: userId,
      deleted_at: new Date().toISOString(),
      version: expectedVersion + 1,
      updated_by: userId,
    })
    .eq('id', input.id)
    .eq('household_id', householdId)
    .eq('is_deleted', false)
    .eq('version', expectedVersion)
    .select(ENTRY_COLUMNS)
    .maybeSingle();

  if (deleteError) {
    return { ok: false, error: 'Gagal menghapus pos. Silakan coba lagi.' };
  }

  if (!deleted) {
    const latest = await fetchLatestEntry(supabase, input.id, householdId);
    if (!latest) {
      return { ok: false, error: 'Pos tidak ditemukan.' };
    }
    return {
      ok: false,
      conflict: true,
      latest,
      error: latest.isDeleted
        ? 'Pos ini sudah dihapus sebelumnya.'
        : 'Data telah diubah oleh pasangan Anda. Nilai terbaru dimuat ulang.',
    };
  }

  revalidatePath('/cashflow');
  revalidatePath('/kekayaan');
  revalidatePath('/check-up');
  revalidatePath('/');
  return { ok: true, entry: mapEntryRow(deleted as RawEntryRow) };
}

/**
 * Restores a previously soft-deleted entry (used by the Undo toast).
 */
export async function restoreEntry(
  input: RestoreEntryInput,
): Promise<EntryMutationResult> {
  if (!isValidUuid(input.id)) {
    return { ok: false, error: 'ID pos tidak valid.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }

  const { supabase, userId, householdId } = context;

  const existing = await fetchLatestEntry(supabase, input.id, householdId);
  if (!existing) {
    return { ok: false, error: 'Pos tidak ditemukan.' };
  }
  if (!existing.isDeleted) {
    return { ok: true, entry: existing };
  }

  const scopeEntries = await fetchScopeActiveEntries(supabase, {
    householdId,
    categoryId: existing.categoryId,
    snapshotId: existing.snapshotId,
    year: existing.year,
  });

  if (hasDuplicateActiveEntryName(scopeEntries, existing.name, existing.id)) {
    return {
      ok: false,
      error: 'Pos dengan nama yang sama sudah ada di kelompok ini.',
    };
  }

  const { data: restored, error: restoreError } = await supabase
    .from('entries')
    .update({
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: existing.version + 1,
      updated_by: userId,
    })
    .eq('id', input.id)
    .eq('household_id', householdId)
    .eq('is_deleted', true)
    .eq('version', existing.version)
    .select(ENTRY_COLUMNS)
    .maybeSingle();

  if (restoreError || !restored) {
    return { ok: false, error: 'Gagal memulihkan pos. Silakan coba lagi.' };
  }

  revalidatePath('/cashflow');
  revalidatePath('/kekayaan');
  revalidatePath('/check-up');
  revalidatePath('/');
  return { ok: true, entry: mapEntryRow(restored as RawEntryRow) };
}

/**
 * Hides or unhides a cashflow category group (`categories.is_hidden`).
 */
export async function toggleHideCategory(
  input: ToggleHideCategoryInput,
): Promise<ToggleHideCategoryResult> {
  if (!isValidUuid(input.categoryId)) {
    return { ok: false, error: 'ID kelompok tidak valid.' };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }

  const { supabase, householdId } = context;

  const { data, error } = await supabase
    .from('categories')
    .update({ is_hidden: Boolean(input.isHidden) })
    .eq('id', input.categoryId)
    .eq('household_id', householdId)
    .select('id, is_hidden')
    .maybeSingle();

  if (error || !data) {
    return { ok: false, error: 'Gagal memperbarui tampilan kelompok.' };
  }

  revalidatePath('/cashflow');
  revalidatePath('/');
  return {
    ok: true,
    categoryId: data.id as string,
    isHidden: Boolean(data.is_hidden),
  };
}
