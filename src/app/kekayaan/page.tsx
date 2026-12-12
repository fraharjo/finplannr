import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { NeracaView } from '@/components/kekayaan/NeracaView';
import {
  clampPeriodParams,
  getJakartaYearMonth,
} from '@/lib/actions/entries-rules';
import { loadNeracaPageData } from '@/lib/finance/neraca-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Kekayaan & Neraca | FinPlannr',
};

interface KekayaanPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function KekayaanPage({
  searchParams,
}: KekayaanPageProps) {
  const resolvedParams = await searchParams;
  const fallback = getJakartaYearMonth();
  const { year, month } = clampPeriodParams(
    resolvedParams.year,
    resolvedParams.month,
    fallback,
  );

  const result = await loadNeracaPageData({ year, month });

  if (result.status === 'unauthenticated') {
    redirect('/login?next=/kekayaan');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;

  const rawFrom = Array.isArray(resolvedParams.from)
    ? resolvedParams.from[0]
    : resolvedParams.from;

  return (
    <NeracaView
      key={`${data.snapshotId}-${data.year}-${data.month}`}
      householdName={data.householdName}
      snapshotId={data.snapshotId}
      year={data.year}
      month={data.month}
      isActiveMonth={data.isActiveMonth}
      initialCategories={data.categories}
      initialEntries={data.entries}
      initialWallets={data.wallets}
      fromCheckUp={rawFrom === 'checkup'}
      netWorthHistory={data.netWorthHistory}
      previousMonthNetWorth={data.previousMonthNetWorth}
    />
  );
}
