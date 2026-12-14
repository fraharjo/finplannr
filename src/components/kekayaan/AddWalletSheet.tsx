'use client';

import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import { createWallet } from '@/lib/actions/wallets';
import {
  cleanWalletName,
  hasDuplicateWalletName,
  type OwnershipScope,
  WALLET_SCOPE_HINTS,
  WALLET_SCOPE_LABELS,
  WALLET_TYPE_LABELS,
  type WalletDTO,
  type WalletType,
} from '@/lib/actions/wallets-rules';

export interface AddWalletSheetProps {
  isOpen: boolean;
  onClose: () => void;
  existingWallets: ReadonlyArray<WalletDTO>;
  initialType?: WalletType;
  onWalletAdded: (wallet: WalletDTO) => void;
}

const WALLET_TYPES: WalletType[] = ['bank', 'cash', 'ewallet'];

function AddWalletSheetContent({
  onClose,
  existingWallets,
  initialType = 'bank',
  onWalletAdded,
}: Omit<AddWalletSheetProps, 'isOpen'>) {
  const titleId = useId();
  const nameInputId = useId();
  const errorId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [type, setType] = useState<WalletType>(initialType);
  const [scope, setScope] = useState<OwnershipScope>('shared');
  const [name, setName] = useState('');
  const [initialBalance, setInitialBalance] = useState(0);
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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    const cleaned = cleanWalletName(name);
    if (!cleaned) {
      setErrorMessage('Nama dompet wajib diisi.');
      return;
    }

    if (hasDuplicateWalletName(existingWallets, cleaned)) {
      setErrorMessage('Dompet dengan nama tersebut sudah ada.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const result = await createWallet({
        name: cleaned,
        type,
        initialBalance,
        ...(scope !== 'shared' ? { scope } : {}),
      });

      if (!result.ok || !result.wallet) {
        setErrorMessage(
          result.error ?? 'Gagal menambahkan dompet. Silakan coba lagi.',
        );
        return;
      }

      onWalletAdded(result.wallet);
      onClose();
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
              Tambah Dompet
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Pantau kas tunai, rekening bank, atau e-wallet rumah tangga.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Tutup tambah dompet"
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
          <div>
            <span className="mb-1.5 block text-xs font-medium text-text-secondary">
              Jenis dompet
            </span>
            <div
              role="group"
              aria-label="Pilih jenis dompet"
              className="grid grid-cols-3 gap-1.5 rounded-[var(--radius-control)] border border-border bg-canvas p-1"
            >
              {WALLET_TYPES.map((optionType) => {
                const active = type === optionType;
                return (
                  <button
                    key={optionType}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setType(optionType)}
                    className={[
                      'min-h-[44px] rounded-[7px] px-2 text-xs font-semibold transition-colors',
                      active
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary',
                    ].join(' ')}
                  >
                    {WALLET_TYPE_LABELS[optionType]}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor={nameInputId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Nama dompet
            </label>
            <input
              id={nameInputId}
              type="text"
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                if (errorMessage) {
                  setErrorMessage(null);
                }
              }}
              maxLength={60}
              placeholder="Contoh: BCA Rumah, Kas Tunai, GoPay"
              aria-invalid={errorMessage ? true : undefined}
              aria-describedby={errorMessage ? errorId : undefined}
              className={[
                'min-h-[44px] w-full rounded-[var(--radius-control)] border bg-surface px-3 text-sm font-medium text-text-primary placeholder:text-text-secondary/70 focus:outline-none',
                errorMessage
                  ? 'border-status-danger'
                  : 'border-border focus:border-accent',
              ].join(' ')}
            />
            <p className="mt-1.5 text-xs text-text-secondary">
              Gunakan nama panggilan saja. Jangan masukkan nomor rekening, nomor kartu, atau PIN.
            </p>
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-medium text-text-secondary">
              Privasi dompet (untuk pasangan)
            </span>
            <div
              role="group"
              aria-label="Privasi dompet"
              className="grid grid-cols-3 gap-1.5 rounded-[var(--radius-control)] border border-border bg-canvas p-1"
            >
              {(['shared', 'balance_only', 'personal'] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={scope === opt}
                  onClick={() => setScope(opt)}
                  className={[
                    'min-h-[40px] rounded-[7px] px-2 text-xs font-semibold transition-colors',
                    scope === opt
                      ? 'bg-surface text-accent shadow-xs'
                      : 'text-text-secondary hover:text-text-primary',
                  ].join(' ')}
                >
                  {WALLET_SCOPE_LABELS[opt]}
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-text-secondary">
              {WALLET_SCOPE_HINTS[scope]}
            </p>
          </div>

          <RupiahInput
            label="Saldo awal saat ini"
            value={initialBalance}
            onChange={setInitialBalance}
            helperText="Bisa dimulai dari Rp 0 dan disesuaikan kapan saja."
          />

          {errorMessage && (
            <p
              id={errorId}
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
              disabled={isSubmitting}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Dompet'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AddWalletSheet({ isOpen, ...props }: AddWalletSheetProps) {
  if (!isOpen) {
    return null;
  }

  return <AddWalletSheetContent {...props} />;
}
