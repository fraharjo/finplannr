import Link from 'next/link';
import type { ReactNode } from 'react';
import { BottomNav } from './BottomNav';
import { DesktopSidebar } from './DesktopSidebar';

export interface AppShellProps {
  title: string;
  subtitle?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

/**
 * Responsive application shell for authenticated FinPlannr routes:
 * mobile-first top bar + BottomNav on `<768px`, and persistent left sidebar + wide canvas on `>=768px`.
 */
export function AppShell({
  title,
  subtitle,
  headerAction,
  children,
}: AppShellProps) {
  return (
    <div className="min-h-dvh bg-canvas text-text-primary md:flex">
      <DesktopSidebar />

      <div className="min-w-0 flex-1">
        <header className="border-b border-border bg-surface">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-3 md:max-w-5xl md:px-8 md:py-4">
            <div className="min-w-0">
              <h1 className="truncate text-[22px] font-bold tracking-[-0.015em] text-text-primary">
                {title}
              </h1>
              {subtitle && (
                <p className="mt-0.5 truncate text-xs text-text-secondary">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {headerAction}
              <Link
                href="/keluarga"
                aria-label="Keluarga dan pengaturan"
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent md:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4 w-4"
                  stroke="currentColor"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M7.5 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" />
                  <path d="M13.5 10.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" />
                  <path d="M3 16a4.5 4.5 0 0 1 9 0" />
                  <path d="M12.5 16a3.5 3.5 0 0 1 5 0" />
                </svg>
                <span>Keluarga</span>
              </Link>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-md px-4 py-5 pb-[calc(6rem+env(safe-area-inset-bottom))] md:max-w-5xl md:px-8 md:py-6 md:pb-8">
          {children}
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
