'use client';

import { useEffect, useMemo, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import {
  CHILDREN_PETS_STARTERS,
  classifyHouseholdSubGroup,
  getFrequentChips,
  searchPosSuggestions,
  type HouseholdSubGroup,
  type PosTemplateItem,
} from '@/lib/finance/cashflow-suggestions';
import { formatRupiah } from '@/lib/format/rupiah';

export type RowSaveStatus =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'conflict'; message: string }
  | { status: 'error'; message: string };

interface CashflowCategoryDetailProps {
  category: CashflowCategoryDTO;
  periodLabel: string;
  entries: CashflowEntryDTO[];
  previousMonthEntries: CashflowEntryDTO[];
  historicalNames: string[];
  rowStates: Record<string, RowSaveStatus>;
  privacyMasked: boolean;
  onTogglePrivacy: () => void;
  onBack: () => void;
  onChangeAmount: (entryId: string, nextAmount: number) => void;
  onBlurAmount?: (entryId: string) => void;
  onRetrySave: (entryId: string, amount: number) => void;
  onAddPos: (item: PosTemplateItem) => Promise<CashflowEntryDTO | null>;
  onDeletePos: (entry: CashflowEntryDTO) => Promise<void>;
  onToggleOneTime?: (entry: CashflowEntryDTO) => Promise<void>;
}

const HOUSEHOLD_SUBGROUP_ORDER: readonly HouseholdSubGroup[] = [
  'Dapur',
  'Tagihan',
  'Transportasi',
  'Lainnya',
];

function formatMaskedRupiah(amount: number, masked: boolean): string {
  return masked ? 'Rp •••••' : `Rp ${formatRupiah(amount)}`;
}

