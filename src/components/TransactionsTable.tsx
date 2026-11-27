import { useMemo, useState } from 'react';
import { AlertTriangle, Search } from 'lucide-react';
import type { CategorizedTransaction, RawTransaction } from '../shared/types';

interface TransactionsTableProps {
  categorized: CategorizedTransaction[] | null;
  rawTransactions: RawTransaction[];
}

export function TransactionsTable({ categorized, rawTransactions }: TransactionsTableProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'flagged' | 'recurring' | 'income'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');

  const rows = useMemo(() => {
    const base: Array<{
      id: string;
      date: string;
      merchant: string;
      description: string;
      category: string;
      isEssential: boolean;
      isRecurring: boolean;
      anomalyFlag: CategorizedTransaction['anomalyFlag'];
      anomalyReason?: string;
      amount: number;
    }> = categorized
      ? categorized.map((t) => ({
          id: t.id,
          date: t.date,
          merchant: t.merchant,
          description: t.description,
          category: t.category,
          isEssential: t.isEssential,
          isRecurring: t.isRecurring,
          anomalyFlag: t.anomalyFlag ?? null,
          anomalyReason: t.anomalyReason,
          amount: t.amount,
        }))
      : rawTransactions.map((t) => ({
          id: t.id,
          date: t.date,
          merchant: t.description,
          description: t.description,
          category: 'Pending analysis',
          isEssential: false,
          isRecurring: false,
          anomalyFlag: null,
          amount: t.amount,
        }));

    return base.filter((row) => {
      if (filterMode === 'flagged' && !row.anomalyFlag) return false;
      if (filterMode === 'recurring' && !row.isRecurring) return false;
      if (filterMode === 'income' && row.amount <= 0) return false;
      if (selectedCategory !== 'all' && row.category !== selectedCategory) return false;

      if (search.trim()) {
        const q = search.toLowerCase();
        const match =
          row.merchant.toLowerCase().includes(q) ||
          row.description.toLowerCase().includes(q) ||
          row.category.toLowerCase().includes(q) ||
          row.date.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [categorized, rawTransactions, filterMode, selectedCategory, search]);

  const categories = useMemo(() => {
    if (!categorized) return [];
    return Array.from(new Set(categorized.map((t) => t.category))).sort();
  }, [categorized]);

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Transaction Ledger
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Showing {rows.length} of {categorized ? categorized.length : rawTransactions.length}{' '}
            entries
            {!categorized ? ' · Uncategorized preview' : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search merchant or date..."
              className="w-52 rounded-md border border-slate-200 bg-white py-1.5 pr-3 pl-8 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none"
            />
          </div>

          {categories.length > 0 && (
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              aria-label="Filter by category"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="all">All categories</option>
              {categories.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
            {(
              [
                ['all', 'All'],
                ['flagged', 'Flagged'],
                ['recurring', 'Recurring'],
                ['income', 'Income'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilterMode(key)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 text-slate-500">
              <th className="px-5 py-2.5 font-medium">Date</th>
              <th className="px-4 py-2.5 font-medium">Merchant / Statement Line</th>
              <th className="px-4 py-2.5 font-medium">Category & Classification</th>
              <th className="px-4 py-2.5 font-medium">Audit Note</th>
              <th className="px-5 py-2.5 text-right font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-5 py-10 text-center text-sm text-slate-500">
                  No transactions match the current filters.
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isIncome = row.amount > 0;
                const isDuplicateOrSpike =
                  row.anomalyFlag === 'duplicate_charge' || row.anomalyFlag === 'spending_spike';
                const isUnnecessarySub = row.anomalyFlag === 'unnecessary_subscription';

                return (
                  <tr
                    key={row.id}
                    className={`transition-colors hover:bg-slate-50 ${
                      isDuplicateOrSpike ? 'bg-red-50/35' : ''
                    }`}
                  >
                    <td className="px-5 py-2.5 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                      {row.date}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-slate-900">{row.merchant}</div>
                      {row.merchant !== row.description && (
                        <div className="font-mono text-[11px] text-slate-400">
                          {row.description}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">
                      <span>{row.category}</span>
                      {categorized && !isIncome && (
                        <>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500">
                            {row.isEssential ? 'Essential' : 'Discretionary'}
                          </span>
                        </>
                      )}
                      {row.isRecurring && !isIncome && (
                        <>
                          <span className="mx-1.5 text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-slate-500">Recurring</span>
                        </>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {isDuplicateOrSpike && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{row.anomalyReason || 'Flagged anomaly'}</span>
                        </span>
                      )}
                      {isUnnecessarySub && (
                        <span className="inline-flex items-center gap-1.5 font-medium text-amber-700">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{row.anomalyReason || 'Review subscription'}</span>
                        </span>
                      )}
                      {!row.anomalyFlag && <span className="text-slate-400">—</span>}
                    </td>
                    <td
                      className={`px-5 py-2.5 text-right font-mono font-medium tabular-nums whitespace-nowrap ${
                        isIncome ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {isIncome ? '+' : '-'}$
                      {Math.abs(row.amount).toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
