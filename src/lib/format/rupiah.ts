const idNumberFormat = new Intl.NumberFormat('id-ID');

/**
 * Formats an integer Rupiah amount with Indonesian dot thousand separators
 * (e.g. 12000000 -> "12.000.000", -150000 -> "-150.000").
 */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) {
    return '0';
  }

  const rounded = Math.round(amount);
  if (rounded === 0) {
    return '0';
  }

  const absFormatted = idNumberFormat.format(Math.abs(rounded));
  return rounded < 0 ? `-${absFormatted}` : absFormatted;
}

/**
 * Parses a formatted or raw Rupiah input string into a non-negative integer
 * (e.g. "12.000.000" -> 12000000, "abc" -> 0).
 */
export function parseRupiahInput(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  if (!digits) {
    return 0;
  }

  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) ? parsed : 0;
}
