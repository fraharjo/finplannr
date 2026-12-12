'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { CatMascot, type CatMascotState } from '@/components/mascot/CatMascot';
import { createGuidedHouseholdAction } from '@/lib/actions/household';
import {
  resolveGuidedWorkspaceName,
  type WorkspaceMode,
} from '@/lib/actions/household-rules';

interface GuidedOnboardingFlowProps {
  userLabel: string;
}

const GOAL_OPTIONS = [
  { id: 'cashflow', label: 'Rapihin pengeluaran bulanan' },
  { id: 'emergency_fund', label: 'Bangun dana darurat' },
  { id: 'debt', label: 'Pantau cicilan / utang' },
  { id: 'investments', label: 'Lacak tabungan & investasi' },
  { id: 'check_up', label: 'Cek kesehatan finansial' },
] as const;

const CADENCE_OPTIONS = [
  { id: 'daily_weekly', label: 'Tiap ada transaksi / mingguan' },
  { id: 'weekly', label: 'Seminggu sekali pas santai' },
  { id: 'monthly', label: 'Sebulan sekali pas gajian' },
  { id: 'casual', label: 'Belum tentu, seingatnya aja' },
] as const;

const ESTIMATE_OPTIONS = [
  { id: 'under_5m', label: 'Di bawah Rp5 juta' },
  { id: '5m_to_15m', label: 'Rp5 juta - Rp15 juta' },
  { id: 'over_15m', label: 'Di atas Rp15 juta' },
  { id: 'skipped', label: 'Skip dulu, isi belakangan' },
] as const;

/**
 * 5-step conversational Guided Onboarding replacing the mandatory household form.
 * Supports Solo, Household, and Explore modes with an interactive CatMascot.
 */
