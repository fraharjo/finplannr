import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import {
  KeluargaClient,
  type ActiveInvitationItem,
  type HouseholdMemberItem,
} from '@/components/keluarga/KeluargaClient';
import type { HouseholdRole } from '@/lib/actions/household-rules';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Kelola Keluarga | FinPlannr',
};

export default async function KeluargaPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login?next=/keluarga');
  }

  const { data: myMembership } = await supabase
    .from('household_members')
    .select('household_id, role')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!myMembership) {
    redirect('/onboarding/create-household');
  }

  const householdId = myMembership.household_id as string;
  const currentRole = myMembership.role as HouseholdRole;

  const [{ data: household }, { data: membersData }, { data: invitesData }] =
    await Promise.all([
      supabase
        .from('households')
        .select('id, name')
        .eq('id', householdId)
        .single(),
      supabase
        .from('household_members')
        .select('id, user_id, role, display_name, joined_at')
        .eq('household_id', householdId)
        .order('joined_at', { ascending: true }),
      supabase
        .from('invitations')
        .select('id, token, expires_at, created_at')
        .eq('household_id', householdId)
        .is('used_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false }),
    ]);

  const members: HouseholdMemberItem[] = (membersData ?? [])
    .map((m) => ({
      id: m.id as string,
      userId: m.user_id as string,
      role: m.role as HouseholdRole,
      displayName: (m.display_name as string | null) ?? null,
      joinedAt: m.joined_at as string,
    }))
    .sort((a, b) => {
      if (a.role === b.role) {
        return a.joinedAt.localeCompare(b.joinedAt);
      }
      return a.role === 'owner' ? -1 : 1;
    });

  const invitations: ActiveInvitationItem[] = (invitesData ?? []).map((inv) => ({
    id: inv.id as string,
    token: inv.token as string,
    expiresAt: inv.expires_at as string,
    createdAt: inv.created_at as string,
  }));

  return (
    <KeluargaClient
      householdId={householdId}
      householdName={(household?.name as string | undefined) ?? 'Rumah Tangga'}
      currentUserId={user.id}
      currentRole={currentRole}
      members={members}
      invitations={invitations}
    />
  );
}
