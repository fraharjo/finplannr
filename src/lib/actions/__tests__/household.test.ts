import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  createClientMock,
  createAdminClientMock,
  deleteUserAdminMock,
  revalidatePathMock,
  redirectMock,
} = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  createAdminClientMock: vi.fn(),
  deleteUserAdminMock: vi.fn(),
  revalidatePathMock: vi.fn(),
  redirectMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: createClientMock,
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: createAdminClientMock,
}));

vi.mock('next/cache', () => ({
  revalidatePath: revalidatePathMock,
}));

vi.mock('next/navigation', () => ({
  redirect: redirectMock,
}));

import { detectInAppBrowser } from '@/lib/auth/in-app-browser';
import {
  checkCanLeaveOrDelete,
  evaluateInvitationState,
  sanitizeRedirectPath,
  validateInviteTokenFormat,
} from '@/lib/actions/household-rules';
import {
  acceptInvitationAction,
  createHouseholdAction,
  deleteMyAccountAction,
  leaveHouseholdAction,
  signOutAction,
  transferOwnershipAction,
} from '@/lib/actions/household';

describe('detectInAppBrowser', () => {
  it('detects common chat and social app in-app browsers', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21B80 WhatsApp/2.23.24.80',
      ),
    ).toEqual({ isInAppBrowser: true, appName: 'WhatsApp' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.144 Mobile Safari/537.36 Instagram 312.0.0.34.111 Android',
      ),
    ).toEqual({ isInAppBrowser: true, appName: 'Instagram' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21A329 [FBAN/FBIOS;FBAV/440.0.0.48.108;FBBV/535123456]',
      ),
    ).toEqual({ isInAppBrowser: true, appName: 'Facebook' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21A329 Safari Line/13.19.0',
      ),
    ).toEqual({ isInAppBrowser: true, appName: 'LINE' });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 13; Pixel 6; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/119.0.0.0 Mobile Safari/537.36',
      ),
    ).toEqual({ isInAppBrowser: true, appName: 'Browser Aplikasi' });
  });

  it('does not flag standard Safari, Chrome Android, Chrome iOS, or desktop browsers', () => {
    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ isInAppBrowser: false, appName: null });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Mobile Safari/537.36',
      ),
    ).toEqual({ isInAppBrowser: false, appName: null });

    expect(
      detectInAppBrowser(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/121.0.6167.66 Mobile/15E148 Safari/604.1',
      ),
    ).toEqual({ isInAppBrowser: false, appName: null });

    expect(detectInAppBrowser('')).toEqual({ isInAppBrowser: false, appName: null });
  });
});

describe('Invite token validation and state evaluation', () => {
  it('validates invite token format strictly', () => {
    expect(validateInviteTokenFormat('  ')).toEqual({
      valid: false,
      normalized: '',
      error: 'Token undangan tidak valid.',
    });
    expect(validateInviteTokenFormat('short')).toEqual({
      valid: false,
      normalized: 'short',
      error: 'Token undangan tidak valid.',
    });
    expect(validateInviteTokenFormat('../secret-token-123')).toEqual({
      valid: false,
      normalized: '../secret-token-123',
      error: 'Token undangan tidak valid.',
    });
    expect(validateInviteTokenFormat('  AbCdEf12_34-567890  ')).toEqual({
      valid: true,
      normalized: 'AbCdEf12_34-567890',
    });
  });

  it('evaluates invite states including expired, used, not_found, already_in_household, and valid', () => {
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 60_000).toISOString();

    expect(
      evaluateInvitationState(
        { householdName: null, status: 'not_found', expiresAt: null },
        null,
      ),
    ).toMatchObject({ status: 'not_found', canAccept: false });

    expect(
      evaluateInvitationState(
        { householdName: 'Keluarga A', status: 'used', expiresAt: future },
        null,
      ),
    ).toMatchObject({ status: 'used', canAccept: false });

    expect(
      evaluateInvitationState(
        { householdName: 'Keluarga A', status: 'valid', expiresAt: past },
        null,
      ),
    ).toMatchObject({ status: 'expired', canAccept: false });

    expect(
      evaluateInvitationState(
        { householdName: 'Keluarga A', status: 'valid', expiresAt: future },
        'hh-existing',
      ),
    ).toMatchObject({ status: 'already_in_household', canAccept: false });

    expect(
      evaluateInvitationState(
        { householdName: 'Keluarga A', status: 'valid', expiresAt: future },
        null,
      ),
    ).toMatchObject({
      status: 'valid',
      canAccept: true,
      householdName: 'Keluarga A',
      expiresAt: future,
    });
  });
});

