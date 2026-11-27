import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type GenerateContentResponse,
} from '@google/genai';
import type {
  AgentNodeId,
  AgentTraceEvent,
  BudgetAuditResult,
  BudgetCategoryAllocation,
  BudgetPlan,
  CategorizedTransaction,
  CategorySummary,
  FinancialAnomaly,
  FinancialInsights,
  FinWiseAnalysisResult,
  RawTransaction,
  RecurringExpense,
  SharedMemorySnapshot,
  TransactionCategory,
} from '../../shared/types.ts';
import {
  buildCategorySummaries,
  buildRecurringExpensesFromFindings,
  computeMonthlyTimeline,
  computeStatisticalAnomalyCandidates,
  evaluateBudgetFeasibility,
  getMonthCount,
  getMonthsCovered,
  summarizeUniqueMerchants,
  VALID_CATEGORIES,
} from './tools.ts';

const MODEL_ID = 'gemini-4-hydrogen';

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function parseRetryDelayMs(errMsg: string): number | null {
  const secMatch = errMsg.match(/retry in\s+(\d+(?:\.\d+)?)s/i);
  if (secMatch) {
    const secs = Number(secMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(22000, Math.ceil(secs * 1000) + 600);
    }
  }
  const jsonDelayMatch = errMsg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (jsonDelayMatch) {
    const secs = Number(jsonDelayMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(22000, secs * 1000 + 600);
    }
  }
  return null;
}

export function extractReadableError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return 'Gemini API rate limit reached. Wait a few seconds and retry, or configure a billing-enabled API key in Settings > Secrets.';
  }
  if (raw.includes('503') || raw.includes('UNAVAILABLE')) {
    return 'Gemini model is temporarily experiencing high demand (503). Please retry in a few seconds.';
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return 'Gemini API key is invalid or unauthorized. Please verify your key in Settings > Secrets.';
  }
  return raw;
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isTransient =
        msg.includes('429') ||
        msg.includes('RESOURCE_EXHAUSTED') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('500') ||
        msg.includes('ECONNRESET') ||
        msg.includes('ETIMEDOUT');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      const parsedDelay = parseRetryDelayMs(msg);
      const waitMs = parsedDelay ?? 1500 * (attempt + 1);
      await new Promise((r) => setTimeout(r, waitMs));
    }
  }
  throw lastError;
}

interface InternalGraphState {
  runId: string;
  transactions: RawTransaction[];
  monthsCovered: string[];
  monthCount: number;
  monthlyIncome: number;
  savingsGoal: number;
  userContext: string;
  categorizedTransactions: CategorizedTransaction[];
  categorySummaries: CategorySummary[];
  recurringExpenses: RecurringExpense[];
  anomalies: FinancialAnomaly[];
  budgetPlan: BudgetPlan | null;
  budgetHistory: BudgetPlan[];
  auditHistory: BudgetAuditResult[];
  insights: FinancialInsights | null;
  iteration: number;
  maxIterations: number;
  sharedMemory: SharedMemorySnapshot;
  trace: AgentTraceEvent[];
}

export type TraceEmitter = (event: AgentTraceEvent) => void;

function makeTraceEvent(
  partial: Omit<AgentTraceEvent, 'id' | 'timestamp'>,
): AgentTraceEvent {
  return {
    ...partial,
    id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
  };
}

function recordTrace(
  state: InternalGraphState,
  emit: TraceEmitter,
  partial: Omit<AgentTraceEvent, 'id' | 'timestamp'>,
) {
  const evt = makeTraceEvent(partial);
  state.trace.push(evt);
  emit(evt);
}

interface ToolHandlerMap {
  [toolName: string]: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
}

async function runAgentToolLoop(params: {
  ai: GoogleGenAI;
  node: AgentNodeId;
  iteration?: number;
  systemInstruction: string;
  userPrompt: string;
  tools: FunctionDeclaration[];
  handlers: ToolHandlerMap;
  state: InternalGraphState;
  emit: TraceEmitter;
  stopWhenCalled?: string;
  maxTurns?: number;
}): Promise<string> {
  const contents: Content[] = [{ role: 'user', parts: [{ text: params.userPrompt }] }];
  const maxTurns = params.maxTurns ?? 4;
  let finalText = '';

  for (let turn = 0; turn < maxTurns; turn++) {
    const response: GenerateContentResponse = await withRetry(() =>
      params.ai.models.generateContent({
        model: MODEL_ID,
        contents,
        config: {
          systemInstruction: params.systemInstruction,
          tools: [{ functionDeclarations: params.tools }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      }),
    );

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      contents.push(modelContent);
    }

    const calls = response.functionCalls;
    if (!calls || calls.length === 0) {
      finalText = (response.text ?? '').trim();
      break;
    }

    const responseParts: NonNullable<Content['parts']> = [];
    let shouldStopAfterTurn = false;

    for (const call of calls) {
      const toolName = call.name ?? 'unknown_tool';
      const toolArgs = (call.args ?? {}) as Record<string, unknown>;

      recordTrace(params.state, params.emit, {
        type: 'tool_call',
        node: params.node,
        iteration: params.iteration,
        title: `Calling tool ${toolName}`,
        toolName,
        toolArgs,
      });

      const handler = params.handlers[toolName];
      let toolResult: Record<string, unknown>;
      if (!handler) {
        toolResult = { error: `Unknown tool: ${toolName}` };
      } else {
        toolResult = await handler(toolArgs);
      }

      const summary =
        typeof toolResult.summary === 'string'
          ? toolResult.summary
          : JSON.stringify(toolResult).slice(0, 220);

      recordTrace(params.state, params.emit, {
        type: 'tool_result',
        node: params.node,
        iteration: params.iteration,
        title: `Tool ${toolName} completed`,
        toolName,
        toolOutputSummary: summary,
      });

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: toolName,
          response: toolResult,
        },
      });

      if (params.stopWhenCalled && toolName === params.stopWhenCalled) {
        shouldStopAfterTurn = true;
      }
    }

    contents.push({ role: 'user', parts: responseParts });

    if (shouldStopAfterTurn) {
      break;
    }
  }

  return finalText;
}

