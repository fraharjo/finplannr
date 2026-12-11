import { describe, expect, it } from 'vitest';
import { calculateRatios } from '../ratios';
import type { FinancialRatioInput } from '../types';

const healthyInput: FinancialRatioInput = {
  monthlyIncome: 20_000_000,
  pureSavingsMonthly: 3_000_000,
  monthlyExpensesExclSavings: 15_000_000,
  monthlyDebtInstallment: 4_000_000,
  monthlyMortgageInstallment: 3_000_000,
  liquidAssets: 120_000_000,
  investmentAssets: 350_000_000,
  nonLiquidAssets: 430_000_000,
  shortTermDebt: 20_000_000,
  longTermDebt: 180_000_000,
};

describe('calculateRatios', () => {
  it('computes all 8 financial check-up ratios accurately for a healthy household', () => {
    const result = calculateRatios(healthyInput);

    expect(result.scoreNumerator).toBe(8);
    expect(result.scoreDenominator).toBe(8);
    expect(result.ratios).toHaveLength(8);

    const byId = Object.fromEntries(result.ratios.map((r) => [r.id, r]));

    expect(byId.liquidity.value).toBeCloseTo(8, 4);
    expect(byId.liquidity.status).toBe('aman');
    expect(byId.liquidity.isExcessLiquidity).toBe(false);

    expect(byId.liquid_to_net_worth.value).toBeCloseTo((120 / 700) * 100, 4);
    expect(byId.liquid_to_net_worth.status).toBe('aman');

    expect(byId.savings.value).toBeCloseTo(15, 4);
    expect(byId.savings.status).toBe('aman');

    expect(byId.debt_to_asset.value).toBeCloseTo((200 / 900) * 100, 4);
    expect(byId.debt_to_asset.status).toBe('aman');

    expect(byId.debt_service.value).toBeCloseTo(20, 4);
    expect(byId.debt_service.status).toBe('aman');

    expect(byId.non_mortgage_debt_service.value).toBeCloseTo(5, 4);
    expect(byId.non_mortgage_debt_service.status).toBe('aman');

    expect(byId.invest_to_net_worth.value).toBeCloseTo(50, 4);
    expect(byId.invest_to_net_worth.status).toBe('aman');

    expect(byId.solvency.value).toBeCloseTo((700 / 900) * 100, 4);
    expect(byId.solvency.status).toBe('aman');
  });

  it('treats exact benchmark boundaries as aman', () => {
    const boundaryInput: FinancialRatioInput = {
      monthlyIncome: 10_000_000,
      pureSavingsMonthly: 1_000_000, // 10% (min 10%)
      monthlyExpensesExclSavings: 10_000_000,
      monthlyDebtInstallment: 3_000_000, // 30% (maks 30%)
      monthlyMortgageInstallment: 1_500_000, // non-KPR = 1.5M = 15% (maks 15%)
      liquidAssets: 60_000_000, // 6x (min 6x), 15% of 400M net worth
      investmentAssets: 200_000_000, // 50% of 400M net worth
      nonLiquidAssets: 355_384_615, // total assets ~615.38M -> debt 215.38M = 35%
      shortTermDebt: 15_384_615,
      longTermDebt: 200_000_000,
    };

    // Adjust so netWorth = 400M exactly, totalAssets = 615.38M:
    // Simpler exact math: totalAssets = 200M, totalDebt = 70M (35%) -> netWorth = 130M (65% >= 50%)
    // Wait: liquid = 60M (6x of 10M), netWorth = 400M -> liquid/NW = 15%, invest = 200M -> invest/NW = 50%
    // For totalDebt/totalAssets <= 35%: let debt = 200M, totalAssets = 600M -> netWorth = 400M, debt/asset = 33.33%
    const exactBoundary: FinancialRatioInput = {
      monthlyIncome: 10_000_000,
      pureSavingsMonthly: 1_000_000, // 10%
      monthlyExpensesExclSavings: 10_000_000,
      monthlyDebtInstallment: 3_000_000, // 30%
      monthlyMortgageInstallment: 1_500_000, // non-KPR = 15%
      liquidAssets: 60_000_000, // 6x; 15% of 400M NW
      investmentAssets: 200_000_000, // 50% of 400M NW
      nonLiquidAssets: 340_000_000, // totalAssets = 600M
      shortTermDebt: 50_000_000,
      longTermDebt: 150_000_000, // totalDebt = 200M -> netWorth = 400M
    };

    const result = calculateRatios(exactBoundary);
    const byId = Object.fromEntries(result.ratios.map((r) => [r.id, r]));

    expect(byId.liquidity.status).toBe('aman');
    expect(byId.liquid_to_net_worth.status).toBe('aman');
    expect(byId.savings.status).toBe('aman');
    expect(byId.debt_service.status).toBe('aman');
    expect(byId.non_mortgage_debt_service.status).toBe('aman');
    expect(byId.invest_to_net_worth.status).toBe('aman');

    // Exact 35% debt-to-asset and exact 50% solvency:
    // totalAssets = 200M, debt = 70M -> debt/asset = 35%, netWorth = 130M (solvency 65%)
    // For solvency exact 50%: totalAssets = 200M, debt = 100M -> solvency = 50%
    const solvencyBoundary = calculateRatios({
      ...boundaryInput,
      liquidAssets: 30_000_000,
      investmentAssets: 70_000_000,
      nonLiquidAssets: 100_000_000,
      shortTermDebt: 30_000_000,
      longTermDebt: 70_000_000,
    });
    const solvencyRatio = solvencyBoundary.ratios.find((r) => r.id === 'solvency');
    expect(solvencyRatio?.value).toBeCloseTo(50, 4);
    expect(solvencyRatio?.status).toBe('aman');
  });

  it('keeps Likuiditas > 12x as aman with a gentle excess-liquidity investment tip', () => {
    const result = calculateRatios({
      ...healthyInput,
      liquidAssets: 200_000_000, // 200M / 15M = 13.33x (> 12x)
      nonLiquidAssets: 350_000_000, // keep totalAssets = 900M and netWorth = 700M
    });

    const liquidity = result.ratios.find((r) => r.id === 'liquidity');
    expect(liquidity?.status).toBe('aman');
    expect(liquidity?.isExcessLiquidity).toBe(true);
    expect(liquidity?.commentary.toLowerCase()).toContain('investasi');
    expect(result.scoreNumerator).toBe(8);
  });

  it('keeps Likuiditas at exactly 12x without excess-liquidity tip', () => {
    const result = calculateRatios({
      ...healthyInput,
      liquidAssets: 180_000_000, // 180M / 15M = 12x
    });

    const liquidity = result.ratios.find((r) => r.id === 'liquidity');
    expect(liquidity?.status).toBe('aman');
    expect(liquidity?.isExcessLiquidity).toBe(false);
  });

  it('sorts kurang items first, then aman, then uncomputable while keeping order within groups', () => {
    const result = calculateRatios({
      ...healthyInput,
      pureSavingsMonthly: 500_000, // 2.5% -> kurang (order 3)
      monthlyDebtInstallment: 8_000_000, // 40% -> kurang (order 5)
      monthlyMortgageInstallment: 4_000_000, // non-KPR = 20% -> kurang (order 6)
      monthlyExpensesExclSavings: 0, // liquidity uncomputable (order 1)
    });

    expect(result.scoreNumerator).toBe(4);
    expect(result.scoreDenominator).toBe(7);

    const statuses = result.ratios.map((r) => r.status);
    expect(statuses).toEqual([
      'kurang',
      'kurang',
      'kurang',
      'aman',
      'aman',
      'aman',
      'aman',
      'uncomputable',
    ]);

    expect(result.ratios.slice(0, 3).map((r) => r.id)).toEqual([
      'savings',
      'debt_service',
      'non_mortgage_debt_service',
    ]);
    expect(result.ratios[7].id).toBe('liquidity');
  });

  it('returns "belum bisa dihitung" and excludes zero-denominator ratios from scoreDenominator', () => {
    const zeroIncome = calculateRatios({
      ...healthyInput,
      monthlyIncome: 0,
    });

    expect(zeroIncome.scoreDenominator).toBe(5);
    const zeroIncomeIds = zeroIncome.ratios
      .filter((r) => r.status === 'uncomputable')
      .map((r) => r.id);
    expect(zeroIncomeIds).toEqual([
      'savings',
      'debt_service',
      'non_mortgage_debt_service',
    ]);
    for (const r of zeroIncome.ratios.filter((item) => item.status === 'uncomputable')) {
      expect(r.value).toBeNull();
      expect(r.displayValue).toBe('belum bisa dihitung');
    }

    const allZero = calculateRatios({
      monthlyIncome: 0,
      pureSavingsMonthly: 0,
      monthlyExpensesExclSavings: 0,
      monthlyDebtInstallment: 0,
      monthlyMortgageInstallment: 0,
      liquidAssets: 0,
      investmentAssets: 0,
      nonLiquidAssets: 0,
      shortTermDebt: 0,
      longTermDebt: 0,
    });

    expect(allZero.scoreNumerator).toBe(0);
    expect(allZero.scoreDenominator).toBe(0);
    expect(allZero.ratios.every((r) => r.status === 'uncomputable')).toBe(true);
    expect(allZero.ratios.every((r) => r.displayValue === 'belum bisa dihitung')).toBe(true);
  });

  it('marks Ratios 2 & 7 as "belum bisa dihitung" when Net Worth <= 0 while still computing Ratios 4 & 8', () => {
    const underwater = calculateRatios({
      ...healthyInput,
      liquidAssets: 30_000_000,
      investmentAssets: 20_000_000,
      nonLiquidAssets: 50_000_000, // totalAssets = 100M
      shortTermDebt: 50_000_000,
      longTermDebt: 100_000_000, // totalDebt = 150M -> netWorth = -50M
    });

    const byId = Object.fromEntries(underwater.ratios.map((r) => [r.id, r]));

    expect(byId.liquid_to_net_worth.status).toBe('uncomputable');
    expect(byId.liquid_to_net_worth.displayValue).toBe('belum bisa dihitung');
    expect(byId.invest_to_net_worth.status).toBe('uncomputable');
    expect(byId.invest_to_net_worth.displayValue).toBe('belum bisa dihitung');

    // Ratio 4 (debt_to_asset = 150%) and Ratio 8 (solvency = -50%) remain computable
    expect(byId.debt_to_asset.status).toBe('kurang');
    expect(byId.debt_to_asset.value).toBeCloseTo(150, 4);
    expect(byId.solvency.status).toBe('kurang');
    expect(byId.solvency.value).toBeCloseTo(-50, 4);

    // 8 total - 2 uncomputable (Ratios 2 & 7) = 6
    expect(underwater.scoreDenominator).toBe(6);

    // Zero net worth (assets === debt) also marks Ratios 2 & 7 uncomputable
    const zeroNetWorth = calculateRatios({
      ...healthyInput,
      liquidAssets: 50_000_000,
      investmentAssets: 50_000_000,
      nonLiquidAssets: 0,
      shortTermDebt: 40_000_000,
      longTermDebt: 60_000_000,
    });
    const zeroNwById = Object.fromEntries(zeroNetWorth.ratios.map((r) => [r.id, r]));
    expect(zeroNwById.liquid_to_net_worth.status).toBe('uncomputable');
    expect(zeroNwById.invest_to_net_worth.status).toBe('uncomputable');
    expect(zeroNwById.solvency.status).toBe('kurang');
    expect(zeroNwById.solvency.value).toBe(0);
  });

  it('uses clean Indonesian copywriting without em dashes or decorative emojis', () => {
    const scenarios = [
      healthyInput,
      { ...healthyInput, liquidAssets: 250_000_000 },
      {
        ...healthyInput,
        pureSavingsMonthly: 0,
        liquidAssets: 10_000_000,
        monthlyDebtInstallment: 10_000_000,
        monthlyMortgageInstallment: 0,
        shortTermDebt: 500_000_000,
      },
      {
        monthlyIncome: 0,
        pureSavingsMonthly: 0,
        monthlyExpensesExclSavings: 0,
        monthlyDebtInstallment: 0,
        monthlyMortgageInstallment: 0,
        liquidAssets: 0,
        investmentAssets: 0,
        nonLiquidAssets: 0,
        shortTermDebt: 0,
        longTermDebt: 0,
      },
    ];

    for (const input of scenarios) {
      const result = calculateRatios(input);
      for (const ratio of result.ratios) {
        expect(ratio.commentary.length).toBeGreaterThan(10);
        expect(ratio.commentary).not.toContain('—');
        expect(ratio.name).not.toContain('—');
        expect(ratio.commentary).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
      }
    }
  });
});
