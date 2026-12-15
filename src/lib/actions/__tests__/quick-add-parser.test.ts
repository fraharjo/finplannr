import { describe, expect, it } from 'vitest';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '../entries-rules';
import { parseQuickTransactionInput } from '../quick-add-parser';
import type { WalletDTO } from '../wallets-rules';

const MOCK_WALLETS: WalletDTO[] = [
  {
    id: 'w-bca',
    householdId: 'h1',
    name: 'BCA',
    type: 'bank',
    balance: 5_000_000,
    version: 1,
    updatedAt: '',
  },
  {
    id: 'w-gopay',
    householdId: 'h1',
    name: 'Gopay',
    type: 'ewallet',
    balance: 300_000,
    version: 1,
    updatedAt: '',
  },
  {
    id: 'w-cash',
    householdId: 'h1',
    name: 'Dompet Tunai',
    type: 'cash',
    balance: 200_000,
    version: 1,
    updatedAt: '',
  },
];

const MOCK_CATEGORIES: CashflowCategoryDTO[] = [
  {
    id: 'cat-income',
    section: 'cashflow_monthly',
    groupKey: 'penghasilan',
    groupLabel: 'Penghasilan',
    resumeBucket: 'income',
    sortOrder: 1,
    isDefault: true,
    isHidden: false,
  },
  {
    id: 'cat-pokok',
    section: 'cashflow_monthly',
    groupKey: 'kebutuhan_pokok',
    groupLabel: 'Kebutuhan Pokok',
    resumeBucket: 'household',
    sortOrder: 2,
    isDefault: true,
    isHidden: false,
  },
];

const MOCK_ENTRIES: CashflowEntryDTO[] = [
  {
    id: 'e-gaji',
    snapshotId: 's1',
    year: null,
    householdId: 'h1',
    categoryId: 'cat-income',
    name: 'Gaji Utama',
    amount: 10_000_000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '',
  },
  {
    id: 'e-makan',
    snapshotId: 's1',
    year: null,
    householdId: 'h1',
    categoryId: 'cat-pokok',
    name: 'Makan & Belanja Dapur',
    amount: 3_000_000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '',
  },
  {
    id: 'e-transport',
    snapshotId: 's1',
    year: null,
    householdId: 'h1',
    categoryId: 'cat-pokok',
    name: 'Transportasi',
    amount: 1_000_000,
    isMortgage: false,
    isDeleted: false,
    deletedBy: null,
    deletedAt: null,
    version: 1,
    updatedAt: '',
  },
];

describe('parseQuickTransactionInput', () => {
  it('parses expense with rb shorthand, bank wallet, and semantic category', () => {
    const res = parseQuickTransactionInput(
      'beli kopi 35rb pakai BCA',
      MOCK_WALLETS,
      MOCK_CATEGORIES,
      MOCK_ENTRIES,
    );

    expect(res.kind).toBe('expense');
    expect(res.amount).toBe(35_000);
    expect(res.paymentMethod).toBe('debit');
    expect(res.walletId).toBe('w-bca');
    expect(res.entryId).toBe('e-makan');
    expect(res.note).toBe('Beli kopi');
  });

  it('parses income with jt shorthand and matches Gaji Utama', () => {
    const res = parseQuickTransactionInput(
      'gajian 10,5jt masuk BCA',
      MOCK_WALLETS,
      MOCK_CATEGORIES,
      MOCK_ENTRIES,
    );

    expect(res.kind).toBe('income');
    expect(res.amount).toBe(10_500_000);
    expect(res.walletId).toBe('w-bca');
    expect(res.entryId).toBe('e-gaji');
    expect(res.note).toBe('Gajian');
  });

  it('parses qris ewallet expense with dotted rupiah format', () => {
    const res = parseQuickTransactionInput(
      'naik gojek 24.000 qris Gopay',
      MOCK_WALLETS,
      MOCK_CATEGORIES,
      MOCK_ENTRIES,
    );

    expect(res.kind).toBe('expense');
    expect(res.amount).toBe(24_000);
    expect(res.paymentMethod).toBe('qris');
    expect(res.walletId).toBe('w-gopay');
    expect(res.entryId).toBe('e-transport');
    expect(res.note).toBe('Naik gojek');
  });

  it('parses credit card expense without requiring a wallet', () => {
    const res = parseQuickTransactionInput(
      'belanja supermarket 450k cc',
      MOCK_WALLETS,
      MOCK_CATEGORIES,
      MOCK_ENTRIES,
    );

    expect(res.kind).toBe('expense');
    expect(res.amount).toBe(450_000);
    expect(res.paymentMethod).toBe('credit_card');
    expect(res.walletId).toBeNull();
    expect(res.entryId).toBe('e-makan');
  });

  it('matches kitchen grocery keywords like sayur to Makan & Belanja Dapur', () => {
    const res = parseQuickTransactionInput(
      'Beli Sayur 10000',
      MOCK_WALLETS,
      MOCK_CATEGORIES,
      MOCK_ENTRIES,
    );

    expect(res.kind).toBe('expense');
    expect(res.amount).toBe(10_000);
    expect(res.entryId).toBe('e-makan');
  });
});
