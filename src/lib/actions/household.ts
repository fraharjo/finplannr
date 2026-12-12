'use server';

import { randomBytes } from 'node:crypto';
import { createClient as createSupabaseAdminClient } from '@supabase/supabase-js';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { getSupabaseEnv } from '@/lib/supabase/env';
import { createClient } from '@/lib/supabase/server';
import {
  buildOnboardingMetadata,
  checkCanLeaveOrDelete,
  isValidUuid,
  isValidWorkspaceMode,
  resolveGuidedWorkspaceName,
  sanitizeRedirectPath,
  validateInviteTokenFormat,
  type GuidedOnboardingInput,
  type HouseholdRole,
} from './household-rules';

export interface HouseholdActionResult {
  ok: boolean;
  error?: string;
  householdId?: string;
  token?: string;
  expiresAt?: string;
  redirectTo?: string;
}

function extractUserProfile(user: {
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}): { displayName: string | null; avatarUrl: string | null } {
  const meta = user.user_metadata ?? {};
  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (user.email ? user.email.split('@')[0] : null);
  const rawAvatar =
    (typeof meta.avatar_url === 'string' && meta.avatar_url) ||
    (typeof meta.picture === 'string' && meta.picture) ||
    null;

  return {
    displayName: rawName ? rawName.trim() : null,
    avatarUrl: rawAvatar ? rawAvatar.trim() : null,
  };
}

function mapSupabaseRpcError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('already belongs to a household')) {
    return 'Akun Anda sudah tergabung dalam rumah tangga lain.';
  }
  if (lower.includes('already been used')) {
    return 'Tautan undangan ini sudah pernah digunakan.';
  }
  if (lower.includes('expired')) {
    return 'Tautan undangan sudah kedaluwarsa.';
  }
  if (lower.includes('invitation not found')) {
    return 'Tautan undangan tidak ditemukan.';
  }
  if (lower.includes('transfer ownership')) {
    return 'Pindahkan peran Pemilik (Owner) ke anggota lain terlebih dahulu.';
  }
  if (lower.includes('only the current household owner')) {
    return 'Hanya Pemilik (Owner) saat ini yang dapat memindahkan kepemilikan.';
  }
  return 'Terjadi kesalahan saat memproses permintaan. Silakan coba lagi.';
}

