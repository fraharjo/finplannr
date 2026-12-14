import { describe, expect, it } from 'vitest';
import {
  calculateGoalMetrics,
  isMissingGoalsTableError,
  validateGoalFields,
} from '../goals-rules';

describe('goals-rules', () => {
  it('validates goal fields and rejects empty title or non-positive target', () => {
    expect(
      validateGoalFields({ title: '  ', targetAmount: 1_000_000 }),
    ).toMatchObject({ ok: false });

    expect(
      validateGoalFields({ title: 'Dana Darurat', targetAmount: 0 }),
    ).toMatchObject({ ok: false });

    expect(
      validateGoalFields({
        title: 'Dana Darurat',
        category: 'emergency_fund',
        targetAmount: 36_000_000,
        currentAmount: 12_000_000,
        targetDate: '2027-12-01',
      }),
    ).toEqual({
      ok: true,
      data: {
        title: 'Dana Darurat',
        category: 'emergency_fund',
        targetAmount: 36_000_000,
        currentAmount: 12_000_000,
        targetDate: '2027-12-01',
        notes: null,
      },
    });
  });

  it('computes progress percentage and required monthly savings', () => {
    const metrics = calculateGoalMetrics(
      {
        targetAmount: 36_000_000,
        currentAmount: 12_000_000,
        targetDate: '2027-12-14',
      },
      '2026-12-14',
    );

    expect(metrics.progressPct).toBe(33);
    expect(metrics.remainingAmount).toBe(24_000_000);
    expect(metrics.isCompleted).toBe(false);
    expect(metrics.monthsRemaining).toBe(12);
    expect(metrics.monthlyTargetNeeded).toBe(2_000_000);
  });

  it('marks goal completed when currentAmount meets or exceeds targetAmount', () => {
    const metrics = calculateGoalMetrics(
      {
        targetAmount: 10_000_000,
        currentAmount: 12_000_000,
        targetDate: '2027-06-01',
      },
      '2026-12-14',
    );

    expect(metrics.progressPct).toBe(100);
    expect(metrics.remainingAmount).toBe(0);
    expect(metrics.isCompleted).toBe(true);
    expect(metrics.monthlyTargetNeeded).toBe(0);
  });

  it('detects missing financial_goals table errors', () => {
    expect(isMissingGoalsTableError({ code: '42P01', message: '' })).toBe(true);
    expect(isMissingGoalsTableError({ code: 'PGRST205', message: '' })).toBe(
      true,
    );
    expect(
      isMissingGoalsTableError({
        code: null,
        message: 'relation "public.financial_goals" does not exist',
      }),
    ).toBe(true);
    expect(
      isMissingGoalsTableError({ code: '23505', message: 'duplicate' }),
    ).toBe(false);
  });
});
