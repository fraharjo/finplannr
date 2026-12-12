export type HouseholdRole = 'owner' | 'member';

export interface InviteTokenValidationResult {
  valid: boolean;
  normalized: string;
  error?: string;
}

export type InvitationComputedStatus =
  | 'valid'
  | 'used'
  | 'expired'
  | 'not_found'
  | 'already_in_household';

export interface InvitationStateResult {
  status: InvitationComputedStatus;
  canAccept: boolean;
  householdName: string | null;
  expiresAt: string | null;
  message: string;
}

export interface LeaveOrDeleteGuardResult {
  allowed: boolean;
  action: 'delete_household' | 'leave_only' | 'blocked_transfer_required';
  error?: string;
}

const INVITE_TOKEN_REGEX = /^[A-Za-z0-9_-]{8,128}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates that an invite token is non-empty and matches the URL-safe token format.
 */
export function validateInviteTokenFormat(rawToken: string): InviteTokenValidationResult {
  const normalized = rawToken.trim();
  if (!INVITE_TOKEN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Token undangan tidak valid.',
    };
  }

  return {
    valid: true,
    normalized,
  };
}

/**
 * Validates UUID format for member user IDs passed to ownership transfer.
 */
export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Evaluates invitation eligibility and user-facing status message (F4).
 */
export function evaluateInvitationState(
  invite: {
    householdName: string | null;
    status: string;
    expiresAt: string | null;
  },
  currentUserHouseholdId: string | null,
  nowMs: number = Date.now(),
): InvitationStateResult {
  if (invite.status === 'not_found') {
    return {
      status: 'not_found',
      canAccept: false,
      householdName: null,
      expiresAt: null,
      message: 'Tautan undangan tidak ditemukan atau sudah dibatalkan.',
    };
  }

  if (invite.status === 'used') {
    return {
      status: 'used',
      canAccept: false,
      householdName: invite.householdName,
      expiresAt: invite.expiresAt,
      message: 'Tautan undangan ini sudah pernah digunakan.',
    };
  }

  const expiresAtMs = invite.expiresAt ? Date.parse(invite.expiresAt) : Number.NaN;
  const isExpiredByTime = Number.isFinite(expiresAtMs) && expiresAtMs <= nowMs;

  if (invite.status === 'expired' || isExpiredByTime) {
    return {
      status: 'expired',
      canAccept: false,
      householdName: invite.householdName,
      expiresAt: invite.expiresAt,
      message: 'Tautan undangan sudah kedaluwarsa (berlaku 7 hari). Minta pasangan membuat tautan baru.',
    };
  }

  if (currentUserHouseholdId) {
    return {
      status: 'already_in_household',
      canAccept: false,
      householdName: invite.householdName,
      expiresAt: invite.expiresAt,
      message:
        'Akun Anda sudah tergabung dalam rumah tangga lain. Satu akun hanya dapat bergabung di satu rumah tangga.',
    };
  }

  return {
    status: 'valid',
    canAccept: true,
    householdName: invite.householdName,
    expiresAt: invite.expiresAt,
    message: 'Tautan undangan aktif dan siap digunakan.',
  };
}

/**
 * Enforces F7: an Owner cannot leave or delete their account while other members remain.
 */
export function checkCanLeaveOrDelete(params: {
  role: HouseholdRole;
  memberCount: number;
}): LeaveOrDeleteGuardResult {
  if (params.role === 'owner' && params.memberCount > 1) {
    return {
      allowed: false,
      action: 'blocked_transfer_required',
      error:
        'Pindahkan peran Pemilik (Owner) ke anggota lain terlebih dahulu sebelum keluar atau menghapus akun.',
    };
  }

  if (params.role === 'owner' && params.memberCount <= 1) {
    return {
      allowed: true,
      action: 'delete_household',
    };
  }

  return {
    allowed: true,
    action: 'leave_only',
  };
}

/**
 * Restricts post-auth redirect targets to safe app-relative paths.
 */