describe('Owner-transfer-before-leave guard (F7)', () => {
  it('blocks an owner from leaving or deleting account while other members remain', () => {
    const result = checkCanLeaveOrDelete({ role: 'owner', memberCount: 2 });
    expect(result.allowed).toBe(false);
    expect(result.action).toBe('blocked_transfer_required');
    expect(result.error).toMatch(/pindahkan peran pemilik/i);
  });

  it('allows a sole owner to delete household and a regular member to leave', () => {
    expect(checkCanLeaveOrDelete({ role: 'owner', memberCount: 1 })).toEqual({
      allowed: true,
      action: 'delete_household',
    });

    expect(checkCanLeaveOrDelete({ role: 'member', memberCount: 2 })).toEqual({
      allowed: true,
      action: 'leave_only',
    });
  });
});

describe('sanitizeRedirectPath', () => {
  it('only allows safe relative app paths and normalizes auth loop targets to /', () => {
    expect(sanitizeRedirectPath('/invite/token-123')).toBe('/invite/token-123');
    expect(sanitizeRedirectPath('/keluarga')).toBe('/keluarga');
    expect(sanitizeRedirectPath('/login-help')).toBe('/login-help');
    expect(sanitizeRedirectPath('/login')).toBe('/');
    expect(sanitizeRedirectPath('/login?next=/login')).toBe('/');
    expect(sanitizeRedirectPath('/login/')).toBe('/');
    expect(sanitizeRedirectPath('/auth')).toBe('/');
    expect(sanitizeRedirectPath('/auth/callback?code=abc')).toBe('/');
    expect(sanitizeRedirectPath('//evil.com')).toBe('/');
    expect(sanitizeRedirectPath('https://evil.com')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
    expect(sanitizeRedirectPath(undefined)).toBe('/');
  });
});

describe('signOutAction', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects to /login by default and preserves safe ?next=/invite/... when provided via FormData', async () => {
    const signOutMock = vi.fn(async () => ({ error: null }));
    createClientMock.mockResolvedValue({
      auth: { signOut: signOutMock },
    });

    await signOutAction();
    expect(signOutMock).toHaveBeenCalledTimes(1);
    expect(redirectMock).toHaveBeenLastCalledWith('/login');

    const inviteForm = new FormData();
    inviteForm.set('next', '/invite/token-abc-123');
    await signOutAction(inviteForm);
    expect(redirectMock).toHaveBeenLastCalledWith(
      '/login?next=%2Finvite%2Ftoken-abc-123',
    );

    const loopForm = new FormData();
    loopForm.set('next', '/login?next=/login');
    await signOutAction(loopForm);
    expect(redirectMock).toHaveBeenLastCalledWith('/login');
  });
});

