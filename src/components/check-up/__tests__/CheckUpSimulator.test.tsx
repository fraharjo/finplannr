// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CheckUpSimulator } from '../CheckUpSimulator';

afterEach(() => {
  cleanup();
});

describe('CheckUpSimulator', () => {
  it('recalculates projected score when extra savings slider increases', () => {
    render(
      <CheckUpSimulator
        baseInput={{
          monthlyIncome: 10_000_000,
          pureSavingsMonthly: 500_000, // 5% -> kurang (needs >= 10%)
          monthlyExpensesExclSavings: 6_000_000,
          monthlyDebtInstallment: 2_000_000,
          monthlyMortgageInstallment: 0,
          liquidAssets: 20_000_000,
          investmentAssets: 10_000_000,
          nonLiquidAssets: 0,
          shortTermDebt: 0,
          longTermDebt: 0,
        }}
        baseScoreNumerator={4}
        baseScoreDenominator={8}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Coba Simulasi' }));

    const savingsSlider = screen.getByLabelText(/Tambah Tabungan\/Bln/i);
    fireEvent.change(savingsSlider, { target: { value: '1000000' } });

    expect(screen.getByText(/\+1 rasio membaik/i)).toBeTruthy();
    expect(screen.getByText('Tabungan')).toBeTruthy();
    expect(screen.getByText(/15%/)).toBeTruthy();
  });
});
