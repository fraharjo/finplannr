import type {
  CheckUpResult,
  EvaluationStatus,
  FinancialRatioInput,
  RatioId,
  RatioResult,
} from './types';

export const UNCOMPUTABLE_DISPLAY = 'belum bisa dihitung';

const decimalFormat = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

interface RatioDefinition {
  id: RatioId;
  order: number;
  name: string;
  unit: 'multiplier' | 'percent';
  benchmarkDirection: 'min' | 'max';
  benchmarkTarget: number;
  benchmarkLabel: string;
  compute: (ctx: ComputedContext) => { numerator: number; denominator: number; allowNegativeNumerator?: boolean };
  copy: {
    aman: string;
    amanExcess?: string;
    kurang: string;
    uncomputable: string;
  };
}

interface ComputedContext {
  input: FinancialRatioInput;
  totalAssets: number;
  totalDebt: number;
  netWorth: number;
  nonMortgageDebtInstallment: number;
}

const RATIO_DEFINITIONS: readonly RatioDefinition[] = [
  {
    id: 'liquidity',
    order: 1,
    name: 'Likuiditas (Dana darurat)',
    unit: 'multiplier',
    benchmarkDirection: 'min',
    benchmarkTarget: 6,
    benchmarkLabel: 'Ideal 6-12x',
    compute: ({ input }) => ({
      numerator: input.liquidAssets,
      denominator: input.monthlyExpensesExclSavings,
    }),
    copy: {
      aman: 'Dana darurat sudah aman di rentang ideal 6-12x pengeluaran bulanan. Pertahankan ya, supaya tetap tenang kalau ada kebutuhan mendadak.',
      amanExcess:
        'Dana darurat sudah lebih dari 12x pengeluaran bulanan. Aman banget, tapi kelebihannya bisa pelan-pelan dialihkan ke aset investasi supaya nilainya tidak kalah sama inflasi.',
      kurang:
        'Dana darurat belum sampai 6x pengeluaran bulanan. Coba sisihkan rutin tiap bulan sampai minimal 6x pengeluaran aman dulu.',
      uncomputable:
        'Pengeluaran bulanan masih 0, jadi rasio likuiditas belum bisa dihitung. Isi pos pengeluaran di Cashflow dulu ya.',
    },
  },
  {
    id: 'liquid_to_net_worth',
    order: 2,
    name: 'Aset likuid vs kekayaan bersih',
    unit: 'percent',
    benchmarkDirection: 'min',
    benchmarkTarget: 15,
    benchmarkLabel: 'Min 15%',
    compute: ({ input, netWorth }) => ({
      numerator: input.liquidAssets,
      denominator: netWorth,
    }),
    copy: {
      aman: 'Porsi aset likuid sudah di atas 15% kekayaan bersih. Cukup sehat dan gampang diakses kalau sewaktu-waktu butuh dana cepat.',
      kurang:
        'Porsi aset cair masih di bawah 15% dari kekayaan bersih. Boleh tambah saldo tabungan atau deposito sedikit demi sedikit biar makin fleksibel.',
      uncomputable:
        'Kekayaan bersih masih nol atau minus, jadi porsi aset likuid belum bisa dihitung. Fokus tambah aset dan kurangi utang dulu ya.',
    },
  },
  {
    id: 'savings',
    order: 3,
    name: 'Tabungan',
    unit: 'percent',
    benchmarkDirection: 'min',
    benchmarkTarget: 10,
    benchmarkLabel: 'Min 10%',
    compute: ({ input }) => ({
      numerator: input.pureSavingsMonthly,
      denominator: input.monthlyIncome,
    }),
    copy: {
      aman: 'Keren, minimal 10% penghasilan sudah rutin masuk ke tabungan atau investasi. Kebiasaan baik ini bikin target keluarga makin cepat tercapai.',
      kurang:
        'Porsi tabungan dan investasi murni masih di bawah 10% penghasilan. Coba mulai sisihkan langsung di awal gajian, meski nominalnya kecil dulu.',
      uncomputable:
        'Penghasilan bulanan belum diisi, jadi rasio tabungan belum bisa dihitung. Yuk lengkapi pos penghasilan di Cashflow.',
    },
  },
  {
    id: 'debt_to_asset',
    order: 4,
    name: 'Utang vs aset',
    unit: 'percent',
    benchmarkDirection: 'max',
    benchmarkTarget: 35,
    benchmarkLabel: 'Maks 35%',
    compute: ({ totalDebt, totalAssets }) => ({
      numerator: totalDebt,
      denominator: totalAssets,
    }),
    copy: {
      aman: 'Posisi utang masih terjaga di bawah 35% total aset. Struktur kekayaan keluarga tetap seimbang dan tidak terbebani utang.',
      kurang:
        'Total utang masih di atas 35% dari total aset. Tenang, fokus cicil utang berbunga paling tinggi dulu sambil tahan utang baru.',
      uncomputable:
        'Total aset masih 0, jadi perbandingan utang terhadap aset belum bisa dihitung. Tambahkan data dompet atau aset di Neraca dulu ya.',
    },
  },
  {
    id: 'debt_service',
    order: 5,
    name: 'Cicilan utang',
    unit: 'percent',
    benchmarkDirection: 'max',
    benchmarkTarget: 30,
    benchmarkLabel: 'Maks 30%',
    compute: ({ input }) => ({
      numerator: input.monthlyDebtInstallment,
      denominator: input.monthlyIncome,
    }),
    copy: {
      aman: 'Total cicilan masih aman di bawah 30% penghasilan bulanan. Cashflow rumah tangga masih punya ruang gerak yang sehat.',
      kurang:
        'Total cicilan bulanan melewati 30% penghasilan. Coba evaluasi pos pengeluaran lain atau hindari tambah cicilan baru dulu sampai ruang napas cashflow lebih lega.',
      uncomputable:
        'Penghasilan bulanan belum diisi, jadi rasio cicilan belum bisa dihitung. Yuk isi pos penghasilan di Cashflow dulu.',
    },
  },
  {
    id: 'non_mortgage_debt_service',
    order: 6,
    name: 'Cicilan non-KPR',
    unit: 'percent',
    benchmarkDirection: 'max',
    benchmarkTarget: 15,
    benchmarkLabel: 'Maks 15%',
    compute: ({ input, nonMortgageDebtInstallment }) => ({
      numerator: nonMortgageDebtInstallment,
      denominator: input.monthlyIncome,
    }),
    copy: {
      aman: 'Cicilan non-KPR terjaga di bawah 15% penghasilan. Artinya utang konsumtif masih terkendali dengan baik.',
      kurang:
        'Cicilan di luar KPR sudah di atas 15% penghasilan. Prioritaskan pelunasan cicilan konsumtif seperti kartu kredit atau KTA supaya beban bulanan cepat turun.',
      uncomputable:
        'Penghasilan bulanan belum diisi, jadi rasio cicilan non-KPR belum bisa dihitung. Yuk isi pos penghasilan di Cashflow dulu.',
    },
  },
  {
    id: 'invest_to_net_worth',
    order: 7,
    name: 'Aset investasi vs kekayaan bersih',
    unit: 'percent',
    benchmarkDirection: 'min',
    benchmarkTarget: 50,
    benchmarkLabel: 'Min 50%',
    compute: ({ input, netWorth }) => ({
      numerator: input.investmentAssets,
      denominator: netWorth,
    }),
    copy: {
      aman: 'Mantap, minimal 50% kekayaan bersih sudah bekerja di aset investasi. Tinggal dijaga konsistensinya sesuai profil risiko keluarga.',
      kurang:
        'Porsi aset investasi masih di bawah 50% kekayaan bersih. Kalau dana darurat sudah aman, pelan-pelan pindahkan dana mengendap ke instrumen investasi.',
      uncomputable:
        'Kekayaan bersih masih nol atau minus, jadi porsi aset investasi belum bisa dihitung. Fokus bereskan utang dan bangun aset dasar dulu ya.',
    },
  },
  {
    id: 'solvency',
    order: 8,
    name: 'Solvabilitas',
    unit: 'percent',
    benchmarkDirection: 'min',
    benchmarkTarget: 50,
    benchmarkLabel: 'Min 50%',
    // Net worth can be negative while totalAssets > 0; Ratio 8 remains computable and evaluates as kurang.
    compute: ({ netWorth, totalAssets }) => ({
      numerator: netWorth,
      denominator: totalAssets,
      allowNegativeNumerator: true,
    }),
    copy: {
      aman: 'Solvabilitas sudah di atas 50%, artinya sebagian besar aset keluarga benar-benar milik sendiri, bukan dari utang.',
      kurang:
        'Kekayaan bersih masih di bawah 50% total aset karena porsi utang masih cukup besar. Teruskan bayar cicilan pokok dan tambah aset produktif secara bertahap.',
      uncomputable:
        'Total aset masih 0, jadi rasio solvabilitas belum bisa dihitung. Yuk catat aset atau saldo dompet di Neraca dulu.',
    },
  },
];

