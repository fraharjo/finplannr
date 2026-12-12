import Link from 'next/link';
import {
  GOAL_LABELS,
  type WorkspaceMode,
} from '@/lib/actions/household-rules';
import type { PrimaryWalletSummary } from '@/lib/finance/dashboard-loader';
import { CopyPreviousMonthButton } from './CopyPreviousMonthButton';
import { QuickWalletSetupCard } from './QuickWalletSetupCard';

export interface OnboardingChecklistProps {
  householdName: string;
  year: number;
  month: number;
  canCopyPreviousMonth: boolean;
  previousPeriod: { year: number; month: number };
  workspaceMode?: WorkspaceMode;
  primaryGoals?: string[];
  primaryWallet?: PrimaryWalletSummary | null;
}

interface ChecklistStep {
  id: 'cashflow' | 'kekayaan' | 'checkup';
  title: string;
  description: string;
  href: string;
  ctaLabel: string;
  isPriority?: boolean;
}

function buildPersonalizedSteps(
  workspaceMode: WorkspaceMode,
  primaryGoals: string[],
): ChecklistStep[] {
  const isSolo = workspaceMode !== 'household';
  const focusKekayaanFirst =
    (primaryGoals.includes('emergency_fund') ||
      primaryGoals.includes('investments')) &&
    !primaryGoals.includes('cashflow') &&
    !primaryGoals.includes('debt');

  const cashflowStep: ChecklistStep = {
    id: 'cashflow',
    title: 'Isi penghasilan & pengeluaran',
    description: primaryGoals.includes('debt')
      ? 'Masukkan pemasukan rutin, pengeluaran bulanan, dan pos cicilan di menu Cashflow.'
      : 'Masukkan pemasukan rutin dan pos pengeluaran bulanan di menu Cashflow.',
    href: '/cashflow',
    ctaLabel: 'Isi Cashflow',
    isPriority:
      primaryGoals.includes('cashflow') || primaryGoals.includes('debt'),
  };

  const kekayaanStep: ChecklistStep = {
    id: 'kekayaan',
    title: 'Isi aset & utang',
    description: primaryGoals.includes('emergency_fund')
      ? 'Catat saldo dompet, tabungan dana darurat, investasi, dan sisa cicilan di menu Kekayaan.'
      : 'Catat saldo dompet, tabungan, investasi, aset pribadi, dan sisa cicilan di menu Kekayaan.',
    href: '/kekayaan',
    ctaLabel: 'Isi Kekayaan',
    isPriority:
      primaryGoals.includes('emergency_fund') ||
      primaryGoals.includes('investments'),
  };

  const checkupStep: ChecklistStep = {
    id: 'checkup',
    title: 'Lihat hasil check up',
    description: isSolo
      ? 'Tinjau skor kesehatan finansial pribadi kamu dan langkah prioritas berikutnya.'
      : 'Tinjau skor kesehatan finansial keluarga dan langkah prioritas berikutnya.',
    href: '/check-up',
    ctaLabel: 'Buka Check Up',
    isPriority: primaryGoals.includes('check_up'),
  };

  return focusKekayaanFirst
    ? [kekayaanStep, cashflowStep, checkupStep]
    : [cashflowStep, kekayaanStep, checkupStep];
}

export function OnboardingChecklist({
  householdName,
  year,
  month,
  canCopyPreviousMonth,
  previousPeriod,
  workspaceMode = 'household',
  primaryGoals = [],
  primaryWallet = null,
}: OnboardingChecklistProps) {
  const isSolo = workspaceMode !== 'household';
  const steps = buildPersonalizedSteps(workspaceMode, primaryGoals);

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

      {primaryWallet && (
        <QuickWalletSetupCard
          walletId={primaryWallet.id}
          walletName={primaryWallet.name}
          currentBalance={primaryWallet.balance}
          version={primaryWallet.version}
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
          {isSolo
            ? 'Lengkapi tiga langkah berikut agar ringkasan cashflow, kekayaan bersih, dan skor Financial Check Up pribadi kamu langsung terhitung.'
            : 'Lengkapi tiga langkah berikut agar ringkasan cashflow, kekayaan bersih, dan skor Financial Check Up keluarga langsung terhitung.'}
        </p>

        {primaryGoals.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-text-secondary">
              Fokus kamu:
            </span>
            {primaryGoals.map((goalId) => (
              <span
                key={goalId}
                className="rounded-full border border-accent/20 bg-[#EFF6FF] px-2.5 py-0.5 text-[11px] font-semibold text-accent"
              >
                {GOAL_LABELS[goalId] ?? goalId}
              </span>
            ))}
          </div>
        )}

        <ol className="mt-4 space-y-3">
          {steps.map((step, index) => (
            <li key={step.href}>
              <Link
                href={step.href}
                className={[
                  'flex min-h-[44px] items-center justify-between gap-3 rounded-[var(--radius-control)] border px-3.5 py-3 transition-colors hover:border-accent/40 hover:bg-surface',
                  step.isPriority && index === 0
                    ? 'border-accent/40 bg-[#EFF6FF]/40'
                    : 'border-border bg-canvas',
                ].join(' ')}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-text-primary">
                      {index + 1}. {step.title}
                    </p>
                    {step.isPriority && (
                      <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-[10px] font-semibold text-accent">
                        Prioritas
                      </span>
                    )}
                  </div>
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
