import Link from 'next/link';
import { redirect } from 'next/navigation';
import { signOutAction } from '@/lib/actions/household';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: membership } = await supabase
    .from('household_members')
    .select('household_id, role, display_name')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership) {
    redirect('/onboarding/create-household');
  }

  const { data: household } = await supabase
    .from('households')
    .select('name')
    .eq('id', membership.household_id)
    .maybeSingle();

  const householdName = (household?.name as string | undefined) ?? 'Rumah Tangga';
  const roleLabel = membership.role === 'owner' ? 'Pemilik' : 'Anggota';

  return (
    <div className="min-h-dvh bg-canvas text-text-primary">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-2.5">
          <span className="text-lg font-bold tracking-tight text-text-primary">
            FinPlannr
          </span>
          <div className="flex items-center gap-1">
            <Link
              href="/keluarga"
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] px-3 text-xs font-semibold text-accent transition-colors hover:bg-canvas"
            >
              Keluarga
            </Link>
            <form action={signOutAction}>
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary"
              >
                Keluar
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-6">
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-text-secondary">
              Rumah Tangga Aktif
            </span>
            <span className="rounded-full border border-status-safe/30 bg-[#ECFDF5] px-2.5 py-0.5 text-xs font-semibold text-[#065F46]">
              {roleLabel}
            </span>
          </div>
          <h1 className="mt-1.5 text-xl font-bold tracking-[-0.015em] text-text-primary">
            {householdName}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Akun dan rumah tangga sudah terhubung. Undang pasangan Anda melalui
            menu Keluarga agar data keuangan dapat diisi bersama.
          </p>

          <div className="mt-5">
            <Link
              href="/keluarga"
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A]"
            >
              Kelola Keluarga &amp; Undangan
            </Link>
          </div>
        </section>
      </main>
    </div>
  );
}
