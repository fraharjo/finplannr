'use client';

import { useRouter } from 'next/navigation';
import { type ReactNode, useRef, useState } from 'react';
import { createGuidedHouseholdAction } from '@/lib/actions/household';
import {
  resolveGuidedWorkspaceName,
  type WorkspaceMode,
} from '@/lib/actions/household-rules';

interface GuidedOnboardingFlowProps {
  userLabel: string;
}

interface GoalCardOption {
  id: string;
  label: string;
  badgeBg: string;
  badgeText: string;
  icon: ReactNode;
}

const GRID_GOAL_OPTIONS: readonly GoalCardOption[] = [
  {
    id: 'cashflow',
    label: 'Atur pengeluaran',
    badgeBg: 'bg-[#FFF3E0]',
    badgeText: 'text-[#C26D18]',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
        <path d="M13 10h4.5" />
      </svg>
    ),
  },
  {
    id: 'emergency_fund',
    label: 'Dana darurat',
    badgeBg: 'bg-[#E3F7EE]',
    badgeText: 'text-[#1F7A4D]',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 2.75 4 5.25v4.5c0 3.7 2.55 6.85 6 7.75 3.45-.9 6-4.05 6-7.75v-4.5L10 2.75Z" />
      </svg>
    ),
  },
  {
    id: 'debt',
    label: 'Cicilan & utang',
    badgeBg: 'bg-[#FCE8EE]',
    badgeText: 'text-[#B4235A]',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
        <path d="M2.5 8.5h15" />
      </svg>
    ),
  },
  {
    id: 'investments',
    label: 'Tabungan & investasi',
    badgeBg: 'bg-[#E9EEFF]',
    badgeText: 'text-[#263DA8]',
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="none"
        className="h-4 w-4"
        stroke="currentColor"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3.5 14.5 8 10l3 3 5.5-6" />
        <path d="M13 7h3.5v3.5" />
      </svg>
    ),
  },
];

const WIDE_GOAL_OPTION: GoalCardOption = {
  id: 'check_up',
  label: 'Cek kesehatan finansial',
  badgeBg: 'bg-[#FDECEC]',
  badgeText: 'text-[#B3261E]',
  icon: (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="none"
      className="h-4 w-4"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10 16.5s-6-3.8-6-8.2A3.4 3.4 0 0 1 10 6a3.4 3.4 0 0 1 6 2.3c0 4.4-6 8.2-6 8.2Z" />
    </svg>
  ),
};

const SITUATION_OPTIONS = [
  { id: 'has_children', label: 'Punya anak' },
  { id: 'has_pets', label: 'Punya hewan peliharaan' },
  { id: 'has_debt', label: 'Punya cicilan' },
] as const;

const ESTIMATE_OPTIONS = [
  { id: 'under_5m', label: '< Rp5 juta', sub: 'Pemasukan / bulan' },
  { id: '5m_to_15m', label: 'Rp5 – 15 juta', sub: 'Pemasukan / bulan' },
  { id: 'over_15m', label: '> Rp15 juta', sub: 'Pemasukan / bulan' },
  { id: 'skipped', label: 'Skip dulu', sub: 'Isi nanti di dalam app' },
] as const;

/**
 * Clean 3-step onboarding flow without chat walls or cluttered pills.
 */