async function getCallerMembership(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<{ householdId: string; role: HouseholdRole; memberCount: number } | null> {
  const { data: membership, error: memberError } = await supabase
    .from('household_members')
    .select('household_id, role')
    .eq('user_id', userId)
    .maybeSingle();

  if (memberError || !membership) {
    return null;
  }

  const { count, error: countError } = await supabase
    .from('household_members')
    .select('id', { count: 'exact', head: true })
    .eq('household_id', membership.household_id);

  if (countError || count === null) {
    return null;
  }

  return {
    householdId: membership.household_id as string,
    role: membership.role as HouseholdRole,
    memberCount: count,
  };
}

/**
 * Creates a new household with the current user as Owner and seeds default groups/items.
 */
export async function createHouseholdAction(input: {
  name: string;
}): Promise<HouseholdActionResult> {
  const trimmedName = input.name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 60) {
    return {
      ok: false,
      error: 'Nama rumah tangga harus diisi (2 sampai 60 karakter).',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const { displayName, avatarUrl } = extractUserProfile(user);

  const { data: householdId, error } = await supabase.rpc('create_household_with_owner', {
    p_name: trimmedName,
    p_display_name: displayName,
    p_avatar_url: avatarUrl,
  });

  if (error || !householdId) {
    return {
      ok: false,
      error: error ? mapSupabaseRpcError(error.message) : 'Gagal membuat rumah tangga.',
    };
  }

  revalidatePath('/');
  revalidatePath('/keluarga');

  return { ok: true, householdId: householdId as string };
}

/**
 * Provisions a workspace from the Guided Onboarding flow (solo, household, or explore)
 * and persists onboarding preferences without inventing financial balances.
 */
export async function createGuidedHouseholdAction(
  input: GuidedOnboardingInput,
): Promise<HouseholdActionResult> {
  if (!isValidWorkspaceMode(input.mode)) {
    return {
      ok: false,
      error: 'Mode ruang kerja tidak valid.',
    };
  }

  const resolvedName = resolveGuidedWorkspaceName(input.mode, input.name);
  if (resolvedName.length > 60) {
    return {
      ok: false,
      error: 'Nama ruang kerja maksimal 60 karakter.',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const meta = buildOnboardingMetadata(input);
  const { displayName, avatarUrl } = extractUserProfile(user);

  const { data: householdId, error } = await supabase.rpc(
    'create_household_with_onboarding',
    {
      p_name: resolvedName,
      p_mode: input.mode,
      p_onboarding_meta: meta,
      p_display_name: displayName,
      p_avatar_url: avatarUrl,
    },
  );

  if (error || !householdId) {
    return {
      ok: false,
      error: error
        ? mapSupabaseRpcError(error.message)
        : 'Gagal membuat ruang kerja.',
    };
  }

  // Show/hide optional categories (Kebutuhan Anak, Hewan Peliharaan, Cicilan) separately
  if (!input.skipped && typeof supabase.from === 'function') {
    const situations = new Set(meta.situations ?? []);
    const hasChildren = situations.has('has_children');
    const hasPets = situations.has('has_pets');
    const hasDebt =
      situations.has('has_debt') || meta.primaryGoals.includes('debt');

    const keysToHide: string[] = [];
    const keysToShow: string[] = [];

    if (hasChildren) {
      keysToShow.push('children_pets');
    } else {
      keysToHide.push('children_pets');
    }

    if (hasPets) {
      keysToShow.push('pets');
    } else {
      keysToHide.push('pets');
    }

    if (!hasDebt) {
      keysToHide.push('debt_installment');
    }

    if (keysToHide.length > 0) {
      await supabase
        .from('categories')
        .update({ is_hidden: true })
        .eq('household_id', householdId as string)
        .eq('section', 'cashflow_monthly')
        .in('group_key', keysToHide);
    }

    if (keysToShow.length > 0) {
      await supabase
        .from('categories')
        .update({ is_hidden: false })
        .eq('household_id', householdId as string)
        .eq('section', 'cashflow_monthly')
        .in('group_key', keysToShow);
    }
  }

  revalidatePath('/');
  revalidatePath('/keluarga');

  return { ok: true, householdId: householdId as string };
}

/**
 * Updates the current household name (Owner only, enforced by RLS).
 */
export async function updateHouseholdNameAction(input: {
  name: string;
}): Promise<HouseholdActionResult> {
  const trimmedName = input.name.trim();
  if (trimmedName.length < 2 || trimmedName.length > 60) {
    return {
      ok: false,
      error: 'Nama rumah tangga harus diisi (2 sampai 60 karakter).',
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const membership = await getCallerMembership(supabase, user.id);
  if (!membership) {
    return { ok: false, error: 'Rumah tangga tidak ditemukan.' };
  }

  if (membership.role !== 'owner') {
    return { ok: false, error: 'Hanya Pemilik (Owner) yang dapat mengubah nama rumah tangga.' };
  }

  const { error } = await supabase
    .from('households')
    .update({ name: trimmedName })
    .eq('id', membership.householdId);

  if (error) {
    return { ok: false, error: 'Gagal memperbarui nama rumah tangga.' };
  }

  revalidatePath('/');
  revalidatePath('/keluarga');
  return { ok: true, householdId: membership.householdId };
}

/**
 * Generates a single-use 7-day invitation token for the caller's household.
 */
export async function createInvitationAction(): Promise<HouseholdActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const membership = await getCallerMembership(supabase, user.id);
  if (!membership) {
    return { ok: false, error: 'Anda belum tergabung dalam rumah tangga.' };
  }

  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  const { error } = await supabase.from('invitations').insert({
    household_id: membership.householdId,
    token,
    created_by: user.id,
    expires_at: expiresAt,
  });

  if (error) {
    return { ok: false, error: 'Gagal membuat tautan undangan. Silakan coba lagi.' };
  }

  revalidatePath('/keluarga');
  return { ok: true, token, expiresAt };
}

/**
 * Revokes an unused invitation belonging to the caller's household.
 */
export async function revokeInvitationAction(
  invitationId: string,
): Promise<HouseholdActionResult> {
  if (!isValidUuid(invitationId)) {
    return { ok: false, error: 'ID undangan tidak valid.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const { error } = await supabase
    .from('invitations')
    .delete()
    .eq('id', invitationId)
    .is('used_at', null);

  if (error) {
    return { ok: false, error: 'Gagal membatalkan undangan.' };
  }

  revalidatePath('/keluarga');
  return { ok: true };
}

/**
 * Accepts a single-use invitation token and joins the target household as Member (F4).
 */
export async function acceptInvitationAction(
  rawToken: string,
): Promise<HouseholdActionResult> {
  const validation = validateInviteTokenFormat(rawToken);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Silakan masuk dengan Google terlebih dahulu.' };
  }

  const { displayName, avatarUrl } = extractUserProfile(user);

  const { data: householdId, error } = await supabase.rpc('accept_invitation', {
    p_token: validation.normalized,
    p_display_name: displayName,
    p_avatar_url: avatarUrl,
  });

  if (error || !householdId) {
    return {
      ok: false,
      error: error ? mapSupabaseRpcError(error.message) : 'Gagal menerima undangan.',
    };
  }

  revalidatePath('/');
  revalidatePath('/keluarga');
  revalidatePath(`/invite/${validation.normalized}`);

  return { ok: true, householdId: householdId as string, redirectTo: '/' };
}

/**
 * Transfers Owner role from the caller to another household member (F7).
 */
export async function transferOwnershipAction(
  newOwnerUserId: string,
): Promise<HouseholdActionResult> {
  if (!isValidUuid(newOwnerUserId)) {
    return { ok: false, error: 'Anggota tujuan tidak valid.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  if (newOwnerUserId === user.id) {
    return { ok: false, error: 'Pilih anggota lain untuk menerima peran Pemilik (Owner).' };
  }

  const { error } = await supabase.rpc('transfer_household_ownership', {
    p_new_owner_user_id: newOwnerUserId,
  });

  if (error) {
    return { ok: false, error: mapSupabaseRpcError(error.message) };
  }

  revalidatePath('/');
  revalidatePath('/keluarga');
  return { ok: true };
}

/**
 * Removes caller from household (or deletes household if caller is sole Owner) (F7).
 */
export async function leaveHouseholdAction(): Promise<HouseholdActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const membership = await getCallerMembership(supabase, user.id);
  if (!membership) {
    return { ok: false, error: 'Anda belum tergabung dalam rumah tangga.' };
  }

  const guard = checkCanLeaveOrDelete({
    role: membership.role,
    memberCount: membership.memberCount,
  });

  if (!guard.allowed) {
    return { ok: false, error: guard.error };
  }

  const { error } = await supabase.rpc('leave_household');
  if (error) {
    return { ok: false, error: mapSupabaseRpcError(error.message) };
  }

  revalidatePath('/');
  revalidatePath('/keluarga');
  return { ok: true, redirectTo: '/onboarding/create-household' };
}

/**
 * Deletes the user's account/membership (or household if sole Owner) and signs out (F7).
 */
export async function deleteMyAccountAction(): Promise<HouseholdActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return { ok: false, error: 'Sesi Anda telah berakhir. Silakan masuk kembali.' };
  }

  const membership = await getCallerMembership(supabase, user.id);
  if (membership) {
    const guard = checkCanLeaveOrDelete({
      role: membership.role,
      memberCount: membership.memberCount,
    });

    if (!guard.allowed) {
      return { ok: false, error: guard.error };
    }
  }

  const { error } = await supabase.rpc('delete_my_account');
  if (error) {
    return { ok: false, error: mapSupabaseRpcError(error.message) };
  }

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  let adminDeleteError: string | null = null;
  if (serviceRoleKey) {
    const { supabaseUrl } = getSupabaseEnv();
    const adminClient = createSupabaseAdminClient(supabaseUrl, serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
    const { error: deleteUserError } = await adminClient.auth.admin.deleteUser(user.id);
    if (deleteUserError) {
      const isAlreadyDeleted =
        deleteUserError.status === 404 ||
        deleteUserError.message.toLowerCase().includes('not found');
      if (!isAlreadyDeleted) {
        adminDeleteError = deleteUserError.message;
      }
    }
  }

  await supabase.auth.signOut();
  revalidatePath('/');
  revalidatePath('/keluarga');

  if (adminDeleteError) {
    return {
      ok: false,
      error:
        'Data keanggotaan sudah dihapus dan sesi ditutup, tetapi penghapusan akun autentikasi gagal. Silakan hubungi pengelola.',
    };
  }

  return { ok: true, redirectTo: '/login?deleted=1' };
}

/**
 * Signs out the current user and redirects to /login (preserving an optional safe `next` path).
 */
export async function signOutAction(formData?: FormData): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();

  const rawNext =
    formData && typeof formData.get === 'function'
      ? formData.get('next')
      : null;
  const safeNext = sanitizeRedirectPath(
    typeof rawNext === 'string' ? rawNext : null,
  );

  const target =
    safeNext !== '/'
      ? `/login?next=${encodeURIComponent(safeNext)}`
      : '/login';
  redirect(target);
}
