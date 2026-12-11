'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { sanitizeRedirectPath } from '@/lib/actions/household-rules';

interface GoogleSignInButtonProps {
  nextPath?: string;
  label?: string;
}

export function GoogleSignInButton({
  nextPath = '/',
  label = 'Masuk dengan Google',
}: GoogleSignInButtonProps) {
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSignIn() {
    setIsLoading(true);
    setErrorMessage(null);

    try {
      const supabase = createClient();
      const safeNext = sanitizeRedirectPath(nextPath);
      const redirectUrl = new URL('/auth/callback', window.location.origin);
      if (safeNext !== '/') {
        redirectUrl.searchParams.set('next', safeNext);
      }

      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: redirectUrl.toString(),
          queryParams: {
            prompt: 'select_account',
          },
        },
      });

      if (error) {
        setErrorMessage('Gagal memulai login Google. Pastikan koneksi internet aktif dan coba lagi.');
        setIsLoading(false);
      }
    } catch {
      setErrorMessage('Konfigurasi autentikasi belum siap atau terjadi gangguan jaringan.');
      setIsLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={handleSignIn}
        disabled={isLoading}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-3 rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="h-4 w-4 shrink-0"
          fill="none"
        >
          <path
            d="M21.8 12.23c0-.72-.06-1.41-.18-2.08H12v3.94h5.5a4.7 4.7 0 0 1-2.04 3.08v2.56h3.3c1.93-1.78 3.04-4.4 3.04-7.5Z"
            fill="#FFFFFF"
          />
          <path
            d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.71-4.22H2.88v2.64A10 10 0 0 0 12 22Z"
            fill="#E2E8F0"
          />
          <path
            d="M6.29 13.73a5.98 5.98 0 0 1 0-3.46V7.63H2.88a10 10 0 0 0 0 8.74l3.41-2.64Z"
            fill="#CBD5E1"
          />
          <path
            d="M12 6.05c1.5 0 2.84.52 3.9 1.53l2.92-2.92C17.06 2.99 14.75 2 12 2A10 10 0 0 0 2.88 7.63l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"
            fill="#F8FAFC"
          />
        </svg>
        <span>{isLoading ? 'Mengarahkan ke Google...' : label}</span>
      </button>

      {errorMessage && (
        <p
          role="alert"
          className="mt-3 rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}
