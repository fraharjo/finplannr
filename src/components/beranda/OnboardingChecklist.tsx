import Link from 'next/link';
import { CopyPreviousMonthButton } from './CopyPreviousMonthButton';

export interface OnboardingChecklistProps {
  householdName: string;
  year: number;
  month: number;
  canCopyPreviousMonth: boolean;
  previousPeriod: { year: number; month: number };
}

interface ChecklistStep {
  label: string;
  description: string;
  href: string;
  ctaLabel: string;
}

const ONBOARDING_STEPS: readonly ChecklistStep[] = [
  {
    label: '1. Isi penghasilan & pengeluaran',
    description:
      'Masukkan pemasukan rutin dan pos pengeluaran bulanan di menu Cashflow.',
    href: '/cashflow',
    ctaLabel: 'Isi Cashflow',
  },
  {
    label: '2. Isi aset & utang',
    description:
      'Catat saldo dompet, tabungan, investasi, aset pribadi, dan sisa cicilan di menu Kekayaan.',
    href: '/kekayaan',
    ctaLabel: 'Isi Kekayaan',
  },
  {
    label: '3. Lihat hasil check up',
    description:
      'Tinjau skor kesehatan finansial keluarga dan langkah prioritas berikutnya.',
    href: '/check-up',
    ctaLabel: 'Buka Check Up',
  },
];

export function OnboardingChecklist({
  householdName,
  year,
  month,
  canCopyPreviousMonth,
  previousPeriod,
}: OnboardingChecklistProps) {
  return (
    <div className="space-y-4">
      {canCopyPreviousMonth && (
        <CopyPreviousMonthButton
          targetYear={year}
          targetMonth={month}
          previousYear={previousPeriod.year}
          previousMonth={previousPeriod.month}
        />
      )}

      <section
        aria-label="Langkah awal pengaturan keuangan"
        className="rounded-[var(--radius-card)] border border-border bg-surface p-5"
      >
        <h2 className="text-base font-bold text-text-primary">
          Selamat datang, {householdName}
        </h2>
        <p className="mt-1 text-sm leading-relaxed text-text-secondary">
          Lengkapi tiga langkah berikut agar ringkasan cashflow, kekayaan bersih,
          dan skor Financial Check Up keluarga langsung terhitung.
        </p>

        <ol className="mt-4 space-y-3">
          {ONBOARDING_STEPS.map((step) => (
            <li key={step.href}>
              <Link
                href={step.href}
                className="flex min-h-[44px] items-center justify-between gap-3 rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3 transition-colors hover:border-accent/40 hover:bg-surface"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text-primary">
                    {step.label}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-text-secondary">
                    {step.description}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-semibold text-accent">
                  {step.ctaLabel}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
