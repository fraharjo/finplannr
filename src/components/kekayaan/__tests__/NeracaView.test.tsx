// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { CashflowEntryDTO } from '@/lib/actions/entries-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import type { NeracaCategoryDTO } from '@/lib/finance/neraca-loader';

const {
  pushMock,
  upsertEntryWithVersionMock,
  softDeleteEntryMock,
  restoreEntryMock,
  createWalletMock,
  adjustWalletBalanceMock,
} = vi.hoisted(() => ({
  pushMock: vi.fn(),
  upsertEntryWithVersionMock: vi.fn(),
  softDeleteEntryMock: vi.fn(),
  restoreEntryMock: vi.fn(),
  createWalletMock: vi.fn(),
  adjustWalletBalanceMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/kekayaan',
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock('@/lib/actions/entries', () => ({
  upsertEntryWithVersion: upsertEntryWithVersionMock,
  softDeleteEntry: softDeleteEntryMock,
  restoreEntry: restoreEntryMock,
}));

vi.mock('@/lib/actions/wallets', () => ({
  createWallet: createWalletMock,
}));

vi.mock('@/lib/actions/transactions', () => ({
  adjustWalletBalance: adjustWalletBalanceMock,
}));

import { NeracaView } from '../NeracaView';

const CATEGORIES: NeracaCategoryDTO[] = [
  {
    id: 'cat-liquid',
    section: 'neraca',
    groupKey: 'asset_liquid',
    groupLabel: 'Aset Lancar',
    resumeBucket: 'asset_liquid',
    isDefault: true,
    isHidden: false,
    sortOrder: 11,
  },
  {
    id: 'cat-invest',
    section: 'neraca',
    groupKey: 'asset_invest',
    groupLabel: 'Aset Investasi',
    resumeBucket: 'asset_invest',
    isDefault: true,
    isHidden: false,
    sortOrder: 12,
  },
  {
    id: 'cat-debt-short',
    section: 'neraca',
    groupKey: 'debt_short',
    groupLabel: 'Utang Jangka Pendek',
    resumeBucket: 'debt_short',
    isDefault: true,
    isHidden: false,
    sortOrder: 14,
  },
];

const WALLETS: WalletDTO[] = [
  {
    id: 'wallet-bca',
    householdId: 'hh-1',
    name: 'BCA Rumah',
    type: 'bank',
    balance: 10000000,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
  {
    id: 'wallet-cash',
    householdId: 'hh-1',
    name: 'Kas Tunai',
    type: 'cash',
    balance: 500000,
    version: 2,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

const ENTRIES: CashflowEntryDTO[] = [
  {
    id: 'entry-deposito',
    snapshotId: 'snap-1',
    year: null,
    householdId: 'hh-1',
    categoryId: 'cat-liquid',
    name: 'Deposito',
    amount: 5000000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
  {
    id: 'entry-cc',
    snapshotId: 'snap-1',
    year: null,
    householdId: 'hh-1',
    categoryId: 'cat-debt-short',
    name: 'Kartu Kredit',
    amount: 2000000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

describe('NeracaView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('syncs live wallets into Aset Lancar and computes Net Worth', () => {
    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    // Wallets (10.500.000) + Deposito (5.000.000) = 15.500.000 Total Aset
    // Debt = 2.000.000 => Net Worth = 13.500.000
    expect(screen.getByText('Rp 13.500.000')).toBeTruthy();
    expect(screen.getAllByText('Rp 15.500.000').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    expect(screen.getByText('BCA Rumah')).toBeTruthy();
    expect(screen.getAllByText('Kas Tunai').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Saldo Dompet (Otomatis)')).toBeTruthy();
  });

  it('shows "Belum diisi" status when assets and debts are zero', () => {
    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={[]}
        initialWallets={[]}
      />,
    );

    expect(screen.getByText('Belum diisi')).toBeTruthy();
    expect(screen.queryByText('Positif')).toBeNull();
  });

  it('opens Sesuaikan saldo sheet and updates wallet balance via adjustWalletBalance', async () => {
    adjustWalletBalanceMock.mockResolvedValue({
      ok: true,
      delta: -100000,
      wallet: {
        ...WALLETS[1],
        balance: 400000,
        version: 3,
      },
    });

    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Sesuaikan saldo Kas Tunai' }),
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    const actualInput = screen.getByLabelText('Saldo aktual saat ini');
    fireEvent.change(actualInput, { target: { value: '400000' } });

    expect(screen.getByText('-Rp 100.000')).toBeTruthy();

    fireEvent.click(
      screen.getByRole('button', { name: 'Simpan Penyesuaian' }),
    );

    await waitFor(() => {
      expect(adjustWalletBalanceMock).toHaveBeenCalledWith({
        walletId: 'wallet-cash',
        actualBalance: 400000,
        expectedVersion: 2,
      });
    });

    // Net Worth drops by 100.000 from 13.500.000 to 13.400.000
    fireEvent.click(screen.getByRole('button', { name: /kembali/i }));
    await waitFor(() => {
      expect(screen.getByText('Rp 13.400.000')).toBeTruthy();
    });
  });

  it('auto-saves editable neraca entries with optimistic version checking', async () => {
    vi.useFakeTimers();

    upsertEntryWithVersionMock.mockResolvedValue({
      ok: true,
      entry: {
        ...ENTRIES[0],
        amount: 6000000,
        version: 2,
      },
    });

    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    const depositoInput = screen.getByLabelText('Deposito');
    fireEvent.change(depositoInput, { target: { value: '6000000' } });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(650);
    });

    expect(upsertEntryWithVersionMock).toHaveBeenCalledWith({
      id: 'entry-deposito',
      amount: 6000000,
      expectedVersion: 1,
    });
  });

  it('creates a new wallet from + Tambah dompet sheet', async () => {
    createWalletMock.mockResolvedValue({
      ok: true,
      wallet: {
        id: 'wallet-gopay',
        householdId: 'hh-1',
        name: 'GoPay',
        type: 'ewallet',
        balance: 250000,
        version: 1,
        updatedAt: '2026-12-11T08:10:00Z',
      },
    });

    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: '+ Dompet' }));
    fireEvent.click(screen.getByRole('button', { name: 'E-Wallet' }));
    fireEvent.change(screen.getByLabelText('Nama dompet'), {
      target: { value: 'GoPay' },
    });
    fireEvent.change(screen.getByLabelText('Saldo awal saat ini'), {
      target: { value: '250000' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Dompet' }));

    await waitFor(() => {
      expect(createWalletMock).toHaveBeenCalledWith({
        name: 'GoPay',
        type: 'ewallet',
        initialBalance: 250000,
      });
    });

    await waitFor(() => {
      expect(screen.getByText('Rp 13.750.000')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    expect(screen.getByText('GoPay')).toBeTruthy();
  });

  it('queues and saves reverted original amount when user reverts mid-flight during an active save', async () => {
    let resolveFirstSave!: (value: unknown) => void;
    const firstSavePromise = new Promise((resolve) => {
      resolveFirstSave = resolve;
    });

    upsertEntryWithVersionMock
      .mockReturnValueOnce(firstSavePromise)
      .mockResolvedValueOnce({
        ok: true,
        entry: {
          ...ENTRIES[0],
          amount: 5000000,
          version: 3,
        },
      });

    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    const depositoInput = screen.getByLabelText(
      'Deposito',
    ) as HTMLInputElement;

    // 1. Change 5.000.000 -> 7.000.000 and blur (in-flight at version 1)
    fireEvent.change(depositoInput, { target: { value: '7000000' } });
    fireEvent.blur(depositoInput);

    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);

    // 2. While save #1 is in-flight, revert back to pre-flight 5.000.000
    fireEvent.change(depositoInput, { target: { value: '5000000' } });
    fireEvent.blur(depositoInput);
    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);

    // 3. Resolve save #1 with version 2 -> queued revert to 5.000.000 must run with expectedVersion: 2
    await act(async () => {
      resolveFirstSave({
        ok: true,
        entry: {
          ...ENTRIES[0],
          amount: 7000000,
          version: 2,
        },
      });
    });

    await waitFor(() => {
      expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(2);
    });
    expect(upsertEntryWithVersionMock).toHaveBeenNthCalledWith(2, {
      id: 'entry-deposito',
      amount: 5000000,
      expectedVersion: 2,
    });
  });

  it('syncs post-rollback latestWallet version in AdjustBalanceSheet so immediate retry succeeds', async () => {
    adjustWalletBalanceMock
      .mockResolvedValueOnce({
        ok: false,
        latestWallet: {
          ...WALLETS[1],
          balance: 500000,
          version: 4,
        },
        error: 'Gagal menyimpan catatan penyesuaian saldo.',
      })
      .mockResolvedValueOnce({
        ok: true,
        delta: -100000,
        wallet: {
          ...WALLETS[1],
          balance: 400000,
          version: 5,
        },
      });

    render(
      <NeracaView
        householdName="Keluarga Raharjo"
        snapshotId="snap-1"
        year={2026}
        month={12}
        isActiveMonth={true}
        initialCategories={CATEGORIES}
        initialEntries={ENTRIES}
        initialWallets={WALLETS}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /aset lancar/i }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Sesuaikan saldo Kas Tunai' }),
    );

    fireEvent.change(screen.getByLabelText('Saldo aktual saat ini'), {
      target: { value: '400000' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Simpan Penyesuaian' }),
    );

    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(adjustWalletBalanceMock).toHaveBeenNthCalledWith(1, {
      walletId: 'wallet-cash',
      actualBalance: 400000,
      expectedVersion: 2,
    });

    // Immediate retry must send post-rollback version 4 (not stale version 2)
    fireEvent.click(
      screen.getByRole('button', { name: 'Simpan Penyesuaian' }),
    );

    await waitFor(() => {
      expect(adjustWalletBalanceMock).toHaveBeenNthCalledWith(2, {
        walletId: 'wallet-cash',
        actualBalance: 400000,
        expectedVersion: 4,
      });
    });
  });
});
