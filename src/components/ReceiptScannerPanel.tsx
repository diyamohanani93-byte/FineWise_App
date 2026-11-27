import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileImage,
  Plus,
  Receipt,
  RefreshCw,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { ScannedReceipt, TransactionCategory } from '../shared/types';

interface ReceiptScannerPanelProps {
  scannedReceipts: ScannedReceipt[];
  onAddReceipt: (receipt: ScannedReceipt) => void;
  onAskRagAboutReceipt?: (receipt: ScannedReceipt) => void;
}

const EXPENSE_CATEGORIES: TransactionCategory[] = [
  'Groceries',
  'Dining & Coffee',
  'Shopping & Discretionary',
  'Health & Wellness',
  'Transportation',
  'Housing & Utilities',
  'Subscriptions & SaaS',
  'Travel & Events',
];

function createSampleReceiptDataUrl(): { dataUrl: string; base64: string; mimeType: string } {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 660;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas is unavailable in this browser.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, canvas.width - 36, canvas.height - 36);

  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px monospace';
  ctx.fillText("TRADER JOE'S #142", 240, 68);

  ctx.font = '15px monospace';
  ctx.fillStyle = '#334155';
  ctx.fillText('1095 Market St, San Francisco, CA', 240, 96);
  ctx.fillText('Date: 2026-11-24   Time: 18:42', 240, 120);
  ctx.fillText('----------------------------------------', 240, 148);

  const items: Array<[string, string]> = [
    ['2x Organic Honeycrisp Apples', '$7.98'],
    ['1x Cold Brew Coffee Conc.', '$8.99'],
    ['2x Mandarin Orange Chicken', '$10.98'],
    ['1x Extra Virgin Olive Oil', '$9.49'],
    ['3x Greek Yogurt Cups', '$5.97'],
    ['1x Sourdough Boule', '$4.49'],
    ['1x Dark Chocolate Peanut Cups', '$4.99'],
  ];

  let y = 186;
  ctx.font = '16px monospace';
  for (const [label, price] of items) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(label, 42, y);
    ctx.textAlign = 'right';
    ctx.fillText(price, 438, y);
    y += 34;
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#334155';
  ctx.fillText('----------------------------------------', 240, y + 10);

  y += 46;
  ctx.font = '17px monospace';
  ctx.textAlign = 'left';
  ctx.fillText('SUBTOTAL', 42, y);
  ctx.textAlign = 'right';
  ctx.fillText('$52.89', 438, y);

  y += 30;
  ctx.textAlign = 'left';
  ctx.fillText('SALES TAX (8.625%)', 42, y);
  ctx.textAlign = 'right';
  ctx.fillText('$4.56', 438, y);

  y += 42;
  ctx.font = 'bold 22px monospace';
  ctx.fillStyle = '#0f172a';
  ctx.textAlign = 'left';
  ctx.fillText('TOTAL PAID (VISA 4819)', 42, y);
  ctx.textAlign = 'right';
  ctx.fillText('$57.45', 438, y);

  y += 48;
  ctx.textAlign = 'center';
  ctx.font = '14px monospace';
  ctx.fillStyle = '#475569';
  ctx.fillText('Thank you for shopping at Trader Joe\'s', 240, y);

  const mimeType = 'image/png';
  const dataUrl = canvas.toDataURL(mimeType);
  const base64 = dataUrl.split(',')[1] ?? '';
  return { dataUrl, base64, mimeType };
}

