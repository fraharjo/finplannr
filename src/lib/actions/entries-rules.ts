import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';
import type { ResumeBucket } from '@/lib/finance/types';

export type CashflowPeriod = 'monthly' | 'annual';
export type CashflowSection = 'cashflow_monthly' | 'cashflow_annual';

export interface CashflowCategoryDTO {
  id: string;
  section: CashflowSection;
  groupKey: string;
  groupLabel: string;
  resumeBucket: ResumeBucket;
  isDefault: boolean;
  isHidden: boolean;
  sortOrder: number;
}

export interface CashflowEntryDTO {
  id: string;
  snapshotId: string | null;
  year: number | null;
  householdId: string;
  categoryId: string;
  name: string;
  amount: number;
  isMortgage: boolean;
  isOneTime?: boolean;
  isDeleted: boolean;
  deletedBy: string | null;
  deletedAt: string | null;
  version: number;
  updatedAt: string;
}

export interface QuickSuggestionItem {
  name: string;
  isMortgage: boolean;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

/**
 * Collapses internal whitespace and normalizes casing for duplicate entry comparison.
 */
export function normalizeEntryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('id-ID');
}

/**
 * Trims and collapses repeated spaces for persisted entry names.
 */
export function cleanEntryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

const ONE_TIME_ENTRY_NAMES = new Set(['bonus', 'thr']);

/**
 * Returns true if an entry name represents a non-routine ("Sekali") item by default.
 */
export function isOneTimeEntryName(name: string): boolean {
  return ONE_TIME_ENTRY_NAMES.has(normalizeEntryName(name));
}

/**
 * Checks whether an active (non-deleted) entry with the same normalized name already exists.
 */
export function hasDuplicateActiveEntryName(
  entries: ReadonlyArray<{ id: string; name: string; isDeleted?: boolean }>,
  candidateName: string,
  excludeEntryId?: string,
): boolean {
  const target = normalizeEntryName(candidateName);
  if (!target) {
    return false;
  }

  return entries.some((entry) => {
    if (entry.isDeleted) {
      return false;
    }
    if (excludeEntryId && entry.id === excludeEntryId) {
      return false;
    }
    return normalizeEntryName(entry.name) === target;
  });
}

/**
 * Returns true if the group supports the "Cicilan rumah / KPR" mortgage toggle.
 */
export function isMortgageCapableGroup(
  groupKey: string,
  resumeBucket?: string,
): boolean {
  return (
    groupKey === 'debt_installment' ||
    groupKey === 'cicilan' ||
    resumeBucket === 'debt_installment'
  );
}

/**
 * Returns default quick-suggestion chips for a cashflow category, excluding names
 * already active in the current scope.
 */
export function getQuickSuggestionsForCategory(
  groupKey: string,
  activeEntryNames: ReadonlyArray<string>,
): QuickSuggestionItem[] {
  const category = DEFAULT_CATEGORIES.find((cat) => cat.groupKey === groupKey);
  if (!category) {
    return [];
  }

  const existingSet = new Set(activeEntryNames.map(normalizeEntryName));
  return category.defaultItems
    .filter((item) => !existingSet.has(normalizeEntryName(item.name)))
    .map((item) => ({
      name: item.name,
      isMortgage: Boolean(item.isMortgage),
    }));
}

/**
 * Computes current year and month in Asia/Jakarta timezone.
 */
export function getJakartaYearMonth(now: Date = new Date()): {
  year: number;
  month: number;
} {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(now);

  const yearPart = parts.find((p) => p.type === 'year')?.value;
  const monthPart = parts.find((p) => p.type === 'month')?.value;

  const year = yearPart ? Number.parseInt(yearPart, 10) : now.getUTCFullYear();
  const month = monthPart ? Number.parseInt(monthPart, 10) : now.getUTCMonth() + 1;

  return {
    year: Number.isFinite(year) ? year : 2026,
    month: Number.isFinite(month) && month >= 1 && month <= 12 ? month : 1,
  };
}

/**
 * Safely parses and clamps URL year/month query params within valid DB check ranges.
 */
export function clampPeriodParams(
  rawYear: string | string[] | undefined,
  rawMonth: string | string[] | undefined,
  fallback: { year: number; month: number },
): { year: number; month: number } {
  const yearStr = Array.isArray(rawYear) ? rawYear[0] : rawYear;
  const monthStr = Array.isArray(rawMonth) ? rawMonth[0] : rawMonth;

  const parsedYear = yearStr ? Number.parseInt(yearStr, 10) : Number.NaN;
  const parsedMonth = monthStr ? Number.parseInt(monthStr, 10) : Number.NaN;

  const year =
    Number.isFinite(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : fallback.year;
  const month =
    Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12
      ? parsedMonth
      : fallback.month;

  return { year, month };
}

export function formatIndonesianMonthYear(year: number, month: number): string {
  const monthName = INDONESIAN_MONTHS[month - 1] ?? INDONESIAN_MONTHS[0];
  return `${monthName} ${year}`;
}

export function getIndonesianMonthName(month: number): string {
  return INDONESIAN_MONTHS[month - 1] ?? INDONESIAN_MONTHS[0];
}

/**
 * Builds a `?year=...&month=...` query string when year/month params were
 * explicitly provided or differ from the default Jakarta period.
 */
export function buildPeriodQuery(
  rawYear: string | string[] | undefined,
  rawMonth: string | string[] | undefined,
  resolved: { year: number; month: number },
  fallback: { year: number; month: number },
): string {
  const hasExplicitParam = rawYear !== undefined || rawMonth !== undefined;
  const isNonDefault =
    resolved.year !== fallback.year || resolved.month !== fallback.month;

  if (!hasExplicitParam && !isNonDefault) {
    return '';
  }

  return `?year=${resolved.year}&month=${resolved.month}`;
}
