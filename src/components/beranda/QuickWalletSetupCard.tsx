'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import { adjustWalletBalance } from '@/lib/actions/transactions';

interface QuickWalletSetupCardProps {
  walletId: string;
  walletName: string;
  currentBalance: number;
  version: number;
}

/**
 * Inline starter card allowing new users to set their initial wallet balance
 * right from Beranda without navigating away.
 */
export function QuickWalletSetupCard({
  walletId,
  walletName,
  currentBalance,
  version,
}: QuickWalletSetupCardProps) {
  const router = useRouter();
  const [balance, setBalance] = useState<number>(Math.max(0, currentBalance));
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSaving) return;

    setError(null);
    setSavedNotice(null);
    setIsSaving(true);

    try {
      const result = await adjustWalletBalance({
        walletId,
        actualBalance: balance,
        expectedVersion: version,
      });

      if (!result.ok) {
        setError(result.error ?? 'Gagal menyimpan saldo awal dompet.');
        setIsSaving(false);
        return;
      }

      setSavedNotice('Saldo awal dompet tersimpan.');
      setIsSaving(false);
      router.refresh();
    } catch {
      setError('Terjadi kendala jaringan. Coba lagi sebentar.');
      setIsSaving(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-label="Atur saldo awal dompet"
      className="rounded-[var(--radius-card)] border border-accent/25 bg-[#EFF6FF]/60 p-4"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-accent">Langkah Cepat</p>
          <h3 className="mt-0.5 text-sm font-bold text-text-primary">
            Isi saldo awal {walletName}
          </h3>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            Biar langsung siap catat pemasukan &amp; pengeluaran harian tanpa mulai
            dari nol.
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="flex-1">
          <RupiahInput
            id="quick-wallet-balance"
            name="quickWalletBalance"
            label={`Saldo saat ini (${walletName})`}
            value={balance}
            onChange={(val) => {
              setBalance(val);
              setError(null);
              setSavedNotice(null);
            }}
            disabled={isSaving}
          />
        </div>
        <button
          type="submit"
          disabled={isSaving}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
        >
          {isSaving ? 'Menyimpan...' : 'Simpan Saldo'}
        </button>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs font-medium text-[#991B1B]">
          {error}
        </p>
      )}
      {savedNotice && (
        <p role="status" className="mt-2 text-xs font-medium text-[#065F46]">
          {savedNotice}
        </p>
      )}
    </form>
  );
}
