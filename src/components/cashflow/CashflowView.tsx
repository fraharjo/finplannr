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
  toggleHideCategory,
  upsertEntryWithVersion,
} from '@/lib/actions/entries';
import { copyPreviousMonthSnapshot } from '@/lib/actions/snapshots';
import {
  formatIndonesianMonthYear,
  getIndonesianMonthName,
  getJakartaYearMonth,
  type CashflowCategoryDTO,
  type CashflowEntryDTO,
  type CashflowPeriod,
} from '@/lib/actions/entries-rules';
import type { OnboardingMetadata } from '@/lib/actions/household-rules';
import type { PosTemplateItem } from '@/lib/finance/cashflow-suggestions';
import { formatRupiah } from '@/lib/format/rupiah';
import { AddEntrySheet } from './AddEntrySheet';
import { CashflowCategoryDetail } from './CashflowCategoryDetail';
import { TransactionsHistoryView } from '@/components/transaksi/TransactionsHistoryView';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import type { TransactionHistoryItem } from '@/lib/finance/transactions-loader';

export interface CashflowViewProps {
  householdName: string;
  snapshotId: string;
  year: number;
  month: number;
  initialPeriod: CashflowPeriod;
  initialCategories: CashflowCategoryDTO[];
  initialMonthlyEntries: CashflowEntryDTO[];
  initialAnnualEntries: CashflowEntryDTO[];
  actualMonthlyExpenseTotal?: number;
  actualExpenseByCategory?: Record<string, number>;
  uncategorizedExpense?: { count: number; total: number };
  fromCheckUp?: boolean;
  monthlyEstimateRange?: OnboardingMetadata['monthlyEstimateRange'];
  previousMonthEntries?: CashflowEntryDTO[];
  historicalNamesByCategory?: Record<string, string[]>;
  initialTab?: 'budget' | 'riwayat';
  transactionsData?: {
    wallets: WalletDTO[];
    transactions: TransactionHistoryItem[];
  };
}

type RowSaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'conflict'; message: string }
  | { status: 'error'; message: string };

interface UndoToastState {
  entry: CashflowEntryDTO;
  period: CashflowPeriod;
}

const ESTIMATE_TEMPLATES: Record<
  'under_5m' | '5m_to_15m' | 'over_15m',
  { label: string; income: number; needs: number; savings: number }
> = {
  under_5m: {
    label: 'di bawah Rp5 juta',
    income: 4_000_000,
    needs: 2_500_000,
    savings: 500_000,
  },
  '5m_to_15m': {
    label: 'Rp5 juta - Rp15 juta',
    income: 10_000_000,
    needs: 5_500_000,
    savings: 1_500_000,
  },
  over_15m: {
    label: 'di atas Rp15 juta',
    income: 20_000_000,
    needs: 10_000_000,
    savings: 4_000_000,
  },
};

const SAVE_DEBOUNCE_MS = 600;

function formatSignedRupiah(amount: number): string {
  if (amount < 0) {
    return `-Rp ${formatRupiah(Math.abs(amount))}`;
  }
  return `Rp ${formatRupiah(amount)}`;
}

function getCashflowBarColor(groupKey: string, subtotal: number): string {
  if (subtotal <= 0) return '#D5D8EA';
  switch (groupKey) {
    case 'income':
      return '#3FBF8F';
    case 'savings':
      return '#4A63D8';
    case 'household':
      return '#9AA8EE';
    case 'debt_installment':
      return '#FF9D8A';
    default:
      return '#4A63D8';
  }
}