function sanitizeCategory(raw: string): TransactionCategory {
  if ((VALID_CATEGORIES as string[]).includes(raw)) {
    return raw as TransactionCategory;
  }
  const lower = raw.toLowerCase();
  if (lower.includes('housing') || lower.includes('rent') || lower.includes('util')) {
    return 'Housing & Utilities';
  }
  if (lower.includes('grocer')) return 'Groceries';
  if (lower.includes('din') || lower.includes('coffee') || lower.includes('food')) {
    return 'Dining & Coffee';
  }
  if (lower.includes('sub') || lower.includes('saas') || lower.includes('stream')) {
    return 'Subscriptions & SaaS';
  }
  if (lower.includes('trans') || lower.includes('gas') || lower.includes('uber')) {
    return 'Transportation';
  }
  if (lower.includes('health') || lower.includes('gym') || lower.includes('pharm')) {
    return 'Health & Wellness';
  }
  if (lower.includes('travel') || lower.includes('air') || lower.includes('hotel')) {
    return 'Travel & Events';
  }
  if (lower.includes('income') || lower.includes('pay') || lower.includes('deposit')) {
    return 'Income & Transfers';
  }
  return 'Shopping & Discretionary';
}

// ================= NODE 1: EXPENSE TRACKER AGENT =================
async function runExpenseTrackerNode(
  ai: GoogleGenAI,
  state: InternalGraphState,
  emit: TraceEmitter,
) {
  recordTrace(state, emit, {
    type: 'node_start',
    node: 'expense_tracker',
    title: 'Expense Tracking & Categorization Agent started',
    detail: `Normalizing ${state.transactions.length} transactions across ${state.monthCount} month(s).`,
  });

  const uniqueMerchants = summarizeUniqueMerchants(state.transactions);

  const commitTool: FunctionDeclaration = {
    name: 'commit_categorized_ledger',
    description:
      'Commit normalized merchant names, categories, essential flags, and recurring flags for every unique descriptionSample.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mappings: {
          type: Type.ARRAY,
          description: 'Classification mapping for each unique descriptionSample.',
          items: {
            type: Type.OBJECT,
            properties: {
              descriptionSample: { type: Type.STRING },
              cleanMerchant: { type: Type.STRING },
              category: {
                type: Type.STRING,
                description: `Must be one of: ${VALID_CATEGORIES.join(', ')}`,
              },
              isEssential: { type: Type.BOOLEAN },
              isRecurring: { type: Type.BOOLEAN },
            },
            required: [
              'descriptionSample',
              'cleanMerchant',
              'category',
              'isEssential',
              'isRecurring',
            ],
          },
        },
      },
      required: ['mappings'],
    },
  };

  let committed = false;

  await runAgentToolLoop({
    ai,
    node: 'expense_tracker',
    systemInstruction:
      'You are the Expense Tracking & Categorization Agent in FinWise. Classify EVERY unique descriptionSample provided in the prompt into one of the exact allowed categories (' +
      VALID_CATEGORIES.join(', ') +
      ') and call commit_categorized_ledger immediately. Rules: Gym/fitness clubs over $100/mo (like Equinox) are Health & Wellness with isRecurring=true and isEssential=false. Payroll/deposits are Income & Transfers. Streaming, cloud storage, news, and software memberships are Subscriptions & SaaS with isRecurring=true and isEssential=false. Rent, electric/gas, and fiber internet are Housing & Utilities with isEssential=true.',
    userPrompt: JSON.stringify({
      instruction: 'Classify every unique merchant and invoke commit_categorized_ledger.',
      monthCount: state.monthCount,
      monthsCovered: state.monthsCovered,
      uniqueMerchants,
    }),
    tools: [commitTool],
    stopWhenCalled: 'commit_categorized_ledger',
    state,
    emit,
    handlers: {
      commit_categorized_ledger: async (args) => {
        const rawMappings = Array.isArray(args.mappings)
          ? (args.mappings as Array<Record<string, unknown>>)
          : [];
        const mapByDesc = new Map<
          string,
          {
            cleanMerchant: string;
            category: TransactionCategory;
            isEssential: boolean;
            isRecurring: boolean;
          }
        >();

        for (const m of rawMappings) {
          const desc = String(m.descriptionSample ?? '').trim();
          if (!desc) continue;
          mapByDesc.set(desc, {
            cleanMerchant: String(m.cleanMerchant ?? desc),
            category: sanitizeCategory(String(m.category ?? 'Shopping & Discretionary')),
            isEssential: Boolean(m.isEssential),
            isRecurring: Boolean(m.isRecurring),
          });
        }

        state.categorizedTransactions = state.transactions.map((tx) => {
          const match = mapByDesc.get(tx.description.trim());
          if (tx.amount > 0) {
            return {
              ...tx,
              merchant: match?.cleanMerchant ?? tx.description,
              category: 'Income & Transfers',
              isEssential: true,
              isRecurring: match?.isRecurring ?? true,
            };
          }
          return {
            ...tx,
            merchant: match?.cleanMerchant ?? tx.description,
            category: match?.category ?? 'Shopping & Discretionary',
            isEssential: match?.isEssential ?? false,
            isRecurring: match?.isRecurring ?? false,
          };
        });

        state.categorySummaries = buildCategorySummaries(
          state.categorizedTransactions,
          state.monthCount,
        );

        const totalThreeMonthSpend =
          Math.round(state.categorySummaries.reduce((s, c) => s + c.threeMonthTotal, 0) * 100) /
          100;
        const averageMonthlySpend =
          Math.round(state.categorySummaries.reduce((s, c) => s + c.monthlyAverage, 0) * 100) /
          100;
        const essentialMonthlyBaseline =
          Math.round(
            state.categorySummaries
              .filter((c) => c.isEssential)
              .reduce((s, c) => s + c.monthlyAverage, 0) * 100,
          ) / 100;
        const discretionaryMonthlyBaseline =
          Math.round((averageMonthlySpend - essentialMonthlyBaseline) * 100) / 100;

        state.sharedMemory.expenseProfile = {
          totalThreeMonthSpend,
          averageMonthlySpend,
          essentialMonthlyBaseline,
          discretionaryMonthlyBaseline,
          categoryTotals: state.categorySummaries,
        };

        committed = true;
        return {
          summary: `Categorized ${state.categorizedTransactions.length} transactions across ${state.categorySummaries.length} categories. Avg monthly spend: $${averageMonthlySpend.toFixed(2)}.`,
          averageMonthlySpend,
          essentialMonthlyBaseline,
          discretionaryMonthlyBaseline,
        };
      },
    },
  });

  if (!committed) {
    throw new Error('Expense Tracker Agent did not commit a categorized ledger.');
  }

  recordTrace(state, emit, {
    type: 'memory_update',
    node: 'expense_tracker',
    title: 'Shared Memory updated: expenseProfile',
    detail: `Baseline monthly spend $${state.sharedMemory.expenseProfile?.averageMonthlySpend.toFixed(2)} (Essential $${state.sharedMemory.expenseProfile?.essentialMonthlyBaseline.toFixed(2)}, Discretionary $${state.sharedMemory.expenseProfile?.discretionaryMonthlyBaseline.toFixed(2)}).`,
    memorySnapshot: structuredClone(state.sharedMemory),
  });

  recordTrace(state, emit, {
    type: 'node_complete',
    node: 'expense_tracker',
    title: 'Expense Tracking & Categorization Agent completed',
  });
}

