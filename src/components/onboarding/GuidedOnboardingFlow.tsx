'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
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

const SITUATION_OPTIONS = [
  { id: 'has_children', label: 'Punya anak' },
  { id: 'has_pets', label: 'Punya hewan peliharaan' },
  { id: 'has_debt', label: 'Punya cicilan' },
] as const;

const ESTIMATE_OPTIONS = [
  { id: 'under_5m', label: 'Di bawah Rp5 juta' },
  { id: '5m_to_15m', label: 'Rp5 juta - Rp15 juta' },
  { id: 'over_15m', label: 'Di atas Rp15 juta' },
  { id: 'skipped', label: 'Skip dulu, isi belakangan' },
] as const;

/**
 * 3-step conversational Guided Onboarding replacing the mandatory household form.
 * Supports Solo, Household, and Explore modes and immediately personalizes the app.
 */
export function GuidedOnboardingFlow({ userLabel }: GuidedOnboardingFlowProps) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [mode, setMode] = useState<WorkspaceMode>('solo');
  const [askHouseholdName, setAskHouseholdName] = useState(false);
  const [customName, setCustomName] = useState('');
  const [primaryGoals, setPrimaryGoals] = useState<string[]>([]);
  const [situations, setSituations] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLockRef = useRef(false);

  const markInteracted = () => {
    setError(null);
  };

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

  function toggleSituation(situationId: string) {
    markInteracted();
    setSituations((prev) =>
      prev.includes(situationId)
        ? prev.filter((id) => id !== situationId)
        : [...prev, situationId],
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-text-secondary">
          Halo {userLabel} · Langkah {step} dari 3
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

          <div className="space-y-2 pt-2">
            <p className="text-xs font-medium text-text-secondary">
              Situasi kamu saat ini? (Opsional, biar pos yang nggak relevan nggak
              menuhin layar)
            </p>
            <div className="flex flex-wrap gap-2">
              {SITUATION_OPTIONS.map((item) => {
                const selected = situations.includes(item.id);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleSituation(item.id)}
                    aria-pressed={selected}
                    className={[
                      'min-h-[44px] rounded-[var(--radius-control)] border px-3.5 py-2 text-xs font-semibold transition-colors',
                      selected
                        ? 'border-accent bg-[#EFF6FF] text-accent'
                        : 'border-border bg-surface text-text-primary hover:border-border-strong',
                    ].join(' ')}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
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
            Gambaran kasarnya, pemasukan atau pengeluaran bulanan lo di kisaran
            mana? Ini dipakai buat nyiapin template budget awal (tetap bisa
            diubah nanti).
          </div>

          <div className="flex flex-col gap-2">
            {ESTIMATE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  markInteracted();
                  void submitProvision(
                    {
                      mode,
                      name: resolvedName,
                      primaryGoals,
                      situations,
                      trackingCadence: null,
                      monthlyEstimateRange: opt.id,
                      skipped: false,
                    },
                    '/',
                  );
                }}
                className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 py-2.5 text-left text-sm font-semibold text-text-primary transition-colors hover:border-accent hover:bg-[#EFF6FF] disabled:opacity-60"
              >
                {isSubmitting ? 'Menyiapkan ruang kerja...' : opt.label}
              </button>
            ))}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {error}
            </p>
          )}

          <button
            type="button"
            disabled={isSubmitting}
            onClick={() => {
              markInteracted();
              setStep(2);
            }}
            className="min-h-[44px] rounded-[var(--radius-control)] border border-border bg-surface px-4 text-sm font-semibold text-text-secondary disabled:opacity-60"
          >
            Kembali
          </button>
        </div>
      )}
    </div>
  );
}
