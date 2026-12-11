import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createClientMock, revalidatePathMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(),
  revalidatePathMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: createClientMock,
}));

vi.mock('next/cache', () => ({
  revalidatePath: revalidatePathMock,
}));

import {
  buildPeriodQuery,
  getQuickSuggestionsForCategory,
  hasDuplicateActiveEntryName,
  normalizeEntryName,
} from '@/lib/actions/entries-rules';
import {
  restoreEntry,
  softDeleteEntry,
  toggleHideCategory,
  upsertEntryWithVersion,
} from '@/lib/actions/entries';

const HOUSEHOLD_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SNAPSHOT_ID = '33333333-3333-4333-8333-333333333333';
const DEBT_CATEGORY_ID = '44444444-4444-4444-8444-444444444444';
const HOUSEHOLD_CATEGORY_ID = '55555555-5555-4555-8555-555555555555';
const ANNUAL_CATEGORY_ID = '66666666-6666-4666-8666-666666666666';
const ENTRY_ID = '77777777-7777-4777-8777-777777777777';

describe('entries-rules helpers', () => {
  it('normalizes names and detects duplicate active entry names case-insensitively', () => {
    expect(normalizeEntryName('  Gaji   Suami  ')).toBe('gaji suami');
    expect(
      hasDuplicateActiveEntryName(
        [
          { id: '1', name: 'Gaji Suami', isDeleted: false },
          { id: '2', name: 'Bonus Lama', isDeleted: true },
        ],
        '  gaji suami ',
      ),
    ).toBe(true);

    // Soft-deleted entry should not block creating an active entry with the same name
    expect(
      hasDuplicateActiveEntryName(
        [{ id: '2', name: 'Bonus Lama', isDeleted: true }],
        'Bonus Lama',
      ),
    ).toBe(false);

    // Excluding self ID allows updating the same entry without false duplicate error
    expect(
      hasDuplicateActiveEntryName(
        [{ id: '1', name: 'Gaji Suami', isDeleted: false }],
        'Gaji Suami',
        '1',
      ),
    ).toBe(false);
  });

  it('returns quick suggestion chips excluding already active names in the category', () => {
    const suggestions = getQuickSuggestionsForCategory('income', ['Gaji Suami']);
    expect(suggestions).toEqual([
      { name: 'Gaji Istri', isMortgage: false },
      { name: 'Penghasilan Lain-Lain', isMortgage: false },
    ]);

    const debtSuggestions = getQuickSuggestionsForCategory('debt_installment', []);
    expect(debtSuggestions[0]).toEqual({ name: 'Rumah/Apartemen', isMortgage: true });
  });

  it('preserves period query params when explicit or non-default', () => {
    const fallback = { year: 2026, month: 12 };

    expect(buildPeriodQuery(undefined, undefined, fallback, fallback)).toBe('');
    expect(
      buildPeriodQuery('2026', '12', { year: 2026, month: 12 }, fallback),
    ).toBe('?year=2026&month=12');
    expect(
      buildPeriodQuery(undefined, undefined, { year: 2026, month: 11 }, fallback),
    ).toBe('?year=2026&month=11');
  });
});

