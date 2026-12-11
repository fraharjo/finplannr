import { UNCOMPUTABLE_DISPLAY } from './ratios';
import type {
  CashflowEntry,
  EvaluationStatus,
  FinancialRatioInput,
  NeracaSummary,
  ResumeBenchmarkBucketKey,
  ResumeBucketResult,
  ResumeCashflowSummary,
  ResumeNeracaSummary,
  ResumeResult,
} from './types';

const percentFormat = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 1,
});

interface BucketSpec {
  key: ResumeBenchmarkBucketKey;
  label: string;
  benchmarkDirection: 'min' | 'max';
  benchmarkTarget: number;
  benchmarkLabel: string;
  getAmount: (summary: ResumeCashflowSummary) => number;
}

const RESUME_BUCKET_SPECS: readonly BucketSpec[] = [
  {
    key: 'savings',
    label: 'Tabungan & Investasi',
    benchmarkDirection: 'min',
    benchmarkTarget: 10,
    benchmarkLabel: 'Min 10%',
    getAmount: (s) => s.totalSavings,
  },
  {
    key: 'household',
    label: 'Pengeluaran Rumah Tangga',
    benchmarkDirection: 'max',
    benchmarkTarget: 45,
    benchmarkLabel: 'Maks 45%',
    getAmount: (s) => s.totalHousehold,
  },
  {
    key: 'debt_installment',
    label: 'Cicilan / Angsuran',
    benchmarkDirection: 'max',
    benchmarkTarget: 30,
    benchmarkLabel: 'Maks 30%',
    getAmount: (s) => s.totalDebtInstallment,
  },
  {
    key: 'lifestyle',
    label: 'Pribadi / Lifestyle',
    benchmarkDirection: 'max',
    benchmarkTarget: 10,
    benchmarkLabel: 'Maks 10%',
    getAmount: (s) => s.totalLifestyle,
  },
  {
    key: 'social',
    label: 'Keluarga / Sosial',
    benchmarkDirection: 'min',
    benchmarkTarget: 5,
    benchmarkLabel: 'Min 5%',
    getAmount: (s) => s.totalSocial,
  },
];

function computeShare(part: number, total: number): number | null {
  if (!Number.isFinite(total) || total <= 0) {
    return null;
  }
  return (part / total) * 100;
}

function summarizeCashflow(entries: CashflowEntry[]): ResumeCashflowSummary {
  let totalIncome = 0;
  let totalSavings = 0;
  let totalInsurance = 0;
  let totalHousehold = 0;
  let totalSocial = 0;
  let totalLifestyle = 0;
  let totalDebtInstallment = 0;
  let mortgageInstallment = 0;

  for (const entry of entries) {
    if (entry.isDeleted || entry.section === 'cashflow_annual') {
      continue;
    }

    const amount = Number.isFinite(entry.amount) ? entry.amount : 0;

    switch (entry.bucket) {
      case 'income':
        totalIncome += amount;
        break;
      case 'savings':
        // Pure savings excludes Premi Asuransi per agreed rule.
        totalSavings += amount;
        break;
      case 'insurance':
        totalInsurance += amount;
        break;
      case 'household':
        totalHousehold += amount;
        break;
      case 'social':
        totalSocial += amount;
        break;
      case 'lifestyle':
        totalLifestyle += amount;
        break;
      case 'debt_installment':
        totalDebtInstallment += amount;
        if (entry.isMortgage) {
          mortgageInstallment += amount;
        }
        break;
    }
  }

  const nonMortgageInstallment = Math.max(0, totalDebtInstallment - mortgageInstallment);
  const monthlyExpenseExclSavings =
    totalInsurance + totalHousehold + totalSocial + totalLifestyle + totalDebtInstallment;
  const totalOutflow = totalSavings + monthlyExpenseExclSavings;
  const remainingCashflow = totalIncome - totalOutflow;

  return {
    totalIncome,
    totalSavings,
    totalInsurance,
    totalHousehold,
    totalSocial,
    totalLifestyle,
    totalDebtInstallment,
    mortgageInstallment,
    nonMortgageInstallment,
    monthlyExpenseExclSavings,
    totalOutflow,
    remainingCashflow,
  };
}

