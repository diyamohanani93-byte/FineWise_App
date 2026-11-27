import type {
  CategorizedTransaction,
  CategorySummary,
  FinancialAnomaly,
  RawTransaction,
  RecurringExpense,
  TransactionCategory,
} from '../../shared/types.ts';

export const VALID_CATEGORIES: TransactionCategory[] = [
  'Housing & Utilities',
  'Groceries',
  'Dining & Coffee',
  'Subscriptions & SaaS',
  'Transportation',
  'Shopping & Discretionary',
  'Health & Wellness',
  'Travel & Events',
  'Income & Transfers',
];

export function getMonthCount(transactions: RawTransaction[]): number {
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  return Math.max(1, months.size);
}

export function getMonthsCovered(transactions: RawTransaction[]): string[] {
  return Array.from(new Set(transactions.map((t) => t.date.slice(0, 7)))).sort();
}

export function normalizeMerchantKey(description: string): string {
  return description
    .toUpperCase()
    .replace(/[#*]\S+/g, '')
    .replace(/\d{3,}/g, '')
    .replace(/\b(US|USA|CA|SF|SAN FRAN|INC|LLC)\b/g, '')
    .replace(/[^A-Z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function summarizeUniqueMerchants(transactions: RawTransaction[]) {
  const map = new Map<
    string,
    {
      descriptionSample: string;
      count: number;
      totalAmount: number;
      dates: string[];
      amounts: number[];
    }
  >();

  for (const tx of transactions) {
    const key = tx.description.trim();
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalAmount = Math.round((existing.totalAmount + tx.amount) * 100) / 100;
      existing.dates.push(tx.date);
      existing.amounts.push(tx.amount);
    } else {
      map.set(key, {
        descriptionSample: key,
        count: 1,
        totalAmount: tx.amount,
        dates: [tx.date],
        amounts: [tx.amount],
      });
    }
  }

  return Array.from(map.values());
}

export function buildCategorySummaries(
  categorized: CategorizedTransaction[],
  monthCount: number,
): CategorySummary[] {
  const totals = new Map<
    TransactionCategory,
    { total: number; count: number; essentialVotes: number }
  >();

  let grandTotalSpend = 0;

  for (const tx of categorized) {
    if (tx.amount >= 0 || tx.category === 'Income & Transfers') continue;
    const abs = Math.abs(tx.amount);
    grandTotalSpend += abs;

    const current = totals.get(tx.category) ?? { total: 0, count: 0, essentialVotes: 0 };
    current.total += abs;
    current.count += 1;
    if (tx.isEssential) current.essentialVotes += 1;
    totals.set(tx.category, current);
  }

  const summaries: CategorySummary[] = [];
  for (const [category, data] of totals.entries()) {
    const threeMonthTotal = Math.round(data.total * 100) / 100;
    const monthlyAverage = Math.round((data.total / monthCount) * 100) / 100;
    const sharePercent =
      grandTotalSpend > 0 ? Math.round((data.total / grandTotalSpend) * 1000) / 10 : 0;

    summaries.push({
      category,
      threeMonthTotal,
      monthlyAverage,
      transactionCount: data.count,
      isEssential: data.essentialVotes >= Math.ceil(data.count / 2),
      sharePercent,
    });
  }

  return summaries.sort((a, b) => b.monthlyAverage - a.monthlyAverage);
}

export interface StatisticalAnomalyCandidates {
  duplicateCandidates: {
    date: string;
    description: string;
    amount: number;
    transactionIds: string[];
  }[];
  recurringCandidates: {
    merchantKey: string;
    sampleDescription: string;
    category: TransactionCategory;
    occurrences: number;
    distinctMonths: number;
    averageAmount: number;
    isEssential: boolean;
  }[];
  spikeCandidates: {
    transactionId: string;
    date: string;
    description: string;
    category: TransactionCategory;
    amount: number;
    categoryMedian: number;
    multipleOfMedian: number;
    zScore: number;
  }[];
}

export function computeStatisticalAnomalyCandidates(
  categorized: CategorizedTransaction[],
): StatisticalAnomalyCandidates {
  const expenses = categorized.filter((t) => t.amount < 0 && t.category !== 'Income & Transfers');

  // 1. Exact same-day duplicate charges (same date, same normalized merchant, same exact amount)
  const dayMerchantMap = new Map<string, CategorizedTransaction[]>();
  for (const tx of expenses) {
    const key = `${tx.date}__${normalizeMerchantKey(tx.description)}__${Math.abs(tx.amount).toFixed(2)}`;
    const list = dayMerchantMap.get(key) ?? [];
    list.push(tx);
    dayMerchantMap.set(key, list);
  }

  const duplicateCandidates: StatisticalAnomalyCandidates['duplicateCandidates'] = [];
  for (const list of dayMerchantMap.values()) {
    if (list.length >= 2) {
      duplicateCandidates.push({
        date: list[0].date,
        description: list[0].description,
        amount: Math.abs(list[0].amount),
        transactionIds: list.map((t) => t.id),
      });
    }
  }

  // 2. Recurring candidates across >= 2 distinct months with consistent amount
  const merchantGroups = new Map<string, CategorizedTransaction[]>();
  for (const tx of expenses) {
    const key = normalizeMerchantKey(tx.description);
    const list = merchantGroups.get(key) ?? [];
    list.push(tx);
    merchantGroups.set(key, list);
  }

  const recurringCandidates: StatisticalAnomalyCandidates['recurringCandidates'] = [];
  for (const [merchantKey, list] of merchantGroups.entries()) {
    const months = new Set(list.map((t) => t.date.slice(0, 7)));
    if (months.size < 2) continue;

    const amounts = list.map((t) => Math.abs(t.amount));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const maxDev = Math.max(...amounts.map((a) => Math.abs(a - avg)));
    const isConsistentAmount = avg > 0 && maxDev / avg <= 0.15;

    if (isConsistentAmount || list[0].category === 'Subscriptions & SaaS') {
      recurringCandidates.push({
        merchantKey,
        sampleDescription: list[0].merchant || list[0].description,
        category: list[0].category,
        occurrences: list.length,
        distinctMonths: months.size,
        averageAmount: Math.round(avg * 100) / 100,
        isEssential: list[0].isEssential,
      });
    }
  }

  // 3. Unusual spending spikes (both within-category & overall non-housing outlier scan)
  const nonHousing = expenses.filter((t) => t.category !== 'Housing & Utilities');
  const allNonHousingAmounts = nonHousing.map((t) => Math.abs(t.amount)).sort((a, b) => a - b);
  const globalMedian =
    allNonHousingAmounts.length > 0
      ? allNonHousingAmounts[Math.floor(allNonHousingAmounts.length / 2)]
      : 50;
  const globalMean =
    allNonHousingAmounts.reduce((a, b) => a + b, 0) / Math.max(1, allNonHousingAmounts.length);
  const globalVariance =
    allNonHousingAmounts.reduce((s, v) => s + (v - globalMean) ** 2, 0) /
    Math.max(1, allNonHousingAmounts.length);
  const globalStd = Math.sqrt(globalVariance) || 1;

  const byCategory = new Map<TransactionCategory, number[]>();
  for (const tx of nonHousing) {
    const arr = byCategory.get(tx.category) ?? [];
    arr.push(Math.abs(tx.amount));
    byCategory.set(tx.category, arr);
  }

  const spikeCandidates: StatisticalAnomalyCandidates['spikeCandidates'] = [];
  for (const tx of nonHousing) {
    const amt = Math.abs(tx.amount);
    const catAmts = (byCategory.get(tx.category) ?? [amt]).slice().sort((a, b) => a - b);
    const catMedian = catAmts[Math.floor(catAmts.length / 2)] || globalMedian;
    const zScore = Math.round(((amt - globalMean) / globalStd) * 100) / 100;
    const multiple = Math.round((amt / Math.max(1, Math.min(catMedian, globalMedian))) * 10) / 10;

    if ((amt >= 300 && zScore >= 1.5) || (amt >= 250 && multiple >= 3.5)) {
      spikeCandidates.push({
        transactionId: tx.id,
        date: tx.date,
        description: tx.description,
        category: tx.category,
        amount: amt,
        categoryMedian: Math.round(catMedian * 100) / 100,
        multipleOfMedian: multiple,
        zScore,
      });
    }
  }

  return {
    duplicateCandidates,
    recurringCandidates: recurringCandidates.sort((a, b) => b.averageAmount - a.averageAmount),
    spikeCandidates: spikeCandidates.sort((a, b) => b.amount - a.amount),
  };
}

export function computeMonthlyTimeline(
  categorized: CategorizedTransaction[],
  anomalies: FinancialAnomaly[],
) {
  const spikeTxIds = new Set(
    anomalies
      .filter((a) => a.type === 'spending_spike')
      .flatMap((a) => a.affectedTransactionIds),
  );

  const monthMap = new Map<string, { totalSpend: number; income: number; spikeAmount: number }>();

  for (const tx of categorized) {
    const month = tx.date.slice(0, 7);
    const current = monthMap.get(month) ?? { totalSpend: 0, income: 0, spikeAmount: 0 };
    if (tx.amount >= 0) {
      current.income += tx.amount;
    } else {
      const abs = Math.abs(tx.amount);
      current.totalSpend += abs;
      if (spikeTxIds.has(tx.id)) {
        current.spikeAmount += abs;
      }
    }
    monthMap.set(month, current);
  }

  const formatter = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  return Array.from(monthMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, vals]) => {
      const [y, m] = month.split('-').map(Number);
      const label = formatter.format(new Date(Date.UTC(y, (m || 1) - 1, 1)));
      return {
        month,
        label,
        totalSpend: Math.round(vals.totalSpend * 100) / 100,
        income: Math.round(vals.income * 100) / 100,
        spikeAmount: Math.round(vals.spikeAmount * 100) / 100,
      };
    });
}

export function evaluateBudgetFeasibility(params: {
  monthlyIncome: number;
  savingsGoal: number;
  categoryCaps: { category: TransactionCategory; recommendedMonthly: number }[];
  summaries: CategorySummary[];
}) {
  const summaryMap = new Map(params.summaries.map((s) => [s.category, s]));
  let recommendedMonthlySpend = 0;
  let baselineMonthlySpend = 0;
  let essentialFloorViolation = false;

  const breakdown = params.summaries.map((summary) => {
    const proposed = params.categoryCaps.find((c) => c.category === summary.category);
    const rec = proposed ? Math.max(0, Math.round(proposed.recommendedMonthly * 100) / 100) : summary.monthlyAverage;

    // Protect core housing & utilities floor (allow at most 10% efficiency on utilities, never below 90% of housing+utilities baseline)
    if (summary.category === 'Housing & Utilities' && rec < summary.monthlyAverage * 0.9) {
      essentialFloorViolation = true;
    }

    recommendedMonthlySpend += rec;
    baselineMonthlySpend += summary.monthlyAverage;

    const delta = Math.round((rec - summary.monthlyAverage) * 100) / 100;
    const deltaPct =
      summary.monthlyAverage > 0 ? Math.round((delta / summary.monthlyAverage) * 1000) / 10 : 0;

    return {
      category: summary.category,
      baselineMonthly: summary.monthlyAverage,
      recommendedMonthly: rec,
      deltaAmount: delta,
      deltaPercent: deltaPct,
      isEssential: summary.isEssential,
    };
  });

  // Include any proposed category that might not have been in summaryMap (defensive)
  for (const cap of params.categoryCaps) {
    if (!summaryMap.has(cap.category) && cap.category !== 'Income & Transfers') {
      recommendedMonthlySpend += cap.recommendedMonthly;
    }
  }

  recommendedMonthlySpend = Math.round(recommendedMonthlySpend * 100) / 100;
  baselineMonthlySpend = Math.round(baselineMonthlySpend * 100) / 100;
  const projectedMonthlySavings =
    Math.round((params.monthlyIncome - recommendedMonthlySpend) * 100) / 100;
  const gapAmount = Math.round((params.savingsGoal - projectedMonthlySavings) * 100) / 100;

  return {
    monthlyIncome: params.monthlyIncome,
    baselineMonthlySpend,
    recommendedMonthlySpend,
    projectedMonthlySavings,
    savingsGoal: params.savingsGoal,
    goalMet: projectedMonthlySavings >= params.savingsGoal - 0.5 && !essentialFloorViolation,
    gapAmount: Math.max(0, gapAmount),
    essentialFloorViolation,
    breakdown,
  };
}

export function buildRecurringExpensesFromFindings(
  findings: RecurringExpense[],
): RecurringExpense[] {
  return findings
    .map((r) => ({
      ...r,
      annualizedCost: Math.round(r.monthlyAmount * 12 * 100) / 100,
    }))
    .sort((a, b) => b.monthlyAmount - a.monthlyAmount);
}
