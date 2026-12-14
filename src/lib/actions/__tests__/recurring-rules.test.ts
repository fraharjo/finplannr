import { describe, expect, it } from 'vitest';
import {
  getBillDueStatus,
  isMissingRecurringTableError,
  validateRecurringBillFields,
} from '../recurring-rules';

describe('recurring-rules', () => {
  it('validates recurring bill fields including optional installment tenor', () => {
    expect(
      validateRecurringBillFields({
        title: 'KPR Rumah',
        kind: 'expense',
        amount: 3_500_000,
        dueDay: 10,
        totalInstallments: 120,
        paidInstallments: 12,
      }),
    ).toEqual({
      ok: true,
      data: {
        title: 'KPR Rumah',
        kind: 'expense',
        amount: 3_500_000,
        dueDay: 10,
        totalInstallments: 120,
        paidInstallments: 12,
      },
    });

    expect(
      validateRecurringBillFields({
        title: 'Listrik',
        amount: 200_000,
        dueDay: 35,
      }),
    ).toMatchObject({ ok: false });
  });

  it('computes due status accurately', () => {
    expect(
      getBillDueStatus(
        {
          dueDay: 10,
          lastPaidPeriod: '2026-12',
          totalInstallments: null,
          paidInstallments: 0,
        },
        '2026-12',
        14,
      ),
    ).toBe('paid');

    expect(
      getBillDueStatus(
        {
          dueDay: 10,
          lastPaidPeriod: '2026-11',
          totalInstallments: null,
          paidInstallments: 0,
        },
        '2026-12',
        14,
      ),
    ).toBe('overdue');

    expect(
      getBillDueStatus(
        {
          dueDay: 16,
          lastPaidPeriod: '2026-11',
          totalInstallments: null,
          paidInstallments: 0,
        },
        '2026-12',
        14,
      ),
    ).toBe('due_soon');

    expect(
      getBillDueStatus(
        {
          dueDay: 25,
          lastPaidPeriod: null,
          totalInstallments: 12,
          paidInstallments: 12,
        },
        '2026-12',
        14,
      ),
    ).toBe('completed');
  });

  it('detects missing recurring_bills table errors', () => {
    expect(isMissingRecurringTableError({ code: '42P01', message: '' })).toBe(
      true,
    );
    expect(isMissingRecurringTableError({ code: '23505', message: '' })).toBe(
      false,
    );
  });
});
