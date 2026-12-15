import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { BerandaHeroAndScore } from '@/components/beranda/BerandaHeroAndScore';
import { CopyPreviousMonthButton } from '@/components/beranda/CopyPreviousMonthButton';
import { OnboardingChecklist } from '@/components/beranda/OnboardingChecklist';
import { QuickChatBar } from '@/components/beranda/QuickChatBar';
import { formatIndonesianMonthYear } from '@/lib/actions/entries-rules';
import {
  loadDashboardData,
  type RecentTransactionItem,
} from '@/lib/finance/dashboard-loader';
import {
  formatShortIndonesianDate,
  formatSignedRupiah,
} from '@/lib/finance/format-helpers';
import { formatRupiah } from '@/lib/format/rupiah';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Beranda | FinPlannr',
};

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
      return 'Pindah saldo';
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
      toneClass: 'text-status-safe',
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
          ? 'text-status-safe'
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
  const parts: string[] = [];
  if (tx.kind === 'transfer' && tx.walletName && tx.targetWalletName) {
    parts.push(`${tx.walletName} ke ${tx.targetWalletName}`);
  } else if (tx.paymentMethod === 'credit_card') {
    parts.push('Kartu Kredit');
  } else if (tx.walletName) {
    parts.push(tx.walletName);
  }
  parts.push(formatShortIndonesianDate(tx.txDate));
  return parts.join(' • ');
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
        <div className="space-y-4">
          <QuickChatBar />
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
        </div>
      </AppShell>
    );
  }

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

        <QuickChatBar />

        <BerandaHeroAndScore
          periodLabel={periodLabel}
          cashflow={data.resume.cashflow}
          checkUp={data.checkUp}
          actualTotalExpenses={data.realization.actualTotalExpenses}
          actualTotalIncome={data.realization.actualTotalIncome}
        />

        {/* Transaksi Terakhir */}
        <section
          aria-label="Transaksi terakhir"
          className="rounded-2xl border border-border/80 bg-surface p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-text-primary">
              Transaksi Terakhir
            </h2>
            <Link
              href="/cashflow?tab=riwayat"
              className="text-xs font-semibold text-accent hover:underline"
            >
              Lihat semua →
            </Link>
          </div>

          {data.recentTransactions.length === 0 ? (
            <div className="mt-3 rounded-xl border border-dashed border-border bg-canvas px-4 py-6 text-center">
              <p className="text-xs font-medium text-text-secondary">
                Belum ada transaksi bulan ini. Ketik di kotak Catat Cepat di
                atas atau tekan tombol + di bawah.
              </p>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-border/80">
              {data.recentTransactions.map((tx) => {
                const amountDisplay = formatRecentTxAmount(tx);
                const isIncome = tx.kind === 'income';
                return (
                  <li
                    key={tx.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        aria-hidden="true"
                        className={[
                          'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold',
                          isIncome
                            ? 'bg-emerald-50 text-status-safe'
                            : 'bg-canvas text-text-secondary',
                        ].join(' ')}
                      >
                        {isIncome ? '↙' : '↗'}
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-text-primary">
                          {formatRecentTxLabel(tx)}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-text-secondary">
                          {formatRecentTxMeta(tx)}
                        </p>
                      </div>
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
      </div>
    </AppShell>
  );
}
