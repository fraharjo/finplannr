'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, useTransition } from 'react';
import { AppShell } from '@/components/AppShell';
import { RupiahInput } from '@/components/RupiahInput';
import { formatShortIndonesianDate } from '@/lib/finance/format-helpers';
import {
  deleteTransaction,
  updateTransaction,
} from '@/lib/actions/transactions';
import type { TransactionKind } from '@/lib/actions/transactions-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import type { TransactionHistoryItem } from '@/lib/finance/transactions-loader';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import { formatRupiah } from '@/lib/format/rupiah';

interface TransactionsHistoryViewProps {
  householdName: string;
  wallets: WalletDTO[];
  transactions: TransactionHistoryItem[];
  cashflowCategories?: CashflowCategoryDTO[];
  cashflowEntries?: CashflowEntryDTO[];
  initialUncategorizedOnly?: boolean;
  embedded?: boolean;
}

const KIND_FILTERS: ReadonlyArray<{ id: 'all' | TransactionKind; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'expense', label: 'Pengeluaran' },
  { id: 'income', label: 'Pemasukan' },
  { id: 'transfer', label: 'Transfer' },
  { id: 'cc_payment', label: 'Kartu Kredit' },
  { id: 'adjustment', label: 'Penyesuaian' },
];

function getTxTitle(tx: TransactionHistoryItem): string {
  if (tx.merchantOrNote) return tx.merchantOrNote;
  if (tx.entryName) return tx.entryName;
  switch (tx.kind) {
    case 'income':
      return 'Pemasukan';
    case 'expense':
      return 'Pengeluaran';
    case 'transfer':
      return 'Tarik tunai / Transfer';
    case 'cc_payment':
      return 'Bayar kartu kredit';
    case 'adjustment':
      return 'Penyesuaian saldo';
  }
}

function getTxAmountDisplay(tx: TransactionHistoryItem): {
  text: string;
  toneClass: string;
} {
  if (tx.kind === 'income') {
    return {
      text: `+Rp ${formatRupiah(tx.amount)}`,
      toneClass: 'text-[#23704A]',
    };
  }
  if (tx.kind === 'expense') {
    return {
      text: `-Rp ${formatRupiah(tx.amount)}`,
      toneClass: 'text-status-danger',
    };
  }
  if (tx.kind === 'adjustment') {
    const sign = tx.amount > 0 ? '+' : tx.amount < 0 ? '-' : '';
    return {
      text: `${sign}Rp ${formatRupiah(Math.abs(tx.amount))}`,
      toneClass:
        tx.amount > 0
          ? 'text-[#23704A]'
          : tx.amount < 0
            ? 'text-status-danger'
            : 'text-text-primary',
    };
  }
  return {
    text: `Rp ${formatRupiah(tx.amount)}`,
    toneClass: 'text-text-primary',
  };
}

