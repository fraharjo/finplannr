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
  adjustWalletBalance,
  recordTransaction,
} from '@/lib/actions/transactions';

const HOUSEHOLD_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SNAPSHOT_ID = '33333333-3333-4333-8333-333333333333';
const BANK_WALLET_ID = '44444444-4444-4444-8444-444444444444';
const CASH_WALLET_ID = '55555555-5555-4555-8555-555555555555';
const DEBT_SHORT_CAT_ID = '66666666-6666-4666-8666-666666666666';
const CC_ENTRY_ID = '77777777-7777-4777-8777-777777777777';

interface MockWalletRow {
  id: string;
  household_id: string;
  name: string;
  type: 'cash' | 'bank' | 'ewallet';
  balance: number;
  version: number;
  updated_at: string;
}

interface MockEntryRow {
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

function createSupabaseHarness(initialState: {
  wallets?: MockWalletRow[];
  entries?: MockEntryRow[];
  forceWalletUpdateConflictIds?: string[];
  forceEntryUpdateConflictIds?: string[];
  failWalletUpdateCalls?: number[];
  failEntryUpdateCalls?: number[];
  failTransactionInsertCalls?: number[];
  failTransactionDelete?: boolean;
  onBeforeEntryUpdate?: () => void;
}) {
  const wallets = new Map<string, MockWalletRow>(
    (initialState.wallets ?? []).map((w) => [w.id, { ...w }]),
  );
  const entries = new Map<string, MockEntryRow>(
    (initialState.entries ?? []).map((e) => [e.id, { ...e }]),
  );
  const insertedTransactions: Array<Record<string, unknown>> = [];
  const walletUpdatePayloads: Array<{ id: string; payload: Record<string, unknown> }> = [];
  const entryUpdatePayloads: Array<{ id: string; payload: Record<string, unknown> }> = [];

  const forceWalletConflict = new Set(
    initialState.forceWalletUpdateConflictIds ?? [],
  );
  const forceEntryConflict = new Set(
    initialState.forceEntryUpdateConflictIds ?? [],
  );
  const failWalletUpdateCalls = new Set(
    initialState.failWalletUpdateCalls ?? [],
  );
  const failEntryUpdateCalls = new Set(
    initialState.failEntryUpdateCalls ?? [],
  );
  const failTransactionInsertCalls = new Set(
    initialState.failTransactionInsertCalls ?? [],
  );
  let walletUpdateCallCount = 0;
  let entryUpdateCallCount = 0;
  let txInsertCallCount = 0;

  const client = {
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

      if (table === 'snapshots') {
        const chain: Record<string, unknown> = {};
        chain.eq = vi.fn(() => chain);
        chain.maybeSingle = vi.fn(async () => ({
          data: { id: SNAPSHOT_ID },
          error: null,
        }));
        return { select: () => chain };
      }

      if (table === 'categories') {
        const chain: Record<string, unknown> = {};
        chain.eq = vi.fn(() => chain);
        chain.maybeSingle = vi.fn(async () => ({
          data: {
            id: DEBT_SHORT_CAT_ID,
            household_id: HOUSEHOLD_ID,
            section: 'neraca',
            group_key: 'debt_short',
          },
          error: null,
        }));
        return { select: () => chain };
      }

      if (table === 'wallets') {
        const filters: Record<string, unknown> = {};
        const selectChain: Record<string, unknown> = {};
        selectChain.eq = vi.fn((col: string, val: unknown) => {
          filters[col] = val;
          return selectChain;
        });
        selectChain.maybeSingle = vi.fn(async () => {
          const row = filters.id ? wallets.get(String(filters.id)) : undefined;
          if (!row || (filters.household_id && row.household_id !== filters.household_id)) {
            return { data: null, error: null };
          }
          return { data: { ...row }, error: null };
        });

        return {
          select: () => selectChain,
          update: (payload: Record<string, unknown>) => {
            const updateFilters: Record<string, unknown> = {};
            const updateChain: Record<string, unknown> = {};
            updateChain.eq = vi.fn((col: string, val: unknown) => {
              updateFilters[col] = val;
              return updateChain;
            });
            updateChain.select = vi.fn(() => ({
              maybeSingle: async () => {
                walletUpdateCallCount += 1;
                const id = String(updateFilters.id ?? '');
                walletUpdatePayloads.push({ id, payload });
                const current = wallets.get(id);
                if (
                  !current ||
                  forceWalletConflict.has(id) ||
                  failWalletUpdateCalls.has(walletUpdateCallCount) ||
                  (updateFilters.household_id &&
                    current.household_id !== updateFilters.household_id) ||
                  (updateFilters.version !== undefined &&
                    current.version !== updateFilters.version)
                ) {
                  return { data: null, error: null };
                }
                const next: MockWalletRow = {
                  ...current,
                  balance:
                    typeof payload.balance === 'number'
                      ? payload.balance
                      : current.balance,
                  version:
                    typeof payload.version === 'number'
                      ? payload.version
                      : current.version + 1,
                };
                wallets.set(id, next);
                return { data: { ...next }, error: null };
              },
            }));
            return updateChain;
          },
        };
      }

      if (table === 'entries') {
        const filters: Record<string, unknown> = {};
        const selectChain: Record<string, unknown> = {};
        selectChain.eq = vi.fn((col: string, val: unknown) => {
          filters[col] = val;
          return selectChain;
        });
        selectChain.maybeSingle = vi.fn(async () => {
          let found: MockEntryRow | undefined;
          if (filters.id) {
            found = entries.get(String(filters.id));
          } else {
            found = Array.from(entries.values()).find(
              (item) =>
                (!filters.household_id || item.household_id === filters.household_id) &&
                (!filters.snapshot_id || item.snapshot_id === filters.snapshot_id) &&
                (!filters.category_id || item.category_id === filters.category_id) &&
                (!filters.name || item.name === filters.name) &&
                (filters.is_deleted === undefined || item.is_deleted === filters.is_deleted),
            );
          }
          if (!found || (filters.household_id && found.household_id !== filters.household_id)) {
            return { data: null, error: null };
          }
          return { data: { ...found }, error: null };
        });

        return {
          select: () => selectChain,
          insert: (payload: Record<string, unknown>) => {
            const newId = '88888888-8888-4888-8888-888888888888';
            const createdRow: MockEntryRow = {
              id: newId,
              snapshot_id: (payload.snapshot_id as string | null) ?? null,
              year: (payload.year as number | null) ?? null,
              household_id: String(payload.household_id ?? HOUSEHOLD_ID),
              category_id: String(payload.category_id ?? DEBT_SHORT_CAT_ID),
              name: String(payload.name ?? 'Kartu Kredit'),
              amount: Number(payload.amount ?? 0),
              is_mortgage: Boolean(payload.is_mortgage),
              is_deleted: false,
              deleted_by: null,
              deleted_at: null,
              version: 1,
              updated_at: '2026-12-11T08:30:00Z',
            };
            entries.set(newId, createdRow);
            return {
              select: () => ({
                single: async () => ({ data: { ...createdRow }, error: null }),
              }),
            };
          },
          update: (payload: Record<string, unknown>) => {
            const updateFilters: Record<string, unknown> = {};
            const updateChain: Record<string, unknown> = {};
            updateChain.eq = vi.fn((col: string, val: unknown) => {
              updateFilters[col] = val;
              return updateChain;
            });
            updateChain.select = vi.fn(() => ({
              maybeSingle: async () => {
                initialState.onBeforeEntryUpdate?.();
                entryUpdateCallCount += 1;
                const id = String(updateFilters.id ?? '');
                entryUpdatePayloads.push({ id, payload });
                const current = entries.get(id);
                if (
                  !current ||
                  forceEntryConflict.has(id) ||
                  failEntryUpdateCalls.has(entryUpdateCallCount) ||
                  (updateFilters.household_id &&
                    current.household_id !== updateFilters.household_id) ||
                  (updateFilters.version !== undefined &&
                    current.version !== updateFilters.version) ||
                  (updateFilters.is_deleted !== undefined &&
                    current.is_deleted !== updateFilters.is_deleted)
                ) {
                  return { data: null, error: null };
                }
                const next: MockEntryRow = {
                  ...current,
                  amount:
                    typeof payload.amount === 'number'
                      ? payload.amount
                      : current.amount,
                  version:
                    typeof payload.version === 'number'
                      ? payload.version
                      : current.version + 1,
                };
                entries.set(id, next);
                return { data: { ...next }, error: null };
              },
            }));
            return updateChain;
          },
        };
      }

      if (table === 'transactions') {
        return {
          insert: (payload: Record<string, unknown>) => {
            txInsertCallCount += 1;
            if (failTransactionInsertCalls.has(txInsertCallCount)) {
              return {
                select: () => ({
                  single: async () => ({
                    data: null,
                    error: { message: 'insert failed' },
                  }),
                }),
              };
            }
            const createdRow = {
              id: `tx-${insertedTransactions.length + 1}`,
              created_at: '2026-12-11T08:30:00Z',
              ...payload,
            };
            insertedTransactions.push(createdRow);
            return {
              select: () => ({
                single: async () => ({ data: createdRow, error: null }),
              }),
            };
          },
          delete: () => {
            const deleteFilters: Record<string, unknown> = {};
            const deleteChain: Record<string, unknown> = {};
            deleteChain.eq = vi.fn((col: string, val: unknown) => {
              deleteFilters[col] = val;
              return deleteChain;
            });
            deleteChain.then = (resolve: (val: unknown) => void) => {
              if (initialState.failTransactionDelete) {
                return Promise.resolve({
                  error: { message: 'delete failed' },
                }).then(resolve);
              }
              if (deleteFilters.id) {
                const idx = insertedTransactions.findIndex(
                  (t) => t.id === deleteFilters.id,
                );
                if (idx >= 0) {
                  insertedTransactions.splice(idx, 1);
                }
              }
              return Promise.resolve({ error: null }).then(resolve);
            };
            return deleteChain;
          },
        };
      }

      throw new Error(`Unexpected table: ${table}`);
    },
  };

