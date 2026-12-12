'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { EvaluationStatus, RatioId, RatioResult } from '@/lib/finance/types';

interface CheckUpRatioCardProps {
  ratio: RatioResult;
  year: number;
  month: number;
  isPriority?: boolean;
}

const RATIO_FORMULAS: Record<RatioId, string> = {
  liquidity:
    'Aset lancar / Pengeluaran bulanan (tanpa tabungan & investasi). Idealnya cukup untuk 6-12 bulan.',
  liquid_to_net_worth:
    'Aset lancar / Kekayaan bersih. Minimal 15% agar uang siap pakai tetap terjaga.',
  savings:
    'Tabungan & investasi murni / Penghasilan bulanan. Minimal 10% (tidak termasuk premi asuransi).',
  debt_to_asset:
    'Total utang / Total aset. Maksimal 35% agar beban utang tidak menekan aset.',
  debt_service:
    'Total cicilan bulanan / Penghasilan bulanan. Maksimal 30% agar cashflow tetap lega.',
  non_mortgage_debt_service:
    '(Cicilan bulanan - Cicilan KPR) / Penghasilan bulanan. Maksimal 15% untuk utang konsumtif.',
  invest_to_net_worth:
    'Aset investasi / Kekayaan bersih. Minimal 50% agar kekayaan ikut bertumbuh.',
  solvency:
    'Kekayaan bersih / Total aset. Minimal 50% sebagai penanda pondasi aset lebih besar dari utang.',
};

const RATIO_CTAS: Record<
  RatioId,
  { label: string; route: 'cashflow' | 'kekayaan' }
> = {
  liquidity: { label: 'Atur Dana Darurat', route: 'kekayaan' },
  liquid_to_net_worth: { label: 'Cek Aset Likuid', route: 'kekayaan' },
  savings: { label: 'Atur Tabungan', route: 'cashflow' },
  debt_to_asset: { label: 'Cek Sisa Utang', route: 'kekayaan' },
  debt_service: { label: 'Cek Cicilan', route: 'cashflow' },
  non_mortgage_debt_service: {
    label: 'Cek Cicilan Non-KPR',
    route: 'cashflow',
  },
  invest_to_net_worth: { label: 'Atur Aset Investasi', route: 'kekayaan' },
  solvency: { label: 'Cek Aset & Utang', route: 'kekayaan' },
};

function getStatusPillClasses(status: EvaluationStatus): string {
  if (status === 'aman') {
    return 'bg-[#ECFDF5] text-[#065F46]';
  }
  if (status === 'kurang') {
    return 'bg-[#FEF3C7] text-[#92400E]';
  }
  return 'border border-border bg-canvas text-text-secondary';
}

export function CheckUpRatioCard({
  ratio,
  year,
  month,
  isPriority = false,
}: CheckUpRatioCardProps) {
  const [showFormula, setShowFormula] = useState(false);
  const cta = RATIO_CTAS[ratio.id];
  const ctaHref = `/${cta.route}?year=${year}&month=${month}&from=checkup`;

  return (
    <article className="rounded-[var(--radius-card)] border border-border bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-start gap-1.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h3 className="text-sm font-bold text-text-primary">{ratio.name}</h3>
              {isPriority && (
                <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-semibold text-accent">
                  Prioritas Kamu
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
              Target: {ratio.benchmarkLabel}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFormula((prev) => !prev)}
            aria-expanded={showFormula}
            aria-label={`Rumus ${ratio.name}`}
            className="-mt-2 inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[var(--radius-control)] text-text-secondary transition-colors hover:bg-canvas hover:text-accent"
          >
            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-border text-[11px] font-bold">
              i
            </span>
          </button>
        </div>

        <span
          className={[
            'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold',
            getStatusPillClasses(ratio.status),
          ].join(' ')}
        >
          {ratio.statusLabel}
        </span>
      </div>

      {showFormula && (
        <div className="mt-2 rounded-[var(--radius-control)] border border-border bg-canvas px-3 py-2 text-xs leading-relaxed text-text-secondary">
          <span className="font-semibold text-text-primary">Rumus: </span>
          {RATIO_FORMULAS[ratio.id]}
        </div>
      )}

      <div className="mt-3 flex items-baseline justify-between gap-2 border-t border-border pt-2.5">
        <span className="text-xs font-medium text-text-secondary">
          Nilai saat ini
        </span>
        <span
          className={[
            'text-base font-bold tabular-nums',
            ratio.status === 'aman'
              ? 'text-[#065F46]'
              : ratio.status === 'kurang'
                ? 'text-[#92400E]'
                : 'text-text-secondary',
          ].join(' ')}
        >
          {ratio.displayValue}
        </span>
      </div>

      <p className="mt-2.5 rounded-[var(--radius-control)] bg-canvas px-3 py-2.5 text-xs leading-relaxed text-text-primary">
        {ratio.commentary}
      </p>

      {ratio.status === 'kurang' && (
        <Link
          href={ctaHref}
          className="mt-2.5 inline-flex min-h-[44px] w-full items-center justify-center rounded-[var(--radius-control)] border border-accent/30 bg-[#EFF6FF] px-3 text-xs font-semibold text-accent transition-colors hover:bg-[#DBEAFE]"
        >
          {cta.label}
        </Link>
      )}
    </article>
  );
}
