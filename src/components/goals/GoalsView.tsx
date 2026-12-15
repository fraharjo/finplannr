'use client';

import { useState, useTransition } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import {
  addGoalProgress,
  createGoal,
  deleteGoal,
  updateGoal,
} from '@/lib/actions/goals';
import {
  calculateGoalMetrics,
  GOAL_CATEGORIES,
  GOAL_CATEGORY_LABELS,
  type FinancialGoalDTO,
  type GoalCategory,
} from '@/lib/actions/goals-rules';
import { formatRupiah } from '@/lib/format/rupiah';

export interface GoalsViewProps {
  initialGoals: FinancialGoalDTO[];
  migrationPending: boolean;
  suggestedEmergencyFundTarget: number;
  currentLiquidAssets: number;
  initialPreset?: string | null;
}

interface GoalFormState {
  editingId: string | null;
  title: string;
  category: GoalCategory;
  targetAmount: number;
  currentAmount: number;
  targetDate: string;
  notes: string;
}

function getDefaultTargetDate(monthsAhead = 12): string {
  const date = new Date();
  date.setMonth(date.getMonth() + monthsAhead);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createPresetForm(
  preset: string,
  suggestedEmergencyFundTarget: number,
  currentLiquidAssets: number,
): GoalFormState {
  switch (preset) {
    case 'emergency_fund':
      return {
        editingId: null,
        title: 'Dana Darurat (6× Pengeluaran)',
        category: 'emergency_fund',
        targetAmount:
          suggestedEmergencyFundTarget > 0
            ? suggestedEmergencyFundTarget
            : 30_000_000,
        currentAmount: Math.max(0, currentLiquidAssets),
        targetDate: getDefaultTargetDate(12),
        notes: 'Target ideal 6 bulan pengeluaran rutin.',
      };
    case 'home':
      return {
        editingId: null,
        title: 'DP Rumah Impian',
        category: 'home',
        targetAmount: 100_000_000,
        currentAmount: 0,
        targetDate: getDefaultTargetDate(36),
        notes: '',
      };
    case 'education':
      return {
        editingId: null,
        title: 'Dana Pendidikan',
        category: 'education',
        targetAmount: 50_000_000,
        currentAmount: 0,
        targetDate: getDefaultTargetDate(24),
        notes: '',
      };
    case 'vacation':
      return {
        editingId: null,
        title: 'Konser / Healing 2027',
        category: 'vacation',
        targetAmount: 3_500_000,
        currentAmount: 0,
        targetDate: getDefaultTargetDate(6),
        notes: '',
      };
    case 'gadget':
      return {
        editingId: null,
        title: 'Upgrade Gadget',
        category: 'custom',
        targetAmount: 12_000_000,
        currentAmount: 0,
        targetDate: getDefaultTargetDate(10),
        notes: '',
      };
    default:
      return {
        editingId: null,
        title: '',
        category: 'custom',
        targetAmount: 10_000_000,
        currentAmount: 0,
        targetDate: getDefaultTargetDate(12),
        notes: '',
      };
  }
}

export function GoalsView({
  initialGoals,
  migrationPending,
  suggestedEmergencyFundTarget,
  currentLiquidAssets,
  initialPreset,
}: GoalsViewProps) {
  const [goals, setGoals] = useState<FinancialGoalDTO[]>(initialGoals);
  const [isFormOpen, setIsFormOpen] = useState<boolean>(
    Boolean(initialPreset) && !migrationPending,
  );
  const [form, setForm] = useState<GoalFormState>(() =>
    createPresetForm(
      initialPreset ?? 'custom',
      suggestedEmergencyFundTarget,
      currentLiquidAssets,
    ),
  );
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const totalTarget = goals.reduce((sum, g) => sum + g.targetAmount, 0);
  const totalSaved = goals.reduce((sum, g) => sum + g.currentAmount, 0);
  const overallPct =
    totalTarget > 0
      ? Math.min(100, Math.round((totalSaved / totalTarget) * 100))
      : 0;

  function openPreset(preset: string) {
    setFeedback(null);
    setForm(
      createPresetForm(
        preset,
        suggestedEmergencyFundTarget,
        currentLiquidAssets,
      ),
    );
    setIsFormOpen(true);
  }

  function openEdit(goal: FinancialGoalDTO) {
    setFeedback(null);
    setForm({
      editingId: goal.id,
      title: goal.title,
      category: goal.category,
      targetAmount: goal.targetAmount,
      currentAmount: goal.currentAmount,
      targetDate: goal.targetDate ?? '',
      notes: goal.notes ?? '',
    });
    setIsFormOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    startTransition(async () => {
      if (form.editingId) {
        const res = await updateGoal({
          goalId: form.editingId,
          title: form.title,
          category: form.category,
          targetAmount: form.targetAmount,
          currentAmount: form.currentAmount,
          targetDate: form.targetDate || null,
          notes: form.notes || null,
        });

        if (!res.ok) {
          setFeedback({ type: 'error', message: res.message });
          return;
        }

        setGoals((prev) =>
          prev.map((item) => (item.id === res.goal.id ? res.goal : item)),
        );
        setIsFormOpen(false);
        setFeedback({
          type: 'success',
          message: `Tujuan "${res.goal.title}" berhasil diperbarui.`,
        });
      } else {
        const res = await createGoal({
          title: form.title,
          category: form.category,
          targetAmount: form.targetAmount,
          currentAmount: form.currentAmount,
          targetDate: form.targetDate || null,
          notes: form.notes || null,
        });

        if (!res.ok) {
          setFeedback({ type: 'error', message: res.message });
          return;
        }

        setGoals((prev) => [res.goal, ...prev]);
        setIsFormOpen(false);
        setFeedback({
          type: 'success',
          message: `Tujuan "${res.goal.title}" berhasil ditambahkan.`,
        });
      }
    });
  }

  function handleQuickAdd(goalId: string, deltaAmount: number) {
    if (isPending || busyGoalId) return;
    setFeedback(null);
    setBusyGoalId(goalId);

    startTransition(async () => {
      const res = await addGoalProgress({ goalId, deltaAmount });
      setBusyGoalId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }
      setGoals((prev) =>
        prev.map((item) => (item.id === res.goal.id ? res.goal : item)),
      );
    });
  }

  function handleDelete(goal: FinancialGoalDTO) {
    if (isPending || busyGoalId) return;
    setFeedback(null);
    setBusyGoalId(goal.id);

    startTransition(async () => {
      const res = await deleteGoal(goal.id);
      setBusyGoalId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }
      setGoals((prev) => prev.filter((item) => item.id !== goal.id));
      setFeedback({
        type: 'success',
        message: `Tujuan "${goal.title}" dihapus.`,
      });
    });
  }

  return (
    <div className="space-y-5">
      {migrationPending && (
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-warning/35 bg-warning-soft/50 p-4 text-xs text-text-primary"
        >
          <p className="font-bold text-warning">
            Tabel Tujuan Keuangan belum aktif di database
          </p>
          <p className="mt-1 leading-relaxed text-text-secondary">
            Jalankan file migrasi{' '}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-primary">
              supabase/migrations/0009_financial_goals.sql
            </code>{' '}
            di Supabase SQL Editor untuk mulai menyimpan tujuan keuangan.
          </p>
        </div>
      )}

      {/* Navy Summary Card */}
      <section className="rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-6 text-white shadow-sm">
        <div>
          <p className="text-xs font-medium text-white/75">
            Total Dana Terkumpul
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold tracking-tight text-white tabular-nums">
            Rp {formatRupiah(totalSaved)}
          </p>
          <p className="mt-1 text-xs text-white/75 tabular-nums">
            dari total target Rp {formatRupiah(totalTarget)} ({overallPct}%)
          </p>
        </div>

        {/* Preset Quick Starts */}
        <div className="mt-5 border-t border-white/15 pt-4">
          <p className="text-[11px] font-medium text-white/75">
            Tambah cepat:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[
              { key: 'emergency_fund', label: 'Dana Darurat' },
              { key: 'vacation', label: 'Konser / Healing' },
              { key: 'gadget', label: 'Upgrade Gadget' },
              { key: 'custom', label: 'Target Lainnya' },
            ].map((preset) => (
              <button
                key={preset.key}
                type="button"
                disabled={migrationPending || isPending}
                onClick={() => openPreset(preset.key)}
                className="inline-flex min-h-[34px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                + {preset.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role="status"
          className={`rounded-[var(--radius-control)] border px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-danger/30 bg-danger-soft text-danger'
              : 'border-success/30 bg-success-soft text-success'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {/* Create / Edit Form */}
      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-text-primary">
              {form.editingId ? 'Edit Tujuan Keuangan' : 'Buat Tujuan Keuangan'}
            </h2>
            <button
              type="button"
              onClick={() => setIsFormOpen(false)}
              className="text-xs font-semibold text-text-secondary hover:text-text-primary"
            >
              Tutup
            </button>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="goal-title"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Nama Tujuan
              </label>
              <input
                id="goal-title"
                type="text"
                required
                maxLength={80}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Mis. Dana Darurat, DP Rumah"
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="goal-category"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Kategori
              </label>
              <select
                id="goal-category"
                value={form.category}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    category: e.target.value as GoalCategory,
                  }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              >
                {GOAL_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {GOAL_CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <RupiahInput
              label="Target Dana"
              value={form.targetAmount}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, targetAmount: val }))
              }
            />

            <RupiahInput
              label="Dana Terkumpul Saat Ini"
              value={form.currentAmount}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, currentAmount: val }))
              }
            />

            <div>
              <label
                htmlFor="goal-target-date"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Target Tanggal Tercapai (Opsional)
              </label>
              <input
                id="goal-target-date"
                type="date"
                value={form.targetDate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, targetDate: e.target.value }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="goal-notes"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Catatan (Opsional)
              </label>
              <input
                id="goal-notes"
                type="text"
                maxLength={240}
                value={form.notes}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, notes: e.target.value }))
                }
                placeholder="Mis. Simpan di RDPU / tabungan terpisah"
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={isPending}
              onClick={() => setIsFormOpen(false)}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border px-4 text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isPending}
              className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] bg-accent px-5 text-xs font-semibold text-white hover:bg-[#1E338C] disabled:opacity-50"
            >
              {isPending
                ? 'Menyimpan...'
                : form.editingId
                  ? 'Simpan Perubahan'
                  : 'Simpan Tujuan'}
            </button>
          </div>
        </form>
      )}

      {/* Goals Grid */}
      {goals.length === 0 ? (
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-8 text-center">
          <p className="text-sm font-bold text-text-primary">
            Belum ada tujuan keuangan
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-text-secondary">
            Mulai dari Dana Darurat, DP Rumah, atau Liburan. FinPlannr otomatis
            menghitung berapa tabungan bulanan yang dibutuhkan biar targetmu
            tercapai tepat waktu.
          </p>
          {!migrationPending && (
            <button
              type="button"
              onClick={() => openPreset('emergency_fund')}
              className="mt-4 inline-flex min-h-[44px] items-center rounded-full bg-accent px-5 text-xs font-semibold text-white hover:bg-[#1E338C]"
            >
              Buat Dana Darurat Sekarang
            </button>
          )}
        </section>
      ) : (
        <div className="space-y-3">
          {goals.map((goal) => {
            const metrics = calculateGoalMetrics(goal);
            const isGoalBusy = busyGoalId === goal.id;
            const categoryEmoji: Record<GoalCategory, string> = {
              emergency_fund: '🛡️',
              home: '🏠',
              education: '🎓',
              investment: '📈',
              vacation: '🎟️',
              debt_free: '💳',
              custom: '🎯',
            };

            return (
              <article
                key={goal.id}
                className="rounded-2xl border border-border/80 bg-surface p-5 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-canvas text-lg"
                    >
                      {categoryEmoji[goal.category]}
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate font-display text-sm font-bold text-text-primary">
                        {goal.title}
                      </h3>
                      <p className="mt-0.5 text-xs text-text-secondary">
                        {metrics.isCompleted
                          ? 'Target sudah terpenuhi!'
                          : metrics.monthlyTargetNeeded !== null &&
                              metrics.monthsRemaining &&
                              metrics.monthsRemaining > 0
                            ? `Estimasi nabung Rp ${formatRupiah(metrics.monthlyTargetNeeded)}/bln`
                            : `Sisa Rp ${formatRupiah(metrics.remainingAmount)} lagi`}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isPending || isGoalBusy}
                      onClick={() => handleQuickAdd(goal.id, 250_000)}
                      className="inline-flex min-h-[34px] items-center rounded-xl bg-[#EEF1FF] px-3 text-xs font-bold text-accent transition-colors hover:bg-[#E0E6FF] disabled:opacity-50"
                    >
                      +250rb
                    </button>
                    <button
                      type="button"
                      disabled={isPending || isGoalBusy}
                      onClick={() => openEdit(goal)}
                      className="text-[11px] font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isPending || isGoalBusy}
                      onClick={() => handleDelete(goal)}
                      className="text-[11px] font-semibold text-status-danger hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>

                <div className="mt-4 flex items-baseline justify-between text-xs tabular-nums">
                  <span className="font-bold text-[#141E54]">
                    Rp {formatRupiah(goal.currentAmount)}
                  </span>
                  <span className="text-text-secondary">
                    {metrics.progressPct}% • Rp {formatRupiah(goal.targetAmount)}
                  </span>
                </div>

                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all ${
                      metrics.isCompleted ? 'bg-status-safe' : 'bg-accent'
                    }`}
                    style={{ width: `${metrics.progressPct}%` }}
                  />
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
