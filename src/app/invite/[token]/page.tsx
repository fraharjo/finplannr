import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { InAppBrowserBanner } from '@/components/InAppBrowserBanner';
import { InviteResponseCard } from '@/components/invite/InviteResponseCard';
import {
  evaluateInvitationState,
  validateInviteTokenFormat,
  type InvitationStateResult,
} from '@/lib/actions/household-rules';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Undangan Keluarga | FinPlannr',
};

interface InvitePageProps {
  params: Promise<{ token: string }>;
}

interface InvitationDetailsRow {
  household_name: string | null;
  status: string;
  expires_at: string | null;
}

export default async function InvitePage({ params }: InvitePageProps) {
  const [{ token }, headerList] = await Promise.all([params, headers()]);
  const initialUserAgent = headerList.get('user-agent') ?? '';

  const tokenCheck = validateInviteTokenFormat(token);
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let currentUserHouseholdId: string | null = null;
  if (user) {
    const { data: membership } = await supabase
      .from('household_members')
      .select('household_id')
      .eq('user_id', user.id)
      .maybeSingle();
    currentUserHouseholdId = (membership?.household_id as string | undefined) ?? null;
  }

  let inviteState: InvitationStateResult;

  if (!tokenCheck.valid) {
    inviteState = evaluateInvitationState(
      { householdName: null, status: 'not_found', expiresAt: null },
      currentUserHouseholdId,
    );
  } else {
    const { data, error } = await supabase.rpc('get_invitation_details', {
      p_token: tokenCheck.normalized,
    });

    const row = Array.isArray(data)
      ? (data[0] as InvitationDetailsRow | undefined)
      : (data as InvitationDetailsRow | null);

    if (error || !row) {
      inviteState = evaluateInvitationState(
        { householdName: null, status: 'not_found', expiresAt: null },
        currentUserHouseholdId,
      );
    } else {
      inviteState = evaluateInvitationState(
        {
          householdName: row.household_name,
          status: row.status,
          expiresAt: row.expires_at,
        },
        currentUserHouseholdId,
      );
    }
  }

  return (
    <div className="min-h-dvh bg-canvas text-text-primary">
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-4 py-8">
        <InAppBrowserBanner initialUserAgent={initialUserAgent} />
        <InviteResponseCard
          token={tokenCheck.normalized}
          inviteState={inviteState}
          isAuthenticated={Boolean(user)}
          userEmail={user?.email ?? null}
        />
      </main>
    </div>
  );
}
