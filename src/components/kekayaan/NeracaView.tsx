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
import { RupiahInput } from '@/components/RupiahInput';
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
import { WALLET_TYPE_LABELS, type WalletDTO } from '@/lib/actions/wallets-rules';
import type {
  NeracaCategoryDTO,
  NetWorthTrendPoint,
} from '@/lib/finance/neraca-loader';
import { formatRupiah } from '@/lib/format/rupiah';
import { AddNeracaEntrySheet } from './AddNeracaEntrySheet';
import { AddWalletSheet } from './AddWalletSheet';
import { AdjustBalanceSheet } from './AdjustBalanceSheet';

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

  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    () => {
      const initial: Record<string, boolean> = {};
      const catWithValues = new Set(
        initialEntries
          .filter((e) => !e.isDeleted && e.amount > 0)
          .map((e) => e.categoryId),
      );
      for (const cat of initialCategories) {
        if (cat.groupKey === 'asset_liquid' || catWithValues.has(cat.id)) {
          initial[cat.id] = true;
        }
      }
      return initial;
    },
  );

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

  const persistEntryAmount = useCallback(
    async (entryId: string, targetAmount: number) => {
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
    },
    [findEntryById, replaceEntryInState],
  );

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

  function toggleGroup(categoryId: string) {
    setExpandedGroups((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  }

  function handleWalletAdded(wallet: WalletDTO) {
    setWallets((prev) => [...prev, wallet]);
    setStatusNotice(`Dompet "${wallet.name}" ditambahkan.`);
    const liquidCat = categories.find((c) => c.groupKey === 'asset_liquid');
    if (liquidCat) {
      setExpandedGroups((prev) => ({ ...prev, [liquidCat.id]: true }));
    }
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
    setExpandedGroups((prev) => ({ ...prev, [entry.categoryId]: true }));
    const next = [...entriesRef.current, entry];
    entriesRef.current = next;
    setEntries(next);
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
        setExpandedGroups((prev) => ({ ...prev, [restored.categoryId]: true }));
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
      title="Kekayaan"
      subtitle={householdName}
      headerAction={
        <button
          type="button"
          onClick={() => setIsAddWalletOpen(true)}
          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
        >
          + Dompet
        </button>
      }
    >
      <div className="space-y-4">
        {/* Month Period Switcher */}
        <section
          aria-label="Periode neraca"
          className="flex items-center justify-between gap-2 rounded-[var(--radius-card)] border border-border bg-surface px-3 py-2.5"
        >
          <button
            type="button"
            onClick={() => handleStepMonth(-1)}
            disabled={isNavigating}
            aria-label="Bulan sebelumnya"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-primary transition-colors hover:border-accent/40 disabled:opacity-60"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="h-4 w-4"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12.5 5 7.5 10l5 5" />
            </svg>
          </button>

          <div className="min-w-0 text-center">
            <p className="text-sm font-bold text-text-primary">
              {formatIndonesianMonthYear(year, month)}
            </p>
            <p className="text-[11px] font-medium text-text-secondary">
              {isActiveMonth ? 'Bulan aktif (Dompet tersinkron)' : 'Arsip neraca bulanan'}
            </p>
          </div>

          <button
            type="button"
            onClick={() => handleStepMonth(1)}
            disabled={isNavigating}
            aria-label="Bulan berikutnya"
            className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-primary transition-colors hover:border-accent/40 disabled:opacity-60"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="h-4 w-4"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7.5 5l5 5-5 5" />
            </svg>
          </button>
        </section>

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

        {/* Primary Focal Hero Card: Kekayaan Bersih */}
        <section
          aria-label="Ringkasan kekayaan bersih"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-text-secondary">
              Kekayaan Bersih ({formatIndonesianMonthYear(year, month)})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPrivacyMasked((prev) => !prev)}
                aria-label={
                  privacyMasked ? 'Tampilkan nominal' : 'Sembunyikan nominal'
                }
                className="inline-flex min-h-[32px] items-center rounded-full border border-border bg-canvas px-2.5 text-[11px] font-semibold text-text-secondary hover:text-text-primary"
              >
                {privacyMasked ? 'Tampilkan' : 'Sembunyikan'}
              </button>
              <span
                className={[
                  'rounded-full px-2.5 py-0.5 text-xs font-semibold',
                  summary.totalAssets === 0 && summary.totalDebt === 0
                    ? 'border border-border bg-canvas text-text-secondary'
                    : summary.netWorth >= 0
                      ? 'bg-[#ECFDF5] text-[#065F46]'
                      : 'bg-[#FEF2F2] text-[#991B1B]',
                ].join(' ')}
              >
                {summary.totalAssets === 0 && summary.totalDebt === 0
                  ? 'Belum diisi'
                  : summary.netWorth >= 0
                    ? 'Positif'
                    : 'Defisit'}
              </span>
            </div>
          </div>

          <p
            className={[
              'mt-1 text-[28px] font-bold tracking-tight tabular-nums',
              summary.totalAssets === 0 && summary.totalDebt === 0
                ? 'text-text-primary'
                : summary.netWorth > 0
                  ? 'text-status-safe'
                  : summary.netWorth < 0
                    ? 'text-status-danger'
                    : 'text-text-primary',
            ].join(' ')}
          >
            {privacyMasked ? 'Rp •••••' : formatSignedRupiah(summary.netWorth)}
          </p>

          {previousMonthNetWorth !== null && (
            <p className="mt-1 text-xs font-medium text-text-secondary tabular-nums">
              {privacyMasked
                ? 'Perubahan bulan lalu: Rp •••••'
                : (() => {
                    const delta = summary.netWorth - previousMonthNetWorth;
                    const prefix = delta > 0 ? '+' : delta < 0 ? '-' : '';
                    return `${prefix}Rp ${formatRupiah(Math.abs(delta))} dibanding bulan lalu`;
                  })()}
            </p>
          )}

          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs text-text-secondary">Total Aset</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalAssets)}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">Total Utang</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalDebt)}`}
              </dd>
            </div>
          </dl>

          {netWorthHistory.length >= 2 && (() => {
            const values = netWorthHistory.map((p) => p.netWorth);
            const minVal = Math.min(...values);
            const maxVal = Math.max(...values);
            const span = Math.max(1, maxVal - minVal);
            const width = 280;
            const height = 56;
            const padX = 8;
            const padY = 8;
            const points = netWorthHistory.map((pt, idx) => {
              const x =
                padX +
                (idx / Math.max(1, netWorthHistory.length - 1)) *
                  (width - padX * 2);
              const y =
                height -
                padY -
                ((pt.netWorth - minVal) / span) * (height - padY * 2);
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            });

            return (
              <div className="mt-3 border-t border-border pt-3">
                <div className="flex items-center justify-between text-[11px] text-text-secondary">
                  <span className="font-semibold">
                    Tren {netWorthHistory.length} bulan terakhir
                  </span>
                  <span>
                    {netWorthHistory[0].label} –{' '}
                    {netWorthHistory[netWorthHistory.length - 1].label}
                  </span>
                </div>
                <svg
                  role="img"
                  aria-label="Grafik tren kekayaan bersih"
                  viewBox={`0 0 ${width} ${height}`}
                  className="mt-1.5 h-14 w-full overflow-visible"
                >
                  <polyline
                    fill="none"
                    stroke="#2563EB"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={points.join(' ')}
                  />
                </svg>
              </div>
            );
          })()}

          {isActiveMonth && wallets.length > 0 && (
            <div className="mt-3 border-t border-border pt-3">
              <button
                type="button"
                onClick={() => setAdjustingWallet(wallets[0])}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent"
              >
                Update Cepat Saldo Dompet
              </button>
            </div>
          )}
        </section>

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
          <div className="space-y-3">
            {categories.map((cat) => {
              const isExpanded = Boolean(expandedGroups[cat.id]);
              const catEntries = entriesByCategory.get(cat.id) ?? [];
              const catTotal = categoryTotals.get(cat.id) ?? 0;
              const isLiquidGroup = cat.groupKey === 'asset_liquid';
              const isDebtGroup =
                cat.resumeBucket === 'debt_short' ||
                cat.resumeBucket === 'debt_long';

              return (
                <section
                  key={cat.id}
                  aria-label={cat.groupLabel}
                  className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface"
                >
                  <button
                    type="button"
                    aria-expanded={isExpanded}
                    onClick={() => toggleGroup(cat.id)}
                    className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h2 className="truncate text-base font-semibold text-text-primary">
                          {cat.groupLabel}
                        </h2>
                        <span className="shrink-0 text-xs font-medium text-text-secondary">
                          ({isLiquidGroup ? catEntries.length + wallets.length : catEntries.length})
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {isDebtGroup
                          ? 'Kewajiban'
                          : isLiquidGroup
                            ? 'Aset · Likuid / Setara Kas'
                            : cat.resumeBucket === 'asset_invest'
                              ? 'Aset · Investasi'
                              : 'Aset · Tetap / Tidak Lancar'}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2.5">
                      <span className="text-sm font-bold text-text-primary tabular-nums">
                        Rp {formatRupiah(catTotal)}
                      </span>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 20 20"
                        fill="none"
                        className={[
                          'h-4 w-4 text-text-secondary transition-transform',
                          isExpanded ? 'rotate-180' : '',
                        ].join(' ')}
                        stroke="currentColor"
                        strokeWidth={1.75}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M5 7.5 10 12.5 15 7.5" />
                      </svg>
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="border-t border-border bg-canvas/50 px-4 py-3 space-y-3">
                      {/* Live Wallets block inside Aset Lancar */}
                      {isLiquidGroup && (
                        <div className="rounded-[var(--radius-control)] border border-border bg-surface p-3 space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-semibold text-text-primary">
                                  Dompet (aset lancar)
                                </h3>
                                {isActiveMonth && (
                                  <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#065F46]">
                                    Sinkron langsung
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-text-secondary">
                                Total saldo dompet:{' '}
                                <span className="font-semibold text-text-primary tabular-nums">
                                  {formatSignedRupiah(walletsTotal)}
                                </span>
                              </p>
                            </div>

                            <button
                              type="button"
                              onClick={() => setIsAddWalletOpen(true)}
                              className="inline-flex min-h-[44px] shrink-0 items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/40 hover:bg-surface"
                            >
                              + Tambah dompet
                            </button>
                          </div>

                          {wallets.length === 0 ? (
                            <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas px-3 py-3 text-xs text-text-secondary">
                              Belum ada dompet. Tambahkan kas tunai, rekening bank, atau e-wallet agar saldo lancar terhitung otomatis.
                            </div>
                          ) : (
                            <ul className="divide-y divide-border">
                              {wallets.map((wallet) => (
                                <li
                                  key={wallet.id}
                                  className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-medium text-text-primary">
                                      {wallet.name}
                                    </p>
                                    <p className="text-xs text-text-secondary">
                                      {WALLET_TYPE_LABELS[wallet.type]}
                                    </p>
                                  </div>

                                  <div className="flex shrink-0 items-center gap-2">
                                    <span
                                      className={[
                                        'text-sm font-bold tabular-nums',
                                        wallet.balance < 0
                                          ? 'text-status-danger'
                                          : 'text-text-primary',
                                      ].join(' ')}
                                    >
                                      {formatSignedRupiah(wallet.balance)}
                                    </span>

                                    <button
                                      type="button"
                                      onClick={() => setAdjustingWallet(wallet)}
                                      className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-canvas px-2.5 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent"
                                    >
                                      Sesuaikan saldo
                                    </button>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {/* Editable Neraca Entries */}
                      {catEntries.length === 0 ? (
                        <p className="py-1 text-xs text-text-secondary">
                          Belum ada pos di kelompok ini.
                        </p>
                      ) : (
                        <div className="space-y-2.5">
                          {catEntries.map((entry) => {
                            const draft =
                              draftAmounts[entry.id] ?? entry.amount;
                            const state = rowStates[entry.id] ?? {
                              status: 'idle',
                            };

                            return (
                              <div
                                key={entry.id}
                                className="rounded-[var(--radius-control)] border border-border bg-surface p-3"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <label
                                    htmlFor={`neraca-entry-${entry.id}`}
                                    className="min-w-0 flex-1 truncate text-sm font-medium text-text-primary"
                                  >
                                    {entry.name}
                                  </label>

                                  <div className="flex shrink-0 items-center gap-2">
                                    {state.status === 'saving' && (
                                      <span className="text-[11px] font-medium text-text-secondary">
                                        Menyimpan...
                                      </span>
                                    )}
                                    {state.status === 'saved' && (
                                      <span className="text-[11px] font-semibold text-[#065F46]">
                                        Tersimpan
                                      </span>
                                    )}
                                    {state.status === 'conflict' && (
                                      <span className="text-[11px] font-semibold text-[#92400E]">
                                        Bentrok
                                      </span>
                                    )}
                                    {state.status === 'error' && (
                                      <span className="text-[11px] font-semibold text-[#991B1B]">
                                        {state.message}
                                      </span>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() => setPendingDelete(entry)}
                                      aria-label={`Hapus pos ${entry.name}`}
                                      className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                                    >
                                      <svg
                                        aria-hidden="true"
                                        viewBox="0 0 20 20"
                                        fill="none"
                                        className="h-4 w-4"
                                        stroke="currentColor"
                                        strokeWidth={1.75}
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                      >
                                        <path d="M4.5 6h11M8 6V4.5h4V6m-5.5 0 .75 9.5h5.5L13.5 6" />
                                      </svg>
                                    </button>
                                  </div>
                                </div>

                                <div className="mt-2">
                                  <RupiahInput
                                    id={`neraca-entry-${entry.id}`}
                                    aria-label={`Nominal ${entry.name}`}
                                    value={draft}
                                    onChange={(next) =>
                                      handleAmountChange(entry.id, next)
                                    }
                                    onBlur={() => handleAmountBlur(entry.id)}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setAddEntrySheetState({
                            isOpen: true,
                            categoryId: cat.id,
                          })
                        }
                        className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-dashed border-border bg-surface px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-canvas"
                      >
                        + Tambah pos di {cat.groupLabel}
                      </button>
                    </div>
                  )}
                </section>
              );
            })}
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
