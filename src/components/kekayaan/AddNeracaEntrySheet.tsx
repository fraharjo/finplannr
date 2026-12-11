'use client';

import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import { upsertEntryWithVersion } from '@/lib/actions/entries';
import {
  cleanEntryName,
  hasDuplicateActiveEntryName,
  normalizeEntryName,
  type CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import type { NeracaCategoryDTO } from '@/lib/finance/neraca-loader';
import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';

export interface AddNeracaEntrySheetProps {
  isOpen: boolean;
  onClose: () => void;
  initialCategoryId?: string;
  categories: NeracaCategoryDTO[];
  entries: CashflowEntryDTO[];
  snapshotId: string;
  year: number;
  month: number;
  onEntryAdded: (entry: CashflowEntryDTO) => void;
}

function AddNeracaEntrySheetContent({
  onClose,
  initialCategoryId,
  categories,
  entries,
  snapshotId,
  year,
  month,
  onEntryAdded,
}: Omit<AddNeracaEntrySheetProps, 'isOpen'>) {
  const titleId = useId();
  const groupSelectId = useId();
  const nameInputId = useId();
  const errorId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>(
    () => initialCategoryId ?? categories[0]?.id ?? '',
  );
  const [name, setName] = useState('');
  const [amount, setAmount] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === selectedCategoryId) ?? categories[0] ?? null,
    [categories, selectedCategoryId],
  );

  const activeCategoryEntries = useMemo(() => {
    if (!selectedCategory) {
      return [];
    }
    return entries.filter(
      (e) => !e.isDeleted && e.categoryId === selectedCategory.id,
    );
  }, [entries, selectedCategory]);

  const suggestions = useMemo(() => {
    if (!selectedCategory) {
      return [];
    }
    const spec = DEFAULT_CATEGORIES.find(
      (cat) =>
        cat.section === 'neraca' && cat.groupKey === selectedCategory.groupKey,
    );
    if (!spec) {
      return [];
    }
    const activeNames = new Set(
      activeCategoryEntries.map((e) => normalizeEntryName(e.name)),
    );
    return spec.defaultItems
      .filter((item) => !item.isWalletSync)
      .filter((item) => !activeNames.has(normalizeEntryName(item.name)))
      .map((item) => item.name);
  }, [selectedCategory, activeCategoryEntries]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSubmitting, onClose]);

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

    if (!selectedCategory) {
      setErrorMessage('Pilih kelompok neraca terlebih dahulu.');
      return;
    }

    if (normalizeEntryName(cleaned) === 'dompet') {
      setErrorMessage(
        'Pos Dompet disinkronkan otomatis dari daftar dompet aktif.',
      );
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
        categoryId: selectedCategory.id,
        snapshotId,
        year,
        month,
        name: cleaned,
        amount,
        isMortgage: false,
      });

      if (!result.ok || !result.entry) {
        setErrorMessage(
          result.error ?? 'Gagal menambahkan pos neraca. Silakan coba lagi.',
        );
        return;
      }

      onEntryAdded(result.entry);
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
        onClick={() => {
          if (!isSubmitting) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-text-primary/40"
      />

      <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[16px] border border-border bg-surface px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(15,23,42,0.12)] sm:rounded-[var(--radius-card)] sm:pb-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id={titleId}
              className="text-base font-bold tracking-tight text-text-primary"
            >
              Tambah Pos Neraca
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Catat aset atau kewajiban tambahan untuk bulan ini.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup tambah pos neraca"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-secondary transition-colors hover:text-text-primary disabled:opacity-60"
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
            <label
              htmlFor={groupSelectId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Kelompok Neraca
            </label>
            <select
              id={groupSelectId}
              value={selectedCategory?.id ?? ''}
              onChange={(event) => {
                setSelectedCategoryId(event.target.value);
                setErrorMessage(null);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
            >
              {categories.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  {cat.groupLabel}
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
                    suggestion.toLowerCase();
                  return (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => {
                        setName(suggestion);
                        setErrorMessage(null);
                      }}
                      className={[
                        'inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border px-3 text-xs font-medium transition-colors',
                        isSelected
                          ? 'border-accent bg-[#EFF6FF] text-accent'
                          : 'border-border bg-canvas text-text-primary hover:border-accent/40',
                      ].join(' ')}
                    >
                      {suggestion}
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
              placeholder="Contoh: Deposito BCA, Reksadana, Cicilan Mobil"
              aria-invalid={errorMessage ? true : undefined}
              aria-describedby={errorMessage ? errorId : undefined}
              className={[
                'min-h-[44px] w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm font-medium text-text-primary placeholder:text-text-secondary/70 focus:outline-none',
                errorMessage
                  ? 'border-status-danger'
                  : 'border-border focus:border-accent',
              ].join(' ')}
            />
          </div>

          <RupiahInput
            label="Nilai saat ini (opsional)"
            value={amount}
            onChange={setAmount}
            helperText="Bisa diisi 0 terlebih dahulu dan diperbarui kapan saja."
          />

          {errorMessage && (
            <p
              id={errorId}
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

export function AddNeracaEntrySheet({
  isOpen,
  ...props
}: AddNeracaEntrySheetProps) {
  if (!isOpen) {
    return null;
  }

  return <AddNeracaEntrySheetContent {...props} />;
}