describe('entries server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates entry amount and increments version when expectedVersion matches', async () => {
    const updatedRow = {
      id: ENTRY_ID,
      snapshot_id: SNAPSHOT_ID,
      year: null,
      household_id: HOUSEHOLD_ID,
      category_id: DEBT_CATEGORY_ID,
      name: 'Rumah/Apartemen',
      amount: 4500000,
      is_mortgage: true,
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 2,
      updated_at: '2026-12-11T08:10:00Z',
    };

    const updateEqChain: Record<string, unknown> = {};
    updateEqChain.eq = vi.fn(() => updateEqChain);
    updateEqChain.select = vi.fn(() => ({
      maybeSingle: vi.fn(async () => ({ data: updatedRow, error: null })),
    }));
    const updateMock = vi.fn(() => updateEqChain);

    const selectEntryChain: Record<string, unknown> = {};
    selectEntryChain.eq = vi.fn(() => selectEntryChain);
    selectEntryChain.maybeSingle = vi.fn(async () => ({
      data: {
        ...updatedRow,
        amount: 4000000,
        version: 1,
      },
      error: null,
    }));

    const selectCategoryChain: Record<string, unknown> = {};
    selectCategoryChain.eq = vi.fn(() => selectCategoryChain);
    selectCategoryChain.maybeSingle = vi.fn(async () => ({
      data: { group_key: 'debt_installment', resume_bucket: 'debt_installment' },
      error: null,
    }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          return { select: () => selectCategoryChain };
        }
        if (table === 'entries') {
          return {
            select: () => selectEntryChain,
            update: updateMock,
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const result = await upsertEntryWithVersion({
      id: ENTRY_ID,
      amount: 4500000,
      expectedVersion: 1,
      isMortgage: true,
    });

    expect(result.ok).toBe(true);
    expect(result.conflict).toBeUndefined();
    expect(result.entry).toMatchObject({
      id: ENTRY_ID,
      amount: 4500000,
      version: 2,
      isMortgage: true,
    });
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 4500000,
        version: 2,
        is_mortgage: true,
        updated_by: USER_ID,
      }),
    );
    expect(revalidatePathMock).toHaveBeenCalledWith('/check-up');
    expect(revalidatePathMock).toHaveBeenCalledWith('/');
    expect(revalidatePathMock).not.toHaveBeenCalledWith('/cashflow');
  });

  it('rejects upsertEntryWithVersion with conflict=true and latest row on version mismatch (F3)', async () => {
    const latestRow = {
      id: ENTRY_ID,
      snapshot_id: SNAPSHOT_ID,
      year: null,
      household_id: HOUSEHOLD_ID,
      category_id: HOUSEHOLD_CATEGORY_ID,
      name: 'Listrik',
      amount: 950000,
      is_mortgage: false,
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 4,
      updated_at: '2026-12-11T08:12:00Z',
    };

    const updateEqChain: Record<string, unknown> = {};
    updateEqChain.eq = vi.fn(() => updateEqChain);
    updateEqChain.select = vi.fn(() => ({
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    }));

    const selectLatestChain: Record<string, unknown> = {};
    selectLatestChain.eq = vi.fn(() => selectLatestChain);
    selectLatestChain.maybeSingle = vi.fn(async () => ({ data: latestRow, error: null }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'entries') {
          return {
            update: () => updateEqChain,
            select: () => selectLatestChain,
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const result = await upsertEntryWithVersion({
      id: ENTRY_ID,
      amount: 800000,
      expectedVersion: 2,
    });

    expect(result.ok).toBe(false);
    expect(result.conflict).toBe(true);
    expect(result.latest).toMatchObject({
      id: ENTRY_ID,
      amount: 950000,
      version: 4,
    });
    expect(result.error).toMatch(/pasangan|terbaru/i);
  });

  it('persists is_mortgage=true for debt_installment entries and forces false for non-debt groups', async () => {
    const insertPayloads: Array<Record<string, unknown>> = [];

    const makeCategoriesSelect = (groupKey: string, resumeBucket: string, section: string) => {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn(() => chain);
      chain.maybeSingle = vi.fn(async () => ({
        data: {
          id: groupKey === 'debt_installment' ? DEBT_CATEGORY_ID : HOUSEHOLD_CATEGORY_ID,
          household_id: HOUSEHOLD_ID,
          section,
          group_key: groupKey,
          resume_bucket: resumeBucket,
          is_hidden: false,
        },
        error: null,
      }));
      return chain;
    };

    const makeEntriesSelectEmpty = () => {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn(() => chain);
      chain.is = vi.fn(() => chain);
      chain.then = (resolve: (val: unknown) => void) =>
        Promise.resolve({ data: [], error: null }).then(resolve);
      return chain;
    };

    let categoryMode: 'debt' | 'household' = 'debt';

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          return {
            select: () =>
              categoryMode === 'debt'
                ? makeCategoriesSelect('debt_installment', 'debt_installment', 'cashflow_monthly')
                : makeCategoriesSelect('household', 'household', 'cashflow_monthly'),
          };
        }
        if (table === 'snapshots') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.maybeSingle = vi.fn(async () => ({ data: { id: SNAPSHOT_ID }, error: null }));
          return { select: () => chain };
        }
        if (table === 'entries') {
          return {
            select: () => makeEntriesSelectEmpty(),
            insert: (payload: Record<string, unknown>) => {
              insertPayloads.push(payload);
              return {
                select: () => ({
                  single: async () => ({
                    data: {
                      id: ENTRY_ID,
                      snapshot_id: payload.snapshot_id,
                      year: payload.year,
                      household_id: payload.household_id,
                      category_id: payload.category_id,
                      name: payload.name,
                      amount: payload.amount,
                      is_mortgage: payload.is_mortgage,
                      is_deleted: false,
                      deleted_by: null,
                      deleted_at: null,
                      version: 1,
                      updated_at: '2026-12-11T08:15:00Z',
                    },
                    error: null,
                  }),
                }),
              };
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const mortgageCreate = await upsertEntryWithVersion({
      categoryId: DEBT_CATEGORY_ID,
      section: 'cashflow_monthly',
      year: 2026,
      month: 12,
      name: 'KPR Bank Mandiri',
      amount: 5500000,
      isMortgage: true,
    });

    expect(mortgageCreate.ok).toBe(true);
    expect(mortgageCreate.entry?.isMortgage).toBe(true);
    expect(insertPayloads[0]).toMatchObject({
      name: 'KPR Bank Mandiri',
      amount: 5500000,
      is_mortgage: true,
    });

    categoryMode = 'household';
    const nonDebtCreate = await upsertEntryWithVersion({
      categoryId: HOUSEHOLD_CATEGORY_ID,
      section: 'cashflow_monthly',
      year: 2026,
      month: 12,
      name: 'Iuran Air',
      amount: 250000,
      isMortgage: true,
    });

    expect(nonDebtCreate.ok).toBe(true);
    expect(nonDebtCreate.entry?.isMortgage).toBe(false);
    expect(insertPayloads[1]).toMatchObject({
      name: 'Iuran Air',
      is_mortgage: false,
    });
  });

  it('prevents creating a duplicate active entry name in the same category and scope', async () => {
    const insertMock = vi.fn();

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.maybeSingle = vi.fn(async () => ({
            data: {
              id: ANNUAL_CATEGORY_ID,
              household_id: HOUSEHOLD_ID,
              section: 'cashflow_annual',
              group_key: 'annual_income',
              resume_bucket: 'income',
              is_hidden: false,
            },
            error: null,
          }));
          return { select: () => chain };
        }
        if (table === 'entries') {
          const selectChain: Record<string, unknown> = {};
          selectChain.eq = vi.fn(() => selectChain);
          selectChain.is = vi.fn(() => selectChain);
          selectChain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({
              data: [{ id: 'existing-1', name: 'Bonus Tahunan', is_deleted: false }],
              error: null,
            }).then(resolve);
          return {
            select: () => selectChain,
            insert: insertMock,
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const duplicateResult = await upsertEntryWithVersion({
      categoryId: ANNUAL_CATEGORY_ID,
      section: 'cashflow_annual',
      year: 2026,
      name: '  bonus   tahunan ',
      amount: 10000000,
    });

    expect(duplicateResult.ok).toBe(false);
    expect(duplicateResult.error).toMatch(/sudah ada/i);
    expect(insertMock).not.toHaveBeenCalled();
  });

  it('soft-deletes an entry with deleted_by and restores it via restoreEntry', async () => {
    const updatePayloads: Array<Record<string, unknown>> = [];

    const deletedRow = {
      id: ENTRY_ID,
      snapshot_id: SNAPSHOT_ID,
      year: null,
      household_id: HOUSEHOLD_ID,
      category_id: HOUSEHOLD_CATEGORY_ID,
      name: 'Langganan TV & Wifi',
      amount: 450000,
      is_mortgage: false,
      is_deleted: true,
      deleted_by: USER_ID,
      deleted_at: '2026-12-11T08:20:00Z',
      version: 2,
      updated_at: '2026-12-11T08:20:00Z',
    };

    const restoredRow = {
      ...deletedRow,
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 3,
    };

    let phase: 'delete' | 'restore' = 'delete';

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'entries') {
          const selectChain: Record<string, unknown> = {};
          selectChain.eq = vi.fn(() => selectChain);
          selectChain.is = vi.fn(() => selectChain);
          selectChain.maybeSingle = vi.fn(async () => ({
            data: phase === 'restore' ? deletedRow : null,
            error: null,
          }));
          selectChain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({ data: [], error: null }).then(resolve);

          return {
            select: () => selectChain,
            update: (payload: Record<string, unknown>) => {
              updatePayloads.push(payload);
              const eqChain: Record<string, unknown> = {};
              eqChain.eq = vi.fn(() => eqChain);
              eqChain.select = vi.fn(() => ({
                maybeSingle: async () => ({
                  data: phase === 'delete' ? deletedRow : restoredRow,
                  error: null,
                }),
              }));
              return eqChain;
            },
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const delResult = await softDeleteEntry({
      id: ENTRY_ID,
      expectedVersion: 1,
    });

    expect(delResult.ok).toBe(true);
    expect(delResult.entry?.isDeleted).toBe(true);
    expect(updatePayloads[0]).toMatchObject({
      is_deleted: true,
      deleted_by: USER_ID,
      version: 2,
    });
    expect(typeof updatePayloads[0].deleted_at).toBe('string');

    phase = 'restore';
    const restoreResult = await restoreEntry({ id: ENTRY_ID });

    expect(restoreResult.ok).toBe(true);
    expect(restoreResult.entry?.isDeleted).toBe(false);
    expect(restoreResult.entry?.version).toBe(3);
    expect(updatePayloads[1]).toMatchObject({
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 3,
      updated_by: USER_ID,
    });
  });

  it('toggles category visibility via toggleHideCategory', async () => {
    const eqCalls: Array<[string, unknown]> = [];
    const updateMock = vi.fn(() => {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn((col: string, val: unknown) => {
        eqCalls.push([col, val]);
        return chain;
      });
      chain.select = vi.fn(() => ({
        maybeSingle: async () => ({
          data: { id: HOUSEHOLD_CATEGORY_ID, is_hidden: true },
          error: null,
        }),
      }));
      return chain;
    });

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          return { update: updateMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const result = await toggleHideCategory({
      categoryId: HOUSEHOLD_CATEGORY_ID,
      isHidden: true,
    });

    expect(result).toEqual({
      ok: true,
      categoryId: HOUSEHOLD_CATEGORY_ID,
      isHidden: true,
    });
    expect(updateMock).toHaveBeenCalledWith({ is_hidden: true });
    expect(eqCalls).toContainEqual(['id', HOUSEHOLD_CATEGORY_ID]);
    expect(eqCalls).toContainEqual(['household_id', HOUSEHOLD_ID]);
  });

  it('forces is_mortgage=false when updating an entry in a non-debt category', async () => {
    const updatedRow = {
      id: ENTRY_ID,
      snapshot_id: SNAPSHOT_ID,
      year: null,
      household_id: HOUSEHOLD_ID,
      category_id: HOUSEHOLD_CATEGORY_ID,
      name: 'Listrik',
      amount: 500000,
      is_mortgage: false,
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 2,
      updated_at: '2026-12-11T08:10:00Z',
    };

    const updateEqChain: Record<string, unknown> = {};
    updateEqChain.eq = vi.fn(() => updateEqChain);
    updateEqChain.select = vi.fn(() => ({
      maybeSingle: vi.fn(async () => ({ data: updatedRow, error: null })),
    }));
    const updateMock = vi.fn(() => updateEqChain);

    const selectEntryChain: Record<string, unknown> = {};
    selectEntryChain.eq = vi.fn(() => selectEntryChain);
    selectEntryChain.maybeSingle = vi.fn(async () => ({
      data: { ...updatedRow, version: 1 },
      error: null,
    }));

    const selectCategoryChain: Record<string, unknown> = {};
    selectCategoryChain.eq = vi.fn(() => selectCategoryChain);
    selectCategoryChain.maybeSingle = vi.fn(async () => ({
      data: { group_key: 'household', resume_bucket: 'household' },
      error: null,
    }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          return { select: () => selectCategoryChain };
        }
        if (table === 'entries') {
          return {
            select: () => selectEntryChain,
            update: updateMock,
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const result = await upsertEntryWithVersion({
      id: ENTRY_ID,
      amount: 500000,
      expectedVersion: 1,
      isMortgage: true,
    });

    expect(result.ok).toBe(true);
    expect(updateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        is_mortgage: false,
      }),
    );
  });

  it('rejects creating an entry when client-supplied snapshotId does not belong to caller household', async () => {
    const FOREIGN_SNAPSHOT_ID = '99999999-9999-4999-8999-999999999999';
    const insertMock = vi.fn();
    const snapshotEqCalls: Array<[string, unknown]> = [];

    const selectCategoryChain: Record<string, unknown> = {};
    selectCategoryChain.eq = vi.fn(() => selectCategoryChain);
    selectCategoryChain.maybeSingle = vi.fn(async () => ({
      data: {
        id: HOUSEHOLD_CATEGORY_ID,
        household_id: HOUSEHOLD_ID,
        section: 'cashflow_monthly',
        group_key: 'household',
        resume_bucket: 'household',
        is_hidden: false,
      },
      error: null,
    }));

    const snapshotChain: Record<string, unknown> = {};
    snapshotChain.eq = vi.fn((col: string, val: unknown) => {
      snapshotEqCalls.push([col, val]);
      return snapshotChain;
    });
    snapshotChain.maybeSingle = vi.fn(async () => ({ data: null, error: null }));

    createClientMock.mockResolvedValue({
      auth: {
        getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      },
      from: (table: string) => {
        if (table === 'household_members') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { household_id: HOUSEHOLD_ID },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          return { select: () => selectCategoryChain };
        }
        if (table === 'snapshots') {
          return { select: () => snapshotChain };
        }
        if (table === 'entries') {
          return { insert: insertMock };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    const result = await upsertEntryWithVersion({
      categoryId: HOUSEHOLD_CATEGORY_ID,
      section: 'cashflow_monthly',
      snapshotId: FOREIGN_SNAPSHOT_ID,
      name: 'Listrik',
      amount: 400000,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/periode/i);
    expect(snapshotEqCalls).toContainEqual(['id', FOREIGN_SNAPSHOT_ID]);
    expect(snapshotEqCalls).toContainEqual(['household_id', HOUSEHOLD_ID]);
    expect(insertMock).not.toHaveBeenCalled();
  });
});
