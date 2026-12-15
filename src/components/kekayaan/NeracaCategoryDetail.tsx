'use client';

import { useMemo, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import type { CashflowEntryDTO } from '@/lib/actions/entries-rules';
import { WALLET_TYPE_LABELS, type WalletDTO } from '@/lib/actions/wallets-rules';
import {
  getFrequentChips,
  searchPosSuggestions,
  type PosTemplateItem,
} from '@/lib/finance/cashflow-suggestions';
import type { NeracaCategoryDTO } from '@/lib/finance/neraca-loader';
import { formatRupiah } from '@/lib/format/rupiah';

export type NeracaRowSaveStatus =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved' }
  | { status: 'conflict'; message: string }
  | { status: 'error'; message: string };

interface NeracaCategoryDetailProps {
  category: NeracaCategoryDTO;
  classificationLabel: string;
  periodLabel: string;
  isActiveMonth: boolean;
  entries: CashflowEntryDTO[];
  wallets: WalletDTO[];
  rowStates: Record<string, NeracaRowSaveStatus>;
  privacyMasked: boolean;
  onTogglePrivacy: () => void;
  onBack: () => void;
  onChangeAmount: (entryId: string, nextAmount: number) => void;
  onBlurAmount: (entryId: string) => void;
  onRetrySave: (entryId: string, amount: number) => void;
  onAddPos: (item: PosTemplateItem) => Promise<CashflowEntryDTO | null>;
  onDeletePos: (entry: CashflowEntryDTO) => Promise<void>;
  onOpenAddWallet: () => void;
  onSelectAdjustWallet: (wallet: WalletDTO) => void;
}

function formatMaskedRupiah(amount: number, masked: boolean): string {
  return masked ? 'Rp •••••' : `Rp ${formatRupiah(amount)}`;
}

export function NeracaCategoryDetail({
  category,
  classificationLabel,
  periodLabel,
  isActiveMonth,
  entries,
  wallets,
  rowStates,
  privacyMasked,
  onTogglePrivacy,
  onBack,
  onChangeAmount,
  onBlurAmount,
  onRetrySave,
  onAddPos,
  onDeletePos,
  onOpenAddWallet,
  onSelectAdjustWallet,
}: NeracaCategoryDetailProps) {
  const [editMode, setEditMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [showEmptyRows, setShowEmptyRows] = useState(false);
  const [recentlyAddedIds, setRecentlyAddedIds] = useState<string[]>([]);

  const isLiquidGroup = category.groupKey === 'asset_liquid';
  const isDebtGroup =
    category.groupKey === 'debt_short' || category.groupKey === 'debt_long';
  const isFixedAssetGroup = category.groupKey === 'asset_nonliquid';

  const activeEntries = useMemo(
    () => entries.filter((e) => !e.isDeleted),
    [entries],
  );

  const walletTotal = useMemo(
    () =>
      isLiquidGroup && isActiveMonth
        ? wallets.reduce((s, w) => s + Math.max(0, w.balance), 0)
        : 0,
    [isLiquidGroup, isActiveMonth, wallets],
  );

  const groupTotal = useMemo(
    () => activeEntries.reduce((sum, e) => sum + e.amount, 0) + walletTotal,
    [activeEntries, walletTotal],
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
      }),
    [category.groupKey, searchQuery, existingNames],
  );

  const { visibleEntries, collapsedEmptyEntries } = useMemo(() => {
    if (editMode || showEmptyRows || activeEntries.length <= 5) {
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

    if (visible.length === 0 && collapsed.length > 0) {
      return {
        visibleEntries: collapsed.slice(0, 5),
        collapsedEmptyEntries: collapsed.slice(5),
      };
    }

    return { visibleEntries: visible, collapsedEmptyEntries: collapsed };
  }, [activeEntries, editMode, recentlyAddedIds, showEmptyRows]);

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
          const el = document.getElementById(`neraca-input-${created.id}`);
          if (el instanceof HTMLInputElement) el.focus();
        }, 40);
      } else {
        setAddError('Gagal menambahkan pos. Pastikan nama belum dipakai.');
      }
    } finally {
      setIsAdding(false);
    }
  }

  return (
    <div className="space-y-4">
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
            <p className="text-xs text-text-secondary">
              {classificationLabel} · {periodLabel}
            </p>
          </div>
          <p className="text-lg font-bold text-text-primary tabular-nums">
            {formatMaskedRupiah(groupTotal, privacyMasked)}
          </p>
        </div>

        {isDebtGroup && (
          <p className="mt-2 rounded-[var(--radius-control)] bg-canvas px-3 py-1.5 text-[11px] text-text-secondary">
            Isi <span className="font-semibold text-text-primary">sisa pokok utang</span> saat ini, bukan cicilan bulanan.
          </p>
        )}
        {isFixedAssetGroup && (
          <p className="mt-2 rounded-[var(--radius-control)] bg-canvas px-3 py-1.5 text-[11px] text-text-secondary">
            Isi <span className="font-semibold text-text-primary">perkiraan harga pasar saat ini</span>, bukan harga beli awal.
          </p>
        )}
      </header>

      {/* Search & Frequent Chips */}
      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-3.5">
        <label htmlFor="neraca-pos-search" className="sr-only">
          Cari atau tambah pos
        </label>
        <input
          id="neraca-pos-search"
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

      {/* Live Wallets inside Aset Lancar */}
      {isLiquidGroup && isActiveMonth && (
        <section
          aria-label="Dompet Aktif"
          className="space-y-2 rounded-[var(--radius-card)] border border-border bg-surface p-3.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold text-text-primary">
                Saldo Dompet (Otomatis)
              </h3>
              <p className="text-[11px] text-text-secondary">
                Otomatis masuk Aset Lancar agar tidak diinput ulang.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAddWallet}
              className="inline-flex min-h-[40px] shrink-0 items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-accent hover:border-accent/40"
            >
              + Dompet
            </button>
          </div>

          {wallets.map((wallet) => (
            <div
              key={wallet.id}
              className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-text-primary">
                  {wallet.name}
                </p>
                <p className="text-[11px] text-text-secondary">
                  {WALLET_TYPE_LABELS[wallet.type] ?? wallet.type}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-sm font-bold text-text-primary tabular-nums">
                  {formatMaskedRupiah(wallet.balance, privacyMasked)}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectAdjustWallet(wallet)}
                  aria-label={`Sesuaikan saldo ${wallet.name}`}
                  className="inline-flex min-h-[36px] items-center rounded-[var(--radius-control)] border border-border bg-surface px-2.5 text-xs font-semibold text-accent hover:border-accent/40"
                >
                  Sesuaikan
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Entries List */}
      {activeEntries.length > 0 && (
        <section aria-label="Pos kekayaan" className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-bold uppercase tracking-wide text-text-secondary">
              Pos kamu
            </h3>
            <span className="text-xs text-text-secondary">
              {activeEntries.length} pos
            </span>
          </div>

          <div className="space-y-2.5">
            {visibleEntries.map((entry) => {
              const rowState = rowStates[entry.id] ?? { status: 'idle' };
              return (
                <div
                  key={entry.id}
                  className="rounded-[var(--radius-control)] border border-border bg-surface p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor={`neraca-input-${entry.id}`}
                      className="text-sm font-semibold text-text-primary"
                    >
                      {entry.name}
                    </label>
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

                  <div className="mt-2">
                    <RupiahInput
                      id={`neraca-input-${entry.id}`}
                      aria-label={entry.name}
                      value={entry.amount}
                      onChange={(next) => onChangeAmount(entry.id, next)}
                      onBlur={() => onBlurAmount(entry.id)}
                    />
                  </div>

                  {rowState.status === 'saving' && (
                    <p className="mt-1.5 text-[11px] text-text-secondary">
                      Menyimpan...
                    </p>
                  )}
                  {rowState.status === 'saved' && (
                    <p className="mt-1.5 text-[11px] font-medium text-[#065F46]">
                      Tersimpan
                    </p>
                  )}
                  {rowState.status === 'conflict' && (
                    <p
                      role="alert"
                      className="mt-1.5 text-[11px] font-medium text-[#92400E]"
                    >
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
            })}
          </div>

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
