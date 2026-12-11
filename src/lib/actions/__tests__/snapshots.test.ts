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

import { copyPreviousMonthSnapshot } from '@/lib/actions/snapshots';

const HOUSEHOLD_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const PREV_SNAPSHOT_ID = '33333333-3333-4333-8333-333333333333';
const TARGET_SNAPSHOT_ID = '44444444-4444-4444-8444-444444444444';

const CAT_INCOME_ID = 'aaaa1111-1111-4111-8111-111111111111';
const CAT_DEBT_INSTALLMENT_ID = 'aaaa2222-2222-4222-8222-222222222222';
const CAT_ANNUAL_INCOME_ID = 'aaaa3333-3333-4333-8333-333333333333';
const CAT_ASSET_LIQUID_ID = 'aaaa4444-4444-4444-8444-444444444444';
const CAT_DEBT_LONG_ID = 'aaaa5555-5555-4555-8555-555555555555';

const CATEGORIES = [
  { id: CAT_INCOME_ID, section: 'cashflow_monthly', group_key: 'income' },
  { id: CAT_DEBT_INSTALLMENT_ID, section: 'cashflow_monthly', group_key: 'debt_installment' },
  { id: CAT_ANNUAL_INCOME_ID, section: 'cashflow_annual', group_key: 'annual_income' },
  { id: CAT_ASSET_LIQUID_ID, section: 'neraca', group_key: 'asset_liquid' },
  { id: CAT_DEBT_LONG_ID, section: 'neraca', group_key: 'debt_long' },
];

interface MockEntry {
  id: string;
  snapshot_id: string | null;
  year: number | null;
  household_id: string;
  category_id: string;
  name: string;
  amount: number;
  is_mortgage: boolean;
  is_deleted: boolean;
  deleted_by: string | null;
  deleted_at: string | null;
  version: number;
  updated_at: string;
}

