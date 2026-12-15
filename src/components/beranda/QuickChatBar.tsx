'use client';

import { useRouter } from 'next/navigation';
import { type FormEvent, useEffect, useMemo, useState } from 'react';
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

const SAMPLE_CHIPS = [
  'Kopi 35rb gopay',
  'Makan siang 28rb',
  'Nabung 500rb bca',
  'Gaji 6.5jt bca',
] as const;

export function QuickChatBar() {
  const router = useRouter();
  const [text, setText] = useState('');
  const [wallets, setWallets] = useState<WalletDTO[]>([]);
  const [categories, setCategories] = useState<CashflowCategoryDTO[]>([]);
  const [entries, setEntries] = useState<CashflowEntryDTO[]>([]);
  const [manualEntryId, setManualEntryId] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve()
      .then(() => getTransactionSheetContext())
      .then((ctx) => {
        if (cancelled || !ctx) return;
        setWallets(ctx.wallets);
        setCategories(ctx.cashflowCategories);
        setEntries(ctx.cashflowEntries);
      })
      .catch(() => {
        // Safe no-op
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    return parseQuickTransactionInput(text, wallets, categories, entries);
  }, [text, wallets, categories, entries]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting || !preview) return;

    if (!preview.amount || preview.amount <= 0) {
      setFeedback({
        type: 'error',
        message: 'Nominal belum terbaca. Contoh: "kopi 35rb gopay".',
      });
      return;
    }

    const chosenWallet =
      wallets.find((w) => w.id === preview.walletId) ?? wallets[0];
    if (!chosenWallet) {
      setFeedback({
        type: 'error',
        message: 'Tambahkan minimal 1 dompet dulu di menu Dompet.',
      });
      return;
    }

    setFeedback(null);
    setIsSubmitting(true);

    const effectiveEntryId = manualEntryId || preview.entryId || null;

    try {
      const res = await recordTransaction(
        preview.kind === 'income'
          ? {
              kind: 'income',
              walletId: chosenWallet.id,
              amount: preview.amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: effectiveEntryId,
              merchantOrNote: preview.note || null,
            }
          : {
              kind: 'expense',
              paymentMethod:
                preview.paymentMethod === 'cash' ||
                preview.paymentMethod === 'debit' ||
                preview.paymentMethod === 'qris'
                  ? preview.paymentMethod
                  : chosenWallet.type === 'cash'
                    ? 'cash'
                    : chosenWallet.type === 'ewallet'
                      ? 'qris'
                      : 'debit',
              walletId: chosenWallet.id,
              amount: preview.amount,
              expectedWalletVersion: chosenWallet.version,
              entryId: effectiveEntryId,
              merchantOrNote: preview.note || null,
            },
      );

      if (!res.ok) {
        if (res.wallet) {
          setWallets((prev) =>
            prev.map((w) => (w.id === res.wallet!.id ? res.wallet! : w)),
          );
        }
        setFeedback({
          type: 'error',
          message: res.error ?? 'Gagal mencatat transaksi.',
        });
        return;
      }

      if (res.wallet) {
        setWallets((prev) =>
          prev.map((w) => (w.id === res.wallet!.id ? res.wallet! : w)),
        );
      }
      setText('');
      setManualEntryId('');
      setFeedback({
        type: 'success',
        message: `Tercatat: ${preview.note || 'Transaksi'} (Rp ${formatRupiah(preview.amount)}) ke ${chosenWallet.name}.`,
      });
      router.refresh();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <section
      aria-label="Catat Cepat ala Chat"
      className="rounded-2xl border border-border/80 bg-surface p-4 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-sm font-bold text-text-primary">
          ✨ Catat Cepat ala Chat
        </p>
        <span className="text-[11px] font-medium text-text-secondary">
          Otomatis masuk dompet &amp; budget
        </span>
      </div>

      <form onSubmit={handleSubmit} className="mt-2.5 flex gap-2">
        <input
          type="text"
          maxLength={160}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setManualEntryId('');
            if (feedback) setFeedback(null);
          }}
          placeholder="Cth: kopi kenangan 35rb gopay"
          aria-label="Ketik transaksi cepat"
          className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3.5 text-sm text-text-primary placeholder:text-text-secondary/75 focus:border-accent focus:bg-surface focus:outline-none"
        />
        <button
          type="submit"
          disabled={isSubmitting || !text.trim()}
          className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-[#2938A3] disabled:opacity-45"
        >
          {isSubmitting ? '...' : 'Catat'}
        </button>
      </form>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-text-secondary">Coba klik:</span>
        {SAMPLE_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => {
              setText(chip);
              setFeedback(null);
            }}
            className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-medium text-text-secondary transition-colors hover:border-accent/40 hover:text-accent"
          >
            {chip}
          </button>
        ))}
      </div>

      {preview && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px]">
          <span className="rounded-full bg-[#EEF1FF] px-2.5 py-0.5 font-semibold text-accent">
            {preview.kind === 'income' ? 'Pemasukan' : 'Pengeluaran'}
          </span>
          {preview.amount !== null && (
            <span className="rounded-full bg-canvas px-2.5 py-0.5 font-bold text-text-primary tabular-nums">
              Rp {formatRupiah(preview.amount)}
            </span>
          )}
          {preview.walletName && (
            <span className="rounded-full bg-canvas px-2.5 py-0.5 text-text-secondary">
              {preview.walletName}
            </span>
          )}
          {preview.entryName && !manualEntryId ? (
            <span className="rounded-full bg-canvas px-2.5 py-0.5 text-text-secondary">
              {preview.entryName}
            </span>
          ) : (
            entries.length > 0 && (
              <select
                aria-label="Pilih pos budget"
                value={manualEntryId}
                onChange={(e) => setManualEntryId(e.target.value)}
                className="max-w-[190px] rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-900 focus:border-accent focus:outline-none"
              >
                <option value="">Pos: Belum dipilih</option>
                {categories
                  .filter((cat) =>
                    preview.kind === 'income'
                      ? cat.resumeBucket === 'income'
                      : cat.resumeBucket !== 'income',
                  )
                  .map((cat) => {
                    const catEntries = entries.filter(
                      (entry) => entry.categoryId === cat.id,
                    );
                    if (catEntries.length === 0) return null;
                    return (
                      <optgroup key={cat.id} label={cat.groupLabel}>
                        {catEntries.map((entry) => (
                          <option key={entry.id} value={entry.id}>
                            {entry.name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
              </select>
            )
          )}
        </div>
      )}

      {feedback && (
        <p
          role="status"
          className={[
            'mt-2.5 rounded-xl px-3 py-2 text-xs font-medium',
            feedback.type === 'error'
              ? 'bg-rose-50 text-status-danger'
              : 'bg-emerald-50 text-status-safe',
          ].join(' ')}
        >
          {feedback.message}
        </p>
      )}
    </section>
  );
}
