import { formatRupiah } from '@/lib/format/rupiah';
import type { EvaluationStatus } from '@/lib/finance/types';

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const;

const percentFormat = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

export function formatSignedRupiah(amount: number): string {
  if (amount < 0) {
    return `-Rp ${formatRupiah(Math.abs(amount))}`;
  }
  return `Rp ${formatRupiah(amount)}`;
}

export function formatPercentShare(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '0%';
  }
  return `${percentFormat.format(value)}%`;
}

export function formatShortIndonesianDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) {
    return isoDate;
  }
  const year = parts[0];
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const day = Number.parseInt(parts[2], 10);
  const monthLabel = SHORT_MONTHS[monthIdx];
  if (!monthLabel || !Number.isFinite(day)) {
    return isoDate;
  }
  return `${day} ${monthLabel} ${year}`;
}

export function getStatusPillClasses(status: EvaluationStatus): string {
  if (status === 'aman') {
    return 'bg-[#ECFDF5] text-[#065F46]';
  }
  if (status === 'kurang') {
    return 'bg-[#FEF3C7] text-[#92400E]';
  }
  return 'border border-border bg-canvas text-text-secondary';
}
