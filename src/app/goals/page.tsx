import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { GoalsView } from '@/components/goals/GoalsView';
import { getJakartaYearMonth } from '@/lib/actions/entries-rules';
import { listGoals } from '@/lib/actions/goals';
import { loadDashboardData } from '@/lib/finance/dashboard-loader';
import { toRatioInput } from '@/lib/finance/resume';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tujuan Keuangan | FinPlannr',
};

interface GoalsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function GoalsPage({ searchParams }: GoalsPageProps) {
  const resolved = await searchParams;
  const preset =
    typeof resolved.preset === 'string' ? resolved.preset : null;

  const { year, month } = getJakartaYearMonth();
  const [dashboard, goalsState] = await Promise.all([
    loadDashboardData({ year, month }),
    listGoals(),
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

  return (
    <AppShell
      title="Tujuan Keuangan"
      subtitle={`${dashboard.data.householdName} · Target tabungan & estimasi bulanan`}
    >
      <GoalsView
        initialGoals={goalsState.goals}
        migrationPending={goalsState.migrationPending}
        suggestedEmergencyFundTarget={suggestedEmergencyFundTarget}
        currentLiquidAssets={neraca.assetLiquid}
        initialPreset={preset}
      />
    </AppShell>
  );
}
