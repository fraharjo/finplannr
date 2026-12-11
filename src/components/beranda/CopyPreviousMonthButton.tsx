'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { formatIndonesianMonthYear } from '@/lib/actions/entries-rules';
import { copyPreviousMonthSnapshot } from '@/lib/actions/snapshots';

export interface CopyPreviousMonthButtonProps {
  targetYear: number;
  targetMonth: number;
  previousYear: number;
  previousMonth: number;
}

export function CopyPreviousMonthButton({
  targetYear,
  targetMonth,
  previousYear,
  previousMonth,
}: CopyPreviousMonthButtonProps) {
  const router = useRouter();
  const [isRefreshing, startTransition] = useTransition();
  const [isCopying, setIsCopying] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const prevLabel = formatIndonesianMonthYear(previousYear, previousMonth);
  const targetLabel = formatIndonesianMonthYear(targetYear, targetMonth);
  const busy = isCopying || isRefreshing;

  async function handleCopy() {
    if (busy) {
      return;
    }
    setIsCopying(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const result = await copyPreviousMonthSnapshot(targetYear, targetMonth);
      if (!result.ok) {
        setErrorMessage(
          result.error ?? 'Gagal menyalin data dari bulan lalu.',
        );
        return;
      }

      const totalAffected =
        (result.copiedCount ?? 0) + (result.updatedCount ?? 0);
      setSuccessMessage(
        totalAffected > 0
          ? `${totalAffected} pos dari ${prevLabel} berhasil disalin ke ${targetLabel}.`
          : `Data ${targetLabel} sudah sinkron dengan ${prevLabel}.`,
      );
      startTransition(() => {
        router.refresh();
      });
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan saat menyalin data.');
    } finally {
      setIsCopying(false);
    }
  }

  return (
    <section
      aria-label="Salin data bulan lalu"
      className="rounded-[var(--radius-card)] border border-accent/25 bg-surface p-4"
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-text-primary">
            Mulai bulan {targetLabel} lebih cepat
          </h2>
          <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
            Salin pos cashflow bulanan dan neraca dari {prevLabel} tanpa mengulang dari nol.
          </p>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          disabled={busy}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
        >
          {busy ? 'Menyalin...' : 'Salin dari bulan lalu'}
        </button>
      </div>

      {errorMessage && (
        <p
          role="alert"
          className="mt-2.5 rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
        >
          {errorMessage}
        </p>
      )}

      {successMessage && (
        <p
          role="status"
          className="mt-2.5 rounded-[var(--radius-control)] border border-status-safe/30 bg-[#ECFDF5] px-3 py-2 text-xs font-medium text-[#065F46]"
        >
          {successMessage}
        </p>
      )}
    </section>
  );
}
