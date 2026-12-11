'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { acceptInvitationAction, signOutAction } from '@/lib/actions/household';
import type { InvitationStateResult } from '@/lib/actions/household-rules';

interface InviteResponseCardProps {
  token: string;
  inviteState: InvitationStateResult;
  isAuthenticated: boolean;
  userEmail: string | null;
}

function formatExpiryDate(expiresAt: string | null): string | null {
  if (!expiresAt) {
    return null;
  }
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(date);
}

function getStatusBadge(status: InvitationStateResult['status']): {
  label: string;
  classes: string;
} {
  switch (status) {
    case 'valid':
      return {
        label: 'Undangan Aktif',
        classes: 'border border-status-safe/30 bg-[#ECFDF5] text-[#065F46]',
      };
    case 'already_in_household':
      return {
        label: 'Sudah Tergabung',
        classes: 'border border-status-warn/30 bg-[#FEF3C7] text-[#92400E]',
      };
    case 'used':
      return {
        label: 'Sudah Digunakan',
        classes: 'border border-border bg-canvas text-text-secondary',
      };
    case 'expired':
      return {
        label: 'Kedaluwarsa',
        classes: 'border border-status-warn/30 bg-[#FEF3C7] text-[#92400E]',
      };
    case 'not_found':
    default:
      return {
        label: 'Tidak Ditemukan',
        classes: 'border border-status-danger/30 bg-[#FEF2F2] text-[#991B1B]',
      };
  }
}

export function InviteResponseCard({
  token,
  inviteState,
  isAuthenticated,
  userEmail,
}: InviteResponseCardProps) {
  const router = useRouter();
  const [isAccepting, setIsAccepting] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const badge = getStatusBadge(inviteState.status);
  const formattedExpiry = formatExpiryDate(inviteState.expiresAt);

  async function handleAccept() {
    setIsAccepting(true);
    setErrorMessage(null);

    const result = await acceptInvitationAction(token);
    if (!result.ok) {
      setErrorMessage(result.error ?? 'Gagal menerima undangan.');
      setIsAccepting(false);
      return;
    }

    router.replace('/');
    router.refresh();
  }

  if (declined) {
    return (
      <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6">
        <span className="inline-flex rounded-full border border-border bg-canvas px-3 py-1 text-xs font-semibold text-text-secondary">
          Undangan Ditolak
        </span>
        <h1 className="mt-4 text-xl font-bold tracking-[-0.015em] text-text-primary">
          Anda menolak undangan ini
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-text-secondary">
          Anda tidak bergabung ke rumah tangga{' '}
          {inviteState.householdName ? (
            <span className="font-semibold text-text-primary">
              {inviteState.householdName}
            </span>
          ) : (
            'tersebut'
          )}
          . Jika berubah pikiran sebelum masa berlaku habis, Anda dapat membuka
          kembali tautan ini.
        </p>

        <div className="mt-6 flex flex-col gap-2.5">
          {isAuthenticated ? (
            <Link
              href="/onboarding/create-household"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              Buat Rumah Tangga Sendiri
            </Link>
          ) : (
            <Link
              href="/login"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              Ke Halaman Masuk
            </Link>
          )}
          <button
            type="button"
            onClick={() => setDeclined(false)}
            className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-medium text-text-primary transition-colors hover:bg-canvas"
          >
            Tinjau Undangan Lagi
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6">
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold tracking-tight text-text-primary">
          FinPlannr
        </span>
        <span
          className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${badge.classes}`}
        >
          {badge.label}
        </span>
      </div>

      {inviteState.status === 'valid' ? (
        <>
          <h1 className="mt-4 text-xl font-bold tracking-[-0.015em] text-text-primary">
            Undangan bergabung ke {inviteState.householdName ?? 'Rumah Tangga'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Setelah bergabung, Anda dan pasangan dapat melihat serta memperbarui
            data Cashflow, Dompet, Neraca, dan Financial Check Up secara bersama.
          </p>

          {formattedExpiry && (
            <p className="mt-3 rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-2.5 text-xs text-text-secondary">
              Berlaku hingga{' '}
              <span className="font-semibold text-text-primary tabular-nums">
                {formattedExpiry} WIB
              </span>{' '}
              (tautan sekali pakai).
            </p>
          )}

          {isAuthenticated && userEmail && (
            <div className="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-2.5">
              <p className="min-w-0 truncate text-xs text-text-secondary">
                Masuk sebagai{' '}
                <span className="font-semibold text-text-primary">{userEmail}</span>
              </p>
              <form action={signOutAction}>
                <input type="hidden" name="next" value={`/invite/${token}`} />
                <button
                  type="submit"
                  className="inline-flex min-h-[44px] shrink-0 items-center px-2 text-xs font-semibold text-accent hover:underline"
                >
                  Ganti akun
                </button>
              </form>
            </div>
          )}

          {errorMessage && (
            <p
              role="alert"
              className="mt-4 rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]"
            >
              {errorMessage}
            </p>
          )}

          <div className="mt-6 flex flex-col gap-2.5">
            {isAuthenticated ? (
              <button
                type="button"
                onClick={handleAccept}
                disabled={isAccepting}
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
              >
                {isAccepting ? 'Bergabung...' : 'Terima & Gabung'}
              </button>
            ) : (
              <GoogleSignInButton
                nextPath={`/invite/${token}`}
                label="Masuk dengan Google untuk Bergabung"
              />
            )}

            <button
              type="button"
              onClick={() => setDeclined(true)}
              disabled={isAccepting}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-medium text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
            >
              Tolak Undangan
            </button>
          </div>
        </>
      ) : (
        <>
          <h1 className="mt-4 text-xl font-bold tracking-[-0.015em] text-text-primary">
            {inviteState.householdName
              ? `Undangan ${inviteState.householdName}`
              : 'Undangan tidak dapat digunakan'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            {inviteState.message}
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            {isAuthenticated ? (
              <>
                <Link
                  href="/"
                  className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
                >
                  Kembali ke Beranda
                </Link>
                {inviteState.status === 'already_in_household' && (
                  <Link
                    href="/keluarga"
                    className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-medium text-text-primary transition-colors hover:bg-canvas"
                  >
                    Kelola Rumah Tangga Saat Ini
                  </Link>
                )}
              </>
            ) : (
              <Link
                href="/login"
                className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
              >
                Masuk ke FinPlannr
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  );
}