function makeSupabaseMock(options: {
  user?: { id: string } | null;
  hasHousehold?: boolean;
  prevSnapshot?: { id: string; year: number; month: number } | null;
  targetSnapshot?: { id: string; year: number; month: number } | null;
  prevEntries?: MockEntry[];
  targetEntries?: MockEntry[];
  targetEntriesAfterRace?: MockEntry[];
  wallets?: Array<{ id: string; balance: number }>;
  walletsError?: { message: string } | null;
  failInsertWithUniqueCodeOnCalls?: number[];
  forceUpdateZeroRowsIds?: string[];
}) {
  const insertedEntries: Array<Record<string, unknown>> = [];
  const updatedEntries: Array<{
    id: string;
    payload: Record<string, unknown>;
    versionFilter?: unknown;
  }> = [];
  const queriedSnapshotPeriods: Array<{ year?: number; month?: number }> = [];
  const failUniqueCalls = new Set(options.failInsertWithUniqueCodeOnCalls ?? []);
  const forceUpdateZeroRows = new Set(options.forceUpdateZeroRowsIds ?? []);
  let entryInsertCallCount = 0;
  let targetEntrySelectCount = 0;

  const from = (table: string) => {
    if (table === 'household_members') {
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: options.hasHousehold === false ? null : { household_id: HOUSEHOLD_ID },
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === 'categories') {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn(() => chain);
      chain.then = (resolve: (val: unknown) => void) =>
        Promise.resolve({ data: CATEGORIES, error: null }).then(resolve);
      return { select: () => chain };
    }

    if (table === 'snapshots') {
      const filters: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn((col: string, val: unknown) => {
        filters[col] = val;
        return chain;
      });
      chain.maybeSingle = vi.fn(async () => {
        queriedSnapshotPeriods.push({
          year: filters.year as number | undefined,
          month: filters.month as number | undefined,
        });
        if (
          options.prevSnapshot &&
          filters.year === options.prevSnapshot.year &&
          filters.month === options.prevSnapshot.month
        ) {
          return { data: options.prevSnapshot, error: null };
        }
        if (
          options.targetSnapshot &&
          filters.year === options.targetSnapshot.year &&
          filters.month === options.targetSnapshot.month
        ) {
          return { data: options.targetSnapshot, error: null };
        }
        return { data: null, error: null };
      });
      return {
        select: () => chain,
        insert: (payload: { year: number; month: number }) => ({
          select: () => ({
            single: async () => ({
              data: {
                id: TARGET_SNAPSHOT_ID,
                year: payload.year,
                month: payload.month,
              },
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === 'wallets') {
      const chain: Record<string, unknown> = {};
      chain.eq = vi.fn(() => chain);
      chain.then = (resolve: (val: unknown) => void) =>
        Promise.resolve({
          data: options.walletsError ? null : (options.wallets ?? []),
          error: options.walletsError ?? null,
        }).then(resolve);
      return { select: () => chain };
    }

    if (table === 'entries') {
      const filters: Record<string, unknown> = {};
      const selectChain: Record<string, unknown> = {};
      selectChain.eq = vi.fn((col: string, val: unknown) => {
        filters[col] = val;
        return selectChain;
      });
      selectChain.then = (resolve: (val: unknown) => void) => {
        const snapshotId = filters.snapshot_id as string | undefined;
        let rows: MockEntry[] = [];
        if (snapshotId === PREV_SNAPSHOT_ID) {
          rows = options.prevEntries ?? [];
        } else if (snapshotId === TARGET_SNAPSHOT_ID) {
          targetEntrySelectCount += 1;
          rows =
            targetEntrySelectCount > 1 && options.targetEntriesAfterRace
              ? options.targetEntriesAfterRace
              : (options.targetEntries ?? []);
        }
        if (filters.is_deleted === false) {
          rows = rows.filter((r) => !r.is_deleted);
        }
        return Promise.resolve({ data: rows, error: null }).then(resolve);
      };

      return {
        select: () => selectChain,
        insert: (payload: Record<string, unknown> | Array<Record<string, unknown>>) => {
          entryInsertCallCount += 1;
          const items = Array.isArray(payload) ? payload : [payload];
          if (failUniqueCalls.has(entryInsertCallCount)) {
            const dupError = {
              code: '23505',
              message: 'duplicate key value violates unique constraint',
            };
            return {
              select: () => Promise.resolve({ data: null, error: dupError }),
              then: (resolve: (val: unknown) => void) =>
                Promise.resolve({ data: null, error: dupError }).then(resolve),
            };
          }
          insertedEntries.push(...items);
          return {
            select: () =>
              Promise.resolve({
                data: items.map((item, idx) => ({
                  id: `inserted-${idx}`,
                  ...item,
                  is_deleted: false,
                  deleted_by: null,
                  deleted_at: null,
                  version: 1,
                  updated_at: '2026-12-11T08:00:00Z',
                })),
                error: null,
              }),
            then: (resolve: (val: unknown) => void) =>
              Promise.resolve({ data: null, error: null }).then(resolve),
          };
        },
        update: (payload: Record<string, unknown>) => {
          const updateFilters: Record<string, unknown> = {};
          const eqChain: Record<string, unknown> = {};
          eqChain.eq = vi.fn((col: string, val: unknown) => {
            updateFilters[col] = val;
            return eqChain;
          });
          eqChain.select = vi.fn(() => ({
            maybeSingle: async () => {
              const id = updateFilters.id as string;
              if (forceUpdateZeroRows.has(id)) {
                return { data: null, error: null };
              }
              updatedEntries.push({
                id,
                payload,
                versionFilter: updateFilters.version,
              });
              return { data: { id }, error: null };
            },
          }));
          return eqChain;
        },
      };
    }

    throw new Error(`Unexpected table: ${table}`);
  };

  return {
    client: {
      auth: {
        getUser: async () => ({
          data: { user: options.user === undefined ? { id: USER_ID } : options.user },
          error: null,
        }),
      },
      from,
    },
    insertedEntries,
    updatedEntries,
    queriedSnapshotPeriods,
  };
}

describe('copyPreviousMonthSnapshot', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('rejects unauthenticated callers and invalid target periods', async () => {
    const unauth = makeSupabaseMock({ user: null });
    createClientMock.mockResolvedValue(unauth.client);

    const resUnauth = await copyPreviousMonthSnapshot(2026, 12);
    expect(resUnauth.ok).toBe(false);
    expect(resUnauth.error).toMatch(/masuk|sesi/i);

    const auth = makeSupabaseMock({});
    createClientMock.mockResolvedValue(auth.client);
    const resInvalidMonth = await copyPreviousMonthSnapshot(2026, 13);
    expect(resInvalidMonth.ok).toBe(false);
    expect(resInvalidMonth.error).toMatch(/tidak valid/i);
  });

  it('returns an error when the previous month snapshot does not exist and handles January -> December rollover', async () => {
    const mock = makeSupabaseMock({
      prevSnapshot: null,
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2027, month: 1 },
    });
    createClientMock.mockResolvedValue(mock.client);

    const result = await copyPreviousMonthSnapshot(2027, 1);

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/bulan sebelumnya/i);
    expect(mock.queriedSnapshotPeriods).toContainEqual({ year: 2026, month: 12 });
  });

  it('copies active monthly cashflow and neraca entries, excludes annual and Dompet sync rows, and persists past month closing wallet balance', async () => {
    const prevEntries: MockEntry[] = [
      {
        id: 'e-income-1',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Gaji Suami',
        amount: 18000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-debt-1',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_DEBT_INSTALLMENT_ID,
        name: 'Rumah/Apartemen',
        amount: 4500000,
        is_mortgage: true,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 2,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-deleted',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Freelance Lama',
        amount: 2000000,
        is_mortgage: false,
        is_deleted: true,
        deleted_by: USER_ID,
        deleted_at: '2026-11-21T00:00:00Z',
        version: 2,
        updated_at: '2026-11-21T00:00:00Z',
      },
      {
        id: 'e-annual-should-ignore',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_ANNUAL_INCOME_ID,
        name: 'Bonus Tahunan',
        amount: 25000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-dompet-sync',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_ASSET_LIQUID_ID,
        name: 'Dompet',
        amount: 1000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-neraca-deposito',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_ASSET_LIQUID_ID,
        name: 'Deposito',
        amount: 50000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'e-neraca-kpr',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_DEBT_LONG_ID,
        name: 'Pinjaman Rumah',
        amount: 320000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
    ];

    const mock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries,
      targetEntries: [],
      wallets: [
        { id: 'w-1', balance: 4200000 },
        { id: 'w-2', balance: 800000 },
      ],
    });
    createClientMock.mockResolvedValue(mock.client);

    const result = await copyPreviousMonthSnapshot(2026, 12);

    expect(result.ok).toBe(true);
    expect(result.copiedCount).toBe(4);
    expect(result.persistedPrevWalletSnapshot).toBe(true);

    // Closing wallet total (5.000.000) persisted in previous month's asset_liquid
    const prevWalletInsert = mock.insertedEntries.find(
      (row) => row.snapshot_id === PREV_SNAPSHOT_ID && row.name === 'Dompet (Snapshot)',
    );
    expect(prevWalletInsert).toMatchObject({
      snapshot_id: PREV_SNAPSHOT_ID,
      category_id: CAT_ASSET_LIQUID_ID,
      name: 'Dompet (Snapshot)',
      amount: 5000000,
    });

    // Target month inserts only monthly cashflow + neraca (excluding annual, deleted, and Dompet sync)
    const targetInserts = mock.insertedEntries.filter(
      (row) => row.snapshot_id === TARGET_SNAPSHOT_ID,
    );
    expect(targetInserts).toHaveLength(4);
    expect(targetInserts.map((r) => r.name)).toEqual([
      'Gaji Suami',
      'Rumah/Apartemen',
      'Deposito',
      'Pinjaman Rumah',
    ]);
    expect(targetInserts.find((r) => r.name === 'Rumah/Apartemen')?.is_mortgage).toBe(true);
    expect(targetInserts.some((r) => r.name === 'Bonus Tahunan')).toBe(false);
    expect(targetInserts.some((r) => r.name === 'Freelance Lama')).toBe(false);
    expect(targetInserts.some((r) => r.name === 'Dompet')).toBe(false);
    expect(targetInserts.some((r) => r.name === 'Dompet (Snapshot)')).toBe(false);

    expect(revalidatePathMock).toHaveBeenCalledWith('/');
    expect(revalidatePathMock).toHaveBeenCalledWith('/cashflow');
    expect(revalidatePathMock).toHaveBeenCalledWith('/kekayaan');
    expect(revalidatePathMock).toHaveBeenCalledWith('/resume');
    expect(revalidatePathMock).toHaveBeenCalledWith('/check-up');
  });

  it('does not overwrite or duplicate Dompet (Snapshot) if already persisted in previous month', async () => {
    const prevEntries: MockEntry[] = [
      {
        id: 'e-dompet-snap',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_ASSET_LIQUID_ID,
        name: 'Dompet (Snapshot)',
        amount: 3500000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-30T00:00:00Z',
      },
      {
        id: 'e-income-1',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Gaji Suami',
        amount: 15000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
    ];

    const mock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries,
      targetEntries: [],
      wallets: [{ id: 'w-1', balance: 9900000 }],
    });
    createClientMock.mockResolvedValue(mock.client);

    const result = await copyPreviousMonthSnapshot(2026, 12);

    expect(result.ok).toBe(true);
    expect(result.persistedPrevWalletSnapshot).toBe(false);
    expect(
      mock.insertedEntries.some((row) => row.snapshot_id === PREV_SNAPSHOT_ID),
    ).toBe(false);
    expect(
      mock.insertedEntries.filter((row) => row.snapshot_id === TARGET_SNAPSHOT_ID),
    ).toHaveLength(1);
  });

  it('updates seeded zero-amount entries in target month without creating duplicates and preserves existing non-zero target entries', async () => {
    const prevEntries: MockEntry[] = [
      {
        id: 'prev-gaji-suami',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Gaji Suami',
        amount: 16000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'prev-gaji-istri',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Gaji Istri',
        amount: 12000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
      {
        id: 'prev-bonus-custom',
        snapshot_id: PREV_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Komisi Proyek',
        amount: 4000000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 1,
        updated_at: '2026-11-20T00:00:00Z',
      },
    ];

    const targetEntries: MockEntry[] = [
      {
        id: 'target-gaji-suami',
        snapshot_id: TARGET_SNAPSHOT_ID,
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
        updated_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'target-gaji-istri',
        snapshot_id: TARGET_SNAPSHOT_ID,
        year: null,
        household_id: HOUSEHOLD_ID,
        category_id: CAT_INCOME_ID,
        name: 'Gaji Istri',
        amount: 13500000,
        is_mortgage: false,
        is_deleted: false,
        deleted_by: null,
        deleted_at: null,
        version: 2,
        updated_at: '2026-12-02T00:00:00Z',
      },
    ];

    const mock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries,
      targetEntries,
      wallets: [],
    });
    createClientMock.mockResolvedValue(mock.client);

    const result = await copyPreviousMonthSnapshot(2026, 12);

    expect(result.ok).toBe(true);
    expect(result.updatedCount).toBe(1);
    expect(result.copiedCount).toBe(1);

    expect(mock.updatedEntries).toEqual([
      {
        id: 'target-gaji-suami',
        payload: {
          amount: 16000000,
          is_mortgage: false,
          version: 2,
          updated_by: USER_ID,
        },
        versionFilter: 1,
      },
    ]);

    const targetInserts = mock.insertedEntries.filter(
      (row) => row.snapshot_id === TARGET_SNAPSHOT_ID,
    );
    expect(targetInserts).toHaveLength(1);
    expect(targetInserts[0].name).toBe('Komisi Proyek');
  });

  it('returns an error and aborts copying when the wallets query fails', async () => {
    const mock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries: [],
      targetEntries: [],
      walletsError: { message: 'db connection error' },
    });
    createClientMock.mockResolvedValue(mock.client);

    const result = await copyPreviousMonthSnapshot(2026, 12);

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/dompet/i);
    expect(mock.insertedEntries).toHaveLength(0);
    expect(mock.updatedEntries).toHaveLength(0);
  });

  it('handles 23505 on Dompet (Snapshot) insert idempotently and returns conflict when target zero-row update hits concurrent version change', async () => {
    // 1. Concurrent Dompet (Snapshot) insert hits 23505 -> idempotent success
    const dupDompetMock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries: [
        {
          id: 'prev-gaji-suami',
          snapshot_id: PREV_SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: CAT_INCOME_ID,
          name: 'Gaji Suami',
          amount: 16000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-11-20T00:00:00Z',
        },
      ],
      targetEntries: [],
      wallets: [{ id: 'w-1', balance: 5000000 }],
      failInsertWithUniqueCodeOnCalls: [1], // Dompet (Snapshot) insert hits 23505
    });
    createClientMock.mockResolvedValue(dupDompetMock.client);

    const dupDompetRes = await copyPreviousMonthSnapshot(2026, 12);
    expect(dupDompetRes.ok).toBe(true);
    expect(dupDompetRes.persistedPrevWalletSnapshot).toBe(false);
    expect(dupDompetRes.copiedCount).toBe(1);

    // 2. Target zero-row update matches 0 rows because partner bumped version -> returns conflict: true
    const conflictUpdateMock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries: [
        {
          id: 'prev-gaji-suami',
          snapshot_id: PREV_SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: CAT_INCOME_ID,
          name: 'Gaji Suami',
          amount: 16000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-11-20T00:00:00Z',
        },
      ],
      targetEntries: [
        {
          id: 'target-gaji-suami',
          snapshot_id: TARGET_SNAPSHOT_ID,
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
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      wallets: [],
      forceUpdateZeroRowsIds: ['target-gaji-suami'],
    });
    createClientMock.mockResolvedValue(conflictUpdateMock.client);

    const conflictRes = await copyPreviousMonthSnapshot(2026, 12);
    expect(conflictRes.ok).toBe(false);
    expect(conflictRes.conflict).toBe(true);
    expect(conflictRes.error).toMatch(/pasangan/i);
  });

  it('recovers cleanly when target batch insert hits 23505 from concurrent seeding', async () => {
    const mock = makeSupabaseMock({
      prevSnapshot: { id: PREV_SNAPSHOT_ID, year: 2026, month: 11 },
      targetSnapshot: { id: TARGET_SNAPSHOT_ID, year: 2026, month: 12 },
      prevEntries: [
        {
          id: 'prev-gaji-suami',
          snapshot_id: PREV_SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: CAT_INCOME_ID,
          name: 'Gaji Suami',
          amount: 16000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-11-20T00:00:00Z',
        },
        {
          id: 'prev-komisi',
          snapshot_id: PREV_SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: CAT_INCOME_ID,
          name: 'Komisi Proyek',
          amount: 4000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-11-20T00:00:00Z',
        },
      ],
      targetEntries: [],
      targetEntriesAfterRace: [
        {
          id: 'raced-gaji-suami',
          snapshot_id: TARGET_SNAPSHOT_ID,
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
          updated_at: '2026-12-01T00:00:00Z',
        },
      ],
      wallets: [],
      failInsertWithUniqueCodeOnCalls: [1],
    });
    createClientMock.mockResolvedValue(mock.client);

    const res = await copyPreviousMonthSnapshot(2026, 12);
    expect(res.ok).toBe(true);
    expect(res.updatedCount).toBe(1);
    expect(res.copiedCount).toBe(1);
    expect(mock.updatedEntries).toEqual([
      {
        id: 'raced-gaji-suami',
        payload: {
          amount: 16000000,
          is_mortgage: false,
          version: 2,
          updated_by: USER_ID,
        },
        versionFilter: 1,
      },
    ]);
    expect(mock.insertedEntries).toHaveLength(1);
    expect(mock.insertedEntries[0].name).toBe('Komisi Proyek');
  });
});
