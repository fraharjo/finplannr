'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { AddWalletSheet } from '@/components/kekayaan/AddWalletSheet';
import { RupiahInput } from '@/components/RupiahInput';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import { recordTransaction } from '@/lib/actions/transactions';
import { parseQuickTransactionInput } from '@/lib/actions/quick-add-parser';
import {
  normalizeTransactionMode,
  type TransactionFormMode,
} from '@/lib/actions/transactions-rules';
import {
  WALLET_TYPE_LABELS,
  type WalletDTO,
  type WalletType,
} from '@/lib/actions/wallets-rules';
import { formatRupiah } from '@/lib/format/rupiah';

export interface NewTransactionViewProps {
  householdName: string;
  initialMode: TransactionFormMode;
  defaultTxDate: string;
  initialWallets: WalletDTO[];
  initialCreditCardDebtEntry: CashflowEntryDTO | null;
  cashflowCategories: CashflowCategoryDTO[];
  cashflowEntries: CashflowEntryDTO[];
}

type ManualFlowKind = 'expense' | 'income';
type ManualExpenseMethod = 'cash' | 'debit' | 'qris' | 'credit_card';

const MODE_TABS: ReadonlyArray<{ id: TransactionFormMode; label: string }> = [
  { id: 'manual', label: 'Input Manual' },
  { id: 'tarik-tunai', label: 'Tarik Tunai' },
  { id: 'bayar-cc', label: 'Bayar CC' },
];

const EXPENSE_METHODS: ReadonlyArray<{
  id: ManualExpenseMethod;
  label: string;
}> = [
  { id: 'cash', label: 'Tunai' },
  { id: 'debit', label: 'Debit' },
  { id: 'qris', label: 'QRIS' },
  { id: 'credit_card', label: 'Kartu Kredit' },
];

function formatSignedRupiah(amount: number): string {
  if (amount < 0) {
    return `-Rp ${formatRupiah(Math.abs(amount))}`;
  }
  return `Rp ${formatRupiah(amount)}`;
}

function pickPreferredWalletId(
  wallets: ReadonlyArray<WalletDTO>,
  preferredTypes: ReadonlyArray<WalletType>,
): string {
  const preferred = wallets.find((w) => preferredTypes.includes(w.type));
  return preferred?.id ?? wallets[0]?.id ?? '';
}

