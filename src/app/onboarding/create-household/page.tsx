import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GuidedOnboardingFlow } from '@/components/onboarding/GuidedOnboardingFlow';
import { signOutAction } from '@/lib/actions/household';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Siapkan Ruang Kerja | FinPlannr',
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

  const rawLabel =
    (typeof user.user_metadata?.full_name === 'string' &&
      user.user_metadata.full_name.trim()) ||
    user.email?.split('@')[0] ||
    'Kamu';
  const firstName = rawLabel.split(/\s+/)[0] || 'Kamu';

  return (
    <div className="min-h-dvh overflow-y-auto bg-canvas text-text-primary">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-md items-center justify-between gap-3 px-4 py-2.5">
          <span className="text-base font-extrabold tracking-tight text-[#16205A]">
            FinPlannr
          </span>
          <form action={signOutAction}>
            <button
              type="submit"
              className="inline-flex min-h-[40px] items-center rounded-[var(--radius-control)] px-2.5 text-xs font-semibold text-text-secondary transition-colors hover:bg-canvas hover:text-text-primary"
            >
              Keluar akun
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto max-w-md px-4 py-4 pb-10">
        <section className="rounded-[22px] border border-border bg-surface p-5 shadow-xs">
          <GuidedOnboardingFlow userLabel={firstName} />
        </section>
      </main>
    </div>
  );
}
