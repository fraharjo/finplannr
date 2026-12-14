export interface RecurringBillDTO {
  id: string;
  householdId: string;
  title: string;
  kind: 'expense' | 'income';
  amount: number;
  dueDay: number;
  walletId: string | null;
  entryId: string | null;
  totalInstallments: number | null;
  paidInstallments: number;
  lastPaidPeriod: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type BillDueStatus =
  | 'completed'
  | 'paid'
  | 'overdue'
  | 'due_soon'
  | 'upcoming';

export function getCurrentJakartaPeriod(now: Date = new Date()): {
  year: number;
  month: number;
  day: number;
  periodKey: string;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number.parseInt(
    parts.find((p) => p.type === 'year')?.value ?? '2026',
    10,
  );
  const month = Number.parseInt(
    parts.find((p) => p.type === 'month')?.value ?? '1',
    10,
  );
  const day = Number.parseInt(
    parts.find((p) => p.type === 'day')?.value ?? '1',
    10,
  );

  return {
    year,
    month,
    day,
    periodKey: `${year}-${String(month).padStart(2, '0')}`,
  };
}

export function getBillDueStatus(
  bill: Pick<
    RecurringBillDTO,
    'dueDay' | 'lastPaidPeriod' | 'totalInstallments' | 'paidInstallments'
  >,
  periodKey: string,
  dayOfMonth: number,
): BillDueStatus {
  if (
    bill.totalInstallments !== null &&
    bill.paidInstallments >= bill.totalInstallments
  ) {
    return 'completed';
  }
  if (bill.lastPaidPeriod === periodKey) {
    return 'paid';
  }
  if (dayOfMonth > bill.dueDay) {
    return 'overdue';
  }
  if (bill.dueDay - dayOfMonth <= 3) {
    return 'due_soon';
  }
  return 'upcoming';
}

export function validateRecurringBillFields(input: {
  title?: unknown;
  kind?: unknown;
  amount?: unknown;
  dueDay?: unknown;
  totalInstallments?: unknown;
  paidInstallments?: unknown;
}):
  | {
      ok: true;
      data: {
        title: string;
        kind: 'expense' | 'income';
        amount: number;
        dueDay: number;
        totalInstallments: number | null;
        paidInstallments: number;
      };
    }
  | { ok: false; message: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 1 || title.length > 80) {
    return {
      ok: false,
      message: 'Nama tagihan atau cicilan wajib diisi (maksimal 80 karakter).',
    };
  }

  const kind = input.kind === 'income' ? 'income' : 'expense';
  const amount =
    typeof input.amount === 'number' ? Math.round(input.amount) : Number.NaN;
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, message: 'Nominal harus lebih dari Rp 0.' };
  }

  const dueDay =
    typeof input.dueDay === 'number' ? Math.round(input.dueDay) : Number.NaN;
  if (!Number.isFinite(dueDay) || dueDay < 1 || dueDay > 31) {
    return { ok: false, message: 'Tanggal jatuh tempo harus antara 1 dan 31.' };
  }

  let totalInstallments: number | null = null;
  if (
    input.totalInstallments !== null &&
    input.totalInstallments !== undefined &&
    input.totalInstallments !== ''
  ) {
    const parsed =
      typeof input.totalInstallments === 'number'
        ? Math.round(input.totalInstallments)
        : Number.NaN;
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 600) {
      return {
        ok: false,
        message: 'Total tenor cicilan harus antara 1 sampai 600 bulan.',
      };
    }
    totalInstallments = parsed;
  }

  const paidInstallments =
    input.paidInstallments === undefined || input.paidInstallments === null
      ? 0
      : typeof input.paidInstallments === 'number'
        ? Math.round(input.paidInstallments)
        : Number.NaN;
  if (!Number.isFinite(paidInstallments) || paidInstallments < 0) {
    return {
      ok: false,
      message: 'Jumlah cicilan terbayar tidak boleh negatif.',
    };
  }

  return {
    ok: true,
    data: {
      title,
      kind,
      amount,
      dueDay,
      totalInstallments,
      paidInstallments,
    },
  };
}

export function isMissingRecurringTableError(error: {
  code?: string | null;
  message?: string | null;
} | null): boolean {
  if (!error) return false;
  if (error.code === '42P01' || error.code === 'PGRST205') return true;
  const msg = (error.message ?? '').toLowerCase();
  return (
    msg.includes('recurring_bills') &&
    (msg.includes('does not exist') || msg.includes('schema cache'))
  );
}