// ================= NODE 2: ANOMALY & SPENDING ANALYSIS AGENT =================
async function runAnomalyDetectorNode(
  ai: GoogleGenAI,
  state: InternalGraphState,
  emit: TraceEmitter,
) {
  recordTrace(state, emit, {
    type: 'node_start',
    node: 'anomaly_detector',
    title: 'Anomaly & Spending Analysis Agent started',
    detail: 'Running statistical pre-scan and evaluating duplicate charges, spending spikes, and recurring subscriptions.',
  });

  const statisticalCandidates = computeStatisticalAnomalyCandidates(state.categorizedTransactions);

  const recordTool: FunctionDeclaration = {
    name: 'record_anomaly_findings',
    description:
      'Commit verified anomalies (duplicate charges, spending spikes) and recurring expense evaluations into shared memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        anomalies: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              type: {
                type: Type.STRING,
                description: 'One of: duplicate_charge, spending_spike, subscription_creep',
              },
              severity: {
                type: Type.STRING,
                description: 'One of: high, medium, low',
              },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              date: { type: Type.STRING },
              merchant: { type: Type.STRING },
              amount: { type: Type.NUMBER },
              potentialMonthlySavings: { type: Type.NUMBER },
              affectedTransactionIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: [
              'type',
              'severity',
              'title',
              'description',
              'date',
              'merchant',
              'amount',
              'potentialMonthlySavings',
              'affectedTransactionIds',
            ],
          },
        },
        recurringExpenses: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              merchant: { type: Type.STRING },
              category: { type: Type.STRING },
              monthlyAmount: { type: Type.NUMBER },
              occurrences: { type: Type.INTEGER },
              essentiality: {
                type: Type.STRING,
                description: 'One of: essential, optional, unnecessary',
              },
              recommendation: { type: Type.STRING },
            },
            required: [
              'merchant',
              'category',
              'monthlyAmount',
              'occurrences',
              'essentiality',
              'recommendation',
            ],
          },
        },
      },
      required: ['anomalies', 'recurringExpenses'],
    },
  };

  let recorded = false;

  await runAgentToolLoop({
    ai,
    node: 'anomaly_detector',
    systemInstruction:
      'You are the Anomaly & Spending Analysis Agent in FinWise. Review the provided statistical scan candidates and call record_anomaly_findings immediately with verified anomalies and recurring expenses. Rules: (1) Flag every same-day duplicate charge as duplicate_charge (severity high). (2) Flag large outlier non-housing purchases as spending_spike (severity high or medium). (3) Evaluate recurring charges: rent, utilities, and fiber internet are essential; redundant streaming, high-cost luxury gyms, or non-essential subscriptions should be marked unnecessary or optional with clear cancel/downgrade savings recommendations.',
    userPrompt: JSON.stringify({
      instruction: 'Evaluate these statistical candidates and call record_anomaly_findings.',
      statisticalCandidates,
    }),
    tools: [recordTool],
    stopWhenCalled: 'record_anomaly_findings',
    state,
    emit,
    handlers: {
      record_anomaly_findings: async (args) => {
        const rawAnomalies = Array.isArray(args.anomalies)
          ? (args.anomalies as Array<Record<string, unknown>>)
          : [];
        const rawRecurring = Array.isArray(args.recurringExpenses)
          ? (args.recurringExpenses as Array<Record<string, unknown>>)
          : [];

        state.anomalies = rawAnomalies.map((a, idx) => {
          const rawType = String(a.type ?? 'spending_spike');
          const type: FinancialAnomaly['type'] =
            rawType === 'duplicate_charge' || rawType === 'subscription_creep'
              ? rawType
              : 'spending_spike';
          const rawSev = String(a.severity ?? 'medium');
          const severity: FinancialAnomaly['severity'] =
            rawSev === 'high' || rawSev === 'low' ? rawSev : 'medium';

          return {
            id: `anom-${idx + 1}`,
            type,
            severity,
            title: String(a.title ?? 'Flagged Transaction'),
            description: String(a.description ?? ''),
            date: String(a.date ?? ''),
            merchant: String(a.merchant ?? ''),
            amount: Math.abs(Number(a.amount ?? 0)),
            potentialMonthlySavings: Math.max(0, Number(a.potentialMonthlySavings ?? 0)),
            affectedTransactionIds: Array.isArray(a.affectedTransactionIds)
              ? a.affectedTransactionIds.map(String)
              : [],
          };
        });

        state.recurringExpenses = buildRecurringExpensesFromFindings(
          rawRecurring.map((r) => {
            const rawEss = String(r.essentiality ?? 'optional');
            const essentiality: RecurringExpense['essentiality'] =
              rawEss === 'essential' || rawEss === 'unnecessary' ? rawEss : 'optional';
            return {
              merchant: String(r.merchant ?? ''),
              category: sanitizeCategory(String(r.category ?? 'Subscriptions & SaaS')),
              monthlyAmount: Math.abs(Number(r.monthlyAmount ?? 0)),
              occurrences: Math.max(1, Number(r.occurrences ?? 1)),
              annualizedCost: 0,
              essentiality,
              recommendation: String(r.recommendation ?? 'Review necessity'),
            };
          }),
        );

        const txAnomalyMap = new Map<
          string,
          { flag: CategorizedTransaction['anomalyFlag']; reason: string }
        >();
        for (const anom of state.anomalies) {
          for (const txId of anom.affectedTransactionIds) {
            txAnomalyMap.set(txId, {
              flag: anom.type === 'duplicate_charge' ? 'duplicate_charge' : 'spending_spike',
              reason: anom.title,
            });
          }
        }
        const unnecessaryMerchants = new Set(
          state.recurringExpenses
            .filter((r) => r.essentiality === 'unnecessary')
            .map((r) => r.merchant.toLowerCase()),
        );

        state.categorizedTransactions = state.categorizedTransactions.map((tx) => {
          const hit = txAnomalyMap.get(tx.id);
          if (hit) {
            return { ...tx, anomalyFlag: hit.flag, anomalyReason: hit.reason };
          }
          if (
            tx.isRecurring &&
            (unnecessaryMerchants.has(tx.merchant.toLowerCase()) ||
              unnecessaryMerchants.has(tx.description.toLowerCase()))
          ) {
            return {
              ...tx,
              anomalyFlag: 'unnecessary_subscription',
              anomalyReason: 'Flagged unnecessary recurring expense',
            };
          }
          return tx;
        });

        const duplicateChargesTotal = state.anomalies
          .filter((a) => a.type === 'duplicate_charge')
          .reduce((s, a) => s + a.amount, 0);
        const spikeTransactionsTotal = state.anomalies
          .filter((a) => a.type === 'spending_spike')
          .reduce((s, a) => s + a.amount, 0);
        const recurringSubscriptionsMonthly = state.recurringExpenses
          .filter((r) => r.essentiality !== 'essential')
          .reduce((s, r) => s + r.monthlyAmount, 0);
        const recoverableMonthlyWaste =
          Math.round(
            state.recurringExpenses
              .filter((r) => r.essentiality === 'unnecessary')
              .reduce((s, r) => s + r.monthlyAmount, 0) * 100,
          ) / 100;

        state.sharedMemory.riskFlags = {
          anomaliesDetected: state.anomalies.length,
          duplicateChargesTotal: Math.round(duplicateChargesTotal * 100) / 100,
          spikeTransactionsTotal: Math.round(spikeTransactionsTotal * 100) / 100,
          recurringSubscriptionsMonthly: Math.round(recurringSubscriptionsMonthly * 100) / 100,
          recoverableMonthlyWaste,
        };

        recorded = true;
        return {
          summary: `Recorded ${state.anomalies.length} anomalies and ${state.recurringExpenses.length} recurring items ($${recoverableMonthlyWaste.toFixed(2)}/mo unnecessary recurring waste).`,
          riskFlags: state.sharedMemory.riskFlags,
        };
      },
    },
  });

  if (!recorded) {
    throw new Error('Anomaly Detector Agent did not record findings.');
  }

  recordTrace(state, emit, {
    type: 'memory_update',
    node: 'anomaly_detector',
    title: 'Shared Memory updated: riskFlags',
    detail: `${state.anomalies.length} anomalies flagged · $${state.sharedMemory.riskFlags?.recoverableMonthlyWaste.toFixed(2)}/mo recoverable recurring waste.`,
    memorySnapshot: structuredClone(state.sharedMemory),
  });

  recordTrace(state, emit, {
    type: 'node_complete',
    node: 'anomaly_detector',
    title: 'Anomaly & Spending Analysis Agent completed',
  });
}

