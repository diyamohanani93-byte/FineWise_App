import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  MessageSquare,
  Mic,
  Play,
  Receipt,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { AgentTracePanel } from './components/AgentTracePanel';
import { BudgetPlanView } from './components/BudgetPlanView';
import { FinanceAssistantPanel } from './components/FinanceAssistantPanel';
import {
  CashFlowDiagram,
  CategoryBudgetBarChart,
  CategorySpendPieChart,
  DailySpendingFlowChart,
} from './components/FinancialCharts';
import { ReceiptScannerPanel } from './components/ReceiptScannerPanel';
import { SpendingTimelineChart } from './components/SpendingTimelineChart';
import { TransactionsTable } from './components/TransactionsTable';
import { SAMPLE_TRANSACTIONS, sampleTransactionsToCsv } from './shared/sampleDataset';
import type {
  AgentNodeId,
  AgentTraceEvent,
  CategorySummary,
  FinWiseAnalysisResult,
  RagDocument,
  RawTransaction,
  ScannedReceipt,
  SharedMemorySnapshot,
  TransactionCategory,
} from './shared/types';

type ActiveTab = 'overview' | 'trace' | 'transactions' | 'budget' | 'assistant';

const GRAPH_NODES: Array<{ id: AgentNodeId; step: string; label: string; role: string }> = [
  {
    id: 'expense_tracker',
    step: '01',
    label: 'Expense Tracker',
    role: 'Categorizes merchants & computes baselines',
  },
  {
    id: 'anomaly_detector',
    step: '02',
    label: 'Anomaly Detector',
    role: 'Finds duplicates, spikes & subscriptions',
  },
  {
    id: 'budget_planner',
    step: '03',
    label: 'Budget Planner',
    role: 'Optimizes caps toward savings target',
  },
  {
    id: 'goal_critic',
    step: '04',
    label: 'Goal Critic',
    role: 'Verifies goal & triggers revision loop',
  },
  {
    id: 'insights_synthesizer',
    step: '05',
    label: 'Insights Agent',
    role: 'Synthesizes verdict & action checklist',
  },
];

