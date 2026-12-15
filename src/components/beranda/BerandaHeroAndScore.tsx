'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatSignedRupiah } from '@/lib/finance/format-helpers';
import type { CheckUpResult, ResumeCashflowSummary } from '@/lib/finance/types';
import { formatRupiah } from '@/lib/format/rupiah';

interface BerandaHeroAndScoreProps {
  periodLabel: string;
  cashflow: ResumeCashflowSummary;
  checkUp: CheckUpResult;
  actualTotalExpenses?: number;
  actualTotalIncome?: number;
}

export function BerandaHeroAndScore({
  periodLabel,
  cashflow,
  checkUp,
  actualTotalExpenses = 0,
  actualTotalIncome = 0,
}: BerandaHeroAndScoreProps) {
  const [hideNumbers, setHideNumbers] = useState(false);
  const [showRatios, setShowRatios] = useState(false);

  const mask = (formatted: string) => (hideNumbers ? 'Rp •••••••' : formatted);

  const displayIncome = Math.max(cashflow.totalIncome, actualTotalIncome);
  const displayExpenses = actualTotalExpenses;
  const displaySavings = cashflow.totalSavings;
  const displayRemaining = displayIncome - displaySavings - displayExpenses;
  const isNegative = displayRemaining < 0;
  const scorePct =
    checkUp.scoreDenominator > 0
      ? Math.round((checkUp.scoreNumerator / checkUp.scoreDenominator) * 100)
      : 0;

  const statusBadge =
    checkUp.scoreDenominator === 0
      ? { label: 'Belum lengkap', cls: 'bg-slate-100 text-slate-600' }
      : scorePct >= 75
        ? { label: 'Sehat', cls: 'bg-emerald-50 text-emerald-700' }
        : { label: 'Perlu dicek', cls: 'bg-amber-50 text-amber-700' };

  const liquidityRatio = checkUp.ratios.find((r) => r.id === 'liquidity');
  const savingsRatio = checkUp.ratios.find((r) => r.id === 'savings');
  const debtRatio = checkUp.ratios.find((r) => r.id === 'debt_to_asset');

  const top3Ratios = [
    {
      label: 'Dana Darurat (Kas)',
      value: liquidityRatio?.displayValue ?? '—',
      target: 'Target aman: minimal 3–6x pengeluaran bulanan.',
      status: liquidityRatio?.status ?? 'uncomputable',
    },
    {
      label: 'Porsi Nabung',
      value: savingsRatio?.displayValue ?? '—',
      target: 'Target ideal: minimal 15–20% setiap bulan.',
      status: savingsRatio?.status ?? 'uncomputable',
    },
    {
      label: 'Beban Utang / PayLater',
      value: debtRatio?.displayValue ?? '—',
      target: 'Target aman: di bawah 30% total aset.',
      status: debtRatio?.status ?? 'uncomputable',
    },
  ];

  return (
    <section className="grid gap-4 lg:grid-cols-2">
      {/* Dark Navy Hero Card */}
      <div className="flex flex-col justify-between rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-5 text-white shadow-sm">
        <div>
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs font-medium text-white/75">
              Sisa Aman Bulan Ini • {periodLabel}
            </p>
            <button
              type="button"
              onClick={() => setHideNumbers((prev) => !prev)}
              className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/90 transition-colors hover:bg-white/20"
            >
              {hideNumbers ? 'Tampilkan' : 'Sembunyikan'}
            </button>
          </div>

          <p
            className={[
              'mt-2 font-display text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl',
              isNegative ? 'text-rose-300' : 'text-[#7EE2B8]',
            ].join(' ')}
          >
            {mask(
              isNegative
                ? formatSignedRupiah(displayRemaining)
                : `Rp ${formatRupiah(displayRemaining)}`,
            )}
          </p>
        </div>

        <div className="mt-5 grid grid-cols-3 gap-2 border-t border-white/15 pt-4 text-xs">
          <div>
            <p className="text-[11px] text-white/70">Pemasukan</p>
            <p className="mt-0.5 font-bold text-emerald-300 tabular-nums">
              {mask(`Rp ${formatRupiah(displayIncome)}`)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-white/70">Pengeluaran</p>
            <p className="mt-0.5 font-bold text-rose-200 tabular-nums">
              {mask(`Rp ${formatRupiah(displayExpenses)}`)}
            </p>
            {cashflow.monthlyExpenseExclSavings > 0 && (
              <p className="mt-0.5 text-[10px] text-white/55 tabular-nums">
                dari budget {mask(`Rp ${formatRupiah(cashflow.monthlyExpenseExclSavings)}`)}
              </p>
            )}
          </div>
          <div>
            <p className="text-[11px] text-white/70">Tabungan</p>
            <p className="mt-0.5 font-bold text-sky-200 tabular-nums">
              {mask(`Rp ${formatRupiah(displaySavings)}`)}
            </p>
          </div>
        </div>
      </div>

      {/* Financial Score Card */}
      <div className="flex flex-col justify-between rounded-2xl border border-border/80 bg-surface p-5 shadow-xs">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-text-primary">
              Skor Finansialmu
            </h2>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>

          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-extrabold text-text-primary tabular-nums">
              {scorePct}
            </span>
            <span className="text-sm font-semibold text-text-secondary">
              / 100
            </span>
            {checkUp.scoreDenominator > 0 && (
              <span className="ml-auto text-xs font-semibold text-accent">
                {checkUp.scoreNumerator}/{checkUp.scoreDenominator} rasio aman
              </span>
            )}
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
            {checkUp.scoreDenominator === 0
              ? 'Isi budget bulanan dan saldo dompet biar skor kesehatan finansialmu langsung muncul.'
              : `Rasio nabungmu ${savingsRatio?.displayValue ?? '—'} & dana kas cukup untuk ${liquidityRatio?.displayValue ?? '—'}.`}
          </p>
        </div>

        <div className="mt-4">
          <button
            type="button"
            aria-expanded={showRatios}
            onClick={() => setShowRatios((prev) => !prev)}
            className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent"
          >
            {showRatios
              ? 'Tutup Detail Rasio ↑'
              : 'Lihat 3 Rasio Utama ↓'}
          </button>

          {showRatios && (
            <div className="mt-3 space-y-2 border-t border-border pt-3">
              {top3Ratios.map((item) => (
                <div
                  key={item.label}
                  className="rounded-xl bg-canvas px-3 py-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-text-primary">
                      {item.label}
                    </span>
                    <span
                      className={[
                        'font-bold tabular-nums',
                        item.status === 'aman'
                          ? 'text-status-safe'
                          : item.status === 'kurang'
                            ? 'text-status-warn'
                            : 'text-text-secondary',
                      ].join(' ')}
                    >
                      {item.value}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-text-secondary">
                    {item.target}
                  </p>
                </div>
              ))}

              <div className="pt-1 text-right">
                <Link
                  href="/check-up?detail=1"
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Buka Simulasi What-If &amp; 8 Rasio →
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