export function ReceiptScannerPanel({
  scannedReceipts,
  onAddReceipt,
  onAskRagAboutReceipt,
}: ReceiptScannerPanelProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const [draftReceipt, setDraftReceipt] = useState<ScannedReceipt | null>(null);
  const [addedIds, setAddedIds] = useState<Set<string>>(new Set());

  const uploadInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const runScan = async (imageBase64: string, mimeType: string, localPreviewUrl: string) => {
    setPreviewUrl(localPreviewUrl);
    setScanError(null);
    setDraftReceipt(null);
    setIsScanning(true);

    try {
      const resp = await fetch('/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, mimeType }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Failed to scan receipt.');
      }
      setDraftReceipt(data as ScannedReceipt);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Unable to scan receipt image.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileSelected = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      setScanError('Please upload a PNG, JPEG, or WebP receipt image.');
      return;
    }

    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result ?? '');
      const commaIdx = dataUrl.indexOf(',');
      const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : '';
      if (!base64) {
        setScanError('Could not read the selected image file.');
        return;
      }
      void runScan(base64, file.type || 'image/jpeg', dataUrl);
    };
    reader.readAsDataURL(file);
  };

  const handleSampleScan = () => {
    try {
      const { dataUrl, base64, mimeType } = createSampleReceiptDataUrl();
      void runScan(base64, mimeType, dataUrl);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Could not create sample receipt.');
    }
  };

  const handleCommitReceipt = () => {
    if (!draftReceipt || addedIds.has(draftReceipt.id)) return;
    onAddReceipt(draftReceipt);
    setAddedIds((prev) => new Set(prev).add(draftReceipt.id));
  };

  return (
    <section className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-emerald-700" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              AI Receipt Scanner & Line-Item OCR
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Scan any receipt photo with Gemini Vision to extract itemized totals and sync into your
            ledger, charts & RAG knowledge store
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={uploadInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
              e.currentTarget.value = '';
            }}
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void handleFileSelected(file);
              e.currentTarget.value = '';
            }}
          />

          <button
            type="button"
            disabled={isScanning}
            onClick={() => uploadInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Receipt</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={() => cameraInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Camera</span>
          </button>

          <button
            type="button"
            disabled={isScanning}
            onClick={handleSampleScan}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
          >
            {isScanning ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                <span>Scanning Receipt...</span>
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" />
                <span>Try Sample Receipt</span>
              </>
            )}
          </button>
        </div>
      </div>

      {scanError && (
        <div className="mt-4 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
          <span>{scanError}</span>
        </div>
      )}

      {(previewUrl || isScanning || draftReceipt) && (
        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Receipt Image Preview */}
          <div className="flex flex-col items-center justify-center rounded-md border border-slate-200 bg-slate-50 p-3 lg:col-span-4">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Uploaded receipt preview"
                className="max-h-72 w-auto rounded border border-slate-200 object-contain bg-white"
              />
            ) : (
              <div className="flex h-48 flex-col items-center justify-center text-xs text-slate-400">
                <FileImage className="mb-2 h-6 w-6" />
                <span>No image selected</span>
              </div>
            )}
          </div>

          {/* Extracted Fields & Line Items */}
          <div className="lg:col-span-8">
            {isScanning && (
              <div className="flex h-full min-h-[200px] items-center justify-center rounded-md border border-slate-200 bg-slate-50/70 p-6 text-xs text-slate-600">
                <RefreshCw className="mr-2 h-4 w-4 animate-spin text-emerald-700" />
                <span>Extracting merchant, tax, total & line items with Gemini Vision...</span>
              </div>
            )}

            {draftReceipt && !isScanning && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-medium text-slate-500">
                      Merchant
                    </label>
                    <input
                      type="text"
                      value={draftReceipt.merchant}
                      onChange={(e) =>
                        setDraftReceipt({ ...draftReceipt, merchant: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">Date</label>
                    <input
                      type="date"
                      value={draftReceipt.date}
                      onChange={(e) =>
                        setDraftReceipt({ ...draftReceipt, date: e.target.value })
                      }
                      className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs text-slate-900 tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">
                      Total ($)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={draftReceipt.totalAmount}
                      onChange={(e) =>
                        setDraftReceipt({
                          ...draftReceipt,
                          totalAmount: Math.max(0, Number(e.target.value)),
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-200 px-2.5 py-1.5 font-mono text-xs font-semibold text-red-700 tabular-nums focus:border-emerald-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">
                      Category
                    </label>
                    <select
                      value={draftReceipt.category}
                      onChange={(e) =>
                        setDraftReceipt({
                          ...draftReceipt,
                          category: e.target.value as TransactionCategory,
                        })
                      }
                      className="mt-1 w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500">
                      Tax Extracted
                    </label>
                    <p className="mt-2 font-mono text-xs text-slate-700 tabular-nums">
                      {draftReceipt.taxAmount !== null
                        ? `$${draftReceipt.taxAmount.toFixed(2)}`
                        : 'Not listed'}
                    </p>
                  </div>
                  <div className="flex items-end justify-end gap-2">
                    {addedIds.has(draftReceipt.id) ? (
                      <div className="flex items-center gap-2 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>Synced to Ledger & RAG</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCommitReceipt}
                        className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add to Ledger & RAG Store</span>
                      </button>
                    )}
                  </div>
                </div>

                {draftReceipt.lineItems.length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium text-slate-500">
                          <th className="px-3 py-2">Line Item</th>
                          <th className="px-3 py-2 text-right">Qty</th>
                          <th className="px-3 py-2 text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {draftReceipt.lineItems.map((item, idx) => (
                          <tr key={idx}>
                            <td className="px-3 py-1.5 text-slate-800">{item.name}</td>
                            <td className="px-3 py-1.5 text-right font-mono text-slate-600 tabular-nums">
                              {item.quantity}
                            </td>
                            <td className="px-3 py-1.5 text-right font-mono font-medium text-slate-900 tabular-nums">
                              ${item.price.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {draftReceipt.notes && (
                  <p className="text-[11px] text-slate-500">OCR Note: {draftReceipt.notes}</p>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {scannedReceipts.length > 0 && (
        <div className="mt-4 border-t border-slate-100 pt-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>Indexed Scanned Receipts ({scannedReceipts.length})</span>
            <span className="text-[11px] font-normal text-slate-500">
              Queryable in RAG & Voice AI
            </span>
          </div>
          <div className="mt-2 divide-y divide-slate-100 rounded-md border border-slate-200">
            {scannedReceipts.map((rcpt) => (
              <div
                key={rcpt.id}
                className="flex flex-wrap items-center justify-between gap-3 px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-medium text-slate-900">{rcpt.merchant}</span>
                  <span className="ml-2 text-slate-500">
                    · {rcpt.date} · {rcpt.category} · {rcpt.lineItems.length} items
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-red-700 tabular-nums">
                    -${rcpt.totalAmount.toFixed(2)}
                  </span>
                  {onAskRagAboutReceipt && (
                    <button
                      type="button"
                      onClick={() => onAskRagAboutReceipt(rcpt)}
                      className="font-medium text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
                    >
                      Ask RAG
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
