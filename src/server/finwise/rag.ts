import type {
  FinWiseAnalysisResult,
  RagCitation,
  RagDocument,
  RawTransaction,
  ScannedReceipt,
} from '../../shared/types.ts';

interface RagChunk {
  sourceId: string;
  sourceTitle: string;
  sourceType: RagCitation['sourceType'];
  text: string;
}

const FINANCE_PLAYBOOK_CHUNKS: RagChunk[] = [
  {
    sourceId: 'playbook-50-30-20',
    sourceTitle: 'Playbook: 50/30/20 Budget & Savings Benchmarks',
    sourceType: 'playbook',
    text: 'The 50/30/20 personal finance framework allocates ~50% of net take-home pay to essential needs (rent, utilities, groceries, core transit), 30% to discretionary wants (dining, entertainment, shopping, fitness memberships), and 20%+ to savings and debt payoff. To reach aggressive savings rates of 25-30%, trim recurring non-essential subscriptions and cap dining/shopping spikes first while keeping essential floors intact.',
  },
  {
    sourceId: 'playbook-duplicates',
    sourceTitle: 'Playbook: Resolving Same-Day Duplicate Charges',
    sourceType: 'playbook',
    text: 'Duplicate same-day charges occur when a point-of-sale terminal retries or double-batches an identical transaction on the same date and merchant. Verify whether one charge is still pending; if both settle as posted charges, contact the merchant first with the two transaction IDs and dates, or file a billing error dispute with your card issuer within 60 days under Fair Credit Billing Act protections.',
  },
  {
    sourceId: 'playbook-subscriptions',
    sourceTitle: 'Playbook: Subscription & SaaS Audit Strategy',
    sourceType: 'playbook',
    text: 'Recurring subscriptions create silent compounding drag: a $185/month gym membership equals $2,220/year, and overlapping streaming services ($16-$23/month each) add $450+/year. Cancel or pause any membership used fewer than 4 times per month, rotate single streaming platforms monthly, and downgrade cloud/software tiers to free or annual plans.',
  },
  {
    sourceId: 'playbook-spikes',
    sourceTitle: 'Playbook: Managing Spending Spikes & Sinking Funds',
    sourceType: 'playbook',
    text: 'Large one-off purchases (electronics, airfare, emergency repairs) inflate monthly spending averages and distort normal budgets. Separate one-time outliers from recurring monthly baselines, and fund predictable annual/semi-annual expenses via a dedicated monthly sinking fund so sudden spikes do not derail your monthly savings target.',
  },
  {
    sourceId: 'playbook-goal-critic',
    sourceTitle: 'Playbook: FinWise Self-Checking Goal Critic Loop',
    sourceType: 'playbook',
    text: 'FinWise verifies every proposed budget mathematically: projected monthly savings (Monthly Net Income minus Recommended Spend) must meet or exceed the user Savings Goal while protecting at least 90-95% of Housing & Utilities baselines. If Pass 1 falls short, the Goal Critic writes explicit revision directives into shared memory and triggers Pass 2 optimization.',
  },
];

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9$.]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function buildChunks(params: {
  transactions: RawTransaction[];
  analysisContext: FinWiseAnalysisResult | null;
  scannedReceipts: ScannedReceipt[];
  customDocs: RagDocument[];
}): RagChunk[] {
  const chunks: RagChunk[] = [...FINANCE_PLAYBOOK_CHUNKS];

  // 1. User-uploaded / pasted custom RAG documents (split into ~600-char paragraphs)
  for (const doc of params.customDocs) {
    const paragraphs = doc.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (paragraphs.length === 0 && doc.content.trim()) {
      paragraphs.push(doc.content.trim());
    }
    paragraphs.forEach((para, idx) => {
      chunks.push({
        sourceId: `${doc.id}-p${idx + 1}`,
        sourceTitle: `Document: ${doc.title}`,
        sourceType: 'document',
        text: para,
      });
    });
  }

  // 2. Scanned receipts with itemized line items
  for (const r of params.scannedReceipts) {
    const itemLines = r.lineItems
      .map((i) => `${i.quantity}x ${i.name} ($${i.price.toFixed(2)})`)
      .join(', ');
    chunks.push({
      sourceId: r.id,
      sourceTitle: `Receipt: ${r.merchant} (${r.date})`,
      sourceType: 'receipt',
      text: `Scanned receipt from ${r.merchant} on ${r.date}. Category: ${r.category}. Total: $${r.totalAmount.toFixed(2)}${r.taxAmount !== null ? ` (Tax: $${r.taxAmount.toFixed(2)})` : ''}. Items: ${itemLines || 'None itemized'}. Notes: ${r.notes || 'None'}.`,
    });
  }

  // 3. Multi-agent analysis artifacts (if available)
  if (params.analysisContext) {
    const ctx = params.analysisContext;

    chunks.push({
      sourceId: `analysis-summary-${ctx.runId}`,
      sourceTitle: 'Analysis: Executive Summary & Verdict',
      sourceType: 'analysis',
      text: `${ctx.insights.healthVerdict}. ${ctx.insights.executiveSummary} Baseline monthly spend: $${ctx.budgetPlan.baselineMonthlySpend.toFixed(2)}, Recommended cap: $${ctx.budgetPlan.recommendedMonthlySpend.toFixed(2)}, Projected savings: $${ctx.budgetPlan.projectedMonthlySavings.toFixed(2)} vs Goal $${ctx.budgetPlan.savingsGoal.toFixed(2)}.`,
    });

    for (const anom of ctx.anomalies) {
      chunks.push({
        sourceId: `anomaly-${anom.id}`,
        sourceTitle: `Flagged Anomaly: ${anom.title}`,
        sourceType: 'analysis',
        text: `${anom.type} (${anom.severity} severity) on ${anom.date} at ${anom.merchant} for $${anom.amount.toFixed(2)}. ${anom.description} Potential monthly savings: $${anom.potentialMonthlySavings.toFixed(2)}.`,
      });
    }

    for (const sub of ctx.recurringExpenses) {
      chunks.push({
        sourceId: `recurring-${sub.merchant}`,
        sourceTitle: `Recurring Expense: ${sub.merchant}`,
        sourceType: 'analysis',
        text: `${sub.merchant} (${sub.category}) charges $${sub.monthlyAmount.toFixed(2)}/mo ($${sub.annualizedCost.toFixed(2)}/yr), appeared ${sub.occurrences} times. Essentiality: ${sub.essentiality}. Recommendation: ${sub.recommendation}.`,
      });
    }

    for (const audit of ctx.auditHistory) {
      chunks.push({
        sourceId: `audit-pass-${audit.iteration}`,
        sourceTitle: `Goal Critic Audit Pass ${audit.iteration}`,
        sourceType: 'analysis',
        text: `Pass ${audit.iteration} status: ${audit.status}. Projected savings $${audit.projectedSavings.toFixed(2)} vs goal $${audit.savingsGoal.toFixed(2)}. ${audit.criticFeedback} Directives: ${audit.revisionDirectives.join('; ') || 'None'}.`,
      });
    }

    // Group categorized transactions by month for rich ledger retrieval
    const byMonth = new Map<string, string[]>();
    for (const tx of ctx.categorizedTransactions) {
      const m = tx.date.slice(0, 7);
      const list = byMonth.get(m) ?? [];
      list.push(
        `${tx.date} ${tx.merchant} (${tx.category}): ${tx.amount < 0 ? '-' : '+'}$${Math.abs(tx.amount).toFixed(2)}${tx.anomalyReason ? ` [FLAG: ${tx.anomalyReason}]` : ''}`,
      );
      byMonth.set(m, list);
    }
    for (const [m, lines] of byMonth.entries()) {
      chunks.push({
        sourceId: `ledger-${m}`,
        sourceTitle: `Categorized Ledger: ${m}`,
        sourceType: 'transaction',
        text: `Transactions in ${m}: ${lines.join(' | ')}`,
      });
    }
  } else if (params.transactions.length > 0) {
    // Raw transactions grouped by month when analysis hasn't run yet
    const byMonth = new Map<string, string[]>();
    for (const tx of params.transactions) {
      const m = tx.date.slice(0, 7);
      const list = byMonth.get(m) ?? [];
      list.push(
        `${tx.date} ${tx.description}: ${tx.amount < 0 ? '-' : '+'}$${Math.abs(tx.amount).toFixed(2)}`,
      );
      byMonth.set(m, list);
    }
    for (const [m, lines] of byMonth.entries()) {
      chunks.push({
        sourceId: `raw-ledger-${m}`,
        sourceTitle: `Raw Ledger: ${m}`,
        sourceType: 'transaction',
        text: `Transactions in ${m}: ${lines.join(' | ')}`,
      });
    }
  }

  return chunks;
}

