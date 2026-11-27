import type { RawTransaction } from '../../shared/types.ts';

function splitCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function parseAmount(raw: string): number | null {
  if (!raw) return null;
  let cleaned = raw.trim();
  let isNegative = false;
  if (cleaned.startsWith('(') && cleaned.endsWith(')')) {
    isNegative = true;
    cleaned = cleaned.slice(1, -1);
  }
  cleaned = cleaned.replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const val = Number(cleaned);
  if (!Number.isFinite(val)) return null;
  return isNegative ? -Math.abs(val) : val;
}

function normalizeDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // YYYY-MM-DD or YYYY/MM/DD
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = isoMatch[2].padStart(2, '0');
    const d = isoMatch[3].padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  // MM/DD/YYYY or M/D/YYYY
  const usMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (usMatch) {
    const m = usMatch[1].padStart(2, '0');
    const d = usMatch[2].padStart(2, '0');
    const y = usMatch[3].length === 2 ? `20${usMatch[3]}` : usMatch[3];
    return `${y}-${m}-${d}`;
  }

  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }

  return null;
}

export function parseTransactionsCsv(csvText: string): RawTransaction[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    throw new Error('CSV must include a header row and at least one transaction row.');
  }

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));

  const dateIdx = headers.findIndex((h) =>
    ['date', 'transactiondate', 'postingdate', 'transdate', 'txdate'].includes(h),
  );
  const descIdx = headers.findIndex((h) =>
    ['description', 'merchant', 'memo', 'name', 'payee', 'details'].includes(h),
  );
  const amountIdx = headers.findIndex((h) => ['amount', 'amt', 'value'].includes(h));
  const debitIdx = headers.findIndex((h) => ['debit', 'withdrawal', 'outflow'].includes(h));
  const creditIdx = headers.findIndex((h) => ['credit', 'deposit', 'inflow'].includes(h));

  if (dateIdx === -1 || descIdx === -1 || (amountIdx === -1 && debitIdx === -1 && creditIdx === -1)) {
    throw new Error(
      'CSV headers must include Date, Description (or Merchant), and Amount (or Debit/Credit) columns.',
    );
  }

  const transactions: RawTransaction[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length < 2) continue;

    const date = normalizeDate(cols[dateIdx] ?? '');
    const description = (cols[descIdx] ?? '').trim();

    let amount: number | null = null;
    if (amountIdx !== -1) {
      amount = parseAmount(cols[amountIdx] ?? '');
    } else {
      const debit = debitIdx !== -1 ? parseAmount(cols[debitIdx] ?? '') : null;
      const credit = creditIdx !== -1 ? parseAmount(cols[creditIdx] ?? '') : null;
      if (debit !== null && debit !== 0) {
        amount = -Math.abs(debit);
      } else if (credit !== null && credit !== 0) {
        amount = Math.abs(credit);
      }
    }

    if (!date || !description || amount === null) continue;

    transactions.push({
      id: `csv-tx-${String(i).padStart(3, '0')}`,
      date,
      description,
      amount: Math.round(amount * 100) / 100,
    });
  }

  if (transactions.length === 0) {
    throw new Error('No valid transaction rows could be parsed from the uploaded CSV.');
  }

  return transactions.sort((a, b) => a.date.localeCompare(b.date));
}

export function inferMonthlyIncome(transactions: RawTransaction[]): number {
  const months = new Set(transactions.map((t) => t.date.slice(0, 7)));
  const monthCount = Math.max(1, months.size);
  const totalInflow = transactions
    .filter((t) => t.amount > 0)
    .reduce((sum, t) => sum + t.amount, 0);
  return Math.round((totalInflow / monthCount) * 100) / 100;
}