describe('Household server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    createAdminClientMock.mockReturnValue({
      auth: {
        admin: {
          deleteUser: deleteUserAdminMock,
        },
      },
    });
  });

  it('rejects leaveHouseholdAction and deleteMyAccountAction when owner has other members', async () => {
    const rpcMock = vi.fn();
    const signOutMock = vi.fn();

    const maybeSingleMock = vi.fn(async () => ({
      data: { household_id: 'hh-1', role: 'owner' },
      error: null,
    }));
    const countEqMock = vi.fn(async () => ({
      count: 2,
      error: null,
    }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: 'user-owner', user_metadata: {} } },
          error: null,
        }),
        signOut: signOutMock,
      },
      from: (table: string) => {
        if (table !== 'household_members') {
          throw new Error(`Unexpected table ${table}`);
        }
        return {
          select: (_cols: string, opts?: { count?: string; head?: boolean }) => {
            if (opts?.head) {
              return { eq: countEqMock };
            }
            return {
              eq: () => ({ maybeSingle: maybeSingleMock }),
            };
          },
        };
      },
      rpc: rpcMock,
    });

    const leaveResult = await leaveHouseholdAction();
    expect(leaveResult.ok).toBe(false);
    expect(leaveResult.error).toMatch(/pemilik/i);
    expect(rpcMock).not.toHaveBeenCalled();

    const deleteResult = await deleteMyAccountAction();
    expect(deleteResult.ok).toBe(false);
    expect(deleteResult.error).toMatch(/pemilik/i);
    expect(rpcMock).not.toHaveBeenCalled();
    expect(signOutMock).not.toHaveBeenCalled();
  });

  it('calls create_household_with_owner RPC with user metadata', async () => {
    const rpcMock = vi.fn(async () => ({ data: 'hh-new', error: null }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: {
            user: {
              id: 'user-1',
              email: 'budi@example.com',
              user_metadata: {
                full_name: 'Budi Santoso',
                avatar_url: 'https://example.com/avatar.jpg',
              },
            },
          },
          error: null,
        }),
      },
      rpc: rpcMock,
    });

    const result = await createHouseholdAction({ name: '  Keluarga Budi  ' });
    expect(result).toEqual({ ok: true, householdId: 'hh-new' });
    expect(rpcMock).toHaveBeenCalledWith('create_household_with_owner', {
      p_name: 'Keluarga Budi',
      p_display_name: 'Budi Santoso',
      p_avatar_url: 'https://example.com/avatar.jpg',
    });
  });

  it('validates invite token before RPC in acceptInvitationAction and rejects self-transfer', async () => {
    const rpcMock = vi.fn();
    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: '11111111-1111-4111-8111-111111111111', user_metadata: {} } },
          error: null,
        }),
      },
      rpc: rpcMock,
    });

    const badInvite = await acceptInvitationAction('bad');
    expect(badInvite.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();

    const selfTransfer = await transferOwnershipAction('11111111-1111-4111-8111-111111111111');
    expect(selfTransfer.ok).toBe(false);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('deletes auth.users via admin client when SUPABASE_SERVICE_ROLE_KEY is configured and skips when absent', async () => {
    const rpcMock = vi.fn(async () => ({ error: null }));
    const signOutMock = vi.fn(async () => ({ error: null }));
    const maybeSingleMock = vi.fn(async () => ({
      data: { household_id: 'hh-1', role: 'member' },
      error: null,
    }));
    const countEqMock = vi.fn(async () => ({ count: 2, error: null }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({
          data: { user: { id: 'user-member-1', user_metadata: {} } },
          error: null,
        }),
        signOut: signOutMock,
      },
      from: () => ({
        select: (_cols: string, opts?: { count?: string; head?: boolean }) =>
          opts?.head
            ? { eq: countEqMock }
            : { eq: () => ({ maybeSingle: maybeSingleMock }) },
      }),
      rpc: rpcMock,
    });

    // Without SUPABASE_SERVICE_ROLE_KEY: completes RPC + signOut cleanly without admin client
    const withoutKeyResult = await deleteMyAccountAction();
    expect(withoutKeyResult).toEqual({ ok: true, redirectTo: '/login?deleted=1' });
    expect(rpcMock).toHaveBeenCalledWith('delete_my_account');
    expect(createAdminClientMock).not.toHaveBeenCalled();
    expect(signOutMock).toHaveBeenCalledTimes(1);

    // With SUPABASE_SERVICE_ROLE_KEY: calls auth.admin.deleteUser(user.id)
    const prevUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const prevAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-secret';
    deleteUserAdminMock.mockResolvedValue({ data: { user: null }, error: null });

    try {
      const withKeyResult = await deleteMyAccountAction();
      expect(withKeyResult).toEqual({ ok: true, redirectTo: '/login?deleted=1' });
      expect(createAdminClientMock).toHaveBeenCalledWith(
        'https://example.supabase.co',
        'service-role-secret',
        expect.objectContaining({
          auth: { autoRefreshToken: false, persistSession: false },
        }),
      );
      expect(deleteUserAdminMock).toHaveBeenCalledWith('user-member-1');
      expect(signOutMock).toHaveBeenCalledTimes(2);
    } finally {
      delete process.env.SUPABASE_SERVICE_ROLE_KEY;
      if (prevUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
      else process.env.NEXT_PUBLIC_SUPABASE_URL = prevUrl;
      if (prevAnon === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = prevAnon;
    }
  });
});

