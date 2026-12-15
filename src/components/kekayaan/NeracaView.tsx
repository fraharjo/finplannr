'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from 'react';
import { AppShell } from '@/components/AppShell';
import {
  restoreEntry,
  softDeleteEntry,
  upsertEntryWithVersion,
} from '@/lib/actions/entries';
import {
  formatIndonesianMonthYear,
  getJakartaYearMonth,
  type CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import type { PosTemplateItem } from '@/lib/finance/cashflow-suggestions';
import type {
  NeracaCategoryDTO,
  NetWorthTrendPoint,
} from '@/lib/finance/neraca-loader';
import { formatRupiah } from '@/lib/format/rupiah';
import { AddNeracaEntrySheet } from './AddNeracaEntrySheet';
import { AddWalletSheet } from './AddWalletSheet';
import { AdjustBalanceSheet } from './AdjustBalanceSheet';
import { NeracaCategoryDetail } from './NeracaCategoryDetail';

export interface NeracaViewProps {
  householdName: string;
  snapshotId: string;
  year: number;
  month: number;
  isActiveMonth: boolean;
  initialCategories: NeracaCategoryDTO[];
  initialEntries: CashflowEntryDTO[];
  initialWallets: WalletDTO[];
  fromCheckUp?: boolean;
  netWorthHistory?: NetWorthTrendPoint[];
  previousMonthNetWorth?: number | null;
}

type RowSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'conflict'; message: string }
  | { status: 'error'; message: string };

const SAVE_DEBOUNCE_MS = 600;

function formatSignedRupiah(amount: number): string {
  if (amount < 0) {
    return `-Rp ${formatRupiah(Math.abs(amount))}`;
  }
  return `Rp ${formatRupiah(amount)}`;
}

function getGroupBarColor(groupKey: string): string {
  switch (groupKey) {
    case 'asset_liquid':
      return '#3FBF8F';
    case 'asset_invest':
      return '#4A63D8';
    case 'asset_nonliquid':
      return '#9AA8EE';
    case 'debt_short':
      return '#FF9D8A';
    case 'debt_long':
      return '#D9614C';
    default:
      return '#D5D8EA';
  }
}