export function NewTransactionView({
  householdName,
  initialMode,
  defaultTxDate,
  initialWallets,
  initialCreditCardDebtEntry,
  cashflowCategories,
  cashflowEntries,
}: NewTransactionViewProps) {
  const walletSelectId = useId();
  const fromBankSelectId = useId();
  const toCashSelectId = useId();
  const cashflowEntrySelectId = useId();
  const noteInputId = useId();
  const dateInputId = useId();
  const errorId = useId();

  const searchParams = useSearchParams();
  const urlMode = searchParams?.get('mode') ?? null;
  const mode: TransactionFormMode =
    urlMode !== null ? normalizeTransactionMode(urlMode) : initialMode;

  const [wallets, setWallets] = useState<WalletDTO[]>(initialWallets);
  const [ccEntry, setCcEntry] = useState<CashflowEntryDTO | null>(
    initialCreditCardDebtEntry,
  );

  // Manual mode state
  const [manualKind, setManualKind] = useState<ManualFlowKind>('expense');
  const [expenseMethod, setExpenseMethod] =
    useState<ManualExpenseMethod>('qris');
  const [manualWalletId, setManualWalletId] = useState<string>(() =>
    pickPreferredWalletId(initialWallets, ['bank', 'ewallet', 'cash']),
  );
  const [manualScope, setManualScope] = useState<'shared' | 'personal'>(() => {
    const initialId = pickPreferredWalletId(initialWallets, [
      'bank',
      'ewallet',
      'cash',
    ]);
    const w = initialWallets.find((item) => item.id === initialId);
    return w?.scope === 'personal' || w?.scope === 'balance_only'
      ? 'personal'
      : 'shared';
  });
  const [selectedCashflowEntryId, setSelectedCashflowEntryId] =
    useState<string>('');

  // Tarik tunai state
  const bankWallets = useMemo(
    () => wallets.filter((w) => w.type === 'bank'),
    [wallets],
  );
  const cashWallets = useMemo(
    () => wallets.filter((w) => w.type === 'cash'),
    [wallets],
  );

  const [fromBankId, setFromBankId] = useState<string>(
    () => bankWallets[0]?.id ?? '',
  );
  const [toCashId, setToCashId] = useState<string>(
    () => cashWallets[0]?.id ?? '',
  );
  const [adminFee, setAdminFee] = useState<number>(0);

  // Bayar CC state
  const [ccFromBankId, setCcFromBankId] = useState<string>(
    () => bankWallets[0]?.id ?? '',
  );

  // Shared fields
  const [quickAddText, setQuickAddText] = useState<string>('');
  const [amount, setAmount] = useState<number>(0);
  const [note, setNote] = useState<string>('');
  const [txDate, setTxDate] = useState<string>(defaultTxDate);

  // UI feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [addWalletModal, setAddWalletModal] = useState<{
    isOpen: boolean;
    initialType: WalletType;
  }>({ isOpen: false, initialType: 'bank' });

  const effectiveManualWalletId = useMemo(() => {
    if (wallets.some((w) => w.id === manualWalletId)) {
      return manualWalletId;
    }
    return wallets[0]?.id ?? '';
  }, [wallets, manualWalletId]);

  const effectiveFromBankId = useMemo(() => {
    if (bankWallets.some((w) => w.id === fromBankId)) {
      return fromBankId;
    }
    return bankWallets[0]?.id ?? '';
  }, [bankWallets, fromBankId]);

  const effectiveToCashId = useMemo(() => {
    if (cashWallets.some((w) => w.id === toCashId)) {
      return toCashId;
    }
    return cashWallets[0]?.id ?? '';
  }, [cashWallets, toCashId]);

  const effectiveCcBankId = useMemo(() => {
    if (bankWallets.some((w) => w.id === ccFromBankId)) {
      return ccFromBankId;
    }
    return bankWallets[0]?.id ?? '';
  }, [bankWallets, ccFromBankId]);

  const groupedCashflowEntries = useMemo(() => {
    const isIncome = mode === 'manual' && manualKind === 'income';
    const relevantCats = cashflowCategories.filter((cat) =>
      isIncome ? cat.resumeBucket === 'income' : cat.resumeBucket !== 'income',
    );
    return relevantCats
      .map((cat) => ({
        category: cat,
        items: cashflowEntries.filter(
          (e) => !e.isDeleted && e.categoryId === cat.id,
        ),
      }))
      .filter((group) => group.items.length > 0);
  }, [cashflowCategories, cashflowEntries, mode, manualKind]);

  const quickAddPreview = useMemo(() => {
    if (!quickAddText.trim()) return null;
    return parseQuickTransactionInput(
      quickAddText,
      wallets,
      cashflowCategories,
      cashflowEntries,
    );
  }, [quickAddText, wallets, cashflowCategories, cashflowEntries]);

  function applyQuickAdd() {
    if (!quickAddPreview) return;
    setErrorMessage(null);
    setSuccessMessage(null);
    setManualKind(quickAddPreview.kind);
    if (quickAddPreview.kind === 'expense' && quickAddPreview.paymentMethod) {
      setExpenseMethod(quickAddPreview.paymentMethod);
    }
    if (quickAddPreview.walletId) {
      setManualWalletId(quickAddPreview.walletId);
      const matchedWallet = wallets.find(
        (w) => w.id === quickAddPreview.walletId,
      );
      if (
        matchedWallet?.scope === 'personal' ||
        matchedWallet?.scope === 'balance_only'
      ) {
        setManualScope('personal');
      } else {
        setManualScope('shared');
      }
    }
    if (quickAddPreview.amount !== null && quickAddPreview.amount > 0) {
      setAmount(quickAddPreview.amount);
    }
    if (quickAddPreview.entryId) {
      setSelectedCashflowEntryId(quickAddPreview.entryId);
    }
    if (quickAddPreview.note) {
      setNote(quickAddPreview.note);
    }
  }

  function handleModeSwitch(nextMode: TransactionFormMode) {
    setErrorMessage(null);
    setSuccessMessage(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('mode', nextMode);
      window.history.replaceState(null, '', url.toString());
    }
  }

  function handleManualKindSwitch(nextKind: ManualFlowKind) {
    setManualKind(nextKind);
    setSelectedCashflowEntryId('');
    setErrorMessage(null);
    setSuccessMessage(null);
  }

  function handleExpenseMethodSelect(method: ManualExpenseMethod) {
    setExpenseMethod(method);
    setErrorMessage(null);
    if (method === 'cash') {
      const preferred = pickPreferredWalletId(wallets, ['cash']);
      if (preferred) {
        setManualWalletId(preferred);
      }
    } else if (method === 'debit') {
      const preferred = pickPreferredWalletId(wallets, ['bank']);
      if (preferred) {
        setManualWalletId(preferred);
      }
    } else if (method === 'qris') {
      const preferred = pickPreferredWalletId(wallets, ['ewallet', 'bank']);
      if (preferred) {
        setManualWalletId(preferred);
      }
    }
  }

  function handleWalletAdded(wallet: WalletDTO) {
    setWallets((prev) => [...prev, wallet]);
    if (wallet.type === 'bank') {
      setFromBankId(wallet.id);
      setCcFromBankId(wallet.id);
    } else if (wallet.type === 'cash') {
      setToCashId(wallet.id);
    }
    setManualWalletId(wallet.id);
    setErrorMessage(null);
  }

  function applyUpdatedWallet(updated: WalletDTO | undefined) {
    if (!updated) {
      return;
    }
    setWallets((prev) =>
      prev.map((w) => (w.id === updated.id ? updated : w)),
    );
  }

  function applyUpdatedCcEntry(updated: CashflowEntryDTO | undefined) {
    if (!updated) {
      return;
    }
    setCcEntry(updated.isDeleted ? null : updated);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) {
      return;
    }

    if (amount <= 0) {
      setErrorMessage('Nominal transaksi harus lebih dari Rp 0.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      if (mode === 'manual') {
        if (manualKind === 'income') {
          const targetWallet = wallets.find(
            (w) => w.id === effectiveManualWalletId,
          );
          if (!targetWallet) {
            setErrorMessage('Tambahkan atau pilih dompet tujuan terlebih dahulu.');
            return;
          }

          const res = await recordTransaction({
            kind: 'income',
            walletId: targetWallet.id,
            amount,
            expectedWalletVersion: targetWallet.version,
            entryId: selectedCashflowEntryId || null,
            merchantOrNote: note || null,
            txDate,
            ...(manualScope === 'personal' ? { scope: 'personal' } : {}),
          });

          if (!res.ok) {
            applyUpdatedWallet(res.wallet);
            setErrorMessage(res.error ?? 'Gagal mencatat pemasukan.');
            return;
          }

          applyUpdatedWallet(res.wallet);
          setAmount(0);
          setNote('');
          setSelectedCashflowEntryId('');
          setSuccessMessage(
            `Pemasukan Rp ${formatRupiah(amount)} berhasil ditambahkan ke ${targetWallet.name}.`,
          );
          return;
        }

        // Manual Expense
        if (expenseMethod === 'credit_card') {
          const res = await recordTransaction({
            kind: 'expense',
            paymentMethod: 'credit_card',
            amount,
            targetEntryId: ccEntry?.id ?? null,
            expectedEntryVersion: ccEntry?.version,
            entryId: selectedCashflowEntryId || null,
            merchantOrNote: note || null,
            txDate,
            ...(manualScope === 'personal' ? { scope: 'personal' } : {}),
          });

          if (!res.ok) {
            applyUpdatedCcEntry(res.targetEntry);
            setErrorMessage(
              res.error ?? 'Gagal mencatat pengeluaran kartu kredit.',
            );
            return;
          }

          applyUpdatedCcEntry(res.targetEntry);
          setAmount(0);
          setNote('');
          setSelectedCashflowEntryId('');
          setSuccessMessage(
            `Pengeluaran kartu kredit Rp ${formatRupiah(amount)} dicatat. Tagihan Kartu Kredit diperbarui.`,
          );
          return;
        }

        const sourceWallet = wallets.find(
          (w) => w.id === effectiveManualWalletId,
        );
        if (!sourceWallet) {
          setErrorMessage('Tambahkan atau pilih dompet pembayaran terlebih dahulu.');
          return;
        }

        const res = await recordTransaction({
          kind: 'expense',
          paymentMethod: expenseMethod,
          walletId: sourceWallet.id,
          amount,
          expectedWalletVersion: sourceWallet.version,
          entryId: selectedCashflowEntryId || null,
          merchantOrNote: note || null,
          txDate,
          ...(manualScope === 'personal' ? { scope: 'personal' } : {}),
        });

        if (!res.ok) {
          applyUpdatedWallet(res.wallet);
          setErrorMessage(res.error ?? 'Gagal mencatat pengeluaran.');
          return;
        }

        applyUpdatedWallet(res.wallet);
        setAmount(0);
        setNote('');
        setSelectedCashflowEntryId('');
        setSuccessMessage(
          `Pengeluaran Rp ${formatRupiah(amount)} dari ${sourceWallet.name} berhasil dicatat.`,
        );
        return;
      }

      if (mode === 'tarik-tunai') {
        const bankWallet = bankWallets.find((w) => w.id === effectiveFromBankId);
        const cashWallet = cashWallets.find((w) => w.id === effectiveToCashId);
        if (!bankWallet || !cashWallet) {
          setErrorMessage(
            'Tarik tunai membutuhkan minimal 1 rekening bank dan 1 dompet kas tunai.',
          );
          return;
        }

        const res = await recordTransaction({
          kind: 'transfer',
          fromWalletId: bankWallet.id,
          toWalletId: cashWallet.id,
          amount,
          adminFee,
          expectedFromWalletVersion: bankWallet.version,
          expectedToWalletVersion: cashWallet.version,
          merchantOrNote: note || null,
          txDate,
        });

        if (!res.ok) {
          applyUpdatedWallet(res.wallet);
          applyUpdatedWallet(res.targetWallet);
          setErrorMessage(res.error ?? 'Gagal mencatat tarik tunai.');
          return;
        }

        applyUpdatedWallet(res.wallet);
        applyUpdatedWallet(res.targetWallet);
        const feeText =
          adminFee > 0
            ? ` dan biaya admin Rp ${formatRupiah(adminFee)} dicatat sebagai pengeluaran`
            : '';
        setAmount(0);
        setAdminFee(0);
        setNote('');
        setSuccessMessage(
          `Tarik tunai Rp ${formatRupiah(amount)} dari ${bankWallet.name} ke ${cashWallet.name} berhasil dicatat${feeText}.`,
        );
        return;
      }

      // mode === 'bayar-cc'
      const bankWallet = bankWallets.find((w) => w.id === effectiveCcBankId);
      if (!bankWallet) {
        setErrorMessage(
          'Pembayaran kartu kredit membutuhkan minimal 1 rekening bank.',
        );
        return;
      }

      const res = await recordTransaction({
        kind: 'cc_payment',
        fromWalletId: bankWallet.id,
        amount,
        targetEntryId: ccEntry?.id ?? null,
        expectedWalletVersion: bankWallet.version,
        expectedEntryVersion: ccEntry?.version,
        merchantOrNote: note || null,
        txDate,
      });

      if (!res.ok) {
        applyUpdatedWallet(res.wallet);
        applyUpdatedCcEntry(res.targetEntry);
        setErrorMessage(
          res.error ?? 'Gagal mencatat pembayaran kartu kredit.',
        );
        return;
      }

      applyUpdatedWallet(res.wallet);
      applyUpdatedCcEntry(res.targetEntry);
      setAmount(0);
      setNote('');
      setSuccessMessage(
        `Pembayaran kartu kredit Rp ${formatRupiah(amount)} dari ${bankWallet.name} berhasil dicatat tanpa menghitung pengeluaran dua kali.`,
      );
    } catch {
      setErrorMessage('Terjadi kesalahan jaringan. Silakan coba lagi.');
    } finally {
      setIsSubmitting(false);
    }
  }

  const currentCcDebt = ccEntry?.amount ?? 0;

  return (
    <AppShell
      title="Catat Transaksi"
      subtitle={householdName}
      headerAction={
        <Link
          href="/kekayaan"
          className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-border bg-canvas px-3 text-xs font-semibold text-text-primary transition-colors hover:border-accent/40 hover:text-accent"
        >
          Neraca
        </Link>
      }
    >
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div
          role="tablist"
          aria-label="Mode pencatatan transaksi"
          className="grid grid-cols-3 gap-1.5 rounded-[var(--radius-card)] border border-border bg-surface p-1.5"
        >
          {MODE_TABS.map((tab) => {
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => handleModeSwitch(tab.id)}
                className={[
                  'min-h-[44px] rounded-[var(--radius-control)] px-2 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-accent text-white'
                    : 'text-text-secondary hover:bg-canvas hover:text-text-primary',
                ].join(' ')}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Confirmation Banner */}
        {successMessage && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-[var(--radius-card)] border border-status-safe/30 bg-[#ECFDF5] p-3.5 text-xs text-[#065F46]"
          >
            <p className="font-semibold leading-relaxed">{successMessage}</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Link
                href="/kekayaan"
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-[#065F46]/30 bg-surface px-3 font-semibold text-[#065F46] hover:bg-canvas"
              >
                Lihat Saldo &amp; Neraca
              </Link>
              <Link
                href="/cashflow"
                className="inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] border border-[#065F46]/30 bg-surface px-3 font-semibold text-[#065F46] hover:bg-canvas"
              >
                Ke Cashflow
              </Link>
            </div>
          </div>
        )}

        {/* Form Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-[var(--radius-card)] border border-border bg-surface p-4 space-y-4"
        >
          {mode === 'manual' && (
            <>
              <div className="rounded-[var(--radius-control)] border border-accent/25 bg-canvas p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="quick-add-chat"
                    className="text-xs font-bold text-text-primary"
                  >
                    Catat Cepat ala Chat
                  </label>
                  <span className="text-[11px] font-medium text-accent">
                    Otomatis isi form
                  </span>
                </div>
                <div className="mt-2 flex gap-2">
                  <input
                    id="quick-add-chat"
                    type="text"
                    value={quickAddText}
                    onChange={(e) => setQuickAddText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        applyQuickAdd();
                      }
                    }}
                    placeholder="Contoh: beli kopi 35rb pakai BCA"
                    className="min-h-[42px] min-w-0 flex-1 rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!quickAddPreview}
                    onClick={applyQuickAdd}
                    className="inline-flex min-h-[42px] shrink-0 items-center rounded-[var(--radius-control)] bg-accent px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#1E338C] disabled:opacity-40"
                  >
                    Terapkan
                  </button>
                </div>
                {quickAddPreview && (
                  <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                    <span className="rounded-full bg-surface px-2.5 py-0.5 font-semibold text-text-primary">
                      {quickAddPreview.kind === 'income'
                        ? 'Pemasukan'
                        : 'Pengeluaran'}
                    </span>
                    {quickAddPreview.amount !== null && (
                      <span className="rounded-full bg-surface px-2.5 py-0.5 font-semibold text-accent tabular-nums">
                        Rp {formatRupiah(quickAddPreview.amount)}
                      </span>
                    )}
                    {quickAddPreview.walletName && (
                      <span className="rounded-full bg-surface px-2.5 py-0.5 font-medium text-text-secondary">
                        {quickAddPreview.walletName}
                      </span>
                    )}
                    {quickAddPreview.entryName && (
                      <span className="rounded-full bg-surface px-2.5 py-0.5 font-medium text-text-secondary">
                        {quickAddPreview.entryName}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Jenis transaksi
                </span>
                <div
                  role="group"
                  aria-label="Jenis transaksi manual"
                  className="grid grid-cols-2 gap-1.5 rounded-[var(--radius-control)] border border-border bg-canvas p-1"
                >
                  <button
                    type="button"
                    aria-pressed={manualKind === 'expense'}
                    onClick={() => handleManualKindSwitch('expense')}
                    className={[
                      'min-h-[44px] rounded-[7px] text-xs font-semibold transition-colors',
                      manualKind === 'expense'
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary',
                    ].join(' ')}
                  >
                    Pengeluaran
                  </button>
                  <button
                    type="button"
                    aria-pressed={manualKind === 'income'}
                    onClick={() => handleManualKindSwitch('income')}
                    className={[
                      'min-h-[44px] rounded-[7px] text-xs font-semibold transition-colors',
                      manualKind === 'income'
                        ? 'bg-surface text-accent shadow-xs'
                        : 'text-text-secondary hover:text-text-primary',
                    ].join(' ')}
                  >
                    Pemasukan
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-1.5 block text-xs font-medium text-text-secondary">
                  Kepemilikan transaksi
                </span>
                <div
                  role="group"
                  aria-label="Kepemilikan transaksi"
                  className="grid grid-cols-2 gap-1.5 rounded-[var(--radius-control)] border border-border bg-canvas p-1"
                >
                  {(
                    [
                      { id: 'shared', label: 'Bersama' },
                      { id: 'personal', label: 'Pribadi' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={manualScope === opt.id}
                      onClick={() => setManualScope(opt.id)}
                      className={[
                        'min-h-[40px] rounded-[7px] text-xs font-semibold transition-colors',
                        manualScope === opt.id
                          ? 'bg-surface text-accent shadow-xs'
                          : 'text-text-secondary hover:text-text-primary',
                      ].join(' ')}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {manualKind === 'expense' && (
                <div>
                  <span className="mb-1.5 block text-xs font-medium text-text-secondary">
                    Metode pembayaran
                  </span>
                  <div
                    role="group"
                    aria-label="Pilih metode pembayaran"
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4"
                  >
                    {EXPENSE_METHODS.map((method) => {
                      const active = expenseMethod === method.id;
                      return (
                        <button
                          key={method.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleExpenseMethodSelect(method.id)}
                          className={[
                            'min-h-[44px] rounded-[var(--radius-control)] border px-2 text-xs font-semibold transition-colors',
                            active
                              ? 'border-accent bg-[#EFF6FF] text-accent'
                              : 'border-border bg-canvas text-text-primary hover:border-accent/40',
                          ].join(' ')}
                        >
                          {method.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {manualKind === 'expense' && expenseMethod === 'credit_card' ? (
                <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-text-secondary">
                      Utang Kartu Kredit tercatat
                    </span>
                    <span className="font-bold text-text-primary tabular-nums">
                      Rp {formatRupiah(currentCcDebt)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-text-secondary">
                    Pengeluaran kartu kredit akan menambah saldo Utang Jangka Pendek (Kartu Kredit) tanpa memotong saldo dompet.
                  </p>
                </div>
              ) : (
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label
                      htmlFor={walletSelectId}
                      className="text-xs font-medium text-text-secondary"
                    >
                      {manualKind === 'income'
                        ? 'Masuk ke dompet'
                        : 'Sumber dompet'}
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setAddWalletModal({
                          isOpen: true,
                          initialType:
                            expenseMethod === 'cash' ? 'cash' : 'bank',
                        })
                      }
                      className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
                    >
                      + Tambah dompet
                    </button>
                  </div>

                  {wallets.length === 0 ? (
                    <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas p-3 text-xs text-text-secondary">
                      <p>
                        Belum ada dompet. Tambahkan kas tunai, rekening bank, atau e-wallet untuk mencatat transaksi ini.
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          setAddWalletModal({
                            isOpen: true,
                            initialType: 'bank',
                          })
                        }
                        className="mt-2 inline-flex min-h-[44px] items-center rounded-[var(--radius-control)] bg-accent px-3 text-xs font-semibold text-white hover:bg-[#1E3A8A]"
                      >
                        + Buat Dompet Pertama
                      </button>
                    </div>
                  ) : (
                    <select
                      id={walletSelectId}
                      value={effectiveManualWalletId}
                      onChange={(event) => {
                        const nextId = event.target.value;
                        setManualWalletId(nextId);
                        const w = wallets.find((item) => item.id === nextId);
                        setManualScope(
                          w?.scope === 'personal' || w?.scope === 'balance_only'
                            ? 'personal'
                            : 'shared',
                        );
                      }}
                      className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
                    >
                      {wallets.map((wallet) => (
                        <option key={wallet.id} value={wallet.id}>
                          {wallet.name} ({WALLET_TYPE_LABELS[wallet.type]}) -{' '}
                          {formatSignedRupiah(wallet.balance)}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              <RupiahInput
                label="Nominal"
                value={amount}
                onChange={(next) => {
                  setAmount(next);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
              />

              {groupedCashflowEntries.length > 0 && (
                <div>
                  <label
                    htmlFor={cashflowEntrySelectId}
                    className="mb-1.5 block text-xs font-medium text-text-secondary"
                  >
                    Tautkan ke pos Cashflow (opsional)
                  </label>
                  <select
                    id={cashflowEntrySelectId}
                    value={selectedCashflowEntryId}
                    onChange={(event) =>
                      setSelectedCashflowEntryId(event.target.value)
                    }
                    className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
                  >
                    <option value="">Tidak ditautkan</option>
                    {groupedCashflowEntries.map((group) => (
                      <optgroup
                        key={group.category.id}
                        label={group.category.groupLabel}
                      >
                        {group.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              )}
            </>
          )}

          {mode === 'tarik-tunai' && (
            <>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor={fromBankSelectId}
                    className="text-xs font-medium text-text-secondary"
                  >
                    Dari rekening bank
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddWalletModal({ isOpen: true, initialType: 'bank' })
                    }
                    className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
                  >
                    + Tambah bank
                  </button>
                </div>

                {bankWallets.length === 0 ? (
                  <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas p-3 text-xs text-text-secondary">
                    Belum ada dompet jenis Rekening Bank. Tambahkan rekening bank terlebih dahulu.
                  </div>
                ) : (
                  <select
                    id={fromBankSelectId}
                    value={effectiveFromBankId}
                    onChange={(event) => setFromBankId(event.target.value)}
                    className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
                  >
                    {bankWallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name} ({formatSignedRupiah(wallet.balance)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor={toCashSelectId}
                    className="text-xs font-medium text-text-secondary"
                  >
                    Ke kas tunai
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddWalletModal({ isOpen: true, initialType: 'cash' })
                    }
                    className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
                  >
                    + Tambah kas tunai
                  </button>
                </div>

                {cashWallets.length === 0 ? (
                  <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas p-3 text-xs text-text-secondary">
                    Belum ada dompet jenis Kas Tunai. Tambahkan dompet kas tunai terlebih dahulu.
                  </div>
                ) : (
                  <select
                    id={toCashSelectId}
                    value={effectiveToCashId}
                    onChange={(event) => setToCashId(event.target.value)}
                    className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
                  >
                    {cashWallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name} ({formatSignedRupiah(wallet.balance)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <RupiahInput
                label="Nominal tarik tunai"
                value={amount}
                onChange={(next) => {
                  setAmount(next);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
              />

              <RupiahInput
                label="Biaya admin bank (opsional)"
                value={adminFee}
                onChange={setAdminFee}
                helperText="Nominal tarik tunai tidak dihitung sebagai pengeluaran. Hanya biaya admin (> Rp 0) yang dicatat sebagai pengeluaran."
              />

              <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">
                    Rekening bank berkurang
                  </span>
                  <span className="font-bold text-text-primary tabular-nums">
                    Rp {formatRupiah(amount + adminFee)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">
                    Kas tunai bertambah
                  </span>
                  <span className="font-bold text-[#065F46] tabular-nums">
                    Rp {formatRupiah(amount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">
                    Pengeluaran tercatat
                  </span>
                  <span className="font-semibold text-text-primary tabular-nums">
                    {adminFee > 0 ? `Rp ${formatRupiah(adminFee)}` : 'Rp 0 (bukan pengeluaran)'}
                  </span>
                </div>
              </div>
            </>
          )}

          {mode === 'bayar-cc' && (
            <>
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor={fromBankSelectId}
                    className="text-xs font-medium text-text-secondary"
                  >
                    Bayar dari rekening bank
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setAddWalletModal({ isOpen: true, initialType: 'bank' })
                    }
                    className="inline-flex min-h-[44px] items-center px-1 text-xs font-semibold text-accent hover:underline"
                  >
                    + Tambah bank
                  </button>
                </div>

                {bankWallets.length === 0 ? (
                  <div className="rounded-[var(--radius-control)] border border-dashed border-border bg-canvas p-3 text-xs text-text-secondary">
                    Belum ada dompet jenis Rekening Bank. Tambahkan rekening bank untuk membayar tagihan kartu kredit.
                  </div>
                ) : (
                  <select
                    id={fromBankSelectId}
                    value={effectiveCcBankId}
                    onChange={(event) => setCcFromBankId(event.target.value)}
                    className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
                  >
                    {bankWallets.map((wallet) => (
                      <option key={wallet.id} value={wallet.id}>
                        {wallet.name} ({formatSignedRupiah(wallet.balance)})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-text-secondary">
                    Tagihan Kartu Kredit saat ini
                  </span>
                  <span className="font-bold text-text-primary tabular-nums">
                    Rp {formatRupiah(currentCcDebt)}
                  </span>
                </div>
              </div>

              <RupiahInput
                label="Nominal pembayaran"
                value={amount}
                onChange={(next) => {
                  setAmount(next);
                  if (errorMessage) {
                    setErrorMessage(null);
                  }
                }}
              />

              <div className="rounded-[var(--radius-control)] border border-border bg-canvas px-3.5 py-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-text-secondary">
                    Sisa tagihan Kartu Kredit setelah bayar
                  </span>
                  <span className="font-bold text-text-primary tabular-nums">
                    Rp {formatRupiah(Math.max(0, currentCcDebt - amount))}
                  </span>
                </div>
                <p className="text-text-secondary leading-relaxed">
                  Pembayaran kartu kredit memindahkan dana untuk melunasi utang dan tidak dihitung sebagai pengeluaran baru.
                </p>
              </div>
            </>
          )}

          {/* Shared Note & Date */}
          <div>
            <label
              htmlFor={noteInputId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Catatan / merchant (opsional)
            </label>
            <input
              id={noteInputId}
              type="text"
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={160}
              placeholder={
                mode === 'tarik-tunai'
                  ? 'Contoh: ATM BCA'
                  : mode === 'bayar-cc'
                    ? 'Contoh: Pelunasan tagihan bulan ini'
                    : 'Contoh: Belanja sayur, Gaji, Kopi'
              }
              className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary placeholder:text-text-secondary/70 focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label
              htmlFor={dateInputId}
              className="mb-1.5 block text-xs font-medium text-text-secondary"
            >
              Tanggal transaksi
            </label>
            <input
              id={dateInputId}
              type="date"
              value={txDate}
              onChange={(event) => setTxDate(event.target.value)}
              className="min-h-[44px] w-full rounded-[var(--radius-control)] border border-border bg-surface px-3 text-sm font-medium text-text-primary focus:border-accent focus:outline-none"
            />
          </div>

          {errorMessage && (
            <p
              id={errorId}
              role="alert"
              className="rounded-[var(--radius-control)] border border-status-danger/30 bg-[#FEF2F2] px-3 py-2 text-xs font-medium text-[#991B1B]"
            >
              {errorMessage}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="min-h-[44px] w-full rounded-[var(--radius-control)] bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1E3A8A] disabled:opacity-60"
          >
            {isSubmitting
              ? 'Menyimpan...'
              : mode === 'tarik-tunai'
                ? 'Catat Tarik Tunai'
                : mode === 'bayar-cc'
                  ? 'Catat Pembayaran Kartu Kredit'
                  : manualKind === 'income'
                    ? 'Simpan Pemasukan'
                    : 'Simpan Pengeluaran'}
          </button>
        </form>
      </div>

      <AddWalletSheet
        isOpen={addWalletModal.isOpen}
        onClose={() =>
          setAddWalletModal((prev) => ({ ...prev, isOpen: false }))
        }
        existingWallets={wallets}
        initialType={addWalletModal.initialType}
        onWalletAdded={handleWalletAdded}
      />
    </AppShell>
  );
}
