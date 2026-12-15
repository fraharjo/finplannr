'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { AddTransactionSheet } from './AddTransactionSheet';

interface NavTab {
  href: string;
  label: string;
  isActive: (pathname: string) => boolean;
  icon: (active: boolean) => ReactNode;
}

const LEFT_TABS: NavTab[] = [
  {
    href: '/',
    label: 'Beranda',
    isActive: (pathname) =>
      pathname === '/' ||
      pathname.startsWith('/resume') ||
      pathname.startsWith('/check-up'),
    icon: (active) => (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={active ? 2 : 1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 9.25 10 3.5l7 5.75V16.5a1 1 0 0 1-1 1h-4v-5H8v5H4a1 1 0 0 1-1-1V9.25Z" />
      </svg>
    ),
  },
  {
    href: '/cashflow',
    label: 'Budget',
    isActive: (pathname) =>
      pathname.startsWith('/cashflow') || pathname.startsWith('/transaksi'),
    icon: (active) => (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={active ? 2 : 1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M4 6.5h12" />
        <path d="M13 3.5 16 6.5l-3 3" />
        <path d="M16 13.5H4" />
        <path d="M7 10.5 4 13.5l3 3" />
      </svg>
    ),
  },
];

const RIGHT_TABS: NavTab[] = [
  {
    href: '/kekayaan',
    label: 'Dompet',
    isActive: (pathname) => pathname.startsWith('/kekayaan'),
    icon: (active) => (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={active ? 2 : 1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3.5 6.5A1.5 1.5 0 0 1 5 5h10a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 15 16H5a1.5 1.5 0 0 1-1.5-1.5v-8Z" />
        <path d="M13 10.5h3.5" />
      </svg>
    ),
  },
  {
    href: '/goals',
    label: 'Target',
    isActive: (pathname) =>
      pathname.startsWith('/goals') || pathname.startsWith('/rutin'),
    icon: (active) => (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-5 w-5"
        stroke="currentColor"
        strokeWidth={active ? 2 : 1.65}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="10" cy="10" r="6.5" />
        <circle cx="10" cy="10" r="3" />
        <circle cx="10" cy="10" r="0.8" fill="currentColor" />
      </svg>
    ),
  },
];

function NavTabLink({
  tab,
  pathname,
  pendingHref,
  onSelect,
}: {
  tab: NavTab;
  pathname: string;
  pendingHref: string | null;
  onSelect: (href: string) => void;
}) {
  const isCurrent = tab.isActive(pathname);
  const active = pendingHref ? pendingHref === tab.href : isCurrent;
  const isPendingTarget = pendingHref === tab.href;

  return (
    <Link
      href={tab.href}
      onClick={() => onSelect(tab.href)}
      aria-current={isCurrent ? 'page' : undefined}
      className={[
        'relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-[var(--radius-control)] px-1 py-1 text-[11px] leading-tight transition-colors',
        active
          ? 'font-bold text-accent'
          : 'font-medium text-text-secondary hover:bg-canvas hover:text-text-primary',
        isPendingTarget ? 'opacity-75' : '',
      ].join(' ')}
    >
      {active && (
        <span
          aria-hidden="true"
          className="absolute top-0 h-0.5 w-6 rounded-full bg-accent"
        />
      )}
      {tab.icon(active)}
      <span className="truncate">{tab.label}</span>
    </Link>
  );
}

/**
 * Symmetrical 5-slot mobile bottom navigation bar with a centered Cobalt `+`
 * action button that opens AddTransactionSheet.
 */
export function BottomNav() {
  const pathname = usePathname() ?? '/';
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const [pendingNav, setPendingNav] = useState<{
    href: string;
    from: string;
  } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const pendingHref =
    pendingNav && pendingNav.from === pathname ? pendingNav.href : null;

  const handleCloseSheet = useCallback(() => {
    setIsSheetOpen(false);
    triggerRef.current?.focus();
  }, []);

  const handleSelectTab = useCallback(
    (href: string) => {
      if (href === pathname) return;
      setPendingNav({ href, from: pathname });
    },
    [pathname],
  );

  return (
    <>
      <nav
        aria-label="Navigasi utama"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface shadow-[0_-1px_8px_rgba(15,23,42,0.04)] md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-5 items-center gap-1 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))]">
          {LEFT_TABS.map((tab) => (
            <NavTabLink
              key={tab.href}
              tab={tab}
              pathname={pathname}
              pendingHref={pendingHref}
              onSelect={handleSelectTab}
            />
          ))}

          <div className="flex items-center justify-center">
            <button
              ref={triggerRef}
              type="button"
              onClick={() => setIsSheetOpen(true)}
              aria-label="Catat transaksi baru"
              aria-expanded={isSheetOpen}
              aria-haspopup="dialog"
              className="inline-flex h-12 w-12 -mt-4 items-center justify-center rounded-2xl bg-accent text-white shadow-lg shadow-accent/25 transition-colors hover:bg-[#2938A3] active:bg-[#141E54]"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="none"
                className="h-5 w-5"
                stroke="currentColor"
                strokeWidth={2.25}
                strokeLinecap="round"
              >
                <path d="M10 4.5v11M4.5 10h11" />
              </svg>
            </button>
          </div>

          {RIGHT_TABS.map((tab) => (
            <NavTabLink
              key={tab.href}
              tab={tab}
              pathname={pathname}
              pendingHref={pendingHref}
              onSelect={handleSelectTab}
            />
          ))}
        </div>
      </nav>

      <AddTransactionSheet isOpen={isSheetOpen} onClose={handleCloseSheet} />
    </>
  );
}
