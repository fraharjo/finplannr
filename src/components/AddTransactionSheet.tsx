'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { RupiahInput } from '@/components/RupiahInput';
import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from '@/lib/actions/entries-rules';
import { parseQuickTransactionInput } from '@/lib/actions/quick-add-parser';
import {
  getTransactionSheetContext,
  recordTransaction,
} from '@/lib/actions/transactions';
import type { WalletDTO } from '@/lib/actions/wallets-rules';
import { formatRupiah } from '@/lib/format/rupiah';

export interface AddTransactionSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

type ModalTab = 'chat' | 'manual' | 'transfer';

const QUICK_CHIPS = [
  'Kopi 35rb gopay',
  'Makan siang 30rb',
  'Nabung 500rb bca',
] as const;

export function AddTransactionSheet({
  isOpen,
  onClose,
}: AddTransactionSheetProps) {
  const router = useRouter();
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [tab, setTab] = useState<ModalTab>('chat');
  const [wallets, setWallets] = useState<WalletDTO[]>([]);
  const [categories, setCategories] = useState<CashflowCategoryDTO[]>([]);
  const [entries, setEntries] = useState<CashflowEntryDTO[]>([]);
  const [hasLoaded, setHasLoaded] = useState(false);

  // Chat tab state
  const [chatText, setChatText] = useState('');

  // Manual tab state
  const [manualKind, setManualKind] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState(0);
  const [note, setNote] = useState('');
  const [walletId, setWalletId] = useState('');
  const [entryId, setEntryId] = useState('');

  // Transfer tab state
  const [fromWalletId, setFromWalletId] = useState('');
  const [toWalletId, setToWalletId] = useState('');
  const [transferAmount, setTransferAmount] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus();

    let cancelled = false;
    if (!hasLoaded) {
      Promise.resolve()
        .then(() => getTransactionSheetContext())
        .then((ctx) => {
          if (cancelled || !ctx) return;
          setWallets(ctx.wallets);
          setCategories(ctx.cashflowCategories);
          setEntries(ctx.cashflowEntries);
          if (ctx.wallets[0]) {
            setWalletId((prev) => prev || ctx.wallets[0].id);
            setFromWalletId((prev) => prev || ctx.wallets[0].id);
          }
          if (ctx.wallets[1]) {
            setToWalletId((prev) => prev || ctx.wallets[1].id);
          } else if (ctx.wallets[0]) {
            setToWalletId((prev) => prev || ctx.wallets[0].id);
          }
          setHasLoaded(true);
        })
        .catch(() => {
          // Safe no-op in offline/test environments
        });
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !isSubmitting) {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      cancelled = true;
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [hasLoaded, isOpen, isSubmitting, onClose]);

  const chatPreview = useMemo(() => {
    if (!chatText.trim()) return null;
    return parseQuickTransactionInput(chatText, wallets, categories, entries);
  }, [chatText, wallets, categories, entries]);

  const manualEntries = useMemo(() => {
    const relevantCatIds = new Set(
      categories
        .filter((c) =>
          manualKind === 'income'
            ? c.resumeBucket === 'income'
            : c.resumeBucket !== 'income',
        )
        .map((c) => c.id),
    );
    return entries.filter((e) => !e.isDeleted && relevantCatIds.has(e.categoryId));
  }, [categories, entries, manualKind]);

  if (!isOpen) {
    return null;
  }

  async function handleChatSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting || !chatPreview) return;

    if (!chatPreview.amount || chatPreview.amount <= 0) {
      setErrorMessage('Nominal belum terbaca. Contoh: "kopi 35rb gopay".');
      return;
    }

    const chosenWallet =
      wallets.find((w) => w.id === chatPreview.walletId) ?? wallets[0];
    if (!chosenWallet) {
      setErrorMessage('Belum ada dompet. Tambahkan dompet di menu Dompet dulu.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const res = await recordTransaction(
        chatPreview.kind === 'income'
          ? {
              kind: 'income',
              walletId: chosenWallet.id,
              amount: chatPreview.amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: chatPreview.entryId,
              merchantOrNote: chatPreview.note || null,
            }
          : {
              kind: 'expense',
              paymentMethod:
                chatPreview.paymentMethod === 'cash' ||
                chatPreview.paymentMethod === 'debit' ||
                chatPreview.paymentMethod === 'qris'
                  ? chatPreview.paymentMethod
                  : chosenWallet.type === 'cash'
                    ? 'cash'
                    : chosenWallet.type === 'ewallet'
                      ? 'qris'
                      : 'debit',
              walletId: chosenWallet.id,
              amount: chatPreview.amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: chatPreview.entryId,
              merchantOrNote: chatPreview.note || null,
            },
      );

      if (!res.ok) {
        if (res.wallet) {
          setWallets((prev) =>
            prev.map((w) => (w.id === res.wallet!.id ? res.wallet! : w)),
          );
        }
        setErrorMessage(res.error ?? 'Gagal mencatat transaksi.');
        return;
      }

      setChatText('');
      setHasLoaded(false);
      router.refresh();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleManualSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;

    if (amount <= 0) {
      setErrorMessage('Nominal harus lebih dari Rp 0.');
      return;
    }

    const chosenWallet = wallets.find((w) => w.id === walletId) ?? wallets[0];
    if (!chosenWallet) {
      setErrorMessage('Pilih dompet terlebih dahulu.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const res = await recordTransaction(
        manualKind === 'income'
          ? {
              kind: 'income',
              walletId: chosenWallet.id,
              amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: entryId || null,
              merchantOrNote: note || null,
            }
          : {
              kind: 'expense',
              paymentMethod:
                chosenWallet.type === 'cash'
                  ? 'cash'
                  : chosenWallet.type === 'ewallet'
                    ? 'qris'
                    : 'debit',
              walletId: chosenWallet.id,
              amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: entryId || null,
              merchantOrNote: note || null,
            },
      );

      if (!res.ok) {
        setErrorMessage(res.error ?? 'Gagal menyimpan transaksi.');
        return;
      }

      setAmount(0);
      setNote('');
      setEntryId('');
      setHasLoaded(false);
      router.refresh();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleTransferSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;

    if (transferAmount <= 0) {
      setErrorMessage('Nominal pindah saldo harus lebih dari Rp 0.');
      return;
    }

    if (!fromWalletId || !toWalletId || fromWalletId === toWalletId) {
      setErrorMessage('Pilih dompet asal dan tujuan yang berbeda.');
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);
    setIsSubmitting(true);

    try {
      const fromWallet = wallets.find((w) => w.id === fromWalletId);
      const toWallet = wallets.find((w) => w.id === toWalletId);
      const res = await recordTransaction({
        kind: 'transfer',
        fromWalletId,
        toWalletId,
        amount: transferAmount,
        expectedFromWalletVersion: fromWallet?.version,
        expectedToWalletVersion: toWallet?.version,
      });

      if (!res.ok) {
        setErrorMessage(res.error ?? 'Gagal memindahkan saldo.');
        return;
      }

      setTransferAmount(0);
      setHasLoaded(false);
      router.refresh();
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={() => !isSubmitting && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-tx-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-t-3xl border border-border bg-surface p-5 shadow-xl sm:rounded-2xl"
      >
        <div className="flex items-center justify-between gap-3">
          <h2
            id="add-tx-modal-title"
            className="font-display text-base font-bold text-text-primary"
          >
            Catat Transaksi
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            disabled={isSubmitting}
            onClick={onClose}
            aria-label="Tutup modal catat transaksi"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-border bg-canvas text-text-secondary transition-colors hover:text-text-primary"
          >
            ✕
          </button>
        </div>

        {/* 3 Mode Tabs */}
        <div
          role="tablist"
          aria-label="Mode pencatatan transaksi"
          className="mt-4 grid grid-cols-3 gap-1 rounded-xl border border-border bg-canvas p-1"
        >
          {(
            [
              { id: 'chat', label: 'Catat Cepat' },
              { id: 'manual', label: 'Manual' },
              { id: 'transfer', label: 'Pindah Saldo' },
            ] as const
          ).map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  setErrorMessage(null);
                  setSuccessMessage(null);
                  setTab(item.id);
                }}
                className={[
                  'min-h-[38px] rounded-lg px-2 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-surface text-accent shadow-xs'
                    : 'text-text-secondary hover:text-text-primary',
                ].join(' ')}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-status-danger/30 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-status-danger"
          >
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-status-safe/30 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-status-safe"
          >
            {successMessage}
          </div>
        )}

        {/* Tab 1: Catat Cepat */}
        {tab === 'chat' && (
          <form onSubmit={handleChatSubmit} className="mt-4 space-y-3">
            <div>
              <label
                htmlFor="modal-quick-chat"
                className="mb-1.5 block text-xs font-semibold text-text-secondary"
              >
                Ketik santai aja
              </label>
              <input
                id="modal-quick-chat"
                type="text"
                maxLength={160}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Contoh: beli kopi 35rb pakai GoPay"
                className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3.5 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => setChatText(chip)}
                  className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:border-accent/40 hover:text-accent"
                >
                  {chip}
                </button>
              ))}
            </div>

            {chatPreview && (
              <div className="flex flex-wrap gap-1.5 rounded-xl bg-canvas p-2.5 text-[11px]">
                <span className="rounded-full bg-surface px-2.5 py-0.5 font-semibold text-text-primary">
                  {chatPreview.kind === 'income' ? 'Pemasukan' : 'Pengeluaran'}
                </span>
                {chatPreview.amount !== null && (
                  <span className="rounded-full bg-surface px-2.5 py-0.5 font-bold text-accent tabular-nums">
                    Rp {formatRupiah(chatPreview.amount)}
                  </span>
                )}
                {chatPreview.walletName && (
                  <span className="rounded-full bg-surface px-2.5 py-0.5 text-text-secondary">
                    {chatPreview.walletName}
                  </span>
                )}
                {chatPreview.entryName && (
                  <span className="rounded-full bg-surface px-2.5 py-0.5 text-text-secondary">
                    {chatPreview.entryName}
                  </span>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || !chatText.trim()}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#2938A3] disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Otomatis'}
            </button>
          </form>
        )}

        {/* Tab 2: Manual */}
        {tab === 'manual' && (
          <form onSubmit={handleManualSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-border bg-canvas p-1">
              {(
                [
                  { id: 'expense', label: 'Pengeluaran' },
                  { id: 'income', label: 'Pemasukan' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={manualKind === opt.id}
                  onClick={() => {
                    setManualKind(opt.id);
                    setEntryId('');
                  }}
                  className={[
                    'min-h-[38px] rounded-lg text-xs font-semibold transition-colors',
                    manualKind === opt.id
                      ? 'bg-surface text-accent shadow-xs'
                      : 'text-text-secondary hover:text-text-primary',
                  ].join(' ')}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <RupiahInput
              label="Nominal (Rp)"
              value={amount}
              onChange={setAmount}
            />

            <div>
              <label
                htmlFor="modal-manual-note"
                className="mb-1 block text-xs font-semibold text-text-secondary"
              >
                Catatan
              </label>
              <input
                id="modal-manual-note"
                type="text"
                maxLength={120}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Contoh: Beli makan siang"
                className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-3 text-sm text-text-primary focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="modal-manual-wallet"
                  className="mb-1 block text-xs font-semibold text-text-secondary"
                >
                  Dompet
                </label>
                <select
                  id="modal-manual-wallet"
                  value={walletId}
                  onChange={(e) => setWalletId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-2.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
                >
                  {wallets.length === 0 ? (
                    <option value="">Belum ada dompet</option>
                  ) : (
                    wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label
                  htmlFor="modal-manual-entry"
                  className="mb-1 block text-xs font-semibold text-text-secondary"
                >
                  Pos Budget
                </label>
                <select
                  id="modal-manual-entry"
                  value={entryId}
                  onChange={(e) => setEntryId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-2.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
                >
                  <option value="">Opsional</option>
                  {manualEntries.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#2938A3] disabled:opacity-50"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Transaksi'}
            </button>
          </form>
        )}

        {/* Tab 3: Pindah Saldo */}
        {tab === 'transfer' && (
          <form onSubmit={handleTransferSubmit} className="mt-4 space-y-3">
            <p className="rounded-xl bg-canvas px-3 py-2.5 text-xs leading-relaxed text-text-secondary">
              Gunakan ini untuk tarik tunai, top up e-wallet, atau pindah saldo
              tanpa dihitung sebagai pengeluaran ganda.
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label
                  htmlFor="modal-from-wallet"
                  className="mb-1 block text-xs font-semibold text-text-secondary"
                >
                  Dari Dompet
                </label>
                <select
                  id="modal-from-wallet"
                  value={fromWalletId}
                  onChange={(e) => setFromWalletId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-2.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="modal-to-wallet"
                  className="mb-1 block text-xs font-semibold text-text-secondary"
                >
                  Ke Dompet
                </label>
                <select
                  id="modal-to-wallet"
                  value={toWalletId}
                  onChange={(e) => setToWalletId(e.target.value)}
                  className="min-h-[44px] w-full rounded-xl border border-border bg-canvas px-2.5 text-xs font-medium text-text-primary focus:border-accent focus:outline-none"
                >
                  {wallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <RupiahInput
              label="Nominal (Rp)"
              value={transferAmount}
              onChange={setTransferAmount}
            />

            <button
              type="submit"
              disabled={isSubmitting}
              className="inline-flex min-h-[44px] w-full items-center justify-center rounded-xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-[#2938A3] disabled:opacity-50"
            >
              {isSubmitting ? 'Memindahkan...' : 'Pindahkan Saldo'}
            </button>

            <div className="pt-1 text-center">
              <Link
                href="/transaksi/baru?mode=bayar-cc"
                onClick={onClose}
                className="text-xs font-semibold text-accent hover:underline"
              >
                Mau bayar tagihan Kartu Kredit? Buka form CC →
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