function summarizeNeraca(neraca: NeracaSummary): ResumeNeracaSummary {
  const totalAssets = neraca.assetLiquid + neraca.assetInvest + neraca.assetNonLiquid;
  const totalDebt = neraca.debtShort + neraca.debtLong;
  const netWorth = totalAssets - totalDebt;

  return {
    ...neraca,
    totalAssets,
    totalDebt,
    netWorth,
    assetLiquidShare: computeShare(neraca.assetLiquid, totalAssets),
    assetInvestShare: computeShare(neraca.assetInvest, totalAssets),
    assetNonLiquidShare: computeShare(neraca.assetNonLiquid, totalAssets),
    debtShortShare: computeShare(neraca.debtShort, totalDebt),
    debtLongShare: computeShare(neraca.debtLong, totalDebt),
  };
}

function evaluateBucket(
  spec: BucketSpec,
  cashflow: ResumeCashflowSummary,
): ResumeBucketResult {
  const amount = spec.getAmount(cashflow);
  const percentage = computeShare(amount, cashflow.totalIncome);

  if (percentage === null) {
    return {
      key: spec.key,
      label: spec.label,
      amount,
      percentage: null,
      displayPercentage: UNCOMPUTABLE_DISPLAY,
      benchmarkDirection: spec.benchmarkDirection,
      benchmarkTarget: spec.benchmarkTarget,
      benchmarkLabel: spec.benchmarkLabel,
      status: 'uncomputable',
    };
  }

  const isSafe =
    spec.benchmarkDirection === 'min'
      ? percentage >= spec.benchmarkTarget
      : percentage <= spec.benchmarkTarget;

  const status: EvaluationStatus = isSafe ? 'aman' : 'kurang';

  return {
    key: spec.key,
    label: spec.label,
    amount,
    percentage,
    displayPercentage: `${percentFormat.format(percentage)}%`,
    benchmarkDirection: spec.benchmarkDirection,
    benchmarkTarget: spec.benchmarkTarget,
    benchmarkLabel: spec.benchmarkLabel,
    status,
  };
}

/**
 * Calculates monthly Cashflow Resume buckets against benchmarks and summarizes
 * the Neraca asset/debt breakdown. Excludes annual cashflow and deleted entries,
 * and keeps `Premi Asuransi` out of pure `Tabungan & Investasi`.
 */
export function calculateResume(
  entries: CashflowEntry[],
  neraca: NeracaSummary,
): ResumeResult {
  const cashflow = summarizeCashflow(entries);
  const neracaSummary = summarizeNeraca(neraca);
  const buckets = RESUME_BUCKET_SPECS.map((spec) => evaluateBucket(spec, cashflow));

  return {
    cashflow,
    neraca: neracaSummary,
    buckets,
  };
}

/**
 * Converts a `ResumeResult` into the input shape required by `calculateRatios`.
 */
export function toRatioInput(resume: ResumeResult): FinancialRatioInput {
  return {
    monthlyIncome: resume.cashflow.totalIncome,
    pureSavingsMonthly: resume.cashflow.totalSavings,
    monthlyExpensesExclSavings: resume.cashflow.monthlyExpenseExclSavings,
    monthlyDebtInstallment: resume.cashflow.totalDebtInstallment,
    monthlyMortgageInstallment: resume.cashflow.mortgageInstallment,
    liquidAssets: resume.neraca.assetLiquid,
    investmentAssets: resume.neraca.assetInvest,
    nonLiquidAssets: resume.neraca.assetNonLiquid,
    shortTermDebt: resume.neraca.debtShort,
    longTermDebt: resume.neraca.debtLong,
  };
}
