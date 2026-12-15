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
      <section className="rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-5 text-white shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-white/75">
              Total Dana Terkumpul
            </p>
            <p className="mt-1 font-display text-3xl font-extrabold tracking-tight text-[#7EE2B8] tabular-nums">
              Rp {formatRupiah(totalSaved)}
            </p>
            <p className="mt-1 text-xs text-white/80 tabular-nums">
              dari total target Rp {formatRupiah(totalTarget)} ({overallPct}%)
            </p>
          </div>
          <button
            type="button"
            disabled={migrationPending || isPending}
            onClick={() => openPreset('custom')}
            className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-white/15 px-4 text-xs font-semibold text-white transition-colors hover:bg-white/25 disabled:opacity-50"
          >
            + Tambah Target
          </button>
        </div>

        {/* Preset Quick Starts */}
        <div className="mt-4 border-t border-white/15 pt-4">
          <p className="text-[11px] font-medium text-white/75">
            Tambah cepat:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[
              { key: 'emergency_fund', label: 'Dana Darurat' },
              { key: 'vacation', label: 'Konser / Healing' },
              { key: 'gadget', label: 'Upgrade Gadget' },
              { key: 'home', label: 'DP Rumah' },
            ].map((preset) => (
              <button
                key={preset.key}
                type="button"
                disabled={migrationPending || isPending}
                onClick={() => openPreset(preset.key)}
                className="inline-flex min-h-[34px] items-center rounded-full border border-white/20 bg-white/10 px-3 text-xs font-medium text-white transition-colors hover:bg-white/20 disabled:opacity-50"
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
        <div className="grid gap-4 md:grid-cols-2">
          {goals.map((goal) => {
            const metrics = calculateGoalMetrics(goal);
            const isGoalBusy = busyGoalId === goal.id;

            return (
              <article
                key={goal.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-border bg-surface p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block rounded-full bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                        {GOAL_CATEGORY_LABELS[goal.category]}
                      </span>
                      <h3 className="mt-2 truncate text-base font-bold text-text-primary">
                        {goal.title}
                      </h3>
                    </div>

                    <span
                      className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                        metrics.isCompleted
                          ? 'bg-success-soft text-success'
                          : 'bg-canvas text-text-secondary'
                      }`}
                    >
                      {metrics.isCompleted
                        ? 'Tercapai'
                        : `${metrics.progressPct}%`}
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className={`h-full rounded-full transition-all ${
                        metrics.isCompleted ? 'bg-[#3FBF8F]' : 'bg-[#263DA8]'
                      }`}
                      style={{ width: `${metrics.progressPct}%` }}
                    />
                  </div>

                  <div className="mt-2 flex items-baseline justify-between text-xs tabular-nums">
                    <span className="font-bold text-text-primary">
                      {formatRupiah(goal.currentAmount)}
                    </span>
                    <span className="text-text-secondary">
                      Target {formatRupiah(goal.targetAmount)}
                    </span>
                  </div>

                  {/* Monthly Target Calculator */}
                  <div className="mt-3 rounded-[var(--radius-control)] bg-canvas px-3 py-2.5 text-xs">
                    {metrics.isCompleted ? (
                      <p className="font-semibold text-success">
                        Target sudah terpenuhi!
                      </p>
                    ) : metrics.monthlyTargetNeeded !== null ? (
                      <p className="text-text-secondary">
                        {metrics.monthsRemaining && metrics.monthsRemaining > 0
                          ? `Perlu nabung `
                          : 'Jatuh tempo bulan ini — kurang '}
                        <span className="font-bold text-text-primary tabular-nums">
                          {formatRupiah(metrics.monthlyTargetNeeded)}
                          {metrics.monthsRemaining && metrics.monthsRemaining > 0
                            ? '/bln'
                            : ''}
                        </span>
                        {metrics.monthsRemaining && metrics.monthsRemaining > 0
                          ? ` (${metrics.monthsRemaining} bulan lagi)`
                          : ''}
                      </p>
                    ) : (
                      <p className="text-text-secondary">
                        Sisa{' '}
                        <span className="font-bold text-text-primary tabular-nums">
                          {formatRupiah(metrics.remainingAmount)}
                        </span>{' '}
                        lagi untuk tercapai
                      </p>
                    )}
                    {goal.notes && (
                      <p className="mt-1 text-[11px] text-text-secondary">
                        {goal.notes}
                      </p>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[250_000, 500_000, 1_000_000].map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        disabled={isPending || isGoalBusy}
                        onClick={() => handleQuickAdd(goal.id, amount)}
                        className="inline-flex min-h-[34px] items-center rounded-full border border-border bg-canvas px-2.5 text-[11px] font-semibold text-accent transition-colors hover:border-accent/40 disabled:opacity-50"
                      >
                        +{amount === 1_000_000 ? '1 jt' : `${amount / 1000}rb`}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isPending || isGoalBusy}
                      onClick={() => openEdit(goal)}
                      className="text-xs font-semibold text-text-secondary hover:text-text-primary disabled:opacity-50"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={isPending || isGoalBusy}
                      onClick={() => handleDelete(goal)}
                      className="text-xs font-semibold text-danger hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
