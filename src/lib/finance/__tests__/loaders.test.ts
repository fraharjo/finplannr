import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createClientMock } = vi.hoisted(() => ({
  createClientMock: vi.fn(),
}));

vi.mock('@/lib/supabase/server', () => ({
  createClient: createClientMock,
}));

import { loadCashflowPageData } from '@/lib/finance/cashflow-loader';
import {
  loadNeracaPageData,
  loadNewTransactionPageData,
} from '@/lib/finance/neraca-loader';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const HOUSEHOLD_ID = '22222222-2222-4222-8222-222222222222';
const SNAPSHOT_ID = '33333333-3333-4333-8333-333333333333';
const CAT_INCOME_ID = '44444444-4444-4444-8444-444444444444';
const CAT_LIQUID_ID = '55555555-5555-4555-8555-555555555555';

describe('cashflow-loader and neraca-loader error & idempotent seed handling', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('throws descriptive error when household_members query fails instead of falling back to no_household', async () => {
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
                  data: null,
                  error: { message: 'connection refused' },
                }),
              }),
            }),
          };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    await expect(
      loadCashflowPageData({ year: 2026, month: 12 }),
    ).rejects.toThrow(/household membership/i);

    await expect(
      loadNeracaPageData({ year: 2026, month: 12 }),
    ).rejects.toThrow(/household membership/i);

    await expect(loadNewTransactionPageData()).rejects.toThrow(
      /household membership/i,
    );
  });

  it('throws descriptive error when entries query fails in cashflow-loader and neraca-loader', async () => {
    const makeFailEntriesClient = (section: 'cashflow' | 'neraca') => ({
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
        if (table === 'households') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { name: 'Keluarga Test' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.in = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({
            data: [
              section === 'cashflow'
                ? {
                    id: CAT_INCOME_ID,
                    section: 'cashflow_monthly',
                    group_key: 'income',
                    group_label: 'Penghasilan',
                    resume_bucket: 'income',
                    is_default: false,
                    is_hidden: false,
                    sort_order: 1,
                  }
                : {
                    id: CAT_LIQUID_ID,
                    section: 'neraca',
                    group_key: 'asset_liquid',
                    group_label: 'Aset Lancar',
                    resume_bucket: 'asset_liquid',
                    is_default: false,
                    is_hidden: false,
                    sort_order: 11,
                  },
            ],
            error: null,
          }));
          return { select: () => chain };
        }
        if (table === 'snapshots') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(() => chain);
          chain.limit = vi.fn(async () => ({ data: [], error: null }));
          chain.maybeSingle = vi.fn(async () => ({
            data: { id: SNAPSHOT_ID },
            error: null,
          }));
          return { select: () => chain };
        }
        if (table === 'entries') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.is = vi.fn(() => chain);
          chain.in = vi.fn(() => chain);
          chain.gt = vi.fn(() => chain);
          chain.limit = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({
            data: null,
            error: { message: 'timeout' },
          }));
          chain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({
              data: null,
              error: { message: 'timeout' },
            }).then(resolve);
          return { select: () => chain };
        }
        if (table === 'wallets' || table === 'transactions') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({ data: [], error: null }));
          chain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({ data: [], error: null }).then(resolve);
          return { select: () => chain };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    createClientMock.mockResolvedValue(makeFailEntriesClient('cashflow'));
    await expect(
      loadCashflowPageData({ year: 2026, month: 12 }),
    ).rejects.toThrow(/cashflow entries/i);

    createClientMock.mockResolvedValue(makeFailEntriesClient('neraca'));
    await expect(
      loadNeracaPageData({ year: 2026, month: 12 }),
    ).rejects.toThrow(/neraca entries/i);
  });

  it('ignores 23505 unique conflict during concurrent first-visit seeding and returns re-queried rows', async () => {
    const seededCashflowRow = {
      id: 'e-1',
      snapshot_id: SNAPSHOT_ID,
      year: null,
      household_id: HOUSEHOLD_ID,
      category_id: CAT_INCOME_ID,
      name: 'Gaji Suami',
      amount: 0,
      is_mortgage: false,
      is_deleted: false,
      deleted_by: null,
      deleted_at: null,
      version: 1,
      updated_at: '2026-12-11T08:00:00Z',
    };
    const seededNeracaRow = {
      ...seededCashflowRow,
      id: 'e-2',
      category_id: CAT_LIQUID_ID,
      name: 'Deposito',
    };

    const makeConcurrentSeedClient = (mode: 'cashflow' | 'neraca') => ({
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
        if (table === 'households') {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { name: 'Keluarga Concurrent' },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === 'categories') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.in = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({
            data: [
              mode === 'cashflow'
                ? {
                    id: CAT_INCOME_ID,
                    section: 'cashflow_monthly',
                    group_key: 'income',
                    group_label: 'Penghasilan',
                    resume_bucket: 'income',
                    is_default: true,
                    is_hidden: false,
                    sort_order: 1,
                  }
                : {
                    id: CAT_LIQUID_ID,
                    section: 'neraca',
                    group_key: 'asset_liquid',
                    group_label: 'Aset Lancar',
                    resume_bucket: 'asset_liquid',
                    is_default: true,
                    is_hidden: false,
                    sort_order: 11,
                  },
            ],
            error: null,
          }));
          return { select: () => chain };
        }
        if (table === 'snapshots') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(() => chain);
          chain.limit = vi.fn(async () => ({ data: [], error: null }));
          chain.maybeSingle = vi.fn(async () => ({
            data: { id: SNAPSHOT_ID },
            error: null,
          }));
          return { select: () => chain };
        }
        if (table === 'entries') {
          const selectFilters: Record<string, unknown> = {};
          const selectChain: Record<string, unknown> = {};
          selectChain.eq = vi.fn((col: string, val: unknown) => {
            selectFilters[col] = val;
            return selectChain;
          });
          selectChain.is = vi.fn(() => selectChain);
          selectChain.in = vi.fn(() => selectChain);
          selectChain.gt = vi.fn(() => selectChain);
          selectChain.limit = vi.fn(() => selectChain);
          selectChain.order = vi.fn(async () => ({
            data:
              selectFilters.snapshot_id === SNAPSHOT_ID
                ? [mode === 'cashflow' ? seededCashflowRow : seededNeracaRow]
                : [],
            error: null,
          }));
          selectChain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({ data: [], error: null }).then(resolve);

          return {
            select: () => selectChain,
            insert: () =>
              Promise.resolve({
                data: null,
                error: { code: '23505', message: 'duplicate key' },
              }),
          };
        }
        if (table === 'wallets' || table === 'transactions') {
          const chain: Record<string, unknown> = {};
          chain.eq = vi.fn(() => chain);
          chain.order = vi.fn(async () => ({ data: [], error: null }));
          chain.then = (resolve: (val: unknown) => void) =>
            Promise.resolve({ data: [], error: null }).then(resolve);
          return { select: () => chain };
        }
        throw new Error(`Unexpected table: ${table}`);
      },
    });

    createClientMock.mockResolvedValue(makeConcurrentSeedClient('cashflow'));
    const cashflowRes = await loadCashflowPageData({ year: 2026, month: 12 });
    expect(cashflowRes.status).toBe('ready');
    if (cashflowRes.status === 'ready') {
      expect(cashflowRes.data.monthlyEntries).toHaveLength(1);
      expect(cashflowRes.data.monthlyEntries[0].name).toBe('Gaji Suami');
    }

    createClientMock.mockResolvedValue(makeConcurrentSeedClient('neraca'));
    const neracaRes = await loadNeracaPageData({ year: 2026, month: 12 });
    expect(neracaRes.status).toBe('ready');
    if (neracaRes.status === 'ready') {
      expect(neracaRes.data.entries).toHaveLength(1);
      expect(neracaRes.data.entries[0].name).toBe('Deposito');
    }
  });
});
