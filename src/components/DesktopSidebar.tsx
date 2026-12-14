'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { AddTransactionSheet } from './AddTransactionSheet';

const SIDEBAR_LINKS = [
  {
    href: '/',
    label: 'Beranda',
    isActive: (p: string) => p === '/' || p.startsWith('/resume'),
  },
  {
    href: '/cashflow',
    label: 'Cashflow',
    isActive: (p: string) => p.startsWith('/cashflow'),
  },
  {
    href: '/kekayaan',
    label: 'Kekayaan',
    isActive: (p: string) => p.startsWith('/kekayaan'),
  },
  {
    href: '/check-up',
    label: 'Check Up',
    isActive: (p: string) => p.startsWith('/check-up'),
  },
  {
    href: '/transaksi',
    label: 'Transaksi',
    isActive: (p: string) => p === '/transaksi',
  },
  {
    href: '/goals',
    label: 'Tujuan Keuangan',
    isActive: (p: string) => p.startsWith('/goals'),
  },
  {
    href: '/rutin',
    label: 'Tagihan & Cicilan',
    isActive: (p: string) => p.startsWith('/rutin'),
  },
  {
    href: '/keluarga',
    label: 'Keluarga & Pengaturan',
    isActive: (p: string) => p.startsWith('/keluarga'),
  },
] as const;

/**
 * Persistent left navigation sidebar shown on tablet/desktop viewports (`md:flex`).
 */
export function DesktopSidebar() {
  const pathname = usePathname();
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const handleCloseSheet = useCallback(() => {
    setIsSheetOpen(false);
    triggerRef.current?.focus();
  }, []);

  return (
    <>
      <aside
        aria-label="Navigasi desktop"
        className="hidden md:sticky md:top-0 md:flex md:h-dvh md:w-60 md:shrink-0 md:flex-col md:justify-between md:border-r md:border-border md:bg-surface md:p-4"
      >
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2 pt-1">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-[#16205A] text-sm font-extrabold text-[#7EE2B8]">
              FP
            </span>
            <div>
              <p className="text-base font-bold tracking-tight text-text-primary">
                FinPlannr
              </p>
              <p className="text-[11px] text-text-secondary">
                Perencana Keuangan
              </p>
            </div>
          </div>

          <button
            ref={triggerRef}
            type="button"
            onClick={() => setIsSheetOpen(true)}
            aria-expanded={isSheetOpen}
            aria-haspopup="dialog"
            className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E338C]"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className="h-4 w-4"
              stroke="currentColor"
              strokeWidth={2.25}
              strokeLinecap="round"
            >
              <path d="M10 4.5v11M4.5 10h11" />
            </svg>
            <span>Catat Transaksi</span>
          </button>

          <nav aria-label="Menu utama desktop" className="space-y-1">
            {SIDEBAR_LINKS.map((item) => {
              const active = item.isActive(pathname);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? 'page' : undefined}
                  className={[
                    'flex min-h-[44px] items-center rounded-[var(--radius-control)] px-3 text-sm transition-colors',
                    active
                      ? 'bg-[#EFF2FC] font-bold text-accent'
                      : 'font-medium text-text-secondary hover:bg-canvas hover:text-text-primary',
                  ].join(' ')}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <p className="px-2 text-[11px] text-text-secondary">
          FinPlannr Web &amp; Mobile
        </p>
      </aside>

      <AddTransactionSheet isOpen={isSheetOpen} onClose={handleCloseSheet} />
    </>
  );
}
