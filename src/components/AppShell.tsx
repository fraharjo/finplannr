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
        <header className="sticky top-0 z-20 border-b border-border/80 bg-surface/85 backdrop-blur-md">
          <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-3 md:max-w-5xl md:px-8 md:py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent font-display text-xs font-extrabold text-white md:hidden">
                FP
              </span>
              <div className="min-w-0">
                <h1 className="truncate font-display text-lg font-bold tracking-tight text-text-primary md:text-[22px]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="mt-0.5 truncate text-xs text-text-secondary">
                    {subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {headerAction}
              <Link
                href="/keluarga"
                aria-label="Akun dan profil"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-border bg-canvas text-xs font-bold text-accent transition-colors hover:border-accent/40 hover:bg-[#EEF1FF] md:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="none"
                  className="h-4.5 w-4.5"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="10" cy="7" r="3" />
                  <path d="M4.5 16.5a5.5 5.5 0 0 1 11 0" />
                </svg>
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
