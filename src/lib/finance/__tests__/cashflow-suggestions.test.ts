import { describe, expect, it } from 'vitest';
import {
  classifyHouseholdSubGroup,
  getFrequentChips,
  matchesWordPrefix,
  searchPosSuggestions,
} from '../cashflow-suggestions';

describe('cashflow-suggestions', () => {
  it('requires at least 2 characters before returning search suggestions', () => {
    const res = searchPosSuggestions({
      groupKey: 'debt_installment',
      query: 'R',
      existingNames: [],
    });
    expect(res.suggestions).toEqual([]);
    expect(res.canCreateCustom).toBe(false);
  });

  it('matches word prefixes including abbreviations like KPR and "Ru" in Cicilan', () => {
    expect(matchesWordPrefix('Rumah/Apartemen (KPR)', 'KPR')).toBe(true);
    expect(matchesWordPrefix('Rumah/Apartemen (KPR)', 'Ru')).toBe(true);
    expect(matchesWordPrefix('Renovasi Rumah', 'Ru')).toBe(true);

    const res = searchPosSuggestions({
      groupKey: 'debt_installment',
      query: 'Ru',
      existingNames: [],
    });
    const names = res.suggestions.map((s) => s.name);
    expect(names).toContain('Rumah/Apartemen (KPR)');
    expect(names).toContain('Renovasi Rumah');
  });

  it('excludes already existing pos from suggestions and prevents duplicate custom creation', () => {
    const res = searchPosSuggestions({
      groupKey: 'debt_installment',
      query: 'KTA',
      existingNames: ['KTA'],
    });
    expect(res.suggestions).toEqual([]);
    expect(res.canCreateCustom).toBe(false);
  });

  it('includes historical user-created pos in future search suggestions', () => {
    const res = searchPosSuggestions({
      groupKey: 'lifestyle',
      query: 'Ko',
      existingNames: [],
      historicalNames: ['Kopi Harian'],
    });
    expect(res.suggestions.map((s) => s.name)).toContain('Kopi Harian');
  });

  it('filters frequent chips to exclude existing pos', () => {
    const chips = getFrequentChips('income', ['Bonus']);
    expect(chips.map((c) => c.name)).not.toContain('Bonus');
    expect(chips.map((c) => c.name)).toContain('THR');
  });

  it('classifies household items into Dapur, Tagihan, Transportasi, and Lainnya', () => {
    expect(classifyHouseholdSubGroup('Makan & Belanja Dapur')).toBe('Dapur');
    expect(classifyHouseholdSubGroup('Listrik')).toBe('Tagihan');
    expect(classifyHouseholdSubGroup('Bensin')).toBe('Transportasi');
    expect(classifyHouseholdSubGroup('ART')).toBe('Lainnya');
  });
});