export function GuidedOnboardingFlow({ userLabel }: GuidedOnboardingFlowProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [mode, setMode] = useState<WorkspaceMode>('solo');
  const [askHouseholdName, setAskHouseholdName] = useState(false);
  const [customName, setCustomName] = useState('');
  const [primaryGoals, setPrimaryGoals] = useState<string[]>([]);
  const [trackingCadence, setTrackingCadence] = useState<string | null>(null);
  const [monthlyEstimateRange, setMonthlyEstimateRange] = useState<
    string | null
  >(null);
  const [idleLevel, setIdleLevel] = useState<'active' | 'yawn' | 'lounge'>(
    'active',
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  // Idle timer for playful cat mascot reactions (15s yawning, 35s lounging)
  useEffect(() => {
    const yawnTimer = window.setTimeout(() => {
      setIdleLevel('yawn');
    }, 15000);
    const loungeTimer = window.setTimeout(() => {
      setIdleLevel('lounge');
    }, 35000);

    return () => {
      window.clearTimeout(yawnTimer);
      window.clearTimeout(loungeTimer);
    };
  }, [step, mode, primaryGoals, trackingCadence, monthlyEstimateRange, askHouseholdName]);

  const markInteracted = () => {
    setIdleLevel('active');
    setError(null);
  };

  let mascotState: CatMascotState = 'greeting';
  if (isSubmitting) {
    mascotState = 'walking';
  } else if (idleLevel === 'lounge') {
    mascotState = 'lounging';
  } else if (idleLevel === 'yawn') {
    mascotState = 'yawning';
  } else if (step >= 2 && step <= 4) {
    mascotState = 'stretching';
  }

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
    markInteracted();
    setPrimaryGoals((prev) =>
      prev.includes(goalId)
        ? prev.filter((id) => id !== goalId)
        : [...prev, goalId],
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-secondary">
          Halo {userLabel} · Langkah {step} dari 5
        </p>
        <button
          type="button"
          onClick={handleSkip}
          disabled={isSubmitting}
          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] px-2.5 text-xs font-semibold text-accent transition-colors hover:bg-canvas disabled:opacity-60"
        >
          Lewati / Atur manual
        </button>
      </div>

      <div className="flex justify-center overflow-hidden rounded-[var(--radius-control)] border border-border/70 bg-canvas py-3">
        <CatMascot
          state={mascotState}
          size="md"
          interactive
          onInteract={markInteracted}
        />
      </div>

      {step === 1 && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-4 py-3 text-sm leading-relaxed text-text-primary">
            Hai! Biar setup-nya pas sama kebutuhan lo, buat sekarang lo mau atur
            keuangan untuk siapa?
          </div>

          {!askHouseholdName ? (
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => {
                  markInteracted();
                  setMode('solo');
                  setCustomName('');
                  setStep(2);
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF]"
              >
                Diri sendiri dulu
              </button>
              <button
                type="button"
                onClick={() => {
                  markInteracted();
                  setMode('household');
                  setAskHouseholdName(true);
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF]"
              >
                Bareng pasangan / keluarga
              </button>
              <button
                type="button"
                onClick={() => {
                  markInteracted();
                  setMode('explore');
                  setCustomName('');
                  setStep(2);
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-medium text-text-secondary transition-colors hover:border-border-strong hover:text-text-primary"
              >
                Masih explore aja dulu
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    markInteracted();
                    setCustomName('Keuangan Keluarga');
                    setAskHouseholdName(false);
                    setStep(2);
                  }}
                  className="min-h-[44px] rounded-[var(--radius-control)] border border-accent bg-[#EFF6FF] px-3.5 text-xs font-semibold text-accent"
                >
                  Pakai &quot;Keuangan Keluarga&quot;
                </button>
              </div>
              <div className="space-y-2">
                <label
                  htmlFor="custom-workspace-name"
                  className="block text-xs font-medium text-text-secondary"
                >
                  Atau ketik nama ruang kerja sendiri (min. 2 karakter)
                </label>
                <div className="flex gap-2">
                  <input
                    id="custom-workspace-name"
                    type="text"
                    value={customName}
                    onChange={(e) => {
                      markInteracted();
                      setCustomName(e.target.value);
                    }}
                    placeholder="Contoh: Keluarga Fadli"
                    maxLength={60}
                    className="min-h-[44px] flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary placeholder:text-text-secondary"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      markInteracted();
                      const trimmed = customName.trim();
                      if (trimmed.length === 1) {
                        setError('Nama ruang kerja minimal 2 karakter atau kosongkan untuk pakai nama bawaan.');
                        return;
                      }
                      setAskHouseholdName(false);
                      setStep(2);
                    }}
                    className="min-h-[44px] rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white"
                  >
                    Lanjut
                  </button>
                </div>
                {error && (
                  <p role="alert" className="text-xs font-medium text-[#991B1B]">
                    {error}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    markInteracted();
                    setAskHouseholdName(false);
                  }}
                  className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 text-xs font-semibold text-text-secondary"
                >
                  Kembali
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-4 py-3 text-sm leading-relaxed text-text-primary">
            Sekarang lagi paling pengen beresin atau pantau bagian mana dulu?
            (Boleh pilih lebih dari satu)
          </div>

          <div className="flex flex-wrap gap-2">
            {GOAL_OPTIONS.map((goal) => {
              const selected = primaryGoals.includes(goal.id);
              return (
                <button
                  key={goal.id}
                  type="button"
                  onClick={() => toggleGoal(goal.id)}
                  aria-pressed={selected}
                  className={[
                    'min-h-[44px] rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-semibold transition-colors',
                    selected
                      ? 'border-accent bg-[#EFF6FF] text-accent'
                      : 'border-border bg-surface text-text-primary hover:border-border-strong',
                  ].join(' ')}
                >
                  {goal.label}
                </button>
              );
            })}
          </div>

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                markInteracted();
                setStep(1);
              }}
              className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-secondary"
            >
              Kembali
            </button>
            <button
              type="button"
              onClick={() => {
                markInteracted();
                setStep(3);
              }}
              className="min-h-[44px] flex-1 rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white"
            >
              Lanjut
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-4 py-3 text-sm leading-relaxed text-text-primary">
            Biasanya lo lebih nyaman catat atau ngecek duit gimana?
          </div>

          <div className="flex flex-col gap-2">
            {CADENCE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  markInteracted();
                  setTrackingCadence(opt.id);
                  setStep(4);
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF]"
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              markInteracted();
              setStep(2);
            }}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-secondary"
          >
            Kembali
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-4 py-3 text-sm leading-relaxed text-text-primary">
            Gambaran kasarnya, pemasukan atau pengeluaran bulanan lo di kisaran
            mana? (Opsional, angka asli tetap lo isi sendiri)
          </div>

          <div className="flex flex-col gap-2">
            {ESTIMATE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  markInteracted();
                  setMonthlyEstimateRange(opt.id);
                  setStep(5);
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF]"
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              markInteracted();
              setStep(3);
            }}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-secondary"
          >
            Kembali
          </button>
        </div>
      )}

      {step === 5 && (
        <div className="space-y-3">
          <div className="rounded-[var(--radius-control)] border border-border bg-canvas p-4 text-sm">
            <p className="font-bold text-text-primary">Ringkasan Ruang Kerja</p>
            <dl className="mt-2 space-y-1.5 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-text-secondary">Nama ruang kerja</dt>
                <dd className="font-semibold text-text-primary">
                  {resolvedName}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-text-secondary">Mode</dt>
                <dd className="font-semibold text-text-primary">
                  {mode === 'household'
                    ? 'Bareng pasangan / keluarga'
                    : mode === 'solo'
                      ? 'Pribadi (bisa undang nanti)'
                      : 'Explore'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-text-secondary">Fokus utama</dt>
                <dd className="text-right font-semibold text-text-primary">
                  {primaryGoals.length > 0
                    ? primaryGoals
                        .map(
                          (g) =>
                            GOAL_OPTIONS.find((opt) => opt.id === g)?.label ?? g,
                        )
                        .join(', ')
                    : 'Umum'}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-text-secondary">Ritme catat</dt>
                <dd className="text-right font-semibold text-text-primary">
                  {CADENCE_OPTIONS.find((opt) => opt.id === trackingCadence)
                    ?.label ?? 'Belum dipilih'}
                </dd>
              </div>
            </dl>
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {error}
            </p>
          )}

          <div className="flex flex-col gap-2">
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                void submitProvision(
                  {
                    mode,
                    name: resolvedName,
                    primaryGoals,
                    trackingCadence,
                    monthlyEstimateRange,
                    skipped: false,
                  },
                  '/',
                )
              }
              className="min-h-[44px] w-full rounded-[var(--radius-control)] bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
            >
              {isSubmitting ? 'Menyiapkan ruang kerja...' : 'Gas, masuk ke aplikasi'}
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() =>
                void submitProvision(
                  {
                    mode,
                    name: resolvedName,
                    primaryGoals,
                    trackingCadence,
                    monthlyEstimateRange,
                    skipped: false,
                  },
                  '/cashflow',
                )
              }
              className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text-primary transition-colors hover:bg-canvas disabled:opacity-60"
            >
              Sesuaikan posnya dulu
            </button>
            <button
              type="button"
              disabled={isSubmitting}
              onClick={() => {
                markInteracted();
                setStep(1);
                setAskHouseholdName(false);
              }}
              className="min-h-[44px] w-full rounded-[var(--radius-control)] px-4 py-2 text-xs font-semibold text-text-secondary hover:text-text-primary"
            >
              Ulangi dari awal
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