const STATUS_SORT_RANK: Record<EvaluationStatus, number> = {
  kurang: 0,
  aman: 1,
  uncomputable: 2,
};

const STATUS_LABELS: Record<EvaluationStatus, string> = {
  aman: 'Aman',
  kurang: 'Gas benerin',
  uncomputable: 'Belum bisa dihitung',
};

function formatRatioValue(value: number, unit: 'multiplier' | 'percent'): string {
  const formatted = decimalFormat.format(value);
  return unit === 'multiplier' ? `${formatted}x` : `${formatted}%`;
}

function evaluateRatio(def: RatioDefinition, ctx: ComputedContext): RatioResult {
  const { numerator, denominator, allowNegativeNumerator = false } = def.compute(ctx);

  if (!Number.isFinite(denominator) || denominator <= 0) {
    return {
      id: def.id,
      order: def.order,
      name: def.name,
      unit: def.unit,
      value: null,
      displayValue: UNCOMPUTABLE_DISPLAY,
      benchmarkLabel: def.benchmarkLabel,
      status: 'uncomputable',
      statusLabel: STATUS_LABELS.uncomputable,
      commentary: def.copy.uncomputable,
    };
  }

  const safeNumerator = allowNegativeNumerator ? numerator : Math.max(0, numerator);
  const raw = safeNumerator / denominator;
  const value = def.unit === 'multiplier' ? raw : raw * 100;

  const isSafe =
    def.benchmarkDirection === 'min'
      ? value >= def.benchmarkTarget
      : value <= def.benchmarkTarget;

  const status: EvaluationStatus = isSafe ? 'aman' : 'kurang';
  const isExcessLiquidity = def.id === 'liquidity' && value > 12 ? true : def.id === 'liquidity' ? false : undefined;

  const commentary =
    status === 'aman'
      ? isExcessLiquidity && def.copy.amanExcess
        ? def.copy.amanExcess
        : def.copy.aman
      : def.copy.kurang;

  return {
    id: def.id,
    order: def.order,
    name: def.name,
    unit: def.unit,
    value,
    displayValue: formatRatioValue(value, def.unit),
    benchmarkLabel: def.benchmarkLabel,
    status,
    statusLabel: STATUS_LABELS[status],
    commentary,
    ...(isExcessLiquidity !== undefined ? { isExcessLiquidity } : {}),
  };
}

