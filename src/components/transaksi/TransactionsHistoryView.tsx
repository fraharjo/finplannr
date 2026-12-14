'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { formatShortIndonesianDate } from '@/lib/finance/format-helpers';
import type { TransactionKind } from '@/lib/actions/transactions-rules';
import type { OwnershipScope, WalletDTO } from '@/lib/actions/wallets-rules';
import type { TransactionHistoryItem } from '@/lib/finance/transactions-loader';
import { formatRupiah } from '@/lib/format/rupiah';

interface TransactionsHistoryViewProps {
  householdName: string;
  wallets: WalletDTO[];
  transactions: TransactionHistoryItem[];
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
  transactions,
}: TransactionsHistoryViewProps) {
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | TransactionKind>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | OwnershipScope>('all');
  const [walletFilter, setWalletFilter] = useState<string>('all');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (kindFilter !== 'all' && tx.kind !== kindFilter) return false;
      if (scopeFilter !== 'all' && tx.scope !== scopeFilter) return false;
      if (walletFilter !== 'all' && tx.walletId !== walletFilter) return false;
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
  }, [transactions, query, kindFilter, scopeFilter, walletFilter]);

  const totals = useMemo(() => {
    let income = 0;
    let expense = 0;
    for (const tx of filtered) {
      if (tx.kind === 'income') income += tx.amount;
      if (tx.kind === 'expense') expense += tx.amount;
    }
    return { income, expense };
  }, [filtered]);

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
      <div className="space-y-4">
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
                      {w.scope === 'personal' ? ' (Pribadi)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'Semua Kepemilikan' },
                { id: 'shared', label: 'Bersama' },
                { id: 'personal', label: 'Pribadi' },
              ] as const
            ).map((opt) => {
              const active = scopeFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setScopeFilter(opt.id)}
                  className={[
                    'min-h-[34px] rounded-full border px-3 text-[11px] font-semibold transition-colors',
                    active
                      ? 'border-accent bg-accent text-white'
                      : 'border-border bg-canvas text-text-secondary hover:text-text-primary',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              );
            })}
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

              return (
                <div
                  key={tx.id}
                  className="flex items-center justify-between gap-3 px-4 py-3.5"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="truncate text-sm font-bold text-text-primary">
                        {getTxTitle(tx)}
                      </p>
                      {tx.scope === 'personal' && (
                        <span className="shrink-0 rounded-full bg-canvas px-2 py-0.5 text-[10px] font-semibold text-accent">
                          Pribadi
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-text-secondary">
                      {metaParts.join(' · ')}
                    </p>
                  </div>
                  <span
                    className={[
                      'shrink-0 text-sm font-bold tabular-nums',
                      display.toneClass,
                    ].join(' ')}
                  >
                    {display.text}
                  </span>
                </div>
              );
            })}
          </section>
        )}
      </div>
    </AppShell>
  );
}
