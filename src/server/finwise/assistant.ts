import { GoogleGenAI, type Content } from '@google/genai';
import type {
  FinWiseAnalysisResult,
  RagCitation,
  RagDocument,
  RawTransaction,
  ScannedReceipt,
} from '../../shared/types.ts';
import { extractReadableError } from './graph.ts';
import { retrieveRagContext } from './rag.ts';

function createGeminiClient(apiVersion?: string): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    ...(apiVersion ? { apiVersion } : {}),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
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
        msg.includes('UNAVAILABLE');
      if (!isTransient || attempt === maxRetries) {
        throw err;
      }
      await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
    }
  }
  throw lastError;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export async function runFinanceChat(params: {
  messages: ChatTurn[];
  transactions: RawTransaction[];
  analysisContext: FinWiseAnalysisResult | null;
  scannedReceipts: ScannedReceipt[];
  customDocs: RagDocument[];
  datasetMeta: {
    transactionCount: number;
    monthsCovered: string[];
    monthlyIncome: number;
    savingsGoal: number;
  };
}): Promise<{
  reply: string;
  citations: RagCitation[];
  sourceCounts: Record<RagCitation['sourceType'], number>;
}> {
  const ai = createGeminiClient();
  const latestUserText =
    [...params.messages].reverse().find((m) => m.role === 'user')?.text ?? '';

  // Run hybrid RAG retrieval over all indexed documents, receipts, transactions, and playbook
  const { citations, sourceCounts } = retrieveRagContext({
    query: latestUserText,
    transactions: params.transactions,
    analysisContext: params.analysisContext,
    scannedReceipts: params.scannedReceipts,
    customDocs: params.customDocs,
    topK: 7,
  });

  const baseOverview = params.analysisContext
    ? {
        monthlyIncome: params.analysisContext.budgetPlan.monthlyIncome,
        savingsGoal: params.analysisContext.budgetPlan.savingsGoal,
        projectedMonthlySavings: params.analysisContext.budgetPlan.projectedMonthlySavings,
        baselineMonthlySpend: params.analysisContext.budgetPlan.baselineMonthlySpend,
        recommendedMonthlySpend: params.analysisContext.budgetPlan.recommendedMonthlySpend,
        goalMet: params.analysisContext.budgetPlan.goalMet,
        monthlyTotals: params.analysisContext.monthlyTotals,
        categorySummaries: params.analysisContext.categorySummaries,
      }
    : {
        status: 'Multi-agent analysis has not been executed yet.',
        datasetMeta: params.datasetMeta,
      };

  const systemInstruction =
    'You are the FinWise RAG & Personal Finance Assistant. You have unrestricted conversational freedom to help the user thoroughly and naturally. Ground your answers in the Retrieved Knowledge Chunks and Financial Context below, citing exact dollar amounts, dates, merchants, receipts, or uploaded document rules. Give as much detail as is helpful for the question.\n\n' +
    'Financial Snapshot:\n' +
    JSON.stringify(baseOverview) +
    '\n\nRetrieved RAG Knowledge Chunks:\n' +
    JSON.stringify(
      citations.map((c) => ({
        source: c.sourceTitle,
        type: c.sourceType,
        content: c.snippet,
      })),
    );

  // Preserve full conversation history without artificial turn cutoff
  const contents: Content[] = params.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));

  const modelsToTry = ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  let lastErr: unknown;

  for (const modelId of modelsToTry) {
    try {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: modelId,
          contents,
          config: {
            systemInstruction,
          },
        }),
      );

      const reply = (response.text ?? '').trim();
      if (reply) {
        return { reply, citations, sourceCounts };
      }
    } catch (err) {
      lastErr = err;
    }
  }

  throw new Error(extractReadableError(lastErr));
}

export async function transcribeVoiceQuery(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<string> {
  const ai = createGeminiClient();
  try {
    const response = await withRetry(() =>
      ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.audioBase64,
              },
            },
            {
              text: 'Transcribe the spoken personal finance question cleanly into plain text. Return only the transcription.',
            },
          ],
        },
      }),
    );
    return (response.text ?? '').trim();
  } catch (err) {
    throw new Error(extractReadableError(err));
  }
}

function splitSpeechChunks(text: string, maxChars = 1100): string[] {
  const clean = text.replace(/[*_`#]/g, '').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const sentences = clean.match(/[^.!?]+[.!?]+|\S+/g) ?? [clean];
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    const candidate = current ? `${current} ${sentence.trim()}` : sentence.trim();
    if (candidate.length > maxChars && current) {
      chunks.push(current);
      current = sentence.trim();
    } else {
      current = candidate;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function concatWavBuffers(wavBuffers: Buffer[]): Buffer {
  if (wavBuffers.length === 1) return wavBuffers[0];
  const header = Buffer.from(wavBuffers[0].subarray(0, 44));
  const pcmParts = wavBuffers.map((buf) => (buf.length > 44 ? buf.subarray(44) : buf));
  const totalPcmBytes = pcmParts.reduce((s, p) => s + p.length, 0);

  // Update RIFF chunk size (offset 4) and data subchunk size (offset 40)
  header.writeUInt32LE(36 + totalPcmBytes, 4);
  header.writeUInt32LE(totalPcmBytes, 40);

  return Buffer.concat([header, ...pcmParts]);
}

export async function synthesizeVoiceResponse(params: {
  text: string;
  voiceName?: string;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const ai = createGeminiClient('v1beta');
  const safeVoice = ['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'].includes(
    params.voiceName ?? '',
  )
    ? params.voiceName!
    : 'Kore';

  const chunks = splitSpeechChunks(params.text, 1100);
  if (chunks.length === 0) {
    throw new Error('No text provided for speech synthesis.');
  }

  try {
    const wavBuffers: Buffer[] = [];
    for (const chunkText of chunks) {
      const response = await withRetry(() =>
        ai.models.generateContent({
          model: 'gemini-3.8-flash-lite-tts',
          contents: [
            {
              role: 'user',
              parts: [{ text: chunkText }],
            },
          ],
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: safeVoice },
              },
            },
          },
        }),
      );

      const base64Audio =
        response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        throw new Error('Speech synthesis returned no audio data.');
      }
      wavBuffers.push(Buffer.from(base64Audio, 'base64'));
    }

    const combined = concatWavBuffers(wavBuffers);
    return {
      audioBase64: combined.toString('base64'),
      mimeType: 'audio/wav',
    };
  } catch (err) {
    throw new Error(extractReadableError(err));
  }
}
