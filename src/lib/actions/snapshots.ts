'use server';

import { revalidatePath } from 'next/cache';
import { normalizeEntryName } from './entries-rules';
import {
  ensureSnapshotId,
  ENTRY_COLUMNS,
  getCallerContext,
  toInt,
  type RawEntryRow,
} from './server-context';

export interface CopySnapshotResult {
  ok: boolean;
  conflict?: boolean;
  copiedCount?: number;
  updatedCount?: number;
  persistedPrevWalletSnapshot?: boolean;
  previousPeriod?: { year: number; month: number };
  error?: string;
}

interface RawCategoryMeta {
  id: string;
  section: 'cashflow_monthly' | 'cashflow_annual' | 'neraca';
  group_key: string;
}

function isDompetSyncName(name: string): boolean {
  const normalized = normalizeEntryName(name);
  return normalized === 'dompet' || normalized === 'dompet (snapshot)';
}

/**
 * Copies active `cashflow_monthly` and `neraca` entries (excluding `Dompet` sync
 * rows and never copying `cashflow_annual`) from the previous month's snapshot
 * into the target month's snapshot. Before copying, persists the closing sum of
 * live `wallets.balance` into a `Dompet (Snapshot)` entry in the previous month's
 * `asset_liquid` group if not already persisted.
 */
