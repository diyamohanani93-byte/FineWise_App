import { GoogleGenAI, Type } from '@google/genai';
import type { ScannedReceipt, TransactionCategory } from '../../shared/types.ts';
import { extractReadableError } from './graph.ts';
import { VALID_CATEGORIES } from './tools.ts';

function sanitizeCategory(raw: string): TransactionCategory {
  if ((VALID_CATEGORIES as string[]).includes(raw)) {
    return raw as TransactionCategory;
  }
  const lower = raw.toLowerCase();
  if (lower.includes('housing') || lower.includes('rent') || lower.includes('util')) {
    return 'Housing & Utilities';
  }
  if (lower.includes('grocer') || lower.includes('market')) return 'Groceries';
  if (lower.includes('din') || lower.includes('coffee') || lower.includes('cafe') || lower.includes('food')) {
    return 'Dining & Coffee';
  }
  if (lower.includes('sub') || lower.includes('saas')) return 'Subscriptions & SaaS';
  if (lower.includes('trans') || lower.includes('gas') || lower.includes('uber')) {
    return 'Transportation';
  }
  if (lower.includes('health') || lower.includes('pharm')) return 'Health & Wellness';
  if (lower.includes('travel') || lower.includes('hotel') || lower.includes('air')) {
    return 'Travel & Events';
  }
  return 'Shopping & Discretionary';
}

export async function scanReceiptImage(params: {
  imageBase64: string;
  mimeType: string;
}): Promise<ScannedReceipt> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is missing. Please add your Gemini API key in Settings > Secrets.',
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const todayIso = new Date().toISOString().slice(0, 10);

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: params.mimeType,
              data: params.imageBase64,
            },
          },
          {
            text:
              `Extract ONLY the receipt details actually visible in this image. Do not invent or guess merchants, dates, totals, or items if the image is blank or unreadable (return merchant "Unreadable Image", totalAmount 0, lineItems [], and explain in notes). Return JSON matching the schema. ` +
              `Use YYYY-MM-DD for date (default to ${todayIso} if no date is legible). ` +
              `Category must be one of: ${VALID_CATEGORIES.filter((c) => c !== 'Income & Transfers').join(', ')}.`,
          },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            merchant: { type: Type.STRING },
            date: { type: Type.STRING },
            totalAmount: { type: Type.NUMBER },
            taxAmount: { type: Type.NUMBER },
            category: { type: Type.STRING },
            lineItems: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  quantity: { type: Type.NUMBER },
                  price: { type: Type.NUMBER },
                },
                required: ['name', 'quantity', 'price'],
              },
            },
            notes: { type: Type.STRING },
          },
          required: ['merchant', 'date', 'totalAmount', 'category', 'lineItems', 'notes'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      merchant?: string;
      date?: string;
      totalAmount?: number;
      taxAmount?: number;
      category?: string;
      lineItems?: Array<{ name?: string; quantity?: number; price?: number }>;
      notes?: string;
    };

    const rawDate = String(parsed.date ?? todayIso).trim();
    const validDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : todayIso;

    return {
      id: `rcpt-${Date.now().toString(36)}`,
      merchant: String(parsed.merchant ?? 'Scanned Merchant').trim(),
      date: validDate,
      totalAmount: Math.round(Math.abs(Number(parsed.totalAmount ?? 0)) * 100) / 100,
      taxAmount:
        typeof parsed.taxAmount === 'number' && Number.isFinite(parsed.taxAmount)
          ? Math.round(Math.abs(parsed.taxAmount) * 100) / 100
          : null,
      category: sanitizeCategory(String(parsed.category ?? 'Shopping & Discretionary')),
      lineItems: Array.isArray(parsed.lineItems)
        ? parsed.lineItems.map((item) => ({
            name: String(item.name ?? 'Item'),
            quantity: Math.max(1, Number(item.quantity ?? 1)),
            price: Math.round(Math.abs(Number(item.price ?? 0)) * 100) / 100,
          }))
        : [],
      notes: String(parsed.notes ?? ''),
      scannedAt: new Date().toISOString(),
    };
  } catch (err) {
    throw new Error(extractReadableError(err));
  }
}
