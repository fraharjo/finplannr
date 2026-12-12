import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { InAppBrowserBanner } from '@/components/InAppBrowserBanner';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { CatMascot } from '@/components/mascot/CatMascot';
import { sanitizeRedirectPath } from '@/lib/actions/household-rules';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Masuk | FinPlannr',
};

interface LoginPageProps {
  searchParams: Promise<{
    next?: string;
    error?: string;
    deleted?: string;
  }>;
}

function getAuthMessage(params: { error?: string; deleted?: string }): {
  tone: 'error' | 'info';
  text: string;
} | null {
  if (params.deleted === '1') {
    return {
      tone: 'info',
      text: 'Akun Anda telah dihapus dan sesi keluar berhasil diproses.',
    };
  }
  if (params.error === 'oauth_failed') {
    return {
      tone: 'error',
      text: 'Login dengan Google dibatalkan atau gagal diproses. Silakan coba kembali.',
    };
  }
  if (params.error === 'auth_callback_failed') {
    return {
      tone: 'error',
      text: 'Sesi login tidak dapat diverifikasi. Silakan masuk ulang dengan Google.',
    };
  }
  return null;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const [resolvedParams, headerList] = await Promise.all([searchParams, headers()]);
  const safeNext = sanitizeRedirectPath(resolvedParams.next);
  const initialUserAgent = headerList.get('user-agent') ?? '';

  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user) {
      redirect(safeNext);
    }
  } catch (err) {
    // Allow redirect errors to propagate; render login page if Supabase env is not yet configured.
    if (err instanceof Error && err.message === 'NEXT_REDIRECT') {
      throw err;
    }
    if (
      typeof err === 'object' &&
      err !== null &&
      'digest' in err &&
      typeof (err as { digest?: string }).digest === 'string' &&
      (err as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw err;
    }
  }

  const notice = getAuthMessage(resolvedParams);

  return (
    <div className="min-h-dvh bg-canvas text-text-primary">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <InAppBrowserBanner initialUserAgent={initialUserAgent} />

        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                aria-hidden="true"
                className="flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] bg-accent text-sm font-bold tracking-tight text-white"
              >
                FP
              </div>
              <div>
                <p className="text-base font-bold tracking-tight text-text-primary">
                  FinPlannr
                </p>
                <p className="text-xs text-text-secondary">
                  Asisten Keuangan Pribadi &amp; Keluarga
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 flex justify-center rounded-[var(--radius-control)] border border-border/70 bg-canvas py-3">
            <CatMascot state="greeting" size="md" interactive priority />
          </div>

          <h1 className="mt-5 text-xl font-bold tracking-[-0.015em] text-text-primary">
            Masuk untuk mulai atur keuangan lo
          </h1>

          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Bisa buat catat keuangan pribadi dulu atau langsung bareng pasangan.
            Lacak cashflow, saldo dompet, sampai skor kesehatan finansial dalam satu tempat.
          </p>

          {notice && (
            <div
              role={notice.tone === 'error' ? 'alert' : 'status'}
              className={
                notice.tone === 'error'
                  ? 'mt-4 rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]'
                  : 'mt-4 rounded-[var(--radius-control)] border border-status-safe/30 bg-[#ECFDF5] px-3.5 py-2.5 text-xs font-medium text-[#065F46]'
              }
            >
              {notice.text}
            </div>
          )}

          <div className="mt-6">
            <GoogleSignInButton nextPath={safeNext} />
          </div>

          <div className="mt-5 border-t border-border pt-4">
            <p className="text-xs leading-relaxed text-text-secondary">
              FinPlannr tidak meminta nomor rekening, nomor kartu kredit, atau NIK.
              Jika menerima tautan undangan keluarga, masuk dengan akun Google lalu
              buka kembali tautan undangan tersebut.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
