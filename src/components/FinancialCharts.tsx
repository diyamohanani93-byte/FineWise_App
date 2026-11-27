import { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, MessageSquare } from 'lucide-react';
import type {
  BudgetCategoryAllocation,
  CategorizedTransaction,
  CategorySummary,
  RawTransaction,
} from '../shared/types';

const CATEGORY_PALETTE = [
  '#0f766e', // deep emerald
  '#1e293b', // slate 800
  '#0284c7', // sky 600
  '#d97706', // amber 600
  '#dc2626', // crimson 600
  '#4f46e5', // indigo 600
  '#059669', // emerald 600
  '#64748b', // slate 500
];

interface CategorySpendPieChartProps {
  summaries: CategorySummary[];
}

export function CategorySpendPieChart({ summaries }: CategorySpendPieChartProps) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const items = summaries.filter((s) => s.monthlyAverage > 0);
  const totalMonthly = items.reduce((s, item) => s + item.monthlyAverage, 0);

  if (items.length === 0 || totalMonthly <= 0) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-slate-500">
        No category spend breakdown available.
      </div>
    );
  }

  const size = 220;
  const center = size / 2;
  const radius = 84;
  const innerRadius = 52;

  let cumulativeAngle = -Math.PI / 2;

  const slices = items.map((item, idx) => {
    const ratio = item.monthlyAverage / totalMonthly;
    const angle = ratio * Math.PI * 2;
    const startAngle = cumulativeAngle;
    const endAngle = cumulativeAngle + angle;
    cumulativeAngle = endAngle;

    const x1 = center + radius * Math.cos(startAngle);
    const y1 = center + radius * Math.sin(startAngle);
    const x2 = center + radius * Math.cos(endAngle);
    const y2 = center + radius * Math.sin(endAngle);

    const ix1 = center + innerRadius * Math.cos(endAngle);
    const iy1 = center + innerRadius * Math.sin(endAngle);
    const ix2 = center + innerRadius * Math.cos(startAngle);
    const iy2 = center + innerRadius * Math.sin(startAngle);

    const largeArc = angle > Math.PI ? 1 : 0;

    // Handle single 100% slice safely
    const pathData =
      items.length === 1
        ? [
            `M ${center} ${center - radius}`,
            `A ${radius} ${radius} 0 1 1 ${center - 0.01} ${center - radius}`,
            `L ${center - 0.01} ${center - innerRadius}`,
            `A ${innerRadius} ${innerRadius} 0 1 0 ${center} ${center - innerRadius}`,
            'Z',
          ].join(' ')
        : [
            `M ${x1} ${y1}`,
            `A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`,
            `L ${ix1} ${iy1}`,
            `A ${innerRadius} ${innerRadius} 0 ${largeArc} 0 ${ix2} ${iy2}`,
            'Z',
          ].join(' ');

    return {
      ...item,
      color: CATEGORY_PALETTE[idx % CATEGORY_PALETTE.length],
      pathData,
    };
  });

  const focused = slices.find((s) => s.category === activeCategory) ?? null;

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-start">
      <div className="relative shrink-0">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label="Category spending distribution pie chart"
        >
          {slices.map((slice) => {
            const isActive = activeCategory === slice.category;
            const isDimmed = activeCategory !== null && !isActive;
            return (
              <path
                key={slice.category}
                d={slice.pathData}
                fill={slice.color}
                stroke="#ffffff"
                strokeWidth={2}
                opacity={isDimmed ? 0.45 : 1}
                className="cursor-pointer transition-opacity duration-150"
                onMouseEnter={() => setActiveCategory(slice.category)}
                onMouseLeave={() => setActiveCategory(null)}
                onClick={() =>
                  setActiveCategory((prev) =>
                    prev === slice.category ? null : slice.category,
                  )
                }
              />
            );
          })}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
          <span className="max-w-[92px] truncate text-[11px] font-medium text-slate-500">
            {focused ? focused.category : 'Monthly Avg'}
          </span>
          <span className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
            ${(focused ? focused.monthlyAverage : totalMonthly).toLocaleString('en-US', {
              maximumFractionDigits: 0,
            })}
          </span>
          <span className="font-mono text-[11px] text-slate-500 tabular-nums">
            {focused ? `${focused.sharePercent.toFixed(1)}%` : '100%'}
          </span>
        </div>
      </div>

      <div className="min-w-0 flex-1 space-y-1.5 w-full">
        {slices.map((slice) => {
          const isActive = activeCategory === slice.category;
          return (
            <button
              key={slice.category}
              type="button"
              onMouseEnter={() => setActiveCategory(slice.category)}
              onMouseLeave={() => setActiveCategory(null)}
              onClick={() =>
                setActiveCategory((prev) =>
                  prev === slice.category ? null : slice.category,
                )
              }
              className={`flex w-full items-center justify-between gap-3 rounded px-2 py-1 text-left text-xs transition-colors ${
                isActive ? 'bg-slate-100' : 'hover:bg-slate-50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-xs"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="truncate font-medium text-slate-800">
                  {slice.category}
                </span>
              </span>
              <span className="shrink-0 font-mono text-slate-700 tabular-nums">
                ${slice.monthlyAverage.toFixed(0)}/mo{' '}
                <span className="text-slate-400">({slice.sharePercent.toFixed(1)}%)</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface CategoryBudgetBarChartProps {
  categories: BudgetCategoryAllocation[];
}

export function CategoryBudgetBarChart({ categories }: CategoryBudgetBarChartProps) {
  const [hoveredCat, setHoveredCat] = useState<string | null>(null);

  if (categories.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-xs text-slate-500">
        No category budget comparison available.
      </div>
    );
  }

  const sorted = [...categories].sort((a, b) => b.baselineMonthly - a.baselineMonthly);
  const maxVal = Math.max(
    ...sorted.flatMap((c) => [c.baselineMonthly, c.recommendedMonthly]),
    100,
  );

  return (
    <div className="w-full space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-300" />
            <span>Baseline Monthly Avg</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-700" />
            <span>Recommended Cap</span>
          </span>
        </div>
        {hoveredCat && (
          <span className="font-mono text-[11px] text-slate-700 tabular-nums">
            {hoveredCat}
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        {sorted.map((cat) => {
          const basePct = Math.max(2, (cat.baselineMonthly / maxVal) * 100);
          const recPct = Math.max(2, (cat.recommendedMonthly / maxVal) * 100);
          const isCut = cat.deltaAmount < -0.5;

          return (
            <div
              key={cat.category}
              onMouseEnter={() =>
                setHoveredCat(
                  `${cat.category}: $${cat.baselineMonthly.toFixed(0)} → $${cat.recommendedMonthly.toFixed(0)}`,
                )
              }
              onMouseLeave={() => setHoveredCat(null)}
              className="rounded px-1.5 py-1 transition-colors hover:bg-slate-50"
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="truncate font-medium text-slate-800">{cat.category}</span>
                <span className="shrink-0 font-mono text-[11px] tabular-nums">
                  <span className="text-slate-500">${cat.baselineMonthly.toFixed(0)}</span>
                  <span className="mx-1 text-slate-400">→</span>
                  <span className="font-semibold text-slate-900">
                    ${cat.recommendedMonthly.toFixed(0)}
                  </span>
                  {isCut && (
                    <span className="ml-1.5 text-emerald-700">
                      (-${Math.abs(cat.deltaAmount).toFixed(0)})
                    </span>
                  )}
                </span>
              </div>

              <div className="space-y-1">
                <div className="h-2 w-full overflow-hidden rounded-xs bg-slate-100">
                  <div
                    className="h-full rounded-xs bg-slate-400 transition-all duration-200"
                    style={{ width: `${basePct}%` }}
                  />
                </div>
                <div className="h-2 w-full overflow-hidden rounded-xs bg-slate-100">
                  <div
                    className="h-full rounded-xs bg-emerald-700 transition-all duration-200"
                    style={{ width: `${recPct}%` }}
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface DailySpendingFlowChartProps {
  transactions: Array<RawTransaction | CategorizedTransaction>;
  monthlyIncome: number;
  savingsGoal: number;
  onAskAboutDay?: (prompt: string) => void;
}

export function DailySpendingFlowChart({
  transactions,
  monthlyIncome,
  savingsGoal,
  onAskAboutDay,
}: DailySpendingFlowChartProps) {
  const months = useMemo(
    () => Array.from(new Set(transactions.map((t) => t.date.slice(0, 7)))).sort(),
    [transactions],
  );

  // Pick the month with highest total outflow by default (highlights spike month like 2026-10)
  const defaultMonth = useMemo(() => {
    if (months.length === 0) return '';
    let bestMonth = months[months.length - 1];
    let maxOutflow = -1;
    for (const m of months) {
      const sum = transactions
        .filter((t) => t.date.startsWith(m) && t.amount < 0)
        .reduce((s, t) => s + Math.abs(t.amount), 0);
      if (sum > maxOutflow) {
        maxOutflow = sum;
        bestMonth = m;
      }
    }
    return bestMonth;
  }, [months, transactions]);

  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const activeMonth = months.includes(selectedMonth) ? selectedMonth : defaultMonth;

  const dayMap = useMemo(() => {
    const map = new Map<
      string,
      {
        spend: number;
        income: number;
        hasFlag: boolean;
        items: Array<RawTransaction | CategorizedTransaction>;
      }
    >();

    for (const tx of transactions) {
      if (!tx.date.startsWith(activeMonth)) continue;
      const entry = map.get(tx.date) ?? {
        spend: 0,
        income: 0,
        hasFlag: false,
        items: [],
      };
      if (tx.amount < 0) {
        entry.spend += Math.abs(tx.amount);
      } else {
        entry.income += tx.amount;
      }
      if ('anomalyFlag' in tx && (tx.anomalyFlag === 'duplicate_charge' || tx.anomalyFlag === 'spending_spike')) {
        entry.hasFlag = true;
      }
      // Also detect duplicate same-day charges or large spikes in raw mode
      entry.items.push(tx);
      map.set(tx.date, entry);
    }

    // Mark raw same-day identical charges or large single-day spikes (> $400 non-rent)
    for (const entry of map.values()) {
      const expenses = entry.items.filter((i) => i.amount < 0);
      const seen = new Set<string>();
      for (const e of expenses) {
        const sig = `${e.description.toUpperCase()}__${Math.abs(e.amount).toFixed(2)}`;
        if (seen.has(sig)) entry.hasFlag = true;
        seen.add(sig);
        if (Math.abs(e.amount) >= 400 && !e.description.toUpperCase().includes('RENT')) {
          entry.hasFlag = true;
        }
      }
    }

    return map;
  }, [transactions, activeMonth]);

  const calendarDays = useMemo(() => {
    if (!activeMonth) return [];
    const [yStr, mStr] = activeMonth.split('-');
    const year = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const firstWeekday = new Date(Date.UTC(year, monthIdx, 1)).getUTCDay(); // 0=Sun

    const cells: Array<{
      date: string | null;
      dayNum: number | null;
      spend: number;
      income: number;
      hasFlag: boolean;
      items: Array<RawTransaction | CategorizedTransaction>;
    }> = [];

    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ date: null, dayNum: null, spend: 0, income: 0, hasFlag: false, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${activeMonth}-${String(d).padStart(2, '0')}`;
      const info = dayMap.get(dateStr);
      cells.push({
        date: dateStr,
        dayNum: d,
        spend: info ? Math.round(info.spend * 100) / 100 : 0,
        income: info ? Math.round(info.income * 100) / 100 : 0,
        hasFlag: info?.hasFlag ?? false,
        items: info?.items ?? [],
      });
    }
    return cells;
  }, [activeMonth, dayMap]);

  // Default selected day: highest spending day in the active month
  const highestSpendDay = useMemo(() => {
    let bestDate: string | null = null;
    let bestSpend = -1;
    for (const c of calendarDays) {
      if (c.date && c.spend > bestSpend) {
        bestSpend = c.spend;
        bestDate = c.date;
      }
    }
    return bestDate;
  }, [calendarDays]);

  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const activeDayDate =
    selectedDay && selectedDay.startsWith(activeMonth) ? selectedDay : highestSpendDay;

  const activeDayInfo = calendarDays.find((c) => c.date === activeDayDate) ?? null;

  const dailyTargetAllowance = Math.max(25, Math.round((monthlyIncome - savingsGoal) / 30));
  const actualDays = calendarDays.filter((c) => c.date !== null);
  const maxDaySpend = Math.max(dailyTargetAllowance * 1.5, ...actualDays.map((d) => d.spend), 100);

  const spendDaysCount = actualDays.filter((d) => d.spend > 0).length;
  const zeroSpendDaysCount = actualDays.filter((d) => d.spend === 0).length;

  const monthFormatter = new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const formatMonthLabel = (m: string) => {
    const [y, mo] = m.split('-').map(Number);
    return monthFormatter.format(new Date(Date.UTC(y, (mo || 1) - 1, 1)));
  };

  // Build contextual friendly prompt for the selected day
  const dayPromptMessage = useMemo(() => {
    if (!activeDayInfo || !activeDayInfo.date) {
      return 'Select any highlighted day on the calendar or flow graph to inspect spending activity.';
    }
    if (activeDayInfo.spend > 0) {
      const topMerchant = activeDayInfo.items
        .filter((i) => i.amount < 0)
        .sort((a, b) => a.amount - b.amount)[0];
      if (activeDayInfo.hasFlag) {
        return `Heads up: On ${activeDayInfo.date}, you spent $${activeDayInfo.spend.toFixed(2)} (${topMerchant?.description ?? 'flagged activity'}). That triggered an anomaly alert—review this charge or ask the AI Assistant how it affects your $${savingsGoal.toFixed(0)}/mo savings goal.`;
      }
      if (activeDayInfo.spend > dailyTargetAllowance * 2) {
        return `High-outflow day on ${activeDayInfo.date}: $${activeDayInfo.spend.toFixed(2)} spent (mainly ${topMerchant?.description ?? 'recurring/essential bills'}). Keeping discretionary days under $${dailyTargetAllowance}/day helps hit your $${savingsGoal.toFixed(0)}/mo savings target.`;
      }
      return `Spend day (${activeDayInfo.date}): $${activeDayInfo.spend.toFixed(2)} spent at ${topMerchant?.description ?? 'merchants'}. Within manageable daily pace against your ~$${dailyTargetAllowance}/day target budget.`;
    }
    if (activeDayInfo.income > 0) {
      return `Payday inflow on ${activeDayInfo.date}: +$${activeDayInfo.income.toFixed(2)} deposited with $0 spent. Great time to set aside your $${savingsGoal.toFixed(0)}/mo savings transfer first.`;
    }
    return `Zero-spend day on ${activeDayInfo.date}. You had $0.00 in outflows, giving you extra room toward your $${savingsGoal.toFixed(0)}/mo savings goal.`;
  }, [activeDayInfo, dailyTargetAllowance, savingsGoal]);

  if (months.length === 0) {
    return null;
  }

  return (
    <div className="space-y-5">
      {/* Header + Month Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-red-600" />
            <span>Spend day ({spendDaysCount} days)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-red-800 ring-1 ring-red-400" />
            <span>Spike / Duplicate alert</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-emerald-600" />
            <span>Income deposit</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs border border-slate-300 bg-slate-50" />
            <span>Zero-spend ({zeroSpendDaysCount} days)</span>
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
          {months.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setSelectedMonth(m);
                setSelectedDay(null);
              }}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeMonth === m
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {formatMonthLabel(m)}
            </button>
          ))}
        </div>
      </div>

      {/* Daily Spend Flow Bar Strip */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-[11px] text-slate-500">
          <span>Daily Outflow Flow ({formatMonthLabel(activeMonth)})</span>
          <span className="font-mono tabular-nums">
            Daily target allowance: ~${dailyTargetAllowance}/day
          </span>
        </div>
        <div className="relative flex h-24 items-end gap-1 rounded-md border border-slate-200 bg-slate-50/50 px-2.5 pt-4 pb-2">
          {/* Dashed Daily Cap Reference */}
          <div
            className="pointer-events-none absolute right-2 left-2 border-t border-dashed border-emerald-600/70"
            style={{
              bottom: `${Math.min(90, Math.max(8, (dailyTargetAllowance / maxDaySpend) * 72 + 8))}px`,
            }}
          />
          {actualDays.map((d) => {
            const hPct =
              d.spend > 0 ? Math.max(12, Math.min(100, (d.spend / maxDaySpend) * 100)) : 0;
            const isSelected = d.date === activeDayDate;
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => setSelectedDay(d.date)}
                title={`${d.date}: ${d.spend > 0 ? `-$${d.spend.toFixed(2)}` : d.income > 0 ? `+$${d.income.toFixed(2)}` : '$0.00'}`}
                className={`group flex h-full flex-1 flex-col items-center justify-end rounded-xs transition-colors ${
                  isSelected ? 'bg-slate-200/70' : 'hover:bg-slate-200/40'
                }`}
              >
                {d.spend > 0 ? (
                  <div
                    className={`w-full rounded-t-xs transition-all ${
                      d.hasFlag
                        ? 'bg-red-700'
                        : d.spend > dailyTargetAllowance * 2
                          ? 'bg-red-600'
                          : 'bg-red-400'
                    }`}
                    style={{ height: `${hPct}%` }}
                  />
                ) : d.income > 0 ? (
                  <div className="h-3 w-full rounded-t-xs bg-emerald-600" />
                ) : (
                  <div className="h-0.5 w-full bg-slate-200" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Interactive Calendar Grid + Selected Day Prompt Side-by-Side */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium text-slate-400">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              if (!cell.date || cell.dayNum === null) {
                return <div key={`empty-${idx}`} className="h-14 rounded bg-slate-50/40" />;
              }

              const isSpend = cell.spend > 0;
              const isIncome = cell.income > 0 && !isSpend;
              const isSelected = cell.date === activeDayDate;

              let cellStyle =
                'border-slate-200 bg-white text-slate-700 hover:border-slate-300';
              if (cell.hasFlag) {
                cellStyle =
                  'border-red-400 bg-red-100 text-red-950 hover:border-red-600';
              } else if (isSpend) {
                cellStyle =
                  'border-red-200 bg-red-50/85 text-red-900 hover:border-red-400';
              } else if (isIncome) {
                cellStyle =
                  'border-emerald-300 bg-emerald-50 text-emerald-900 hover:border-emerald-500';
              }

              return (
                <button
                  key={cell.date}
                  type="button"
                  onClick={() => setSelectedDay(cell.date)}
                  className={`flex h-14 flex-col justify-between rounded border p-1.5 text-left transition-colors ${cellStyle} ${
                    isSelected ? 'ring-2 ring-slate-900 ring-offset-1' : ''
                  }`}
                >
                  <div className="flex w-full items-center justify-between text-[10px] font-medium">
                    <span className="tabular-nums">{cell.dayNum}</span>
                    {cell.hasFlag && (
                      <AlertTriangle className="h-2.5 w-2.5 shrink-0 text-red-700" />
                    )}
                  </div>
                  <div className="truncate font-mono text-[10px] font-semibold tabular-nums">
                    {isSpend
                      ? `-$${cell.spend >= 100 ? cell.spend.toFixed(0) : cell.spend.toFixed(0)}`
                      : cell.income > 0
                        ? `+$${cell.income.toFixed(0)}`
                        : '—'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day Prompt & Breakdown */}
        <div className="flex flex-col justify-between rounded-md border border-slate-200 bg-slate-50/60 p-4 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                {activeDayInfo?.date ?? activeMonth}
              </span>
              {activeDayInfo && activeDayInfo.spend > 0 ? (
                <span className="font-mono text-xs font-semibold text-red-700 tabular-nums">
                  -${activeDayInfo.spend.toFixed(2)} spent
                </span>
              ) : activeDayInfo && activeDayInfo.income > 0 ? (
                <span className="font-mono text-xs font-semibold text-emerald-700 tabular-nums">
                  +${activeDayInfo.income.toFixed(2)} inflow
                </span>
              ) : (
                <span className="text-xs font-medium text-slate-500">Zero-spend day</span>
              )}
            </div>

            {/* Friendly FinWise Prompt Box */}
            <div
              className={`mt-3 rounded border p-3 text-xs leading-relaxed ${
                activeDayInfo?.hasFlag
                  ? 'border-red-300 bg-red-50 text-red-950'
                  : activeDayInfo && activeDayInfo.spend > 0
                    ? 'border-red-200 bg-white text-slate-800'
                    : 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
              }`}
            >
              <p className="font-semibold text-slate-900">FinWise Daily Prompt</p>
              <p className="mt-1">{dayPromptMessage}</p>
            </div>

            {/* Day's Transactions */}
            {activeDayInfo && activeDayInfo.items.length > 0 && (
              <div className="mt-3 space-y-1.5 border-t border-slate-200 pt-3">
                <p className="text-[11px] font-semibold text-slate-500">
                  Activity on {activeDayInfo.date}
                </p>
                {activeDayInfo.items.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate text-slate-700">
                      {'merchant' in item ? item.merchant : item.description}
                    </span>
                    <span
                      className={`shrink-0 font-mono font-medium tabular-nums ${
                        item.amount < 0 ? 'text-red-700' : 'text-emerald-700'
                      }`}
                    >
                      {item.amount < 0 ? '-' : '+'}${Math.abs(item.amount).toFixed(2)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {onAskAboutDay && activeDayInfo?.date && (
            <button
              type="button"
              onClick={() =>
                onAskAboutDay(
                  `Analyze my transactions on ${activeDayInfo.date} (spent $${activeDayInfo.spend.toFixed(2)}) and tell me how it impacts my $${savingsGoal.toFixed(0)}/mo savings goal.`,
                )
              }
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-900"
            >
              <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
              <span>Ask AI Assistant About {activeDayInfo.date}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

interface CashFlowDiagramProps {
  monthlyIncome: number;
  monthlySpend: number;
  essentialSpend: number;
  discretionarySpend: number;
  projectedSavings: number;
  savingsGoal: number;
}

export function CashFlowDiagram({
  monthlyIncome,
  monthlySpend,
  essentialSpend,
  discretionarySpend,
  projectedSavings,
  savingsGoal,
}: CashFlowDiagramProps) {
  const essentialPct = monthlyIncome > 0 ? Math.round((essentialSpend / monthlyIncome) * 100) : 0;
  const discretionaryPct =
    monthlyIncome > 0 ? Math.round((discretionarySpend / monthlyIncome) * 100) : 0;
  const savingsPct =
    monthlyIncome > 0 ? Math.max(0, Math.round((projectedSavings / monthlyIncome) * 100)) : 0;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Monthly Cash-Flow Diagram
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            How monthly income flows across essentials, red-flagged outflows, and savings
          </p>
        </div>
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          Income ${monthlyIncome.toFixed(0)} → Spend ${monthlySpend.toFixed(0)} · Savings $
          {projectedSavings.toFixed(0)}
        </span>
      </div>

      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-11">
        {/* Source: Income */}
        <div className="rounded-md border border-emerald-300 bg-emerald-50/70 p-3.5 md:col-span-3">
          <p className="text-[11px] font-medium text-emerald-800">Monthly Net Income</p>
          <p className="mt-1 font-mono text-lg font-semibold text-emerald-950 tabular-nums">
            ${monthlyIncome.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-700">100% total inflow</p>
        </div>

        <div className="hidden justify-center md:col-span-1 md:flex">
          <ArrowRight className="h-5 w-5 text-slate-400" />
        </div>

        {/* Split: Outflow Branches (Red Highlighted) */}
        <div className="space-y-2.5 md:col-span-4">
          <div className="rounded-md border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-800">Essential Bills</span>
              <span className="font-mono font-semibold text-slate-900 tabular-nums">
                -${essentialSpend.toFixed(0)} ({essentialPct}%)
              </span>
            </div>
          </div>
          <div className="rounded-md border border-red-300 bg-red-50 px-3.5 py-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-red-900">Discretionary & Subs</span>
              <span className="font-mono font-semibold text-red-700 tabular-nums">
                -${discretionarySpend.toFixed(0)} ({discretionaryPct}%)
              </span>
            </div>
          </div>
        </div>

        <div className="hidden justify-center md:col-span-1 md:flex">
          <ArrowRight className="h-5 w-5 text-slate-400" />
        </div>

        {/* Sink: Savings */}
        <div
          className={`rounded-md border p-3.5 md:col-span-2 ${
            projectedSavings >= savingsGoal
              ? 'border-emerald-400 bg-emerald-50'
              : 'border-amber-300 bg-amber-50'
          }`}
        >
          <p className="text-[11px] font-medium text-slate-700">Projected Savings</p>
          <p
            className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
              projectedSavings >= savingsGoal ? 'text-emerald-800' : 'text-amber-800'
            }`}
          >
            ${projectedSavings.toLocaleString('en-US', { maximumFractionDigits: 0 })}
          </p>
          <p className="mt-0.5 font-mono text-[11px] text-slate-600 tabular-nums">
            {savingsPct}% · Goal ${savingsGoal.toFixed(0)}
          </p>
        </div>
      </div>
    </div>
  );
}

