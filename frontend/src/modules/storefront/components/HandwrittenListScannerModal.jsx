import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Upload,
  X,
  ScanText,
  CheckCircle2,
  AlertCircle,
  Trash2,
  ShoppingBag,
  ArrowRight,
  RotateCcw,
  FileText,
  AlertTriangle,
} from 'lucide-react';
import { formatINR } from '../../../utils/formatters';
import { getProductImageUrl } from '../../../utils/productImages';
import { parseRackInfo } from '../../inventory/rackMap/rackMapUtils';
import { Button } from '../../../components/ui/Button';

const GROCERY_ALIASES = {
  sugar: ['sugar', 'sarkarai', 'sakkarai', 'cheeni', 'சர்க்கரை'],
  milk: ['milk', 'paal', 'pal', 'பால்'],
  rice: ['rice', 'arisi', 'ponni', 'basmati', 'அரிசி'],
  oil: ['oil', 'ennai', 'sunflower', 'groundnut', 'gingelly', 'எண்ணெய்'],
  salt: ['salt', 'uppu', 'உப்பு'],
  tea: ['tea', 'chai', 'டீ', 'தேயிலை'],
  coffee: ['coffee', 'kaapi', 'காபி'],
  dal: ['dal', 'dhal', 'paruppu', 'toor', 'moong', 'urad', 'chana', 'பருப்பு'],
  turmeric: ['turmeric', 'manjal', 'மஞ்சள்'],
  chilli: ['chilli', 'chili', 'milagai', 'மிளகாய்'],
  pepper: ['pepper', 'milagu', 'மிளகு'],
  masala: ['masala', 'மசாலா', 'chicken masala', 'சிக்கன் மசாலா', 'curry masala', 'கறி மசாலா'],
  soap: ['soap', 'mysore', 'sandal', 'medimix', 'vim', 'சோப்பு'],
  shampoo: ['shampoo', 'shaampoo', 'meera', 'ஷாம்பு'],
  detergent: ['ariel', 'powder', 'power', 'surf', 'rin', 'detergent', 'சோப்பு தூள்'],
  paste: ['colgate', 'paste', 'past', 'toothpaste', 'பற்பசை'],
  brush: ['brush', 'toothbrush', 'பிரஷ்'],
  cleaner: ['harpic', 'lizol', 'lizal', 'floor', 'liquid', 'phenyl'],
  repellent: ['all out', 'allout', 'goodknight', 'liquid'],
  cashew: ['cashew', 'munthiri', 'முந்திரி'],
  raisin: ['raisin', 'raisins', 'dry grape', 'திராட்சை', 'உலர் திராட்சை'],
  almond: ['almond', 'badam', 'பாதாம்'],
  dates: ['dates', 'pericham', 'பேரீச்ச', 'பேரீச்சை'],
  kolam: ['kolam', 'maavu', 'mavu', 'கோலம் மாவு'],
  broom: ['broom', 'thodappam', 'தொடப்பம்'],
  comb: ['comb', 'seepu', 'சீப்பு'],
  moisturizer: ['ponds', 'pond', 'moisturiser', 'moisturizer', 'cream'],
  sanitary: ['whisper', 'stayfree', 'pad', 'pads'],
  biscuit: ['biscuit', 'biscuits', 'பிஸ்கட்'],
  ghee: ['ghee', 'nei', 'நெய்'],
  wheat: ['wheat', 'atta', 'godhumai', 'கோதுமை'],
  tamarind: ['tamarind', 'puli', 'புளி'],
};

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'big', 'small', 'medium', 'large', 'pcs', 'pkt',
  'pack', 'packet', 'kg', 'kgs', 'gm', 'gram', 'grams', 'ltr', 'liter', 'litre',
  'rs', 'rupee', 'no', 'new', 'old', 'shop', 'list',
]);

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Compute Levenshtein edit distance between two tokens (for OCR typos like lizal <-> lizol)
function levenshtein(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) dp[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) dp[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[a.length][b.length];
}

function tokenSimilarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen < 3) return 0; // Never fuzzy-match 1-2 char fragments
  const dist = levenshtein(a, b);
  return Math.max(0, 1 - dist / maxLen);
}

// Reject pure OCR noise lines (e.g., "GEA GND <> WN", "fC 3 :")
function isLikelyNoiseLine(line) {
  const s = String(line || '').trim();
  if (s.length < 3) return true;
  const letters = (s.match(/\p{L}/gu) || []).length;
  const symbols = (s.match(/[<>|=~^`{}[\]\\]/g) || []).length;
  if (letters < 3) return true;
  if (symbols >= 2) return true;
  return false;
}

function parseListLine(rawLine) {
  const cleaned = rawLine
    .replace(/^[\d]{1,3}\s*[.):\-]+\s*/, '') // strip leading item numbers like "27. " or "35) "
    .replace(/^[-•*]+\s*/, '')
    .trim();
  if (isLikelyNoiseLine(cleaned)) return null;

  let qty = 1;
  let itemQuery = cleaned;

  // Pattern: "2x milk", "2 kg rice", "2 sugar"
  const leading = cleaned.match(/^(\d{1,2})\s*(?:x|×|pcs?|pkts?|packets?|kgs?|g|gm|grams?|ltrs?|liters?|litres?|bottles?|boxes?)?\s+(.+)$/i);
  // Pattern: "Mysore Sandal Soap - 2", "Vim Soap - 500g", "Whisper - 3"
  const trailing = cleaned.match(/^(.+?)\s*(?:-|–|:|x|×)\s*(\d{1,4})\s*(pcs?|pkts?|packets?|kgs?|g|gm|grams?|ltrs?|liters?|litres?|bottles?|boxes?)?$/i);

  if (trailing && trailing[1].trim().length >= 3) {
    const num = Number(trailing[2]);
    const unit = (trailing[3] || '').toLowerCase();
    // Only treat count-based numbers (1..50) as cart quantity; keep pack weight (50g/500g) out of qty
    if (!/^(g|gm|gram|grams)$/.test(unit) && num >= 1 && num <= 50) {
      qty = num;
    }
    itemQuery = trailing[1].trim();
  } else if (leading && leading[2].trim().length >= 3) {
    qty = Math.max(1, Math.min(50, Number(leading[1])));
    itemQuery = leading[2].trim();
  }

  // Strip parenthetical notes like "(1 ரூ)" or "(Big)" for cleaner product matching
  itemQuery = itemQuery.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (itemQuery.length < 3) return null;

  return { rawLine: cleaned, qty, itemQuery };
}

/**
 * STRICT word-token + Levenshtein similarity matcher.
 * Prevents false positives like "ge bu" -> "Ragi" or "be fon" -> "Bengal Gram".
 */
function matchProduct(itemQuery, products, productNameFn) {
  const q = norm(itemQuery);
  if (!q || q.length < 3) return { product: null, confidence: 0 };

  const qTokens = q
    .split(' ')
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
  if (qTokens.length === 0) return { product: null, confidence: 0 };

  // Expand exact alias concepts only when a full alias word appears in query
  const aliasConcepts = new Set();
  Object.entries(GROCERY_ALIASES).forEach(([concept, aliases]) => {
    const hit = aliases.some((a) => {
      if (a.includes(' ')) return q.includes(a);
      return qTokens.some((qt) => tokenSimilarity(qt, a) >= 0.8);
    });
    if (hit) aliasConcepts.add(concept);
  });

  let best = null;
  let bestScore = 0;

  for (const p of products) {
    const nameEn = norm(p.name);
    const nameTa = norm(p.nameTa || (productNameFn ? productNameFn(p) : ''));
    const sku = norm(p.sku);
    const pTokens = `${nameEn} ${nameTa}`
      .split(' ')
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));

    // Exact phrase match
    if (nameEn === q || nameTa === q) {
      return { product: p, confidence: 100 };
    }

    // Score each query token against the BEST matching whole product token (NOT arbitrary substrings!)
    let totalTokenSim = 0;
    let strongMatches = 0;

    for (const qt of qTokens) {
      let maxSim = 0;
      for (const pt of pTokens) {
        const sim = tokenSimilarity(qt, pt);
        if (sim > maxSim) maxSim = sim;
        // Allow prefix match only when token is >= 4 chars (e.g., "past" -> "paste", "sham" -> "shampoo")
        if (qt.length >= 4 && pt.startsWith(qt)) {
          maxSim = Math.max(maxSim, 0.86);
        }
      }
      if (maxSim >= 0.72) {
        totalTokenSim += maxSim;
        strongMatches += 1;
      } else if (sku === qt) {
        totalTokenSim += 1;
        strongMatches += 1;
      }
    }

    // Require at least 1 strong whole-token match
    if (strongMatches === 0) continue;

    let confidence = Math.round((totalTokenSim / qTokens.length) * 85);

    // Bonus if full query phrase appears cleanly in product name
    if (q.length >= 5 && (nameEn.includes(q) || nameTa.includes(q))) {
      confidence += 18;
    }

    // Bonus for alias concept alignment (e.g., both product and query refer to "soap" or "shampoo")
    aliasConcepts.forEach((concept) => {
      const aliases = GROCERY_ALIASES[concept] || [];
      if (aliases.some((a) => nameEn.includes(a) || nameTa.includes(a))) {
        confidence += 12;
      }
    });

    confidence = Math.min(100, confidence);
    if (confidence > bestScore) {
      bestScore = confidence;
      best = p;
    }
  }

  // Strict floor: anything under 45% is rejected as no match (prevents garbage auto-matches!)
  if (bestScore < 45) return { product: null, confidence: 0 };
  return { product: best, confidence: bestScore };
}

/**
 * Adaptive preprocessing tailored for handwritten pen ink on ruled notebook paper:
 * 1. Grayscale conversion
 * 2. Local contrast normalization against background illumination
 * 3. Soft suppression of pale horizontal notebook lines
 */
function preprocessCanvas(sourceCanvas) {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d');
  ctx.drawImage(sourceCanvas, 0, 0);

  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const gray = new Float32Array(w * h);

  let sum = 0;
  for (let i = 0; i < w * h; i += 1) {
    const g = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    gray[i] = g;
    sum += g;
  }
  const mean = sum / (w * h);
  const darkCutoff = mean * 0.78;

  // Estimate row averages to softly attenuate uniform horizontal ruled notebook lines
  const rowDarkRatio = new Float32Array(h);
  for (let y = 0; y < h; y += 1) {
    let dark = 0;
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      if (gray[rowOff + x] < darkCutoff) dark += 1;
    }
    rowDarkRatio[y] = dark / w;
  }

  for (let y = 0; y < h; y += 1) {
    const isRuledLine = rowDarkRatio[y] > 0.55;
    const rowOff = y * w;
    for (let x = 0; x < w; x += 1) {
      let val = gray[rowOff + x];
      if (isRuledLine && val > mean * 0.48) {
        val = 255; // Whiten pale ruled line while preserving darker pen strokes
      } else {
        // Gentle contrast stretch without destroying cursive loops
        val = val < darkCutoff ? Math.max(0, (val / darkCutoff) * 90) : Math.min(255, 195 + ((val - darkCutoff) / (255 - darkCutoff)) * 60);
      }
      const p = (rowOff + x) * 4;
      d[p] = val;
      d[p + 1] = val;
      d[p + 2] = val;
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return out;
}

export function HandwrittenListScannerModal({
  open,
  onClose,
  lang = 'en',
  products = [],
  productName,
  onApplyItems,
}) {
  const [step, setStep] = useState('capture'); // capture | processing | review
  const [ocrLang, setOcrLang] = useState('eng+tam'); // eng+tam | eng
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [ocrProgress, setOcrProgress] = useState(0);
  const [ocrStatus, setOcrStatus] = useState('');
  const [rawText, setRawText] = useState('');
  const [matchedRows, setMatchedRows] = useState([]);

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    if (!open) stopCamera();
    return () => stopCamera();
  }, [open, stopCamera]);

  const buildRowsFromText = useCallback(
    (text) => {
      const lines = String(text || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      const rows = [];
      lines.forEach((line, idx) => {
        const parsed = parseListLine(line);
        if (!parsed) return;
        const { product, confidence } = matchProduct(parsed.itemQuery, products, productName);
        rows.push({
          id: `${idx}-${Date.now()}`,
          rawLine: parsed.rawLine,
          itemQuery: parsed.itemQuery,
          quantity: parsed.qty,
          productId: product ? String(product.id) : '',
          product,
          confidence,
          // ONLY auto-check strong matches (>= 65%) that are in stock!
          selected: Boolean(product && confidence >= 65 && Number(product.availableStock || 0) > 0),
        });
      });
      setMatchedRows(rows);
    },
    [products, productName]
  );

  const runOcrOnImage = useCallback(
    async (imageSource) => {
      setStep('processing');
      setOcrProgress(5);
      setCameraError('');
      setOcrStatus(
        ocrLang === 'eng+tam'
          ? 'Loading Tamil + English OCR model...'
          : 'Loading English OCR model...'
      );

      try {
        const { createWorker } = await import('tesseract.js');
        let worker;
        try {
          worker = await createWorker(ocrLang, 1, {
            logger: (m) => {
              if (m.status === 'recognizing text') {
                setOcrProgress(Math.max(15, Math.round((m.progress || 0) * 100)));
                setOcrStatus(
                  lang === 'ta' ? 'பட்டியலைப் படிக்கிறது...' : 'Reading handwritten items...'
                );
              }
            },
          });
        } catch {
          // Fallback to English-only if Tamil traineddata fails to download offline
          worker = await createWorker('eng', 1, {
            logger: (m) => {
              if (m.status === 'recognizing text') {
                setOcrProgress(Math.max(15, Math.round((m.progress || 0) * 100)));
              }
            },
          });
          setCameraError('Tamil OCR data unavailable offline; fell back to English OCR. Review items below.');
        }

        const res = await worker.recognize(imageSource);
        await worker.terminate();
        const text = (res?.data?.text || '').trim();
        setRawText(text);
        buildRowsFromText(text);
        setStep('review');
      } catch (err) {
        setOcrStatus('');
        setRawText('');
        setMatchedRows([]);
        setStep('review');
        setCameraError(
          `OCR could not read image (${err?.message || 'error'}). You can type or edit items directly below.`
        );
      }
    },
    [lang, ocrLang, buildRowsFromText]
  );

  const startCamera = async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setCameraError(
        lang === 'ta'
          ? 'கேமரா அணுகல் கிடைக்கவில்லை. படத்தைப் பதிவேற்றவும்.'
          : 'Camera not accessible on this device. Please upload a photo of the handwritten list.'
      );
    }
  };

  const captureFromCamera = () => {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1000;
    canvas.height = video.videoHeight || 750;
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    const processed = preprocessCanvas(canvas);
    setPreviewUrl(processed.toDataURL('image/png'));
    stopCamera();
    runOcrOnImage(processed);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCameraError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        // Upscale small photos slightly for sharper OCR strokes
        const targetW = img.width < 1000 ? 1200 : Math.min(1800, img.width);
        const scale = targetW / img.width;
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        const processed = preprocessCanvas(canvas);
        setPreviewUrl(reader.result);
        runOcrOnImage(processed);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const loadSampleList = () => {
    const sample = products
      .slice(0, 5)
      .map((p, idx) => `${p.name} - ${(idx % 2) + 1}`)
      .join('\n');
    const fallbackSample = sample || 'Mysore Sandal Soap - 2\nMedimix Soap - 2\nAriel Powder - 1\nVim Soap - 1\nHarpic - 1';
    setRawText(fallbackSample);
    setPreviewUrl('');
    setCameraError('');
    buildRowsFromText(fallbackSample);
    setStep('review');
  };

  const resetAll = () => {
    stopCamera();
    setStep('capture');
    setCameraError('');
    setPreviewUrl('');
    setOcrProgress(0);
    setRawText('');
    setMatchedRows([]);
  };

  if (!open) return null;

  const selectedValidRows = matchedRows.filter((r) => r.selected && r.product && r.quantity > 0);
  const needsReviewCount = matchedRows.filter((r) => !r.product || r.confidence < 65).length;
  const estimatedTotal = selectedValidRows.reduce((sum, r) => {
    const sub = Number(r.product.sellingPrice || 0) * r.quantity;
    const tax = (sub * Number(r.product.taxRate || 0)) / 100;
    return sum + sub + tax;
  }, 0);

  return (
    <div
      className="absolute inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#FFFCDD] border-2 border-[#15291D] shadow-2xl flex flex-col max-h-[92%] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#15291D] text-[#FFFCDD] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-full bg-[#D4E664] text-[#15291D] flex items-center justify-center shrink-0">
              <ScanText className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                {lang === 'ta' ? 'கையெழுத்து பட்டியல் ஸ்கேனர்' : 'Scan Handwritten Shopping List'}
              </div>
              <div className="text-[10px] text-[#D4E664]">
                Strict word matching · Tamil + English OCR
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {step !== 'capture' && (
              <button
                type="button"
                onClick={resetAll}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
                title="Scan Again"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {step === 'capture' && (
            <div className="space-y-3">
              {/* Language mode selector */}
              <div className="flex items-center justify-between gap-2 rounded-xl bg-[#F3F0C8] border border-[#DDDAA6] px-3 py-2">
                <span className="text-[11px] font-bold text-[#15291D]">List Language:</span>
                <div className="flex gap-1">
                  {[
                    { id: 'eng+tam', label: 'English + தமிழ்' },
                    { id: 'eng', label: 'English Only' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setOcrLang(opt.id)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                        ocrLang === opt.id
                          ? 'bg-[#15291D] text-[#D4E664]'
                          : 'bg-[#FFFFF5] text-[#15291D] border border-[#DDDAA6]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-xl bg-[#FFFFF5] border border-[#DDDAA6] p-2.5 text-[11px] text-[#425B4B] leading-relaxed">
                <strong>Tip for best accuracy:</strong> Place the paper flat in bright light, avoid shadows/fingers on text, and capture one clear photo. Any uncertain lines will be flagged for quick manual confirmation (never wrongly auto-added).
              </div>

              {cameraActive ? (
                <div className="relative rounded-2xl overflow-hidden bg-black border-2 border-[#15291D]">
                  <video ref={videoRef} playsInline muted className="w-full h-64 object-cover" />
                  <div className="absolute inset-4 border-2 border-dashed border-[#D4E664] rounded-xl pointer-events-none flex items-end justify-center pb-2">
                    <span className="text-[10px] font-bold bg-black/65 text-[#D4E664] px-2 py-0.5 rounded-full">
                      Align handwritten list inside frame
                    </span>
                  </div>
                  <div className="absolute bottom-3 left-0 right-0 flex justify-center gap-2">
                    <Button size="sm" onClick={captureFromCamera}>
                      <Camera className="h-4 w-4" /> Capture &amp; Process
                    </Button>
                    <Button size="sm" variant="secondary" onClick={stopCamera}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="rounded-2xl border-2 border-dashed border-[#15291D]/40 bg-[#FFFFF5] hover:bg-[#F2F6C8] hover:border-[#15291D] p-5 flex flex-col items-center gap-2 cursor-pointer transition-all"
                  >
                    <Camera className="h-8 w-8 text-[#15291D]" />
                    <span className="text-sm font-extrabold text-[#15291D]">
                      {lang === 'ta' ? 'கேமராவில் ஸ்கேன் செய்' : 'Scan with Camera'}
                    </span>
                    <span className="text-[11px] text-slate-500 text-center">
                      Hold paper list in front of camera
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="rounded-2xl border-2 border-dashed border-[#15291D]/40 bg-[#FFFFF5] hover:bg-[#F2F6C8] hover:border-[#15291D] p-5 flex flex-col items-center gap-2 cursor-pointer transition-all"
                  >
                    <Upload className="h-8 w-8 text-[#15291D]" />
                    <span className="text-sm font-extrabold text-[#15291D]">
                      {lang === 'ta' ? 'படம் பதிவேற்று' : 'Upload List Photo'}
                    </span>
                    <span className="text-[11px] text-slate-500 text-center">
                      JPG / PNG photo of handwritten note
                    </span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={handleFileChange}
                  />
                </div>
              )}

              {cameraError && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{cameraError}</span>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={loadSampleList}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#15291D] underline cursor-pointer"
                >
                  <FileText className="h-3.5 w-3.5" />
                  {lang === 'ta' ? 'மாதிரி பட்டியலை முயற்சி' : 'Try Sample Handwritten List'}
                </button>
                <button
                  type="button"
                  onClick={() => setStep('review')}
                  className="text-xs font-semibold text-slate-600 hover:text-[#15291D] cursor-pointer"
                >
                  {lang === 'ta' ? 'கைமுறையாக தட்டச்சு செய் →' : 'Type List Manually →'}
                </button>
              </div>
            </div>
          )}

          {step === 'processing' && (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-center">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="Scanned list"
                  className="max-h-36 rounded-xl border border-[#DDDAA6] object-contain opacity-90"
                />
              )}
              <ScanText className="h-8 w-8 text-[#15291D] animate-pulse" />
              <div className="text-sm font-extrabold text-[#15291D]">
                {ocrStatus || 'Processing handwritten list...'}
              </div>
              <div className="w-full max-w-xs h-2.5 rounded-full bg-[#DDDAA6] overflow-hidden">
                <div
                  className="h-full bg-[#10B981] transition-all duration-200"
                  style={{ width: `${ocrProgress}%` }}
                />
              </div>
              <div className="text-xs font-mono-num text-slate-600">{ocrProgress}%</div>
            </div>
          )}

          {step === 'review' && (
            <div className="space-y-3">
              {cameraError && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-[11px] text-amber-800">
                  {cameraError}
                </div>
              )}

              {/* Editable Extracted Text */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Extracted List Text (Editable)
                  </label>
                  <button
                    type="button"
                    onClick={() => buildRowsFromText(rawText)}
                    className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[#15291D] text-[#D4E664] cursor-pointer"
                  >
                    Re-match Products
                  </button>
                </div>
                <textarea
                  rows={4}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder="Edit any misread words, one item per line:&#10;Mysore Sandal Soap - 2&#10;Ariel Powder - 1&#10;Lizol Floor Liquid - 1"
                  className="w-full rounded-xl border border-[#DDDAA6] bg-[#FFFFF5] p-2.5 text-xs font-mono outline-none focus:border-[#15291D]"
                />
              </div>

              {needsReviewCount > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-300 px-3 py-2 text-[11px] text-amber-900 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>{needsReviewCount} line(s)</strong> had low OCR confidence and were left <strong>unchecked</strong> to prevent wrong items on your bill. Please pick the right product or edit the text above.
                  </span>
                </div>
              )}

              {/* Matched Products List */}
              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Matched Kiosk Products ({selectedValidRows.length} auto-selected)
                </div>

                {matchedRows.length === 0 ? (
                  <div className="rounded-xl border border-[#DDDAA6] bg-[#FFFFF5] p-4 text-center text-xs text-slate-500">
                    No readable item lines found. Cursive handwriting on lined paper can be hard for offline OCR — type or fix items above (e.g. <code>Mysore Sandal Soap - 2</code>) and click <strong>Re-match Products</strong>.
                  </div>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {matchedRows.map((row) => {
                      const rackInfo = row.product ? parseRackInfo(row.product) : null;
                      const isStrong = row.product && row.confidence >= 65;
                      return (
                        <div
                          key={row.id}
                          className={`rounded-xl border p-2.5 flex flex-col gap-2 ${
                            isStrong
                              ? 'bg-[#FFFFF5] border-emerald-400'
                              : row.product
                              ? 'bg-amber-50/70 border-amber-400'
                              : 'bg-rose-50/60 border-rose-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                disabled={!row.product}
                                onChange={(e) =>
                                  setMatchedRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, selected: e.target.checked } : x
                                    )
                                  )
                                }
                                className="h-4 w-4 accent-[#15291D] shrink-0"
                              />
                              {row.product && (
                                <img
                                  src={getProductImageUrl(row.product)}
                                  alt={row.product.name}
                                  className="h-8 w-8 rounded object-contain bg-[#FFFCDD] p-0.5 shrink-0"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 text-[10px] text-slate-600 truncate">
                                  <span className="truncate">Written: “{row.rawLine}”</span>
                                  {row.confidence > 0 && (
                                    <span
                                      className={`px-1.5 py-0.2 rounded-full font-bold shrink-0 ${
                                        isStrong
                                          ? 'bg-emerald-100 text-emerald-800'
                                          : 'bg-amber-200 text-amber-900'
                                      }`}
                                    >
                                      {row.confidence}%
                                    </span>
                                  )}
                                </div>
                                <select
                                  value={row.productId}
                                  onChange={(e) => {
                                    const nextProd = products.find((p) => String(p.id) === e.target.value) || null;
                                    setMatchedRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id
                                          ? {
                                              ...x,
                                              productId: e.target.value,
                                              product: nextProd,
                                              selected: Boolean(nextProd),
                                              confidence: nextProd ? 100 : 0,
                                            }
                                          : x
                                      )
                                    );
                                  }}
                                  className="text-xs font-bold bg-transparent outline-none max-w-[190px] truncate cursor-pointer"
                                >
                                  <option value="">-- No confident match (pick product) --</option>
                                  {products.map((p) => (
                                    <option key={p.id} value={String(p.id)}>
                                      {productName ? productName(p) : p.name} ({formatINR(p.sellingPrice)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <input
                                type="number"
                                min={1}
                                max={50}
                                value={row.quantity}
                                onChange={(e) => {
                                  const q = Math.max(1, Number(e.target.value || 1));
                                  setMatchedRows((prev) =>
                                    prev.map((x) => (x.id === row.id ? { ...x, quantity: q } : x))
                                  );
                                }}
                                className="w-12 rounded-lg border border-[#DDDAA6] bg-[#FFFCDD] px-1.5 py-1 text-center text-xs font-mono-num font-bold"
                              />
                              <button
                                type="button"
                                onClick={() => setMatchedRows((prev) => prev.filter((x) => x.id !== row.id))}
                                className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {row.product && (
                            <div className="flex items-center justify-between text-[10px] pl-6 text-slate-600 font-mono-num">
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="h-3 w-3" />
                                {rackInfo?.isAssigned ? rackInfo.positionText : 'Rack unassigned'}
                              </span>
                              <span>
                                {row.quantity} × {formatINR(row.product.sellingPrice)} ={' '}
                                <strong className="text-[#15291D]">
                                  {formatINR(Number(row.product.sellingPrice || 0) * row.quantity)}
                                </strong>
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        {step === 'review' && (
          <div className="p-3 border-t border-[#DDDAA6] bg-[#F3F0C8] flex flex-col gap-2 shrink-0">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>{selectedValidRows.length} item(s) selected</span>
              <span className="font-mono-num text-sm">Est. {formatINR(estimatedTotal)}</span>
            </div>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                disabled={selectedValidRows.length === 0}
                onClick={() => {
                  onApplyItems?.(
                    selectedValidRows.map((r) => ({ product: r.product, quantity: r.quantity })),
                    false
                  );
                  onClose?.();
                }}
              >
                <ShoppingBag className="h-4 w-4" />
                {lang === 'ta' ? 'கூடையில் சேர்' : 'Add to Bag'}
              </Button>
              <Button
                className="flex-1"
                disabled={selectedValidRows.length === 0}
                onClick={() => {
                  onApplyItems?.(
                    selectedValidRows.map((r) => ({ product: r.product, quantity: r.quantity })),
                    true
                  );
                  onClose?.();
                }}
              >
                {lang === 'ta' ? 'பில் தயாரித்து செலுத்து' : 'Prepare Bill & Pay'}
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
