export type CategorySection = 'cashflow_monthly' | 'cashflow_annual' | 'neraca';

export type CashflowBucket =
  | 'income'
  | 'savings'
  | 'insurance'
  | 'household'
  | 'social'
  | 'lifestyle'
  | 'debt_installment';

export type NeracaBucket =
  | 'asset_liquid'
  | 'asset_invest'
  | 'asset_nonliquid'
  | 'debt_short'
  | 'debt_long';

export type ResumeBucket = CashflowBucket | NeracaBucket;

export type EvaluationStatus = 'aman' | 'kurang' | 'uncomputable';

export interface CashflowEntry {
  id?: string;
  name?: string;
  bucket: CashflowBucket;
  amount: number;
  isMortgage?: boolean;
  section?: 'cashflow_monthly' | 'cashflow_annual';
  isDeleted?: boolean;
}

export interface NeracaSummary {
  assetLiquid: number;
  assetInvest: number;
  assetNonLiquid: number;
  debtShort: number;
  debtLong: number;
}

export type ResumeBenchmarkBucketKey =
  | 'savings'
  | 'household'
  | 'debt_installment'
  | 'lifestyle'
  | 'social';

export interface ResumeBucketResult {
  key: ResumeBenchmarkBucketKey;
  label: string;
  amount: number;
  percentage: number | null;
  displayPercentage: string;
  benchmarkDirection: 'min' | 'max';
  benchmarkTarget: number;
  benchmarkLabel: string;
  status: EvaluationStatus;
}

export interface ResumeCashflowSummary {
  totalIncome: number;
  totalSavings: number;
  totalInsurance: number;
  totalHousehold: number;
  totalSocial: number;
  totalLifestyle: number;
  totalDebtInstallment: number;
  mortgageInstallment: number;
  nonMortgageInstallment: number;
  monthlyExpenseExclSavings: number;
  totalOutflow: number;
  remainingCashflow: number;
}

export interface ResumeNeracaSummary extends NeracaSummary {
  totalAssets: number;
  totalDebt: number;
  netWorth: number;
  assetLiquidShare: number | null;
  assetInvestShare: number | null;
  assetNonLiquidShare: number | null;
  debtShortShare: number | null;
  debtLongShare: number | null;
}

export interface ResumeResult {
  cashflow: ResumeCashflowSummary;
  neraca: ResumeNeracaSummary;
  buckets: ResumeBucketResult[];
}

export interface FinancialRatioInput {
  monthlyIncome: number;
  pureSavingsMonthly: number;
  monthlyExpensesExclSavings: number;
  monthlyDebtInstallment: number;
  monthlyMortgageInstallment: number;
  liquidAssets: number;
  investmentAssets: number;
  nonLiquidAssets: number;
  shortTermDebt: number;
  longTermDebt: number;
}

export type RatioId =
  | 'liquidity'
  | 'liquid_to_net_worth'
  | 'savings'
  | 'debt_to_asset'
  | 'debt_service'
  | 'non_mortgage_debt_service'
  | 'invest_to_net_worth'
  | 'solvency';

export interface RatioResult {
  id: RatioId;
  order: number;
  name: string;
  unit: 'multiplier' | 'percent';
  value: number | null;
  displayValue: string;
  benchmarkLabel: string;
  status: EvaluationStatus;
  statusLabel: string;
  commentary: string;
  isExcessLiquidity?: boolean;
}

export interface CheckUpResult {
  scoreNumerator: number;
  scoreDenominator: number;
  scoreLabel: string;
  ratios: RatioResult[];
}

export interface DefaultCategoryItem {
  name: string;
  isMortgage?: boolean;
  isWalletSync?: boolean;
}

export interface DefaultCategoryGroup {
  section: CategorySection;
  groupKey: string;
  groupLabel: string;
  resumeBucket: ResumeBucket;
  sortOrder: number;
  defaultItems: DefaultCategoryItem[];
}
