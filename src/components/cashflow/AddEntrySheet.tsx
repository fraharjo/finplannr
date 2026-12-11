'use client';

import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import { upsertEntryWithVersion } from '@/lib/actions/entries';
import {
  cleanEntryName,
  getQuickSuggestionsForCategory,
  hasDuplicateActiveEntryName,
  isMortgageCapableGroup,
  type CashflowCategoryDTO,
  type CashflowEntryDTO,
  type CashflowPeriod,
} from '@/lib/actions/entries-rules';

export interface AddEntrySheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialPeriod: CashflowPeriod;
  initialCategoryId?: string;
  categories: CashflowCategoryDTO[];
  monthlyEntries: CashflowEntryDTO[];
  annualEntries: CashflowEntryDTO[];
  snapshotId: string;
  year: number;
  month: number;
  onEntryAdded: (
    entry: CashflowEntryDTO,
    period: CashflowPeriod,
    categoryUnhidden: boolean,
  ) => void;
}

function getDefaultCategoryId(
  categories: CashflowCategoryDTO[],
  period: CashflowPeriod,
  initialCategoryId?: string,
): string {
  if (initialCategoryId) {
    return initialCategoryId;
  }
  const targetSection =
    period === 'monthly' ? 'cashflow_monthly' : 'cashflow_annual';
  const defaultCat =
    categories.find((c) => c.section === targetSection && !c.isHidden) ??
    categories.find((c) => c.section === targetSection);
  return defaultCat?.id ?? '';
}