export function GuidedOnboardingFlow({ userLabel }: GuidedOnboardingFlowProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<WorkspaceMode>('solo');
  const [askHouseholdName, setAskHouseholdName] = useState(false);
  const [customName, setCustomName] = useState('');
  const [primaryGoals, setPrimaryGoals] = useState<string[]>([]);
  const [showSituations, setShowSituations] = useState(false);
  const [situations, setSituations] = useState<string[]>([]);
  const [showInviteTip, setShowInviteTip] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const resolvedName = resolveGuidedWorkspaceName(mode, customName);

  async function submitProvision(
    payload: Parameters<typeof createGuidedHouseholdAction>[0],
    redirectTarget: '/' | '/cashflow',
  ) {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setIsSubmitting(true);
    setError(null);

    try {
      const result = await createGuidedHouseholdAction(payload);
      if (!result.ok) {
        setError(result.error ?? 'Gagal menyiapkan ruang kerja.');
        setIsSubmitting(false);
        submitLockRef.current = false;
        return;
      }
      router.push(redirectTarget);
      router.refresh();
    } catch {
      setError('Terjadi kendala jaringan. Coba lagi sebentar ya.');
      setIsSubmitting(false);
      submitLockRef.current = false;
    }
  }

  function handleSkip() {
    void submitProvision({ mode: 'explore', skipped: true }, '/');
  }

  function toggleGoal(goalId: string) {
    setError(null);
    setPrimaryGoals((prev) =>
      prev.includes(goalId)
        ? prev.filter((id) => id !== goalId)
        : [...prev, goalId],
    );
  }

  function toggleSituation(situationId: string) {
    setError(null);
    setSituations((prev) =>
      prev.includes(situationId)
        ? prev.filter((id) => id !== situationId)
        : [...prev, situationId],
    );
  }

  function handleSelectMode(selected: WorkspaceMode) {
    setError(null);
    setMode(selected);
    if (selected === 'household') {
      setAskHouseholdName(true);
      return;
    }
    setAskHouseholdName(false);
    setStep(2);
  }

  function handleConfirmHouseholdName() {
    setError(null);
    setAskHouseholdName(false);
    setStep(2);
  }

  function handleFinishWithEstimate(estimateId: string) {
    void submitProvision(
      {
        mode,
        name: resolvedName,
        primaryGoals,
        situations,
        trackingCadence: null,
        monthlyEstimateRange: estimateId,
        skipped: false,
      },
      '/',
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Progress Bar */}
      <div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-text-secondary">
            Langkah {step} dari 3
          </span>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={handleSkip}
            className="text-xs font-semibold text-text-secondary transition-colors hover:text-accent disabled:opacity-50"
          >
            Lewati
          </button>
        </div>
        <div
          aria-hidden="true"
          className="mt-2.5 grid grid-cols-3 gap-1.5"
        >
          {[1, 2, 3].map((idx) => (
            <span
              key={idx}
              className={[
                'h-1.5 rounded-full transition-colors',
                idx <= step ? 'bg-[#16205A]' : 'bg-[#E4E6F2]',
              ].join(' ')}
            />
          ))}
        </div>
      </div>

      {/* Step 1: Solo vs Pasangan */}
      {step === 1 && (
        <div className="space-y-4">
          <div>
            <h1 className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-[#16205A]">
              Halo {userLabel}, atur keuangan buat siapa?
            </h1>
            <p className="mt-1 text-xs text-text-secondary">
              Bisa diubah kapan saja nanti
            </p>
          </div>

          {!askHouseholdName ? (
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectMode('solo')}
                className="flex w-full items-center justify-between rounded-[14px] border border-border bg-surface px-4 py-3.5 text-left transition-colors hover:border-[#263DA8] hover:bg-[#F7F9FF] disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-bold text-text-primary">
                    Diri sendiri dulu
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Atur keuangan pribadi
                  </p>
                </div>
                <span className="text-sm font-semibold text-accent">→</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectMode('household')}
                className="flex w-full items-center justify-between rounded-[14px] border border-border bg-surface px-4 py-3.5 text-left transition-colors hover:border-[#263DA8] hover:bg-[#F7F9FF] disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-bold text-text-primary">
                    Bareng pasangan / keluarga
                  </p>
                  <p className="mt-0.5 text-xs text-text-secondary">
                    Kelola & pantau bareng
                  </p>
                </div>
                <span className="text-sm font-semibold text-accent">→</span>
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => handleSelectMode('explore')}
                className="flex w-full items-center justify-between rounded-[14px] border border-border bg-canvas px-4 py-3 text-left transition-colors hover:border-[#263DA8] disabled:opacity-50"
              >
                <div>
                  <p className="text-sm font-medium text-text-secondary">
                    Masih explore dulu
                  </p>
                </div>
                <span className="text-xs font-semibold text-text-secondary">
                  →
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-3 rounded-[14px] border border-border bg-canvas p-4">
              <label
                htmlFor="guided-household-name"
                className="block text-xs font-bold text-text-primary"
              >
                Nama ruang kerja keluarga
              </label>
              <input
                id="guided-household-name"
                type="text"
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Keuangan Keluarga"
                maxLength={60}
                className="min-h-[44px] w-full rounded-[10px] border border-border bg-surface px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setAskHouseholdName(false)}
                  className="inline-flex min-h-[44px] items-center justify-center rounded-full border border-border bg-surface px-4 text-xs font-semibold text-text-secondary"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={handleConfirmHouseholdName}
                  className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-full bg-[#263DA8] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#1E338C]"
                >
                  Lanjut
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Step 2: 2x2 + 1 Icon Cards + Collapsible Situations */}
      {step === 2 && (
        <div className="space-y-4">
          <div>
            <h1 className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-[#16205A]">
              Halo {userLabel}, mau beresin apa dulu?
            </h1>
            <p className="mt-1 text-xs text-text-secondary">
              Boleh pilih lebih dari satu
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            {GRID_GOAL_OPTIONS.map((goal) => {
              const selected = primaryGoals.includes(goal.id);
              return (
                <button
                  key={goal.id}
                  type="button"
                  disabled={isSubmitting}
                  aria-pressed={selected}
                  onClick={() => toggleGoal(goal.id)}
                  className={[
                    'relative flex min-h-[104px] flex-col justify-between rounded-[14px] border p-3.5 text-left transition-all',
                    selected
                      ? 'border-[#263DA8] bg-[#F5F7FF] shadow-xs'
                      : 'border-border bg-surface hover:border-[#263DA8]/40',
                  ].join(' ')}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span
                      className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] ${goal.badgeBg} ${goal.badgeText}`}
                    >
                      {goal.icon}
                    </span>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#263DA8] text-[11px] font-bold text-white"
                      >
                        ✓
                      </span>
                    )}
                  </div>
                  <span className="mt-3 text-[13px] font-semibold leading-tight text-text-primary">
                    {goal.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 5th card full width */}
          {(() => {
            const selected = primaryGoals.includes(WIDE_GOAL_OPTION.id);
            return (
              <button
                type="button"
                disabled={isSubmitting}
                aria-pressed={selected}
                onClick={() => toggleGoal(WIDE_GOAL_OPTION.id)}
                className={[
                  'flex w-full items-center justify-between rounded-[14px] border px-3.5 py-3 text-left transition-all',
                  selected
                    ? 'border-[#263DA8] bg-[#F5F7FF] shadow-xs'
                    : 'border-border bg-surface hover:border-[#263DA8]/40',
                ].join(' ')}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-[10px] ${WIDE_GOAL_OPTION.badgeBg} ${WIDE_GOAL_OPTION.badgeText}`}
                  >
                    {WIDE_GOAL_OPTION.icon}
                  </span>
                  <span className="text-[13px] font-semibold text-text-primary">
                    {WIDE_GOAL_OPTION.label}
                  </span>
                </div>
                {selected && (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#263DA8] text-[11px] font-bold text-white"
                  >
                    ✓
                  </span>
                )}
              </button>
            );
          })()}

          {/* Collapsible Optional Situations */}
          {!showSituations ? (
            <button
              type="button"
              onClick={() => setShowSituations(true)}
              className="flex min-h-[42px] w-full items-center justify-center rounded-[12px] border border-dashed border-border bg-canvas px-3 text-xs font-semibold text-text-secondary transition-colors hover:border-[#263DA8]/50 hover:text-accent"
            >
              + Sesuaikan situasimu (opsional)
            </button>
          ) : (
            <div className="space-y-2 rounded-[12px] border border-border bg-canvas p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-text-secondary">
                  Situasimu saat ini (opsional)
                </span>
                <button
                  type="button"
                  onClick={() => setShowSituations(false)}
                  className="text-[11px] font-semibold text-accent"
                >
                  Tutup
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SITUATION_OPTIONS.map((item) => {
                  const selected = situations.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      disabled={isSubmitting}
                      aria-pressed={selected}
                      onClick={() => toggleSituation(item.id)}
                      className={[
                        'inline-flex min-h-[36px] items-center rounded-full border px-3 text-xs font-medium transition-colors',
                        selected
                          ? 'border-[#263DA8] bg-[#EFF2FC] font-semibold text-[#263DA8]'
                          : 'border-border bg-surface text-text-primary hover:border-[#263DA8]/40',
                      ].join(' ')}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Bottom Back + Continue */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              aria-label="Kembali"
              disabled={isSubmitting}
              onClick={() => setStep(1)}
              className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-base font-semibold text-text-primary transition-colors hover:bg-canvas"
            >
              ←
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => setStep(3)}
              className="inline-flex h-12 flex-1 items-center justify-center rounded-full bg-[#263DA8] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#1E338C]"
            >
              {primaryGoals.length > 0
                ? `Lanjut (${primaryGoals.length} dipilih)`
                : 'Lanjut'}
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Monthly Estimate */}
      {step === 3 && (
        <div className="space-y-4">
          <div>
            <h1 className="text-[22px] font-bold leading-snug tracking-[-0.02em] text-[#16205A]">
              Kisaran pemasukan bulanan?
            </h1>
            <p className="mt-1 text-xs text-text-secondary">
              Nggak harus pas, boleh skip
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {ESTIMATE_OPTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => handleFinishWithEstimate(item.id)}
                className="flex min-h-[76px] flex-col justify-center rounded-[14px] border border-border bg-surface p-3.5 text-left transition-colors hover:border-[#263DA8] hover:bg-[#F7F9FF] disabled:opacity-50"
              >
                <span className="text-sm font-bold text-text-primary">
                  {item.label}
                </span>
                <span className="mt-0.5 text-[11px] text-text-secondary">
                  {item.sub}
                </span>
              </button>
            ))}
          </div>

          {isSubmitting && (
            <p className="text-center text-xs font-semibold text-accent">
              Menyiapkan ruang kerja kamu...
            </p>
          )}

          <div className="pt-1">
            <button
              type="button"
              aria-label="Kembali"
              disabled={isSubmitting}
              onClick={() => setStep(2)}
              className="inline-flex h-11 items-center justify-center rounded-full border border-border bg-surface px-4 text-xs font-semibold text-text-secondary transition-colors hover:text-text-primary"
            >
              ← Kembali
            </button>
          </div>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[12px] border border-danger/30 bg-danger-soft px-3.5 py-2.5 text-xs font-medium text-danger"
        >
          {error}
        </div>
      )}

      {/* Subtle Invite Link Footer */}
      <div className="pt-1 text-center">
        <button
          type="button"
          onClick={() => setShowInviteTip((prev) => !prev)}
          className="text-xs font-semibold text-[#263DA8] underline-offset-2 hover:underline"
        >
          Punya undangan dari pasangan?
        </button>
        {showInviteTip && (
          <p className="mt-2 rounded-[10px] bg-canvas px-3 py-2 text-[11px] leading-relaxed text-text-secondary">
            Jangan buat ruang kerja baru — langsung buka tautan undangan dari
            pasanganmu di browser ini untuk gabung otomatis.
          </p>
        )}
      </div>
    </div>
  );
}