export function TransactionsHistoryView({
  householdName,
  wallets,
  transactions: initialTransactions,
  cashflowCategories = [],
  cashflowEntries = [],
  initialUncategorizedOnly = false,
  embedded = false,
}: TransactionsHistoryViewProps) {
  const router = useRouter();
  const [transactions, setTransactions] =
    useState<TransactionHistoryItem[]>(initialTransactions);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | TransactionKind>('all');
  const [walletFilter, setWalletFilter] = useState<string>('all');
  const [uncategorizedOnly, setUncategorizedOnly] = useState(
    initialUncategorizedOnly,
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState<number>(0);
  const [editNote, setEditNote] = useState<string>('');
  const [editDate, setEditDate] = useState<string>('');
  const [editEntryId, setEditEntryId] = useState<string>('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [isPending, startTransition] = useTransition();

  function openEdit(tx: TransactionHistoryItem) {
    setFeedback(null);
    setConfirmDeleteId(null);
    setEditingTxId(tx.id);
    setEditAmount(tx.amount);
    setEditNote(tx.merchantOrNote ?? '');
    setEditDate(tx.txDate);
    setEditEntryId(tx.entryId ?? '');
  }

  function handleSaveEdit(tx: TransactionHistoryItem) {
    if (isPending || savingEdit) return;
    setFeedback(null);
    setSavingEdit(true);

    const supportsEntryEdit =
      (tx.kind === 'expense' || tx.kind === 'income') &&
      cashflowEntries.length > 0;

    startTransition(async () => {
      const res = await updateTransaction({
        transactionId: tx.id,
        amount: editAmount,
        merchantOrNote: editNote,
        txDate: editDate,
        ...(supportsEntryEdit ? { entryId: editEntryId || null } : {}),
      });
      setSavingEdit(false);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }
      setTransactions((prev) =>
        prev.map((item) =>
          item.id === tx.id
            ? {
                ...item,
                amount: res.amount,
                merchantOrNote: res.merchantOrNote,
                txDate: res.txDate,
                ...(res.entryId !== undefined
                  ? {
                      entryId: res.entryId,
                      entryName: res.entryName ?? null,
                    }
                  : {}),
              }
            : item,
        ),
      );
      setEditingTxId(null);
      setFeedback({
        type: 'success',
        message: 'Transaksi diperbarui dan saldo dompet disesuaikan.',
      });
      router.refresh();
    });
  }

  function handleConfirmDelete(txId: string) {
    if (isPending || deletingId) return;
    setFeedback(null);
    setDeletingId(txId);

    startTransition(async () => {
      const res = await deleteTransaction(txId);
      setDeletingId(null);
      setConfirmDeleteId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }
      setTransactions((prev) => prev.filter((item) => item.id !== txId));
      setFeedback({
        type: 'success',
        message: 'Transaksi dihapus dan saldo dompet dikembalikan.',
      });
    });
  }

  const uncategorizedCount = useMemo(
    () =>
      transactions.filter(
        (tx) =>
          (tx.kind === 'expense' || tx.kind === 'income') && !tx.entryId,
      ).length,
    [transactions],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (kindFilter !== 'all' && tx.kind !== kindFilter) return false;
      if (walletFilter !== 'all' && tx.walletId !== walletFilter) return false;
      if (
        uncategorizedOnly &&
        (tx.entryId || (tx.kind !== 'expense' && tx.kind !== 'income'))
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        tx.merchantOrNote ?? '',
        tx.entryName ?? '',
        tx.walletName ?? '',
        tx.targetWalletName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [transactions, query, kindFilter, walletFilter, uncategorizedOnly]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.kind === 'income') income += tx.amount;
      if (tx.kind === 'expense') expense += tx.amount;
    }
    return { income, expense };
  }, [filtered]);

  const content = (
    <div className="space-y-4">
        {feedback && (
          <div
            role="status"
            className={`rounded-[var(--radius-control)] border px-4 py-3 text-xs font-medium ${
              feedback.type === 'error'
                ? 'border-danger/30 bg-danger-soft text-danger'
                : 'border-success/30 bg-success-soft text-success'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Summary Totals */}
        <section
          aria-label="Ringkasan mutasi"
          className="grid grid-cols-3 gap-2.5 rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div>
            <p className="text-xs text-text-secondary">Pemasukan</p>
            <p className="mt-0.5 text-sm font-bold text-[#23704A] tabular-nums">
              Rp {formatRupiah(totals.income)}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-secondary">Pengeluaran</p>
            <p className="mt-0.5 text-sm font-bold text-status-danger tabular-nums">
              Rp {formatRupiah(totals.expense)}
            </p>
          </div>
          <div>
            <p className="text-xs text-text-secondary">Jumlah</p>
            <p className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
              {filtered.length} transaksi
            </p>
          </div>
        </section>

        {/* Filters */}
        <section className="space-y-3 rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <div className="flex-1">
              <label htmlFor="tx-search" className="sr-only">
                Cari transaksi
              </label>
              <input
                id="tx-search"
                type="search"
                maxLength={80}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Cari catatan, pos, atau dompet..."
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary placeholder:text-text-secondary"
              />
            </div>

            {wallets.length > 0 && (
              <div className="sm:w-48">
                <label htmlFor="tx-wallet-filter" className="sr-only">
                  Filter dompet
                </label>
                <select
                  id="tx-wallet-filter"
                  value={walletFilter}
                  onChange={(e) => setWalletFilter(e.target.value)}
                  className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm font-medium text-text-primary"
                >
                  <option value="all">Semua Dompet</option>
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {KIND_FILTERS.map((f) => {
              const active = kindFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setKindFilter(f.id)}
                  className={[
                    'min-h-[36px] rounded-full border px-3 text-xs font-semibold transition-colors',
                    active
                      ? 'border-accent bg-accent text-white'
                      : 'border-border bg-canvas text-text-secondary hover:text-text-primary',
                  ].join(' ')}
                >
                  {f.label}
                </button>
              );
            })}
            {(uncategorizedCount > 0 || uncategorizedOnly) && (
              <button
                type="button"
                onClick={() => setUncategorizedOnly((prev) => !prev)}
                className={[
                  'min-h-[36px] rounded-full px-3 text-xs font-semibold transition-colors',
                  uncategorizedOnly
                    ? 'bg-status-warn text-white'
                    : 'border border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-300',
                ].join(' ')}
              >
                Tanpa Pos ({uncategorizedCount})
              </button>
            )}
          </div>
        </section>

        {/* Transaction List */}
        {filtered.length === 0 ? (
          <section className="rounded-[var(--radius-card)] border border-dashed border-border bg-surface p-8 text-center">
            <p className="text-sm font-semibold text-text-primary">
              Belum ada transaksi yang cocok
            </p>
            <p className="mt-1 text-xs text-text-secondary">
              Coba ubah filter pencarian atau catat transaksi baru.
            </p>
            <Link
              href="/transaksi/baru"
              className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-accent px-5 text-xs font-semibold text-white"
            >
              Catat Transaksi
            </Link>
          </section>
        ) : (
          <section
            aria-label="Daftar transaksi"
            className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface divide-y divide-border"
          >
            {filtered.map((tx) => {
              const display = getTxAmountDisplay(tx);
              const metaParts = [formatShortIndonesianDate(tx.txDate)];
              if (tx.kind === 'transfer' && tx.walletName && tx.targetWalletName) {
                metaParts.push(`${tx.walletName} → ${tx.targetWalletName}`);
              } else if (tx.paymentMethod === 'credit_card') {
                metaParts.push('Kartu Kredit');
              } else if (tx.walletName) {
                metaParts.push(tx.walletName);
              }
              if (tx.entryName && tx.merchantOrNote) {
                metaParts.push(tx.entryName);
              }

              if (editingTxId === tx.id) {
                const canEditPos =
                  (tx.kind === 'expense' || tx.kind === 'income') &&
                  cashflowEntries.length > 0;
                const filteredCategories = cashflowCategories.filter((cat) =>
                  tx.kind === 'income'
                    ? cat.resumeBucket === 'income'
                    : cat.resumeBucket !== 'income',
                );

                return (
                  <div key={tx.id} className="space-y-3 bg-canvas/70 px-4 py-3.5">
                    <div
                      className={[
                        'grid gap-2.5',
                        canEditPos ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3',
                      ].join(' ')}
                    >
                      <RupiahInput
                        label="Nominal"
                        value={editAmount}
                        onChange={setEditAmount}
                      />
                      <div>
                        <label className="mb-1 block text-xs font-medium text-text-secondary">
                          Catatan
                        </label>
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          maxLength={120}
                          className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary"
                        />
                      </div>
                      {canEditPos && (
                        <div>
                          <label className="mb-1 block text-xs font-medium text-text-secondary">
                            Pos Budget
                          </label>
                          <select
                            value={editEntryId}
                            onChange={(e) => setEditEntryId(e.target.value)}
                            className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary"
                          >
                            <option value="">Tanpa pos budget</option>
                            {filteredCategories.map((cat) => {
                              const catEntries = cashflowEntries.filter(
                                (entry) => entry.categoryId === cat.id,
                              );
                              if (catEntries.length === 0) return null;
                              return (
                                <optgroup key={cat.id} label={cat.groupLabel}>
                                  {catEntries.map((entry) => (
                                    <option key={entry.id} value={entry.id}>
                                      {entry.name}
                                    </option>
                                  ))}
                                </optgroup>
                              );
                            })}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="mb-1 block text-xs font-medium text-text-secondary">
                          Tanggal
                        </label>
                        <input
                          type="date"
                          value={editDate}
                          onChange={(e) => setEditDate(e.target.value)}
                          className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary"
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={isPending || savingEdit}
                        onClick={() => setEditingTxId(null)}
                        className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-xs font-semibold text-text-secondary"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isPending || savingEdit}
                        onClick={() => handleSaveEdit(tx)}
                        className="rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        {savingEdit ? 'Menyimpan...' : 'Simpan'}
                      </button>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-text-primary">
                      {getTxTitle(tx)}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">
                      {metaParts.join(' · ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span
                      className={[
                        'text-sm font-bold tabular-nums',
                        display.toneClass,
                      ].join(' ')}
                    >
                      {display.text}
                    </span>

                    {(tx.kind === 'income' ||
                      tx.kind === 'expense' ||
                      tx.kind === 'transfer') && (
                      <div className="flex items-center gap-1.5">
                        {confirmDeleteId === tx.id ? (
                          <>
                            <button
                              type="button"
                              disabled={isPending || deletingId === tx.id}
                              onClick={() => handleConfirmDelete(tx.id)}
                              className="rounded-full bg-danger px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                            >
                              {deletingId === tx.id ? '...' : 'Ya'}
                            </button>
                            <button
                              type="button"
                              disabled={isPending || deletingId === tx.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-full border border-border px-2 py-1 text-[11px] font-semibold text-text-secondary"
                            >
                              Batal
                            </button>
                          </>
                        ) : (
                          <div className="flex items-center gap-2">
                            {(tx.kind === 'income' ||
                              tx.kind === 'expense') && (
                              <button
                                type="button"
                                disabled={isPending || Boolean(deletingId)}
                                onClick={() => openEdit(tx)}
                                aria-label={`Edit transaksi ${getTxTitle(tx)}`}
                                className="text-[11px] font-semibold text-text-secondary hover:text-accent disabled:opacity-40"
                              >
                                Edit
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isPending || Boolean(deletingId)}
                              onClick={() => setConfirmDeleteId(tx.id)}
                              aria-label={`Hapus transaksi ${getTxTitle(tx)}`}
                              className="text-[11px] font-semibold text-text-secondary hover:text-danger disabled:opacity-40"
                            >
                              Hapus
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </section>
        )}
      </div>
  );

  if (embedded) {
    return content;
  }

  return (
    <AppShell
      title="Riwayat Transaksi"
      subtitle={householdName}
      headerAction={
        <Link
          href="/transaksi/baru"
          className="inline-flex min-h-[44px] items-center rounded-full bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E338C]"
        >
          + Catat Baru
        </Link>
      }
    >
      {content}
    </AppShell>
  );
}
