import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X as Xmark,
  Send as SendDiagonal,
  Volume2 as SoundHigh,
  VolumeX as SoundOff,
  CheckCircle2 as CheckCircle,
  AlertTriangle as WarningTriangle,
  ChevronRight as NavArrowRight,
  Mic as Microphone,
  Info as InfoCircle,
  Play,
  Trash2 as Trash,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react';
import { smsApi, formatSmsError } from '../../services/smsApi';
const emitDbUpdated = (detail = {}) => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('smartmart:db-updated', { detail }));
  }
};
import { useToast } from '../../contexts/ToastContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatINR } from '../../utils/formatters';
import { downloadSaleInvoicePdf } from '../../utils/exportUtils';
import { PickingModal } from './PickingModal';
import { SmsRichText, stripMarkdownForTts } from './SmsRichText';
import { generateSmsReportPdf } from './SmsReportPdfTemplate';

const LANG_LABELS = {
  en: 'EN',
  ta: 'தமிழ்',
  tanglish: 'Tanglish',
};

const QUICK_PROMPTS = [
  "Show today's sales",
  'Last 30 days profit percentage',
  'Low stock products',
  'Innaiku sales evlo?',
  'குறைந்த ஸ்டாக் காட்டு',
];

function speakText(text, lang, onEnd) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
    onEnd?.();
    return;
  }
  try {
    window.speechSynthesis.cancel();
    const utt = new SpeechSynthesisUtterance(text);
    const targetLang = lang === 'ta' ? 'ta-IN' : 'en-IN';
    utt.lang = targetLang;
    utt.rate = 0.98;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const prefix = lang === 'ta' ? 'ta' : 'en';
    const match =
      voices.find((v) => v.lang?.toLowerCase() === targetLang.toLowerCase()) ||
      voices.find((v) => v.lang?.toLowerCase().startsWith(prefix));
    if (match) utt.voice = match;
    utt.onend = () => onEnd?.();
    utt.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utt);
  } catch {
    onEnd?.();
  }
}

