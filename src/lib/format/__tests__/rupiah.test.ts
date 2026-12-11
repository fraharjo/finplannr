import { describe, expect, it } from 'vitest';
import { formatRupiah, parseRupiahInput } from '../rupiah';

describe('formatRupiah', () => {
  it('formats positive integers with Indonesian dot thousand separators', () => {
    expect(formatRupiah(12000000)).toBe('12.000.000');
    expect(formatRupiah(1500)).toBe('1.500');
    expect(formatRupiah(500)).toBe('500');
  });

  it('formats negative integers with a leading minus sign', () => {
    expect(formatRupiah(-150000)).toBe('-150.000');
  });

  it('formats zero and normalizes -0 or non-finite values to 0', () => {
    expect(formatRupiah(0)).toBe('0');
    expect(formatRupiah(-0)).toBe('0');
    expect(formatRupiah(Number.NaN)).toBe('0');
    expect(formatRupiah(Number.POSITIVE_INFINITY)).toBe('0');
  });

  it('rounds fractional Rupiah amounts to nearest integer', () => {
    expect(formatRupiah(1234.6)).toBe('1.235');
  });
});

describe('parseRupiahInput', () => {
  it('parses dot-separated Rupiah strings into integers', () => {
    expect(parseRupiahInput('12.000.000')).toBe(12000000);
    expect(parseRupiahInput('150000')).toBe(150000);
    expect(parseRupiahInput('Rp 2.500.000')).toBe(2500000);
  });

  it('returns 0 for non-numeric or empty input', () => {
    expect(parseRupiahInput('abc')).toBe(0);
    expect(parseRupiahInput('')).toBe(0);
    expect(parseRupiahInput('   ')).toBe(0);
  });
});