export function retrieveRagContext(params: {
  query: string;
  transactions: RawTransaction[];
  analysisContext: FinWiseAnalysisResult | null;
  scannedReceipts: ScannedReceipt[];
  customDocs: RagDocument[];
  topK?: number;
}): { citations: RagCitation[]; sourceCounts: Record<RagCitation['sourceType'], number> } {
  const chunks = buildChunks(params);
  const queryTokens = tokenize(params.query);
  const queryLower = params.query.toLowerCase();

  // Document frequency for IDF weighting
  const df = new Map<string, number>();
  const chunkTokens = chunks.map((c) => {
    const tokens = tokenize(`${c.sourceTitle} ${c.text}`);
    const unique = new Set(tokens);
    for (const tok of unique) {
      df.set(tok, (df.get(tok) ?? 0) + 1);
    }
    return tokens;
  });

  const N = Math.max(1, chunks.length);

  const scored = chunks.map((chunk, idx) => {
    const tokens = chunkTokens[idx];
    const tf = new Map<string, number>();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) ?? 0) + 1);
    }

    let score = 0;
    for (const qt of queryTokens) {
      const freq = tf.get(qt) ?? 0;
      if (freq > 0) {
        const docFreq = df.get(qt) ?? 1;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        score += (1 + Math.log(freq)) * idf;
      }
    }

    // Exact date or dollar or merchant substring boost
    const dateMatches = queryLower.match(/\d{4}-\d{2}(?:-\d{2})?/g) ?? [];
    for (const dm of dateMatches) {
      if (chunk.text.toLowerCase().includes(dm) || chunk.sourceTitle.toLowerCase().includes(dm)) {
        score += 4.5;
      }
    }

    // Prioritize user documents and receipts slightly when relevant
    if (score > 0 && (chunk.sourceType === 'document' || chunk.sourceType === 'receipt')) {
      score += 0.6;
    }

    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);

  const topK = params.topK ?? 6;
  const top = scored
    .filter((s) => s.score > 0)
    .slice(0, topK);

  // If query is very broad (e.g. "summarize everything"), include top analysis + playbook chunks
  const selected =
    top.length > 0
      ? top
      : scored.slice(0, Math.min(4, scored.length));

  const citations: RagCitation[] = selected.map(({ chunk, score }) => ({
    sourceId: chunk.sourceId,
    sourceTitle: chunk.sourceTitle,
    sourceType: chunk.sourceType,
    snippet: chunk.text.length > 260 ? `${chunk.text.slice(0, 260)}...` : chunk.text,
    score: Math.round(score * 100) / 100,
  }));

  const sourceCounts: Record<RagCitation['sourceType'], number> = {
    transaction: chunks.filter((c) => c.sourceType === 'transaction').length,
    receipt: chunks.filter((c) => c.sourceType === 'receipt').length,
    document: chunks.filter((c) => c.sourceType === 'document').length,
    playbook: chunks.filter((c) => c.sourceType === 'playbook').length,
    analysis: chunks.filter((c) => c.sourceType === 'analysis').length,
  };

  return { citations, sourceCounts };
}
