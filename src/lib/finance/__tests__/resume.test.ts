import { describe, expect, it } from 'vitest';
import { calculateRatios } from '../ratios';
import { calculateResume, toRatioInput } from '../resume';
import { DEFAULT_CATEGORIES } from '../seed-categories';
import type { CashflowEntry, NeracaSummary } from '../types';

const sampleNeraca: NeracaSummary = {
  assetLiquid: 50_000_000,
  assetInvest: 150_000_000,
  assetNonLiquid: 300_000_000,
  debtShort: 10_000_000,
  debtLong: 90_000_000,
};

describe('calculateResume', () => {
  it('excludes Premi Asuransi from pure savings while including it in monthly expenses', () => {
    const entries: CashflowEntry[] = [
      { name: 'Gaji Suami', bucket: 'income', amount: 12_000_000 },
      { name: 'Gaji Istri', bucket: 'income', amount: 8_000_000 },
      { name: 'Tabungan Regular', bucket: 'savings', amount: 2_000_000 },
      { name: 'Reksadana', bucket: 'savings', amount: 1_000_000 },
      { name: 'Asuransi Jiwa', bucket: 'insurance', amount: 1_000_000 },
      { name: 'Makan Keluarga', bucket: 'household', amount: 6_000_000 },
      { name: 'Uang Sekolah', bucket: 'household', amount: 2_000_000 },
      { name: 'Sedekah', bucket: 'social', amount: 1_000_000 },
      { name: 'Ngopi', bucket: 'lifestyle', amount: 1_500_000 },
      { name: 'KPR Rumah', bucket: 'debt_installment', amount: 3_500_000, isMortgage: true },
      { name: 'Cicilan Motor', bucket: 'debt_installment', amount: 1_000_000, isMortgage: false },
    ];

    const result = calculateResume(entries, sampleNeraca);

    expect(result.cashflow.totalIncome).toBe(20_000_000);
    // Pure savings = 2M + 1M = 3M (Premi Asuransi 1M is NOT included)
    expect(result.cashflow.totalSavings).toBe(3_000_000);
    expect(result.cashflow.totalInsurance).toBe(1_000_000);
    expect(result.cashflow.totalHousehold).toBe(8_000_000);
    expect(result.cashflow.totalSocial).toBe(1_000_000);
    expect(result.cashflow.totalLifestyle).toBe(1_500_000);
    expect(result.cashflow.totalDebtInstallment).toBe(4_500_000);
    expect(result.cashflow.mortgageInstallment).toBe(3_500_000);
    expect(result.cashflow.nonMortgageInstallment).toBe(1_000_000);

    // Monthly expenses excl savings = insurance(1M) + household(8M) + social(1M) + lifestyle(1.5M) + debt(4.5M) = 16M
    expect(result.cashflow.monthlyExpenseExclSavings).toBe(16_000_000);
    // Total outflow = savings(3M) + expenses(16M) = 19M
    expect(result.cashflow.totalOutflow).toBe(19_000_000);
    expect(result.cashflow.remainingCashflow).toBe(1_000_000);

    const savingsBucket = result.buckets.find((b) => b.key === 'savings');
    // 3M / 20M = 15% (NOT 4M / 20M = 20%)
    expect(savingsBucket?.amount).toBe(3_000_000);
    expect(savingsBucket?.percentage).toBeCloseTo(15, 4);
    expect(savingsBucket?.status).toBe('aman');
  });

  it('ignores deleted entries and annual cashflow entries in monthly resume', () => {
    const entries: CashflowEntry[] = [
      { name: 'Gaji', bucket: 'income', amount: 10_000_000, section: 'cashflow_monthly' },
      { name: 'THR', bucket: 'income', amount: 10_000_000, section: 'cashflow_annual' },
      { name: 'Liburan', bucket: 'lifestyle', amount: 5_000_000, section: 'cashflow_annual' },
      { name: 'Dihapus', bucket: 'household', amount: 3_000_000, isDeleted: true },
      { name: 'Tabungan', bucket: 'savings', amount: 1_000_000 },
    ];

    const result = calculateResume(entries, sampleNeraca);

    expect(result.cashflow.totalIncome).toBe(10_000_000);
    expect(result.cashflow.totalHousehold).toBe(0);
    expect(result.cashflow.totalLifestyle).toBe(0);
    expect(result.cashflow.totalSavings).toBe(1_000_000);
  });

  it('evaluates all 5 resume benchmarks accurately', () => {
    // Exact boundary values: savings 10%, household 45%, debt 30%, lifestyle 10%, social 5%
    const exactEntries: CashflowEntry[] = [
      { bucket: 'income', amount: 10_000_000 },
      { bucket: 'savings', amount: 1_000_000 },
      { bucket: 'household', amount: 4_500_000 },
      { bucket: 'debt_installment', amount: 3_000_000 },
      { bucket: 'lifestyle', amount: 1_000_000 },
      { bucket: 'social', amount: 500_000 },
    ];

    const exact = calculateResume(exactEntries, sampleNeraca);
    expect(exact.buckets).toHaveLength(5);
    expect(exact.buckets.every((b) => b.status === 'aman')).toBe(true);

    // Violate all 5 benchmarks
    const violatedEntries: CashflowEntry[] = [
      { bucket: 'income', amount: 10_000_000 },
      { bucket: 'savings', amount: 900_000 }, // 9% < 10%
      { bucket: 'household', amount: 4_600_000 }, // 46% > 45%
      { bucket: 'debt_installment', amount: 3_100_000 }, // 31% > 30%
      { bucket: 'lifestyle', amount: 1_100_000 }, // 11% > 10%
      { bucket: 'social', amount: 400_000 }, // 4% < 5%
    ];

    const violated = calculateResume(violatedEntries, sampleNeraca);
    expect(violated.buckets.every((b) => b.status === 'kurang')).toBe(true);
  });

  it('handles zero monthly income without NaN or Infinity', () => {
    const entries: CashflowEntry[] = [
      { bucket: 'household', amount: 2_000_000 },
    ];

    const result = calculateResume(entries, sampleNeraca);

    expect(result.cashflow.totalIncome).toBe(0);
    expect(result.cashflow.remainingCashflow).toBe(-2_000_000);
    for (const bucket of result.buckets) {
      expect(bucket.percentage).toBeNull();
      expect(bucket.status).toBe('uncomputable');
      expect(bucket.displayPercentage).toBe('belum bisa dihitung');
    }
  });

  it('computes neraca totals, net worth, and asset/debt breakdown percentages', () => {
    const result = calculateResume([], sampleNeraca);

    expect(result.neraca.totalAssets).toBe(500_000_000);
    expect(result.neraca.totalDebt).toBe(100_000_000);
    expect(result.neraca.netWorth).toBe(400_000_000);
    expect(result.neraca.assetLiquidShare).toBeCloseTo(10, 4);
    expect(result.neraca.assetInvestShare).toBeCloseTo(30, 4);
    expect(result.neraca.assetNonLiquidShare).toBeCloseTo(60, 4);
    expect(result.neraca.debtShortShare).toBeCloseTo(10, 4);
    expect(result.neraca.debtLongShare).toBeCloseTo(90, 4);

    const emptyNeraca = calculateResume([], {
      assetLiquid: 0,
      assetInvest: 0,
      assetNonLiquid: 0,
      debtShort: 0,
      debtLong: 0,
    });
    expect(emptyNeraca.neraca.assetLiquidShare).toBeNull();
    expect(emptyNeraca.neraca.debtShortShare).toBeNull();
  });

  it('converts resume output to FinancialRatioInput preserving pure savings and mortgage splits', () => {
    const entries: CashflowEntry[] = [
      { bucket: 'income', amount: 20_000_000 },
      { bucket: 'savings', amount: 3_000_000 },
      { bucket: 'insurance', amount: 1_000_000 },
      { bucket: 'household', amount: 6_000_000 },
      { bucket: 'debt_installment', amount: 3_000_000, isMortgage: true },
      { bucket: 'debt_installment', amount: 1_000_000, isMortgage: false },
    ];
    const resume = calculateResume(entries, sampleNeraca);
    const ratioInput = toRatioInput(resume);
    const checkUp = calculateRatios(ratioInput);

    expect(ratioInput.pureSavingsMonthly).toBe(3_000_000);
    expect(ratioInput.monthlyExpensesExclSavings).toBe(11_000_000);
    expect(ratioInput.monthlyMortgageInstallment).toBe(3_000_000);
    expect(checkUp.scoreDenominator).toBe(8);
  });
});

describe('DEFAULT_CATEGORIES', () => {
  it('contains all 8 monthly cashflow groups, 2 annual groups, and 5 neraca groups', () => {
    const monthly = DEFAULT_CATEGORIES.filter((c) => c.section === 'cashflow_monthly');
    const annual = DEFAULT_CATEGORIES.filter((c) => c.section === 'cashflow_annual');
    const neraca = DEFAULT_CATEGORIES.filter((c) => c.section === 'neraca');

    expect(monthly).toHaveLength(8);
    expect(annual).toHaveLength(2);
    expect(neraca).toHaveLength(5);

    const byKey = Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.groupKey, c]));
    expect(byKey.savings.resumeBucket).toBe('savings');
    expect(byKey.insurance.resumeBucket).toBe('insurance');
    expect(byKey.children_pets.resumeBucket).toBe('household');

    const kprItem = byKey.debt_installment.defaultItems.find(
      (item) => item.name === 'Rumah/Apartemen',
    );
    expect(kprItem?.isMortgage).toBe(true);

    const dompetItem = byKey.asset_liquid.defaultItems.find((item) => item.name === 'Dompet');
    expect(dompetItem).toBeDefined();
  });
});