describe('SQL migration 0002_household_leave_and_delete.sql', () => {
  it('defines owner self-delete RLS tightening on households and members, GUC reset, leave_household, and delete_my_account RPCs', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../../../supabase/migrations/0002_household_leave_and_delete.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('households_delete_owner');
    expect(sql).toContain('household_members_delete_self_or_owner');
    expect(sql).toContain('household_member_count');
    expect(sql).toContain("set_config('finplannr.allow_membership_mutation', '', true)");
    expect(sql).toContain('create or replace function public.leave_household()');
    expect(sql).toContain('create or replace function public.delete_my_account()');
  });
});

describe('SQL migration 0003_entries_active_unique_and_idempotent_seed.sql', () => {
  it('defines partial unique indexes for active entries and idempotent seeding', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../../../supabase/migrations/0003_entries_active_unique_and_idempotent_seed.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('idx_entries_active_snapshot_unique_name');
    expect(sql).toContain('idx_entries_active_annual_unique_name');
    expect(sql).toContain('where is_deleted = false and snapshot_id is not null');
    expect(sql).toContain('where is_deleted = false and snapshot_id is null');
    expect(sql).toContain('on conflict do nothing');
  });
});

describe('Guided onboarding rules and migration 0005', () => {
  it('resolves workspace names for solo, household, and explore modes', async () => {
    const rules = await import('../household-rules');
    expect(rules.resolveGuidedWorkspaceName('solo')).toBe('Keuangan Pribadi');
    expect(rules.resolveGuidedWorkspaceName('explore')).toBe('Keuangan Pribadi');
    expect(rules.resolveGuidedWorkspaceName('household')).toBe('Keuangan Keluarga');
    expect(rules.resolveGuidedWorkspaceName('household', 'Keluarga Fadli')).toBe(
      'Keluarga Fadli',
    );
  });

  it('creates guided household and saves onboarding metadata via atomic RPC', async () => {
    const GUIDE_USER_ID = '11111111-1111-4111-8111-111111111111';
    const GUIDE_HOUSEHOLD_ID = '22222222-2222-4222-8222-222222222222';
    const rpcMock = vi
      .fn()
      .mockResolvedValueOnce({ data: GUIDE_HOUSEHOLD_ID, error: null });

    createClientMock.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: {
            user: {
              id: GUIDE_USER_ID,
              user_metadata: { full_name: 'Fadli' },
            },
          },
          error: null,
        }),
      },
      rpc: rpcMock,
    });

    const { createGuidedHouseholdAction } = await import('../household');
    const res = await createGuidedHouseholdAction({
      mode: 'solo',
      primaryGoals: ['cashflow', 'emergency_fund'],
      trackingCadence: 'weekly',
      monthlyEstimateRange: '5m_to_15m',
    });

    expect(res).toEqual({ ok: true, householdId: GUIDE_HOUSEHOLD_ID });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock).toHaveBeenCalledWith('create_household_with_onboarding', {
      p_name: 'Keuangan Pribadi',
      p_mode: 'solo',
      p_onboarding_meta: {
        primaryGoals: ['cashflow', 'emergency_fund'],
        trackingCadence: 'weekly',
        monthlyEstimateRange: '5m_to_15m',
        skipped: false,
      },
      p_display_name: 'Fadli',
      p_avatar_url: null,
    });
  });

  it('defines mode and onboarding_meta columns in 0005_onboarding_profile.sql', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../../../supabase/migrations/0005_onboarding_profile.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('add column if not exists mode text');
    expect(sql).toContain('add column if not exists onboarding_meta jsonb');
    expect(sql).toContain('save_household_onboarding');
  });

  it('defines solo entry label normalization in 0006_solo_seed_entries.sql', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../../../supabase/migrations/0006_solo_seed_entries.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    expect(sql).toContain('apply_solo_entry_labels');
    expect(sql).toContain('Gaji Utama');
    expect(sql).toContain('Makan & Minum');
  });
});
