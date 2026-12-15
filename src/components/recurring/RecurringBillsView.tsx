'use client';

import { useState, useTransition } from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import {
  createRecurringBill,
  deleteRecurringBill,
  recordRecurringBillPayment,
  undoRecurringBillPayment,
} from '@/lib/actions/recurring';
import {
  getBillDueStatus,
  getCurrentJakartaPeriod,
  type RecurringBillDTO,
} from '@/lib/actions/recurring-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import { formatRupiah } from '@/lib/format/rupiah';

export interface RecurringBillsViewProps {
  initialBills: RecurringBillDTO[];
  wallets: WalletDTO[];
  migrationPending: boolean;
}

interface BillFormState {
  title: string;
  kind: 'expense' | 'income';
  amount: number;
  dueDay: number;
  walletId: string;
  hasTenor: boolean;
  totalInstallments: number;
  paidInstallments: number;
}

export function RecurringBillsView({
  initialBills,
  wallets,
  migrationPending,
}: RecurringBillsViewProps) {
  const { periodKey, day } = getCurrentJakartaPeriod();
  const [bills, setBills] = useState<RecurringBillDTO[]>(initialBills);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [form, setForm] = useState<BillFormState>(() => ({
    title: '',
    kind: 'expense',
    amount: 500_000,
    dueDay: 10,
    walletId: wallets[0]?.id ?? '',
    hasTenor: false,
    totalInstallments: 12,
    paidInstallments: 0,
  }));
  const [feedback, setFeedback] = useState<{
    type: 'error' | 'success';
    message: string;
  } | null>(null);
  const [busyBillId, setBusyBillId] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const walletNameById = new Map(wallets.map((w) => [w.id, w.name]));

  const expenseBills = bills.filter((b) => b.kind === 'expense');
  const totalMonthlyBills = expenseBills.reduce((s, b) => s + b.amount, 0);
  const paidThisMonth = expenseBills.filter(
    (b) => getBillDueStatus(b, periodKey, day) === 'paid',
  ).length;
  const pendingCount = expenseBills.filter((b) => {
    const st = getBillDueStatus(b, periodKey, day);
    return st === 'overdue' || st === 'due_soon' || st === 'upcoming';
  }).length;

  function openPreset(preset: {
    title: string;
    amount: number;
    dueDay: number;
    hasTenor: boolean;
    totalInstallments?: number;
  }) {
    setFeedback(null);
    setForm({
      title: preset.title,
      kind: 'expense',
      amount: preset.amount,
      dueDay: preset.dueDay,
      walletId: wallets[0]?.id ?? '',
      hasTenor: preset.hasTenor,
      totalInstallments: preset.totalInstallments ?? 12,
      paidInstallments: 0,
    });
    setIsFormOpen(true);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isPending) return;
    setFeedback(null);

    startTransition(async () => {
      const res = await createRecurringBill({
        title: form.title,
        kind: form.kind,
        amount: form.amount,
        dueDay: form.dueDay,
        walletId: form.walletId || null,
        totalInstallments: form.hasTenor ? form.totalInstallments : null,
        paidInstallments: form.hasTenor ? form.paidInstallments : 0,
      });

      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }

      setBills((prev) =>
        [...prev, res.bill].sort((a, b) => a.dueDay - b.dueDay),
      );
      setIsFormOpen(false);
      setFeedback({
        type: 'success',
        message: `Tagihan "${res.bill.title}" berhasil ditambahkan.`,
      });
    });
  }

  function handleRecordPayment(bill: RecurringBillDTO) {
    if (isPending || busyBillId) return;
    setFeedback(null);
    setBusyBillId(bill.id);

    startTransition(async () => {
      const res = await recordRecurringBillPayment(bill.id);
      setBusyBillId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }
      setBills((prev) =>
        prev.map((item) => (item.id === res.bill.id ? res.bill : item)),
      );
      setFeedback({
        type: 'success',
        message: bill.walletId
          ? `"${bill.title}" dicatat ke riwayat transaksi & saldo dompet diperbarui.`
          : `"${bill.title}" ditandai lunas untuk bulan ini.`,
      });
    });
  }

  function handleUndoPayment(bill: RecurringBillDTO) {
    if (isPending || busyBillId) return;
    setFeedback(null);
    setBusyBillId(bill.id);

    startTransition(async () => {
      const res = await undoRecurringBillPayment(bill.id);
      setBusyBillId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }
      setBills((prev) =>
        prev.map((item) => (item.id === res.bill.id ? res.bill : item)),
      );
      setFeedback({
        type: 'success',
        message: `Pembayaran "${bill.title}" bulan ini dibatalkan (saldo & tenor dikembalikan).`,
      });
    });
  }

  function handleDelete(bill: RecurringBillDTO) {
    if (isPending || busyBillId) return;
    setFeedback(null);
    setBusyBillId(bill.id);

    startTransition(async () => {
      const res = await deleteRecurringBill(bill.id);
      setBusyBillId(null);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.message });
        return;
      }
      setBills((prev) => prev.filter((item) => item.id !== bill.id));
      setFeedback({
        type: 'success',
        message: `"${bill.title}" dihapus dari daftar rutin.`,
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
            Tabel Tagihan Rutin & Kepemilikan belum aktif di database
          </p>
          <p className="mt-1 leading-relaxed text-text-secondary">
            Jalankan file migrasi{' '}
            <code className="rounded bg-surface px-1.5 py-0.5 font-mono text-[11px] text-text-primary">
              supabase/migrations/0010_ownership_scope_and_recurring.sql
            </code>{' '}
            di Supabase SQL Editor untuk mengaktifkan fitur ini.
          </p>
        </div>
      )}

      {/* Navy Summary Card */}
      <section className="rounded-2xl bg-gradient-to-br from-[#141E54] to-[#1D2B7A] p-6 text-white shadow-sm">
        <div>
          <p className="text-xs font-medium text-white/75">
            Total Tagihan Rutin / Bulan
          </p>
          <p className="mt-1 font-display text-3xl font-extrabold tracking-tight text-white tabular-nums">
            Rp {formatRupiah(totalMonthlyBills)}
          </p>
          <p className="mt-1 text-xs text-white/75">
            {paidThisMonth} lunas bulan ini • {pendingCount} menunggu bayar
          </p>
        </div>

        <div className="mt-5 border-t border-white/15 pt-4">
          <p className="text-[11px] font-medium text-white/75">
            Tambah cepat:
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {[
              {
                title: 'Bayar Kost',
                amount: 1_800_000,
                dueDay: 1,
                hasTenor: false,
              },
              {
                title: 'Spotify & Netflix',
                amount: 125_000,
                dueDay: 5,
                hasTenor: false,
              },
              {
                title: 'Internet / WiFi',
                amount: 275_000,
                dueDay: 20,
                hasTenor: false,
              },
              {
                title: 'Tagihan PayLater',
                amount: 450_000,
                dueDay: 25,
                hasTenor: true,
                totalInstallments: 6,
              },
              {
                title: '',
                label: 'Tagihan Lainnya',
                amount: 500_000,
                dueDay: 10,
                hasTenor: false,
              },
            ].map((preset) => (
              <button
                key={preset.label ?? preset.title}
                type="button"
                disabled={migrationPending || isPending}
                onClick={() => openPreset(preset)}
                className="inline-flex min-h-[34px] items-center rounded-full border border-white/20 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                + {preset.label ?? preset.title}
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

      {isFormOpen && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-[var(--radius-card)] border border-border bg-surface p-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-text-primary">
              Tambah Tagihan Rutin / Cicilan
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
                htmlFor="bill-title"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Nama Tagihan / Cicilan
              </label>
              <input
                id="bill-title"
                type="text"
                required
                maxLength={80}
                value={form.title}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, title: e.target.value }))
                }
                placeholder="Mis. KPR Rumah, Listrik PLN, Netflix"
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <RupiahInput
              label="Nominal Bulanan"
              value={form.amount}
              onChange={(val) =>
                setForm((prev) => ({ ...prev, amount: val }))
              }
            />

            <div>
              <label
                htmlFor="bill-due-day"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Tanggal Jatuh Tempo (1–31)
              </label>
              <input
                id="bill-due-day"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={2}
                required
                value={form.dueDay}
                onKeyDown={(e) => {
                  if (
                    !e.ctrlKey &&
                    !e.metaKey &&
                    !e.altKey &&
                    e.key.length === 1 &&
                    !/^\d$/.test(e.key)
                  ) {
                    e.preventDefault();
                  }
                }}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '');
                  const parsed = digits ? Number.parseInt(digits, 10) : 1;
                  setForm((prev) => ({
                    ...prev,
                    dueDay: Math.max(1, Math.min(31, parsed)),
                  }));
                }}
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="bill-wallet"
                className="mb-1.5 block text-xs font-semibold text-text-primary"
              >
                Dompet Pembayaran (Untuk Catat 1-Klik)
              </label>
              <select
                id="bill-wallet"
                value={form.walletId}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, walletId: e.target.value }))
                }
                className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              >
                <option value="">Tandai lunas saja (tanpa potong saldo)</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-[var(--radius-control)] border border-border bg-canvas p-3.5">
            <label className="flex items-center gap-2 text-xs font-semibold text-text-primary">
              <input
                type="checkbox"
                checked={form.hasTenor}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, hasTenor: e.target.checked }))
                }
                className="h-4 w-4 rounded border-border accent-accent"
              />
              <span>Punya tenor cicilan (lacak sisa bulan)</span>
            </label>

            {form.hasTenor && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="bill-total-tenor"
                    className="mb-1 block text-xs text-text-secondary"
                  >
                    Total Tenor (bulan)
                  </label>
                  <input
                    id="bill-total-tenor"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={3}
                    value={form.totalInstallments}
                    onKeyDown={(e) => {
                      if (
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.altKey &&
                        e.key.length === 1 &&
                        !/^\d$/.test(e.key)
                      ) {
                        e.preventDefault();
                      }
                    }}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      const parsed = digits ? Number.parseInt(digits, 10) : 1;
                      const clampedTotal = Math.max(1, Math.min(600, parsed));
                      setForm((prev) => ({
                        ...prev,
                        totalInstallments: clampedTotal,
                        paidInstallments: Math.min(
                          prev.paidInstallments,
                          clampedTotal,
                        ),
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary"
                  />
                </div>
                <div>
                  <label
                    htmlFor="bill-paid-tenor"
                    className="mb-1 block text-xs text-text-secondary"
                  >
                    Sudah Dibayar (bulan)
                  </label>
                  <input
                    id="bill-paid-tenor"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={3}
                    value={form.paidInstallments}
                    onKeyDown={(e) => {
                      if (
                        !e.ctrlKey &&
                        !e.metaKey &&
                        !e.altKey &&
                        e.key.length === 1 &&
                        !/^\d$/.test(e.key)
                      ) {
                        e.preventDefault();
                      }
                    }}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '');
                      const parsed = digits ? Number.parseInt(digits, 10) : 0;
                      setForm((prev) => ({
                        ...prev,
                        paidInstallments: Math.max(
                          0,
                          Math.min(prev.totalInstallments, parsed),
                        ),
                      }));
                    }}
                    className="min-h-[40px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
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
              {isPending ? 'Menyimpan...' : 'Simpan Tagihan'}
            </button>
          </div>
        </form>
      )}

      {bills.length === 0 ? (
        <section className="rounded-[var(--radius-card)] border border-border bg-surface p-8 text-center">
          <p className="text-sm font-bold text-text-primary">
            Belum ada tagihan rutin atau cicilan
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-text-secondary">
            Tambahkan KPR, cicilan kendaraan, listrik, atau internet agar tidak
            lupa tanggal jatuh tempo dan bisa dicatat 1-klik tiap bulan.
          </p>
        </section>
      ) : (
        <div className="space-y-3">
          {bills.map((bill) => {
            const status = getBillDueStatus(bill, periodKey, day);
            const isBusy = busyBillId === bill.id;
            const tenorPct =
              bill.totalInstallments && bill.totalInstallments > 0
                ? Math.min(
                    100,
                    Math.round(
                      (bill.paidInstallments / bill.totalInstallments) * 100,
                    ),
                  )
                : null;

            return (
              <article
                key={bill.id}
                className="rounded-2xl border border-border/80 bg-surface p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="truncate font-display text-sm font-bold text-text-primary">
                      {bill.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-text-secondary tabular-nums">
                      Jatuh tempo Tgl {bill.dueDay} • Rp{' '}
                      {formatRupiah(bill.amount)}
                      {bill.walletId && walletNameById.get(bill.walletId)
                        ? ` • ${walletNameById.get(bill.walletId)}`
                        : ''}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {status === 'paid' || status === 'completed' ? (
                      <>
                        <span className="inline-flex min-h-[34px] items-center rounded-xl bg-emerald-50 px-3 text-xs font-bold text-status-safe">
                          Lunas ✓
                        </span>
                        {status === 'paid' && (
                          <button
                            type="button"
                            disabled={isPending || isBusy}
                            onClick={() => handleUndoPayment(bill)}
                            className="inline-flex min-h-[34px] items-center rounded-xl border border-border bg-canvas px-2.5 text-[11px] font-semibold text-text-secondary transition-colors hover:border-accent/40 hover:text-accent disabled:opacity-40"
                          >
                            {isBusy ? '...' : 'Undo'}
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={isPending || isBusy}
                        onClick={() => handleRecordPayment(bill)}
                        className="inline-flex min-h-[36px] items-center rounded-xl bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#2938A3] disabled:opacity-40"
                      >
                        {isBusy ? 'Mencatat...' : 'Tandai Lunas'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isPending || isBusy}
                      onClick={() => handleDelete(bill)}
                      className="text-[11px] font-semibold text-status-danger hover:underline disabled:opacity-50"
                    >
                      Hapus
                    </button>
                  </div>
                </div>

                {bill.totalInstallments !== null && tenorPct !== null && (
                  <div className="mt-3">
                    <div className="flex items-center justify-between text-[11px] text-text-secondary tabular-nums">
                      <span>Tenor Cicilan</span>
                      <span className="font-semibold text-text-primary">
                        {bill.paidInstallments} / {bill.totalInstallments} bln
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${tenorPct}%` }}
                      />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
