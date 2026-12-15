'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useRef, useState } from 'react';
import { AddTransactionSheet } from './AddTransactionSheet';

const SIDEBAR_LINKS = [
  {
    href: '/',
    label: 'Beranda',
    isActive: (p: string) =>
      p === '/' || p.startsWith('/resume') || p.startsWith('/check-up'),
  },
  {
    href: '/cashflow',
    label: 'Budget & Transaksi',
    isActive: (p: string) =>
      p.startsWith('/cashflow') || p.startsWith('/transaksi'),
  },
  {
    href: '/kekayaan',
    label: 'Dompet & Aset',
    isActive: (p: string) => p.startsWith('/kekayaan'),
  },
  {
    href: '/goals',
    label: 'Target & Rutin',
    isActive: (p: string) => p.startsWith('/goals') || p.startsWith('/rutin'),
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
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-accent font-display text-sm font-extrabold text-white">
              FP
            </span>
            <div>
              <p className="font-display text-base font-bold tracking-tight text-text-primary">
                FinPlannr
              </p>
              <p className="text-[11px] text-text-secondary">
                Keuangan Simpel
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

        <Link
          href="/keluarga"
          aria-current={pathname.startsWith('/keluarga') ? 'page' : undefined}
          className={[
            'flex items-center justify-between gap-2 rounded-[var(--radius-control)] border px-3 py-2.5 transition-colors',
            pathname.startsWith('/keluarga')
              ? 'border-accent/40 bg-[#EEF1FF] text-accent'
              : 'border-border bg-canvas/70 text-text-primary hover:border-accent/30',
          ].join(' ')}
        >
          <div className="min-w-0">
            <p className="truncate text-xs font-bold">Akun &amp; Profil</p>
            <p className="truncate text-[11px] text-text-secondary">
              Mode &amp; Pengaturan
            </p>
          </div>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            className="h-4 w-4 shrink-0 text-text-secondary"
            stroke="currentColor"
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="10" cy="10" r="2.5" />
            <path d="M16.5 10a6.5 6.5 0 0 0-.1-1l1.5-1.1-1.4-2.4-1.8.6a6.4 6.4 0 0 0-1.7-1l-.3-1.8h-2.8l-.3 1.8a6.4 6.4 0 0 0-1.7 1l-1.8-.6-1.4 2.4 1.5 1.1a6.5 6.5 0 0 0 0 2l-1.5 1.1 1.4 2.4 1.8-.6a6.4 6.4 0 0 0 1.7 1l.3 1.8h2.8l.3-1.8a6.4 6.4 0 0 0 1.7-1l1.8.6 1.4-2.4-1.5-1.1c.1-.3.1-.7.1-1Z" />
          </svg>
        </Link>
      </aside>

      <AddTransactionSheet isOpen={isSheetOpen} onClose={handleCloseSheet} />
    </>
  );
}