// ================= NODE 3: BUDGET PLANNER AGENT =================
async function runBudgetPlannerNode(
  ai: GoogleGenAI,
  state: InternalGraphState,
  emit: TraceEmitter,
) {
  recordTrace(state, emit, {
    type: 'node_start',
    node: 'budget_planner',
    iteration: state.iteration,
    title: `Budget Planning Agent started (Iteration ${state.iteration})`,
    detail:
      state.iteration === 1
        ? `Designing initial low-friction monthly budget toward $${state.savingsGoal.toFixed(2)}/mo savings goal.`
        : `Applying Goal Critic revision directives to close savings gap.`,
  });

  const proposeTool: FunctionDeclaration = {
    name: 'propose_monthly_budget',
    description:
      'Commits the monthly budget category caps and recommended subscription cancellations; automatically calculates exact projected monthly savings.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        categories: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              category: { type: Type.STRING },
              recommendedMonthly: { type: Type.NUMBER },
              rationale: { type: Type.STRING },
            },
            required: ['category', 'recommendedMonthly', 'rationale'],
          },
        },
        cancellationsRecommended: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              merchant: { type: Type.STRING },
              monthlySavings: { type: Type.NUMBER },
              reason: { type: Type.STRING },
            },
            required: ['merchant', 'monthlySavings', 'reason'],
          },
        },
        strategyNote: { type: Type.STRING },
      },
      required: ['categories', 'cancellationsRecommended', 'strategyNote'],
    },
  };

  const isFirstPass = state.iteration === 1;
  const directives = state.sharedMemory.optimizationState.revisionDirectives;
  const maxAllowedSpend = Math.max(0, state.monthlyIncome - state.savingsGoal);

  const systemInstruction = isFirstPass
    ? 'You are the Budget Planning & Optimization Agent (Iteration 1). On Iteration 1, propose a conservative, low-friction initial budget that preserves ~90% of lifestyle habits: keep Housing & Utilities at 100% of baseline, keep Groceries near baseline, strip out extreme one-time anomaly spikes from Shopping/Travel caps, and trim only 1-2 minor subscriptions (~$30-60/mo). Call propose_monthly_budget directly. Do NOT over-cut on Iteration 1—let the Goal Critic verify whether this gentle pass hits the savings target.'
    : `You are the Budget Planning & Optimization Agent (Iteration ${state.iteration}). The Goal Critic rejected Pass ${state.iteration - 1} because it missed the savings goal. You MUST strictly obey these Revision Directives from Shared Memory: ${directives.join(' | ')}. Ensure sum(recommendedMonthly across all categories) <= ${maxAllowedSpend.toFixed(2)} so that monthlyIncome (${state.monthlyIncome}) - totalRecommendedSpend >= savingsGoal (${state.savingsGoal}). Keep Housing & Utilities >= 95% of baseline. Call propose_monthly_budget directly.`;

  const userPrompt = JSON.stringify({
    iteration: state.iteration,
    monthlyIncome: state.monthlyIncome,
    savingsGoal: state.savingsGoal,
    maxAllowedTotalSpend: maxAllowedSpend,
    userContext: state.userContext || 'Balance savings target with realistic day-to-day living.',
    baselineCategories: state.categorySummaries,
    flaggedRecurringExpenses: state.recurringExpenses,
    anomalies: state.anomalies,
    previousRevisionDirectives: directives,
  });

  let proposed = false;

  await runAgentToolLoop({
    ai,
    node: 'budget_planner',
    iteration: state.iteration,
    systemInstruction,
    userPrompt,
    tools: [proposeTool],
    stopWhenCalled: 'propose_monthly_budget',
    state,
    emit,
    handlers: {
      propose_monthly_budget: async (args) => {
        const rawCats = Array.isArray(args.categories)
          ? (args.categories as Array<Record<string, unknown>>)
          : [];
        const rawCancels = Array.isArray(args.cancellationsRecommended)
          ? (args.cancellationsRecommended as Array<Record<string, unknown>>)
          : [];

        const caps = rawCats.map((c) => ({
          category: sanitizeCategory(String(c.category ?? 'Shopping & Discretionary')),
          recommendedMonthly: Math.max(0, Number(c.recommendedMonthly ?? 0)),
          rationale: String(c.rationale ?? ''),
        }));

        const evalRes = evaluateBudgetFeasibility({
          monthlyIncome: state.monthlyIncome,
          savingsGoal: state.savingsGoal,
          categoryCaps: caps,
          summaries: state.categorySummaries,
        });

        const categories: BudgetCategoryAllocation[] = evalRes.breakdown.map((b) => {
          const match = caps.find((c) => c.category === b.category);
          return {
            ...b,
            rationale: match?.rationale ?? 'Aligned to baseline monthly pace.',
          };
        });

        const plan: BudgetPlan = {
          iteration: state.iteration,
          monthlyIncome: state.monthlyIncome,
          baselineMonthlySpend: evalRes.baselineMonthlySpend,
          recommendedMonthlySpend: evalRes.recommendedMonthlySpend,
          projectedMonthlySavings: evalRes.projectedMonthlySavings,
          savingsGoal: state.savingsGoal,
          goalMet: evalRes.goalMet,
          gapAmount: evalRes.gapAmount,
          categories,
          cancellationsRecommended: rawCancels.map((c) => ({
            merchant: String(c.merchant ?? ''),
            monthlySavings: Math.max(0, Number(c.monthlySavings ?? 0)),
            reason: String(c.reason ?? ''),
          })),
          strategyNote: String(args.strategyNote ?? ''),
        };

        state.budgetPlan = plan;
        state.budgetHistory.push(plan);
        state.sharedMemory.optimizationState.currentIteration = state.iteration;
        state.sharedMemory.optimizationState.latestProjectedSavings = plan.projectedMonthlySavings;
        state.sharedMemory.optimizationState.goalGap = plan.gapAmount;

        proposed = true;
        return {
          summary: `Budget Iteration ${state.iteration} committed: $${plan.recommendedMonthlySpend.toFixed(2)}/mo spend, $${plan.projectedMonthlySavings.toFixed(2)}/mo projected savings.`,
          projectedMonthlySavings: plan.projectedMonthlySavings,
          goalMet: plan.goalMet,
          gapAmount: plan.gapAmount,
        };
      },
    },
  });

  if (!proposed || !state.budgetPlan) {
    throw new Error(`Budget Planner Agent failed to propose a budget on iteration ${state.iteration}.`);
  }

  recordTrace(state, emit, {
    type: 'node_complete',
    node: 'budget_planner',
    iteration: state.iteration,
    title: `Budget Planning Agent completed (Iteration ${state.iteration})`,
    detail: `Proposed savings $${state.budgetPlan.projectedMonthlySavings.toFixed(2)}/mo vs goal $${state.savingsGoal.toFixed(2)}/mo.`,
  });
}

