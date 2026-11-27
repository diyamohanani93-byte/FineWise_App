import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import type { AgentNodeId, AgentTraceEvent, SharedMemorySnapshot } from '../shared/types';

interface AgentTracePanelProps {
  trace: AgentTraceEvent[];
  memory: SharedMemorySnapshot | null;
  isRunning: boolean;
}

const NODE_LABELS: Record<AgentNodeId, string> = {
  expense_tracker: 'Expense Tracker',
  anomaly_detector: 'Anomaly Detector',
  budget_planner: 'Budget Planner',
  goal_critic: 'Goal Critic',
  insights_synthesizer: 'Insights Synthesizer',
};

export function AgentTracePanel({ trace, memory, isRunning }: AgentTracePanelProps) {
  const [expandedToolIds, setExpandedToolIds] = useState<Record<string, boolean>>({});
  const [filterType, setFilterType] = useState<'all' | 'tools' | 'checks'>('all');

  const toggleExpand = (id: string) => {
    setExpandedToolIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filteredTrace = trace.filter((evt) => {
    if (filterType === 'tools') {
      return evt.type === 'tool_call' || evt.type === 'tool_result';
    }
    if (filterType === 'checks') {
      return evt.type === 'self_check' || evt.type === 'memory_update';
    }
    return true;
  });

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString('en-US', {
        hour12: false,
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Left 7 cols: Chronological Execution Log */}
      <div className="rounded-lg border border-slate-200 bg-white xl:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Multi-Agent Execution Trace
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {trace.length} events recorded
              {isRunning ? ' · Streaming live' : ''}
            </p>
          </div>

          <div className="flex items-center gap-1 rounded-md bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setFilterType('all')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filterType === 'all'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All Events
            </button>
            <button
              type="button"
              onClick={() => setFilterType('tools')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filterType === 'tools'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tool Calls
            </button>
            <button
              type="button"
              onClick={() => setFilterType('checks')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                filterType === 'checks'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Self-Checks & Memory
            </button>
          </div>
        </div>

        <div className="max-h-[680px] divide-y divide-slate-100 overflow-y-auto">
          {filteredTrace.length === 0 ? (
            <div className="px-5 py-12 text-center text-sm text-slate-500">
              Run the multi-agent analysis to inspect live node transitions, Gemini tool calls,
              and Goal Critic self-checks.
            </div>
          ) : (
            filteredTrace.map((evt) => {
              const isToolCall = evt.type === 'tool_call';
              const isToolResult = evt.type === 'tool_result';
              const isSelfCheck = evt.type === 'self_check';
              const isMemory = evt.type === 'memory_update';
              const isError = evt.type === 'error';
              const isExpanded = Boolean(expandedToolIds[evt.id]);

              let Icon = Cpu;
              let iconColor = 'text-slate-500';
              if (isToolCall || isToolResult) {
                Icon = Wrench;
                iconColor = 'text-emerald-700';
              } else if (isSelfCheck) {
                const failed = evt.auditResult?.status === 'GOAL_MISSED';
                Icon = failed ? RefreshCw : CheckCircle2;
                iconColor = failed ? 'text-amber-600' : 'text-emerald-600';
              } else if (isMemory) {
                Icon = Database;
                iconColor = 'text-sky-700';
              } else if (isError) {
                Icon = AlertTriangle;
                iconColor = 'text-red-600';
              }

              return (
                <div key={evt.id} className="px-5 py-3.5 transition-colors hover:bg-slate-50/70">
                  <div className="flex items-start gap-3">
                    <div className={`mt-0.5 shrink-0 ${iconColor}`}>
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">{evt.title}</p>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatTime(evt.timestamp)}
                        </span>
                      </div>

                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        {evt.node && <span>{NODE_LABELS[evt.node]}</span>}
                        {evt.iteration && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>Iteration {evt.iteration}</span>
                          </>
                        )}
                        {evt.toolName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-slate-700">{evt.toolName}()</span>
                          </>
                        )}
                      </div>

                      {evt.detail && (
                        <p className="mt-1.5 text-xs leading-relaxed text-slate-700">{evt.detail}</p>
                      )}

                      {evt.toolOutputSummary && (
                        <p className="mt-1.5 font-mono text-xs text-slate-600">
                          {evt.toolOutputSummary}
                        </p>
                      )}

                      {evt.auditResult && evt.auditResult.revisionDirectives.length > 0 && (
                        <div className="mt-2 rounded border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-950">
                          <p className="font-medium">Revision Directives Written to Memory:</p>
                          <ul className="mt-1 list-disc space-y-0.5 pl-4">
                            {evt.auditResult.revisionDirectives.map((dir, i) => (
                              <li key={i}>{dir}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {isToolCall && evt.toolArgs && (
                        <div className="mt-2">
                          <button
                            type="button"
                            onClick={() => toggleExpand(evt.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            {isExpanded ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                            <span>{isExpanded ? 'Hide tool arguments' : 'Inspect tool arguments'}</span>
                          </button>
                          {isExpanded && (
                            <pre className="mt-1.5 max-h-56 overflow-auto rounded border border-slate-200 bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                              {JSON.stringify(evt.toolArgs, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Right 5 cols: Shared Memory State Inspector */}
      <div className="rounded-lg border border-slate-200 bg-white xl:col-span-5">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Shared Graph Memory State
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Live state read and mutated across all specialized agents
          </p>
        </div>

        <div className="p-5">
          {!memory ? (
            <div className="py-10 text-center text-sm text-slate-500">
              Shared memory snapshot will populate as agents execute.
            </div>
          ) : (
            <div className="space-y-5">
              <div>
                <h3 className="text-xs font-semibold text-slate-500">Run Parameters</h3>
                <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-slate-100 pt-2 text-xs">
                  <div>
                    <dt className="text-slate-500">Run ID</dt>
                    <dd className="font-mono font-medium text-slate-900">
                      {memory.runMetadata.runId}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Window</dt>
                    <dd className="font-mono font-medium text-slate-900">
                      {memory.runMetadata.monthsCovered.join(', ')}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Monthly Income</dt>
                    <dd className="font-mono font-medium text-slate-900 tabular-nums">
                      ${memory.runMetadata.monthlyIncome.toFixed(2)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Savings Goal</dt>
                    <dd className="font-mono font-medium text-emerald-700 tabular-nums">
                      ${memory.runMetadata.savingsGoal.toFixed(2)}
                    </dd>
                  </div>
                </dl>
              </div>

              {memory.expenseProfile && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Expense Profile</h3>
                  <dl className="mt-2 grid grid-cols-3 gap-3 border-t border-slate-100 pt-2 text-xs">
                    <div>
                      <dt className="text-slate-500">Avg Monthly</dt>
                      <dd className="font-mono font-medium text-slate-900 tabular-nums">
                        ${memory.expenseProfile.averageMonthlySpend.toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Essential</dt>
                      <dd className="font-mono font-medium text-slate-900 tabular-nums">
                        ${memory.expenseProfile.essentialMonthlyBaseline.toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Discretionary</dt>
                      <dd className="font-mono font-medium text-slate-900 tabular-nums">
                        ${memory.expenseProfile.discretionaryMonthlyBaseline.toFixed(2)}
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              {memory.riskFlags && (
                <div>
                  <h3 className="text-xs font-semibold text-slate-500">Risk & Waste Flags</h3>
                  <dl className="mt-2 grid grid-cols-2 gap-3 border-t border-slate-100 pt-2 text-xs">
                    <div>
                      <dt className="text-slate-500">Duplicates + Spikes</dt>
                      <dd className="font-mono font-medium text-red-700 tabular-nums">
                        ${(memory.riskFlags.duplicateChargesTotal + memory.riskFlags.spikeTransactionsTotal).toFixed(2)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Recoverable Waste/Mo</dt>
                      <dd className="font-mono font-medium text-amber-700 tabular-nums">
                        ${memory.riskFlags.recoverableMonthlyWaste.toFixed(2)}/mo
                      </dd>
                    </div>
                  </dl>
                </div>
              )}

              <div>
                <h3 className="text-xs font-semibold text-slate-500">Raw Shared State JSON</h3>
                <pre className="mt-2 max-h-72 overflow-auto rounded border border-slate-200 bg-slate-900 p-3 font-mono text-[11px] leading-relaxed text-slate-100">
                  {JSON.stringify(memory, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