export function NeracaView({
  householdName,
  snapshotId,
  year,
  month,
  isActiveMonth,
  initialCategories,
  initialEntries,
  initialWallets,
  fromCheckUp = false,
  netWorthHistory = [],
  previousMonthNetWorth = null,
}: NeracaViewProps) {
  const router = useRouter();
  const [isNavigating, startTransition] = useTransition();
  const [privacyMasked, setPrivacyMasked] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );

  const [categories] = useState<NeracaCategoryDTO[]>(initialCategories);
  const [entries, setEntries] = useState<CashflowEntryDTO[]>(initialEntries);
  const [wallets, setWallets] = useState<WalletDTO[]>(initialWallets);

  const [draftAmounts, setDraftAmounts] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const entry of initialEntries) {
      map[entry.id] = entry.amount;
    }
    return map;
  });

  const [rowStates, setRowStates] = useState<Record<string, RowSaveState>>({});
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [actionErrorBanner, setActionErrorBanner] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [dismissedKprHint, setDismissedKprHint] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('finplannr_dismiss_kpr_hint') === '1';
  });

  // Sheets & dialogs
  const [adjustingWallet, setAdjustingWallet] = useState<WalletDTO | null>(null);
  const [isAddWalletOpen, setIsAddWalletOpen] = useState(false);
  const [addEntrySheetState, setAddEntrySheetState] = useState<{
    isOpen: boolean;
    categoryId?: string;
  }>({ isOpen: false });

  // Delete & Undo state
  const [pendingDelete, setPendingDelete] = useState<CashflowEntryDTO | null>(
    null,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [undoEntry, setUndoEntry] = useState<CashflowEntryDTO | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);

  // Concurrency-safe auto-save refs
  const debounceTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  const savedStatusTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightSavePromisesRef = useRef<Map<string, Promise<void>>>(new Map());
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const queuedAmountsRef = useRef<Map<string, number>>(new Map());
  const draftAmountsRef = useRef<Record<string, number>>(draftAmounts);
  const entriesRef = useRef<CashflowEntryDTO[]>(entries);

  useEffect(() => {
    draftAmountsRef.current = draftAmounts;
  }, [draftAmounts]);

  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);

  useEffect(() => {
    const debounceTimers = debounceTimersRef.current;
    const savedTimers = savedStatusTimersRef.current;
    return () => {
      for (const timer of debounceTimers.values()) {
        clearTimeout(timer);
      }
      for (const timer of savedTimers.values()) {
        clearTimeout(timer);
      }
      if (undoTimerRef.current) {
        clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!pendingDelete) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isDeleting) {
        setPendingDelete(null);
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [pendingDelete, isDeleting]);

  const findEntryById = useCallback((entryId: string): CashflowEntryDTO | null => {
    return entriesRef.current.find((e) => e.id === entryId) ?? null;
  }, []);

  const replaceEntryInState = useCallback((updated: CashflowEntryDTO) => {
    const next = updated.isDeleted
      ? entriesRef.current.filter((item) => item.id !== updated.id)
      : entriesRef.current.map((item) =>
          item.id === updated.id ? updated : item,
        );
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const persistEntryAmount = async (entryId: string, targetAmount: number) => {
      if (deletingIdsRef.current.has(entryId)) {
        return;
      }

      const currentEntry = findEntryById(entryId);
      if (!currentEntry || currentEntry.isDeleted) {
        return;
      }

      if (inFlightSavePromisesRef.current.has(entryId)) {
        queuedAmountsRef.current.set(entryId, targetAmount);
        return;
      }

      if (currentEntry.amount === targetAmount) {
        return;
      }

      const savePromise = (async () => {
        setRowStates((prev) => ({ ...prev, [entryId]: { status: 'saving' } }));

        try {
          const result = await upsertEntryWithVersion({
            id: entryId,
            amount: targetAmount,
            expectedVersion: currentEntry.version,
          });

          if (result.ok && result.entry) {
            replaceEntryInState(result.entry);

            const savedTimer = savedStatusTimersRef.current.get(entryId);
            if (savedTimer) {
              clearTimeout(savedTimer);
            }

            setRowStates((prev) => ({
              ...prev,
              [entryId]: { status: 'saved' },
            }));

            const clearTimer = setTimeout(() => {
              setRowStates((prev) => {
                if (prev[entryId]?.status !== 'saved') {
                  return prev;
                }
                return { ...prev, [entryId]: { status: 'idle' } };
              });
            }, 2500);
            savedStatusTimersRef.current.set(entryId, clearTimer);
          } else if (result.conflict && result.latest) {
            const latest = result.latest;
            queuedAmountsRef.current.delete(entryId);
            replaceEntryInState(latest);

            if (!latest.isDeleted) {
              setDraftAmounts((prev) => ({
                ...prev,
                [entryId]: latest.amount,
              }));
              setRowStates((prev) => ({
                ...prev,
                [entryId]: {
                  status: 'conflict',
                  message: 'Bentrok, nilai terbaru dimuat',
                },
              }));
            }

            setConflictBanner(
              latest.isDeleted
                ? `Pos "${latest.name}" baru saja dihapus oleh pasangan Anda.`
                : `Perubahan pada "${latest.name}" bentrok dengan pembaruan pasangan Anda. Nilai terbaru (Rp ${formatRupiah(latest.amount)}) telah dimuat.`,
            );
          } else {
            setRowStates((prev) => ({
              ...prev,
              [entryId]: {
                status: 'error',
                message: result.error ?? 'Gagal menyimpan',
              },
            }));
          }
        } catch {
          setRowStates((prev) => ({
            ...prev,
            [entryId]: { status: 'error', message: 'Koneksi bermasalah' },
          }));
        }
      })();

      inFlightSavePromisesRef.current.set(entryId, savePromise);

      try {
        await savePromise;
      } finally {
        if (inFlightSavePromisesRef.current.get(entryId) === savePromise) {
          inFlightSavePromisesRef.current.delete(entryId);
        }
        const queuedAmount = queuedAmountsRef.current.get(entryId);
        if (queuedAmount !== undefined) {
          queuedAmountsRef.current.delete(entryId);
          const latestEntry = findEntryById(entryId);
          if (
            !deletingIdsRef.current.has(entryId) &&
            latestEntry &&
            !latestEntry.isDeleted
          ) {
            if (queuedAmount !== latestEntry.amount) {
              void persistEntryAmount(entryId, queuedAmount);
            } else {
              setRowStates((prev) =>
                prev[entryId]?.status === 'error'
                  ? { ...prev, [entryId]: { status: 'idle' } }
                  : prev,
              );
            }
          }
        }
      }
    };

  function handleAmountChange(entryId: string, nextAmount: number) {
    setDraftAmounts((prev) => ({ ...prev, [entryId]: nextAmount }));
    setRowStates((prev) => {
      if (
        prev[entryId]?.status === 'conflict' ||
        prev[entryId]?.status === 'error'
      ) {
        return { ...prev, [entryId]: { status: 'idle' } };
      }
      return prev;
    });

    const existingTimer = debounceTimersRef.current.get(entryId);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout(() => {
      debounceTimersRef.current.delete(entryId);
      void persistEntryAmount(entryId, nextAmount);
    }, SAVE_DEBOUNCE_MS);
    debounceTimersRef.current.set(entryId, timer);
  }

  function handleAmountBlur(entryId: string) {
    const existingTimer = debounceTimersRef.current.get(entryId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      debounceTimersRef.current.delete(entryId);
    }

    const draft = draftAmountsRef.current[entryId];
    if (draft !== undefined) {
      void persistEntryAmount(entryId, draft);
    }
  }

  function navigateToMonth(nextYear: number, nextMonth: number) {
    const clampedYear = Math.min(2100, Math.max(2000, nextYear));
    const clampedMonth = Math.min(12, Math.max(1, nextMonth));
    startTransition(() => {
      router.push(`/kekayaan?year=${clampedYear}&month=${clampedMonth}`);
    });
  }

  function handleStepMonth(delta: -1 | 1) {
    let nextMonth = month + delta;
    let nextYear = year;
    if (nextMonth < 1) {
      nextMonth = 12;
      nextYear -= 1;
    } else if (nextMonth > 12) {
      nextMonth = 1;
      nextYear += 1;
    }
    navigateToMonth(nextYear, nextMonth);
  }

  function handleWalletAdded(wallet: WalletDTO) {
    setWallets((prev) => [...prev, wallet]);
    setStatusNotice(`Dompet "${wallet.name}" ditambahkan.`);
  }

  function handleWalletAdjusted(updatedWallet: WalletDTO, delta: number) {
    setWallets((prev) =>
      prev.map((w) => (w.id === updatedWallet.id ? updatedWallet : w)),
    );
    setStatusNotice(
      delta === 0
        ? `Saldo "${updatedWallet.name}" sudah sesuai.`
        : `Saldo "${updatedWallet.name}" disesuaikan (${delta > 0 ? '+' : '-'}Rp ${formatRupiah(Math.abs(delta))} dicatat sebagai Tidak tercatat).`,
    );
  }

  function handleWalletSynced(latestWallet: WalletDTO) {
    setWallets((prev) =>
      prev.map((w) => (w.id === latestWallet.id ? latestWallet : w)),
    );
  }

  function handleWalletConflict(latestWallet: WalletDTO, message: string) {
    handleWalletSynced(latestWallet);
    setConflictBanner(message);
  }

  function handleEntryAdded(entry: CashflowEntryDTO) {
    setDraftAmounts((prev) => ({ ...prev, [entry.id]: entry.amount }));
    const next = [...entriesRef.current, entry];
    entriesRef.current = next;
    setEntries(next);
  }

  const selectedCategory = useMemo(
    () =>
      selectedCategoryId
        ? (categories.find((c) => c.id === selectedCategoryId) ?? null)
        : null,
    [categories, selectedCategoryId],
  );

  function getClassificationLabel(cat: NeracaCategoryDTO): string {
    const isDebtGroup =
      cat.resumeBucket === 'debt_short' || cat.resumeBucket === 'debt_long';
    if (isDebtGroup) return 'Kewajiban';
    if (cat.groupKey === 'asset_liquid') return 'Aset · Likuid / Setara Kas';
    if (cat.resumeBucket === 'asset_invest') return 'Aset · Investasi';
    return 'Aset · Tetap / Tidak Lancar';
  }

  async function handleAddPosInCategory(
    category: NeracaCategoryDTO,
    item: PosTemplateItem,
  ): Promise<CashflowEntryDTO | null> {
    const result = await upsertEntryWithVersion({
      categoryId: category.id,
      snapshotId,
      year,
      month,
      name: item.name,
      amount: 0,
      isMortgage: Boolean(item.isMortgage),
    });

    if (!result.ok || !result.entry) {
      return null;
    }

    const created = result.entry;
    setEntries((prev) => {
      const next = [...prev, created];
      entriesRef.current = next;
      return next;
    });
    return created;
  }

  async function handleDirectSoftDelete(entry: CashflowEntryDTO) {
    deletingIdsRef.current.add(entry.id);
    try {
      const result = await softDeleteEntry({
        id: entry.id,
        expectedVersion: entry.version,
      });
      if (!result.ok || !result.entry) {
        setActionErrorBanner(result.error ?? 'Gagal menghapus pos.');
        return;
      }
      replaceEntryInState(result.entry);
      setUndoEntry(result.entry);
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => setUndoEntry(null), 6000);
    } catch {
      setActionErrorBanner('Gagal menghapus pos. Periksa koneksi.');
    } finally {
      deletingIdsRef.current.delete(entry.id);
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || isDeleting) {
      return;
    }

    const target = pendingDelete;
    const pendingTimer = debounceTimersRef.current.get(target.id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      debounceTimersRef.current.delete(target.id);
    }
    queuedAmountsRef.current.delete(target.id);
    deletingIdsRef.current.add(target.id);

    setIsDeleting(true);
    setActionErrorBanner(null);

    try {
      const inFlight = inFlightSavePromisesRef.current.get(target.id);
      if (inFlight) {
        await inFlight;
      }

      const latestEntry = findEntryById(target.id);
      if (!latestEntry || latestEntry.isDeleted) {
        setPendingDelete(null);
        return;
      }

      const result = await softDeleteEntry({
        id: latestEntry.id,
        expectedVersion: latestEntry.version,
      });

      if (result.ok && result.entry) {
        replaceEntryInState({ ...result.entry, isDeleted: true });
        setPendingDelete(null);

        if (undoTimerRef.current) {
          clearTimeout(undoTimerRef.current);
        }
        setUndoEntry(result.entry);
        undoTimerRef.current = setTimeout(() => {
          setUndoEntry(null);
        }, 6500);
      } else if (result.conflict && result.latest) {
        const latest = result.latest;
        replaceEntryInState(latest);
        if (!latest.isDeleted) {
          setDraftAmounts((prev) => ({ ...prev, [latest.id]: latest.amount }));
        }
        setPendingDelete(null);
        setConflictBanner(
          result.error ??
            'Data berubah sebelum dihapus. Nilai terbaru telah dimuat.',
        );
      } else {
        setActionErrorBanner(result.error ?? 'Gagal menghapus pos.');
        setPendingDelete(null);
      }
    } catch {
      setActionErrorBanner('Terjadi kesalahan jaringan saat menghapus pos.');
      setPendingDelete(null);
    } finally {
      deletingIdsRef.current.delete(target.id);
      setIsDeleting(false);
    }
  }

  async function handleUndoDelete() {
    if (!undoEntry || isRestoring) {
      return;
    }

    setIsRestoring(true);
    setActionErrorBanner(null);

    try {
      const result = await restoreEntry({ id: undoEntry.id });
      if (result.ok && result.entry) {
        const restored = result.entry;
        setDraftAmounts((prev) => ({ ...prev, [restored.id]: restored.amount }));
        const next = [...entriesRef.current, restored];
        entriesRef.current = next;
        setEntries(next);
        setUndoEntry(null);
      } else {
        setActionErrorBanner(result.error ?? 'Gagal memulihkan pos.');
      }
    } catch {
      setActionErrorBanner('Terjadi kesalahan jaringan saat memulihkan pos.');
    } finally {
      setIsRestoring(false);
    }
  }

  const walletsTotal = useMemo(
    () => wallets.reduce((sum, wallet) => sum + wallet.balance, 0),
    [wallets],
  );

  const entriesByCategory = useMemo(() => {
    const map = new Map<string, CashflowEntryDTO[]>();
    for (const entry of entries) {
      if (entry.isDeleted) {
        continue;
      }
      const list = map.get(entry.categoryId) ?? [];
      list.push(entry);
      map.set(entry.categoryId, list);
    }
    return map;
  }, [entries]);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const cat of categories) {
      const list = entriesByCategory.get(cat.id) ?? [];
      const entrySum = list.reduce(
        (acc, item) => acc + (draftAmounts[item.id] ?? item.amount),
        0,
      );
      const liveWalletAdd =
        cat.groupKey === 'asset_liquid' && isActiveMonth ? walletsTotal : 0;
      totals.set(cat.id, entrySum + liveWalletAdd);
    }
    return totals;
  }, [categories, entriesByCategory, draftAmounts, isActiveMonth, walletsTotal]);

  const summary = useMemo(() => {
    let totalAssets = 0;
    let totalDebt = 0;

    for (const cat of categories) {
      const catTotal = categoryTotals.get(cat.id) ?? 0;
      if (
        cat.resumeBucket === 'asset_liquid' ||
        cat.resumeBucket === 'asset_invest' ||
        cat.resumeBucket === 'asset_nonliquid'
      ) {
        totalAssets += catTotal;
      } else if (
        cat.resumeBucket === 'debt_short' ||
        cat.resumeBucket === 'debt_long'
      ) {
        totalDebt += catTotal;
      }
    }

    return {
      totalAssets,
      totalDebt,
      netWorth: totalAssets - totalDebt,
    };
  }, [categories, categoryTotals]);

  const activePeriodNow = useMemo(() => getJakartaYearMonth(), []);

  return (
    <AppShell
      title="Dompet & Aset"
      subtitle={householdName}
      headerAction={
        <button
          type="button"
          onClick={() => setIsAddWalletOpen(true)}
          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#2938A3]"
        >
          + Tambah
        </button>
      }
    >
      <div className="space-y-4">
        {selectedCategory ? (
          <NeracaCategoryDetail
            category={selectedCategory}
            classificationLabel={getClassificationLabel(selectedCategory)}
            periodLabel={formatIndonesianMonthYear(year, month)}
            isActiveMonth={isActiveMonth}
            entries={(entriesByCategory.get(selectedCategory.id) ?? []).map(
              (entry) => ({
                ...entry,
                amount: draftAmounts[entry.id] ?? entry.amount,
              }),
            )}
            wallets={wallets}
            rowStates={rowStates}
            privacyMasked={privacyMasked}
            onTogglePrivacy={() => setPrivacyMasked((prev) => !prev)}
            onBack={() => setSelectedCategoryId(null)}
            onChangeAmount={handleAmountChange}
            onBlurAmount={handleAmountBlur}
            onRetrySave={(entryId, amount) =>
              void persistEntryAmount(entryId, amount)
            }
            onAddPos={(item) => handleAddPosInCategory(selectedCategory, item)}
            onDeletePos={handleDirectSoftDelete}
            onOpenAddWallet={() => setIsAddWalletOpen(true)}
            onSelectAdjustWallet={(w) => setAdjustingWallet(w)}
          />
        ) : (
          <div className="space-y-4">
            <div className="space-y-4">
        {/* Navy Hero Card: Period Switcher + Kekayaan Bersih + Trend Chart */}
        <section
          aria-label="Ringkasan kekayaan bersih"
          className="rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-5 text-white shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <div
              aria-label="Periode neraca"
              className="flex items-center gap-1"
            >
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                disabled={isNavigating}
                aria-label="Bulan sebelumnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12.5 5 7.5 10l5 5" />
                </svg>
              </button>
              <span className="text-sm font-semibold text-white">
                {formatIndonesianMonthYear(year, month)}
              </span>
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                disabled={isNavigating}
                aria-label="Bulan berikutnya"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M7.5 5l5 5-5 5" />
                </svg>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPrivacyMasked((prev) => !prev)}
                aria-label={
                  privacyMasked ? 'Tampilkan nominal' : 'Sembunyikan nominal'
                }
                className="inline-flex min-h-[32px] items-center rounded-full border border-white/25 px-2.5 text-[11px] font-semibold text-white/90 hover:bg-white/10"
              >
                {privacyMasked ? 'Tampilkan' : 'Sembunyikan'}
              </button>
              <span
                className={[
                  'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                  summary.totalAssets === 0 && summary.totalDebt === 0
                    ? 'border border-white/25 bg-white/10 text-white/90'
                    : summary.netWorth >= 0
                      ? 'bg-[#7EE2B8]/20 text-[#7EE2B8]'
                      : 'bg-rose-400/20 text-rose-200',
                ].join(' ')}
              >
                {summary.totalAssets === 0 && summary.totalDebt === 0
                  ? 'Belum diisi'
                  : summary.netWorth >= 0
                    ? 'Positif'
                    : 'Utang > Aset'}
              </span>
            </div>
          </div>

          <p className="mt-4 text-xs text-white/75">Kekayaan bersih</p>
          <p
            className={[
              'mt-1 text-[34px] leading-none font-extrabold tracking-tight tabular-nums sm:text-[42px]',
              summary.totalAssets === 0 && summary.totalDebt === 0
                ? 'text-white'
                : summary.netWorth >= 0
                  ? 'text-[#7EE2B8]'
                  : 'text-rose-200',
            ].join(' ')}
          >
            {privacyMasked ? 'Rp •••••' : formatSignedRupiah(summary.netWorth)}
          </p>

          {previousMonthNetWorth !== null ? (
            <p
              className={[
                'mt-2 text-xs font-semibold tabular-nums',
                summary.netWorth - previousMonthNetWorth >= 0
                  ? 'text-[#7EE2B8]'
                  : 'text-rose-200',
              ].join(' ')}
            >
              {privacyMasked
                ? 'Perubahan bulan lalu: Rp •••••'
                : (() => {
                    const delta = summary.netWorth - previousMonthNetWorth;
                    const arrow = delta > 0 ? '▲ ' : delta < 0 ? '▼ ' : '';
                    const prefix = delta < 0 ? '-' : '';
                    return `${arrow}${prefix}Rp ${formatRupiah(Math.abs(delta))} dari bulan lalu`;
                  })()}
            </p>
          ) : (summary.totalAssets > 0 || summary.totalDebt > 0) ? (
            <p className="mt-2 text-xs text-white/60">
              Belum ada data bulan lalu
            </p>
          ) : null}

          {netWorthHistory.length >= 2 ? (() => {
            const values = netWorthHistory.map((p) => p.netWorth);
            const minVal = Math.min(...values);
            const maxVal = Math.max(...values);
            const span = Math.max(1, maxVal - minVal);
            const width = 300;
            const height = 64;
            const padX = 8;
            const padY = 8;
            const coords = netWorthHistory.map((pt, idx) => {
              const x =
                padX +
                (idx / Math.max(1, netWorthHistory.length - 1)) *
                  (width - padX * 2);
              const y =
                height -
                padY -
                ((pt.netWorth - minVal) / span) * (height - padY * 2);
              return { x, y, label: pt.label.split(' ')[0] };
            });
            const pointsStr = coords
              .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
              .join(' ');
            const areaStr = `${coords[0].x.toFixed(1)},${height} ${pointsStr} ${coords[coords.length - 1].x.toFixed(1)},${height}`;
            const lastPt = coords[coords.length - 1];

            return (
              <div className="mt-4">
                <svg
                  role="img"
                  aria-label="Grafik tren kekayaan bersih"
                  viewBox={`0 0 ${width} ${height}`}
                  className="h-16 w-full overflow-visible"
                >
                  <polygon
                    fill="#7EE2B8"
                    fillOpacity="0.16"
                    points={areaStr}
                  />
                  <polyline
                    fill="none"
                    stroke="#7EE2B8"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={pointsStr}
                  />
                  <circle
                    cx={lastPt.x}
                    cy={lastPt.y}
                    r="4"
                    fill="#FFFFFF"
                    stroke="#7EE2B8"
                    strokeWidth="2"
                  />
                </svg>
                <div className="mt-1 flex items-center justify-between text-[11px] text-white/70">
                  {coords.map((c, idx) => (
                    <span key={`${c.label}-${idx}`}>{c.label}</span>
                  ))}
                </div>
              </div>
            );
          })() : (summary.totalAssets > 0 || summary.totalDebt > 0) ? (
            <p className="mt-3 text-[11px] text-white/60">
              Grafik tren muncul setelah ada 2 bulan data.
            </p>
          ) : null}
        </section>

        {/* Asset vs Debt Summary Bar */}
        <section className="px-1">
          <div className="flex items-center justify-between text-xs font-medium text-text-secondary tabular-nums">
            <span>
              Aset{' '}
              <strong className="font-bold text-text-primary">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalAssets)}`}
              </strong>
            </span>
            <span>
              Utang{' '}
              <strong className="font-bold text-text-primary">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalDebt)}`}
              </strong>
            </span>
          </div>
          {(summary.totalAssets > 0 || summary.totalDebt > 0) && (() => {
            const totalPool = Math.max(1, summary.totalAssets + summary.totalDebt);
            const liquidPct =
              (categories
                .filter((c) => c.groupKey === 'asset_liquid')
                .reduce((s, c) => s + (categoryTotals.get(c.id) ?? 0), 0) /
                totalPool) *
              100;
            const investPct =
              (categories
                .filter((c) => c.groupKey === 'asset_invest')
                .reduce((s, c) => s + (categoryTotals.get(c.id) ?? 0), 0) /
                totalPool) *
              100;
            const nonLiquidPct =
              (categories
                .filter((c) => c.groupKey === 'asset_nonliquid')
                .reduce((s, c) => s + (categoryTotals.get(c.id) ?? 0), 0) /
                totalPool) *
              100;
            const debtPct = (summary.totalDebt / totalPool) * 100;

            return (
              <div
                aria-hidden="true"
                className="mt-2 flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-border"
              >
                {liquidPct > 0 && (
                  <div
                    style={{ width: `${liquidPct}%`, backgroundColor: '#3FBF8F' }}
                  />
                )}
                {investPct > 0 && (
                  <div
                    style={{ width: `${investPct}%`, backgroundColor: '#4A63D8' }}
                  />
                )}
                {nonLiquidPct > 0 && (
                  <div
                    style={{
                      width: `${nonLiquidPct}%`,
                      backgroundColor: '#9AA8EE',
                    }}
                  />
                )}
                {debtPct > 0 && (
                  <div
                    style={{ width: `${debtPct}%`, backgroundColor: '#F87171' }}
                  />
                )}
              </div>
            );
          })()}
        </section>

        {/* Soft KPR vs Property Asset Reminder */}
        {(() => {
          if (dismissedKprHint) return null;
          const nonLiquidCat = categories.find(
            (c) => c.groupKey === 'asset_nonliquid',
          );
          const nonLiquidTotal = nonLiquidCat
            ? (categoryTotals.get(nonLiquidCat.id) ?? 0)
            : 0;
          const kprTotal = entries
            .filter(
              (e) =>
                !e.isDeleted &&
                (draftAmounts[e.id] ?? e.amount) > 0 &&
                (e.isMortgage || e.name.toLowerCase().includes('kpr')),
            )
            .reduce((s, e) => s + (draftAmounts[e.id] ?? e.amount), 0);

          if (kprTotal <= 0 || nonLiquidTotal > 0 || !nonLiquidCat) {
            return null;
          }

          return (
            <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-950">
              <div className="min-w-0 flex-1">
                <p className="leading-relaxed">
                  Ada KPR <strong>Rp {formatRupiah(kprTotal)}</strong>, tapi
                  belum ada aset properti. Kekayaan bersih bisa terlihat lebih
                  rendah dari kenyataan.
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(nonLiquidCat.id)}
                    className="rounded-lg bg-amber-900 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Tambah aset rumah
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDismissedKprHint(true);
                      if (typeof window !== 'undefined') {
                        window.localStorage.setItem(
                          'finplannr_dismiss_kpr_hint',
                          '1',
                        );
                      }
                    }}
                    className="rounded-lg px-2 py-1.5 text-[11px] font-semibold text-amber-800 hover:underline"
                  >
                    Nanti aja
                  </button>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup pengingat KPR"
                onClick={() => {
                  setDismissedKprHint(true);
                  if (typeof window !== 'undefined') {
                    window.localStorage.setItem(
                      'finplannr_dismiss_kpr_hint',
                      '1',
                    );
                  }
                }}
                className="text-xs font-bold text-amber-800 hover:text-amber-950"
              >
                ✕
              </button>
            </div>
          );
        })()}

        {!isActiveMonth && (
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-status-warn/40 bg-[#FEF3C7] px-3.5 py-2.5 text-xs text-[#92400E]">
            <p className="min-w-0 flex-1 leading-relaxed">
              Anda melihat bulan lain. Saldo dompet hanya tersinkron otomatis ke Aset Lancar pada bulan aktif.
            </p>
            <button
              type="button"
              onClick={() =>
                navigateToMonth(activePeriodNow.year, activePeriodNow.month)
              }
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] border border-[#92400E]/30 bg-surface px-3 text-xs font-semibold text-[#92400E] hover:bg-canvas"
            >
              Ke Bulan Aktif
            </button>
          </div>
        )}

        {fromCheckUp && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-accent/30 bg-[#EFF6FF] px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-accent">
              Sedang melengkapi data Check Up
            </span>
            <Link
              href={`/check-up?year=${year}&month=${month}`}
              className="inline-flex min-h-[44px] items-center font-bold text-accent underline underline-offset-2"
            >
              Lihat perubahan skor Check Up kamu
            </Link>
          </div>
        )}
            </div>

            <div className="space-y-4">

        {/* Status / Conflict / Error Banners */}
        {statusNotice && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-start justify-between gap-2 rounded-[var(--radius-card)] border border-status-safe/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46]"
          >
            <p>{statusNotice}</p>
            <button
              type="button"
              onClick={() => setStatusNotice(null)}
              aria-label="Tutup pemberitahuan"
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 font-semibold underline underline-offset-2"
            >
              Tutup
            </button>
          </div>
        )}

        {conflictBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-[var(--radius-card)] border border-status-warn/40 bg-[#FEF3C7] px-3.5 py-2.5 text-xs font-medium text-[#92400E]"
          >
            <p>{conflictBanner}</p>
            <button
              type="button"
              onClick={() => setConflictBanner(null)}
              aria-label="Tutup peringatan bentrok"
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 font-semibold underline underline-offset-2"
            >
              Tutup
            </button>
          </div>
        )}

        {actionErrorBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 rounded-[var(--radius-card)] border border-status-danger/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]"
          >
            <p>{actionErrorBanner}</p>
            <button
              type="button"
              onClick={() => setActionErrorBanner(null)}
              aria-label="Tutup pesan kesalahan"
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 font-semibold underline underline-offset-2"
            >
              Tutup
            </button>
          </div>
        )}

        {/* Neraca Category Accordions */}
        {/* 3-Group Gen Z Account Overview (Kas & E-Wallet, Investasi, Utang & PayLater) */}
        {(() => {
          const liquidCat = categories.find((c) => c.groupKey === 'asset_liquid');
          const investCat = categories.find((c) => c.groupKey === 'asset_invest');
          const nonLiquidCat = categories.find(
            (c) => c.groupKey === 'asset_nonliquid',
          );
          const debtShortCat = categories.find(
            (c) => c.groupKey === 'debt_short',
          );
          const debtLongCat = categories.find((c) => c.groupKey === 'debt_long');

          const liquidEntries = (
            liquidCat ? (entriesByCategory.get(liquidCat.id) ?? []) : []
          ).filter((e) => (draftAmounts[e.id] ?? e.amount) > 0);
          const investEntries = [
            ...(investCat ? (entriesByCategory.get(investCat.id) ?? []) : []),
            ...(nonLiquidCat
              ? (entriesByCategory.get(nonLiquidCat.id) ?? [])
              : []),
          ].filter((e) => (draftAmounts[e.id] ?? e.amount) > 0);
          const debtEntries = [
            ...(debtShortCat
              ? (entriesByCategory.get(debtShortCat.id) ?? [])
              : []),
            ...(debtLongCat
              ? (entriesByCategory.get(debtLongCat.id) ?? [])
              : []),
          ].filter((e) => (draftAmounts[e.id] ?? e.amount) > 0);

          const kasTotal =
            wallets.reduce((s, w) => s + w.balance, 0) +
            liquidEntries.reduce(
              (s, e) => s + (draftAmounts[e.id] ?? e.amount),
              0,
            );
          const investTotal = investEntries.reduce(
            (s, e) => s + (draftAmounts[e.id] ?? e.amount),
            0,
          );
          const debtTotal = debtEntries.reduce(
            (s, e) => s + (draftAmounts[e.id] ?? e.amount),
            0,
          );

          return (
            <div className="space-y-3">
              {/* Group 1: Kas & E-Wallet */}
              <section className="rounded-2xl border border-border/80 bg-surface p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-text-primary">
                      Kas &amp; E-Wallet
                    </h2>
                    <p className="text-[11px] text-text-secondary">
                      Uang siap pakai sehari-hari
                    </p>
                  </div>
                  <span className="font-display text-sm font-extrabold text-text-primary tabular-nums">
                    {privacyMasked ? 'Rp •••••' : `Rp ${formatRupiah(kasTotal)}`}
                  </span>
                </div>
                {wallets.length === 0 && liquidEntries.length === 0 ? (
                  <p className="mt-3 rounded-xl bg-canvas px-3 py-2.5 text-xs text-text-secondary">
                    Belum ada dompet. Klik + Tambah di atas untuk mulai.
                  </p>
                ) : (
                  <ul className="mt-3 divide-y divide-border/70">
                    {wallets.map((w) => (
                      <li key={w.id}>
                        <button
                          type="button"
                          onClick={() => setAdjustingWallet(w)}
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors hover:text-accent"
                        >
                          <span className="font-semibold text-text-primary">
                            {w.name}
                          </span>
                          <span className="font-bold text-text-primary tabular-nums">
                            {privacyMasked
                              ? 'Rp •••••'
                              : `Rp ${formatRupiah(w.balance)}`}
                          </span>
                        </button>
                      </li>
                    ))}
                    {liquidEntries.map((e) => (
                      <li key={e.id}>
                        <button
                          type="button"
                          onClick={() =>
                            liquidCat && setSelectedCategoryId(liquidCat.id)
                          }
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors hover:text-accent"
                        >
                          <span className="font-semibold text-text-primary">
                            {e.name}
                          </span>
                          <span className="font-bold text-text-primary tabular-nums">
                            {privacyMasked
                              ? 'Rp •••••'
                              : `Rp ${formatRupiah(draftAmounts[e.id] ?? e.amount)}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Group 2: Investasi */}
              <section className="rounded-2xl border border-border/80 bg-surface p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-text-primary">
                      Investasi &amp; Aset Tidak Lancar
                    </h2>
                    <p className="text-[11px] text-text-secondary">
                      Reksa dana, saham, emas, properti
                    </p>
                  </div>
                  <span className="font-display text-sm font-extrabold text-text-primary tabular-nums">
                    {privacyMasked
                      ? 'Rp •••••'
                      : `Rp ${formatRupiah(investTotal)}`}
                  </span>
                </div>
                {investEntries.length > 0 && (
                  <ul className="mt-3 divide-y divide-border/70">
                    {investEntries.map((e) => (
                      <li key={e.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedCategoryId(e.categoryId)}
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors hover:text-accent"
                        >
                          <span className="font-semibold text-text-primary">
                            {e.name}
                          </span>
                          <span className="font-bold text-text-primary tabular-nums">
                            {privacyMasked
                              ? 'Rp •••••'
                              : `Rp ${formatRupiah(draftAmounts[e.id] ?? e.amount)}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Group 3: Utang & PayLater */}
              <section className="rounded-2xl border border-border/80 bg-surface p-4 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-sm font-bold text-text-primary">
                      Utang &amp; PayLater
                    </h2>
                    <p className="text-[11px] text-text-secondary">
                      Tagihan yang perlu dilunasi
                    </p>
                  </div>
                  <span className="font-display text-sm font-extrabold text-status-danger tabular-nums">
                    {privacyMasked
                      ? 'Rp •••••'
                      : `Rp ${formatRupiah(debtTotal)}`}
                  </span>
                </div>
                {debtEntries.length > 0 && (
                  <ul className="mt-3 divide-y divide-border/70">
                    {debtEntries.map((e) => (
                      <li key={e.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedCategoryId(e.categoryId)}
                          className="flex w-full items-center justify-between gap-2 py-2.5 text-left text-xs transition-colors hover:text-accent"
                        >
                          <span className="font-semibold text-text-primary">
                            {e.name}
                          </span>
                          <span className="font-bold text-status-danger tabular-nums">
                            {privacyMasked
                              ? 'Rp •••••'
                              : `Rp ${formatRupiah(draftAmounts[e.id] ?? e.amount)}`}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          );
        })()}

        {categories.length === 0 ? (
          <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5 text-center">
            <p className="text-sm font-semibold text-text-primary">
              Kelompok neraca belum tersedia
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              Muat ulang halaman atau tambahkan dompet untuk mulai mencatat kekayaan rumah tangga.
            </p>
          </section>
        ) : (
          <div className="overflow-hidden rounded-[20px] border border-border bg-surface divide-y divide-border">
            {categories.map((cat) => {
              const catEntries = entriesByCategory.get(cat.id) ?? [];
              const catTotal = categoryTotals.get(cat.id) ?? 0;
              const isLiquidGroup = cat.groupKey === 'asset_liquid';
              const filledCount = catEntries.filter(
                (item) => (draftAmounts[item.id] ?? item.amount) > 0,
              ).length;
              const activeWalletCount =
                isLiquidGroup && isActiveMonth ? wallets.length : 0;
              const barColor = getGroupBarColor(cat.groupKey);

              return (
                <section
                  key={cat.id}
                  aria-label={cat.groupLabel}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId(cat.id)}
                    className="flex min-h-[64px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-canvas/70"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-8 w-1 shrink-0 rounded-full"
                        style={{ backgroundColor: barColor }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <h2 className="truncate text-sm font-bold text-text-primary">
                            {cat.groupLabel}
                          </h2>
                          <span className="shrink-0 text-xs text-text-secondary">
                            ({filledCount + activeWalletCount > 0
                              ? `${filledCount + activeWalletCount} terisi`
                              : 'Kosong'})
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs text-text-secondary">
                          {getClassificationLabel(cat)}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-sm font-bold text-text-primary tabular-nums">
                        {privacyMasked
                          ? 'Rp •••••'
                          : `Rp ${formatRupiah(catTotal)}`}
                      </span>
                      <span aria-hidden="true" className="text-text-secondary">
                        ›
                      </span>
                    </div>
                  </button>
                </section>
              );
            })}
          </div>
        )}

        {isActiveMonth && wallets.length > 0 && (
          <button
            type="button"
            onClick={() => setAdjustingWallet(wallets[0])}
            className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E338C]"
          >
            Update Cepat Saldo Dompet
          </button>
        )}
            </div>
          </div>
        )}
      </div>

      {/* Adjust Balance Sheet */}
      <AdjustBalanceSheet
        wallet={adjustingWallet}
        wallets={wallets}
        onSelectWallet={(next) => setAdjustingWallet(next)}
        onClose={() => setAdjustingWallet(null)}
        onAdjusted={handleWalletAdjusted}
        onConflictWallet={handleWalletConflict}
        onWalletSynced={handleWalletSynced}
      />

      {/* Add Wallet Sheet */}
      <AddWalletSheet
        isOpen={isAddWalletOpen}
        onClose={() => setIsAddWalletOpen(false)}
        existingWallets={wallets}
        onWalletAdded={handleWalletAdded}
      />

      {/* Add Neraca Entry Sheet */}
      <AddNeracaEntrySheet
        isOpen={addEntrySheetState.isOpen}
        onClose={() => setAddEntrySheetState({ isOpen: false })}
        initialCategoryId={addEntrySheetState.categoryId}
        categories={categories}
        entries={entries}
        snapshotId={snapshotId}
        year={year}
        month={month}
        onEntryAdded={handleEntryAdded}
      />

      {/* Delete Entry Confirmation Dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-neraca-title"
          aria-describedby="delete-neraca-desc"
        >
          <div
            aria-hidden="true"
            onClick={() => {
              if (!isDeleting) {
                setPendingDelete(null);
              }
            }}
            className="fixed inset-0 bg-text-primary/40"
          />
          <div className="relative z-10 w-full max-w-sm rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-lg">
            <h2
              id="delete-neraca-title"
              className="text-base font-bold text-text-primary"
            >
              Hapus Pos Neraca?
            </h2>
            <p
              id="delete-neraca-desc"
              className="mt-1.5 text-sm leading-relaxed text-text-secondary"
            >
              Pos &ldquo;{pendingDelete.name}&rdquo; akan dihapus dari neraca bulan ini. Anda masih bisa mengurungkannya sesaat setelah dihapus.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                disabled={isDeleting}
                className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-primary hover:bg-canvas disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-status-danger px-4 text-sm font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
              >
                {isDeleting ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Undo Toast */}
      {undoEntry && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center justify-between gap-3 px-4"
        >
          <div className="flex w-full items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-text-primary px-4 py-2.5 text-white shadow-md">
            <span className="truncate text-xs font-medium">
              &ldquo;{undoEntry.name}&rdquo; dihapus.
            </span>
            <button
              type="button"
              onClick={handleUndoDelete}
              disabled={isRestoring}
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 text-xs font-bold text-[#93C5FD] hover:text-white disabled:opacity-60"
            >
              {isRestoring ? 'Memulihkan...' : 'Urungkan'}
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
