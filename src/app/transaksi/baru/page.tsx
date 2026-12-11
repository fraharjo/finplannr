import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { NewTransactionView } from '@/components/transaksi/NewTransactionView';
import { normalizeTransactionMode } from '@/lib/actions/transactions-rules';
import { loadNewTransactionPageData } from '@/lib/finance/neraca-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Catat Transaksi | FinPlannr',
};

interface NewTransactionPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function NewTransactionPage({
  searchParams,
}: NewTransactionPageProps) {
  const resolvedParams = await searchParams;
  const initialMode = normalizeTransactionMode(resolvedParams.mode);

  const result = await loadNewTransactionPageData();

  if (result.status === 'unauthenticated') {
    redirect(`/login?next=/transaksi/baru?mode=${initialMode}`);
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  const { data } = result;

  return (
    <Suspense fallback={null}>
      <NewTransactionView
        householdName={data.householdName}
        initialMode={initialMode}
        defaultTxDate={data.defaultTxDate}
        initialWallets={data.wallets}
        initialCreditCardDebtEntry={data.creditCardDebtEntry}
        cashflowCategories={data.cashflowCategories}
        cashflowEntries={data.cashflowEntries}
      />
    </Suspense>
  );
}