function AddEntrySheetContent({
  onClose,
  initialPeriod,
  initialCategoryId,
  categories,
  monthlyEntries,
  annualEntries,
  snapshotId,
  year,
  month,
  onEntryAdded,
}: Omit<AddEntrySheetProps, 'isOpen'>) {
  const titleId = useId();
  const groupSelectId = useId();
  const nameInputId = useId();
  const nameErrorId = useId();
  const kprCheckboxId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [period, setPeriod] = useState<CashflowPeriod>(initialPeriod);
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(() =>
    getDefaultCategoryId(categories, initialPeriod, initialCategoryId),
  );
  const [name, setName] = useState('');
  const [amount, setAmount] = useState(0);
  const [isMortgage, setIsMortgage] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const periodCategories = useMemo(() => {
    const targetSection =
      period === 'monthly' ? 'cashflow_monthly' : 'cashflow_annual';
    return categories.filter((c) => c.section === targetSection);
  }, [categories, period]);

  const effectiveCategoryId = useMemo(() => {
    if (periodCategories.some((c) => c.id === selectedCategoryId)) {
      return selectedCategoryId;
    }
    const firstVisible = periodCategories.find((c) => !c.isHidden);
    return firstVisible?.id ?? periodCategories[0]?.id ?? '';
  }, [periodCategories, selectedCategoryId]);

  const selectedCategory = useMemo(
    () => periodCategories.find((c) => c.id === effectiveCategoryId) ?? null,
    [periodCategories, effectiveCategoryId],
  );

  const showMortgageOption = selectedCategory
    ? isMortgageCapableGroup(
        selectedCategory.groupKey,
        selectedCategory.resumeBucket,
      )
    : false;

  const activeCategoryEntries = useMemo(() => {
    const pool = period === 'monthly' ? monthlyEntries : annualEntries;
    return pool.filter(
      (e) => !e.isDeleted && e.categoryId === effectiveCategoryId,
    );
  }, [period, monthlyEntries, annualEntries, effectiveCategoryId]);

  const suggestions = useMemo(() => {
    if (!selectedCategory) {
      return [];
    }
    return getQuickSuggestionsForCategory(
      selectedCategory.groupKey,
      activeCategoryEntries.map((e) => e.name),
    );
  }, [selectedCategory, activeCategoryEntries]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onClose]);

  function handlePeriodSwitch(nextPeriod: CashflowPeriod) {
    setPeriod(nextPeriod);
    setSelectedCategoryId(getDefaultCategoryId(categories, nextPeriod));
    setIsMortgage(false);
    setErrorMessage(null);
  }

  function handleCategoryChange(nextCategoryId: string) {
    setSelectedCategoryId(nextCategoryId);
    const nextCat = categories.find((c) => c.id === nextCategoryId);
    if (
      !nextCat ||
      !isMortgageCapableGroup(nextCat.groupKey, nextCat.resumeBucket)
    ) {
      setIsMortgage(false);
    }
    setErrorMessage(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleaned = cleanEntryName(name);
    if (!cleaned) {
      setErrorMessage('Nama pos wajib diisi.');
      return;
    }

    if (!effectiveCategoryId || !selectedCategory) {
      setErrorMessage('Pilih kelompok pos terlebih dahulu.');
      return;
    }

    if (hasDuplicateActiveEntryName(activeCategoryEntries, cleaned)) {
      setErrorMessage('Pos dengan nama tersebut sudah ada di kelompok ini.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await upsertEntryWithVersion({
        categoryId: effectiveCategoryId,
        section: selectedCategory.section,
        snapshotId: period === 'monthly' ? snapshotId : null,
        year,
        month: period === 'monthly' ? month : null,
        name: cleaned,
        amount,
        isMortgage: showMortgageOption ? isMortgage : false,
      });

      if (!result.ok || !result.entry) {
        setErrorMessage(
          result.error ?? 'Gagal menambahkan pos baru. Silakan coba lagi.',
        );
        return;
      }

      onEntryAdded(result.entry, period, Boolean(result.categoryUnhidden));
      onClose();
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-text-primary/40"
      />

      <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[16px] border border-border bg-surface px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(15,23,42,0.12)] sm:rounded-[var(--radius-card)] sm:pb-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id={titleId}
              className="text-base font-bold tracking-tight text-text-primary"
            >
              Tambah Pos Cashflow
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Tambahkan pos pemasukan atau pengeluaran baru ke rencana Anda.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup tambah pos"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-secondary transition-colors hover:text-text-primary"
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

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <span className="mb-1.5 block text-xs font-medium text-text-secondary">
              Periode
            </span>
            <div
              role="group"
              aria-label="Pilih periode pos"
              className="grid grid-cols-2 gap-2 rounded-[var(--radius-control)] border border-border bg-canvas p-1"
            >
              <button
                type="button"
                aria-pressed={period === 'monthly'}
                onClick={() => handlePeriodSwitch('monthly')}
                className={[
                  'min-h-[44px] rounded-[7px] text-xs font-semibold transition-colors',
                  period === 'monthly'
                    ? 'bg-surface text-accent shadow-xs'
                    : 'text-text-secondary hover:text-text-primary',
                ].join(' ')}
              >
                Bulanan
              </button>
              <button
                type="button"
                aria-pressed={period === 'annual'}
                onClick={() => handlePeriodSwitch('annual')}
                className={[
                  'min-h-[44px] rounded-[7px] text-xs font-semibold transition-colors',
                  period === 'annual'
                    ? 'bg-surface text-accent shadow-xs'
                    : 'text-text-secondary hover:text-text-primary',
                ].join(' ')}
              >
                Tahunan
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor={groupSelectId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Kelompok
            </label>
            <select
              id={groupSelectId}
              value={effectiveCategoryId}
              onChange={(event) => handleCategoryChange(event.target.value)}
              className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
            >
              {periodCategories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.groupLabel}
                  {cat.isHidden ? ' (tersembunyi)' : ''}
                </option>
              ))}
            </select>
          </div>

          {suggestions.length > 0 && (
            <div>
              <span className="mb-1.5 block text-xs font-medium text-text-secondary">
                Saran pos cepat
              </span>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((suggestion) => {
                  const isSelected =
                    cleanEntryName(name).toLowerCase() ===
                    suggestion.name.toLowerCase();
                  return (
                    <button
                      key={suggestion.name}
                      type="button"
                      onClick={() => {
                        setName(suggestion.name);
                        if (showMortgageOption) {
                          setIsMortgage(suggestion.isMortgage);
                        }
                        setErrorMessage(null);
                      }}
                      className={[
                        'inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors',
                        isSelected
                          ? 'border-accent bg-[#EFF6FF] text-accent'
                          : 'border-border bg-canvas text-text-primary hover:border-accent/40',
                      ].join(' ')}
                    >
                      {suggestion.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor={nameInputId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Nama pos
            </label>
            <input
              id={nameInputId}
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              maxLength={120}
              placeholder="Contoh: Listrik, Bonus Tahunan, KPR"
              aria-invalid={errorMessage ? true : undefined}
              aria-describedby={errorMessage ? nameErrorId : undefined}
              className={[
                'min-h-[44px] w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm font-medium text-text-primary placeholder:text-text-secondary/70 focus:outline-none',
                errorMessage
                  ? 'border-status-danger'
                  : 'border-border focus:border-accent',
              ].join(' ')}
            />
          </div>

          <RupiahInput
            label="Nominal (opsional)"
            value={amount}
            onChange={setAmount}
            helperText="Bisa diisi 0 terlebih dahulu dan diubah langsung nanti."
          />

          {showMortgageOption && (
            <label
              htmlFor={kprCheckboxId}
              className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2.5"
            >
              <input
                id={kprCheckboxId}
                type="checkbox"
                checked={isMortgage}
                onChange={(event) => setIsMortgage(event.target.checked)}
                className="mt-0.5 h-5 w-5 shrink-0 rounded border-border accent-accent"
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium text-text-primary">
                  Cicilan rumah / KPR
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-text-secondary">
                  Digunakan untuk memisahkan cicilan KPR dan non-KPR pada Check Up.
                </span>
              </span>
            </label>
          )}

          {errorMessage && (
            <p
              id={nameErrorId}
              role="alert"
              className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {errorMessage}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Pos'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddEntrySheet({ isOpen, ...props }: AddEntrySheetProps) {
  if (!isOpen) {
    return null;
  }

  return <AddEntrySheetContent {...props} />;
}
