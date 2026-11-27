import { ArrowRight, CheckCircle2, Download, RefreshCw } from 'lucide-react';
import type { FinWiseAnalysisResult } from '../shared/types';
import { CategoryBudgetBarChart, CategorySpendPieChart } from './FinancialCharts';

interface BudgetPlanViewProps {
  result: FinWiseAnalysisResult;
  onDownloadReport: () => void;
}

export function BudgetPlanView({ result, onDownloadReport }: BudgetPlanViewProps) {
  const { budgetPlan, budgetHistory, auditHistory } = result;
  const totalSavingsImprovement =
    budgetPlan.baselineMonthlySpend - budgetPlan.recommendedMonthlySpend;

  return (
    <div className="space-y-6">
      {/* Summary Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Goal-Verified Monthly Budget Plan
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Finalized on Iteration {budgetPlan.iteration} · Projected savings{' '}
            <span className="font-mono font-medium text-emerald-700 tabular-nums">
              ${budgetPlan.projectedMonthlySavings.toFixed(2)}/mo
            </span>{' '}
            vs. target{' '}
            <span className="font-mono font-medium text-slate-900 tabular-nums">
              ${budgetPlan.savingsGoal.toFixed(2)}/mo
            </span>
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadReport}
          className="inline-flex items-center gap-2 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" />
          <span>Export JSON Report</span>
        </button>
      </div>

      {/* Visual Breakdown: Bar Graph & Pie Chart */}
      <div className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
        <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
          <div className="mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Baseline vs. Recommended Cap Bar Graph
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Visualizing category reductions toward your savings goal
            </p>
          </div>
          <CategoryBudgetBarChart categories={budgetPlan.categories} />
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
          <div className="mb-4">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Category Share Pie Chart
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              Proportion of monthly baseline spending by category
            </p>
          </div>
          <CategorySpendPieChart summaries={result.categorySummaries} />
        </div>
      </div>

      {/* Self-Checking Loop Audit Trail */}
      {auditHistory.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Goal Critic Self-Checking Loop History
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {auditHistory.map((audit) => {
              const passed = audit.status === 'GOAL_MET';
              const matchingPlan = budgetHistory.find((p) => p.iteration === audit.iteration);
              return (
                <div key={audit.iteration} className="px-5 py-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {passed ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <RefreshCw className="h-4 w-4 text-amber-600" />
                      )}
                      <span className="font-semibold text-slate-900">
                        Pass {audit.iteration} ·{' '}
                        <span className={passed ? 'text-emerald-700' : 'text-amber-700'}>
                          {passed
                            ? 'Goal Met'
                            : audit.status === 'GOAL_MISSED'
                              ? 'Goal Missed — Self-Correction Triggered'
                              : 'Max Iterations Reached'}
                        </span>
                      </span>
                    </div>
                    <div className="font-mono text-slate-600 tabular-nums">
                      Spend ${matchingPlan?.recommendedMonthlySpend.toFixed(2) ?? '—'} · Savings $
                      {audit.projectedSavings.toFixed(2)} / ${audit.savingsGoal.toFixed(2)}
                    </div>
                  </div>
                  <p className="mt-1.5 text-slate-600">{audit.criticFeedback}</p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Category Allocation Table */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Category Cap Allocations
            </h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {budgetPlan.strategyNote || 'Balanced reductions protecting essential living floors.'}
            </p>
          </div>
          <div className="text-right font-mono text-xs tabular-nums">
            <span className="text-slate-500">Monthly Spend Reduction: </span>
            <span className="font-semibold text-emerald-700">
              -${Math.max(0, totalSavingsImprovement).toFixed(2)}/mo
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
                <th className="px-5 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 text-right font-medium">3-Mo Avg Baseline</th>
                <th className="px-4 py-2.5 text-right font-medium">Recommended Cap</th>
                <th className="px-4 py-2.5 text-right font-medium">Monthly Change</th>
                <th className="px-5 py-2.5 font-medium">Planner Rationale</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {budgetPlan.categories.map((cat) => {
                const isCut = cat.deltaAmount < -0.5;
                return (
                  <tr key={cat.category} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <span className="font-medium text-slate-900">{cat.category}</span>
                      <span className="mx-1.5 text-slate-300" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500">
                        {cat.isEssential ? 'Essential' : 'Discretionary'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600 tabular-nums">
                      ${cat.baselineMonthly.toFixed(2)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      ${cat.recommendedMonthly.toFixed(2)}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-medium tabular-nums ${
                        isCut ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {cat.deltaAmount > 0 ? '+' : ''}
                      ${cat.deltaAmount.toFixed(2)} ({cat.deltaPercent > 0 ? '+' : ''}
                      {cat.deltaPercent.toFixed(1)}%)
                    </td>
                    <td className="px-5 py-3 text-slate-600">{cat.rationale}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900">
                <td className="px-5 py-3">Total Monthly Outflow</td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  ${budgetPlan.baselineMonthlySpend.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums">
                  ${budgetPlan.recommendedMonthlySpend.toFixed(2)}
                </td>
                <td className="px-4 py-3 text-right font-mono text-emerald-700 tabular-nums">
                  -${Math.max(0, totalSavingsImprovement).toFixed(2)}
                </td>
                <td className="px-5 py-3 text-slate-600 font-normal">
                  Remaining to savings: ${budgetPlan.projectedMonthlySavings.toFixed(2)}/mo
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Recommended Subscription Cancellations */}
      {budgetPlan.cancellationsRecommended.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="border-b border-slate-200 px-5 py-3.5">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Recommended Subscription Cancellations & Downgrades
            </h3>
          </div>
          <div className="divide-y divide-slate-100">
            {budgetPlan.cancellationsRecommended.map((sub, idx) => (
              <div
                key={`${sub.merchant}-${idx}`}
                className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 text-xs"
              >
                <div>
                  <div className="font-medium text-slate-900">{sub.merchant}</div>
                  <div className="mt-0.5 text-slate-600">{sub.reason}</div>
                </div>
                <div className="flex items-center gap-2 font-mono font-semibold text-emerald-700 tabular-nums">
                  <ArrowRight className="h-3.5 w-3.5" />
                  <span>Save ${sub.monthlySavings.toFixed(2)}/mo</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