function computeInferredIncome(txs: RawTransaction[]): number {
  const months = new Set(txs.map((t) => t.date.slice(0, 7)));
  const count = Math.max(1, months.size);
  const inflow = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  return Math.round((inflow / count) * 100) / 100;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [dataSource, setDataSource] = useState<'sample' | 'csv'>('sample');
  const [rawTransactions, setRawTransactions] = useState<RawTransaction[]>(SAMPLE_TRANSACTIONS);
  const [csvFileName, setCsvFileName] = useState<string>('');
  const [monthlyIncome, setMonthlyIncome] = useState<number>(4400);
  const [savingsGoal, setSavingsGoal] = useState<number>(1250);
  const [userContext, setUserContext] = useState<string>(
    'Cancel unused or overlapping subscriptions first; keep groceries steady.',
  );

  const [isRunning, setIsRunning] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [traceEvents, setTraceEvents] = useState<AgentTraceEvent[]>([]);
  const [liveMemory, setLiveMemory] = useState<SharedMemorySnapshot | null>(null);
  const [activeNode, setActiveNode] = useState<AgentNodeId | null>(null);
  const [completedNodes, setCompletedNodes] = useState<Set<AgentNodeId>>(new Set());
  const [loopCount, setLoopCount] = useState<number>(0);
  const [result, setResult] = useState<FinWiseAnalysisResult | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<{ id: number; text: string } | null>(null);
  const [scannedReceipts, setScannedReceipts] = useState<ScannedReceipt[]>([]);
  const [ragDocuments, setRagDocuments] = useState<RagDocument[]>([]);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAskAboutDay = (prompt: string) => {
    setQueuedPrompt({ id: Date.now(), text: prompt });
    setActiveTab('assistant');
  };

  const handleAddReceipt = (receipt: ScannedReceipt) => {
    setScannedReceipts((prev) =>
      prev.some((r) => r.id === receipt.id) ? prev : [receipt, ...prev],
    );
    const tx: RawTransaction = {
      id: receipt.id,
      date: receipt.date,
      description: receipt.merchant.toUpperCase(),
      amount: -Math.abs(receipt.totalAmount),
    };
    setRawTransactions((prev) => (prev.some((t) => t.id === tx.id) ? prev : [tx, ...prev]));
    setResult(null);
    setTraceEvents([]);
  };

  const handleAskRagAboutReceipt = (receipt: ScannedReceipt) => {
    setQueuedPrompt({
      id: Date.now(),
      text: `Break down my scanned receipt from ${receipt.merchant} on ${receipt.date} for $${receipt.totalAmount.toFixed(2)} (${receipt.category}) and tell me how it affects my monthly budget.`,
    });
    setActiveTab('assistant');
  };

  const handleAddRagDocument = (doc: RagDocument) => {
    setRagDocuments((prev) => [doc, ...prev]);
  };

  const handleRemoveRagDocument = (id: string) => {
    setRagDocuments((prev) => prev.filter((d) => d.id !== id));
  };

  const datasetStats = useMemo(() => {
    const months = Array.from(new Set(rawTransactions.map((t) => t.date.slice(0, 7)))).sort();
    const monthCount = Math.max(1, months.length);
    const totalOutflow = rawTransactions
      .filter((t) => t.amount < 0)
      .reduce((s, t) => s + Math.abs(t.amount), 0);
    const avgMonthlyOutflow = totalOutflow / monthCount;

    const monthMap = new Map<string, { totalSpend: number; income: number }>();
    const quickCatMap = new Map<TransactionCategory, { total: number; count: number; essential: boolean }>();

    const quickCategorize = (desc: string): { cat: TransactionCategory; essential: boolean } => {
      const u = desc.toUpperCase();
      if (u.includes('RENT') || u.includes('ELECTRIC') || u.includes('FIBER') || u.includes('WATER')) {
        return { cat: 'Housing & Utilities', essential: true };
      }
      if (u.includes('TRADER') || u.includes('WHOLEFDS') || u.includes('GROC')) {
        return { cat: 'Groceries', essential: true };
      }
      if (
        u.includes('NETFLIX') ||
        u.includes('SPOTIFY') ||
        u.includes('ADOBE') ||
        u.includes('MAX') ||
        u.includes('ICLOUD') ||
        u.includes('NYTIMES')
      ) {
        return { cat: 'Subscriptions & SaaS', essential: false };
      }
      if (u.includes('EQUINOX') || u.includes('CVS') || u.includes('PHARM')) {
        return { cat: 'Health & Wellness', essential: false };
      }
      if (u.includes('SHELL') || u.includes('UBER')) {
        return { cat: 'Transportation', essential: true };
      }
      if (u.includes('AIR LINES') || u.includes('HOTEL')) {
        return { cat: 'Travel & Events', essential: false };
      }
      if (
        u.includes('COFFEE') ||
        u.includes('BISTRO') ||
        u.includes('DINNER') ||
        u.includes('RAMEN') ||
        u.includes('NOODLE') ||
        u.includes('SWEETGREEN')
      ) {
        return { cat: 'Dining & Coffee', essential: false };
      }
      return { cat: 'Shopping & Discretionary', essential: false };
    };

    for (const tx of rawTransactions) {
      const m = tx.date.slice(0, 7);
      const cur = monthMap.get(m) ?? { totalSpend: 0, income: 0 };
      if (tx.amount >= 0) {
        cur.income += tx.amount;
      } else {
        const abs = Math.abs(tx.amount);
        cur.totalSpend += abs;
        const { cat, essential } = quickCategorize(tx.description);
        const existing = quickCatMap.get(cat) ?? { total: 0, count: 0, essential };
        existing.total += abs;
        existing.count += 1;
        quickCatMap.set(cat, existing);
      }
      monthMap.set(m, cur);
    }

    const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    const rawMonthlyTotals = Array.from(monthMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, vals]) => {
        const [y, mo] = month.split('-').map(Number);
        return {
          month,
          label: fmt.format(new Date(Date.UTC(y, (mo || 1) - 1, 1))),
          totalSpend: Math.round(vals.totalSpend * 100) / 100,
          income: Math.round(vals.income * 100) / 100,
          spikeAmount: 0,
        };
      });

    const rawCategorySummaries: CategorySummary[] = Array.from(quickCatMap.entries())
      .map(([category, v]) => ({
        category,
        threeMonthTotal: Math.round(v.total * 100) / 100,
        monthlyAverage: Math.round((v.total / monthCount) * 100) / 100,
        transactionCount: v.count,
        isEssential: v.essential,
        sharePercent: totalOutflow > 0 ? Math.round((v.total / totalOutflow) * 1000) / 10 : 0,
      }))
      .sort((a, b) => b.monthlyAverage - a.monthlyAverage);

    const rawEssentialMonthly = Math.round(
      rawCategorySummaries
        .filter((c) => c.isEssential)
        .reduce((s, c) => s + c.monthlyAverage, 0) * 100,
    ) / 100;
    const rawDiscretionaryMonthly = Math.max(
      0,
      Math.round((avgMonthlyOutflow - rawEssentialMonthly) * 100) / 100,
    );

    return {
      count: rawTransactions.length,
      months,
      avgMonthlyOutflow: Math.round(avgMonthlyOutflow * 100) / 100,
      rawMonthlyTotals,
      rawCategorySummaries,
      rawEssentialMonthly,
      rawDiscretionaryMonthly,
    };
  }, [rawTransactions]);

  const handleLoadSample = () => {
    setDataSource('sample');
    setRawTransactions(SAMPLE_TRANSACTIONS);
    setCsvFileName('');
    setMonthlyIncome(computeInferredIncome(SAMPLE_TRANSACTIONS));
    setSavingsGoal(1250);
    setErrorMessage(null);
  };

  const handleDownloadSampleCsv = () => {
    const csv = sampleTransactionsToCsv(SAMPLE_TRANSACTIONS);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'finwise_3month_sample.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleDownloadReport = () => {
    if (!result) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `finwise_budget_report_${result.runId}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = async (file: File) => {
    setErrorMessage(null);
    try {
      const csvText = await file.text();
      const resp = await fetch('/api/parse-csv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ csvText }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to parse CSV.');
      }
      setRawTransactions(data.transactions);
      setDataSource('csv');
      setCsvFileName(file.name);
      if (data.inferredMonthlyIncome > 0) {
        setMonthlyIncome(data.inferredMonthlyIncome);
      }
      setResult(null);
      setTraceEvents([]);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to read CSV file.');
    }
  };

  const handleRunAnalysis = async () => {
    if (isRunning) return;
    setErrorMessage(null);
    setIsRunning(true);
    setResult(null);
    setTraceEvents([]);
    setLiveMemory(null);
    setActiveNode(null);
    setCompletedNodes(new Set());
    setLoopCount(1);

    try {
      const resp = await fetch('/api/analyze/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactions: rawTransactions,
          monthlyIncome,
          savingsGoal,
          userContext,
        }),
      });

      if (!resp.ok || !resp.body) {
        const text = await resp.text();
        throw new Error(text || 'Server failed to start multi-agent analysis.');
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          const lines = frame.split('\n');
          let eventType = 'message';
          let dataLine = '';
          for (const line of lines) {
            if (line.startsWith('event:')) {
              eventType = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLine += line.slice(5).trim();
            }
          }
          if (!dataLine) continue;

          const payload = JSON.parse(dataLine);

          if (eventType === 'trace') {
            const evt = payload as AgentTraceEvent;
            setTraceEvents((prev) => [...prev, evt]);
            if (evt.memorySnapshot) {
              setLiveMemory(evt.memorySnapshot);
            }
            if (evt.iteration) {
              setLoopCount(evt.iteration);
            }
            if (evt.type === 'node_start' && evt.node) {
              setActiveNode(evt.node);
            }
            if (evt.type === 'node_complete' && evt.node) {
              setCompletedNodes((prev) => new Set(prev).add(evt.node!));
              setActiveNode(null);
            }
          } else if (eventType === 'result') {
            const finalData = payload as FinWiseAnalysisResult;
            setResult(finalData);
            setLiveMemory(finalData.sharedMemory);
            setActiveNode(null);
          } else if (eventType === 'error') {
            throw new Error(payload.error || 'Agent execution error.');
          }
        }
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unexpected analysis error.');
      setActiveNode(null);
    } finally {
      setIsRunning(false);
    }
  };

  const totalFlaggedWaste = useMemo(() => {
    if (!result) return 0;
    const dupAndSpike = result.anomalies.reduce((s, a) => s + a.amount, 0);
    return Math.round(dupAndSpike * 100) / 100;
  }, [result]);

  const recoverableRecurring = useMemo(() => {
    if (!result) return 0;
    return Math.round(
      result.recurringExpenses
        .filter((r) => r.essentiality === 'unnecessary')
        .reduce((s, r) => s + r.monthlyAmount, 0) * 100,
    ) / 100;
  }, [result]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-8 px-6 py-3.5">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            FinWise
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="flex items-center gap-6 overflow-x-auto text-sm font-medium">
            {(
              [
                ['overview', 'Overview'],
                ['trace', 'Agent Trace'],
                ['transactions', 'Transactions & Scan'],
                ['budget', 'Budget Plan'],
                ['assistant', 'RAG & Voice AI'],
              ] as const
            ).map(([tabKey, label]) => {
              const active = activeTab === tabKey;
              return (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-emerald-700 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleRunAnalysis}
              disabled={isRunning}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isRunning ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  <span>Running Agents...</span>
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" />
                  <span>{result ? 'Re-run Analysis' : 'Run Agent Analysis'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Layout: Left Sidebar + Fluid Main Viewport */}
      <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-6 py-6 lg:flex-row">
        {/* Left Sidebar (290px) */}
        <aside className="w-full shrink-0 space-y-5 lg:w-[296px]">
          {/* Dataset Selection */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Transaction Source
            </h2>
            <div className="mt-3 grid grid-cols-2 gap-1 rounded-md bg-slate-100 p-1">
              <button
                type="button"
                onClick={handleLoadSample}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  dataSource === 'sample'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                3-Month Sample
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`rounded px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  dataSource === 'csv'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upload CSV
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleCsvUpload(file);
                e.currentTarget.value = '';
              }}
            />

            <div className="mt-3 space-y-1.5 text-xs text-slate-600">
              <div className="flex items-center gap-1.5 font-medium text-slate-800">
                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-700" />
                <span className="truncate">
                  {dataSource === 'sample' ? 'Built-in 3-Month Dataset' : csvFileName}
                </span>
              </div>
              <p className="text-slate-500 tabular-nums">
                {datasetStats.count} rows · {datasetStats.months.length} month(s)
              </p>
            </div>

            <div className="mt-3 flex items-center gap-3 border-t border-slate-100 pt-3 text-xs">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-slate-900"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Choose CSV</span>
              </button>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={handleDownloadSampleCsv}
                className="inline-flex items-center gap-1.5 font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample CSV</span>
              </button>
            </div>
          </section>

          {/* Financial Targets */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Financial Parameters
            </h2>

            <div className="mt-3 space-y-3.5">
              <div>
                <label
                  htmlFor="monthly-income"
                  className="block text-xs font-medium text-slate-600"
                >
                  Monthly Net Income ($)
                </label>
                <input
                  id="monthly-income"
                  type="number"
                  min={100}
                  step={50}
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(Math.max(0, Number(e.target.value)))}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="savings-goal"
                    className="block text-xs font-medium text-slate-600"
                  >
                    Monthly Savings Goal ($)
                  </label>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {monthlyIncome > 0
                      ? `${Math.round((savingsGoal / monthlyIncome) * 100)}% rate`
                      : '—'}
                  </span>
                </div>
                <input
                  id="savings-goal"
                  type="number"
                  min={0}
                  step={50}
                  value={savingsGoal}
                  onChange={(e) => setSavingsGoal(Math.max(0, Number(e.target.value)))}
                  className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 font-mono text-sm text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                />
                <div className="mt-1.5 flex items-center gap-1.5">
                  {[900, 1250, 1600].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setSavingsGoal(preset)}
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] tabular-nums transition-colors ${
                        savingsGoal === preset
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      ${preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="user-context"
                  className="block text-xs font-medium text-slate-600"
                >
                  Optimization Guidance
                </label>
                <textarea
                  id="user-context"
                  rows={2}
                  value={userContext}
                  onChange={(e) => setUserContext(e.target.value)}
                  className="mt-1 w-full resize-none rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-800 focus:border-emerald-600 focus:outline-none"
                />
              </div>
            </div>
          </section>

          {/* Multi-Agent Graph Topology */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Agent Graph Topology
              </h2>
              {loopCount > 1 && (
                <span className="font-mono text-[11px] font-medium text-amber-700 tabular-nums">
                  Pass {loopCount}
                </span>
              )}
            </div>

            <ol className="mt-3 space-y-2.5">
              {GRAPH_NODES.map((node) => {
                const isActive = activeNode === node.id;
                const isDone = completedNodes.has(node.id);
                return (
                  <li
                    key={node.id}
                    className={`rounded-md border px-3 py-2 text-xs transition-colors ${
                      isActive
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : isDone
                          ? 'border-slate-200 bg-slate-50/70'
                          : 'border-slate-100 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">
                        {node.step}. {node.label}
                      </span>
                      <span
                        className={`font-mono text-[11px] ${
                          isActive
                            ? 'font-semibold text-emerald-700'
                            : isDone
                              ? 'text-emerald-700'
                              : 'text-slate-400'
                        }`}
                      >
                        {isActive ? 'Running' : isDone ? 'Done' : 'Ready'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">{node.role}</p>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* RAG, Receipt Scanner & Voice Assistant Quick Launch */}
          <section className="rounded-lg border border-slate-200 bg-white p-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              RAG, Receipt & Voice AI
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Scan receipts with Vision OCR or ask unlimited RAG & voice questions.
            </p>
            <div className="mt-3 space-y-2">
              <button
                type="button"
                onClick={() => setActiveTab('assistant')}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-900"
              >
                <MessageSquare className="h-3.5 w-3.5 text-emerald-700" />
                <span>RAG Chat & Voice</span>
                <Mic className="h-3.5 w-3.5 text-emerald-700" />
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('transactions')}
                className="flex w-full items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-emerald-600 hover:bg-emerald-50 hover:text-emerald-900"
              >
                <Receipt className="h-3.5 w-3.5 text-emerald-700" />
                <span>Scan Receipt ({scannedReceipts.length})</span>
              </button>
            </div>
          </section>
        </aside>

        {/* Main Viewport */}
        <main className="min-w-0 flex-1 space-y-6">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-900"
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="flex-1">
                <p className="font-semibold">Analysis Error</p>
                <p className="mt-0.5">{errorMessage}</p>
              </div>
            </div>
          )}

          {/* Live Streaming Status Banner during execution */}
          {isRunning && (
            <div className="rounded-lg border border-emerald-200 bg-white p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <RefreshCw className="h-4 w-4 animate-spin text-emerald-700" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-slate-900">
                      Multi-Agent Pipeline Executing Live
                    </h2>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {traceEvents[traceEvents.length - 1]?.title ||
                        'Initializing Gemini function-calling graph...'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('trace')}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                >
                  Watch Live Trace
                </button>
              </div>

              {traceEvents.length > 0 && (
                <div className="mt-4 max-h-44 space-y-1.5 overflow-y-auto border-t border-slate-100 pt-3 font-mono text-[11px] text-slate-600">
                  {traceEvents.slice(-6).map((evt) => (
                    <div key={evt.id} className="flex items-baseline justify-between gap-4">
                      <span className="truncate">
                        {evt.node ? `[${evt.node}] ` : ''}
                        {evt.title}
                      </span>
                      <span className="shrink-0 text-slate-400 tabular-nums">
                        {evt.toolName ? `${evt.toolName}()` : evt.type}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Tab Views */}
          {activeTab === 'trace' && (
            <AgentTracePanel
              trace={traceEvents}
              memory={liveMemory ?? result?.sharedMemory ?? null}
              isRunning={isRunning}
            />
          )}

          {activeTab === 'transactions' && (
            <div className="space-y-6">
              <ReceiptScannerPanel
                scannedReceipts={scannedReceipts}
                onAddReceipt={handleAddReceipt}
                onAskRagAboutReceipt={handleAskRagAboutReceipt}
              />
              <TransactionsTable
                categorized={result?.categorizedTransactions ?? null}
                rawTransactions={rawTransactions}
              />
            </div>
          )}

          {activeTab === 'budget' && (
            result ? (
              <BudgetPlanView result={result} onDownloadReport={handleDownloadReport} />
            ) : (
              <div className="rounded-lg border border-slate-200 bg-white px-6 py-12 text-center">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Budget Plan Not Generated Yet
                </h2>
                <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-slate-500">
                  Run the multi-agent pipeline so the Budget Planner and Goal Critic can build and
                  verify your personalized monthly category caps.
                </p>
                <button
                  type="button"
                  onClick={handleRunAnalysis}
                  disabled={isRunning}
                  className="mt-4 inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  <Play className="h-3.5 w-3.5" />
                  <span>Run Agent Analysis</span>
                </button>
              </div>
            )
          )}

          {activeTab === 'assistant' && (
            <FinanceAssistantPanel
              analysisContext={result}
              transactions={rawTransactions}
              scannedReceipts={scannedReceipts}
              ragDocuments={ragDocuments}
              onAddRagDocument={handleAddRagDocument}
              onRemoveRagDocument={handleRemoveRagDocument}
              datasetMeta={{
                transactionCount: datasetStats.count,
                monthsCovered: datasetStats.months,
                monthlyIncome,
                savingsGoal,
              }}
              queuedPrompt={queuedPrompt}
            />
          )}

          {activeTab === 'overview' && (
            <>
              {!result && !isRunning && (
                <div className="space-y-6">
                  {/* Ready-to-run Header Panel */}
                  <section className="rounded-lg border border-slate-200 bg-white p-6">
                    <div className="flex flex-wrap items-start justify-between gap-6">
                      <div className="max-w-2xl">
                        <p className="text-xs font-medium text-emerald-700">
                          Multi-Agent Personal Finance Workspace
                        </p>
                        <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-slate-900 text-balance">
                          Autonomous Expense Audit, Anomaly Detection & Goal-Verified Budgeting
                        </h1>
                        <p className="mt-2 text-sm leading-relaxed text-slate-600">
                          FinWise coordinates specialized Gemini function-calling agents over shared
                          memory to normalize your statement, detect duplicate charges, spending
                          spikes, and unnecessary subscriptions, and iterate through a self-checking
                          Goal Critic loop until your savings target is achieved.
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={handleRunAnalysis}
                        className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0"
                      >
                        <Play className="h-4 w-4" />
                        <span>Run Multi-Agent Analysis</span>
                      </button>
                    </div>

                    {/* 4-column baseline strip */}
                    <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 md:grid-cols-4">
                      <div>
                        <p className="text-xs text-slate-500">Loaded Transactions</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                          {datasetStats.count}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {datasetStats.months.join(', ')}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Avg Monthly Outflow</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                          ${datasetStats.avgMonthlyOutflow.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">Uncategorized baseline</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Monthly Net Income</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                          ${monthlyIncome.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">Target baseline inflow</p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500">Target Monthly Savings</p>
                        <p className="mt-1 font-mono text-xl font-semibold text-emerald-700 tabular-nums">
                          ${savingsGoal.toLocaleString('en-US', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-500">Verified by Goal Critic</p>
                      </div>
                    </div>
                  </section>

                  {/* Pre-Analysis Charts: Bar Graph + Pie Chart */}
                  <section className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
                      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            Monthly Outflow Bar Graph
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Raw monthly spending vs. your target cap ($
                            {Math.max(0, monthlyIncome - savingsGoal).toLocaleString('en-US')}/mo)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('assistant')}
                          className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          <span>Voice & AI Chat</span>
                        </button>
                      </div>
                      <SpendingTimelineChart
                        monthlyTotals={datasetStats.rawMonthlyTotals}
                        recommendedCap={Math.max(0, monthlyIncome - savingsGoal)}
                      />
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
                      <div className="mb-3">
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          Category Spending Pie Chart
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Estimated breakdown · Run Agent Analysis for AI verification
                        </p>
                      </div>
                      <CategorySpendPieChart summaries={datasetStats.rawCategorySummaries} />
                    </div>
                  </section>

                  {/* Cash-Flow Diagram */}
                  <CashFlowDiagram
                    monthlyIncome={monthlyIncome}
                    monthlySpend={datasetStats.avgMonthlyOutflow}
                    essentialSpend={datasetStats.rawEssentialMonthly}
                    discretionarySpend={datasetStats.rawDiscretionaryMonthly}
                    projectedSavings={Math.max(0, monthlyIncome - datasetStats.avgMonthlyOutflow)}
                    savingsGoal={savingsGoal}
                  />

                  {/* Daily Spending Flow & Calendar (Red Highlight for Spend Days) */}
                  <section className="rounded-lg border border-slate-200 bg-white p-5">
                    <div className="mb-4">
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Daily Spending Flow & Calendar
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Spending days are marked in red — click any day for its FinWise prompt
                      </p>
                    </div>
                    <DailySpendingFlowChart
                      transactions={rawTransactions}
                      monthlyIncome={monthlyIncome}
                      savingsGoal={savingsGoal}
                      onAskAboutDay={handleAskAboutDay}
                    />
                  </section>

                  {/* Preview Loaded Raw Ledger */}
                  <TransactionsTable categorized={null} rawTransactions={rawTransactions} />
                </div>
              )}

              {result && (
                <div className="space-y-6">
                  {/* 4-Column KPI Strip */}
                  <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">
                        Baseline Monthly Spend
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                        ${result.budgetPlan.baselineMonthlySpend.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Across {result.monthsCovered.length} months · {result.categorizedTransactions.length}{' '}
                        rows
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">
                        Recommended Spend Cap
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
                        ${result.budgetPlan.recommendedMonthlySpend.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="mt-1 text-xs text-emerald-700 tabular-nums">
                        -${Math.max(
                          0,
                          result.budgetPlan.baselineMonthlySpend -
                            result.budgetPlan.recommendedMonthlySpend,
                        ).toFixed(2)}
                        /mo cut from baseline
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">
                        Flagged Anomalies & Waste
                      </p>
                      <p className="mt-1.5 font-mono text-2xl font-semibold text-red-700 tabular-nums">
                        ${totalFlaggedWaste.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <p className="mt-1 text-xs text-slate-600 tabular-nums">
                        {result.anomalies.length} issue(s) · ${recoverableRecurring.toFixed(2)}/mo
                        unnecessary subs
                      </p>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-4">
                      <p className="text-xs font-medium text-slate-500">
                        Projected Monthly Savings
                      </p>
                      <p
                        className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
                          result.budgetPlan.goalMet ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        ${result.budgetPlan.projectedMonthlySavings.toLocaleString('en-US', {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 text-xs">
                        {result.budgetPlan.goalMet ? (
                          <>
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="font-medium text-emerald-700">
                              Goal Met (Target ${result.budgetPlan.savingsGoal.toFixed(0)})
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                            <span className="font-medium text-amber-700">
                              Short by ${result.budgetPlan.gapAmount.toFixed(2)}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </section>

                  {/* Self-Checking Loop Summary Strip */}
                  <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-slate-200 bg-white px-5 py-3.5 text-xs">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="font-semibold text-slate-900">
                        Self-Checking Loop Summary:
                      </span>
                      {result.auditHistory.map((audit, idx) => (
                        <span key={audit.iteration} className="inline-flex items-center gap-1.5">
                          {idx > 0 && <ArrowRight className="h-3 w-3 text-slate-400" />}
                          <span
                            className={`font-mono ${
                              audit.status === 'GOAL_MET'
                                ? 'font-semibold text-emerald-700'
                                : 'font-medium text-amber-700'
                            }`}
                          >
                            Pass {audit.iteration}: ${audit.projectedSavings.toFixed(0)}/mo (
                            {audit.status === 'GOAL_MET'
                              ? 'Goal Met'
                              : `Missed -$${audit.shortfall.toFixed(0)}`}
                            )
                          </span>
                        </span>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActiveTab('trace')}
                      className="font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                    >
                      Inspect Full Agent Trace
                    </button>
                  </section>

                  {/* Cash-Flow Diagram (Verified Budget Flow) */}
                  <CashFlowDiagram
                    monthlyIncome={result.budgetPlan.monthlyIncome}
                    monthlySpend={result.budgetPlan.recommendedMonthlySpend}
                    essentialSpend={result.budgetPlan.categories
                      .filter((c) => c.isEssential)
                      .reduce((s, c) => s + c.recommendedMonthly, 0)}
                    discretionarySpend={result.budgetPlan.categories
                      .filter((c) => !c.isEssential)
                      .reduce((s, c) => s + c.recommendedMonthly, 0)}
                    projectedSavings={result.budgetPlan.projectedMonthlySavings}
                    savingsGoal={result.budgetPlan.savingsGoal}
                  />

                  {/* Daily Spending Flow & Calendar (Red Highlight for Spend Days) */}
                  <section className="rounded-lg border border-slate-200 bg-white p-5">
                    <div className="mb-4">
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Daily Spending Flow & Anomaly Calendar
                      </h2>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Red days mark outflows and flagged anomalies — click any day for a tailored
                        FinWise prompt
                      </p>
                    </div>
                    <DailySpendingFlowChart
                      transactions={result.categorizedTransactions}
                      monthlyIncome={result.budgetPlan.monthlyIncome}
                      savingsGoal={result.budgetPlan.savingsGoal}
                      onAskAboutDay={handleAskAboutDay}
                    />
                  </section>

                  {/* 2-Column Charts Split: 3-Month Bar Graph + Category Spend Pie Chart */}
                  <section className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
                      <div className="mb-4">
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          3-Month Spend & Anomaly Spike Bar Graph
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Monthly outflow compared against your goal-verified budget cap
                        </p>
                      </div>
                      <SpendingTimelineChart
                        monthlyTotals={result.monthlyTotals}
                        recommendedCap={result.budgetPlan.recommendedMonthlySpend}
                      />
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
                      <div className="mb-4">
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          Category Spending Breakdown Pie Chart
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Hover or click any slice to inspect monthly share and spend
                        </p>
                      </div>
                      <CategorySpendPieChart summaries={result.categorySummaries} />
                    </div>
                  </section>

                  {/* 2-Column Analytical Split: Baseline vs Budget Bar Graph + Flagged Issues */}
                  <section className="grid grid-cols-1 items-stretch gap-6 xl:grid-cols-12">
                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-6">
                      <div className="mb-4 flex items-center justify-between gap-3">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            Baseline vs. Target Budget Bar Graph
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Category-by-category reduction from 3-month average to goal cap
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('budget')}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                        >
                          Budget Details
                        </button>
                      </div>
                      <CategoryBudgetBarChart categories={result.budgetPlan.categories} />
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white xl:col-span-6">
                      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                        <div>
                          <h2 className="font-display text-base font-semibold text-slate-900">
                            Flagged Anomalies & Subscriptions
                          </h2>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Detected by the Anomaly & Spending Analysis Agent
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('transactions')}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                        >
                          View in Ledger
                        </button>
                      </div>

                      <div className="divide-y divide-slate-100">
                        {result.anomalies.map((anom) => (
                          <div key={anom.id} className="px-5 py-3.5 text-xs">
                            <div className="flex items-start justify-between gap-4">
                              <div>
                                <div className="flex items-center gap-1.5 font-semibold text-red-700">
                                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                  <span>{anom.title}</span>
                                </div>
                                <p className="mt-1 text-slate-600">{anom.description}</p>
                                <p className="mt-1 text-slate-400">
                                  {anom.date} · {anom.merchant} ·{' '}
                                  {anom.type === 'duplicate_charge'
                                    ? 'Duplicate same-day charge'
                                    : anom.type === 'spending_spike'
                                      ? 'Unusual spending spike'
                                      : 'Subscription creep'}
                                </p>
                              </div>
                              <span className="font-mono font-semibold text-red-700 tabular-nums whitespace-nowrap">
                                ${anom.amount.toFixed(2)}
                              </span>
                            </div>
                          </div>
                        ))}

                        {result.recurringExpenses
                          .filter((r) => r.essentiality !== 'essential')
                          .map((sub, i) => (
                            <div key={`${sub.merchant}-${i}`} className="px-5 py-3 text-xs">
                              <div className="flex items-start justify-between gap-4">
                                <div>
                                  <div className="font-medium text-slate-900">
                                    {sub.merchant}{' '}
                                    <span className="font-normal text-slate-500">
                                      · {sub.category} ·{' '}
                                      <span
                                        className={
                                          sub.essentiality === 'unnecessary'
                                            ? 'font-medium text-amber-700'
                                            : 'text-slate-600'
                                        }
                                      >
                                        {sub.essentiality === 'unnecessary'
                                          ? 'Unnecessary recurring'
                                          : 'Optional recurring'}
                                      </span>
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-slate-600">{sub.recommendation}</p>
                                </div>
                                <div className="text-right font-mono tabular-nums whitespace-nowrap">
                                  <div className="font-semibold text-slate-900">
                                    ${sub.monthlyAmount.toFixed(2)}/mo
                                  </div>
                                  <div className="text-[11px] text-slate-400">
                                    ${sub.annualizedCost.toFixed(0)}/yr
                                  </div>
                                </div>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  </section>

                  {/* Executive Summary & 30-Day Action Checklist */}
                  <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
                    <div className="rounded-lg border border-slate-200 bg-white p-5 xl:col-span-7">
                      <h2 className="font-display text-base font-semibold text-slate-900">
                        Financial Summary & Key Insights
                      </h2>
                      <p className="mt-1 text-xs font-medium text-emerald-700">
                        {result.insights.healthVerdict}
                      </p>
                      <p className="mt-3 text-sm leading-relaxed text-slate-700">
                        {result.insights.executiveSummary}
                      </p>

                      <div className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
                        {result.insights.topInsights.map((ins, i) => (
                          <div
                            key={i}
                            className="flex items-start justify-between gap-4 py-3 text-xs"
                          >
                            <div>
                              <h3 className="font-semibold text-slate-900">{ins.title}</h3>
                              <p className="mt-0.5 leading-relaxed text-slate-600">{ins.detail}</p>
                            </div>
                            <span className="font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                              {ins.impactAmount}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-lg border border-slate-200 bg-white xl:col-span-5">
                      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                        <h2 className="font-display text-base font-semibold text-slate-900">
                          30-Day Action Checklist
                        </h2>
                        <button
                          type="button"
                          onClick={() => setActiveTab('budget')}
                          className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                        >
                          Full Budget Plan
                        </button>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {result.insights.actionChecklist.map((item, i) => (
                          <div
                            key={i}
                            className="flex items-start justify-between gap-4 px-5 py-3.5 text-xs"
                          >
                            <div>
                              <p className="font-medium text-slate-900">{item.action}</p>
                              <p className="mt-0.5 text-slate-500">Priority: {item.priority}</p>
                            </div>
                            <span className="font-mono font-semibold text-emerald-700 tabular-nums whitespace-nowrap">
                              +${item.expectedMonthlySavings.toFixed(0)}/mo
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </section>
                </div>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