// ================= NODE 4: SELF-CHECKING GOAL CRITIC =================
function runGoalCriticNode(state: InternalGraphState, emit: TraceEmitter): 'loop' | 'proceed' {
  const plan = state.budgetPlan;
  if (!plan) {
    throw new Error('Goal Critic called without a budget plan.');
  }

  recordTrace(state, emit, {
    type: 'node_start',
    node: 'goal_critic',
    iteration: state.iteration,
    title: `Goal Critic self-check (Iteration ${state.iteration})`,
    detail: `Verifying $${plan.projectedMonthlySavings.toFixed(2)}/mo projected savings against $${state.savingsGoal.toFixed(2)}/mo target.`,
  });

  const housingCap = plan.categories.find((c) => c.category === 'Housing & Utilities');
  const essentialFloorPreserved =
    !housingCap || housingCap.recommendedMonthly >= housingCap.baselineMonthly * 0.9;
  const shortfall = Math.max(
    0,
    Math.round((state.savingsGoal - plan.projectedMonthlySavings) * 100) / 100,
  );
  const goalMet = shortfall <= 0.5 && essentialFloorPreserved;

  if (goalMet) {
    const audit: BudgetAuditResult = {
      iteration: state.iteration,
      status: 'GOAL_MET',
      projectedSavings: plan.projectedMonthlySavings,
      savingsGoal: state.savingsGoal,
      shortfall: 0,
      essentialFloorPreserved,
      criticFeedback: `Verified: Projected savings of $${plan.projectedMonthlySavings.toFixed(2)}/mo meets the $${state.savingsGoal.toFixed(2)}/mo target while preserving essential living floors.`,
      revisionDirectives: [],
    };
    state.auditHistory.push(audit);

    recordTrace(state, emit, {
      type: 'self_check',
      node: 'goal_critic',
      iteration: state.iteration,
      title: `Self-check PASSED (Iteration ${state.iteration})`,
      detail: audit.criticFeedback,
      auditResult: audit,
    });

    recordTrace(state, emit, {
      type: 'node_complete',
      node: 'goal_critic',
      iteration: state.iteration,
      title: 'Goal Critic approved budget plan',
    });

    return 'proceed';
  }

  const uncutUnnecessary = state.recurringExpenses.filter(
    (r) =>
      r.essentiality === 'unnecessary' &&
      !plan.cancellationsRecommended.some((c) =>
        c.merchant.toLowerCase().includes(r.merchant.toLowerCase().slice(0, 6)),
      ),
  );

  const directives: string[] = [];
  if (!essentialFloorPreserved) {
    directives.push('Restore Housing & Utilities to at least 95% of baseline.');
  }
  directives.push(
    `Close the $${shortfall.toFixed(2)}/mo savings shortfall so total recommended spend is <= $${(state.monthlyIncome - state.savingsGoal).toFixed(2)}/mo.`,
  );
  if (uncutUnnecessary.length > 0) {
    const subsList = uncutUnnecessary
      .map((u) => `${u.merchant} ($${u.monthlyAmount.toFixed(2)}/mo)`)
      .join(', ');
    directives.push(`Cancel flagged unnecessary recurring expenses: ${subsList}.`);
  }
  directives.push(
    'Trim discretionary categories (Dining & Coffee, Shopping & Discretionary, Health & Wellness, Travel & Events) by the remaining gap.',
  );

  const canRetry = state.iteration < state.maxIterations;
  const audit: BudgetAuditResult = {
    iteration: state.iteration,
    status: canRetry ? 'GOAL_MISSED' : 'MAX_ITERATIONS_REACHED',
    projectedSavings: plan.projectedMonthlySavings,
    savingsGoal: state.savingsGoal,
    shortfall,
    essentialFloorPreserved,
    criticFeedback: canRetry
      ? `Budget misses the $${state.savingsGoal.toFixed(2)}/mo savings goal by $${shortfall.toFixed(2)}/mo. Triggering self-correction loop to Iteration ${state.iteration + 1}.`
      : `Max optimization iterations (${state.maxIterations}) reached with a remaining $${shortfall.toFixed(2)}/mo gap against the $${state.savingsGoal.toFixed(2)}/mo goal.`,
    revisionDirectives: directives,
  };

  state.auditHistory.push(audit);
  state.sharedMemory.optimizationState.revisionDirectives = directives;

  recordTrace(state, emit, {
    type: 'self_check',
    node: 'goal_critic',
    iteration: state.iteration,
    title: canRetry
      ? `Self-check FAILED (-$${shortfall.toFixed(2)}/mo) — looping back to Budget Planner`
      : `Self-check stopped at max iterations (-$${shortfall.toFixed(2)}/mo gap)`,
    detail: audit.criticFeedback,
    auditResult: audit,
  });

  recordTrace(state, emit, {
    type: 'memory_update',
    node: 'goal_critic',
    iteration: state.iteration,
    title: 'Shared Memory updated: revisionDirectives',
    detail: directives.join(' '),
    memorySnapshot: structuredClone(state.sharedMemory),
  });

  recordTrace(state, emit, {
    type: 'node_complete',
    node: 'goal_critic',
    iteration: state.iteration,
    title: canRetry ? 'Routing back to Budget Planner' : 'Routing to Insights Synthesizer',
  });

  if (canRetry) {
    state.iteration += 1;
    return 'loop';
  }
  return 'proceed';
}

