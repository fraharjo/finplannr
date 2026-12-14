import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { RecurringBillsView } from '@/components/recurring/RecurringBillsView';
import { listRecurringBills } from '@/lib/actions/recurring';
import { loadTransactionsPageData } from '@/lib/finance/transactions-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tagihan & Cicilan | FinPlannr',
};

export default async function RecurringBillsPage() {
  const [txPage, recurringState] = await Promise.all([
    loadTransactionsPageData(),
    listRecurringBills(),
  ]);

  if (txPage.status === 'unauthenticated') {
    redirect('/login?next=/rutin');
  }
  if (txPage.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  return (
    <AppShell
      title="Tagihan & Cicilan"
      subtitle={`${txPage.data.householdName} · Pengingat rutin & tracker tenor`}
    >
      <RecurringBillsView
        initialBills={recurringState.bills}
        wallets={txPage.data.wallets}
        migrationPending={recurringState.migrationPending}
      />
    </AppShell>
  );
}