  return {
    client,
    wallets,
    entries,
    insertedTransactions,
    walletUpdatePayloads,
    entryUpdatePayloads,
  };
}

describe('transactions & wallet adjustment server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('1. income increases target wallet balance (version-checked) and logs income transaction', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'income',
      walletId: BANK_WALLET_ID,
      amount: 2500000,
      expectedWalletVersion: 1,
      merchantOrNote: 'Bonus proyek',
      txDate: '2026-12-11',
    });

    expect(result.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(7500000);
    expect(harness.wallets.get(BANK_WALLET_ID)?.version).toBe(2);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'income',
      wallet_id: BANK_WALLET_ID,
      amount: 2500000,
      merchant_or_note: 'Bonus proyek',
    });
  });

  it('2. expense (cash / debit / qris) decreases wallet balance (version-checked) and logs expense', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Dompet Tunai',
          type: 'cash',
          balance: 800000,
          version: 3,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'qris',
      walletId: CASH_WALLET_ID,
      amount: 125000,
      expectedWalletVersion: 3,
      merchantOrNote: 'Belanja dapur',
      txDate: '2026-12-11',
    });

    expect(result.ok).toBe(true);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(675000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.version).toBe(4);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'expense',
      payment_method: 'qris',
      wallet_id: CASH_WALLET_ID,
      amount: 125000,
      merchant_or_note: 'Belanja dapur',
    });
  });

  it('3. expense (credit_card) increments Kartu Kredit short-term debt entry (version-checked) and logs expense without touching wallets', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 4000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1200000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'credit_card',
      amount: 350000,
      expectedEntryVersion: 2,
      merchantOrNote: 'Tiket kereta',
      txDate: '2026-12-11',
    });

    expect(result.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(4000000);
    expect(harness.entries.get(CC_ENTRY_ID)?.amount).toBe(1550000);
    expect(harness.entries.get(CC_ENTRY_ID)?.version).toBe(3);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'expense',
      payment_method: 'credit_card',
      wallet_id: null,
      target_entry_id: CC_ENTRY_ID,
      amount: 350000,
      merchant_or_note: 'Tiket kereta',
    });
  });

  it('4. transfer (Tarik Tunai) decreases Bank by amount+adminFee, increases Cash by amount, does not count amount as expense, and records expense only for adminFee > 0', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 2000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 100000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const withFee = await recordTransaction({
      kind: 'transfer',
      fromWalletId: BANK_WALLET_ID,
      toWalletId: CASH_WALLET_ID,
      amount: 500000,
      adminFee: 6500,
      expectedFromWalletVersion: 1,
      expectedToWalletVersion: 1,
      merchantOrNote: 'ATM bersama',
      txDate: '2026-12-11',
    });

    expect(withFee.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(1493500);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(600000);

    expect(harness.insertedTransactions).toHaveLength(2);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'transfer',
      wallet_id: BANK_WALLET_ID,
      target_wallet_id: CASH_WALLET_ID,
      amount: 500000,
      admin_fee: 6500,
    });
    expect(harness.insertedTransactions[1]).toMatchObject({
      kind: 'expense',
      wallet_id: BANK_WALLET_ID,
      amount: 6500,
    });

    // When adminFee === 0, only transfer row is inserted and NO expense row is created
    harness.insertedTransactions.length = 0;
    const withoutFee = await recordTransaction({
      kind: 'transfer',
      fromWalletId: BANK_WALLET_ID,
      toWalletId: CASH_WALLET_ID,
      amount: 200000,
      adminFee: 0,
      expectedFromWalletVersion: 2,
      expectedToWalletVersion: 2,
      txDate: '2026-12-11',
    });

    expect(withoutFee.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(1293500);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(800000);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(harness.insertedTransactions[0].kind).toBe('transfer');
  });

  it('5. cc_payment (Bayar Kartu Kredit) decreases Bank wallet and decreases Kartu Kredit debt with Math.max(0, current - amount) WITHOUT recording an expense', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Mandiri Gaji',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const partialPayment = await recordTransaction({
      kind: 'cc_payment',
      fromWalletId: BANK_WALLET_ID,
      amount: 750000,
      expectedWalletVersion: 1,
      expectedEntryVersion: 1,
      merchantOrNote: 'Cicil tagihan CC',
      txDate: '2026-12-11',
    });

    expect(partialPayment.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(4250000);
    expect(harness.entries.get(CC_ENTRY_ID)?.amount).toBe(250000);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'cc_payment',
      wallet_id: BANK_WALLET_ID,
      target_entry_id: CC_ENTRY_ID,
      amount: 750000,
    });
    expect(
      harness.insertedTransactions.some((t) => t.kind === 'expense'),
    ).toBe(false);

    // Overpayment clamps Kartu Kredit debt at 0 (Math.max(0, current - amount))
    const overPayment = await recordTransaction({
      kind: 'cc_payment',
      fromWalletId: BANK_WALLET_ID,
      amount: 400000,
      expectedWalletVersion: 2,
      expectedEntryVersion: 2,
      txDate: '2026-12-11',
    });

    expect(overPayment.ok).toBe(true);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(3850000);
    expect(harness.entries.get(CC_ENTRY_ID)?.amount).toBe(0);
    expect(
      harness.insertedTransactions.some((t) => t.kind === 'expense'),
    ).toBe(false);
  });

  it('6. adjustWalletBalance compares actual vs tracked balance, updates wallet (version-checked), and logs adjustment with merchant_or_note="Tidak tercatat" and signed delta', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 500000,
          version: 4,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    // Negative delta (missing/unrecorded spending)
    const decreaseAdjust = await adjustWalletBalance({
      walletId: CASH_WALLET_ID,
      actualBalance: 375000,
      expectedVersion: 4,
      txDate: '2026-12-11',
    });

    expect(decreaseAdjust.ok).toBe(true);
    expect(decreaseAdjust.delta).toBe(-125000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(375000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.version).toBe(5);
    expect(harness.insertedTransactions[0]).toMatchObject({
      kind: 'adjustment',
      wallet_id: CASH_WALLET_ID,
      merchant_or_note: 'Tidak tercatat',
      amount: -125000,
    });

    // Positive delta (unrecorded cash found)
    const increaseAdjust = await adjustWalletBalance({
      walletId: CASH_WALLET_ID,
      actualBalance: 450000,
      expectedVersion: 5,
      txDate: '2026-12-11',
    });

    expect(increaseAdjust.ok).toBe(true);
    expect(increaseAdjust.delta).toBe(75000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(450000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.version).toBe(6);
    expect(harness.insertedTransactions[1]).toMatchObject({
      kind: 'adjustment',
      wallet_id: CASH_WALLET_ID,
      merchant_or_note: 'Tidak tercatat',
      amount: 75000,
    });
  });

  it('rejects adjustWalletBalance with conflict=true when expectedVersion is stale', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 600000,
          version: 7,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const conflictResult = await adjustWalletBalance({
      walletId: CASH_WALLET_ID,
      actualBalance: 500000,
      expectedVersion: 5,
    });

    expect(conflictResult.ok).toBe(false);
    expect(conflictResult.conflict).toBe(true);
    expect(conflictResult.latestWallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 600000,
      version: 7,
    });
    expect(harness.insertedTransactions).toHaveLength(0);
  });

  it('rolls back source bank wallet if target cash wallet hits a version conflict during Tarik Tunai', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 2000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 100000,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'transfer',
      fromWalletId: BANK_WALLET_ID,
      toWalletId: CASH_WALLET_ID,
      amount: 300000,
      adminFee: 5000,
      expectedFromWalletVersion: 1,
      expectedToWalletVersion: 1, // stale!
    });

    expect(result.ok).toBe(false);
    expect(result.conflict).toBe(true);
    // Bank balance must be rolled back to 2,000,000 and payload must carry the post-rollback version (v3)
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(2000000);
    expect(harness.wallets.get(BANK_WALLET_ID)?.version).toBe(3);
    expect(result.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 2000000,
      version: 3,
    });
    expect(result.targetWallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 100000,
      version: 2,
    });
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(100000);
    expect(harness.insertedTransactions).toHaveLength(0);
  });

  it('deletes transfer tx and rolls back both wallets when adminFee expense insert fails', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 2000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 100000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [2], // adminFee expense insert fails
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'transfer',
      fromWalletId: BANK_WALLET_ID,
      toWalletId: CASH_WALLET_ID,
      amount: 500000,
      adminFee: 6500,
      expectedFromWalletVersion: 1,
      expectedToWalletVersion: 1,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/biaya admin/i);
    expect(harness.insertedTransactions).toHaveLength(0);
    expect(harness.wallets.get(BANK_WALLET_ID)?.balance).toBe(2000000);
    expect(harness.wallets.get(CASH_WALLET_ID)?.balance).toBe(100000);
    expect(result.wallet?.version).toBe(3);
    expect(result.targetWallet?.version).toBe(3);
  });

  it('returns post-rollback bank wallet version and surfaces rollback failure on cc_payment step-2 conflict', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Mandiri Gaji',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1200000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(harness.client);

    const conflictResult = await recordTransaction({
      kind: 'cc_payment',
      fromWalletId: BANK_WALLET_ID,
      amount: 500000,
      targetEntryId: CC_ENTRY_ID,
      expectedWalletVersion: 1,
      expectedEntryVersion: 1, // stale!
    });

    expect(conflictResult.ok).toBe(false);
    expect(conflictResult.conflict).toBe(true);
    expect(conflictResult.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 5000000,
      version: 3,
    });
    expect(conflictResult.targetEntry).toMatchObject({
      id: CC_ENTRY_ID,
      amount: 1200000,
      version: 2,
    });
    expect(harness.insertedTransactions).toHaveLength(0);

    // Also test when compensating rollback itself fails
    const failedRollbackHarness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Mandiri Gaji',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1200000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failWalletUpdateCalls: [2], // step-1 succeeds, rollback fails
    });
    createClientMock.mockResolvedValue(failedRollbackHarness.client);

    const failedRollbackResult = await recordTransaction({
      kind: 'cc_payment',
      fromWalletId: BANK_WALLET_ID,
      amount: 500000,
      targetEntryId: CC_ENTRY_ID,
      expectedWalletVersion: 1,
      expectedEntryVersion: 1,
    });

    expect(failedRollbackResult.ok).toBe(false);
    expect(failedRollbackResult.conflict).toBe(true);
    expect(failedRollbackResult.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 4500000,
      version: 2,
    });
    expect(failedRollbackResult.error).toMatch(/Pembatalan otomatis/i);
  });

  it('handles soft-deleted Kartu Kredit mid-flight conflict with deletion message and recreates active entry when passed deleted targetEntryId', async () => {
    const harnessRef: { current?: ReturnType<typeof createSupabaseHarness> } = {};
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Mandiri Gaji',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1000000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      onBeforeEntryUpdate: () => {
        // Partner soft-deletes Kartu Kredit right after resolveCreditCardDebtEntry
        const row = harnessRef.current?.entries.get(CC_ENTRY_ID);
        if (row) {
          row.is_deleted = true;
          row.version += 1;
        }
      },
    });
    harnessRef.current = harness;
    createClientMock.mockResolvedValue(harness.client);

    // 1. Mid-flight deletion conflict returns deletion notice + latest deleted targetEntry + rolled back wallet
    const midFlightConflict = await recordTransaction({
      kind: 'cc_payment',
      fromWalletId: BANK_WALLET_ID,
      amount: 300000,
      targetEntryId: CC_ENTRY_ID,
      expectedWalletVersion: 1,
      expectedEntryVersion: 1,
    });

    expect(midFlightConflict.ok).toBe(false);
    expect(midFlightConflict.conflict).toBe(true);
    expect(midFlightConflict.targetEntry?.isDeleted).toBe(true);
    expect(midFlightConflict.error).toMatch(/dihapus/i);
    expect(midFlightConflict.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 5000000,
      version: 3,
    });

    // 2. Subsequent credit_card expense even with deleted targetEntryId falls back to creating a new active Kartu Kredit entry
    const cleanHarness = createSupabaseHarness({
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1000000,
          is_mortgage: false,
          is_deleted: true,
          deleted_by: USER_ID,
          deleted_at: '2026-12-11T08:25:00Z',
          version: 2,
          updated_at: '2026-12-11T08:25:00Z',
        },
      ],
    });
    createClientMock.mockResolvedValue(cleanHarness.client);

    const recoveredExpense = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'credit_card',
      amount: 250000,
      targetEntryId: CC_ENTRY_ID,
      expectedEntryVersion: 2,
      txDate: '2026-12-11',
    });

    expect(recoveredExpense.ok).toBe(true);
    expect(recoveredExpense.targetEntry).toMatchObject({
      name: 'Kartu Kredit',
      amount: 250000,
      isDeleted: false,
    });
    expect(recoveredExpense.targetEntry?.id).not.toBe(CC_ENTRY_ID);
  });

  it('returns post-rollback versions when transaction insert fails across income, expense, credit_card expense, and adjustWalletBalance', async () => {
    // 1. Income rollback
    const incomeHarness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 5000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
    });
    createClientMock.mockResolvedValue(incomeHarness.client);

    const incomeFail = await recordTransaction({
      kind: 'income',
      walletId: BANK_WALLET_ID,
      amount: 1000000,
      expectedWalletVersion: 1,
    });
    expect(incomeFail.ok).toBe(false);
    expect(incomeFail.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 5000000,
      version: 3,
    });

    // 2. Non-CC expense rollback
    const expenseHarness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 800000,
          version: 3,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
    });
    createClientMock.mockResolvedValue(expenseHarness.client);

    const expenseFail = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'qris',
      walletId: CASH_WALLET_ID,
      amount: 150000,
      expectedWalletVersion: 3,
    });
    expect(expenseFail.ok).toBe(false);
    expect(expenseFail.wallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 800000,
      version: 5,
    });

    // 3. CC expense rollback (plus failed rollback fallback)
    const ccHarness = createSupabaseHarness({
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1200000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
    });
    createClientMock.mockResolvedValue(ccHarness.client);

    const ccFail = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'credit_card',
      amount: 250000,
      targetEntryId: CC_ENTRY_ID,
      expectedEntryVersion: 2,
    });
    expect(ccFail.ok).toBe(false);
    expect(ccFail.targetEntry).toMatchObject({
      id: CC_ENTRY_ID,
      amount: 1200000,
      version: 4,
    });

    const ccRollbackFailHarness = createSupabaseHarness({
      entries: [
        {
          id: CC_ENTRY_ID,
          snapshot_id: SNAPSHOT_ID,
          year: null,
          household_id: HOUSEHOLD_ID,
          category_id: DEBT_SHORT_CAT_ID,
          name: 'Kartu Kredit',
          amount: 1200000,
          is_mortgage: false,
          is_deleted: false,
          deleted_by: null,
          deleted_at: null,
          version: 2,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
      failEntryUpdateCalls: [2],
    });
    createClientMock.mockResolvedValue(ccRollbackFailHarness.client);

    const ccRollbackFail = await recordTransaction({
      kind: 'expense',
      paymentMethod: 'credit_card',
      amount: 250000,
      targetEntryId: CC_ENTRY_ID,
      expectedEntryVersion: 2,
    });
    expect(ccRollbackFail.ok).toBe(false);
    expect(ccRollbackFail.targetEntry).toMatchObject({
      id: CC_ENTRY_ID,
      amount: 1450000,
      version: 3,
    });
    expect(ccRollbackFail.error).toMatch(/pembatalan otomatis/i);

    // 4. adjustWalletBalance rollback (and failed rollback)
    const adjustHarness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 500000,
          version: 4,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
    });
    createClientMock.mockResolvedValue(adjustHarness.client);

    const adjustFail = await adjustWalletBalance({
      walletId: CASH_WALLET_ID,
      actualBalance: 350000,
      expectedVersion: 4,
    });
    expect(adjustFail.ok).toBe(false);
    expect(adjustFail.latestWallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 500000,
      version: 6,
    });

    const adjustRollbackFailHarness = createSupabaseHarness({
      wallets: [
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 500000,
          version: 4,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [1],
      failWalletUpdateCalls: [2],
    });
    createClientMock.mockResolvedValue(adjustRollbackFailHarness.client);

    const adjustRollbackFail = await adjustWalletBalance({
      walletId: CASH_WALLET_ID,
      actualBalance: 350000,
      expectedVersion: 4,
    });
    expect(adjustRollbackFail.ok).toBe(false);
    expect(adjustRollbackFail.latestWallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 350000,
      version: 5,
    });
    expect(adjustRollbackFail.error).toMatch(/pembatalan otomatis/i);
  });

  it('surfaces incomplete rollback error when deleting transfer tx fails during adminFee insert failure', async () => {
    const harness = createSupabaseHarness({
      wallets: [
        {
          id: BANK_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'BCA Utama',
          type: 'bank',
          balance: 2000000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
        {
          id: CASH_WALLET_ID,
          household_id: HOUSEHOLD_ID,
          name: 'Kas Tunai',
          type: 'cash',
          balance: 100000,
          version: 1,
          updated_at: '2026-12-11T08:00:00Z',
        },
      ],
      failTransactionInsertCalls: [2],
      failTransactionDelete: true,
    });
    createClientMock.mockResolvedValue(harness.client);

    const result = await recordTransaction({
      kind: 'transfer',
      fromWalletId: BANK_WALLET_ID,
      toWalletId: CASH_WALLET_ID,
      amount: 500000,
      adminFee: 6500,
      expectedFromWalletVersion: 1,
      expectedToWalletVersion: 1,
    });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/tidak lengkap/i);
    expect(harness.insertedTransactions).toHaveLength(1);
    expect(result.wallet).toMatchObject({
      id: BANK_WALLET_ID,
      balance: 2000000,
      version: 3,
    });
    expect(result.targetWallet).toMatchObject({
      id: CASH_WALLET_ID,
      balance: 100000,
      version: 3,
    });
  });
});
