'use client';

import { useState, useSyncExternalStore } from 'react';
import { detectInAppBrowser } from '@/lib/auth/in-app-browser';

interface InAppBrowserBannerProps {
  initialUserAgent?: string;
}

const emptySubscribe = () => () => {};

export function InAppBrowserBanner({ initialUserAgent }: InAppBrowserBannerProps) {
  const userAgent = useSyncExternalStore(
    emptySubscribe,
    () => window.navigator.userAgent,
    () => initialUserAgent ?? '',
  );
  const browserInfo = detectInAppBrowser(userAgent);
  const [dismissed, setDismissed] = useState(false);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'error'>('idle');

  if (!browserInfo.isInAppBrowser || dismissed) {
    return null;
  }

  async function handleCopyLink() {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
        setCopyState('copied');
        return;
      }
      setCopyState('error');
    } catch {
      setCopyState('error');
    }
  }

  const label = browserInfo.appName ? `browser ${browserInfo.appName}` : 'browser aplikasi';

  return (
    <aside
      role="status"
      aria-live="polite"
      className="mb-4 rounded-[var(--radius-card)] border border-[#D97706] bg-[#FEF3C7] p-4 text-[#92400E]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">
            Dibuka di {label}
          </p>
          <p className="mt-1 text-xs leading-relaxed">
            Login Google sering diblokir di browser dalam aplikasi. Ketuk menu di pojok layar lalu pilih{' '}
            <span className="font-semibold">Buka di Chrome</span> atau{' '}
            <span className="font-semibold">Buka di Safari</span>, atau salin tautan ini.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Tutup pemberitahuan browser"
          className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-[#D97706]/40 bg-white/70 px-2 text-xs font-semibold text-[#92400E] transition-colors hover:bg-white"
        >
          Tutup
        </button>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopyLink}
          className="inline-flex min-h-[44px] items-center justify-center rounded-[var(--radius-control)] border border-[#D97706] bg-white px-3.5 py-2 text-xs font-semibold text-[#92400E] transition-colors hover:bg-[#FFFBEB]"
        >
          {copyState === 'copied' ? 'Tautan disalin' : 'Salin tautan'}
        </button>
        {copyState === 'error' && (
          <span className="text-xs font-medium text-[#92400E]">
            Salin alamat halaman secara manual dari bilah atas.
          </span>
        )}
      </div>
    </aside>
  );
}
