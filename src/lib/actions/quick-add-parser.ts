import type {
  CashflowCategoryDTO,
  CashflowEntryDTO,
} from './entries-rules';
import type { WalletDTO } from './wallets-rules';

export interface QuickAddParseResult {
  rawText: string;
  kind: 'expense' | 'income';
  amount: number | null;
  paymentMethod: 'cash' | 'debit' | 'qris' | 'credit_card' | null;
  walletId: string | null;
  walletName: string | null;
  entryId: string | null;
  entryName: string | null;
  note: string;
}

const INCOME_KEYWORDS = [
  'gaji',
  'gajian',
  'pemasukan',
  'masuk',
  'bonus',
  'thr',
  'terima',
  'dapat',
  'pendapatan',
  'komisi',
  'freelance',
  'dividen',
  'refund',
];

const ENTRY_KEYWORD_HINTS: ReadonlyArray<{
  keywords: ReadonlyArray<string>;
  entryHints: ReadonlyArray<string>;
}> = [
  {
    keywords: [
      'kopi',
      'makan',
      'sarapan',
      'lunch',
      'dinner',
      'bakso',
      'mie',
      'nasi',
      'warteg',
      'jajan',
      'snack',
      'dapur',
      'belanja',
      'sayur',
      'buah',
      'lauk',
      'ayam',
      'ikan',
      'daging',
      'telur',
      'beras',
      'sembako',
      'pasar',
      'swalayan',
      'minum',
      'teh',
      'susu',
      'indomaret',
      'alfamart',
      'supermarket',
    ],
    entryHints: ['makan', 'dapur', 'belanja'],
  },
  {
    keywords: [
      'obat',
      'apotek',
      'dokter',
      'klinik',
      'vitamin',
      'rumah sakit',
      'bpjs',
    ],
    entryHints: ['kesehatan', 'bpjs', 'asuransi'],
  },
  {
    keywords: [
      'zakat',
      'sedekah',
      'infaq',
      'donasi',
      'orang tua',
      'ortu',
      'kado',
      'hadiah',
    ],
    entryHints: ['zakat', 'sedekah', 'bantuan', 'sosial', 'hadiah'],
  },
  {
    keywords: [
      'bensin',
      'pertamax',
      'pertalite',
      'ojol',
      'gojek',
      'grab',
      'maxim',
      'parkir',
      'tol',
      'kereta',
      'krl',
      'mrt',
      'lrt',
      'transjakarta',
      'taksi',
      'bluebird',
    ],
    entryHints: ['transport'],
  },
  {
    keywords: ['listrik', 'pln', 'token'],
    entryHints: ['listrik'],
  },
  {
    keywords: ['air', 'pdam', 'galon'],
    entryHints: ['air'],
  },
  {
    keywords: ['internet', 'wifi', 'indihome', 'biznet', 'pulsa', 'kuota'],
    entryHints: ['internet', 'pulsa'],
  },
  {
    keywords: [
      'netflix',
      'spotify',
      'youtube',
      'nonton',
      'bioskop',
      'hiburan',
      'langganan',
      'game',
    ],
    entryHints: ['hiburan', 'langganan'],
  },
  {
    keywords: ['gaji', 'gajian', 'thr', 'bonus'],
    entryHints: ['gaji', 'utama'],
  },
  {
    keywords: ['freelance', 'komisi', 'sampingan', 'dividen'],
    entryHints: ['tambahan', 'penghasilan'],
  },
];

function parseAmountToken(rawText: string): {
  amount: number | null;
  matchedSpan: string | null;
} {
  // Match shorthand like "35rb", "1,5jt", "1.5 juta", "250k", "rp 45.000", "45000"
  const unitRegex =
    /(?:rp\.?\s*)?(\d+(?:[.,]\d+)?)\s*(jt|juta|rb|ribu|k)\b/i;
  const unitMatch = rawText.match(unitRegex);
  if (unitMatch) {
    const rawNum = unitMatch[1].replace(',', '.');
    const numeric = Number.parseFloat(rawNum);
    const unit = unitMatch[2].toLowerCase();
    if (Number.isFinite(numeric) && numeric > 0) {
      const multiplier = unit === 'jt' || unit === 'juta' ? 1_000_000 : 1_000;
      return {
        amount: Math.round(numeric * multiplier),
        matchedSpan: unitMatch[0],
      };
    }
  }

  // Match dotted thousands like "45.000" or "1.250.000", or plain integers >= 100
  const plainRegex = /(?:rp\.?\s*)?(\d{1,3}(?:\.\d{3})+|\d{3,})\b/i;
  const plainMatch = rawText.match(plainRegex);
  if (plainMatch) {
    const digitsOnly = plainMatch[1].replace(/\./g, '');
    const numeric = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(numeric) && numeric > 0) {
      return {
        amount: numeric,
        matchedSpan: plainMatch[0],
      };
    }
  }

  return { amount: null, matchedSpan: null };
}

