import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CashflowView } from '@/components/cashflow/CashflowView';
import {
  clampPeriodParams,
  getJakartaYearMonth,
  type CashflowPeriod,
} from '@/lib/actions/entries-rules';
import { loadCashflowPageData } from '@/lib/finance/cashflow-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Cashflow | FinPlannr',
};

interface CashflowPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function CashflowPage({
  searchParams,
}: CashflowPageProps) {
  const resolvedParams = await searchParams;
  const fallback = getJakartaYearMonth();
  const { year, month } = clampPeriodParams(
    resolvedParams.year,
    resolvedParams.month,
    fallback,
  );

  const rawPeriod = Array.isArray(resolvedParams.period)
    ? resolvedParams.period[0]
    : resolvedParams.period;
  const initialPeriod: CashflowPeriod =
    rawPeriod === 'annual' ? 'annual' : 'monthly';

  const result = await loadCashflowPageData({ year, month });

  if (result.status === 'unauthenticated') {
    redirect('/login?next=/cashflow');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;

  const rawFrom = Array.isArray(resolvedParams.from)
    ? resolvedParams.from[0]
    : resolvedParams.from;

  return (
    <CashflowView
      key={`${data.snapshotId}-${data.year}`}
      householdName={data.householdName}
      snapshotId={data.snapshotId}
      year={data.year}
      month={data.month}
      initialPeriod={initialPeriod}
      initialCategories={data.categories}
      initialMonthlyEntries={data.monthlyEntries}
      initialAnnualEntries={data.annualEntries}
      actualMonthlyExpenseTotal={data.actualMonthlyExpenseTotal}
      fromCheckUp={rawFrom === 'checkup'}
      monthlyEstimateRange={data.monthlyEstimateRange}
      previousMonthEntries={data.previousMonthEntries}
      historicalNamesByCategory={data.historicalNamesByCategory}
    />
  );
}
