import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import { SAMPLE_TRANSACTIONS, sampleTransactionsToCsv } from './src/shared/sampleDataset.ts';
import type { RagDocument, RawTransaction, ScannedReceipt } from './src/shared/types.ts';
import { inferMonthlyIncome, parseTransactionsCsv } from './src/server/finwise/csvParser.ts';
import { executeFinWiseGraph, extractReadableError } from './src/server/finwise/graph.ts';
import { scanReceiptImage } from './src/server/finwise/receiptScanner.ts';
import {
  runFinanceChat,
  synthesizeVoiceResponse,
  transcribeVoiceQuery,
  type ChatTurn,
} from './src/server/finwise/assistant.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);
  const isProduction = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.get('/api/sample-dataset', (_req, res) => {
    const inferredMonthlyIncome = inferMonthlyIncome(SAMPLE_TRANSACTIONS);
    res.json({
      transactions: SAMPLE_TRANSACTIONS,
      inferredMonthlyIncome,
      csvText: sampleTransactionsToCsv(SAMPLE_TRANSACTIONS),
    });
  });

  app.post('/api/parse-csv', (req, res) => {
    try {
      const csvText = typeof req.body?.csvText === 'string' ? req.body.csvText : '';
      if (!csvText.trim()) {
        res.status(400).json({ error: 'CSV content is empty.' });
        return;
      }
      const transactions = parseTransactionsCsv(csvText);
      const inferredMonthlyIncome = inferMonthlyIncome(transactions);
      res.json({ transactions, inferredMonthlyIncome });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to parse CSV.';
      res.status(400).json({ error: message });
    }
  });

  app.post('/api/analyze/stream', async (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    const sendSse = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const rawTxs = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
      if (rawTxs.length === 0 || rawTxs.length > 2000) {
        sendSse('error', {
          error: 'Transactions must contain between 1 and 2,000 rows.',
        });
        res.end();
        return;
      }

      const transactions: RawTransaction[] = rawTxs.map((t: Record<string, unknown>, i: number) => ({
        id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `tx-${i + 1}`,
        date: typeof t.date === 'string' ? t.date.trim() : '',
        description: typeof t.description === 'string' ? t.description.trim() : '',
        amount: Number(t.amount),
      })).filter(
        (t: RawTransaction) =>
          Boolean(t.date) && Boolean(t.description) && Number.isFinite(t.amount),
      );

      if (transactions.length === 0) {
        sendSse('error', { error: 'No valid transactions provided.' });
        res.end();
        return;
      }

      const monthlyIncome = Number(req.body?.monthlyIncome);
      const savingsGoal = Number(req.body?.savingsGoal);
      const userContext =
        typeof req.body?.userContext === 'string' ? req.body.userContext.slice(0, 1000) : '';

      if (!Number.isFinite(monthlyIncome) || monthlyIncome <= 0) {
        sendSse('error', { error: 'Monthly income must be a positive number.' });
        res.end();
        return;
      }

      if (!Number.isFinite(savingsGoal) || savingsGoal < 0) {
        sendSse('error', { error: 'Monthly savings goal must be a valid non-negative number.' });
        res.end();
        return;
      }

      const result = await executeFinWiseGraph({
        transactions,
        monthlyIncome,
        savingsGoal,
        userContext,
        onEvent: (traceEvent) => {
          sendSse('trace', traceEvent);
        },
      });

      sendSse('result', result);
      res.end();
    } catch (err) {
      const message = extractReadableError(err);
      sendSse('error', { error: message });
      res.end();
    }
  });

  app.post('/api/receipts/scan', async (req, res) => {
    try {
      const imageBase64 =
        typeof req.body?.imageBase64 === 'string' ? req.body.imageBase64.trim() : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : '';
      const mimeType = rawMime.split(';')[0] || '';

      if (!imageBase64) {
        res.status(400).json({ error: 'Receipt image data is required.' });
        return;
      }
      if (!mimeType.startsWith('image/')) {
        res.status(400).json({ error: 'Uploaded file must be a valid image (PNG, JPEG, or WebP).' });
        return;
      }

      const scanned = await scanReceiptImage({ imageBase64, mimeType });
      res.json(scanned);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Receipt scan failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/chat', async (req, res) => {
    try {
      const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
      const messages: ChatTurn[] = rawMessages
        .map((m: Record<string, unknown>) => ({
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          text: typeof m.text === 'string' ? m.text.trim() : '',
        }))
        .filter((m: ChatTurn) => m.text.length > 0);

      if (messages.length === 0) {
        res.status(400).json({ error: 'Please enter a message or question.' });
        return;
      }

      const rawTxs = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
      const transactions: RawTransaction[] = rawTxs
        .map((t: Record<string, unknown>, i: number) => ({
          id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : `tx-${i + 1}`,
          date: typeof t.date === 'string' ? t.date.trim() : '',
          description: typeof t.description === 'string' ? t.description.trim() : '',
          amount: Number(t.amount),
        }))
        .filter(
          (t: RawTransaction) =>
            Boolean(t.date) && Boolean(t.description) && Number.isFinite(t.amount),
        );

      const rawReceipts = Array.isArray(req.body?.scannedReceipts) ? req.body.scannedReceipts : [];
      const scannedReceipts: ScannedReceipt[] = rawReceipts
        .filter((r: unknown) => typeof r === 'object' && r !== null)
        .map((r: Record<string, unknown>) => ({
          id: String(r.id ?? ''),
          merchant: String(r.merchant ?? ''),
          date: String(r.date ?? ''),
          totalAmount: Number(r.totalAmount ?? 0),
          taxAmount: r.taxAmount === null ? null : Number(r.taxAmount ?? 0),
          category: String(r.category ?? 'Shopping & Discretionary') as ScannedReceipt['category'],
          lineItems: Array.isArray(r.lineItems) ? r.lineItems : [],
          notes: String(r.notes ?? ''),
          scannedAt: String(r.scannedAt ?? ''),
        }));

      const rawDocs = Array.isArray(req.body?.customDocs) ? req.body.customDocs : [];
      const customDocs: RagDocument[] = rawDocs
        .filter((d: unknown) => typeof d === 'object' && d !== null)
        .map((d: Record<string, unknown>, i: number) => ({
          id: String(d.id ?? `doc-${i + 1}`),
          title: String(d.title ?? 'Uploaded Note'),
          content: String(d.content ?? ''),
          addedAt: String(d.addedAt ?? ''),
        }))
        .filter((d: RagDocument) => d.content.trim().length > 0);

      const analysisContext = req.body?.analysisContext ?? null;
      const meta = req.body?.datasetMeta ?? {};
      const datasetMeta = {
        transactionCount: Number(meta.transactionCount ?? transactions.length),
        monthsCovered: Array.isArray(meta.monthsCovered) ? meta.monthsCovered.map(String) : [],
        monthlyIncome: Number(meta.monthlyIncome ?? 0),
        savingsGoal: Number(meta.savingsGoal ?? 0),
      };

      const chatResult = await runFinanceChat({
        messages,
        transactions,
        analysisContext,
        scannedReceipts,
        customDocs,
        datasetMeta,
      });
      res.json(chatResult);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Chat assistant error.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64.trim() : '';
      const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim() : 'audio/webm';
      const mimeType = rawMime.split(';')[0] || 'audio/webm';

      if (!audioBase64) {
        res.status(400).json({ error: 'No audio data received.' });
        return;
      }
      if (!mimeType.startsWith('audio/')) {
        res.status(400).json({ error: 'Invalid audio mime type.' });
        return;
      }

      const transcript = await transcribeVoiceQuery({ audioBase64, mimeType });
      res.json({ transcript });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Voice transcription failed.';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/voice/speak', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const voiceName = typeof req.body?.voiceName === 'string' ? req.body.voiceName : 'Kore';
      if (!text) {
        res.status(400).json({ error: 'Text is required for speech synthesis.' });
        return;
      }

      const audio = await synthesizeVoiceResponse({ text, voiceName });
      res.json(audio);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Speech synthesis failed.';
      res.status(500).json({ error: message });
    }
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`FinWise server listening on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FinWise server:', err);
  process.exit(1);
});