export async function copyPreviousMonthSnapshot(
  targetYear: number,
  targetMonth: number,
): Promise<CopySnapshotResult> {
  if (
    !Number.isInteger(targetYear) ||
    targetYear < 2000 ||
    targetYear > 2100 ||
    !Number.isInteger(targetMonth) ||
    targetMonth < 1 ||
    targetMonth > 12
  ) {
    return { ok: false, error: 'Periode bulan tujuan tidak valid.' };
  }

  const prevYear = targetMonth === 1 ? targetYear - 1 : targetYear;
  const prevMonth = targetMonth === 1 ? 12 : targetMonth - 1;
  if (prevYear < 2000) {
    return {
      ok: false,
      error: 'Tidak ada periode bulan sebelumnya yang tersedia.',
    };
  }

  const context = await getCallerContext();
  if ('error' in context) {
    return { ok: false, error: context.error };
  }
  const { supabase, userId, householdId } = context;

  const { data: prevSnapshot, error: prevSnapshotError } = await supabase
    .from('snapshots')
    .select('id, year, month')
    .eq('household_id', householdId)
    .eq('year', prevYear)
    .eq('month', prevMonth)
    .maybeSingle();

  if (prevSnapshotError) {
    return {
      ok: false,
      error: 'Gagal memeriksa snapshot bulan sebelumnya.',
    };
  }

  if (!prevSnapshot?.id) {
    return {
      ok: false,
      error: 'Data bulan sebelumnya belum ditemukan.',
    };
  }

  const prevSnapshotId = prevSnapshot.id as string;

  const { data: categoryRows, error: catError } = await supabase
    .from('categories')
    .select('id, section, group_key')
    .eq('household_id', householdId);

  if (catError || !categoryRows) {
    return { ok: false, error: 'Gagal memuat kelompok kategori rumah tangga.' };
  }

  const categories = categoryRows as RawCategoryMeta[];
  const copyableCategoryIds = new Set(
    categories
      .filter(
        (cat) =>
          cat.section === 'cashflow_monthly' || cat.section === 'neraca',
      )
      .map((cat) => cat.id),
  );
  const assetLiquidCategory = categories.find(
    (cat) => cat.section === 'neraca' && cat.group_key === 'asset_liquid',
  );

  const [
    { data: prevEntryRows, error: prevEntriesError },
    { data: walletRows, error: walletError },
  ] = await Promise.all([
    supabase
      .from('entries')
      .select(ENTRY_COLUMNS)
      .eq('household_id', householdId)
      .eq('snapshot_id', prevSnapshotId)
      .eq('is_deleted', false),
    supabase
      .from('wallets')
      .select('id, balance')
      .eq('household_id', householdId),
  ]);

  if (prevEntriesError) {
    return { ok: false, error: 'Gagal membaca data bulan sebelumnya.' };
  }

  if (walletError) {
    return { ok: false, error: 'Gagal membaca saldo dompet rumah tangga.' };
  }

  const prevEntries = (prevEntryRows ?? []) as RawEntryRow[];

  // Persist closing live wallet balances into previous month's Dompet (Snapshot)
  // if not already persisted, so historical Net Worth stays accurate.
  let persistedPrevWalletSnapshot = false;
  if (assetLiquidCategory && (walletRows ?? []).length > 0) {
    const alreadyPersisted = prevEntries.some(
      (entry) =>
        !entry.is_deleted &&
        entry.category_id === assetLiquidCategory.id &&
        normalizeEntryName(entry.name) === 'dompet (snapshot)',
    );

    if (!alreadyPersisted) {
      const walletTotal = (walletRows ?? []).reduce(
        (sum, wallet) => sum + toInt((wallet as { balance: number | string }).balance),
        0,
      );
      const { error: persistError } = await supabase.from('entries').insert({
        snapshot_id: prevSnapshotId,
        year: null,
        household_id: householdId,
        category_id: assetLiquidCategory.id,
        name: 'Dompet (Snapshot)',
        amount: Math.max(0, walletTotal),
        is_mortgage: false,
        updated_by: userId,
      });

      if (persistError) {
        if (persistError.code !== '23505') {
          return {
            ok: false,
            error: 'Gagal menyimpan ringkasan saldo dompet bulan sebelumnya.',
          };
        }
      } else {
        persistedPrevWalletSnapshot = true;
      }
    }
  }

  const targetSnapshotId = await ensureSnapshotId(
    supabase,
    householdId,
    targetYear,
    targetMonth,
  );
  if (!targetSnapshotId) {
    return { ok: false, error: 'Gagal menyiapkan snapshot bulan tujuan.' };
  }

  const { data: targetEntryRows, error: targetEntriesError } = await supabase
    .from('entries')
    .select(ENTRY_COLUMNS)
    .eq('household_id', householdId)
    .eq('snapshot_id', targetSnapshotId)
    .eq('is_deleted', false);

  if (targetEntriesError) {
    return { ok: false, error: 'Gagal memeriksa data bulan tujuan.' };
  }

  const existingTargetByKey = new Map<string, RawEntryRow>();
  for (const row of (targetEntryRows ?? []) as RawEntryRow[]) {
    if (row.is_deleted) {
      continue;
    }
    const key = `${row.category_id}:${normalizeEntryName(row.name)}`;
    existingTargetByKey.set(key, row);
  }

  const seenSourceKeys = new Set<string>();
  const insertPayloads: Array<Record<string, unknown>> = [];
  let updatedCount = 0;

  for (const entry of prevEntries) {
    if (
      entry.is_deleted ||
      entry.is_one_time ||
      !copyableCategoryIds.has(entry.category_id)
    ) {
      continue;
    }
    if (
      assetLiquidCategory &&
      entry.category_id === assetLiquidCategory.id &&
      isDompetSyncName(entry.name)
    ) {
      continue;
    }

    const key = `${entry.category_id}:${normalizeEntryName(entry.name)}`;
    if (seenSourceKeys.has(key)) {
      continue;
    }
    seenSourceKeys.add(key);

    const sourceAmount = Math.max(0, toInt(entry.amount));
    const sourceMortgage = Boolean(entry.is_mortgage);
    const existingTarget = existingTargetByKey.get(key);

    if (existingTarget) {
      const targetAmount = toInt(existingTarget.amount);
      const targetMortgage = Boolean(existingTarget.is_mortgage);

      if (
        targetAmount === 0 &&
        (sourceAmount > 0 || sourceMortgage !== targetMortgage)
      ) {
        const { data: updatedRow, error: updateError } = await supabase
          .from('entries')
          .update({
            amount: sourceAmount,
            is_mortgage: sourceMortgage,
            version: existingTarget.version + 1,
            updated_by: userId,
          })
          .eq('id', existingTarget.id)
          .eq('household_id', householdId)
          .eq('version', existingTarget.version)
          .eq('is_deleted', false)
          .select('id')
          .maybeSingle();

        if (updateError) {
          return {
            ok: false,
            error: 'Gagal menyalin sebagian data ke bulan tujuan.',
          };
        }
        if (!updatedRow) {
          if (updatedCount > 0 || persistedPrevWalletSnapshot) {
            revalidatePath('/');
            revalidatePath('/cashflow');
            revalidatePath('/kekayaan');
            revalidatePath('/resume');
            revalidatePath('/check-up');
          }
          return {
            ok: false,
            conflict: true,
            error:
              'Sebagian data bulan tujuan baru saja diubah oleh pasangan Anda. Muat ulang halaman lalu coba lagi.',
          };
        }
        updatedCount += 1;
      }
      continue;
    }

    insertPayloads.push({
      snapshot_id: targetSnapshotId,
      year: null,
      household_id: householdId,
      category_id: entry.category_id,
      name: entry.name,
      amount: sourceAmount,
      is_mortgage: sourceMortgage,
      updated_by: userId,
    });
  }

  let copiedCount = 0;
  if (insertPayloads.length > 0) {
    const { error: insertError } = await supabase
      .from('entries')
      .insert(insertPayloads);

    if (!insertError) {
      copiedCount = insertPayloads.length;
    } else if (insertError.code === '23505') {
      const { data: latestTargetRows, error: latestTargetError } = await supabase
        .from('entries')
        .select(ENTRY_COLUMNS)
        .eq('household_id', householdId)
        .eq('snapshot_id', targetSnapshotId)
        .eq('is_deleted', false);

      if (latestTargetError) {
        return {
          ok: false,
          error: 'Gagal menyalin pos dari bulan sebelumnya.',
        };
      }

      const latestByKey = new Map<string, RawEntryRow>();
      for (const row of (latestTargetRows ?? []) as RawEntryRow[]) {
        if (!row.is_deleted) {
          latestByKey.set(`${row.category_id}:${normalizeEntryName(row.name)}`, row);
        }
      }

      const remainingPayloads: Array<Record<string, unknown>> = [];
      for (const payload of insertPayloads) {
        const key = `${String(payload.category_id)}:${normalizeEntryName(String(payload.name))}`;
        const existingRow = latestByKey.get(key);
        if (!existingRow) {
          remainingPayloads.push(payload);
          continue;
        }

        const payloadAmount = toInt(payload.amount as number | string);
        const payloadMortgage = Boolean(payload.is_mortgage);
        if (
          toInt(existingRow.amount) === 0 &&
          (payloadAmount > 0 || payloadMortgage !== Boolean(existingRow.is_mortgage))
        ) {
          const { data: syncedRow, error: syncUpdateError } = await supabase
            .from('entries')
            .update({
              amount: payloadAmount,
              is_mortgage: payloadMortgage,
              version: existingRow.version + 1,
              updated_by: userId,
            })
            .eq('id', existingRow.id)
            .eq('household_id', householdId)
            .eq('version', existingRow.version)
            .eq('is_deleted', false)
            .select('id')
            .maybeSingle();

          if (syncUpdateError) {
            return {
              ok: false,
              error: 'Gagal menyalin sebagian data ke bulan tujuan.',
            };
          }
          if (!syncedRow) {
            return {
              ok: false,
              conflict: true,
              error:
                'Sebagian data bulan tujuan baru saja diubah oleh pasangan Anda. Muat ulang halaman lalu coba lagi.',
            };
          }
          updatedCount += 1;
        }
      }

      if (remainingPayloads.length > 0) {
        const { error: retryInsertError } = await supabase
          .from('entries')
          .insert(remainingPayloads);
        if (retryInsertError && retryInsertError.code !== '23505') {
          return {
            ok: false,
            error: 'Gagal menyalin pos dari bulan sebelumnya.',
          };
        }
        if (!retryInsertError) {
          copiedCount = remainingPayloads.length;
        }
      }
    } else {
      return {
        ok: false,
        error: 'Gagal menyalin pos dari bulan sebelumnya.',
      };
    }
  }

  revalidatePath('/');
  revalidatePath('/cashflow');
  revalidatePath('/kekayaan');
  revalidatePath('/resume');
  revalidatePath('/check-up');

  return {
    ok: true,
    copiedCount,
    updatedCount,
    persistedPrevWalletSnapshot,
    previousPeriod: { year: prevYear, month: prevMonth },
  };
}
