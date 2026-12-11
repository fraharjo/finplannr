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

const { recordTransactionMock, createWalletMock } = vi.hoisted(() => ({
  recordTransactionMock: vi.fn(),
  createWalletMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/transaksi/baru',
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
});
