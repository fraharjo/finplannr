'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import { adjustWalletBalance } from '@/lib/actions/transactions';
import { WALLET_TYPE_LABELS, type WalletDTO } from '@/lib/actions/wallets-rules';
import { formatRupiah } from '@/lib/format/rupiah';

export interface AdjustBalanceSheetProps {
  wallet: WalletDTO | null;
  wallets?: WalletDTO[];
  onSelectWallet?: (wallet: WalletDTO) => void;
  onClose: () => void;
  onAdjusted: (updatedWallet: WalletDTO, delta: number) => void;
  onConflictWallet: (latestWallet: WalletDTO, message: string) => void;
  onWalletSynced?: (latestWallet: WalletDTO) => void;
}

function formatSignedDelta(delta: number): string {
  if (delta > 0) {
    return `+Rp ${formatRupiah(delta)}`;
  }
  if (delta < 0) {
    return `-Rp ${formatRupiah(Math.abs(delta))}`;
  }
  return 'Rp 0';
}

function AdjustBalanceSheetContent({
  wallet,
  wallets,
  onSelectWallet,
  onClose,
  onAdjusted,
  onConflictWallet,
  onWalletSynced,
}: Omit<AdjustBalanceSheetProps, 'wallet'> & { wallet: WalletDTO }) {
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [trackedWallet, setTrackedWallet] = useState<WalletDTO>(wallet);
  const [actualBalance, setActualBalance] = useState<number>(
    Math.max(0, wallet.balance),
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSubmitting, onClose]);

  const delta = actualBalance - trackedWallet.balance;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await adjustWalletBalance({
        walletId: trackedWallet.id,
        actualBalance,
        expectedVersion: trackedWallet.version,
      });

      if (result.ok && result.wallet) {
        onAdjusted(result.wallet, result.delta ?? 0);
        onClose();
        return;
      }

      if (result.latestWallet) {
        setTrackedWallet(result.latestWallet);
        if (result.conflict) {
          setActualBalance(Math.max(0, result.latestWallet.balance));
          const message =
            result.error ??
            'Saldo dompet baru saja diperbarui oleh pasangan Anda. Nilai terbaru dimuat.';
          setErrorMessage(message);
          onConflictWallet(result.latestWallet, message);
          return;
        }
        onWalletSynced?.(result.latestWallet);
      }

      setErrorMessage(
        result.error ?? 'Gagal menyesuaikan saldo dompet. Silakan coba lagi.',
      );
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div
        aria-hidden="true"
        onClick={() => {
          if (!isSubmitting) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-text-primary/40"
      />

      <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-[16px] border border-border bg-surface px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(15,23,42,0.12)] sm:rounded-[var(--radius-card)] sm:pb-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id={titleId}
              className="text-base font-bold tracking-tight text-text-primary"
            >
              Sesuaikan Saldo Dompet
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              {trackedWallet.name} ({WALLET_TYPE_LABELS[trackedWallet.type]})
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup penyesuaian saldo"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-secondary transition-colors hover:text-text-primary disabled:opacity-60"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="h-4 w-4"
              stroke="currentColor"
              strokeWidth={1.75}
              strokeLinecap="round"
            >
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {wallets && wallets.length > 1 && onSelectWallet && (
            <div>
              <label
                htmlFor="adjust-wallet-select"
                className="block text-xs font-medium text-text-secondary"
              >
                Pilih Dompet
              </label>
              <select
                id="adjust-wallet-select"
                value={trackedWallet.id}
                disabled={isSubmitting}
                onChange={(e) => {
                  const next = wallets.find((w) => w.id === e.target.value);
                  if (next) {
                    onSelectWallet(next);
                  }
                }}
                className="mt-1 min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-semibold text-text-primary"
              >
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({WALLET_TYPE_LABELS[w.type]})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-text-secondary">Saldo tercatat saat ini</span>
              <span className="font-semibold text-text-primary tabular-nums">
                {trackedWallet.balance < 0
                  ? `-Rp ${formatRupiah(Math.abs(trackedWallet.balance))}`
                  : `Rp ${formatRupiah(trackedWallet.balance)}`}
              </span>
            </div>
          </div>

          <RupiahInput
            label="Saldo aktual saat ini"
            value={actualBalance}
            onChange={(next) => {
              setActualBalance(next);
              if (errorMessage) {
                setErrorMessage(null);
              }
            }}
            helperText="Masukkan saldo asli di rekening, e-wallet, atau kas tunai Anda."
          />

          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-secondary">
                Selisih penyesuaian
              </span>
              <span
                className={[
                  'text-sm font-bold tabular-nums',
                  delta > 0
                    ? 'text-[#065F46]'
                    : delta < 0
                      ? 'text-[#991B1B]'
                      : 'text-text-primary',
                ].join(' ')}
              >
                {formatSignedDelta(delta)}
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-text-secondary">
              {delta === 0
                ? 'Saldo sudah sesuai, tidak ada transaksi penyesuaian yang dicatat.'
                : 'Selisih akan dicatat otomatis sebagai transaksi penyesuaian dengan catatan "Tidak tercatat".'}
            </p>
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {errorMessage}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isSubmitting || delta === 0}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Penyesuaian'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AdjustBalanceSheet({
  wallet,
  ...props
}: AdjustBalanceSheetProps) {
  if (!wallet) {
    return null;
  }

  return (
    <AdjustBalanceSheetContent
      key={`${wallet.id}-${wallet.version}`}
      wallet={wallet}
      {...props}
    />
  );
}
