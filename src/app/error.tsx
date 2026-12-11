'use client';

import Link from 'next/link';
import { useEffect } from 'react';

interface GlobalSegmentErrorProps {
  error: unknown;
  retry?: () => void;
  reset?: () => void;
}

export default function AppError({
  error,
  retry,
  reset,
}: GlobalSegmentErrorProps) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  const digest =
    typeof error === 'object' &&
    error !== null &&
    'digest' in error &&
    typeof (error as { digest?: unknown }).digest === 'string'
      ? (error as { digest: string }).digest
      : null;

  function handleRetry() {
    if (retry) {
      retry();
      return;
    }
    reset?.();
  }

  return (
    <div className="min-h-dvh bg-canvas text-text-primary">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <section
          role="alert"
          className="rounded-[var(--radius-card)] border border-border bg-surface p-6"
        >
          <div className="flex items-center gap-3">
            <div
              aria-hidden="true"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] text-sm font-bold text-[#991B1B]"
            >
              !
            </div>
            <div>
              <p className="text-xs font-medium text-text-secondary">FinPlannr</p>
              <h1 className="text-lg font-bold tracking-[-0.015em] text-text-primary">
                Terjadi kendala saat memuat halaman
              </h1>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-text-secondary">
            Data keuangan rumah tangga tidak dapat dimuat saat ini karena gangguan
            koneksi atau server. Silakan coba muat ulang beberapa saat lagi.
          </p>

          {digest && (
            <p className="mt-3 rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2 text-xs text-text-secondary tabular-nums">
              Kode referensi: <span className="font-mono font-medium">{digest}</span>
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              Coba lagi
            </button>
            <Link
              href="/"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas"
            >
              Kembali ke Beranda
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