function detectKind(lowerText: string): 'expense' | 'income' {
  const words = lowerText.split(/\s+/);
  for (const kw of INCOME_KEYWORDS) {
    if (words.includes(kw) || lowerText.includes(kw)) {
      return 'income';
    }
  }
  return 'expense';
}

function detectExplicitPaymentMethod(
  lowerText: string,
): 'cash' | 'debit' | 'qris' | 'credit_card' | null {
  if (/\b(kartu\s*kredit|credit\s*card|kredit|cc)\b/i.test(lowerText)) {
    return 'credit_card';
  }
  if (/\b(qris|qr)\b/i.test(lowerText)) {
    return 'qris';
  }
  if (/\b(tunai|cash)\b/i.test(lowerText)) {
    return 'cash';
  }
  if (/\b(debit|transfer|tf)\b/i.test(lowerText)) {
    return 'debit';
  }
  return null;
}

function matchWallet(
  lowerText: string,
  wallets: ReadonlyArray<WalletDTO>,
): WalletDTO | null {
  // Sort by name length descending so more specific names match first
  const sorted = [...wallets].sort((a, b) => b.name.length - a.name.length);
  for (const wallet of sorted) {
    const target = wallet.name.trim().toLowerCase();
    if (!target) continue;
    if (lowerText.includes(target)) {
      return wallet;
    }
  }
  return null;
}

function matchCashflowEntry(
  lowerText: string,
  kind: 'expense' | 'income',
  categories: ReadonlyArray<CashflowCategoryDTO>,
  entries: ReadonlyArray<CashflowEntryDTO>,
): CashflowEntryDTO | null {
  const relevantCatIds = new Set(
    categories
      .filter((c) =>
        kind === 'income'
          ? c.resumeBucket === 'income'
          : c.resumeBucket !== 'income',
      )
      .map((c) => c.id),
  );

  const candidates = entries.filter(
    (e) => !e.isDeleted && relevantCatIds.has(e.categoryId),
  );

  // 1. Direct name match
  for (const entry of candidates) {
    const entryLower = entry.name.toLowerCase();
    const tokens = entryLower.split(/[^a-z0-9]+/).filter((t) => t.length >= 3);
    if (tokens.some((token) => lowerText.includes(token))) {
      return entry;
    }
  }

  // 2. Semantic keyword hints
  for (const hint of ENTRY_KEYWORD_HINTS) {
    if (hint.keywords.some((kw) => lowerText.includes(kw))) {
      const matched = candidates.find((entry) => {
        const entryLower = entry.name.toLowerCase();
        return hint.entryHints.some((h) => entryLower.includes(h));
      });
      if (matched) {
        return matched;
      }
    }
  }

  return null;
}

function buildCleanNote(
  rawText: string,
  matchedAmountSpan: string | null,
  matchedWalletName: string | null,
): string {
  let cleaned = rawText;

  if (matchedAmountSpan) {
    cleaned = cleaned.replace(matchedAmountSpan, ' ');
  }

  if (matchedWalletName) {
    const escaped = matchedWalletName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    cleaned = cleaned.replace(new RegExp(escaped, 'gi'), ' ');
  }

  // Strip payment method words and filler prepositions
  cleaned = cleaned
    .replace(
      /\b(pakai|pake|via|dari|masuk|ke|menggunakan|kartu\s*kredit|credit\s*card|qris|qr|tunai|cash|debit|transfer|tf|cc)\b/gi,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) {
    return '';
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Parses an Indonesian natural-language transaction phrase like
 * "beli kopi 35rb pakai BCA" or "gajian 10jt masuk Mandiri".
 */
export function parseQuickTransactionInput(
  rawText: string,
  wallets: ReadonlyArray<WalletDTO>,
  categories: ReadonlyArray<CashflowCategoryDTO>,
  entries: ReadonlyArray<CashflowEntryDTO>,
): QuickAddParseResult {
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();

  const { amount, matchedSpan } = parseAmountToken(trimmed);
  const kind = detectKind(lower);
  const explicitMethod = detectExplicitPaymentMethod(lower);
  const wallet = matchWallet(lower, wallets);
  const entry = matchCashflowEntry(lower, kind, categories, entries);

  let paymentMethod = explicitMethod;
  if (!paymentMethod && kind === 'expense' && wallet) {
    if (wallet.type === 'cash') {
      paymentMethod = 'cash';
    } else if (wallet.type === 'ewallet') {
      paymentMethod = 'qris';
    } else {
      paymentMethod = 'debit';
    }
  }

  const note = buildCleanNote(trimmed, matchedSpan, wallet?.name ?? null);

  return {
    rawText: trimmed,
    kind,
    amount,
    paymentMethod,
    walletId: wallet?.id ?? null,
    walletName: wallet?.name ?? null,
    entryId: entry?.id ?? null,
    entryName: entry?.name ?? null,
    note,
  };
}
