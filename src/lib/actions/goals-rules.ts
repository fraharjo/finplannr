export const GOAL_CATEGORIES = [
  'emergency_fund',
  'home',
  'education',
  'investment',
  'vacation',
  'debt_free',
  'custom',
] as const;

export type GoalCategory = (typeof GOAL_CATEGORIES)[number];

export interface FinancialGoalDTO {
  id: string;
  householdId: string;
  title: string;
  category: GoalCategory;
  targetAmount: number;
  currentAmount: number;
  targetDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoalMetrics {
  progressPct: number;
  remainingAmount: number;
  isCompleted: boolean;
  monthsRemaining: number | null;
  monthlyTargetNeeded: number | null;
}

export const GOAL_CATEGORY_LABELS: Record<GoalCategory, string> = {
  emergency_fund: 'Dana Darurat',
  home: 'Properti / DP Rumah',
  education: 'Pendidikan',
  investment: 'Investasi & Pensiun',
  vacation: 'Liburan & Gaya Hidup',
  debt_free: 'Pelunasan Utang',
  custom: 'Target Lainnya',
};

export function isGoalCategory(value: unknown): value is GoalCategory {
  return (
    typeof value === 'string' &&
    (GOAL_CATEGORIES as readonly string[]).includes(value)
  );
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map((part) => Number.parseInt(part, 10));
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

export function validateGoalFields(input: {
  title?: unknown;
  category?: unknown;
  targetAmount?: unknown;
  currentAmount?: unknown;
  targetDate?: unknown;
  notes?: unknown;
}):
  | {
      ok: true;
      data: {
        title: string;
        category: GoalCategory;
        targetAmount: number;
        currentAmount: number;
        targetDate: string | null;
        notes: string | null;
      };
    }
  | { ok: false; message: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 1 || title.length > 80) {
    return {
      ok: false,
      message: 'Nama tujuan harus diisi (maksimal 80 karakter).',
    };
  }

  const category = input.category ?? 'custom';
  if (!isGoalCategory(category)) {
    return { ok: false, message: 'Kategori tujuan tidak valid.' };
  }

  const targetAmount =
    typeof input.targetAmount === 'number'
      ? Math.round(input.targetAmount)
      : Number.NaN;
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    return { ok: false, message: 'Target dana harus lebih dari Rp 0.' };
  }

  const currentAmount =
    input.currentAmount === undefined || input.currentAmount === null
      ? 0
      : typeof input.currentAmount === 'number'
        ? Math.round(input.currentAmount)
        : Number.NaN;
  if (!Number.isFinite(currentAmount) || currentAmount < 0) {
    return {
      ok: false,
      message: 'Dana terkumpul tidak boleh bernilai negatif.',
    };
  }

  let targetDate: string | null = null;
  if (typeof input.targetDate === 'string' && input.targetDate.trim() !== '') {
    const trimmedDate = input.targetDate.trim();
    if (!isValidIsoDate(trimmedDate)) {
      return { ok: false, message: 'Format tanggal target tidak valid.' };
    }
    targetDate = trimmedDate;
  }

  const notes =
    typeof input.notes === 'string' && input.notes.trim() !== ''
      ? input.notes.trim().slice(0, 240)
      : null;

  return {
    ok: true,
    data: {
      title,
      category,
      targetAmount,
      currentAmount,
      targetDate,
      notes,
    },
  };
}

function getTodayJakartaIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/**
 * Computes progress percentage, remaining amount, months remaining, and required monthly savings.
 */
export function calculateGoalMetrics(
  goal: Pick<FinancialGoalDTO, 'targetAmount' | 'currentAmount' | 'targetDate'>,
  referenceDateIso: string = getTodayJakartaIso(),
): GoalMetrics {
  const safeTarget = Math.max(1, goal.targetAmount);
  const safeCurrent = Math.max(0, goal.currentAmount);
  const remainingAmount = Math.max(0, safeTarget - safeCurrent);
  const isCompleted = safeCurrent >= safeTarget;
  const progressPct = Math.min(
    100,
    Math.round((safeCurrent / safeTarget) * 100),
  );

  if (!goal.targetDate || !isValidIsoDate(goal.targetDate)) {
    return {
      progressPct,
      remainingAmount,
      isCompleted,
      monthsRemaining: null,
      monthlyTargetNeeded: null,
    };
  }

  const [refY, refM] = referenceDateIso
    .split('-')
    .map((p) => Number.parseInt(p, 10));
  const [tgtY, tgtM] = goal.targetDate
    .split('-')
    .map((p) => Number.parseInt(p, 10));
  const diffMonths = (tgtY - refY) * 12 + (tgtM - refM);

  if (diffMonths <= 0) {
    return {
      progressPct,
      remainingAmount,
      isCompleted,
      monthsRemaining: 0,
      monthlyTargetNeeded: isCompleted ? 0 : remainingAmount,
    };
  }

  return {
    progressPct,
    remainingAmount,
    isCompleted,
    monthsRemaining: diffMonths,
    monthlyTargetNeeded: isCompleted
      ? 0
      : Math.ceil(remainingAmount / diffMonths),
  };
}

export function isMissingGoalsTableError(error: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('financial_goals') &&
    (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}