export function CashflowView({
  householdName,
  snapshotId,
  year,
  month,
  initialPeriod,
  initialCategories,
  initialMonthlyEntries,
  initialAnnualEntries,
  actualMonthlyExpenseTotal = 0,
  actualExpenseByCategory = {},
  uncategorizedExpense = { count: 0, total: 0 },
  fromCheckUp = false,
  monthlyEstimateRange = null,
  previousMonthEntries = [],
  historicalNamesByCategory = {},
  initialTab = 'budget',
  transactionsData,
}: CashflowViewProps) {
  const router = useRouter();
  const [activeMainTab, setActiveMainTab] = useState<'budget' | 'riwayat'>(
    initialTab,
  );
  const [filterUncategorizedHistory, setFilterUncategorizedHistory] =
    useState(false);
  const [showFullCashflow, setShowFullCashflow] = useState(false);
  const [isNavigating, startTransition] = useTransition();
  const [isApplyingTemplate, setIsApplyingTemplate] = useState(false);
  const [dismissedTemplate, setDismissedTemplate] = useState(false);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(
    null,
  );
  const [privacyMasked, setPrivacyMasked] = useState(false);
  const [confirmCopyOverwrite, setConfirmCopyOverwrite] = useState(false);
  const [isCopyingPrev, setIsCopyingPrev] = useState(false);

  const [activePeriod, setActivePeriod] = useState<CashflowPeriod>(initialPeriod);
  const [categories, setCategories] =
    useState<CashflowCategoryDTO[]>(initialCategories);
  const [monthlyEntries, setMonthlyEntries] =
    useState<CashflowEntryDTO[]>(initialMonthlyEntries);
  const [annualEntries, setAnnualEntries] =
    useState<CashflowEntryDTO[]>(initialAnnualEntries);

  // Live draft values per entry ID so typing feels instantaneous while auto-saving
  const [draftAmounts, setDraftAmounts] = useState<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    for (const entry of [...initialMonthlyEntries, ...initialAnnualEntries]) {
      map[entry.id] = entry.amount;
    }
    return map;
  });

  const [rowStates, setRowStates] = useState<Record<string, RowSaveState>>({});
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [actionErrorBanner, setActionErrorBanner] = useState<string | null>(null);

  // Expanded group state: start with income + any group holding non-zero entries
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    () => {
      const initial: Record<string, boolean> = {};
      const allEntries = [...initialMonthlyEntries, ...initialAnnualEntries];
      const categoriesWithValues = new Set(
        allEntries.filter((e) => !e.isDeleted && e.amount > 0).map((e) => e.categoryId),
      );
      for (const cat of initialCategories) {
        if (
          cat.groupKey === 'income' ||
          cat.groupKey === 'annual_income' ||
          categoriesWithValues.has(cat.id)
        ) {
          initial[cat.id] = true;
        }
      }
      return initial;
    },
  );

  // AddEntrySheet state
  const [addSheetState, setAddSheetState] = useState<{
    isOpen: boolean;
    period: CashflowPeriod;
    categoryId?: string;
  }>({ isOpen: false, period: initialPeriod });

  // Delete confirmation dialog + Undo toast state
  const [pendingDelete, setPendingDelete] = useState<{
    entry: CashflowEntryDTO;
    period: CashflowPeriod;
  } | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [undoToast, setUndoToast] = useState<UndoToastState | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [togglingCategoryId, setTogglingCategoryId] = useState<string | null>(
    null,
  );

  // Refs for debounced auto-save without stale versions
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
  const monthlyEntriesRef = useRef<CashflowEntryDTO[]>(monthlyEntries);
  const annualEntriesRef = useRef<CashflowEntryDTO[]>(annualEntries);

  useEffect(() => {
    draftAmountsRef.current = draftAmounts;
  }, [draftAmounts]);

  useEffect(() => {
    monthlyEntriesRef.current = monthlyEntries;
  }, [monthlyEntries]);

  useEffect(() => {
    annualEntriesRef.current = annualEntries;
  }, [annualEntries]);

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
    return (
      monthlyEntriesRef.current.find((e) => e.id === entryId) ??
      annualEntriesRef.current.find((e) => e.id === entryId) ??
      null
    );
  }, []);

  const replaceEntryInState = useCallback((updated: CashflowEntryDTO) => {
    const updater = (prev: CashflowEntryDTO[]) => {
      if (updated.isDeleted) {
        return prev.filter((item) => item.id !== updated.id);
      }
      return prev.map((item) => (item.id === updated.id ? updated : item));
    };

    if (updated.snapshotId !== null) {
      const next = updater(monthlyEntriesRef.current);
      monthlyEntriesRef.current = next;
      setMonthlyEntries(next);
    } else {
      const next = updater(annualEntriesRef.current);
      annualEntriesRef.current = next;
      setAnnualEntries(next);
    }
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
      if (prev[entryId]?.status === 'conflict' || prev[entryId]?.status === 'error') {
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

  function navigateToPeriod(
    nextPeriod: CashflowPeriod,
    nextYear: number,
    nextMonth: number,
  ) {
    const clampedYear = Math.min(2100, Math.max(2000, nextYear));
    const clampedMonth = Math.min(12, Math.max(1, nextMonth));
    startTransition(() => {
      router.push(
        `/cashflow?period=${nextPeriod}&year=${clampedYear}&month=${clampedMonth}`,
      );
    });
  }

  function handlePeriodTabChange(nextPeriod: CashflowPeriod) {
    setActivePeriod(nextPeriod);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('period', nextPeriod);
      url.searchParams.set('year', String(year));
      url.searchParams.set('month', String(month));
      window.history.replaceState(null, '', url.toString());
    }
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
    navigateToPeriod('monthly', nextYear, nextMonth);
  }

  function handleStepYear(delta: -1 | 1) {
    navigateToPeriod(activePeriod, year + delta, month);
  }

  function toggleGroup(categoryId: string) {
    setExpandedGroups((prev) => ({
      ...prev,
      [categoryId]: !prev[categoryId],
    }));
  }

  function openAddSheet(period: CashflowPeriod, categoryId?: string) {
    setAddSheetState({ isOpen: true, period, categoryId });
  }

  function handleEntryAdded(
    entry: CashflowEntryDTO,
    period: CashflowPeriod,
    categoryUnhidden: boolean,
  ) {
    setDraftAmounts((prev) => ({ ...prev, [entry.id]: entry.amount }));
    setExpandedGroups((prev) => ({ ...prev, [entry.categoryId]: true }));

    if (period === 'monthly') {
      const next = [...monthlyEntriesRef.current, entry];
      monthlyEntriesRef.current = next;
      setMonthlyEntries(next);
      setActivePeriod('monthly');
    } else {
      const next = [...annualEntriesRef.current, entry];
      annualEntriesRef.current = next;
      setAnnualEntries(next);
      setActivePeriod('annual');
    }

    if (categoryUnhidden) {
      setCategories((prev) =>
        prev.map((c) =>
          c.id === entry.categoryId ? { ...c, isHidden: false } : c,
        ),
      );
    }
  }

  async function handleConfirmDelete() {
    if (!pendingDelete || isDeleting) {
      return;
    }

    const { entry, period } = pendingDelete;
    const pendingTimer = debounceTimersRef.current.get(entry.id);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      debounceTimersRef.current.delete(entry.id);
    }
    queuedAmountsRef.current.delete(entry.id);
    deletingIdsRef.current.add(entry.id);

    setIsDeleting(true);
    setActionErrorBanner(null);

    try {
      const inFlight = inFlightSavePromisesRef.current.get(entry.id);
      if (inFlight) {
        await inFlight;
      }

      const latestEntry = findEntryById(entry.id);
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
        setUndoToast({ entry: result.entry, period });
        undoTimerRef.current = setTimeout(() => {
          setUndoToast(null);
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
      deletingIdsRef.current.delete(entry.id);
      setIsDeleting(false);
    }
  }

  async function handleUndoDelete() {
    if (!undoToast || isRestoring) {
      return;
    }

    setIsRestoring(true);
    setActionErrorBanner(null);

    try {
      const result = await restoreEntry({ id: undoToast.entry.id });
      if (result.ok && result.entry) {
        const restored = result.entry;
        setDraftAmounts((prev) => ({ ...prev, [restored.id]: restored.amount }));
        if (undoToast.period === 'monthly') {
          const next = [...monthlyEntriesRef.current, restored];
          monthlyEntriesRef.current = next;
          setMonthlyEntries(next);
        } else {
          const next = [...annualEntriesRef.current, restored];
          annualEntriesRef.current = next;
          setAnnualEntries(next);
        }
        setExpandedGroups((prev) => ({ ...prev, [restored.categoryId]: true }));
        setUndoToast(null);
      } else {
        setActionErrorBanner(result.error ?? 'Gagal mengurungkan penghapusan.');
      }
    } catch {
      setActionErrorBanner('Terjadi kesalahan jaringan saat memulihkan pos.');
    } finally {
      setIsRestoring(false);
    }
  }

  async function handleToggleHideCategory(
    categoryId: string,
    isHidden: boolean,
  ) {
    if (togglingCategoryId) {
      return;
    }

    setTogglingCategoryId(categoryId);
    setActionErrorBanner(null);

    try {
      const result = await toggleHideCategory({ categoryId, isHidden });
      if (result.ok) {
        setCategories((prev) =>
          prev.map((cat) =>
            cat.id === categoryId ? { ...cat, isHidden } : cat,
          ),
        );
        if (!isHidden) {
          setExpandedGroups((prev) => ({ ...prev, [categoryId]: true }));
        }
      } else {
        setActionErrorBanner(
          result.error ?? 'Gagal mengubah visibilitas kelompok.',
        );
      }
    } catch {
      setActionErrorBanner('Terjadi kesalahan jaringan.');
    } finally {
      setTogglingCategoryId(null);
    }
  }

  const activeSection =
    activePeriod === 'monthly' ? 'cashflow_monthly' : 'cashflow_annual';

  const periodCategories = useMemo(
    () => categories.filter((c) => c.section === activeSection),
    [categories, activeSection],
  );

  const visibleCategories = useMemo(
    () => periodCategories.filter((c) => !c.isHidden),
    [periodCategories],
  );

  const hiddenCategories = useMemo(
    () => periodCategories.filter((c) => c.isHidden),
    [periodCategories],
  );

  const activeEntries =
    activePeriod === 'monthly' ? monthlyEntries : annualEntries;

  const entriesByCategory = useMemo(() => {
    const map = new Map<string, CashflowEntryDTO[]>();
    for (const entry of activeEntries) {
      if (entry.isDeleted) {
        continue;
      }
      const list = map.get(entry.categoryId) ?? [];
      list.push(entry);
      map.set(entry.categoryId, list);
    }
    return map;
  }, [activeEntries]);

  const categoryTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const cat of periodCategories) {
      const list = entriesByCategory.get(cat.id) ?? [];
      const sum = list.reduce(
        (acc, item) => acc + (draftAmounts[item.id] ?? item.amount),
        0,
      );
      totals.set(cat.id, sum);
    }
    return totals;
  }, [periodCategories, entriesByCategory, draftAmounts]);

  const summary = useMemo(() => {
    let totalIncome = 0;
    let totalExpense = 0;
    let totalSavings = 0;
    let totalOutflow = 0;
    let plannedMonthlyExpense = 0;

    for (const cat of periodCategories) {
      const catTotal = categoryTotals.get(cat.id) ?? 0;
      if (cat.resumeBucket === 'income') {
        totalIncome += catTotal;
      } else {
        totalOutflow += catTotal;
        if (cat.resumeBucket === 'savings') {
          totalSavings += catTotal;
        } else {
          totalExpense += catTotal;
          plannedMonthlyExpense += catTotal;
        }
      }
    }

    const isEmpty =
      totalIncome === 0 && totalExpense === 0 && totalSavings === 0;

    return {
      totalIncome,
      totalExpense,
      totalSavings,
      totalOutflow,
      plannedMonthlyExpense,
      remaining: totalIncome - totalExpense - totalSavings,
      isEmpty,
    };
  }, [periodCategories, categoryTotals]);

  const selectedCategory = useMemo(
    () =>
      activePeriod === 'monthly' && selectedCategoryId
        ? (periodCategories.find((c) => c.id === selectedCategoryId) ?? null)
        : null,
    [activePeriod, periodCategories, selectedCategoryId],
  );

  const hasCopyablePrevMonth = useMemo(
    () =>
      previousMonthEntries.some(
        (e) => !e.isDeleted && !e.isOneTime && e.amount > 0,
      ),
    [previousMonthEntries],
  );

  async function handleAddPosInCategory(
    category: CashflowCategoryDTO,
    item: PosTemplateItem,
  ): Promise<CashflowEntryDTO | null> {
    const result = await upsertEntryWithVersion({
      categoryId: category.id,
      section: category.section,
      snapshotId,
      year,
      month,
      name: item.name,
      amount: 0,
      isMortgage: Boolean(item.isMortgage),
      isOneTime: Boolean(item.isOneTime),
    });

    if (!result.ok || !result.entry) {
      return null;
    }

    const created = result.entry;
    setMonthlyEntries((prev) => {
      const next = [...prev, created];
      monthlyEntriesRef.current = next;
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
      setUndoToast({ entry: result.entry, period: activePeriod });
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
      undoTimerRef.current = setTimeout(() => setUndoToast(null), 6000);
    } catch {
      setActionErrorBanner('Gagal menghapus pos. Periksa koneksi.');
    } finally {
      deletingIdsRef.current.delete(entry.id);
    }
  }

  async function handleCopyPreviousMonth(force = false) {
    if (isCopyingPrev || !hasCopyablePrevMonth) return;
    if (!force && !summary.isEmpty) {
      setConfirmCopyOverwrite(true);
      return;
    }

    setConfirmCopyOverwrite(false);
    setIsCopyingPrev(true);
    setActionErrorBanner(null);
    try {
      const res = await copyPreviousMonthSnapshot(year, month);
      if (!res.ok) {
        setActionErrorBanner(res.error ?? 'Gagal menyalin data bulan lalu.');
        return;
      }
      router.refresh();
    } catch {
      setActionErrorBanner('Gagal menyalin data bulan lalu.');
    } finally {
      setIsCopyingPrev(false);
    }
  }

  const spendingPace = useMemo(() => {
    if (activePeriod !== 'monthly' || summary.plannedMonthlyExpense <= 0) {
      return null;
    }
    const daysInMonth = new Date(year, month, 0).getDate();
    const jakartaToday = getJakartaYearMonth();
    const isCurrentMonth =
      jakartaToday.year === year && jakartaToday.month === month;
    const isFutureMonth =
      year > jakartaToday.year ||
      (year === jakartaToday.year && month > jakartaToday.month);

    let elapsedDays = daysInMonth;
    if (isFutureMonth) {
      elapsedDays = 0;
    } else if (isCurrentMonth) {
      const jakartaDay = Number.parseInt(
        new Intl.DateTimeFormat('en-US', {
          timeZone: 'Asia/Jakarta',
          day: 'numeric',
        }).format(new Date()),
        10,
      );
      elapsedDays = Number.isFinite(jakartaDay)
        ? Math.min(daysInMonth, Math.max(1, jakartaDay))
        : 1;
    }

    const spendPct = Math.round(
      (actualMonthlyExpenseTotal / summary.plannedMonthlyExpense) * 100,
    );
    const timePct = Math.round((elapsedDays / daysInMonth) * 100);
    return {
      spendPct,
      barWidthPct: Math.min(100, Math.max(0, spendPct)),
      daysRemaining: Math.max(0, daysInMonth - elapsedDays),
      isOverPace: spendPct > 100 || spendPct > timePct + 10,
    };
  }, [activePeriod, actualMonthlyExpenseTotal, month, summary.plannedMonthlyExpense, year]);

  const yearOptions = useMemo(() => {
    const base = new Set<number>();
    for (let y = year - 2; y <= year + 2; y += 1) {
      if (y >= 2000 && y <= 2100) {
        base.add(y);
      }
    }
    return Array.from(base).sort((a, b) => a - b);
  }, [year]);

  const headerAction = (
    <button
      type="button"
      onClick={() => openAddSheet(activePeriod)}
      className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-control)] bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] active:bg-[#172554]"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
      >
        <path d="M10 4.5v11M4.5 10h11" />
      </svg>
      <span>Tambah Pos</span>
    </button>
  );

  return (
    <AppShell
      title="Budget & Transaksi"
      subtitle={householdName}
      headerAction={activeMainTab === 'budget' ? headerAction : undefined}
    >
      <div className="space-y-4">
        {transactionsData && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Sub-menu Budget dan Transaksi"
              className="inline-flex rounded-xl border border-border bg-surface p-1 shadow-xs"
            >
              {(
                [
                  { id: 'budget', label: 'Budget Bulanan' },
                  { id: 'riwayat', label: 'Riwayat Transaksi' },
                ] as const
              ).map((t) => {
                const active = activeMainTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveMainTab(t.id)}
                    className={[
                      'min-h-[38px] rounded-lg px-4 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-accent text-white shadow-xs'
                        : 'text-text-secondary hover:text-text-primary',
                    ].join(' ')}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-surface px-1.5 py-1 shadow-xs">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                disabled={isNavigating}
                aria-label="Bulan sebelumnya"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary disabled:opacity-40"
              >
                ‹
              </button>
              <span className="min-w-[116px] text-center text-xs font-bold text-text-primary">
                {formatIndonesianMonthYear(year, month)}
              </span>
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                disabled={isNavigating}
                aria-label="Bulan berikutnya"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary disabled:opacity-40"
              >
                ›
              </button>
            </div>
          </div>
        )}

        {activeMainTab === 'riwayat' && transactionsData ? (
          <TransactionsHistoryView
            key={filterUncategorizedHistory ? 'riwayat-uncat' : 'riwayat-all'}
            embedded
            householdName={householdName}
            wallets={transactionsData.wallets}
            transactions={transactionsData.transactions}
            cashflowCategories={categories}
            cashflowEntries={monthlyEntries}
            initialUncategorizedOnly={filterUncategorizedHistory}
          />
        ) : transactionsData && !selectedCategoryId && !showFullCashflow ? (
          <div className="space-y-3">
            {uncategorizedExpense.count > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/90 px-4 py-3.5">
                <div className="min-w-0">
                  <p className="font-display text-sm font-bold text-amber-950">
                    Belum Masuk Pos Budget ({uncategorizedExpense.count} transaksi)
                  </p>
                  <p className="mt-0.5 text-xs text-amber-800 tabular-nums">
                    Total Rp {formatRupiah(uncategorizedExpense.total)} tercatat di dompet, tapi belum dipetakan ke pos budget.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFilterUncategorizedHistory(true);
                    setActiveMainTab('riwayat');
                  }}
                  className="inline-flex min-h-[38px] shrink-0 items-center rounded-full bg-amber-900 px-4 text-xs font-semibold text-white transition-colors hover:bg-amber-950"
                >
                  Atur Pos →
                </button>
              </div>
            )}
            <div className="divide-y divide-border/80 overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
              {periodCategories
                .filter((cat) => !cat.isHidden)
                .map((cat) => {
                  const catEntries = entriesByCategory.get(cat.id) ?? [];
                  const planned = categoryTotals.get(cat.id) ?? 0;
                  const isIncomeCat = cat.resumeBucket === 'income';
                  const spent = isIncomeCat
                    ? 0
                    : (actualExpenseByCategory[cat.id] ?? 0);
                  const remaining = planned - spent;
                  const isOver = !isIncomeCat && spent > planned;
                  const pct = isIncomeCat
                    ? planned > 0
                      ? 100
                      : 0
                    : planned > 0
                      ? Math.min(100, Math.round((spent / planned) * 100))
                      : spent > 0
                        ? 100
                        : 0;
                  const barTone = isOver
                    ? 'bg-status-danger'
                    : pct >= 85
                      ? 'bg-status-warn'
                      : 'bg-accent';
                  const emojiMap: Record<string, string> = {
                    income: '💰',
                    household: '🏠',
                    lifestyle: '☕',
                    savings: '📈',
                    debt_installment: '⚡',
                    insurance: '🛡️',
                    social: '🤝',
                  };
                  const emoji = emojiMap[cat.resumeBucket] ?? '📌';

                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategoryId(cat.id)}
                      className="block w-full p-5 text-left transition-colors hover:bg-canvas/50"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas text-lg"
                          >
                            {emoji}
                          </span>
                          <div className="min-w-0">
                            <h2 className="truncate font-display text-sm font-bold text-text-primary">
                              {cat.groupLabel}
                            </h2>
                            <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                              {isIncomeCat
                                ? `Rencana Rp ${formatRupiah(planned)} • ${catEntries.length} pos`
                                : `Terpakai Rp ${formatRupiah(spent)} dari Rp ${formatRupiah(planned)}`}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 text-right tabular-nums">
                          <p
                            className={[
                              'font-display text-sm font-extrabold',
                              isOver
                                ? 'text-status-danger'
                                : 'text-text-primary',
                            ].join(' ')}
                          >
                            Rp {formatRupiah(isIncomeCat ? planned : Math.abs(remaining))}
                          </p>
                          <p
                            className={[
                              'mt-0.5 text-[11px]',
                              isOver
                                ? 'font-semibold text-status-danger'
                                : 'text-text-secondary',
                            ].join(' ')}
                          >
                            {isIncomeCat
                              ? 'Pemasukan'
                              : isOver
                                ? 'Melebihi budget'
                                : 'Sisa'}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className={`h-full rounded-full transition-all ${barTone}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs text-text-secondary">
                Tip: Klik kategori mana saja di atas untuk melihat pos atau
                mengubah budget.
              </p>
              <button
                type="button"
                onClick={() => setShowFullCashflow(true)}
                className="text-xs font-semibold text-accent hover:underline"
              >
                Lihat ringkasan &amp; tahunan ↓
              </button>
            </div>
          </div>
        ) : (
          <>
        {transactionsData && showFullCashflow && !selectedCategoryId && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setShowFullCashflow(false)}
              className="text-xs font-semibold text-accent hover:underline"
            >
              Kembali ke tampilan ringkas ↑
            </button>
          </div>
        )}
        {fromCheckUp && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-card)] border border-accent/30 bg-[#EFF6FF] px-3.5 py-2.5 text-xs">
            <span className="font-semibold text-accent">
              Sedang memperbaiki rasio Check Up
            </span>
            <Link
              href={`/check-up?year=${year}&month=${month}`}
              className="inline-flex min-h-[44px] items-center font-bold text-accent underline underline-offset-2"
            >
              Lihat perubahan skor Check Up kamu
            </Link>
          </div>
        )}

        {activePeriod === 'monthly' &&
          !dismissedTemplate &&
          monthlyEstimateRange &&
          monthlyEstimateRange !== 'skipped' &&
          monthlyEntries.every((entry) => entry.amount === 0) && (() => {
            const template = ESTIMATE_TEMPLATES[monthlyEstimateRange];
            async function handleApplyTemplate() {
              if (isApplyingTemplate) return;
              setIsApplyingTemplate(true);
              try {
                const catById = new Map(categories.map((c) => [c.id, c]));
                const incomeEntry = monthlyEntries.find(
                  (e) => catById.get(e.categoryId)?.resumeBucket === 'income',
                );
                const needsEntry = monthlyEntries.find((e) => {
                  const bucket = catById.get(e.categoryId)?.resumeBucket;
                  return bucket === 'household' || bucket === 'lifestyle';
                });
                const savingsEntry = monthlyEntries.find(
                  (e) => catById.get(e.categoryId)?.resumeBucket === 'savings',
                );

                const updates: Array<{
                  entry: CashflowEntryDTO;
                  amount: number;
                }> = [];
                if (incomeEntry) {
                  updates.push({ entry: incomeEntry, amount: template.income });
                }
                if (needsEntry) {
                  updates.push({ entry: needsEntry, amount: template.needs });
                }
                if (savingsEntry) {
                  updates.push({
                    entry: savingsEntry,
                    amount: template.savings,
                  });
                }

                for (const item of updates) {
                  const res = await upsertEntryWithVersion({
                    id: item.entry.id,
                    amount: item.amount,
                    expectedVersion: item.entry.version,
                  });
                  if (res.ok && res.entry) {
                    replaceEntryInState(res.entry);
                  }
                }
                setDismissedTemplate(true);
                router.refresh();
              } finally {
                setIsApplyingTemplate(false);
              }
            }

            return (
              <div className="rounded-[var(--radius-card)] border border-accent/25 bg-[#EFF6FF]/70 p-4 text-xs">
                <p className="font-bold text-text-primary">
                  Isi template budget awal ({template.label})?
                </p>
                <p className="mt-1 leading-relaxed text-text-secondary">
                  Berdasarkan estimasi onboarding kamu, kita bisa isikan pos
                  Pemasukan, Kebutuhan Pokok, dan Tabungan secara otomatis. Tetap
                  bisa diedit kapan saja.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isApplyingTemplate}
                    onClick={() => void handleApplyTemplate()}
                    className="inline-flex min-h-[40px] items-center rounded-[var(--radius-control)] bg-accent px-3.5 font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
                  >
                    {isApplyingTemplate ? 'Mengisi template...' : 'Pakai Template'}
                  </button>
                  <button
                    type="button"
                    disabled={isApplyingTemplate}
                    onClick={() => setDismissedTemplate(true)}
                    className="inline-flex min-h-[40px] items-center rounded-[var(--radius-control)] border border-border bg-surface px-3.5 font-semibold text-text-secondary"
                  >
                    Isi manual aja
                  </button>
                </div>
              </div>
            );
          })()}

        {/* Period Tabs: Bulanan / Tahunan */}
        <div
          role="tablist"
          aria-label="Periode cashflow"
          className="grid grid-cols-2 gap-1.5 rounded-[var(--radius-card)] border border-border bg-surface p-1.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activePeriod === 'monthly'}
            onClick={() => handlePeriodTabChange('monthly')}
            className={[
              'min-h-[44px] rounded-[var(--radius-control)] px-3 text-sm font-semibold transition-colors',
              activePeriod === 'monthly'
                ? 'bg-accent text-white'
                : 'text-text-secondary hover:bg-canvas hover:text-text-primary',
            ].join(' ')}
          >
            Bulanan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePeriod === 'annual'}
            onClick={() => handlePeriodTabChange('annual')}
            className={[
              'min-h-[44px] rounded-[var(--radius-control)] px-3 text-sm font-semibold transition-colors',
              activePeriod === 'annual'
                ? 'bg-accent text-white'
                : 'text-text-secondary hover:bg-canvas hover:text-text-primary',
            ].join(' ')}
          >
            Tahunan
          </button>
        </div>

        {/* Month / Year Selector */}
        <section
          aria-label={
            activePeriod === 'monthly' ? 'Pilih bulan dan tahun' : 'Pilih tahun'
          }
          className="rounded-[var(--radius-card)] border border-border bg-surface p-2"
        >
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                activePeriod === 'monthly'
                  ? handleStepMonth(-1)
                  : handleStepYear(-1)
              }
              disabled={isNavigating || (year <= 2000 && (activePeriod === 'annual' || month <= 1))}
              aria-label={
                activePeriod === 'monthly'
                  ? 'Bulan sebelumnya'
                  : 'Tahun sebelumnya'
              }
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-primary transition-colors hover:border-accent/40 disabled:opacity-40"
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

            {activePeriod === 'monthly' ? (
              <div className="flex min-w-0 flex-1 items-center justify-center gap-1.5">
                <label htmlFor="cashflow-month-select" className="sr-only">
                  Bulan
                </label>
                <select
                  id="cashflow-month-select"
                  value={month}
                  disabled={isNavigating}
                  onChange={(event) =>
                    navigateToPeriod(
                      'monthly',
                      year,
                      Number.parseInt(event.target.value, 10),
                    )
                  }
                  className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-canvas px-2.5 text-sm font-semibold text-text-primary focus:border-accent focus:outline-none disabled:opacity-60"
                >
                  {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                    <option key={m} value={m}>
                      {getIndonesianMonthName(m)}
                    </option>
                  ))}
                </select>

                <label htmlFor="cashflow-year-select" className="sr-only">
                  Tahun
                </label>
                <select
                  id="cashflow-year-select"
                  value={year}
                  disabled={isNavigating}
                  onChange={(event) =>
                    navigateToPeriod(
                      'monthly',
                      Number.parseInt(event.target.value, 10),
                      month,
                    )
                  }
                  className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-canvas px-2.5 text-sm font-semibold text-text-primary tabular-nums focus:border-accent focus:outline-none disabled:opacity-60"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex min-w-0 flex-1 items-center justify-center">
                <label htmlFor="cashflow-annual-year-select" className="sr-only">
                  Tahun
                </label>
                <select
                  id="cashflow-annual-year-select"
                  value={year}
                  disabled={isNavigating}
                  onChange={(event) =>
                    navigateToPeriod(
                      'annual',
                      Number.parseInt(event.target.value, 10),
                      month,
                    )
                  }
                  className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-canvas px-4 text-sm font-semibold text-text-primary tabular-nums focus:border-accent focus:outline-none disabled:opacity-60"
                >
                  {yearOptions.map((y) => (
                    <option key={y} value={y}>
                      Tahun {y}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={() =>
                activePeriod === 'monthly'
                  ? handleStepMonth(1)
                  : handleStepYear(1)
              }
              disabled={isNavigating || (year >= 2100 && (activePeriod === 'annual' || month >= 12))}
              aria-label={
                activePeriod === 'monthly'
                  ? 'Bulan berikutnya'
                  : 'Tahun berikutnya'
              }
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-primary transition-colors hover:border-accent/40 disabled:opacity-40"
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
                <path d="M7.5 5 12.5 10l-5 5" />
              </svg>
            </button>
          </div>

          {isNavigating && (
            <p
              aria-live="polite"
              className="mt-1.5 pb-1 text-center text-xs font-medium text-accent"
            >
              Memuat data periode...
            </p>
          )}
        </section>

        {/* Conflict & Error Banners */}
        {conflictBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-[var(--radius-card)] border border-status-warn/40 bg-[#FEF3C7] px-3.5 py-3 text-xs text-[#92400E]"
          >
            <p className="leading-relaxed font-medium">{conflictBanner}</p>
            <button
              type="button"
              onClick={() => setConflictBanner(null)}
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 font-semibold underline underline-offset-2"
            >
              Tutup
            </button>
          </div>
        )}

        {actionErrorBanner && (
          <div
            role="alert"
            className="flex items-start justify-between gap-3 rounded-[var(--radius-card)] border border-status-danger/40 bg-[#FEF2F2] px-3.5 py-3 text-xs text-[#991B1B]"
          >
            <p className="leading-relaxed font-medium">{actionErrorBanner}</p>
            <button
              type="button"
              onClick={() => setActionErrorBanner(null)}
              className="min-h-[44px] shrink-0 rounded-[var(--radius-control)] px-2.5 font-semibold underline underline-offset-2"
            >
              Tutup
            </button>
          </div>
        )}

        {selectedCategory ? (
          <CashflowCategoryDetail
            category={selectedCategory}
            periodLabel={formatIndonesianMonthYear(year, month)}
            entries={(entriesByCategory.get(selectedCategory.id) ?? []).map(
              (entry) => ({
                ...entry,
                amount: draftAmounts[entry.id] ?? entry.amount,
              }),
            )}
            previousMonthEntries={previousMonthEntries}
            historicalNames={
              historicalNamesByCategory[selectedCategory.id] ?? []
            }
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
          />
        ) : (
          <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
            <div className="space-y-4 lg:col-span-5">
        {/* Navy Hero Card: Sisa Cashflow + Segmented Allocation Bar */}
        <section
          aria-label="Ringkasan cashflow"
          className="rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-5 text-white shadow-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-white/75">
              {activePeriod === 'monthly'
                ? `Sisa bulan ini (${formatIndonesianMonthYear(year, month)})`
                : `Sisa tahun ini (${year})`}
            </span>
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
                  summary.isEmpty
                    ? 'border border-white/25 bg-white/10 text-white/90'
                    : summary.remaining >= 0
                      ? 'bg-[#7EE2B8]/20 text-[#7EE2B8]'
                      : 'bg-[#FF9D8A]/20 text-[#FF9D8A]',
                ].join(' ')}
              >
                {summary.isEmpty
                  ? 'Belum diisi'
                  : summary.remaining >= 0
                    ? 'Surplus'
                    : 'Defisit'}
              </span>
            </div>
          </div>

          <p
            className={[
              'mt-1.5 text-[34px] leading-none font-extrabold tracking-tight tabular-nums sm:text-[42px]',
              summary.isEmpty
                ? 'text-white'
                : summary.remaining >= 0
                  ? 'text-[#7EE2B8]'
                  : 'text-[#FF9D8A]',
            ].join(' ')}
          >
            {privacyMasked ? 'Rp •••••' : formatSignedRupiah(summary.remaining)}
          </p>

          <p className="mt-1.5 text-xs text-white/75 tabular-nums">
            dari pemasukan{' '}
            {privacyMasked
              ? 'Rp •••••'
              : `Rp ${formatRupiah(summary.totalIncome)}`}
          </p>

          {activePeriod === 'monthly' && summary.totalIncome > 0 && (() => {
            const debtTotal = periodCategories
              .filter((c) => c.groupKey === 'debt_installment')
              .reduce((s, c) => s + (categoryTotals.get(c.id) ?? 0), 0);
            const nonDebtExpense = Math.max(0, summary.totalExpense - debtTotal);
            const remainingPositive = Math.max(0, summary.remaining);

            const rumahPct = Math.round(
              (nonDebtExpense / summary.totalIncome) * 100,
            );
            const cicilanPct = Math.round(
              (debtTotal / summary.totalIncome) * 100,
            );
            const nabungPct = Math.round(
              (summary.totalSavings / summary.totalIncome) * 100,
            );
            const sisaPct = Math.round(
              (remainingPositive / summary.totalIncome) * 100,
            );

            return (
              <div className="mt-4">
                <div
                  aria-hidden="true"
                  className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-white/15"
                >
                  {nonDebtExpense > 0 && (
                    <div
                      style={{
                        width: `${(nonDebtExpense / summary.totalIncome) * 100}%`,
                        backgroundColor: '#9AA8EE',
                      }}
                    />
                  )}
                  {debtTotal > 0 && (
                    <div
                      style={{
                        width: `${(debtTotal / summary.totalIncome) * 100}%`,
                        backgroundColor: '#FF9D8A',
                      }}
                    />
                  )}
                  {summary.totalSavings > 0 && (
                    <div
                      style={{
                        width: `${(summary.totalSavings / summary.totalIncome) * 100}%`,
                        backgroundColor: '#4A63D8',
                      }}
                    />
                  )}
                  {remainingPositive > 0 && (
                    <div
                      style={{
                        width: `${(remainingPositive / summary.totalIncome) * 100}%`,
                        backgroundColor: '#3FBF8F',
                      }}
                    />
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-white/90 tabular-nums">
                  {rumahPct > 0 && <span>Pengeluaran {rumahPct}%</span>}
                  {cicilanPct > 0 && <span>Cicilan {cicilanPct}%</span>}
                  {nabungPct > 0 && <span>Nabung {nabungPct}%</span>}
                  {sisaPct > 0 && <span>Sisa {sisaPct}%</span>}
                </div>
              </div>
            );
          })()}

          <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-white/15 pt-3">
            <div>
              <dt className="text-xs text-white/85">Pemasukan</dt>
              <dd className="mt-0.5 text-xs font-bold text-white tabular-nums sm:text-sm">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalIncome)}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-white/85">Pengeluaran</dt>
              <dd className="mt-0.5 text-xs font-bold text-white tabular-nums sm:text-sm">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalExpense)}`}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-white/85">Tabungan</dt>
              <dd className="mt-0.5 text-xs font-bold text-white tabular-nums sm:text-sm">
                {privacyMasked
                  ? 'Rp •••••'
                  : `Rp ${formatRupiah(summary.totalSavings)}`}
              </dd>
            </div>
          </dl>

          {activePeriod === 'monthly' &&
            summary.totalIncome > 0 &&
            summary.totalExpense === 0 && (() => {
              const householdCat = periodCategories.find(
                (c) => c.groupKey === 'household',
              );
              if (!householdCat) return null;
              return (
                <button
                  type="button"
                  onClick={() => setSelectedCategoryId(householdCat.id)}
                  className="mt-3 inline-flex min-h-[40px] w-full items-center justify-center rounded-full bg-[#7EE2B8] px-4 text-xs font-bold text-[#16205A] transition-colors hover:bg-[#6ad4a7]"
                >
                  Lanjut isi pengeluaran pokok
                </button>
              );
            })()}

          {spendingPace && (
            <div className="mt-3 border-t border-white/15 pt-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-white/90">
                  Laju pengeluaran bulan ini
                </span>
                <span
                  className={[
                    'font-semibold tabular-nums',
                    spendingPace.isOverPace
                      ? 'text-[#FF9D8A]'
                      : 'text-[#7EE2B8]',
                  ].join(' ')}
                >
                  {spendingPace.spendPct}% terpakai · sisa {spendingPace.daysRemaining} hari
                </span>
              </div>
              <div
                aria-hidden="true"
                className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-white/15"
              >
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${spendingPace.barWidthPct}%`,
                    backgroundColor: spendingPace.isOverPace
                      ? '#FF9D8A'
                      : '#7EE2B8',
                  }}
                />
              </div>
              <p className="mt-1.5 text-xs text-white/85 tabular-nums">
                Realisasi Rp {formatRupiah(actualMonthlyExpenseTotal)} dari rencana Rp{' '}
                {formatRupiah(summary.plannedMonthlyExpense)}
              </p>
            </div>
          )}

          {summary.totalIncome === 0 && summary.totalOutflow === 0 && (
            <p className="mt-3 text-xs leading-relaxed text-white/75">
              Tap kategori di bawah untuk mulai mengisi pos bulanan kamu.
            </p>
          )}
        </section>
            </div>

            <div className="space-y-4 lg:col-span-7">

        {/* Visible Category Accordions */}
        {visibleCategories.length === 0 ? (
          <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5 text-center">
            <p className="text-sm font-semibold text-text-primary">
              Semua kelompok sedang disembunyikan
            </p>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              Tampilkan kembali salah satu kelompok tersembunyi di bawah untuk
              mulai mengisi cashflow.
            </p>
          </section>
        ) : (
          <div
            className={
              activePeriod === 'monthly'
                ? 'overflow-hidden rounded-[20px] border border-border bg-surface divide-y divide-border'
                : 'space-y-3'
            }
          >
            {visibleCategories.map((category) => {
              const isExpanded = Boolean(expandedGroups[category.id]);
              const catEntries = entriesByCategory.get(category.id) ?? [];
              const subtotal = categoryTotals.get(category.id) ?? 0;
              const pctOfIncome =
                summary.totalIncome > 0
                  ? Math.round((subtotal / summary.totalIncome) * 100)
                  : null;
              const barColor = getCashflowBarColor(category.groupKey, subtotal);

              if (activePeriod === 'monthly') {
                return (
                  <section
                    key={category.id}
                    aria-labelledby={`group-heading-${category.id}`}
                  >
                    <div className="flex items-center gap-1 pr-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCategoryId(category.id)}
                        className="flex min-h-[64px] min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas/70"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="h-8 w-1 shrink-0 rounded-full"
                            style={{ backgroundColor: barColor }}
                          />
                          <div className="min-w-0">
                            <h2
                              id={`group-heading-${category.id}`}
                              className="truncate text-sm font-bold text-text-primary"
                            >
                              {category.groupLabel}
                            </h2>
                            <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                              {subtotal === 0
                                ? 'Belum diisi'
                                : pctOfIncome !== null &&
                                    category.groupKey !== 'income'
                                  ? `${pctOfIncome}% dari pemasukan`
                                  : `${catEntries.length} pos`}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2 text-right">
                          <p className="text-sm font-bold text-text-primary tabular-nums">
                            {privacyMasked
                              ? 'Rp •••••'
                              : subtotal === 0
                                ? 'Isi'
                                : `Rp ${formatRupiah(subtotal)}`}
                          </p>
                          <span aria-hidden="true" className="text-text-secondary">
                            ›
                          </span>
                        </div>
                      </button>

                      <button
                        type="button"
                        aria-label={`Sembunyikan kelompok ${category.groupLabel}`}
                        disabled={togglingCategoryId === category.id}
                        onClick={() =>
                          handleToggleHideCategory(category.id, true)
                        }
                        className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary disabled:opacity-40"
                        title="Sembunyikan kelompok"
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
                          <path d="M3 10s2.8-5 7-5 7 5 7 5-2.8 5-7 5-7-5-7-5z" />
                          <circle cx="10" cy="10" r="2" />
                        </svg>
                      </button>
                    </div>
                  </section>
                );
              }

              return (
                <section
                  key={category.id}
                  aria-labelledby={`group-heading-${category.id}`}
                  className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface"
                >
                  <div className="flex items-center gap-1 pr-2">
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      onClick={() => toggleGroup(category.id)}
                      className="flex min-h-[56px] min-w-0 flex-1 items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-canvas/70"
                    >
                      <div className="min-w-0">
                        <h2
                          id={`group-heading-${category.id}`}
                          className="truncate text-sm font-semibold text-text-primary"
                        >
                          {category.groupLabel}
                        </h2>
                        <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                          {catEntries.length} pos
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-bold text-text-primary tabular-nums">
                          Rp {formatRupiah(subtotal)}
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
                          <path d="M5 7.5 10 12.5l5-5" />
                        </svg>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={togglingCategoryId === category.id}
                      onClick={() =>
                        handleToggleHideCategory(category.id, true)
                      }
                      aria-label={`Sembunyikan kelompok ${category.groupLabel}`}
                      title="Sembunyikan kelompok"
                      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary disabled:opacity-40"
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
                        <path d="M3 3l14 14" />
                        <path d="M8.5 8.6a2.2 2.2 0 0 0 2.9 2.9" />
                        <path d="M6.2 6.3C4.4 7.4 3.2 9 2.7 10c1 2.2 3.8 5 7.3 5 1.4 0 2.7-.4 3.8-1.1" />
                        <path d="M10 5c3.5 0 6.3 2.8 7.3 5-.4.8-1 1.7-1.9 2.5" />
                      </svg>
                    </button>
                  </div>

                  {isExpanded && (
                    <div className="border-t border-border px-4 py-3">
                      {catEntries.length === 0 ? (
                        <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas px-3 py-4 text-center">
                          <p className="text-xs text-text-secondary">
                            Belum ada pos di kelompok ini.
                          </p>
                        </div>
                      ) : (
                        <ul className="divide-y divide-border">
                          {catEntries.map((entry) => {
                            const draft =
                              draftAmounts[entry.id] ?? entry.amount;
                            const rowState = rowStates[entry.id] ?? {
                              status: 'idle',
                            };

                            return (
                              <li
                                key={entry.id}
                                className="py-3 first:pt-0 last:pb-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 items-center gap-2">
                                    <label
                                      htmlFor={`entry-amount-${entry.id}`}
                                      className="truncate text-sm font-medium text-text-primary"
                                    >
                                      {entry.name}
                                    </label>
                                    {entry.isMortgage && (
                                      <span className="shrink-0 rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-2 py-0.5 text-[11px] font-semibold text-[#1E40AF]">
                                        KPR
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 items-center gap-1">
                                    {rowState.status === 'saving' && (
                                      <span
                                        aria-live="polite"
                                        className="text-[11px] font-medium text-text-secondary"
                                      >
                                        Menyimpan...
                                      </span>
                                    )}
                                    {rowState.status === 'saved' && (
                                      <span
                                        aria-live="polite"
                                        className="text-[11px] font-semibold text-[#065F46]"
                                      >
                                        Tersimpan
                                      </span>
                                    )}
                                    {rowState.status === 'conflict' && (
                                      <span
                                        role="status"
                                        className="text-[11px] font-semibold text-[#92400E]"
                                      >
                                        {rowState.message}
                                      </span>
                                    )}
                                    {rowState.status === 'error' && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          void persistEntryAmount(
                                            entry.id,
                                            draft,
                                          )
                                        }
                                        className="min-h-[44px] px-2 text-[11px] font-semibold text-[#991B1B] underline"
                                      >
                                        Coba lagi
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPendingDelete({
                                          entry,
                                          period: activePeriod,
                                        })
                                      }
                                      aria-label={`Hapus pos ${entry.name}`}
                                      title="Hapus pos"
                                      className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors hover:bg-[#FEF2F2] hover:text-status-danger"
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
                                        <path d="M4.5 6h11" />
                                        <path d="M8 6V4.5a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1V6" />
                                        <path d="M6.5 6v9.5a1 1 0 0 0 1 1h5a1 1 0 0 0 1-1V6" />
                                      </svg>
                                    </button>
                                  </div>
                                </div>

                                <div className="mt-1.5">
                                  <RupiahInput
                                    id={`entry-amount-${entry.id}`}
                                    value={draft}
                                    onChange={(nextVal) =>
                                      handleAmountChange(entry.id, nextVal)
                                    }
                                    onBlur={() => handleAmountBlur(entry.id)}
                                  />
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      )}

                      <div className="mt-3 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            openAddSheet(activePeriod, category.id)
                          }
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-dashed border-border bg-canvas px-3 text-xs font-semibold text-accent transition-colors hover:border-accent/50 hover:bg-surface"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 20 20"
                            fill="none"
                            className="h-3.5 w-3.5"
                            stroke="currentColor"
                            strokeWidth={2}
                            strokeLinecap="round"
                          >
                            <path d="M10 4.5v11M4.5 10h11" />
                          </svg>
                          <span>Tambah pos di {category.groupLabel}</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}

        {activePeriod === 'monthly' && (
          <div className="space-y-3">
            {confirmCopyOverwrite && (
              <div className="rounded-[var(--radius-card)] border border-status-warn/40 bg-[#FFFBEB] p-3.5 text-xs">
                <p className="font-semibold text-[#92400E]">
                  Bulan ini sudah ada isinya. Yakin mau salin &amp; timpa dari
                  bulan lalu?
                </p>
                <div className="mt-2.5 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopyPreviousMonth(true)}
                    className="inline-flex min-h-[40px] items-center rounded-full bg-accent px-4 font-semibold text-white"
                  >
                    Ya, Salin
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmCopyOverwrite(false)}
                    className="inline-flex min-h-[40px] items-center rounded-full border border-border bg-surface px-4 font-semibold text-text-secondary"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!hasCopyablePrevMonth || isCopyingPrev}
              onClick={() => void handleCopyPreviousMonth(false)}
              className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full bg-accent px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E338C] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isCopyingPrev ? 'Menyalin...' : 'Salin dari bulan lalu'}
            </button>
          </div>
        )}
            </div>
          </div>
        )}

        {/* Hidden Categories Section */}
        {hiddenCategories.length > 0 && (
          <section
            aria-label="Kelompok tersembunyi"
            className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
          >
            <h2 className="text-xs font-semibold text-text-secondary">
              Kelompok tersembunyi ({hiddenCategories.length})
            </h2>
            <ul className="mt-2.5 space-y-2">
              {hiddenCategories.map((cat) => (
                <li
                  key={cat.id}
                  className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-1.5"
                >
                  <span className="truncate text-xs font-medium text-text-primary">
                    {cat.groupLabel}
                  </span>
                  <button
                    type="button"
                    disabled={togglingCategoryId === cat.id}
                    onClick={() => handleToggleHideCategory(cat.id, false)}
                    className="inline-flex min-h-[44px] shrink-0 items-center rounded-[var(--radius-control)] px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-surface disabled:opacity-50"
                  >
                    Tampilkan
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
          </>
        )}
      </div>

      {/* Add Entry Bottom Sheet */}
      <AddEntrySheet
        isOpen={addSheetState.isOpen}
        onClose={() => setAddSheetState((prev) => ({ ...prev, isOpen: false }))}
        initialPeriod={addSheetState.period}
        initialCategoryId={addSheetState.categoryId}
        categories={categories}
        monthlyEntries={monthlyEntries}
        annualEntries={annualEntries}
        snapshotId={snapshotId}
        year={year}
        month={month}
        onEntryAdded={handleEntryAdded}
      />

      {/* Delete Confirmation Dialog */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-entry-dialog-title"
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
          <div className="relative z-10 w-full max-w-sm rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[0_8px_24px_rgba(15,23,42,0.14)]">
            <h2
              id="delete-entry-dialog-title"
              className="text-base font-bold text-text-primary"
            >
              Hapus pos ini?
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-text-secondary">
              Pos{' '}
              <span className="font-semibold text-text-primary">
                {pendingDelete.entry.name}
              </span>{' '}
              (Rp{' '}
              {formatRupiah(
                draftAmounts[pendingDelete.entry.id] ??
                  pendingDelete.entry.amount,
              )}
              ) akan dihapus dari daftar.
            </p>
            <div className="mt-5 flex items-center gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setPendingDelete(null)}
                className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-status-danger px-4 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C] disabled:opacity-60"
              >
                {isDeleting ? 'Menghapus...' : 'Hapus'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Undo Toast */}
      {undoToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 px-4"
        >
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 rounded-[var(--radius-card)] border border-text-primary bg-text-primary px-4 py-2.5 text-white shadow-[0_6px_20px_rgba(15,23,42,0.18)]">
            <p className="min-w-0 truncate text-xs font-medium">
              Pos &quot;{undoToast.entry.name}&quot; dihapus.
            </p>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                disabled={isRestoring}
                onClick={() => void handleUndoDelete()}
                className="min-h-[44px] rounded-[var(--radius-control)] px-2.5 text-xs font-bold text-[#93C5FD] transition-colors hover:bg-white/10 disabled:opacity-60"
              >
                {isRestoring ? 'Memulihkan...' : 'Urungkan'}
              </button>
              <button
                type="button"
                onClick={() => setUndoToast(null)}
                aria-label="Tutup pemberitahuan"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] text-white/80 transition-colors hover:bg-white/10 hover:text-white"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                >
                  <path d="M5 5l10 10M15 5L5 15" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
