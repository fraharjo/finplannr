'use client';

import { useMemo, useState } from 'react';
import { calculateRatios } from '@/lib/finance/ratios';
import type { FinancialRatioInput } from '@/lib/finance/types';
import { formatRupiah } from '@/lib/format/rupiah';

interface CheckUpSimulatorProps {
  baseInput: FinancialRatioInput;
  baseScoreNumerator: number;
  baseScoreDenominator: number;
}

/**
 * Interactive "What-If" simulator on `/check-up` powered by `calculateRatios`.
 * Lets users test how extra savings, lower debt installments, or added emergency funds
 * affect their 8 Financial Check Up ratios without mutating saved data.
 */
export function CheckUpSimulator({
  baseInput,
  baseScoreNumerator,
  baseScoreDenominator,
}: CheckUpSimulatorProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [extraSavings, setExtraSavings] = useState(0);
  const [debtReduction, setDebtReduction] = useState(0);
  const [extraLiquid, setExtraLiquid] = useState(0);

  const maxDebtReduction = Math.max(5_000_000, baseInput.monthlyDebtInstallment);

  const baseResult = useMemo(() => calculateRatios(baseInput), [baseInput]);

  const simulatedInput = useMemo<FinancialRatioInput>(() => {
    const nextDebtInstallment = Math.max(
      0,
      baseInput.monthlyDebtInstallment - debtReduction,
    );
    const ratioDebtRemaining =
      baseInput.monthlyDebtInstallment > 0
        ? nextDebtInstallment / baseInput.monthlyDebtInstallment
        : 0;

    return {
      ...baseInput,
      pureSavingsMonthly: baseInput.pureSavingsMonthly + extraSavings,
      monthlyDebtInstallment: nextDebtInstallment,
      monthlyMortgageInstallment: Math.round(
        baseInput.monthlyMortgageInstallment * ratioDebtRemaining,
      ),
      monthlyExpensesExclSavings: Math.max(
        0,
        baseInput.monthlyExpensesExclSavings -
          Math.min(debtReduction, baseInput.monthlyDebtInstallment),
      ),
      liquidAssets: baseInput.liquidAssets + extraLiquid,
    };
  }, [baseInput, extraSavings, debtReduction, extraLiquid]);

  const simResult = useMemo(
    () => calculateRatios(simulatedInput),
    [simulatedInput],
  );

  const improvedRatios = useMemo(() => {
    const baseById = new Map(baseResult.ratios.map((r) => [r.id, r]));
    return simResult.ratios.filter((r) => {
      const prev = baseById.get(r.id);
      return prev && prev.status === 'kurang' && r.status === 'aman';
    });
  }, [baseResult, simResult]);

  const hasChanges =
    extraSavings > 0 || debtReduction > 0 || extraLiquid > 0;
  const scoreDiff = simResult.scoreNumerator - baseScoreNumerator;

  return (
    <section
      aria-label="Simulasi What-If Financial Check Up"
      className="rounded-[var(--radius-card)] border border-border bg-surface p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-text-primary">
            Simulasi &ldquo;What-If&rdquo;
          </h2>
          <p className="mt-0.5 text-xs text-text-secondary">
            Coba geser tabungan, cicilan, atau dana darurat untuk lihat proyeksi skor.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsOpen((prev) => !prev)}
          aria-expanded={isOpen}
          className="inline-flex min-h-[40px] shrink-0 items-center rounded-full border border-accent/30 bg-[#EFF2FC] px-3.5 text-xs font-semibold text-accent transition-colors hover:bg-accent hover:text-white"
        >
          {isOpen ? 'Tutup Simulasi' : 'Coba Simulasi'}
        </button>
      </div>

      {isOpen && (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[#16205A] px-4 py-3 text-white">
            <div>
              <p className="text-xs text-white/80">Proyeksi Skor Check Up</p>
              <p className="mt-0.5 text-xl font-extrabold text-[#7EE2B8] tabular-nums">
                {simResult.scoreNumerator} dari {simResult.scoreDenominator}
              </p>
            </div>
            <div className="text-right">
              {scoreDiff > 0 ? (
                <span className="rounded-full bg-[#7EE2B8]/20 px-2.5 py-1 text-xs font-semibold text-[#7EE2B8]">
                  +{scoreDiff} rasio membaik
                </span>
              ) : (
                <span className="text-xs text-white/80 tabular-nums">
                  Skor saat ini: {baseScoreNumerator}/{baseScoreDenominator}
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-text-primary">
                  Tambah Tabungan/Bln
                </span>
                <span className="font-bold text-accent tabular-nums">
                  +Rp {formatRupiah(extraSavings)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={10_000_000}
                step={250_000}
                value={extraSavings}
                onChange={(e) => setExtraSavings(Number(e.target.value))}
                className="w-full accent-[#263DA8]"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-text-primary">
                  Kurangi Cicilan/Bln
                </span>
                <span className="font-bold text-accent tabular-nums">
                  -Rp {formatRupiah(debtReduction)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={maxDebtReduction}
                step={250_000}
                value={debtReduction}
                onChange={(e) => setDebtReduction(Number(e.target.value))}
                className="w-full accent-[#263DA8]"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-text-primary">
                  Tambah Dana Darurat
                </span>
                <span className="font-bold text-accent tabular-nums">
                  +Rp {formatRupiah(extraLiquid)}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50_000_000}
                step={1_000_000}
                value={extraLiquid}
                onChange={(e) => setExtraLiquid(Number(e.target.value))}
                className="w-full accent-[#263DA8]"
              />
            </label>
          </div>

          {improvedRatios.length > 0 && (
            <div className="rounded-[var(--radius-control)] border border-[#23704A]/25 bg-[#ECFDF5] p-3 text-xs text-[#23704A]">
              <p className="font-bold">Rasio yang berubah jadi Aman:</p>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                {improvedRatios.map((r) => (
                  <li key={r.id}>
                    <span className="font-semibold">{r.name}</span> →{' '}
                    {r.displayValue}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {hasChanges && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setExtraSavings(0);
                  setDebtReduction(0);
                  setExtraLiquid(0);
                }}
                className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-canvas px-3 text-xs font-semibold text-text-secondary hover:text-text-primary"
              >
                Reset Simulasi
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
