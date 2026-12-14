import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { CopyPreviousMonthButton } from '@/components/beranda/CopyPreviousMonthButton';
import { OnboardingChecklist } from '@/components/beranda/OnboardingChecklist';
import { formatIndonesianMonthYear } from '@/lib/actions/entries-rules';
import {
  loadDashboardData,
  type RecentTransactionItem,
} from '@/lib/finance/dashboard-loader';
import {
  formatShortIndonesianDate,
  formatSignedRupiah,
  getStatusPillClasses,
} from '@/lib/finance/format-helpers';
import type { RatioId } from '@/lib/finance/types';
import { formatRupiah } from '@/lib/format/rupiah';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Beranda | FinPlannr',
};

const KEY_RATIO_SPECS: ReadonlyArray<{ id: RatioId; shortLabel: string }> = [
  { id: 'liquidity', shortLabel: 'Dana darurat' },
  { id: 'savings', shortLabel: 'Tabungan' },
  { id: 'debt_service', shortLabel: 'Cicilan' },
  { id: 'invest_to_net_worth', shortLabel: 'Investasi' },
];

function formatRecentTxLabel(tx: RecentTransactionItem): string {
  if (tx.merchantOrNote) {
    return tx.merchantOrNote;
  }
  if (tx.entryName) {
    return tx.entryName;
  }
  switch (tx.kind) {
    case 'income':
      return 'Pemasukan';
    case 'expense':
      return 'Pengeluaran';
    case 'transfer':
      return 'Tarik tunai';
    case 'cc_payment':
      return 'Bayar kartu kredit';
    case 'adjustment':
      return 'Penyesuaian saldo';
  }
}

