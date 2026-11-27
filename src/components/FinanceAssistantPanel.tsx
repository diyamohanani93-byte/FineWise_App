import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  FileText,
  Mic,
  Plus,
  Send,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  FinWiseAnalysisResult,
  RagCitation,
  RagDocument,
  RawTransaction,
  ScannedReceipt,
} from '../shared/types';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  citations?: RagCitation[];
}

interface FinanceAssistantPanelProps {
  analysisContext: FinWiseAnalysisResult | null;
  transactions: RawTransaction[];
  scannedReceipts: ScannedReceipt[];
  ragDocuments: RagDocument[];
  onAddRagDocument: (doc: RagDocument) => void;
  onRemoveRagDocument: (id: string) => void;
  datasetMeta: {
    transactionCount: number;
    monthsCovered: string[];
    monthlyIncome: number;
    savingsGoal: number;
  };
  queuedPrompt?: { id: number; text: string } | null;
}

const STARTER_PROMPTS = [
  'Why did my spending spike in October and how can I fix it?',
  'Which recurring subscriptions should I cancel first based on the RAG playbook?',
  'What did my scanned receipts and recent transactions add up to?',
  'Walk me through every detail of the Goal Critic self-checking loop.',
];

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getBrowserSpeechRecognition(): (new () => BrowserSpeechRecognition) | null {
  const win = window as unknown as {
    SpeechRecognition?: new () => BrowserSpeechRecognition;
    webkitSpeechRecognition?: new () => BrowserSpeechRecognition;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function FinanceAssistantPanel({
  analysisContext,
  transactions,
  scannedReceipts,
  ragDocuments,
  onAddRagDocument,
  onRemoveRagDocument,
  datasetMeta,
  queuedPrompt,
}: FinanceAssistantPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: analysisContext
        ? `I'm your FinWise RAG & Voice Assistant with unrestricted access to your ${transactions.length} transactions, ${scannedReceipts.length} scanned receipt(s), ${ragDocuments.length} custom doc(s), and your Goal Critic verified budget ($${analysisContext.budgetPlan.projectedMonthlySavings.toFixed(2)}/mo projected savings). Ask anything by text or microphone.`
        : `I'm your FinWise RAG & Voice Assistant. Ask unlimited questions across your ${transactions.length} ledger rows, scanned receipts, uploaded documents, and finance playbooks by text or voice.`,
      timestamp: new Date().toISOString(),
    },
  ]);

  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState<boolean>(true);
  const [voiceEngine, setVoiceEngine] = useState<'gemini' | 'browser'>('gemini');
  const [voiceName, setVoiceName] = useState<string>('Kore');
  const [assistantError, setAssistantError] = useState<string | null>(null);
  const [expandedCitations, setExpandedCitations] = useState<Set<string>>(new Set());

  // Custom RAG document composer state
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [showDocForm, setShowDocForm] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const browserRecognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const docFileInputRef = useRef<HTMLInputElement | null>(null);
  const lastHandledPromptId = useRef<number | null>(null);

  const monthCount = useMemo(
    () => new Set(transactions.map((t) => t.date.slice(0, 7))).size,
    [transactions],
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (queuedPrompt && queuedPrompt.id !== lastHandledPromptId.current) {
      lastHandledPromptId.current = queuedPrompt.id;
      void sendMessage(queuedPrompt.text, false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedPrompt]);

  useEffect(() => {
    return () => {
      if (activeAudioRef.current) {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      if (browserRecognitionRef.current) {
        browserRecognitionRef.current.stop();
      }
    };
  }, []);

  const stopPlayback = () => {
    if (activeAudioRef.current) {
      activeAudioRef.current.pause();
      activeAudioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeakingMessageId(null);
  };

  const speakWithBrowserFallback = (messageId: string, text: string) => {
    if (!('speechSynthesis' in window)) {
      setSpeakingMessageId(null);
      setAssistantError('Speech playback is unavailable in this browser.');
      return;
    }
    window.speechSynthesis.cancel();
    const clean = text.replace(/[*_`#]/g, '').trim();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.rate = 1.02;
    utterance.onend = () => setSpeakingMessageId(null);
    utterance.onerror = () => setSpeakingMessageId(null);
    setSpeakingMessageId(messageId);
    window.speechSynthesis.speak(utterance);
  };

  const speakText = async (messageId: string, text: string) => {
    stopPlayback();
    setAssistantError(null);
    setSpeakingMessageId(messageId);

    if (voiceEngine === 'browser') {
      speakWithBrowserFallback(messageId, text);
      return;
    }

    try {
      const resp = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Voice playback failed.');
      }

      const audio = new Audio(`data:${data.mimeType};base64,${data.audioBase64}`);
      activeAudioRef.current = audio;
      audio.onended = () => {
        setSpeakingMessageId(null);
        activeAudioRef.current = null;
      };
      audio.onerror = () => {
        setSpeakingMessageId(null);
        activeAudioRef.current = null;
      };
      await audio.play();
    } catch {
      // Seamless free fallback to native browser speech synthesis so voice never blocks the user
      speakWithBrowserFallback(messageId, text);
    }
  };

  const sendMessage = async (rawText: string, fromVoice = false) => {
    const trimmed = rawText.trim();
    if (!trimmed || isSending) return;

    setAssistantError(null);
    const userMsg: ChatMessage = {
      id: `usr-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInputText('');
    setIsSending(true);

    try {
      const resp = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          transactions,
          analysisContext,
          scannedReceipts,
          customDocs: ragDocuments,
          datasetMeta,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Assistant failed to respond.');
      }

      const botMsg: ChatMessage = {
        id: `ast-${Date.now()}`,
        role: 'assistant',
        text: data.reply,
        timestamp: new Date().toISOString(),
        citations: Array.isArray(data.citations) ? data.citations : [],
      };
      setMessages((prev) => [...prev, botMsg]);

      if (autoSpeak || fromVoice) {
        void speakText(botMsg.id, botMsg.text);
      }
    } catch (err) {
      setAssistantError(err instanceof Error ? err.message : 'Chat request failed.');
    } finally {
      setIsSending(false);
    }
  };

  const startBrowserDictation = () => {
    const RecognitionCtor = getBrowserSpeechRecognition();
    if (!RecognitionCtor) {
      setAssistantError('Browser speech recognition is unavailable. Try Gemini Voice mode.');
      return;
    }
    try {
      stopPlayback();
      const recognition = new RecognitionCtor();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim() ?? '';
        setIsRecording(false);
        if (transcript) {
          void sendMessage(transcript, true);
        } else {
          setAssistantError('Could not detect speech. Please try speaking again.');
        }
      };
      recognition.onerror = () => {
        setIsRecording(false);
        setAssistantError('Microphone dictation interrupted. You can speak again or type below.');
      };
      recognition.onend = () => {
        setIsRecording(false);
        browserRecognitionRef.current = null;
      };
      browserRecognitionRef.current = recognition;
      recognition.start();
      setIsRecording(true);
    } catch {
      setIsRecording(false);
      setAssistantError('Unable to start browser voice recognition.');
    }
  };

  const toggleRecording = async () => {
    setAssistantError(null);

    if (isRecording) {
      if (browserRecognitionRef.current) {
        browserRecognitionRef.current.stop();
        browserRecognitionRef.current = null;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      setIsRecording(false);
      return;
    }

    if (voiceEngine === 'browser') {
      startBrowserDictation();
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      startBrowserDictation();
      return;
    }

    try {
      stopPlayback();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const preferredMime = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const mimeType = recorder.mimeType || 'audio/webm';
        const blob = new Blob(audioChunksRef.current, { type: mimeType });
        if (blob.size < 400) {
          setAssistantError('Recording was too short. Please try speaking again.');
          return;
        }

        setIsTranscribing(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const resultStr = String(reader.result ?? '');
              const commaIdx = resultStr.indexOf(',');
              resolve(commaIdx >= 0 ? resultStr.slice(commaIdx + 1) : resultStr);
            };
            reader.onerror = () => reject(new Error('Failed to encode audio recording.'));
            reader.readAsDataURL(blob);
          });

          const resp = await fetch('/api/voice/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64: base64, mimeType }),
          });
          const data = await resp.json();
          if (!resp.ok) {
            throw new Error(data.error || 'Transcription failed.');
          }
          if (!data.transcript) {
            throw new Error('Could not detect speech in recording.');
          }
          await sendMessage(data.transcript, true);
        } catch (err) {
          setAssistantError(
            `${err instanceof Error ? err.message : 'Unable to transcribe audio.'} Tip: switch Voice Mode to "Browser Free" for instant offline dictation.`,
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      startBrowserDictation();
    }
  };

  const toggleCitations = (msgId: string) => {
    setExpandedCitations((prev) => {
      const next = new Set(prev);
      if (next.has(msgId)) next.delete(msgId);
      else next.add(msgId);
      return next;
    });
  };

  const handleUploadRagFile = async (file: File) => {
    try {
      const content = await file.text();
      if (!content.trim()) return;
      onAddRagDocument({
        id: `doc-${Date.now().toString(36)}`,
        title: file.name,
        content: content.trim(),
        addedAt: new Date().toISOString(),
      });
    } catch {
      setAssistantError('Could not read uploaded document.');
    }
  };

  const handleSaveNoteDoc = () => {
    if (!docContent.trim()) return;
    onAddRagDocument({
      id: `doc-${Date.now().toString(36)}`,
      title: docTitle.trim() || 'Custom Financial Note',
      content: docContent.trim(),
      addedAt: new Date().toISOString(),
    });
    setDocTitle('');
    setDocContent('');
    setShowDocForm(false);
  };

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
      {/* Main RAG Chat & Voice Workspace */}
      <div className="flex h-[700px] flex-col rounded-lg border border-slate-200 bg-white xl:col-span-8">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              RAG Financial Chat & Voice Assistant
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Unrestricted hybrid RAG over {transactions.length} transactions · {scannedReceipts.length}{' '}
              receipt(s) · {ragDocuments.length} doc(s) · 5 playbook guides
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={voiceEngine}
              onChange={(e) => setVoiceEngine(e.target.value === 'browser' ? 'browser' : 'gemini')}
              aria-label="Voice mode"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
            >
              <option value="gemini">Voice: Gemini HD + Fallback</option>
              <option value="browser">Voice: Browser Free (Instant)</option>
            </select>

            {voiceEngine === 'gemini' && (
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                aria-label="Voice persona"
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 focus:border-emerald-600 focus:outline-none"
              >
                <option value="Kore">Kore</option>
                <option value="Zephyr">Zephyr</option>
                <option value="Puck">Puck</option>
                <option value="Charon">Charon</option>
              </select>
            )}

            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopPlayback();
                setAutoSpeak((v) => !v);
              }}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                autoSpeak
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {autoSpeak ? (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>Auto-Speak On</span>
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  <span>Auto-Speak Off</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Message Feed */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            const isSpeaking = speakingMessageId === msg.id;
            const citations = msg.citations ?? [];
            const isExpanded = expandedCitations.has(msg.id);

            return (
              <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-lg border px-4 py-3 text-sm leading-relaxed ${
                    isUser
                      ? 'border-emerald-700 bg-emerald-700 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-800'
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>

                  {!isUser && (
                    <div className="mt-2.5 border-t border-slate-200/80 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-4 text-[11px] text-slate-500">
                        <div className="flex items-center gap-3">
                          <span>FinWise RAG Assistant</span>
                          {citations.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleCitations(msg.id)}
                              className="inline-flex items-center gap-1 font-medium text-slate-700 hover:text-slate-900"
                            >
                              <BookOpen className="h-3 w-3 text-emerald-700" />
                              <span>Retrieved Sources ({citations.length})</span>
                              {isExpanded ? (
                                <ChevronUp className="h-3 w-3" />
                              ) : (
                                <ChevronDown className="h-3 w-3" />
                              )}
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            isSpeaking ? stopPlayback() : void speakText(msg.id, msg.text)
                          }
                          className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:text-emerald-800"
                        >
                          {isSpeaking ? (
                            <>
                              <Square className="h-3 w-3" />
                              <span>Stop Audio</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3" />
                              <span>Listen</span>
                            </>
                          )}
                        </button>
                      </div>

                      {isExpanded && citations.length > 0 && (
                        <div className="mt-2.5 space-y-2 border-t border-slate-200/70 pt-2 text-[11px]">
                          {citations.map((cit) => (
                            <div
                              key={cit.sourceId}
                              className="rounded border border-slate-200 bg-white px-2.5 py-2"
                            >
                              <div className="flex items-center justify-between gap-2 font-medium text-slate-900">
                                <span>{cit.sourceTitle}</span>
                                <span className="font-mono text-[10px] uppercase text-slate-500">
                                  {cit.sourceType}
                                </span>
                              </div>
                              <p className="mt-1 leading-relaxed text-slate-600">{cit.snippet}</p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {(isSending || isTranscribing) && (
            <div className="flex justify-start">
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
                {isTranscribing
                  ? 'Transcribing spoken question...'
                  : 'Retrieving RAG sources and generating response...'}
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Error Strip */}
        {assistantError && (
          <div className="mx-5 mb-3 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600" />
            <span>{assistantError}</span>
          </div>
        )}

        {/* Composer + Voice Trigger */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(inputText, false);
          }}
          className="border-t border-slate-200 px-5 py-3.5"
        >
          <div className="flex items-end gap-2.5">
            <button
              type="button"
              onClick={() => void toggleRecording()}
              disabled={isSending || isTranscribing}
              title={isRecording ? 'Stop recording' : 'Speak a question'}
              className={`inline-flex h-10 items-center gap-1.5 rounded-lg border px-3.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                isRecording
                  ? 'border-red-600 bg-red-600 text-white hover:bg-red-700'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              } disabled:opacity-60`}
            >
              {isRecording ? (
                <>
                  <Square className="h-3.5 w-3.5" />
                  <span>Stop Mic</span>
                </>
              ) : (
                <>
                  <Mic className="h-3.5 w-3.5" />
                  <span>Voice Ask</span>
                </>
              )}
            </button>

            <textarea
              rows={1}
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(inputText, false);
                }
              }}
              placeholder={
                isRecording
                  ? 'Listening to your question...'
                  : 'Ask anything freely across your ledger, receipts, docs & budget...'
              }
              disabled={isRecording || isTranscribing}
              className="min-h-10 max-h-28 flex-1 resize-y rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:outline-none disabled:bg-slate-50"
            />

            <button
              type="submit"
              disabled={!inputText.trim() || isSending || isRecording || isTranscribing}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-emerald-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Send</span>
            </button>
          </div>
        </form>
      </div>

      {/* Right RAG Knowledge Base & Quick Prompts Sidebar */}
      <div className="space-y-5 xl:col-span-4">
        {/* RAG Knowledge Store */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              RAG Knowledge Store
            </h3>
            <div className="flex items-center gap-2">
              <input
                ref={docFileInputRef}
                type="file"
                accept=".txt,.md,.csv,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleUploadRagFile(file);
                  e.currentTarget.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => docFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900"
              >
                <Upload className="h-3 w-3" />
                <span>File</span>
              </button>
              <span className="text-slate-300" aria-hidden="true">
                ·
              </span>
              <button
                type="button"
                onClick={() => setShowDocForm((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:text-emerald-800"
              >
                <Plus className="h-3 w-3" />
                <span>Add Note</span>
              </button>
            </div>
          </div>

          <dl className="mt-3 space-y-2 border-t border-slate-100 pt-3 text-xs">
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Ledger Transactions</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {transactions.length} rows ({monthCount} mo)
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Scanned Receipts</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {scannedReceipts.length}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Custom RAG Docs</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {ragDocuments.length}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Finance Playbook</dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">5 guides</dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-500">Multi-Agent Audit</dt>
              <dd className="font-mono font-medium text-emerald-700">
                {analysisContext ? 'Indexed' : 'Live raw mode'}
              </dd>
            </div>
          </dl>

          {showDocForm && (
            <div className="mt-3 space-y-2 border-t border-slate-100 pt-3">
              <input
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="Document title (e.g., Tax & Savings Policy)"
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <textarea
                rows={3}
                value={docContent}
                onChange={(e) => setDocContent(e.target.value)}
                placeholder="Paste any financial goal, lease rule, loan terms, or notes to query via RAG..."
                className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-xs text-slate-900 focus:border-emerald-600 focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDocForm(false)}
                  className="rounded border border-slate-200 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!docContent.trim()}
                  onClick={handleSaveNoteDoc}
                  className="rounded bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  Index into RAG
                </button>
              </div>
            </div>
          )}

          {ragDocuments.length > 0 && (
            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3">
              <p className="text-[11px] font-medium text-slate-500">Uploaded / Custom Docs</p>
              {ragDocuments.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-2 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                    <span className="truncate font-medium text-slate-800">{doc.title}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveRagDocument(doc.id)}
                    title="Remove document"
                    className="shrink-0 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Suggested Prompts */}
        <div className="rounded-lg border border-slate-200 bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-slate-900">
            Suggested RAG & Voice Prompts
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Ask unlimited follow-up questions with source citations.
          </p>
          <div className="mt-3 space-y-2">
            {STARTER_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isSending || isRecording}
                onClick={() => void sendMessage(prompt, false)}
                className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:border-emerald-600 hover:bg-emerald-50/40 hover:text-slate-900 disabled:opacity-50"
              >
                {prompt}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
