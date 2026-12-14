import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PrintResumeButton } from '@/components/PrintResumeButton';
import {
  buildPeriodQuery,
  clampPeriodParams,
  formatIndonesianMonthYear,
  getJakartaYearMonth,
} from '@/lib/actions/entries-rules';
import { loadDashboardData } from '@/lib/finance/dashboard-loader';
import {
  formatPercentShare,
  formatSignedRupiah,
  getStatusPillClasses,
} from '@/lib/finance/format-helpers';
import type { EvaluationStatus } from '@/lib/finance/types';
import { formatRupiah } from '@/lib/format/rupiah';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Resume Keuangan | FinPlannr',
};

interface ResumePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getBucketStatusLabel(status: EvaluationStatus): string {
  if (status === 'aman') {
    return 'Sesuai';
  }
  if (status === 'kurang') {
    return 'Perlu dicek';
  }
  return 'Belum dihitung';
}

export default async function ResumePage({ searchParams }: ResumePageProps) {
  const resolved = await searchParams;
  const fallback = getJakartaYearMonth();
  const { year, month } = clampPeriodParams(
    resolved.year,
    resolved.month,
    fallback,
  );

  const result = await loadDashboardData({ year, month });

  if (result.status === 'unauthenticated') {
    redirect('/login?next=/resume');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;
  const { neraca, cashflow, buckets } = data.resume;
  const periodLabel = formatIndonesianMonthYear(data.year, data.month);
  const isCashflowNegative = cashflow.remainingCashflow < 0;
  const periodQuery = buildPeriodQuery(
    resolved.year,
    resolved.month,
    { year: data.year, month: data.month },
    fallback,
  );

  const assetSections = [
    {
      label: 'Aset Lancar',
      amount: neraca.assetLiquid,
      share: neraca.assetLiquidShare,
    },
    {
      label: 'Aset Investasi',
      amount: neraca.assetInvest,
      share: neraca.assetInvestShare,
    },
    {
      label: 'Aset Tidak Lancar',
      amount: neraca.assetNonLiquid,
      share: neraca.assetNonLiquidShare,
    },
  ];

  const debtSections = [
    {
      label: 'Utang Jangka Pendek',
      amount: neraca.debtShort,
      share: neraca.debtShortShare,
    },
    {
      label: 'Utang Jangka Panjang',
      amount: neraca.debtLong,
      share: neraca.debtLongShare,
    },
  ];

  return (
    <AppShell
      title="Resume"
      subtitle={`${data.householdName} · ${periodLabel}`}
      headerAction={<PrintResumeButton />}
    >
      <div className="space-y-4">
        {/* Section 1: Net Worth Breakdown (5 Neraca sections) */}
        <section
          aria-label="Ringkasan dan rincian kekayaan bersih"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">
              Kekayaan Bersih (5 Kelompok Neraca)
            </h2>
            <Link
              href={`/kekayaan?year=${data.year}&month=${data.month}`}
              className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
            >
              Ubah
            </Link>
          </div>

          <p
            className={[
              'text-[28px] font-bold tracking-tight tabular-nums',
              neraca.netWorth < 0 ? 'text-status-danger' : 'text-text-primary',
            ].join(' ')}
          >
            {formatSignedRupiah(neraca.netWorth)}
          </p>

          <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div>
              <dt className="text-xs text-text-secondary">Total Aset</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(neraca.totalAssets)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-text-secondary">Total Utang</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(neraca.totalDebt)}
              </dd>
            </div>
          </dl>

          <div className="mt-4 space-y-3 border-t border-border pt-3">
            <div>
              <p className="text-xs font-semibold text-text-secondary">
                Rincian Aset (3 Kelompok)
              </p>
              <ul className="mt-1.5 divide-y divide-border">
                {assetSections.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 text-text-primary">{item.label}</span>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="font-semibold text-text-primary">
                        Rp {formatRupiah(item.amount)}
                      </span>
                      <span className="ml-2 text-xs text-text-secondary">
                        {item.share === null
                          ? '0%'
                          : formatPercentShare(item.share)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="border-t border-border pt-3">
              <p className="text-xs font-semibold text-text-secondary">
                Rincian Utang (2 Kelompok)
              </p>
              <ul className="mt-1.5 divide-y divide-border">
                {debtSections.map((item) => (
                  <li
                    key={item.label}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="min-w-0 text-text-primary">{item.label}</span>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="font-semibold text-text-primary">
                        Rp {formatRupiah(item.amount)}
                      </span>
                      <span className="ml-2 text-xs text-text-secondary">
                        {item.share === null
                          ? '0%'
                          : formatPercentShare(item.share)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Section 2: Monthly Cashflow Breakdown (5 buckets vs benchmarks) */}
        <section
          aria-label="Rincian cashflow bulanan vs benchmark"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-text-primary">
              Cashflow Bulanan vs Benchmark
            </h2>
            <Link
              href={`/cashflow?year=${data.year}&month=${data.month}`}
              className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
            >
              Ubah
            </Link>
          </div>

          <dl className="mt-2 grid grid-cols-2 gap-3 rounded-[var(--radius-control)] border border-border bg-canvas p-3">
            <div className="min-w-0">
              <dt className="text-xs text-text-secondary">Penghasilan</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(cashflow.totalIncome)}
              </dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-text-secondary">Keluar</dt>
              <dd className="mt-0.5 text-sm font-bold text-text-primary tabular-nums">
                Rp {formatRupiah(cashflow.totalOutflow)}
              </dd>
            </div>
            <div className="col-span-2 flex items-baseline justify-between gap-2 border-t border-border pt-2.5">
              <dt className="text-xs font-medium text-text-secondary">Sisa</dt>
              <dd
                className={[
                  'text-sm font-bold tabular-nums',
                  isCashflowNegative
                    ? 'text-status-danger'
                    : 'text-[#065F46]',
                ].join(' ')}
              >
                {formatSignedRupiah(cashflow.remainingCashflow)}
              </dd>
            </div>
          </dl>

          {isCashflowNegative && (
            <div
              role="alert"
              className="mt-3 rounded-[var(--radius-control)] border border-[#DC2626] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]"
            >
              Pengeluaran dan tabungan bulanan melebihi penghasilan sebesar Rp{' '}
              <span className="font-semibold tabular-nums">
                {formatRupiah(Math.abs(cashflow.remainingCashflow))}
              </span>
              .
            </div>
          )}

          <ul className="mt-4 space-y-3.5">
            {buckets.map((bucket) => {
              const barWidth =
                bucket.percentage === null
                  ? 0
                  : Math.min(100, Math.max(0, Math.round(bucket.percentage)));
              return (
                <li
                  key={bucket.key}
                  className="rounded-[var(--radius-control)] border border-border bg-canvas p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-text-primary">
                        {bucket.label}
                      </p>
                      <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                        Rp {formatRupiah(bucket.amount)} · Target{' '}
                        {bucket.benchmarkLabel}
                      </p>
                    </div>
                    <span
                      className={[
                        'shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                        getStatusPillClasses(bucket.status),
                      ].join(' ')}
                    >
                      {getBucketStatusLabel(bucket.status)}
                    </span>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="h-2 flex-1 overflow-hidden rounded-full bg-surface"
                    >
                      <div
                        className={[
                          'h-full rounded-full',
                          bucket.status === 'aman'
                            ? 'bg-status-safe'
                            : bucket.status === 'kurang'
                              ? 'bg-status-warn'
                              : 'bg-border',
                        ].join(' ')}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                    <span className="shrink-0 text-xs font-bold text-text-primary tabular-nums">
                      {bucket.displayPercentage}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
            <span className="text-text-secondary">
              Premi Asuransi (masuk pengeluaran, di luar tabungan murni)
            </span>
            <span className="shrink-0 font-semibold text-text-primary tabular-nums">
              Rp {formatRupiah(cashflow.totalInsurance)}
            </span>
          </div>
        </section>

        {/* Bottom Actions */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <Link
            href={`/check-up${periodQuery}`}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
          >
            Buka Financial Check Up
          </Link>
          <Link
            href="/"
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-primary transition-colors hover:border-accent/40 hover:bg-canvas"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
