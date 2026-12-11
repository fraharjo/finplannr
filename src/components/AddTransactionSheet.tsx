'use client';

import Link from 'next/link';
import { type ReactNode, useEffect, useRef } from 'react';

export interface AddTransactionSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

interface TransactionActionOption {
  href: string;
  title: string;
  description: string;
  icon: ReactNode;
}

const TRANSACTION_OPTIONS: TransactionActionOption[] = [
  {
    href: '/transaksi/baru?mode=manual',
    title: 'Input manual',
    description:
      'Catat pemasukan atau pengeluaran tunai, debit, QRIS, dan kartu kredit.',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 13.5V16h2.5L15 7.5 12.5 5 4 13.5Z" />
        <path d="M11 6.5 13.5 9" />
      </svg>
    ),
  },
  {
    href: '/transaksi/baru?mode=tarik-tunai',
    title: 'Tarik tunai',
    description:
      'Pindahkan saldo dari rekening bank ke kas tunai beserta biaya admin.',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 7h11m0 0-3-3m3 3-3 3" />
        <path d="M16 13H5m0 0 3 3m-3-3 3-3" />
      </svg>
    ),
  },
  {
    href: '/transaksi/baru?mode=bayar-cc',
    title: 'Bayar Kartu Kredit',
    description:
      'Lunasi tagihan kartu kredit dari rekening bank tanpa menghitung pengeluaran dua kali.',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
        <path d="M2.5 8.5h15" />
        <path d="M6 12.5h4" />
      </svg>
    ),
  },
];

/**
 * Bottom action sheet triggered by the center `+` button in BottomNav.
 */
export function AddTransactionSheet({
  isOpen,
  onClose,
}: AddTransactionSheetProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) {
      return;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-transaction-sheet-title"
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-text-primary/40"
      />

      <div className="relative z-10 w-full max-w-md rounded-t-[16px] border border-border bg-surface px-4 pt-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_24px_rgba(15,23,42,0.12)] sm:rounded-[var(--radius-card)] sm:pb-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="add-transaction-sheet-title"
              className="text-base font-bold tracking-tight text-text-primary"
            >
              Catat Transaksi
            </h2>
            <p className="mt-0.5 text-xs text-text-secondary">
              Pilih jenis pencatatan untuk memperbarui saldo dompet.
            </p>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Tutup pilihan transaksi"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-canvas text-text-secondary transition-colors hover:text-text-primary"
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

        <nav aria-label="Jenis pencatatan transaksi" className="mt-4 space-y-2.5">
          {TRANSACTION_OPTIONS.map((option) => (
            <Link
              key={option.href}
              href={option.href}
              onClick={onClose}
              className="flex min-h-[60px] items-start gap-3 rounded-[var(--radius-card)] border border-border bg-canvas px-3.5 py-3 transition-colors hover:border-accent/40 hover:bg-surface active:bg-surface"
            >
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface text-accent">
                {option.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-text-primary">
                  {option.title}
                </span>
                <span className="mt-0.5 block text-xs leading-relaxed text-text-secondary">
                  {option.description}
                </span>
              </span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
