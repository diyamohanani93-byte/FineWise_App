export type TransactionCategory =
  | 'Housing & Utilities'
  | 'Groceries'
  | 'Dining & Coffee'
  | 'Subscriptions & SaaS'
  | 'Transportation'
  | 'Shopping & Discretionary'
  | 'Health & Wellness'
  | 'Travel & Events'
  | 'Income & Transfers';

export interface RawTransaction {
  id: string;
  date: string; // YYYY-MM-DD
  description: string;
  amount: number; // negative for expense, positive for income
}

export interface CategorizedTransaction extends RawTransaction {
  merchant: string;
  category: TransactionCategory;
  isEssential: boolean;
  isRecurring: boolean;
  anomalyFlag?: 'duplicate_charge' | 'spending_spike' | 'unnecessary_subscription' | null;
  anomalyReason?: string;
}

export interface CategorySummary {
  category: TransactionCategory;
  threeMonthTotal: number;
  monthlyAverage: number;
  transactionCount: number;
  isEssential: boolean;
  sharePercent: number;
}

export interface RecurringExpense {
  merchant: string;
  category: TransactionCategory;
  monthlyAmount: number;
  occurrences: number;
  annualizedCost: number;
  essentiality: 'essential' | 'optional' | 'unnecessary';
  recommendation: string;
}

export interface FinancialAnomaly {
  id: string;
  type: 'duplicate_charge' | 'spending_spike' | 'subscription_creep';
  severity: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  date: string;
  merchant: string;
  amount: number;
  potentialMonthlySavings: number;
  affectedTransactionIds: string[];
}

export interface BudgetCategoryAllocation {
  category: TransactionCategory;
  baselineMonthly: number;
  recommendedMonthly: number;
  deltaAmount: number;
  deltaPercent: number;
  isEssential: boolean;
  rationale: string;
}

export interface BudgetPlan {
  iteration: number;
  monthlyIncome: number;
  baselineMonthlySpend: number;
  recommendedMonthlySpend: number;
  projectedMonthlySavings: number;
  savingsGoal: number;
  goalMet: boolean;
  gapAmount: number;
  categories: BudgetCategoryAllocation[];
  cancellationsRecommended: {
    merchant: string;
    monthlySavings: number;
    reason: string;
  }[];
  strategyNote: string;
}

export interface BudgetAuditResult {
  iteration: number;
  status: 'GOAL_MET' | 'GOAL_MISSED' | 'MAX_ITERATIONS_REACHED';
  projectedSavings: number;
  savingsGoal: number;
  shortfall: number;
  essentialFloorPreserved: boolean;
  criticFeedback: string;
  revisionDirectives: string[];
}

export interface FinancialInsights {
  executiveSummary: string;
  healthVerdict: string;
  topInsights: {
    title: string;
    detail: string;
    impactAmount: string;
  }[];
  actionChecklist: {
    priority: 'Immediate' | 'This Week' | 'This Month';
    action: string;
    expectedMonthlySavings: number;
  }[];
}

export interface SharedMemorySnapshot {
  runMetadata: {
    runId: string;
    transactionCount: number;
    monthsCovered: string[];
    monthlyIncome: number;
    savingsGoal: number;
  };
  expenseProfile: {
    totalThreeMonthSpend: number;
    averageMonthlySpend: number;
    essentialMonthlyBaseline: number;
    discretionaryMonthlyBaseline: number;
    categoryTotals: CategorySummary[];
  } | null;
  riskFlags: {
    anomaliesDetected: number;
    duplicateChargesTotal: number;
    spikeTransactionsTotal: number;
    recurringSubscriptionsMonthly: number;
    recoverableMonthlyWaste: number;
  } | null;
  optimizationState: {
    currentIteration: number;
    maxIterations: number;
    latestProjectedSavings: number | null;
    goalGap: number | null;
    revisionDirectives: string[];
  };
}

export type AgentNodeId =
  | 'expense_tracker'
  | 'anomaly_detector'
  | 'budget_planner'
  | 'goal_critic'
  | 'insights_synthesizer';

export type AgentTraceEventType =
  | 'run_started'
  | 'node_start'
  | 'tool_call'
  | 'tool_result'
  | 'memory_update'
  | 'self_check'
  | 'node_complete'
  | 'graph_complete'
  | 'error';

export interface AgentTraceEvent {
  id: string;
  timestamp: string;
  type: AgentTraceEventType;
  node?: AgentNodeId;
  iteration?: number;
  title: string;
  detail?: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolOutputSummary?: string;
  memorySnapshot?: SharedMemorySnapshot;
  auditResult?: BudgetAuditResult;
}

export interface FinWiseAnalysisResult {
  runId: string;
  completedAt: string;
  monthsCovered: string[];
  monthlyTotals: {
    month: string;
    label: string;
    totalSpend: number;
    income: number;
    spikeAmount: number;
  }[];
  categorizedTransactions: CategorizedTransaction[];
  categorySummaries: CategorySummary[];
  recurringExpenses: RecurringExpense[];
  anomalies: FinancialAnomaly[];
  budgetPlan: BudgetPlan;
  budgetHistory: BudgetPlan[];
  auditHistory: BudgetAuditResult[];
  insights: FinancialInsights;
  sharedMemory: SharedMemorySnapshot;
  trace: AgentTraceEvent[];
}

export interface RagDocument {
  id: string;
  title: string;
  content: string;
  addedAt: string;
}

export interface RagCitation {
  sourceId: string;
  sourceTitle: string;
  sourceType: 'transaction' | 'receipt' | 'document' | 'playbook' | 'analysis';
  snippet: string;
  score: number;
}

export interface ReceiptLineItem {
  name: string;
  quantity: number;
  price: number;
}

export interface ScannedReceipt {
  id: string;
  merchant: string;
  date: string;
  totalAmount: number;
  taxAmount: number | null;
  category: TransactionCategory;
  lineItems: ReceiptLineItem[];
  notes: string;
  scannedAt: string;
}

