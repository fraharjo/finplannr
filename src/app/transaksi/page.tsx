import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { TransactionsHistoryView } from '@/components/transaksi/TransactionsHistoryView';
import { loadTransactionsPageData } from '@/lib/finance/transactions-loader';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Riwayat Transaksi | FinPlannr',
};

export default async function TransaksiPage() {
  const result = await loadTransactionsPageData();

  if (result.status === 'unauthenticated') {
    redirect('/login?next=/transaksi');
  }
  if (result.status === 'no_household') {
    redirect('/onboarding/create-household');
  }

  return (
    <TransactionsHistoryView
      householdName={result.data.householdName}
      wallets={result.data.wallets}
      transactions={result.data.transactions}
    />
  );
}
