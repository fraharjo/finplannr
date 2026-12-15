// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';

const { recordTransactionMock, createWalletMock, mockSearchParamsState } = vi.hoisted(
  () => ({
    recordTransactionMock: vi.fn(),
    createWalletMock: vi.fn(),
    mockSearchParamsState: {
      current: new URLSearchParams(),
    },
  }),
);

vi.mock('next/navigation', () => ({
  usePathname: () => '/transaksi/baru',
  useSearchParams: () => mockSearchParamsState.current,
  useRouter: () => ({
    refresh: vi.fn(),
    push: vi.fn(),
  }),
}));

vi.mock('@/lib/actions/transactions', () => ({
  recordTransaction: recordTransactionMock,
}));

vi.mock('@/lib/actions/wallets', () => ({
  createWallet: createWalletMock,
}));

import { NewTransactionView } from '../NewTransactionView';

const WALLETS: WalletDTO[] = [
  {
    id: 'w-bca',
    householdId: 'hh-1',
    name: 'BCA Rumah',
    type: 'bank',
    balance: 5000000,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
  {
    id: 'w-cash',
    householdId: 'hh-1',
    name: 'Kas Tunai',
    type: 'cash',
    balance: 200000,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

const CC_ENTRY: CashflowEntryDTO = {
  id: 'entry-cc',
  snapshotId: 'snap-1',
  year: null,
  householdId: 'hh-1',
  categoryId: 'cat-debt-short',
  name: 'Kartu Kredit',
  amount: 1500000,
  isMortgage: false,
  isDeleted: false,
  deletedBy: null,
  deletedAt: null,
  version: 2,
  updatedAt: '2026-12-11T08:00:00Z',
};

const CATEGORIES: CashflowCategoryDTO[] = [
  {
    id: 'cat-household',
    section: 'cashflow_monthly',
    groupKey: 'household',
    groupLabel: 'Pengeluaran Rumah Tangga',
    resumeBucket: 'household',
    isDefault: true,
    isHidden: false,
    sortOrder: 4,
  },
];

const CASHFLOW_ENTRIES: CashflowEntryDTO[] = [
  {
    id: 'entry-makan',
    snapshotId: 'snap-1',
    year: null,
    householdId: 'hh-1',
    categoryId: 'cat-household',
    name: 'Makan Keluarga',
    amount: 2000000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

describe('NewTransactionView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSearchParamsState.current = new URLSearchParams();
  });

  afterEach(() => {
    cleanup();
  });

  it('submits Tarik Tunai mode with bank wallet, cash wallet, amount, and admin fee', async () => {
    recordTransactionMock.mockResolvedValue({
      ok: true,
      wallet: { ...WALLETS[0], balance: 4493500, version: 2 },
      targetWallet: { ...WALLETS[1], balance: 700000, version: 2 },
    });

    render(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="tarik-tunai"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    fireEvent.change(screen.getByLabelText('Nominal tarik tunai'), {
      target: { value: '500000' },
    });
    fireEvent.change(screen.getByLabelText('Biaya admin bank (opsional)'), {
      target: { value: '6500' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Catat Tarik Tunai' }),
    );

    await waitFor(() => {
      expect(recordTransactionMock).toHaveBeenCalledWith({
        kind: 'transfer',
        fromWalletId: 'w-bca',
        toWalletId: 'w-cash',
        amount: 500000,
        adminFee: 6500,
        expectedFromWalletVersion: 1,
        expectedToWalletVersion: 1,
        merchantOrNote: null,
        txDate: '2026-12-11',
      });
    });

    expect(await screen.findByRole('status')).toBeTruthy();
  });

  it('submits Bayar CC mode and updates remaining CC debt display', async () => {
    recordTransactionMock.mockResolvedValue({
      ok: true,
      wallet: { ...WALLETS[0], balance: 4000000, version: 2 },
      targetEntry: { ...CC_ENTRY, amount: 500000, version: 3 },
    });

    render(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="bayar-cc"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    fireEvent.change(screen.getByLabelText('Nominal pembayaran'), {
      target: { value: '1000000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Catat Pembayaran Kartu Kredit' }),
    );

    await waitFor(() => {
      expect(recordTransactionMock).toHaveBeenCalledWith({
        kind: 'cc_payment',
        fromWalletId: 'w-bca',
        amount: 1000000,
        targetEntryId: 'entry-cc',
        expectedWalletVersion: 1,
        expectedEntryVersion: 2,
        merchantOrNote: null,
        txDate: '2026-12-11',
      });
    });

    const updatedDebtLabels = await screen.findAllByText('Rp 500.000');
    expect(updatedDebtLabels.length).toBeGreaterThanOrEqual(1);
  });

  it('submits Manual Credit Card expense without requiring a wallet', async () => {
    recordTransactionMock.mockResolvedValue({
      ok: true,
      targetEntry: { ...CC_ENTRY, amount: 1850000, version: 3 },
    });

    render(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="manual"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Kartu Kredit' }));
    fireEvent.change(screen.getByLabelText('Nominal'), {
      target: { value: '350000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Simpan Pengeluaran' }),
    );

    await waitFor(() => {
      expect(recordTransactionMock).toHaveBeenCalledWith({
        kind: 'expense',
        paymentMethod: 'credit_card',
        amount: 350000,
        targetEntryId: 'entry-cc',
        expectedEntryVersion: 2,
        entryId: null,
        merchantOrNote: null,
        txDate: '2026-12-11',
      });
    });
  });

  it('clears deleted Kartu Kredit entry and applies post-rollback wallet version so retry succeeds', async () => {
    recordTransactionMock
      .mockResolvedValueOnce({
        ok: false,
        conflict: true,
        wallet: { ...WALLETS[0], balance: 5000000, version: 3 },
        targetEntry: { ...CC_ENTRY, isDeleted: true, version: 3 },
        error:
          'Pos Kartu Kredit baru saja dihapus oleh pasangan Anda. Kirim ulang untuk membuat pos baru.',
      })
      .mockResolvedValueOnce({
        ok: true,
        wallet: { ...WALLETS[0], balance: 4500000, version: 4 },
        targetEntry: {
          ...CC_ENTRY,
          id: 'entry-cc-new',
          amount: 0,
          isDeleted: false,
          version: 2,
        },
      });

    render(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="bayar-cc"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    fireEvent.change(screen.getByLabelText('Nominal pembayaran'), {
      target: { value: '500000' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Catat Pembayaran Kartu Kredit' }),
    );

    expect(await screen.findByRole('alert')).toBeTruthy();

    // Retry immediately: must pass targetEntryId: null, expectedEntryVersion: undefined, and updated wallet version 3
    fireEvent.click(
      screen.getByRole('button', { name: 'Catat Pembayaran Kartu Kredit' }),
    );

    await waitFor(() => {
      expect(recordTransactionMock).toHaveBeenNthCalledWith(2, {
        kind: 'cc_payment',
        fromWalletId: 'w-bca',
        amount: 500000,
        targetEntryId: null,
        expectedWalletVersion: 3,
        expectedEntryVersion: undefined,
        merchantOrNote: null,
        txDate: '2026-12-11',
      });
    });

    expect(await screen.findByRole('status')).toBeTruthy();
  });

  it('derives mode from useSearchParams so switching tabs then navigating via Link updates mode without remounting', () => {
    mockSearchParamsState.current = new URLSearchParams('mode=manual');

    const { rerender } = render(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="manual"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    expect(
      screen.getByRole('tab', { name: 'Input Manual' }).getAttribute('aria-selected'),
    ).toBe('true');

    // User clicks in-page Tarik Tunai tab (updates URL via history.replaceState + useSearchParams)
    const replaceStateSpy = vi.spyOn(window.history, 'replaceState');
    fireEvent.click(screen.getByRole('tab', { name: 'Tarik Tunai' }));
    expect(replaceStateSpy).toHaveBeenCalled();

    mockSearchParamsState.current = new URLSearchParams('mode=tarik-tunai');
    rerender(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="manual"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    expect(
      screen.getByRole('tab', { name: 'Tarik Tunai' }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: 'Catat Tarik Tunai' })).toBeTruthy();

    // User then taps "Input manual" from AddTransactionSheet (<Link href="/transaksi/baru?mode=manual">)
    // Even with the same initialMode="manual" prop and no remount, useSearchParams updates mode back to manual
    mockSearchParamsState.current = new URLSearchParams('mode=manual');
    rerender(
      <NewTransactionView
        householdName="Keluarga Raharjo"
        initialMode="manual"
        defaultTxDate="2026-12-11"
        initialWallets={WALLETS}
        initialCreditCardDebtEntry={CC_ENTRY}
        cashflowCategories={CATEGORIES}
        cashflowEntries={CASHFLOW_ENTRIES}
      />,
    );

    expect(
      screen.getByRole('tab', { name: 'Input Manual' }).getAttribute('aria-selected'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: 'Simpan Pengeluaran' })).toBeTruthy();

    replaceStateSpy.mockRestore();
  });
});