function formatRecentTxAmount(tx: RecentTransactionItem): {
  text: string;
  toneClass: string;
} {
  if (tx.kind === 'income') {
    return {
      text: `+Rp ${formatRupiah(tx.amount)}`,
      toneClass: 'text-[#065F46]',
    };
  }
  if (tx.kind === 'expense') {
    return {
      text: `-Rp ${formatRupiah(tx.amount)}`,
      toneClass: 'text-status-danger',
    };
  }
  if (tx.kind === 'adjustment') {
    return {
      text:
        tx.amount > 0
          ? `+Rp ${formatRupiah(tx.amount)}`
          : formatSignedRupiah(tx.amount),
      toneClass:
        tx.amount > 0
          ? 'text-[#065F46]'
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

function formatRecentTxMeta(tx: RecentTransactionItem): string {
  const parts = [formatShortIndonesianDate(tx.txDate)];
  if (tx.kind === 'transfer' && tx.walletName && tx.targetWalletName) {
    parts.push(`${tx.walletName} ke ${tx.targetWalletName}`);
  } else if (tx.paymentMethod === 'credit_card') {
    parts.push('Kartu Kredit');
  } else if (tx.walletName) {
    parts.push(tx.walletName);
  }
  if (tx.entryName && tx.merchantOrNote) {
    parts.push(tx.entryName);
  }
  return parts.join(' · ');
}

export default async function BerandaPage() {
  const result = await loadDashboardData();

  if (result.status === 'unauthenticated') {
    redirect('/login');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;
  const periodLabel = formatIndonesianMonthYear(data.year, data.month);
  const isInitialEmpty =
    !data.hasFilledCashflow && !data.hasNonZeroNeracaOrWallet;

  if (isInitialEmpty) {
    return (
      <AppShell title="Beranda" subtitle={`${data.householdName} · ${periodLabel}`}>
        <OnboardingChecklist
          householdName={data.householdName}
          year={data.year}
          month={data.month}
          canCopyPreviousMonth={data.canCopyPreviousMonth}
          previousPeriod={data.previousPeriod}
          workspaceMode={data.workspaceMode}
          primaryGoals={data.onboardingMeta.primaryGoals}
          primaryWallet={data.primaryWallet}
        />
      </AppShell>
    );
  }

  const { cashflow, neraca } = data.resume;
  const isCashflowNegative = cashflow.remainingCashflow < 0;
  const keyRatios = KEY_RATIO_SPECS.map((spec) => ({
    ...spec,
    ratio: data.checkUp.ratios.find((r) => r.id === spec.id),
  })).filter((item) => item.ratio !== undefined);

  const trackedPlanDenom =
    data.realization.totalPlannedForTracked > 0
      ? data.realization.totalPlannedForTracked
      : data.realization.totalPlannedOutflow;
  const realizationPct =
    trackedPlanDenom > 0
      ? Math.min(
          100,
          Math.round((data.realization.totalActual / trackedPlanDenom) * 100),
        )
      : 0;
  const isRealizationOverPlan =
    trackedPlanDenom > 0 && data.realization.totalActual > trackedPlanDenom;

  return (
    <AppShell title="Beranda" subtitle={`${data.householdName} · ${periodLabel}`}>
      <div className="space-y-4">
        {data.canCopyPreviousMonth && (
          <CopyPreviousMonthButton
            targetYear={data.year}
            targetMonth={data.month}
            previousYear={data.previousPeriod.year}
            previousMonth={data.previousPeriod.month}
          />
        )}

        <div className="space-y-4 lg:grid lg:grid-cols-12 lg:items-start lg:gap-6 lg:space-y-0">
          <div className="space-y-4 lg:col-span-6">
        {/* Primary Focal Hero: Sisa Cashflow Bulan Ini (clickable card -> /cashflow) */}
        <section
          aria-label="Ringkasan cashflow bulan ini"
          className="relative rounded-[var(--radius-card)] border border-border bg-surface p-4 transition-colors hover:border-accent/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-text-secondary">
              Sisa Cashflow {periodLabel}
            </span>
            <Link
              href="/cashflow"
              className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent after:absolute after:inset-0 after:content-[''] hover:underline"
            >
              Atur Cashflow
            </Link>
          </div>

          <p
            className={[
              'text-[28px] font-bold tracking-tight tabular-nums',
              isCashflowNegative
                ? 'text-status-danger'
                : cashflow.remainingCashflow > 0
                  ? 'text-status-safe'
                  : 'text-text-primary',
            ].join(' ')}
          >
            {formatSignedRupiah(cashflow.remainingCashflow)}
          </p>

          {isCashflowNegative && (
            <div
              role="alert"
              className="mt-3 rounded-[var(--radius-control)] border border-[#DC2626] bg-[#FEF2F2] px-3.5 py-2.5 text-xs leading-relaxed text-[#991B1B]"
            >
              <p className="font-bold">Cashflow bulan ini defisit</p>
              <p className="mt-0.5 tabular-nums">
                Rencana pengeluaran dan tabungan melebihi penghasilan sebesar Rp{' '}
                {formatRupiah(Math.abs(cashflow.remainingCashflow))}. Sesuaikan
                pos pengeluaran agar arus kas tetap seimbang.
              </p>
            </div>
          )}

          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs text-text-secondary">Penghasilan</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(cashflow.totalIncome)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">
                Keluar &amp; Tabungan
              </dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(cashflow.totalOutflow)}
              </dd>
            </div>
          </dl>

          {data.realization.hasLinkedExpenses && (
            <div className="mt-3 border-t border-border pt-3">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-text-primary">
                  Realisasi Pengeluaran vs Rencana
                </span>
                <span className="text-xs font-semibold text-text-secondary tabular-nums">
                  Rp {formatRupiah(data.realization.totalActual)}
                  {trackedPlanDenom > 0
                    ? ` / Rp ${formatRupiah(trackedPlanDenom)}`
                    : ''}
                </span>
              </div>

              {trackedPlanDenom > 0 && (
                <div
                  aria-hidden="true"
                  className="mt-2 h-2 w-full overflow-hidden rounded-full bg-canvas"
                >
                  <div
                    className={[
                      'h-full rounded-full transition-all',
                      isRealizationOverPlan ? 'bg-status-danger' : 'bg-accent',
                    ].join(' ')}
                    style={{ width: `${realizationPct}%` }}
                  />
                </div>
              )}

              <ul className="mt-2.5 space-y-1.5">
                {data.realization.items.slice(0, 4).map((item) => {
                  const over =
                    item.plannedAmount > 0 &&
                    item.actualAmount > item.plannedAmount;
                  return (
                    <li
                      key={item.entryId}
                      className="flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="min-w-0 truncate text-text-secondary">
                        {item.entryName}
                      </span>
                      <span
                        className={[
                          'shrink-0 font-semibold tabular-nums',
                          over ? 'text-status-danger' : 'text-text-primary',
                        ].join(' ')}
                      >
                        Rp {formatRupiah(item.actualAmount)}
                        {item.plannedAmount > 0
                          ? ` / Rp ${formatRupiah(item.plannedAmount)}`
                          : ''}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </section>

        {/* Kekayaan Bersih (clickable card -> /kekayaan) */}
        <section
          aria-label="Ringkasan kekayaan bersih"
          className="relative rounded-[var(--radius-card)] border border-border bg-surface p-4 transition-colors hover:border-accent/40"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-text-secondary">
              Kekayaan Bersih
            </span>
            <Link
              href="/kekayaan"
              className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent after:absolute after:inset-0 after:content-[''] hover:underline"
            >
              Lihat Neraca
            </Link>
          </div>

          <p
            className={[
              'text-2xl font-bold tracking-tight tabular-nums',
              neraca.netWorth < 0 ? 'text-status-danger' : 'text-text-primary',
            ].join(' ')}
          >
            {formatSignedRupiah(neraca.netWorth)}
          </p>

          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs text-text-secondary">Aset</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(neraca.totalAssets)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">Utang</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(neraca.totalDebt)}
              </dd>
            </div>
          </dl>
        </section>
          </div>

          <div className="space-y-4 lg:col-span-6">
        {/* 4 Key Financial Ratios + Resume & Check Up Links */}
        <section
          aria-label="Rasio keuangan utama"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">
              4 Rasio Utama
            </h2>
            <Link
              href="/check-up"
              className="inline-flex min-h-[44px] items-center rounded-full border border-border bg-canvas px-3 text-xs font-semibold text-accent tabular-nums transition-colors hover:border-accent"
            >
              Skor {data.checkUp.scoreLabel}
            </Link>
          </div>

          <ul className="mt-3 divide-y divide-border">
            {keyRatios.map(({ id, shortLabel, ratio }) => {
              if (!ratio) {
                return null;
              }
              return (
                <li
                  key={id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-text-primary">
                      {shortLabel}
                    </p>
                    <p className="truncate text-xs text-text-secondary tabular-nums">
                      Target {ratio.benchmarkLabel}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {ratio.status !== 'uncomputable' && (
                      <span className="text-sm font-bold text-text-primary tabular-nums">
                        {ratio.displayValue}
                      </span>
                    )}
                    <span
                      className={[
                        'rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                        getStatusPillClasses(ratio.status),
                      ].join(' ')}
                    >
                      {ratio.status === 'uncomputable'
                        ? ratio.displayValue
                        : ratio.statusLabel}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-border pt-3">
            <Link
              href="/resume"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm font-semibold text-text-primary transition-colors hover:border-accent/40 hover:bg-surface"
            >
              Resume
            </Link>
            <Link
              href="/check-up"
              className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] bg-accent px-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              Check Up
            </Link>
          </div>
        </section>

        {/* Transaksi Terakhir */}
        <section
          aria-label="Transaksi terakhir"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">
              Transaksi Terakhir
            </h2>
            <div className="flex items-center gap-3">
              <Link
                href="/transaksi"
                className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-text-secondary hover:text-accent hover:underline"
              >
                Lihat semua
              </Link>
              <Link
                href="/transaksi/baru"
                className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
              >
                Catat Baru
              </Link>
            </div>
          </div>

          {data.recentTransactions.length === 0 ? (
            <div className="mt-2 rounded-[var(--radius-control)] border border-dashed border-border bg-canvas px-3.5 py-4 text-center">
              <p className="text-xs text-text-secondary">
                Belum ada transaksi tercatat. Gunakan tombol + di bawah untuk mencatat pemasukan, pengeluaran, atau tarik tunai.
              </p>
            </div>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {data.recentTransactions.map((tx) => {
                const amountDisplay = formatRecentTxAmount(tx);
                return (
                  <li
                    key={tx.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-text-primary">
                        {formatRecentTxLabel(tx)}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-text-secondary">
                        {formatRecentTxMeta(tx)}
                      </p>
                    </div>
                    <span
                      className={[
                        'shrink-0 text-sm font-bold tabular-nums',
                        amountDisplay.toneClass,
                      ].join(' ')}
                    >
                      {amountDisplay.text}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Tujuan Keuangan & Tagihan Rutin Quick Cards */}
        <section className="grid gap-3 sm:grid-cols-2">
          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-xs">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-text-primary">
                Tujuan Keuangan
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Target Dana Darurat, DP rumah, & tabungan bulanan.
              </p>
            </div>
            <Link
              href="/goals"
              className="inline-flex min-h-[40px] shrink-0 items-center rounded-full bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E338C]"
            >
              Buka →
            </Link>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] border border-border bg-surface p-4 shadow-xs">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-text-primary">
                Tagihan & Cicilan
              </h2>
              <p className="mt-0.5 text-xs text-text-secondary">
                Pengingat jatuh tempo, tenor cicilan, & catat 1-klik.
              </p>
            </div>
            <Link
              href="/rutin"
              className="inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-border bg-canvas px-3.5 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent"
            >
              Buka →
            </Link>
          </div>
        </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