// ================= NODE 5: INSIGHTS SYNTHESIZER =================
async function runInsightsSynthesizerNode(
  ai: GoogleGenAI,
  state: InternalGraphState,
  emit: TraceEmitter,
) {
  recordTrace(state, emit, {
    type: 'node_start',
    node: 'insights_synthesizer',
    title: 'Executive Insights & Summary Agent started',
    detail: 'Synthesizing final financial verdict, anomaly highlights, and 30-day action checklist.',
  });

  const response = await withRetry(() =>
    ai.models.generateContent({
      model: MODEL_ID,
      contents: JSON.stringify({
        monthlyIncome: state.monthlyIncome,
        savingsGoal: state.savingsGoal,
        sharedMemory: state.sharedMemory,
        anomalies: state.anomalies,
        recurringExpenses: state.recurringExpenses,
        finalBudgetPlan: state.budgetPlan,
        auditHistory: state.auditHistory,
      }),
      config: {
        systemInstruction:
          'You are the Executive Financial Insights Agent in FinWise. Write clear, grounded personal finance insights referencing exact dollar amounts, merchants, and percentages from the verified memory state.',
        responseMimeType: 'application/json',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            healthVerdict: { type: Type.STRING },
            topInsights: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  detail: { type: Type.STRING },
                  impactAmount: { type: Type.STRING },
                },
                required: ['title', 'detail', 'impactAmount'],
              },
            },
            actionChecklist: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  priority: {
                    type: Type.STRING,
                    description: 'Must be Immediate, This Week, or This Month',
                  },
                  action: { type: Type.STRING },
                  expectedMonthlySavings: { type: Type.NUMBER },
                },
                required: ['priority', 'action', 'expectedMonthlySavings'],
              },
            },
          },
          required: ['executiveSummary', 'healthVerdict', 'topInsights', 'actionChecklist'],
        },
      },
    }),
  );

  const parsed = JSON.parse((response.text ?? '{}').trim()) as FinancialInsights;
  state.insights = parsed;

  recordTrace(state, emit, {
    type: 'node_complete',
    node: 'insights_synthesizer',
    title: 'Executive Insights & Summary Agent completed',
    detail: parsed.healthVerdict,
  });
}

