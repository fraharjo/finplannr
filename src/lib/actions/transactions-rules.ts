export type TransactionKind =
  | 'income'
  | 'expense'
  | 'transfer'
  | 'cc_payment'
  | 'adjustment';

export type PaymentMethod =
  | 'cash'
  | 'debit'
  | 'qris'
  | 'credit_card'
  | 'bank_transfer';

export type TransactionFormMode = 'manual' | 'tarik-tunai' | 'bayar-cc';

export interface TransactionDTO {
  id: string;
  householdId: string;
  snapshotId: string | null;
  walletId: string | null;
  targetWalletId: string | null;
  targetEntryId: string | null;
  entryId: string | null;
  kind: TransactionKind;
  paymentMethod: PaymentMethod | null;
  merchantOrNote: string | null;
  amount: number;
  adminFee: number;
  txDate: string;
  createdBy: string | null;
  createdAt: string;
}

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Formats the current date (or supplied Date) as YYYY-MM-DD in Asia/Jakarta.
 */
export function getJakartaDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';

  return `${year}-${month}-${day}`;
}

/**
 * Parses YYYY-MM-DD and checks calendar validity within supported snapshot years.
 */
export function parseYearMonthFromDate(
  dateStr: string,
): { year: number; month: number } | null {
  if (!DATE_REGEX.test(dateStr)) {
    return null;
  }

  const [yearStr, monthStr, dayStr] = dateStr.split('-');
  const year = Number.parseInt(yearStr, 10);
  const month = Number.parseInt(monthStr, 10);
  const day = Number.parseInt(dayStr, 10);

  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month };
}

export function isValidTransactionDate(dateStr: string): boolean {
  return parseYearMonthFromDate(dateStr) !== null;
}

export function normalizeTransactionMode(
  rawMode: string | string[] | undefined,
): TransactionFormMode {
  const val = Array.isArray(rawMode) ? rawMode[0] : rawMode;
  if (val === 'tarik-tunai' || val === 'bayar-cc') {
    return val;
  }
  return 'manual';
}

export function cleanOptionalNote(note: string | null | undefined): string | null {
  if (!note) {
    return null;
  }
  const cleaned = note.trim().replace(/\s+/g, ' ');
  return cleaned.length > 0 ? cleaned.slice(0, 160) : null;
}