function ToolResultCard({ result, onNavigate }) {
  if (!result?.ok) {
    return (
      <div
        className="mt-2 rounded-lg border px-2.5 py-2 text-xs flex items-start gap-2"
        style={{ borderColor: 'var(--color-danger-solid)', color: 'var(--color-danger-solid)' }}
      >
        <WarningTriangle className="h-4 w-4 shrink-0 mt-0.5" />
        <span>{result?.error || 'Operation failed'}</span>
      </div>
    );
  }

  const { tool, data } = result;

  if (tool === 'search_products' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1.5">
        {data.items.length === 0 ? (
          <div className="text-xs opacity-75">No matching products found.</div>
        ) : (
          data.items.slice(0, 5).map((p) => (
            <div
              key={p.id}
              className="rounded-lg border p-2 text-xs flex items-center justify-between gap-2"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
            >
              <div className="min-w-0">
                <div className="font-semibold truncate">{p.name}</div>
                <div className="opacity-75">
                  Stock: {p.availableStock} • {formatINR(p.sellingPrice)}
                  {p.rack ? ` • Rack ${p.rack}${p.rackNo ? `-${p.rackNo}` : ''}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(`/products/${p.id}`)}
                className="shrink-0 p-1 rounded hover:bg-[var(--color-surface-hover)] cursor-pointer"
                title="Open product"
              >
                <NavArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    );
  }

  if (tool === 'get_sales_and_profit_analytics' && data) {
    return (
      <div
        className="mt-2 rounded-lg border p-2.5 text-xs grid grid-cols-2 gap-2"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
      >
        <div>
          <div className="opacity-70">Gross Sales ({data.days}d)</div>
          <div className="font-semibold font-mono-num">{formatINR(data.totalGrossSales)}</div>
        </div>
        <div>
          <div className="opacity-70">Profit %</div>
          <div className="font-semibold font-mono-num">{data.profitPercentage}%</div>
        </div>
        <div>
          <div className="opacity-70">Gross Profit</div>
          <div className="font-semibold font-mono-num">{formatINR(data.grossProfit)}</div>
        </div>
        <div>
          <div className="opacity-70">Invoices</div>
          <div className="font-semibold font-mono-num">{data.invoiceCount}</div>
        </div>
      </div>
    );
  }

  if (tool === 'get_low_stock_products' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Low-stock items: {data.count}</div>
        {data.items.slice(0, 5).map((item) => (
          <div
            key={item.productId}
            className="rounded border px-2 py-1 text-xs flex justify-between"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            <span className="truncate">{item.name}</span>
            <span className="font-mono-num shrink-0 ml-2">
              {item.availableStock} / min {item.minStockLevel}
            </span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_pending_online_orders' && Array.isArray(data?.orders)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Pending online orders: {data.count}</div>
        {data.orders.slice(0, 4).map((o) => (
          <div
            key={o.id}
            className="rounded border px-2 py-1 text-xs flex justify-between"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            <span>{o.orderNumber} ({o.status})</span>
            <span className="font-mono-num">{formatINR(o.totalAmount)}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_customer_credit' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1">
        {data.items.length === 0 ? (
          <div className="text-xs opacity-75">No matching customers found.</div>
        ) : (
          data.items.slice(0, 4).map((c) => (
            <div
              key={c.id}
              className="rounded border px-2 py-1.5 text-xs flex justify-between"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
            >
              <span>{c.fullName} ({c.phone})</span>
              <span className="font-mono-num">
                Due: {formatINR(c.creditBalance)} / {formatINR(c.creditLimit)}
              </span>
            </div>
          ))
        )}
      </div>
    );
  }

  if (tool === 'get_supplier_pipeline_summary' && data) {
    const c = data.counts || {};
    return (
      <div
        className="mt-2 rounded-lg border p-2 text-xs space-y-2"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
      >
        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded border px-2 py-1" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-[10px] opacity-70">To Order</div>
            <div className="font-bold font-mono-num">{c.TO_ORDER ?? 0}</div>
          </div>
          <div className="rounded border px-2 py-1" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-[10px] opacity-70">Delivery in Progress</div>
            <div className="font-bold font-mono-num">{c.DELIVERY_IN_PROGRESS ?? 0}</div>
          </div>
          <div className="rounded border px-2 py-1" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-[10px] opacity-70">Received</div>
            <div className="font-bold font-mono-num">{c.RECEIVED ?? 0}</div>
          </div>
          <div className="rounded border px-2 py-1" style={{ borderColor: 'var(--color-border)' }}>
            <div className="text-[10px] opacity-70">Verified</div>
            <div className="font-bold font-mono-num">{c.VERIFIED ?? 0}</div>
          </div>
        </div>
        {Array.isArray(data.orders) && data.orders.length > 0 && (
          <div className="space-y-1 max-h-28 overflow-y-auto">
            {data.orders.slice(0, 5).map((po) => (
              <div key={po.id} className="flex justify-between text-[11px]">
                <span className="truncate">{po.poNumber} · {po.supplierName}</span>
                <span className="font-mono-num shrink-0 ml-2">{po.trackingStatus}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (tool === 'get_expenses_summary' && data) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">
          Expenses ({data.count}): <span className="font-mono-num">{formatINR(data.totalAmount)}</span>
        </div>
        {(data.items || []).slice(0, 5).map((e) => (
          <div
            key={e.id}
            className="rounded border px-2 py-1 text-xs flex justify-between"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            <span className="truncate">{e.title} ({e.category})</span>
            <span className="font-mono-num shrink-0 ml-2">{formatINR(e.amount)}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_expiry_alerts' && data) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">
          Expired: {data.expiredCount} · Expiring in {data.days}d: {data.expiringSoonCount}
        </div>
        {(data.items || []).slice(0, 5).map((it) => (
          <div
            key={it.id}
            className="rounded border px-2 py-1 text-xs flex justify-between"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            <span className="truncate">{it.name}</span>
            <span className="font-mono-num shrink-0 ml-2">{it.status} ({it.expiryDate})</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_sales_invoices' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Invoices ({data.count}): {formatINR(data.totalAmount)}</div>
        {data.items.slice(0, 5).map((inv) => (
          <div
            key={inv.id}
            className="rounded border px-2 py-1 text-xs flex justify-between"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            <span>{inv.invoiceNumber} · {inv.customerName || 'Walk-in'}</span>
            <span className="font-mono-num">{formatINR(inv.grandTotal || inv.totalAmount)}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_notifications' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Unread notifications: {data.unreadCount}</div>
        {data.items.slice(0, 4).map((n) => (
          <div
            key={n.id}
            className="rounded border px-2 py-1 text-xs"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
          >
            {n.title || n.message}
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_store_settings' && data) {
    return (
      <div
        className="mt-2 rounded border p-2 text-xs space-y-0.5"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
      >
        <div className="font-semibold">{data.storeName}</div>
        <div>GSTIN: {data.gstin || '—'} · Prefix: {data.invoicePrefix}</div>
        <div>Low Stock Threshold: {data.lowStockThreshold} · Expiry Alert: {data.expiryAlertDays}d</div>
      </div>
    );
  }

  if (tool === 'get_dashboard_overview' && data) {
    return (
      <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
        <div className="rounded border p-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <div className="text-[10px] opacity-70">Today's Sales</div>
          <div className="font-bold font-mono-num">{formatINR(data.todaySales)} ({data.todayInvoices})</div>
        </div>
        <div className="rounded border p-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <div className="text-[10px] opacity-70">Low Stock / Expiry</div>
          <div className="font-bold font-mono-num">{data.lowStockCount} / {data.expiryAlertCount}</div>
        </div>
        <div className="rounded border p-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <div className="text-[10px] opacity-70">Pending Orders</div>
          <div className="font-bold font-mono-num">{data.pendingOrdersCount}</div>
        </div>
        <div className="rounded border p-2" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
          <div className="text-[10px] opacity-70">Unread Alerts</div>
          <div className="font-bold font-mono-num">{data.unreadNotifications}</div>
        </div>
      </div>
    );
  }

  if (tool === 'get_quotations' && Array.isArray(data?.items)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Quotations ({data.count})</div>
        {data.items.slice(0, 5).map((qt) => (
          <div key={qt.id} className="rounded border px-2 py-1 text-xs flex justify-between" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span>{qt.quotationNumber} · {qt.customerName || 'Walk-in'}</span>
            <span className="font-mono-num">{formatINR(qt.totalAmount)}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_employees_summary' && Array.isArray(data?.employees)) {
    return (
      <div className="mt-2 space-y-1">
        <div className="text-xs font-medium">Employees: {data.employeeCount} · Today Attendance: {data.todayAttendanceCount}</div>
        {data.employees.slice(0, 5).map((e) => (
          <div key={e.id} className="rounded border px-2 py-1 text-xs flex justify-between" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
            <span>{e.fullName}</span>
            <span className="opacity-75">{e.designation || e.roleName || 'Staff'}</span>
          </div>
        ))}
      </div>
    );
  }

  if (tool === 'get_categories_and_brands' && data) {
    return (
      <div className="mt-2 rounded border p-2 text-xs" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
        Categories: {data.categories?.length || 0} · Brands: {data.brands?.length || 0} · Units: {data.units?.length || 0}
      </div>
    );
  }

  if (tool === 'get_profit_improvement_insights' && data) {
    return (
      <div className="mt-2 rounded-lg border p-2.5 text-xs space-y-1.5" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
        <div className="flex justify-between font-semibold">
          <span>Margin: {data.marginPct}%</span>
          <span className="font-mono-num">Net Profit: {formatINR(data.netProfit)}</span>
        </div>
        <div className="text-[11px] opacity-80">
          Top Expense: {data.topExpenseCategory} · Low Stock: {data.lowStockCount} · Expiry Risk: {data.expiryRiskCount}
        </div>
      </div>
    );
  }

  if (tool === 'prepare_bill' && data && !data.canConfirm) {
    return (
      <div
        className="mt-2 rounded-lg border p-2 text-xs space-y-1"
        style={{ borderColor: 'var(--color-danger-solid)', backgroundColor: 'var(--color-surface)' }}
      >
        <div className="font-semibold">Could not prepare bill</div>
        {Array.isArray(data.stockWarnings) && data.stockWarnings.length > 0 ? (
          data.stockWarnings.map((w, i) => (
            <div key={i} style={{ color: 'var(--color-danger-solid)' }}>
              • {w}
            </div>
          ))
        ) : (
          <div className="opacity-75">No billable items were resolved. Please specify product names and quantities.</div>
        )}
      </div>
    );
  }

  return null;
}

export function SmsAssistant() {
  const navigate = useNavigate();
  const toast = useToast();
  const { setTheme, toggle: toggleTheme } = useTheme();
  const { setLang } = useLanguage();

  const [open, setOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [confirmingId, setConfirmingId] = useState(null);
  const [language, setLanguage] = useState('en');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [aiStatus, setAiStatus] = useState(null);
  const [showInfo, setShowInfo] = useState(false);
  const [liveBanner, setLiveBanner] = useState(null);
  const [pickingTarget, setPickingTarget] = useState(null);
  const [recordedAudios, setRecordedAudios] = useState([]);
  const mediaRecorderRef = useRef(null);
  const speechRecRef = useRef(null);
  const isRecordingRef = useRef(false);
  const liveTranscriptRef = useRef('');
  const audioChunksRef = useRef([]);
  const activeAudioRef = useRef(null);
  const abortControllerRef = useRef(null);
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Hello! I am SMS, your Sree Murugan Stores ERP companion. Ask me in English, தமிழ், or Tanglish.',
      language: 'en',
      steps: [],
      toolResults: [],
    },
  ]);

  const scrollRef = useRef(null);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  useEffect(() => {
    if (!open || aiStatus !== null) return;
    smsApi
      .getStatus()
      .then((res) => setAiStatus(res.data?.data || { aiReachable: false }))
      .catch(() => setAiStatus({ aiReachable: false }));
  }, [open, aiStatus]);

  const stopAiProcess = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setSending(false);
    setIsTranscribing(false);
  };

  const stopSpeaking = () => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const playReplyAudio = async (text, lang) => {
    const cleanText = stripMarkdownForTts(text);
    if (!cleanText) return;
    stopSpeaking();
    setIsSpeaking(true);
    try {
      const resp = await smsApi.synthesize(cleanText, lang === 'ta' ? 'ta' : 'en');
      const blob = resp.data;
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      audio.onended = () => {
        URL.revokeObjectURL(url);
        activeAudioRef.current = null;
        setIsSpeaking(false);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        activeAudioRef.current = null;
        speakText(text, lang, () => setIsSpeaking(false));
      };
      await audio.play();
    } catch {
      // Fallback to browser Web Speech API when local Piper/Indic-TTS model is not provisioned
      speakText(text, lang, () => setIsSpeaking(false));
    }
  };

  const toggleRecording = async () => {
    if (isRecording) {
      isRecordingRef.current = false;
      try {
        speechRecRef.current?.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
      return;
    }

    if (!navigator?.mediaDevices?.getUserMedia) {
      toast.error('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      liveTranscriptRef.current = '';
      isRecordingRef.current = true;

      // Run browser SpeechRecognition alongside MediaRecorder (when server STT is unavailable)
      // without ever auto-stopping the MediaRecorder.
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (SR) {
        const startSR = () => {
          if (!isRecordingRef.current) return;
          try {
            const rec = new SR();
            speechRecRef.current = rec;
            rec.lang = language === 'ta' ? 'ta-IN' : 'en-IN';
            rec.continuous = true;
            rec.interimResults = true;
            let finalText = '';
            rec.onresult = (event) => {
              let interim = '';
              for (let i = event.resultIndex; i < event.results.length; i++) {
                const t = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                  finalText = `${finalText} ${t}`.trim();
                } else {
                  interim = `${interim} ${t}`.trim();
                }
              }
              liveTranscriptRef.current = `${finalText} ${interim}`.trim();
            };
            rec.onend = () => {
              if (isRecordingRef.current) {
                startSR();
              }
            };
            rec.onerror = () => {
              // Keep MediaRecorder running even if SpeechRecognition errors
            };
            rec.start();
          } catch {
            // ignore
          }
        };
        startSR();
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        isRecordingRef.current = false;
        try {
          speechRecRef.current?.stop();
        } catch {
          // ignore
        }
        speechRecRef.current = null;
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size === 0) {
          setIsRecording(false);
          return;
        }
        const url = URL.createObjectURL(blob);
        const captured = liveTranscriptRef.current.trim();
        setRecordedAudios((prev) => [...prev, { id: Date.now(), url, blob, transcript: captured }]);
        setIsRecording(false);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      isRecordingRef.current = false;
      toast.error(err?.message || 'Microphone permission denied.');
    }
  };

  // Play or replay a recorded audio (do NOT revoke URL on end so user can replay it)
  const playRecordedAudio = (url) => {
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      } catch {
        // ignore
      }
    }
    try {
      const audio = new Audio(url);
      activeAudioRef.current = audio;
      audio.onended = () => {
        activeAudioRef.current = null;
        setIsSpeaking(false);
      };
      audio.onerror = () => {
        activeAudioRef.current = null;
        setIsSpeaking(false);
      };
      audio.play();
      setIsSpeaking(true);
    } catch {
      setIsSpeaking(false);
    }
  };

  // Remove a recorded audio from the list
  const removeRecordedAudio = (id) => {
    const target = recordedAudios.find((a) => a.id === id);
    if (activeAudioRef.current) {
      try {
        activeAudioRef.current.pause();
        activeAudioRef.current = null;
      } catch {
        // ignore
      }
    }
    if (target?.url) {
      try {
        URL.revokeObjectURL(target.url);
      } catch {
        // ignore
      }
    }
    setRecordedAudios((prev) => prev.filter((item) => item.id !== id));
  };

  // Send a recorded audio (transcribe via Faster-Whisper if available, else use captured transcript)
  const sendRecordedAudio = async (id) => {
    const item = recordedAudios.find((a) => a.id === id);
    if (!item) return;

    if (!aiStatus?.stt_available) {
      if (item.transcript) {
        removeRecordedAudio(id);
        await handleSend(item.transcript);
      } else {
        toast.error('No speech was detected in this recording. Please try speaking again or type your message.');
      }
      return;
    }

    setIsTranscribing(true);
    try {
      const res = await smsApi.transcribe(item.blob, language === 'ta' ? 'ta' : undefined);
      const data = res.data?.data || {};
      if (data.text) {
        if (data.language) setLanguage(data.language);
        removeRecordedAudio(id);
        await handleSend(data.text);
      } else if (item.transcript) {
        removeRecordedAudio(id);
        await handleSend(item.transcript);
      } else {
        toast.error('Could not recognize speech. Please try again.');
      }
    } catch (err) {
      if (item.transcript) {
        removeRecordedAudio(id);
        await handleSend(item.transcript);
      } else {
        toast.error(formatSmsError(err));
      }
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleSend = async (overrideText) => {
    const text = String(overrideText ?? input).trim();
    if (!text || sending) return;

    if (!overrideText) setInput('');
    const userMsg = { id: `u_${Date.now()}`, role: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    setSending(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      setLiveBanner('Understanding request & checking ERP...');
      const historyPayload = messages
        .filter((m) => m.id !== 'welcome' && !m.isError && m.text)
        .slice(-4)
        .map((m) => ({ role: m.role, content: m.text }));
      const res = await smsApi.chat(text, historyPayload, { signal: controller.signal });
      const data = res.data?.data || {};
      const lang = data.language || 'en';
      setLanguage(lang);

      const timeline = Array.isArray(data.actionTimeline) && data.actionTimeline.length > 0
        ? data.actionTimeline
        : (data.steps || []).map((s) => ({ type: 'step', label: s }));

      const msgId = `a_${Date.now()}`;
      const initialSteps = timeline.map((item, idx) => ({
        ...item,
        status: idx === 0 ? 'running' : 'pending',
      }));

      setMessages((prev) => [
        ...prev,
        {
          id: msgId,
          role: 'assistant',
          text: timeline.length > 0 ? 'Working on your request...' : (data.reply || 'Done.'),
          language: lang,
          liveTimeline: initialSteps,
          toolResults: timeline.length > 0 ? [] : (data.toolResults || []),
          pendingConfirmation: timeline.length > 0 ? null : (data.pendingConfirmation || null),
          confirmed: false,
        },
      ]);

      // Astra-style step-by-step live execution & visible navigation
      for (let i = 0; i < timeline.length; i++) {
        if (controller.signal.aborted) break;
        const step = timeline[i];
        setLiveBanner(step.label);

        setMessages((prev) =>
          prev.map((m) =>
            m.id === msgId
              ? {
                  ...m,
                  liveTimeline: timeline.map((t, idx) => ({
                    ...t,
                    status: idx < i ? 'done' : idx === i ? 'running' : 'pending',
                  })),
                }
              : m
          )
        );

        if (step.type === 'navigate' && step.route) {
          navigate(step.route);
          if (step.route === '/billing') {
            await new Promise((r) => setTimeout(r, 220));
            window.dispatchEvent(new CustomEvent('sms:ui-action', { detail: { type: 'POS_RESET_FOR_SMS' } }));
          }
        } else if (step.type === 'ui_theme') {
          if (step.theme === 'dark' || step.theme === 'light') {
            setTheme(step.theme);
          } else {
            toggleTheme();
          }
        } else if (step.type === 'ui_language') {
          setLang(step.language === 'ta' ? 'ta' : 'en');
        }

        await new Promise((r) => setTimeout(r, 180));
      }

      // If prepare_bill succeeded, visually replay searching & adding each item in PosPage
      const billTool = (data.toolResults || []).find((tr) => tr.ok && tr.tool === 'prepare_bill' && tr.data?.canConfirm);
      if (billTool && !controller.signal.aborted) {
        const billItems = billTool.data.items || [];
        for (const item of billItems) {
          if (controller.signal.aborted) break;
          setLiveBanner(`Searching "${item.name}" in POS...`);
          window.dispatchEvent(new CustomEvent('sms:ui-action', { detail: { type: 'POS_SEARCH', query: item.name } }));
          await new Promise((r) => setTimeout(r, 220));
          if (controller.signal.aborted) break;
          setLiveBanner(`Adding ${item.name} × ${item.quantity} to POS cart...`);
          window.dispatchEvent(
            new CustomEvent('sms:ui-action', {
              detail: { type: 'POS_ADD_ITEM', productId: item.productId, name: item.name, quantity: item.quantity },
            })
          );
          await new Promise((r) => setTimeout(r, 200));
        }
        if (!controller.signal.aborted) {
          window.dispatchEvent(
            new CustomEvent('sms:ui-action', {
              detail: { type: 'POS_SET_PAYMENT', paymentMethod: billTool.data.paymentMethod || 'CASH' },
            })
          );
          window.dispatchEvent(new CustomEvent('sms:ui-action', { detail: { type: 'POS_SEARCH', query: '' } }));
        }
      }

      if (!controller.signal.aborted && data.navigateTo && !timeline.some((s) => s.route === data.navigateTo)) {
        navigate(data.navigateTo);
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                text: data.reply || 'Done.',
                liveTimeline: timeline.map((t) => ({
                  ...t,
                  status: t.type === 'error' ? 'error' : 'done',
                })),
                toolResults: data.toolResults || [],
                pendingConfirmation: data.pendingConfirmation || null,
                pdfReport: data.pdfReport || null,
                codeReferences: data.codeReferences || [],
              }
            : m
        )
      );

      if (autoSpeak && data.reply) {
        playReplyAudio(data.reply, lang);
      }
    } catch (err) {
      if (err?.code === 'ERR_CANCELED' || err?.name === 'CanceledError' || err?.name === 'AbortError') {
        setMessages((prev) => [
          ...prev,
          { id: `s_${Date.now()}`, role: 'assistant', text: 'Stopped.', language },
        ]);
      } else {
        const msg = formatSmsError(err);
        toast.error(msg);
        setMessages((prev) => [
          ...prev,
          { id: `e_${Date.now()}`, role: 'assistant', text: `Error: ${msg}`, isError: true },
        ]);
      }
    } finally {
      abortControllerRef.current = null;
      setLiveBanner(null);
      setSending(false);
    }
  };

  const handleConfirm = async (msgId, confirmation) => {
    if (!confirmation || confirmingId) return;
    setConfirmingId(confirmation.previewId);
    try {
      const res = await smsApi.confirm(confirmation.previewId, confirmation.idempotencyKey);
      const result = res.data?.data || {};
      emitDbUpdated({ source: 'sms', actionType: result.actionType });
      toast.success('Operation completed and verified.');

      let summaryText = 'Operation completed successfully.';
      if (result.actionType === 'finalize_bill') {
        const stockNote = Array.isArray(result.remainingStocks) && result.remainingStocks.length > 0
          ? ` Stock updated: ${result.remainingStocks.map((s) => `${s.name} (${s.remainingStock} left)`).join(', ')}.`
          : '';
        summaryText = `Bill ${result.invoiceNumber} created for ${formatINR(result.totalAmount)}.${stockNote}`;
        window.dispatchEvent(new CustomEvent('sms:ui-action', { detail: { type: 'POS_BILL_COMPLETED', invoiceNumber: result.invoiceNumber } }));
      } else if (result.actionType === 'create_purchase_orders') {
        summaryText = `Created ${result.createdOrders?.length || 0} purchase order(s).`;
      } else if (result.actionType === 'adjust_inventory_stock') {
        summaryText = `Updated ${result.productName}: ${result.previousStock} -> ${result.newStock}.`;
      } else if (result.actionType === 'update_online_order_status') {
        summaryText = `Order ${result.orderNumber} updated: ${result.previousStatus} -> ${result.newStatus}.`;
      } else if (result.actionType === 'record_expense') {
        summaryText = `Expense "${result.title}" (${result.category}) recorded for ${formatINR(result.amount)}.`;
      } else if (result.actionType === 'update_purchase_order_tracking') {
        summaryText = `PO ${result.poNumber} moved: ${result.previousStatus} -> ${result.newStatus}.`;
      } else if (result.actionType === 'delete_purchase_order') {
        summaryText = `Purchase Order ${result.poNumber} deleted.`;
      } else if (result.actionType === 'record_supplier_payment') {
        summaryText = `Recorded ${formatINR(result.paidAmount)} payment to ${result.supplierName}. Remaining balance: ${formatINR(result.remainingBalance)}.`;
      } else if (result.actionType === 'create_product') {
        summaryText = `Created product ${result.name} (${result.sku}) at ${formatINR(result.sellingPrice)}.`;
      } else if (result.actionType === 'update_product_details') {
        summaryText = `Updated ${result.productName} (Price: ${formatINR(result.sellingPrice)}, Rack: ${result.rack || '—'}).`;
      } else if (result.actionType === 'record_customer_credit_payment') {
        summaryText = `Recorded ${formatINR(result.paidAmount)} credit repayment from ${result.fullName}. Balance: ${formatINR(result.remainingBalance)}.`;
      } else if (result.actionType === 'adjust_customer_loyalty_points') {
        summaryText = `Updated loyalty points for ${result.fullName}: ${result.delta > 0 ? '+' : ''}${result.delta} (Total: ${result.newPoints} pts).`;
      } else if (result.actionType === 'create_customer') {
        summaryText = `Registered customer ${result.fullName} (${result.customerCode}).`;
      } else if (result.actionType === 'create_quotation') {
        summaryText = `Created quotation ${result.quotationNumber} for ${formatINR(result.totalAmount)}.`;
      } else if (result.actionType === 'create_supplier') {
        summaryText = `Added supplier ${result.businessName} (${result.supplierCode}).`;
      } else if (result.actionType === 'clear_verified_purchase_orders') {
        summaryText = `Cleared ${result.clearedCount} verified PO(s) from the Kanban board.`;
      } else if (result.actionType === 'create_category') {
        summaryText = `Created category "${result.name}".`;
      } else if (result.actionType === 'mark_employee_attendance') {
        summaryText = `Marked ${result.fullName} as ${result.status} for ${result.date}.`;
      }

      setMessages((prev) =>
        prev
          .map((m) => (m.id === msgId ? { ...m, confirmed: true, pendingConfirmation: null } : m))
          .concat({
            id: `c_${Date.now()}`,
            role: 'assistant',
            text: summaryText,
            language,
            steps: ['Verified in Supabase'],
            pickingInvoiceNumber: result.actionType === 'finalize_bill' ? result.invoiceNumber : null,
            createdSale: result.actionType === 'finalize_bill'
              ? { saleId: result.saleId, invoiceNumber: result.invoiceNumber }
              : null,
          })
      );
    } catch (err) {
      toast.error(formatSmsError(err));
    } finally {
      setConfirmingId(null);
    }
  };

  const handleCancelConfirmation = (msgId) => {
    setMessages((prev) =>
      prev
        .map((m) => (m.id === msgId ? { ...m, pendingConfirmation: null } : m))
        .concat({ id: `x_${Date.now()}`, role: 'assistant', text: 'Cancelled. No changes were made.', language })
    );
  };

  return (
    <>
      {/* Live Astra-style Top Action HUD */}
      {liveBanner && (
        <div
          className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-full border px-4 py-1.5 shadow-lg text-xs font-semibold flex items-center gap-2"
          style={{
            backgroundColor: 'var(--color-active-bg)',
            color: 'var(--color-active-fg)',
            borderColor: 'var(--color-border-strong)',
          }}
        >
          <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
          <span>SMS Agent: {liveBanner}</span>
        </div>
      )}

      {/* Floating Toggle Button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="fixed bottom-20 lg:bottom-6 right-4 sm:right-5 z-40 flex items-center gap-2 rounded-full px-4 py-3 shadow-lg font-semibold text-sm transition-transform hover:scale-105 cursor-pointer"
        style={{ backgroundColor: 'var(--color-active-bg)', color: 'var(--color-active-fg)' }}
        aria-label="Toggle SMS AI Assistant"
      >
        <img src="/sms-hand.webp" alt="SMS" className="h-5 w-5 object-contain" />
        <span>SMS AI</span>
      </button>

      {/* Expandable Assistant Panel */}
      {open && (
        <div
          className={`fixed z-50 rounded-2xl border shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
            expanded
              ? 'inset-2 sm:inset-auto sm:bottom-4 sm:right-4 sm:w-[680px] sm:h-[85dvh] sm:max-h-[85dvh]'
              : 'inset-x-2 bottom-2 top-16 sm:inset-x-auto sm:top-auto sm:bottom-20 sm:right-4 sm:w-[420px] sm:h-[560px] sm:max-h-[80dvh]'
          }`}
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-border-strong)',
            color: 'var(--color-ink)',
          }}
        >
          {/* Header */}
          <div
            className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <img src="/sms-hand.webp" alt="SMS" className="h-5 w-5 shrink-0 object-contain" />
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight truncate">SMS — ERP Companion</div>
                <div className="text-[10px] opacity-75 flex items-center gap-1.5">
                  <span>{aiStatus?.aiReachable ? 'Local AI Online' : 'Fallback Mode'}</span>
                  <span>•</span>
                  <span>{LANG_LABELS[language] || 'EN'}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {isSpeaking ? (
                <button
                  type="button"
                  onClick={stopSpeaking}
                  className="px-2 py-1 rounded text-[11px] font-medium border cursor-pointer"
                  style={{ borderColor: 'var(--color-border)' }}
                >
                  Stop
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setShowInfo((v) => !v);
                  smsApi
                    .getStatus()
                    .then((res) => setAiStatus(res.data?.data || { aiReachable: false }))
                    .catch(() => setAiStatus({ aiReachable: false }));
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-hover)] cursor-pointer"
                title="View AI Model & Credits Info"
                aria-label="AI Model Info"
              >
                <InfoCircle className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setAutoSpeak((s) => !s)}
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-hover)] cursor-pointer"
                title={autoSpeak ? 'Mute voice replies' : 'Enable voice replies'}
              >
                {autoSpeak ? <SoundHigh className="h-4 w-4" /> : <SoundOff className="h-4 w-4 opacity-60" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMessages((prev) => prev.slice(0, 1));
                  setLiveBanner(null);
                }}
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-hover)] cursor-pointer"
                title="New Chat"
                aria-label="New Chat"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setExpanded((e) => !e)}
                className="hidden sm:inline-flex p-1.5 rounded-lg hover:bg-[var(--color-surface-hover)] cursor-pointer"
                title={expanded ? 'Compact view' : 'Expand view'}
                aria-label="Toggle expand"
              >
                {expanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[var(--color-surface-hover)] cursor-pointer"
                aria-label="Close SMS assistant"
              >
                <Xmark className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Simple Model & Credits Info Section */}
          {showInfo && (
            <div
              className="px-4 py-3 border-b text-xs space-y-2 shrink-0"
              style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
            >
              <div className="flex items-center justify-between font-bold">
                <span>SMS AI — Model & Credits</span>
                <button
                  type="button"
                  onClick={() => setShowInfo(false)}
                  className="text-[11px] underline opacity-75 cursor-pointer"
                >
                  Hide
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border p-2" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="text-[10px] opacity-70">AI Model</div>
                  <div className="font-semibold truncate">
                    {aiStatus?.ollama?.configured_model || 'qwen2.5:1.5b-instruct'}
                  </div>
                  <div className="text-[10px] opacity-75">
                    {aiStatus?.ollama?.reachable
                      ? `Online (${aiStatus?.ollama?.backend || 'local'})`
                      : 'Offline'}
                  </div>
                </div>
                <div className="rounded-lg border p-2" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="text-[10px] opacity-70">API Credits & Cost</div>
                  <div className="font-semibold">₹0 / Unlimited</div>
                  <div className="text-[10px] opacity-75">100% Local Open-Source</div>
                </div>
                <div className="rounded-lg border p-2" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="text-[10px] opacity-70">ERP Codebase Index</div>
                  <div className="font-semibold">
                    {aiStatus?.index?.indexed_files ?? 0} files ({aiStatus?.index?.total_chunks ?? 0} chunks)
                  </div>
                </div>
                <div className="rounded-lg border p-2" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="text-[10px] opacity-70">Voice (EN / தமிழ்)</div>
                  <div className="font-semibold">Local + Browser Fallback</div>
                </div>
              </div>
            </div>
          )}

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className="max-w-[92%] sm:max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed border"
                  style={
                    m.role === 'user'
                      ? {
                          backgroundColor: 'var(--color-active-bg)',
                          color: 'var(--color-active-fg)',
                          borderColor: 'transparent',
                        }
                      : {
                          backgroundColor: 'var(--color-surface-subtle)',
                          color: m.isError ? 'var(--color-danger-solid)' : 'var(--color-ink)',
                          borderColor: 'var(--color-border)',
                        }
                  }
                >
                  {Array.isArray(m.liveTimeline) && m.liveTimeline.length > 0 && (
                    <div
                      className="mb-2 rounded-lg border p-2 space-y-1 text-[11px]"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                    >
                      <div className="text-[10px] font-bold uppercase tracking-wider opacity-70">
                        Live Actions
                      </div>
                      {m.liveTimeline.map((s, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          {s.status === 'running' ? (
                            <span className="inline-block h-2.5 w-2.5 rounded-full animate-ping" style={{ backgroundColor: 'var(--color-active-bg)' }} />
                          ) : s.status === 'error' ? (
                            <WarningTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-danger-solid)' }} />
                          ) : (
                            <CheckCircle className="h-3.5 w-3.5 shrink-0 opacity-85" />
                          )}
                          <span className={s.status === 'pending' ? 'opacity-45' : ''}>{s.label}</span>
                        </div>
                      ))}
                    </div>
                  )}
                  {Array.isArray(m.steps) && m.steps.length > 0 && (
                    <div className="mb-1.5 space-y-0.5 text-[10px] opacity-75">
                      {m.steps.map((s, idx) => (
                        <div key={idx} className="flex items-center gap-1">
                          <CheckCircle className="h-3 w-3 shrink-0" />
                          <span>{s}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  <SmsRichText text={m.text} isUser={m.role === 'user'} />

                  {m.id === 'welcome' && messages.length === 1 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {[
                        '📊 Store summary',
                        '💡 How to increase overall profit?',
                        '📦 Show low stock products',
                        '🌙 Switch to dark mode',
                        '🧾 Create a bill of 2 Tata Salt',
                      ].map((chip) => (
                        <button
                          key={chip}
                          type="button"
                          onClick={() => handleSend(chip.replace(/^[^\w]+/, ''))}
                          className="rounded-full border px-2.5 py-1 text-[11px] font-medium cursor-pointer hover:opacity-80"
                          style={{ borderColor: 'var(--color-border-strong)', backgroundColor: 'var(--color-surface)' }}
                        >
                          {chip}
                        </button>
                      ))}
                    </div>
                  )}

                  {Array.isArray(m.codeReferences) && m.codeReferences.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1">
                      {m.codeReferences.slice(0, 3).map((ref, rIdx) => (
                        <span
                          key={rIdx}
                          className="rounded px-1.5 py-0.5 text-[10px] font-mono-num border opacity-80"
                          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                        >
                          {ref.rel_path.split('/').pop()} L{ref.start_line}
                        </span>
                      ))}
                    </div>
                  )}

                  {Array.isArray(m.toolResults) &&
                    m.toolResults.map((tr, idx) => (
                      <div key={idx}>
                        <ToolResultCard result={tr} onNavigate={(route) => navigate(route)} />
                        {tr.ok && tr.tool === 'start_or_get_picking_session' && tr.data && (
                          <button
                            type="button"
                            onClick={() => setPickingTarget({ initialSession: tr.data })}
                            className="mt-2 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                            style={{ backgroundColor: 'var(--color-active-bg)', color: 'var(--color-active-fg)' }}
                          >
                            Open Voice Picking ({tr.data.referenceNumber})
                          </button>
                        )}
                      </div>
                    ))}

                  {(m.createdSale || m.pickingInvoiceNumber || m.pdfReport) && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.pdfReport && (
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              generateSmsReportPdf(m.pdfReport);
                            } catch (err) {
                              toast.error(err?.message || 'Failed to generate PDF report');
                            }
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer border"
                          style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-accent)', color: 'var(--color-ink)' }}
                        >
                          📄 Download Full Report PDF{m.pdfReport.itemCount ? ` (${m.pdfReport.itemCount})` : ''}
                        </button>
                      )}
                      {m.createdSale?.saleId && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await downloadSaleInvoicePdf(m.createdSale.saleId, m.createdSale.invoiceNumber);
                            } catch (err) {
                              toast.error(err?.message || 'Failed to download bill PDF');
                            }
                          }}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer border"
                          style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-accent)', color: 'var(--color-ink)' }}
                        >
                          📄 Download Bill PDF ({m.createdSale.invoiceNumber})
                        </button>
                      )}
                      {m.pickingInvoiceNumber && (
                        <button
                          type="button"
                          onClick={() => setPickingTarget({ initialParams: { invoiceNumber: m.pickingInvoiceNumber } })}
                          className="rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                          style={{ backgroundColor: 'var(--color-active-bg)', color: 'var(--color-active-fg)' }}
                        >
                          Start Voice Picking ({m.pickingInvoiceNumber})
                        </button>
                      )}
                    </div>
                  )}
                  {m.pendingConfirmation && (
                    <div
                      className="mt-2.5 rounded-lg border p-2.5 space-y-2"
                      style={{ borderColor: 'var(--color-border-strong)', backgroundColor: 'var(--color-surface)' }}
                    >
                      <div className="text-[11px] font-semibold">Confirmation Required</div>
                      {m.pendingConfirmation.actionType === 'finalize_bill' && (
                        <div className="text-xs space-y-1">
                          {m.pendingConfirmation.summary.items?.map((it) => (
                            <div key={it.productId} className="flex justify-between">
                              <span>
                                {it.name} × {it.quantity}
                              </span>
                              <span className="font-mono-num">{formatINR(it.totalAmount)}</span>
                            </div>
                          ))}
                          <div className="border-t pt-1 flex justify-between font-bold" style={{ borderColor: 'var(--color-border)' }}>
                            <span>Total</span>
                            <span className="font-mono-num">{formatINR(m.pendingConfirmation.summary.totalAmount)}</span>
                          </div>
                        </div>
                      )}
                      {m.pendingConfirmation.actionType === 'create_purchase_orders' && (
                        <div className="text-xs space-y-1">
                          {m.pendingConfirmation.summary.proposedOrders?.map((po) => (
                            <div key={po.supplierId} className="flex justify-between">
                              <span>
                                {po.supplierName} ({po.items?.length || 0} items)
                              </span>
                              <span className="font-mono-num">{formatINR(po.totalAmount)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                      {m.pendingConfirmation.actionType === 'adjust_inventory_stock' && (
                        <div className="text-xs space-y-1">
                          <div className="font-medium">{m.pendingConfirmation.summary.productName}</div>
                          <div>
                            {m.pendingConfirmation.summary.type}: {m.pendingConfirmation.summary.previousStock} →{' '}
                            <span className="font-bold">{m.pendingConfirmation.summary.newStock}</span>
                          </div>
                        </div>
                      )}
                      {m.pendingConfirmation.actionType === 'update_online_order_status' && (
                        <div className="text-xs">
                          Order <span className="font-semibold">{m.pendingConfirmation.summary.orderNumber}</span>:{' '}
                          {m.pendingConfirmation.summary.previousStatus} →{' '}
                          <span className="font-bold">{m.pendingConfirmation.summary.newStatus}</span>
                        </div>
                      )}
                      {![
                        'finalize_bill',
                        'create_purchase_orders',
                        'adjust_inventory_stock',
                        'update_online_order_status',
                      ].includes(m.pendingConfirmation.actionType) && (
                        <div className="text-xs space-y-0.5">
                          <div className="font-semibold capitalize">
                            {String(m.pendingConfirmation.actionType || '').replace(/_/g, ' ')}
                          </div>
                          <div className="opacity-85">
                            {m.pendingConfirmation.summary?.title && `${m.pendingConfirmation.summary.title} · `}
                            {m.pendingConfirmation.summary?.poNumber && `${m.pendingConfirmation.summary.poNumber} `}
                            {m.pendingConfirmation.summary?.productName && `${m.pendingConfirmation.summary.productName} `}
                            {m.pendingConfirmation.summary?.fullName && `${m.pendingConfirmation.summary.fullName} `}
                            {m.pendingConfirmation.summary?.supplierName && `${m.pendingConfirmation.summary.supplierName} `}
                            {m.pendingConfirmation.summary?.amount !== undefined && formatINR(m.pendingConfirmation.summary.amount)}
                            {m.pendingConfirmation.summary?.newStatus && `→ ${m.pendingConfirmation.summary.newStatus}`}
                            {m.pendingConfirmation.summary?.points !== undefined && `${m.pendingConfirmation.summary.points > 0 ? '+' : ''}${m.pendingConfirmation.summary.points} pts`}
                          </div>
                        </div>
                      )}
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          disabled={confirmingId === m.pendingConfirmation.previewId}
                          onClick={() => handleConfirm(m.id, m.pendingConfirmation)}
                          className="flex-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          style={{ backgroundColor: 'var(--color-active-bg)', color: 'var(--color-active-fg)' }}
                        >
                          {confirmingId === m.pendingConfirmation.previewId ? 'Confirming...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelConfirmation(m.id)}
                          className="rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                          style={{ borderColor: 'var(--color-border)' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {isRecording && (
              <div className="text-xs font-medium px-1" style={{ color: 'var(--color-danger-solid)' }}>
                Listening... tap mic again to send.
              </div>
            )}
            {isTranscribing && (
              <div className="text-xs opacity-70 px-1">Transcribing speech with Faster-Whisper...</div>
            )}
            {/* Recorded Audio Clips */}
            {recordedAudios.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5 overflow-x-auto shrink-0" style={{ borderColor: 'var(--color-border)' }}>
                {recordedAudios.map((audio) => (
                  <div
                    key={audio.id}
                    className="rounded-lg border p-2 text-xs flex items-center gap-1.5 flex-wrap"
                    style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => playRecordedAudio(audio.url)}
                        className="p-1 rounded hover:bg-[var(--color-surface-hover)] cursor-pointer text-[10px]"
                        title="Play audio"
                      >
                        <Play className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecordedAudio(audio.id)}
                        className="p-1 rounded hover:bg-[var(--color-danger-solid)] text-red-500 cursor-pointer text-[10px]"
                        title="Remove audio"
                      >
                        <Trash className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => sendRecordedAudio(audio.id)}
                        className="p-1 rounded hover:bg-[var(--color-active-bg)] cursor-pointer text-[10px]"
                        title="Send audio to SMS assistant"
                      >
                        <SendDiagonal className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex-1 truncate" title="Recorded audio">
                      {audio.transcript || 'Recording...'}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {sending && (
              <div className="text-xs opacity-70 px-1">SMS is thinking...</div>
            )}
          </div>

          {/* Quick Prompts */}
          <div className="px-3 py-1.5 border-t flex gap-1.5 overflow-x-auto shrink-0" style={{ borderColor: 'var(--color-border)' }}>
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSend(q)}
                className="shrink-0 rounded-full border px-2.5 py-1 text-[11px] hover:bg-[var(--color-surface-hover)] cursor-pointer"
                style={{ borderColor: 'var(--color-border)' }}
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="p-2.5 border-t flex items-center gap-2 shrink-0"
            style={{ borderColor: 'var(--color-border)' }}
          >
            <button
              type="button"
              onClick={toggleRecording}
              disabled={sending || isTranscribing}
              className={`rounded-lg p-2 border cursor-pointer disabled:opacity-40 ${isRecording ? 'animate-pulse' : ''}`}
              style={{
                borderColor: isRecording ? 'var(--color-danger-solid)' : 'var(--color-border-strong)',
                color: isRecording ? 'var(--color-danger-solid)' : 'var(--color-ink)',
              }}
              title={isRecording ? 'Stop recording' : 'Speak command (Tamil / English / Tanglish)'}
              aria-label="Voice input"
            >
              <Microphone className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask in English, தமிழ், or Tanglish..."
              className="flex-1 rounded-lg border px-3 py-2 text-xs bg-transparent focus:outline-none"
              style={{ borderColor: 'var(--color-border-strong)' }}
            />
            {(sending || isTranscribing) ? (
              <button
                type="button"
                onClick={stopAiProcess}
                className="rounded-lg px-2.5 py-2 text-xs font-semibold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--color-danger-solid)' }}
                title="Stop AI process"
                aria-label="Stop AI process"
              >
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="rounded-lg p-2 disabled:opacity-40 cursor-pointer"
                style={{ backgroundColor: 'var(--color-active-bg)', color: 'var(--color-active-fg)' }}
                aria-label="Send message"
              >
                <SendDiagonal className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>
      )}

      <PickingModal
        open={Boolean(pickingTarget)}
        onClose={() => setPickingTarget(null)}
        initialParams={pickingTarget?.initialParams}
        initialSession={pickingTarget?.initialSession}
      />
    </>
  );
}
