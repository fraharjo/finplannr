import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TargetAndRecurringView } from '@/components/goals/TargetAndRecurringView';
import { getJakartaYearMonth } from '@/lib/actions/entries-rules';
import { listGoals } from '@/lib/actions/goals';
import { listRecurringBills } from '@/lib/actions/recurring';
import { loadDashboardData } from '@/lib/finance/dashboard-loader';
import { toRatioInput } from '@/lib/finance/resume';
import { loadTransactionsPageData } from '@/lib/finance/transactions-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Target & Rutin | FinPlannr',
};

interface GoalsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function GoalsPage({ searchParams }: GoalsPageProps) {
  const resolved = await searchParams;
  const preset = typeof resolved.preset === 'string' ? resolved.preset : null;
  const initialTab = resolved.tab === 'rutin' ? 'rutin' : 'target';

  const { year, month } = getJakartaYearMonth();
  const [dashboard, goalsState, recurringState, txPage] = await Promise.all([
    loadDashboardData({ year, month }),
    listGoals(),
    listRecurringBills(),
    loadTransactionsPageData(),
  ]);

  if (dashboard.status === 'unauthenticated') {
    redirect('/login?next=/goals');
  }
  if (dashboard.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { neraca } = dashboard.data.resume;
  const ratioInput = toRatioInput(dashboard.data.resume);
  const suggestedEmergencyFundTarget = ratioInput.monthlyExpensesExclSavings * 6;
  const wallets = txPage.status === 'ready' ? txPage.data.wallets : [];

  return (
    <TargetAndRecurringView
      householdName={dashboard.data.householdName}
      initialTab={initialTab}
      initialGoals={goalsState.goals}
      goalsMigrationPending={goalsState.migrationPending}
      suggestedEmergencyFundTarget={suggestedEmergencyFundTarget}
      currentLiquidAssets={neraca.assetLiquid}
      initialPreset={preset}
      initialBills={recurringState.bills}
      recurringMigrationPending={recurringState.migrationPending}
      wallets={wallets}
    />
  );
}