/**
 * Computes all 8 Financial Check Up ratios, sorts attention-needed (`kurang`)
 * items first followed by `aman` and `uncomputable`, and adjusts the `X dari Y`
 * score denominator whenever any ratio is `"belum bisa dihitung"`.
 */
export function calculateRatios(input: FinancialRatioInput): CheckUpResult {
  const totalAssets = input.liquidAssets + input.investmentAssets + input.nonLiquidAssets;
  const totalDebt = input.shortTermDebt + input.longTermDebt;
  const netWorth = totalAssets - totalDebt;
  const nonMortgageDebtInstallment = Math.max(
    0,
    input.monthlyDebtInstallment - input.monthlyMortgageInstallment,
  );

  const ctx: ComputedContext = {
    input,
    totalAssets,
    totalDebt,
    netWorth,
    nonMortgageDebtInstallment,
  };

  const evaluated = RATIO_DEFINITIONS.map((def) => evaluateRatio(def, ctx));
  const sorted = [...evaluated].sort((a, b) => {
    const rankDiff = STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status];
    return rankDiff !== 0 ? rankDiff : a.order - b.order;
  });

  const scoreNumerator = evaluated.filter((r) => r.status === 'aman').length;
  const scoreDenominator = evaluated.filter((r) => r.status !== 'uncomputable').length;

  return {
    scoreNumerator,
    scoreDenominator,
    scoreLabel: `${scoreNumerator} dari ${scoreDenominator}`,
    ratios: sorted,
  };
}