export function sanitizeRedirectPath(nextPath: string | null | undefined): string {
  if (!nextPath || typeof nextPath !== 'string') {
    return '/';
  }

  const trimmed = nextPath.trim();
  if (!trimmed.startsWith('/')) {
    return '/';
  }

  // Block protocol-relative URLs (`//evil.com`), backslash tricks (`/\evil.com`), or control chars
  if (
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    /[\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    return '/';
  }

  // Normalize auth entry and callback routes to `/` so `/login?next=/login` or `/auth/*` cannot loop
  const pathnameOnly = trimmed.split(/[?#]/, 1)[0];
  if (
    pathnameOnly === '/login' ||
    pathnameOnly.startsWith('/login/') ||
    pathnameOnly === '/auth' ||
    pathnameOnly.startsWith('/auth/')
  ) {
    return '/';
  }

  return trimmed;
}

export type WorkspaceMode = 'solo' | 'household' | 'explore';

const ALLOWED_MODES = new Set<WorkspaceMode>(['solo', 'household', 'explore']);
const ALLOWED_GOALS = new Set([
  'cashflow',
  'emergency_fund',
  'debt',
  'investments',
  'check_up',
]);
const ALLOWED_CADENCES = new Set([
  'daily_weekly',
  'weekly',
  'monthly',
  'casual',
]);
const ALLOWED_ESTIMATES = new Set([
  'under_5m',
  '5m_to_15m',
  'over_15m',
  'skipped',
]);

const ALLOWED_SITUATIONS = new Set(['has_children', 'has_pets', 'has_debt']);

export interface GuidedOnboardingInput {
  mode: WorkspaceMode;
  name?: string;
  primaryGoals?: string[];
  situations?: string[];
  trackingCadence?: string | null;
  monthlyEstimateRange?: string | null;
  skipped?: boolean;
}

export function isValidWorkspaceMode(mode: unknown): mode is WorkspaceMode {
  return typeof mode === 'string' && ALLOWED_MODES.has(mode as WorkspaceMode);
}

/**
 * Resolves the default workspace name based on onboarding mode and optional user input.
 */
export function resolveGuidedWorkspaceName(
  mode: WorkspaceMode,
  customName?: string,
): string {
  const trimmed = customName?.trim() ?? '';
  if (mode === 'household') {
    return trimmed.length >= 2 ? trimmed : 'Keuangan Keluarga';
  }
  return trimmed.length >= 2 ? trimmed : 'Keuangan Pribadi';
}

export function buildOnboardingMetadata(input: GuidedOnboardingInput): {
  primaryGoals: string[];
  situations?: string[];
  trackingCadence: string | null;
  monthlyEstimateRange: string | null;
  skipped: boolean;
} {
  const filteredGoals = Array.isArray(input.primaryGoals)
    ? Array.from(
        new Set(
          input.primaryGoals.filter(
            (g) => typeof g === 'string' && ALLOWED_GOALS.has(g),
          ),
        ),
      )
    : [];

  const filteredSituations = Array.isArray(input.situations)
    ? Array.from(
        new Set(
          input.situations.filter(
            (s) => typeof s === 'string' && ALLOWED_SITUATIONS.has(s),
          ),
        ),
      )
    : undefined;

  const cadence =
    typeof input.trackingCadence === 'string' &&
    ALLOWED_CADENCES.has(input.trackingCadence)
      ? input.trackingCadence
      : null;

  const estimate =
    typeof input.monthlyEstimateRange === 'string' &&
    ALLOWED_ESTIMATES.has(input.monthlyEstimateRange)
      ? input.monthlyEstimateRange
      : null;

  return {
    primaryGoals: filteredGoals,
    ...(filteredSituations !== undefined
      ? { situations: filteredSituations }
      : {}),
    trackingCadence: cadence,
    monthlyEstimateRange: estimate,
    skipped: Boolean(input.skipped),
  };
}

export interface OnboardingMetadata {
  primaryGoals: string[];
  situations: string[];
  trackingCadence: string | null;
  monthlyEstimateRange: 'under_5m' | '5m_to_15m' | 'over_15m' | 'skipped' | null;
  skipped: boolean;
}

export const GOAL_LABELS: Record<string, string> = {
  cashflow: 'Rapihin pengeluaran',
  emergency_fund: 'Dana darurat',
  debt: 'Cicilan & utang',
  investments: 'Tabungan & investasi',
  check_up: 'Cek kesehatan finansial',
};

const GOAL_TO_RATIOS: Record<string, readonly string[]> = {
  emergency_fund: ['liquidity', 'liquid_to_net_worth'],
  cashflow: ['savings', 'liquidity'],
  debt: ['debt_service', 'non_mortgage_debt_service', 'debt_to_asset', 'solvency'],
  investments: ['invest_to_net_worth', 'savings'],
  check_up: [],
};

/**
 * Safely parses `households.onboarding_meta` JSONB from Supabase into typed metadata.
 */
export function parseOnboardingMeta(raw: unknown): OnboardingMetadata {
  if (!raw || typeof raw !== 'object') {
    return {
      primaryGoals: [],
      situations: [],
      trackingCadence: null,
      monthlyEstimateRange: null,
      skipped: false,
    };
  }
  const obj = raw as Record<string, unknown>;
  const parsed = buildOnboardingMetadata({
    mode: 'solo',
    primaryGoals: Array.isArray(obj.primaryGoals)
      ? (obj.primaryGoals as string[])
      : [],
    situations: Array.isArray(obj.situations)
      ? (obj.situations as string[])
      : [],
    trackingCadence:
      typeof obj.trackingCadence === 'string' ? obj.trackingCadence : null,
    monthlyEstimateRange:
      typeof obj.monthlyEstimateRange === 'string'
        ? obj.monthlyEstimateRange
        : null,
    skipped: Boolean(obj.skipped),
  });

  return {
    ...parsed,
    situations: parsed.situations ?? [],
    monthlyEstimateRange:
      parsed.monthlyEstimateRange as OnboardingMetadata['monthlyEstimateRange'],
  };
}

/**
 * Returns the set of Check Up ratio IDs prioritized by the user's onboarding goals.
 */
export function getPriorityRatioIdsForGoals(goals: string[]): Set<string> {
  const result = new Set<string>();
  for (const goal of goals) {
    const mapped = GOAL_TO_RATIOS[goal];
    if (!mapped) continue;
    for (const ratioId of mapped) {
      result.add(ratioId);
    }
  }
  return result;
}