export function CashflowCategoryDetail({
  category,
  periodLabel,
  entries,
  previousMonthEntries,
  historicalNames,
  rowStates,
  privacyMasked,
  onTogglePrivacy,
  onBack,
  onChangeAmount,
  onBlurAmount,
  onRetrySave,
  onAddPos,
  onDeletePos,
}: CashflowCategoryDetailProps) {
  const [editMode, setEditMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [showEmptyRows, setShowEmptyRows] = useState(false);
  const [recentlyAddedIds, setRecentlyAddedIds] = useState<string[]>([]);

  const activeEntries = useMemo(
    () => entries.filter((e) => !e.isDeleted),
    [entries],
  );

  const prevAmountByName = useMemo(() => {
    const map = new Map<string, number>();
    for (const prev of previousMonthEntries) {
      if (prev.categoryId === category.id && !prev.isDeleted && prev.amount > 0) {
        map.set(prev.name.trim().toLowerCase(), prev.amount);
      }
    }
    return map;
  }, [previousMonthEntries, category.id]);

  const categoryTotal = useMemo(
    () => activeEntries.reduce((sum, e) => sum + e.amount, 0),
    [activeEntries],
  );

  const existingNames = useMemo(
    () => activeEntries.map((e) => e.name),
    [activeEntries],
  );

  const frequentChips = useMemo(
    () => getFrequentChips(category.groupKey, existingNames),
    [category.groupKey, existingNames],
  );

  const searchResults = useMemo(
    () =>
      searchPosSuggestions({
        groupKey: category.groupKey,
        query: searchQuery,
        existingNames,
        historicalNames,
      }),
    [category.groupKey, searchQuery, existingNames, historicalNames],
  );

  const isIncome = category.groupKey === 'income';
  const isChildrenEmpty =
    category.groupKey === 'children_pets' && activeEntries.length === 0;
  const isPetsEmpty =
    category.groupKey === 'pets' && activeEntries.length === 0;

  // Auto-focus Gaji Utama when income screen is completely empty
  useEffect(() => {
    if (!isIncome) return;
    if (activeEntries.some((e) => e.amount > 0)) return;
    const gajiUtama = activeEntries.find(
      (e) => e.name.toLowerCase() === 'gaji utama',
    );
    if (gajiUtama) {
      const el = document.getElementById(`entry-input-${gajiUtama.id}`);
      if (el instanceof HTMLInputElement) el.focus();
    }
    // Only on initial mount of this category view
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category.id]);

  // Split into primary visible entries and collapsible empty entries
  const { visibleEntries, collapsedEmptyEntries } = useMemo(() => {
    // On Penghasilan or when editing or <= 5 total entries, show all directly
    if (isIncome || editMode || showEmptyRows || activeEntries.length <= 5) {
      return { visibleEntries: activeEntries, collapsedEmptyEntries: [] };
    }

    const visible: CashflowEntryDTO[] = [];
    const collapsed: CashflowEntryDTO[] = [];
    for (const entry of activeEntries) {
      if (entry.amount > 0 || recentlyAddedIds.includes(entry.id)) {
        visible.push(entry);
      } else {
        collapsed.push(entry);
      }
    }

    // Always keep at least 3 visible if all are empty so screen doesn't feel bare
    if (visible.length === 0 && collapsed.length > 0) {
      return {
        visibleEntries: collapsed.slice(0, 5),
        collapsedEmptyEntries: collapsed.slice(5),
      };
    }

    return { visibleEntries: visible, collapsedEmptyEntries: collapsed };
  }, [activeEntries, editMode, isIncome, recentlyAddedIds, showEmptyRows]);

  async function handleSelectPos(item: PosTemplateItem) {
    if (isAdding) return;
    setIsAdding(true);
    setAddError(null);
    try {
      const created = await onAddPos(item);
      if (created) {
        setRecentlyAddedIds((prev) => [...prev, created.id]);
        setSearchQuery('');
        setSearchFocused(false);
        window.setTimeout(() => {
          const el = document.getElementById(`entry-input-${created.id}`);
          if (el instanceof HTMLInputElement) el.focus();
        }, 40);
      } else {
        setAddError('Gagal menambahkan pos. Pastikan nama belum dipakai.');
      }
    } finally {
      setIsAdding(false);
    }
  }

  async function handleStarterChoice(kind: 'anak' | 'hewan') {
    if (isAdding) return;
    setIsAdding(true);
    setAddError(null);
    try {
      for (const item of CHILDREN_PETS_STARTERS[kind]) {
        const created = await onAddPos(item);
        if (created) {
          setRecentlyAddedIds((prev) => [...prev, created.id]);
        }
      }
    } finally {
      setIsAdding(false);
    }
  }

  function focusNextEntry(currentId: string) {
    const idx = visibleEntries.findIndex((e) => e.id === currentId);
    if (idx >= 0 && idx + 1 < visibleEntries.length) {
      const next = visibleEntries[idx + 1];
      const el = document.getElementById(`entry-input-${next.id}`);
      if (el instanceof HTMLInputElement) el.focus();
    }
  }

  function renderEntryRow(entry: CashflowEntryDTO, index: number) {
    const rowState = rowStates[entry.id] ?? { status: 'idle' };
    const prevValue = prevAmountByName.get(entry.name.trim().toLowerCase());
    const showNextButton = isIncome && index < visibleEntries.length - 1;

    return (
      <div
        key={entry.id}
        className="rounded-[var(--radius-control)] border border-border bg-surface p-3"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <label
                htmlFor={`entry-input-${entry.id}`}
                className="text-sm font-semibold text-text-primary"
              >
                {entry.name}
              </label>
              {entry.isOneTime && (
                <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-semibold text-[#92400E]">
                  Sekali
                </span>
              )}
              {entry.isMortgage && (
                <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-semibold text-accent">
                  KPR
                </span>
              )}
            </div>

            {entry.amount === 0 && prevValue !== undefined && prevValue > 0 && (
              <button
                type="button"
                onClick={() => onChangeAmount(entry.id, prevValue)}
                className="mt-1.5 inline-flex min-h-[32px] items-center rounded-full border border-accent/30 bg-[#EFF6FF] px-2.5 text-[11px] font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
              >
                Pakai nilai bulan lalu ({formatMaskedRupiah(prevValue, privacyMasked)})
              </button>
            )}
          </div>

          {editMode && (
            <button
              type="button"
              onClick={() => void onDeletePos(entry)}
              aria-label={`Hapus pos ${entry.name}`}
              className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-2.5 text-xs font-semibold text-[#991B1B]"
            >
              Hapus
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center gap-2">
          <div className="flex-1">
            <RupiahInput
              id={`entry-input-${entry.id}`}
              aria-label={entry.name}
              value={entry.amount}
              onChange={(next) => onChangeAmount(entry.id, next)}
              onBlur={() => onBlurAmount?.(entry.id)}
              enterKeyHint={showNextButton ? 'next' : 'done'}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && showNextButton) {
                  e.preventDefault();
                  focusNextEntry(entry.id);
                }
              }}
            />
          </div>

          {showNextButton && (
            <button
              type="button"
              onClick={() => focusNextEntry(entry.id)}
              className="inline-flex min-h-[44px] shrink-0 items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-secondary hover:text-text-primary"
            >
              Berikutnya
            </button>
          )}
        </div>

        {rowState.status === 'saving' && (
          <p className="mt-1.5 text-[11px] text-text-secondary">Menyimpan...</p>
        )}
        {rowState.status === 'saved' && (
          <p className="mt-1.5 text-[11px] font-medium text-[#065F46]">
            Tersimpan
          </p>
        )}
        {rowState.status === 'conflict' && (
          <p role="alert" className="mt-1.5 text-[11px] font-medium text-[#92400E]">
            {rowState.message}
          </p>
        )}
        {rowState.status === 'error' && (
          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-[#991B1B]">
            <span>{rowState.message}</span>
            <button
              type="button"
              onClick={() => onRetrySave(entry.id, entry.amount)}
              className="font-semibold underline"
            >
              Coba lagi
            </button>
          </div>
        )}
      </div>
    );
  }

  const shouldGroupHousehold =
    category.groupKey === 'household' && visibleEntries.length > 8;

  const groupedHousehold = useMemo(() => {
    if (!shouldGroupHousehold) return null;
    const groups: Record<HouseholdSubGroup, CashflowEntryDTO[]> = {
      Dapur: [],
      Tagihan: [],
      Transportasi: [],
      Lainnya: [],
    };
    for (const entry of visibleEntries) {
      groups[classifyHouseholdSubGroup(entry.name)].push(entry);
    }
    return groups;
  }, [shouldGroupHousehold, visibleEntries]);

  return (
    <div className="space-y-4">
      {/* Sticky Category Header */}
      <header className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-[var(--radius-control)] pr-3 text-xs font-semibold text-accent"
          >
            ← Kembali
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onTogglePrivacy}
              aria-label={
                privacyMasked ? 'Tampilkan nominal' : 'Sembunyikan nominal'
              }
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-canvas px-2.5 text-xs font-semibold text-text-secondary"
            >
              {privacyMasked ? 'Tampilkan' : 'Sembunyikan'}
            </button>
            <button
              type="button"
              onClick={() => setEditMode((prev) => !prev)}
              className={[
                'inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border px-3 text-xs font-semibold transition-colors',
                editMode
                  ? 'border-accent bg-[#EFF6FF] text-accent'
                  : 'border-border bg-canvas text-text-primary',
              ].join(' ')}
            >
              {editMode ? 'Selesai' : 'Edit'}
            </button>
          </div>
        </div>

        <div className="mt-2 flex items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-text-primary">
              {category.groupLabel}
            </h2>
            <p className="text-xs text-text-secondary">{periodLabel}</p>
          </div>
          <p className="text-lg font-bold text-text-primary tabular-nums">
            {formatMaskedRupiah(categoryTotal, privacyMasked)}
          </p>
        </div>
      </header>

      {/* Search & Frequent Chips */}
      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-3.5">
        <label htmlFor="cashflow-pos-search" className="sr-only">
          Cari atau tambah pos
        </label>
        <input
          id="cashflow-pos-search"
          type="search"
          maxLength={60}
          value={searchQuery}
          onFocus={() => setSearchFocused(true)}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setAddError(null);
          }}
          placeholder="Cari atau tambah pos..."
          className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary placeholder:text-text-secondary"
        />

        {searchFocused && searchQuery.trim().length === 0 && frequentChips.length > 0 && (
          <div className="mt-2.5">
            <p className="text-[11px] font-semibold text-text-secondary">
              Sering dipakai
            </p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {frequentChips.map((chip) => (
                <button
                  key={chip.name}
                  type="button"
                  disabled={isAdding}
                  onClick={() => void handleSelectPos(chip)}
                  className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-canvas px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF] hover:text-accent"
                >
                  + {chip.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {searchQuery.trim().length >= 2 && (
          <div className="mt-2.5 space-y-1.5">
            {searchResults.suggestions.map((item) => (
              <button
                key={item.name}
                type="button"
                disabled={isAdding}
                onClick={() => void handleSelectPos(item)}
                className="flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-left text-xs font-semibold text-text-primary hover:border-accent hover:bg-[#EFF6FF]"
              >
                <span>{item.name}</span>
                <span className="text-accent">+ Tambah</span>
              </button>
            ))}

            {searchResults.canCreateCustom && (
              <button
                type="button"
                disabled={isAdding}
                onClick={() =>
                  void handleSelectPos({ name: searchQuery.trim() })
                }
                className="flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-control)] border border-dashed border-accent/50 bg-[#EFF6FF]/60 px-3 text-left text-xs font-semibold text-accent"
              >
                <span>+ Buat pos &ldquo;{searchQuery.trim()}&rdquo;</span>
              </button>
            )}
          </div>
        )}

        {addError && (
          <p role="alert" className="mt-2 text-xs font-medium text-[#991B1B]">
            {addError}
          </p>
        )}
      </section>

      {/* Children or Pets Starter Choices when empty */}
      {(isChildrenEmpty || isPetsEmpty) && (
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <p className="text-sm font-bold text-text-primary">
            {isChildrenEmpty
              ? 'Tambahkan pos kebutuhan anak'
              : 'Tambahkan pos hewan peliharaan'}
          </p>
          <p className="mt-1 text-xs text-text-secondary">
            {isChildrenEmpty
              ? 'Mulai cepat dengan pos Uang Sekolah, Jajan, dan Kesehatan.'
              : 'Mulai cepat dengan pos Makanan Hewan, Dokter Hewan, dan Grooming.'}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {isChildrenEmpty ? (
              <button
                type="button"
                disabled={isAdding}
                onClick={() => void handleStarterChoice('anak')}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-accent/40 bg-[#EFF6FF] px-4 text-xs font-semibold text-accent"
              >
                + Tambah Pos Anak
              </button>
            ) : (
              <button
                type="button"
                disabled={isAdding}
                onClick={() => void handleStarterChoice('hewan')}
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-accent/40 bg-[#EFF6FF] px-4 text-xs font-semibold text-accent"
              >
                + Tambah Pos Hewan
              </button>
            )}
          </div>
        </section>
      )}

      {/* "Pos kamu" List */}
      {activeEntries.length > 0 && (
        <section aria-label="Pos kamu" className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wide text-text-secondary">
              Pos kamu
            </h3>
            <span className="text-xs text-text-secondary">
              {activeEntries.length} pos
            </span>
          </div>

          {groupedHousehold ? (
            <div className="space-y-4">
              {HOUSEHOLD_SUBGROUP_ORDER.map((sub) => {
                const groupItems = groupedHousehold[sub];
                if (groupItems.length === 0) return null;
                const subTotal = groupItems.reduce((s, e) => s + e.amount, 0);
                return (
                  <div key={sub} className="space-y-2">
                    <div className="flex items-center justify-between px-1 text-xs font-semibold text-text-secondary">
                      <span>{sub}</span>
                      <span className="tabular-nums">
                        {formatMaskedRupiah(subTotal, privacyMasked)}
                      </span>
                    </div>
                    {groupItems.map((entry, idx) => renderEntryRow(entry, idx))}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-2.5">
              {visibleEntries.map((entry, idx) => renderEntryRow(entry, idx))}
            </div>
          )}

          {collapsedEmptyEntries.length > 0 && (
            <button
              type="button"
              onClick={() => setShowEmptyRows(true)}
              className="flex min-h-[44px] w-full items-center justify-between rounded-[var(--radius-control)] border border-dashed border-border bg-canvas px-3.5 text-xs font-semibold text-text-secondary hover:border-accent/40 hover:text-text-primary"
            >
              <span>{collapsedEmptyEntries.length} pos belum diisi</span>
              <span className="text-accent">Tampilkan</span>
            </button>
          )}
        </section>
      )}
    </div>
  );
}
