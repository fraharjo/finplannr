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
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';

const {
  pushMock,
  upsertEntryWithVersionMock,
  softDeleteEntryMock,
  restoreEntryMock,
  toggleHideCategoryMock,
} = vi.hoisted(() => ({
  pushMock: vi.fn(),
  upsertEntryWithVersionMock: vi.fn(),
  softDeleteEntryMock: vi.fn(),
  restoreEntryMock: vi.fn(),
  toggleHideCategoryMock: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/cashflow',
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock('@/lib/actions/entries', () => ({
  upsertEntryWithVersion: upsertEntryWithVersionMock,
  softDeleteEntry: softDeleteEntryMock,
  restoreEntry: restoreEntryMock,
  toggleHideCategory: toggleHideCategoryMock,
}));

import { CashflowView } from '../CashflowView';

const CATEGORIES: CashflowCategoryDTO[] = [
  {
    id: 'cat-income',
    section: 'cashflow_monthly',
    groupKey: 'income',
    groupLabel: 'Penghasilan',
    resumeBucket: 'income',
    isDefault: true,
    isHidden: false,
    sortOrder: 1,
  },
  {
    id: 'cat-debt',
    section: 'cashflow_monthly',
    groupKey: 'debt_installment',
    groupLabel: 'Cicilan / Angsuran',
    resumeBucket: 'debt_installment',
    isDefault: true,
    isHidden: false,
    sortOrder: 8,
  },
  {
    id: 'cat-annual-income',
    section: 'cashflow_annual',
    groupKey: 'annual_income',
    groupLabel: 'Penghasilan Tahunan',
    resumeBucket: 'income',
    isDefault: true,
    isHidden: false,
    sortOrder: 9,
  },
];

const MONTHLY_ENTRIES: CashflowEntryDTO[] = [
  {
    id: 'entry-gaji',
    snapshotId: 'snap-1',
    year: null,
    householdId: 'hh-1',
    categoryId: 'cat-income',
    name: 'Gaji Suami',
    amount: 10000000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
  {
    id: 'entry-kpr',
    snapshotId: 'snap-1',
    year: null,
    householdId: 'hh-1',
    categoryId: 'cat-debt',
    name: 'Rumah/Apartemen',
    amount: 3000000,
    isMortgage: true,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 2,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

const ANNUAL_ENTRIES: CashflowEntryDTO[] = [
  {
    id: 'entry-thr',
    snapshotId: null,
    year: 2026,
    householdId: 'hh-1',
    categoryId: 'cat-annual-income',
    name: 'THR',
    amount: 10000000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '2026-12-11T08:00:00Z',
  },
];

describe('CashflowView & AddEntrySheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('auto-saves on blur and handles optimistic concurrency conflict by reloading latest value', async () => {
    upsertEntryWithVersionMock.mockResolvedValueOnce({
      ok: false,
      conflict: true,
      latest: {
        ...MONTHLY_ENTRIES[0],
        amount: 15000000,
        version: 3,
      },
      error: 'Data telah diubah oleh pasangan Anda. Nilai terbaru dimuat ulang.',
    });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^penghasilan\b/i }));
    const gajiInput = screen.getByLabelText('Gaji Suami') as HTMLInputElement;
    expect(gajiInput.value).toBe('10.000.000');

    fireEvent.change(gajiInput, { target: { value: '12000000' } });
    fireEvent.blur(gajiInput);

    await waitFor(() => {
      expect(upsertEntryWithVersionMock).toHaveBeenCalledWith({
        id: 'entry-gaji',
        amount: 12000000,
        expectedVersion: 1,
      });
    });

    await waitFor(() => {
      expect(gajiInput.value).toBe('15.000.000');
    });
    expect(screen.getAllByRole('alert')[0].textContent).toMatch(/bentrok/i);
  });

  it('switches between Bulanan and Tahunan tabs and supports hide/unhide category', async () => {
    toggleHideCategoryMock.mockResolvedValue({
      ok: true,
      categoryId: 'cat-debt',
      isHidden: true,
    });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    // Hide Cicilan / Angsuran
    const hideBtn = screen.getByRole('button', {
      name: 'Sembunyikan kelompok Cicilan / Angsuran',
    });
    await act(async () => {
      fireEvent.click(hideBtn);
    });

    expect(toggleHideCategoryMock).toHaveBeenCalledWith({
      categoryId: 'cat-debt',
      isHidden: true,
    });
    expect(screen.getByText(/Kelompok tersembunyi \(1\)/)).toBeTruthy();

    // Switch to Tahunan tab
    fireEvent.click(screen.getByRole('tab', { name: 'Tahunan' }));
    expect(screen.getByText('Penghasilan Tahunan')).toBeTruthy();
    expect(screen.getByLabelText('THR')).toBeTruthy();
  });

  it('supports Edit mode soft delete and restores via Undo toast', async () => {
    const deletedEntry: CashflowEntryDTO = {
      ...MONTHLY_ENTRIES[0],
      isDeleted: true,
      deletedBy: 'user-1',
      deletedAt: '2026-12-11T08:30:00Z',
      version: 2,
    };
    const restoredEntry: CashflowEntryDTO = {
      ...MONTHLY_ENTRIES[0],
      isDeleted: false,
      deletedBy: null,
      deletedAt: null,
      version: 3,
    };

    softDeleteEntryMock.mockResolvedValue({ ok: true, entry: deletedEntry });
    restoreEntryMock.mockResolvedValue({ ok: true, entry: restoredEntry });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^penghasilan\b/i }));
    expect(screen.queryByRole('button', { name: 'Hapus pos Gaji Suami' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus pos Gaji Suami' }),
      );
    });

    expect(softDeleteEntryMock).toHaveBeenCalledWith({
      id: 'entry-gaji',
      expectedVersion: 1,
    });

    await waitFor(() => {
      expect(screen.queryByLabelText('Gaji Suami')).toBeNull();
    });
    expect(screen.getByRole('button', { name: 'Urungkan' })).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Urungkan' }));
    });

    expect(restoreEntryMock).toHaveBeenCalledWith({ id: 'entry-gaji' });
    await waitFor(() => {
      expect(screen.getByLabelText('Gaji Suami')).toBeTruthy();
    });
  });

  it('shows "Belum diisi" status when all monthly entries are zero', () => {
    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={[
          { ...MONTHLY_ENTRIES[0], amount: 0 },
          { ...MONTHLY_ENTRIES[1], amount: 0 },
        ]}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    expect(screen.getAllByText('Belum diisi').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText('Surplus')).toBeNull();
  });

  it('shows Cicilan rumah / KPR toggle only for cicilan group in AddEntrySheet and validates duplicates', async () => {
    upsertEntryWithVersionMock.mockResolvedValue({
      ok: true,
      entry: {
        id: 'entry-kpr-2',
        snapshotId: 'snap-1',
        year: null,
        householdId: 'hh-1',
        categoryId: 'cat-debt',
        name: 'KPR Apartemen',
        amount: 2500000,
        isMortgage: true,
        isDeleted: false,
        deletedBy: null,
        deletedAt: null,
        version: 1,
        updatedAt: '2026-12-11T08:40:00Z',
      },
      categoryUnhidden: false,
    });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Tambah Pos' }));

    // Initially income group is selected -> no KPR checkbox
    expect(screen.queryByLabelText(/Cicilan rumah \/ KPR/i)).toBeNull();

    // Try duplicate name in income group
    fireEvent.change(screen.getByLabelText('Nama pos'), {
      target: { value: 'gaji suami' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Pos' }));
    expect(screen.getByRole('alert').textContent).toMatch(/sudah ada/i);

    // Switch Kelompok to Cicilan / Angsuran -> KPR checkbox appears
    fireEvent.change(screen.getByLabelText('Kelompok'), {
      target: { value: 'cat-debt' },
    });
    const kprCheckbox = screen.getByLabelText(/Cicilan rumah \/ KPR/i) as HTMLInputElement;
    expect(kprCheckbox).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Nama pos'), {
      target: { value: 'KPR Apartemen' },
    });
    fireEvent.change(screen.getByLabelText('Nominal (opsional)'), {
      target: { value: '2500000' },
    });
    fireEvent.click(kprCheckbox);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Simpan Pos' }));
    });

    expect(upsertEntryWithVersionMock).toHaveBeenCalledWith({
      categoryId: 'cat-debt',
      section: 'cashflow_monthly',
      snapshotId: 'snap-1',
      year: 2026,
      month: 12,
      name: 'KPR Apartemen',
      amount: 2500000,
      isMortgage: true,
    });

    fireEvent.click(
      screen.getByRole('button', { name: /^cicilan \/ angsuran\b/i }),
    );
    await waitFor(() => {
      expect(screen.getByLabelText('KPR Apartemen')).toBeTruthy();
    });
  });

  it('uses updated version synchronously when queued auto-save runs after an in-flight save resolves', async () => {
    let resolveFirstSave!: (value: unknown) => void;
    const firstSavePromise = new Promise((resolve) => {
      resolveFirstSave = resolve;
    });

    upsertEntryWithVersionMock
      .mockReturnValueOnce(firstSavePromise)
      .mockResolvedValueOnce({
        ok: true,
        entry: {
          ...MONTHLY_ENTRIES[0],
          amount: 14000000,
          version: 3,
        },
      });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^penghasilan\b/i }));
    const gajiInput = screen.getByLabelText('Gaji Suami') as HTMLInputElement;

    // Start first in-flight save for 12.000.000 at version 1
    fireEvent.change(gajiInput, { target: { value: '12000000' } });
    fireEvent.blur(gajiInput);

    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);
    expect(upsertEntryWithVersionMock).toHaveBeenNthCalledWith(1, {
      id: 'entry-gaji',
      amount: 12000000,
      expectedVersion: 1,
    });

    // Queue a second save for 14.000.000 while first save is still in-flight
    fireEvent.change(gajiInput, { target: { value: '14000000' } });
    fireEvent.blur(gajiInput);
    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);

    // Resolve first save -> queued second save should immediately read version 2 synchronously
    await act(async () => {
      resolveFirstSave({
        ok: true,
        entry: {
          ...MONTHLY_ENTRIES[0],
          amount: 12000000,
          version: 2,
        },
      });
    });

    await waitFor(() => {
      expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(2);
    });
    expect(upsertEntryWithVersionMock).toHaveBeenNthCalledWith(2, {
      id: 'entry-gaji',
      amount: 14000000,
      expectedVersion: 2,
    });
  });

  it('waits for in-flight blur auto-save and uses latest version when confirming delete', async () => {
    let resolveInFlightSave!: (value: unknown) => void;
    const inFlightSavePromise = new Promise((resolve) => {
      resolveInFlightSave = resolve;
    });

    upsertEntryWithVersionMock.mockReturnValueOnce(inFlightSavePromise);
    softDeleteEntryMock.mockResolvedValueOnce({
      ok: true,
      entry: {
        ...MONTHLY_ENTRIES[0],
        amount: 12000000,
        isDeleted: true,
        deletedBy: 'user-1',
        deletedAt: '2026-12-11T08:45:00Z',
        version: 3,
      },
    });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^penghasilan\b/i }));
    const gajiInput = screen.getByLabelText('Gaji Suami') as HTMLInputElement;
    fireEvent.change(gajiInput, { target: { value: '12000000' } });
    fireEvent.blur(gajiInput);

    // Enter Edit mode and delete after save completes
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

    // Resolve in-flight save with version 2 -> delete should proceed with expectedVersion: 2
    await act(async () => {
      resolveInFlightSave({
        ok: true,
        entry: {
          ...MONTHLY_ENTRIES[0],
          amount: 12000000,
          version: 2,
        },
      });
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Hapus pos Gaji Suami' }),
      );
    });

    await waitFor(() => {
      expect(softDeleteEntryMock).toHaveBeenCalledWith({
        id: 'entry-gaji',
        expectedVersion: 2,
      });
    });
    await waitFor(() => {
      expect(screen.queryByLabelText('Gaji Suami')).toBeNull();
    });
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
          ...MONTHLY_ENTRIES[0],
          amount: 10000000,
          version: 3,
        },
      });

    render(
      <CashflowView
        householdName="Keluarga Budi"
        snapshotId="snap-1"
        year={2026}
        month={12}
        initialPeriod="monthly"
        initialCategories={CATEGORIES}
        initialMonthlyEntries={MONTHLY_ENTRIES}
        initialAnnualEntries={ANNUAL_ENTRIES}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /^penghasilan\b/i }));
    const gajiInput = screen.getByLabelText('Gaji Suami') as HTMLInputElement;

    // 1. Change 10.000.000 -> 12.000.000 and trigger save #1 (stays in-flight)
    fireEvent.change(gajiInput, { target: { value: '12000000' } });
    fireEvent.blur(gajiInput);

    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);
    expect(upsertEntryWithVersionMock).toHaveBeenNthCalledWith(1, {
      id: 'entry-gaji',
      amount: 12000000,
      expectedVersion: 1,
    });

    // 2. While save #1 is in-flight, user edits to 14.000.000 then reverts back to original 10.000.000
    fireEvent.change(gajiInput, { target: { value: '14000000' } });
    fireEvent.blur(gajiInput);
    fireEvent.change(gajiInput, { target: { value: '10000000' } });
    fireEvent.blur(gajiInput);

    expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(1);

    // 3. Save #1 resolves with amount 12.000.000 and version 2 -> queued revert to 10.000.000 must fire with version 2
    await act(async () => {
      resolveFirstSave({
        ok: true,
        entry: {
          ...MONTHLY_ENTRIES[0],
          amount: 12000000,
          version: 2,
        },
      });
    });

    await waitFor(() => {
      expect(upsertEntryWithVersionMock).toHaveBeenCalledTimes(2);
    });
    expect(upsertEntryWithVersionMock).toHaveBeenNthCalledWith(2, {
      id: 'entry-gaji',
      amount: 10000000,
      expectedVersion: 2,
    });
    expect(gajiInput.value).toBe('10.000.000');
  });
});