// ================= GRAPH RUNNER =================
export async function executeFinWiseGraph(params: {
  transactions: RawTransaction[];
  monthlyIncome: number;
  savingsGoal: number;
  userContext?: string;
  onEvent: TraceEmitter;
}): Promise<FinWiseAnalysisResult> {
  const ai = createGeminiClient();
  const runId = `fw-${Date.now().toString(36)}`;
  const monthsCovered = getMonthsCovered(params.transactions);
  const monthCount = getMonthCount(params.transactions);

  const state: InternalGraphState = {
    runId,
    transactions: params.transactions,
    monthsCovered,
    monthCount,
    monthlyIncome: params.monthlyIncome,
    savingsGoal: params.savingsGoal,
    userContext: params.userContext ?? '',
    categorizedTransactions: [],
    categorySummaries: [],
    recurringExpenses: [],
    anomalies: [],
    budgetPlan: null,
    budgetHistory: [],
    auditHistory: [],
    insights: null,
    iteration: 1,
    maxIterations: 3,
    sharedMemory: {
      runMetadata: {
        runId,
        transactionCount: params.transactions.length,
        monthsCovered,
        monthlyIncome: params.monthlyIncome,
        savingsGoal: params.savingsGoal,
      },
      expenseProfile: null,
      riskFlags: null,
      optimizationState: {
        currentIteration: 1,
        maxIterations: 3,
        latestProjectedSavings: null,
        goalGap: null,
        revisionDirectives: [],
      },
    },
    trace: [],
  };

  recordTrace(state, params.onEvent, {
    type: 'run_started',
    title: 'FinWise Multi-Agent Graph initialized',
    detail: `Loaded ${params.transactions.length} transactions across ${monthsCovered.join(', ')}. Target savings: $${params.savingsGoal.toFixed(2)}/mo.`,
    memorySnapshot: structuredClone(state.sharedMemory),
  });

  // Step 1: Expense Tracker Agent
  await runExpenseTrackerNode(ai, state, params.onEvent);

  // Step 2: Anomaly & Spending Analysis Agent
  await runAnomalyDetectorNode(ai, state, params.onEvent);

  // Step 3 <-> Step 4: Budget Planner <-> Self-Checking Goal Critic Loop
  let decision: 'loop' | 'proceed' = 'loop';
  while (decision === 'loop') {
    await runBudgetPlannerNode(ai, state, params.onEvent);
    decision = runGoalCriticNode(state, params.onEvent);
  }

  // Step 5: Executive Insights Synthesizer
  await runInsightsSynthesizerNode(ai, state, params.onEvent);

  const monthlyTotals = computeMonthlyTimeline(state.categorizedTransactions, state.anomalies);

  const finalResult: FinWiseAnalysisResult = {
    runId,
    completedAt: new Date().toISOString(),
    monthsCovered,
    monthlyTotals,
    categorizedTransactions: state.categorizedTransactions,
    categorySummaries: state.categorySummaries,
    recurringExpenses: state.recurringExpenses,
    anomalies: state.anomalies,
    budgetPlan: state.budgetPlan!,
    budgetHistory: state.budgetHistory,
    auditHistory: state.auditHistory,
    insights: state.insights!,
    sharedMemory: state.sharedMemory,
    trace: state.trace,
  };

  recordTrace(state, params.onEvent, {
    type: 'graph_complete',
    title: 'Multi-Agent Execution completed',
    detail: `Final budget projects $${finalResult.budgetPlan.projectedMonthlySavings.toFixed(2)}/mo savings across ${state.auditHistory.length} optimization pass(es).`,
  });

  return finalResult;
}
