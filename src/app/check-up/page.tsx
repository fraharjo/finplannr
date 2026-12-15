import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { CheckUpRatioCard } from '@/components/check-up/CheckUpRatioCard';
import { CheckUpSimulator } from '@/components/check-up/CheckUpSimulator';
import { toRatioInput } from '@/lib/finance/resume';
import {
  buildPeriodQuery,
  clampPeriodParams,
  formatIndonesianMonthYear,
  getJakartaYearMonth,
} from '@/lib/actions/entries-rules';
import { getPriorityRatioIdsForGoals } from '@/lib/actions/household-rules';
import { loadDashboardData } from '@/lib/finance/dashboard-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Financial Check Up | FinPlannr',
};

interface CheckUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getScoreHeadlineCopy(numerator: number, denominator: number): string {
  if (denominator === 0) {
    return 'Isi data cashflow dan kekayaan dulu agar 8 rasio kesehatan keuangan keluarga bisa dihitung.';
  }
  if (numerator === denominator) {
    return 'Semua rasio yang terhitung sudah berada di posisi aman. Pertahankan kebiasaan baik ini.';
  }
  if (numerator >= Math.ceil(denominator / 2)) {
    return 'Fondasi keuangan keluarga sudah cukup kuat. Fokus bereskan rasio yang masih kuning di bawah.';
  }
  return 'Tidak perlu panik, mulai benahi satu per satu dari daftar paling atas.';
}

export default async function CheckUpPage({ searchParams }: CheckUpPageProps) {
  const resolved = await searchParams;
  if (resolved.detail !== '1') {
    redirect('/');
  }
  const fallback = getJakartaYearMonth();
  const { year, month } = clampPeriodParams(
    resolved.year,
    resolved.month,
    fallback,
  );

  const result = await loadDashboardData({ year, month });

  if (result.status === 'unauthenticated') {
    redirect('/login?next=/check-up');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;
  const { checkUp, resume } = data;
  const periodLabel = formatIndonesianMonthYear(data.year, data.month);
  const periodQuery = buildPeriodQuery(
    resolved.year,
    resolved.month,
    { year: data.year, month: data.month },
    fallback,
  );

  const kurangCount = checkUp.ratios.filter((r) => r.status === 'kurang').length;
  const amanCount = checkUp.ratios.filter((r) => r.status === 'aman').length;
  const uncomputableCount = checkUp.ratios.filter(
    (r) => r.status === 'uncomputable',
  ).length;
  const hasDebtConsistencyGap =
    resume.cashflow.totalDebtInstallment > 0 && resume.neraca.totalDebt === 0;
  const priorityRatioIds = getPriorityRatioIdsForGoals(
    data.onboardingMeta.primaryGoals,
  );
  const sortedRatios = [...checkUp.ratios].sort((a, b) => {
    const aPriority = priorityRatioIds.has(a.id) ? 0 : 1;
    const bPriority = priorityRatioIds.has(b.id) ? 0 : 1;
    return aPriority - bPriority;
  });

  return (
    <AppShell
      title="Financial Check Up"
      subtitle={`${data.householdName} · ${periodLabel}`}
    >
      <div className="space-y-4">
        {/* Hero Score Card */}
        <section
          aria-label="Skor Financial Check Up"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-text-secondary">
                Hasil Evaluasi 8 Rasio Keuangan
              </p>
              <h2 className="mt-1 text-[28px] font-bold tracking-tight text-text-primary tabular-nums">
                Skor kamu {checkUp.scoreNumerator} dari {checkUp.scoreDenominator}
              </h2>
            </div>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-text-secondary">
            {getScoreHeadlineCopy(
              checkUp.scoreNumerator,
              checkUp.scoreDenominator,
            )}
          </p>

          <div className="mt-4 flex flex-wrap gap-2 border-t border-border pt-3 text-xs font-semibold">
            {kurangCount > 0 && (
              <span className="rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[#92400E] tabular-nums">
                {kurangCount} perlu dibenahi
              </span>
            )}
            {amanCount > 0 && (
              <span className="rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[#065F46] tabular-nums">
                {amanCount} aman
              </span>
            )}
            {uncomputableCount > 0 && (
              <span className="rounded-full border border-border bg-canvas px-2.5 py-1 text-text-secondary tabular-nums">
                {uncomputableCount} belum bisa dihitung
              </span>
            )}
          </div>
        </section>

        {hasDebtConsistencyGap && (
          <section
            role="status"
            aria-label="Pengingat konsistensi data utang"
            className="rounded-[var(--radius-card)] border border-status-warn/40 bg-[#FFFBEB] p-4"
          >
            <p className="text-xs font-bold text-[#92400E]">
              Data utang belum tercatat di Kekayaan
            </p>
            <p className="mt-1 text-xs leading-relaxed text-[#92400E]">
              Kamu mencatat cicilan bulanan di Cashflow, tapi sisa pokok utang
              di Kekayaan masih Rp 0. Lengkapi sisa utang supaya rasio Utang vs
              Aset lebih akurat.
            </p>
            <Link
              href={`/kekayaan?year=${data.year}&month=${data.month}&from=checkup`}
              className="mt-2.5 inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-status-warn/40 bg-surface px-3 text-xs font-semibold text-[#92400E] transition-colors hover:bg-canvas"
            >
              Lengkapi Sisa Utang
            </Link>
          </section>
        )}

        <CheckUpSimulator
          baseInput={toRatioInput(resume)}
          baseScoreNumerator={checkUp.scoreNumerator}
          baseScoreDenominator={checkUp.scoreDenominator}
        />

        {/* All 8 Ratios (prioritized by onboarding goals, then kurang -> aman -> uncomputable) */}
        <section
          aria-label="Daftar 8 rasio keuangan"
          className="grid grid-cols-1 gap-3 md:grid-cols-2"
        >
          {sortedRatios.map((ratio) => (
            <CheckUpRatioCard
              key={ratio.id}
              ratio={ratio}
              year={data.year}
              month={data.month}
              isPriority={priorityRatioIds.has(ratio.id)}
            />
          ))}
        </section>

        {/* Supporting Navigation */}
        <div className="grid grid-cols-2 gap-2.5">
          <Link
            href={`/cashflow?year=${data.year}&month=${data.month}`}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:bg-canvas"
          >
            Atur Cashflow
          </Link>
          <Link
            href={`/kekayaan?year=${data.year}&month=${data.month}`}
            className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:bg-canvas"
          >
            Atur Kekayaan
          </Link>
        </div>

        <Link
          href={`/resume${periodQuery}`}
          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas px-4 text-xs font-semibold text-text-secondary transition-colors hover:border-accent/40 hover:text-text-primary"
        >
          Lihat Resume Lengkap
        </Link>
      </div>
    </AppShell>
  );
}
