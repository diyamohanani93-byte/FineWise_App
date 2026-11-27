import type { FinWiseAnalysisResult } from '../shared/types';

interface SpendingTimelineChartProps {
  monthlyTotals: FinWiseAnalysisResult['monthlyTotals'];
  recommendedCap: number;
}

export function SpendingTimelineChart({
  monthlyTotals,
  recommendedCap,
}: SpendingTimelineChartProps) {
  if (monthlyTotals.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        No monthly timeline data available.
      </div>
    );
  }

  const maxSpend = Math.max(
    recommendedCap * 1.15,
    ...monthlyTotals.map((m) => m.totalSpend),
    100,
  );

  const chartHeight = 220;
  const chartWidth = 520;
  const padLeft = 56;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 36;
  const plotHeight = chartHeight - padTop - padBottom;
  const plotWidth = chartWidth - padLeft - padRight;

  const capY = padTop + plotHeight - (recommendedCap / maxSpend) * plotHeight;
  const barSlotWidth = plotWidth / monthlyTotals.length;
  const barWidth = Math.min(72, barSlotWidth * 0.52);

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => {
    const value = Math.round(maxSpend * ratio);
    const y = padTop + plotHeight - ratio * plotHeight;
    return { value, y };
  });

  return (
    <div className="w-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-slate-800" />
            <span>Regular spend</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-red-600" />
            <span>Flagged spike</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-4 border-t-2 border-dashed border-emerald-600" />
            <span>Target cap (${recommendedCap.toLocaleString('en-US', { maximumFractionDigits: 0 })})</span>
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        className="w-full overflow-visible"
        role="img"
        aria-label="Monthly spending vs recommended budget cap"
      >
        {/* Horizontal Gridlines */}
        {ticks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={padLeft}
              x2={chartWidth - padRight}
              y1={tick.y}
              y2={tick.y}
              stroke="#e2e8f0"
              strokeWidth={1}
            />
            <text
              x={padLeft - 8}
              y={tick.y + 4}
              textAnchor="end"
              className="fill-slate-400 font-mono text-[10px] tabular-nums"
            >
              ${tick.value.toLocaleString('en-US')}
            </text>
          </g>
        ))}

        {/* Bars */}
        {monthlyTotals.map((m, idx) => {
          const regularSpend = Math.max(0, m.totalSpend - m.spikeAmount);
          const totalH = (m.totalSpend / maxSpend) * plotHeight;
          const spikeH = (m.spikeAmount / maxSpend) * plotHeight;
          const regularH = Math.max(0, totalH - spikeH);

          const x = padLeft + idx * barSlotWidth + (barSlotWidth - barWidth) / 2;
          const regularY = padTop + plotHeight - regularH;
          const spikeY = padTop + plotHeight - totalH;

          return (
            <g key={m.month}>
              {/* Regular portion */}
              <rect
                x={x}
                y={regularY}
                width={barWidth}
                height={regularH}
                rx={2}
                fill="#1e293b"
              />
              {/* Spike portion stacked on top */}
              {spikeH > 0 && (
                <rect
                  x={x}
                  y={spikeY}
                  width={barWidth}
                  height={spikeH}
                  rx={2}
                  fill="#dc2626"
                />
              )}
              {/* Amount Label */}
              <text
                x={x + barWidth / 2}
                y={Math.max(12, spikeY - 6)}
                textAnchor="middle"
                className="fill-slate-700 font-mono text-[11px] font-medium tabular-nums"
              >
                ${m.totalSpend.toLocaleString('en-US', { maximumFractionDigits: 0 })}
              </text>
              {/* Month Label */}
              <text
                x={x + barWidth / 2}
                y={chartHeight - 12}
                textAnchor="middle"
                className="fill-slate-600 text-[11px] font-medium"
              >
                {m.label}
              </text>
            </g>
          );
        })}

        {/* Target Budget Cap Dashed Line */}
        <line
          x1={padLeft}
          x2={chartWidth - padRight}
          y1={capY}
          y2={capY}
          stroke="#059669"
          strokeWidth={2}
          strokeDasharray="5 4"
        />
      </svg>
    </div>
  );
}
