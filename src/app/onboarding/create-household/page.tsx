import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { CreateHouseholdForm } from '@/components/onboarding/CreateHouseholdForm';
import { signOutAction } from '@/lib/actions/household';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Buat Rumah Tangga | FinPlannr',
};

export default async function CreateHouseholdPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/onboarding/create-household');
  }

  const { data: membership } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (membership) {
    redirect('/');
  }

  const userLabel =
    (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
    user.email ||
    'Pengguna';

  return (
    <div className="min-h-dvh bg-canvas text-text-primary">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-3">
          <span className="text-base font-bold tracking-tight text-text-primary">
            FinPlannr
          </span>
          <form action={signOutAction}>
            <button
              type="submit"
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] px-3 text-xs font-semibold text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary"
            >
              Keluar akun
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-6">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-6">
          <p className="text-xs font-medium text-text-secondary">
            Masuk sebagai {userLabel}
          </p>
          <h1 className="mt-1.5 text-xl font-bold tracking-[-0.015em] text-text-primary">
            Buat rumah tangga baru
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Semua pos Cashflow dan Neraca standar akan langsung disiapkan untuk
            rumah tangga Anda. Setelah selesai, Anda dapat mengundang pasangan
            dari menu Keluarga.
          </p>

          <CreateHouseholdForm />
        </section>

        <section className="mt-4 rounded-[var(--radius-card)] border border-border bg-surface p-4">
          <h2 className="text-sm font-semibold text-text-primary">
            Sudah punya tautan undangan dari pasangan?
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-text-secondary">
            Jika Anda ingin bergabung ke rumah tangga pasangan, jangan membuat
            rumah tangga baru. Buka langsung tautan undangan dari pasangan di
            browser ini agar Anda bisa bergabung sebagai anggota.
          </p>
        </section>
      </main>
    </div>
  );
}
