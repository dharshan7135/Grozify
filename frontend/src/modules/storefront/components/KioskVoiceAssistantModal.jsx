import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Send,
  X,
  Sparkles,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { formatINR } from '../../../utils/formatters';
import { parseRackInfo } from '../../inventory/rackMap/rackMapUtils';
import { buildRackAnnouncement } from '../../../utils/voiceAssistant';

const WORD_NUMBERS = {
  one: 1, a: 1, an: 1, ek: 1, onnu: 1, ஒன்று: 1, ஒரு: 1,
  two: 2, do: 2, rendu: 2, இரண்டு: 2,
  three: 3, teen: 3, moonu: 3, மூன்று: 3,
  four: 4, char: 4, naalu: 4, நான்கு: 4,
  five: 5, paanch: 5, anju: 5, ஐந்து: 5,
  six: 6, aaru: 6, ஆறு: 6,
  seven: 7, ezhu: 7, ஏழு: 7,
  eight: 8, ettu: 8, எட்டு: 8,
  nine: 9, onbathu: 9, ஒன்பது: 9,
  ten: 10, pathu: 10, பத்து: 10,
};

// Common English/Tanglish/Tamil grocery aliases to boost matching accuracy
const PRODUCT_SYNONYMS = {
  sugar: ['sugar', 'sarkarai', 'sakkarai', 'cheeni', 'சர்க்கரை'],
  milk: ['milk', 'paal', 'pal', 'பால்'],
  rice: ['rice', 'arisi', 'chawal', 'ponni', 'basmati', 'அரிசி'],
  oil: ['oil', 'ennai', 'sunflower', 'groundnut', 'எண்ணெய்'],
  salt: ['salt', 'uppu', 'உப்பு'],
  tea: ['tea', 'chai', 'டீ', 'தேநீர்'],
  coffee: ['coffee', 'kaapi', 'காபி'],
  dal: ['dal', 'dhal', 'paruppu', 'toor', 'பருப்பு'],
  turmeric: ['turmeric', 'manjal', 'மஞ்சள்'],
  chilli: ['chilli', 'chili', 'milagai', 'மிளகாய்'],
  pepper: ['pepper', 'milagu', 'மிளகு'],
  soap: ['soap', 'சோப்பு'],
  shampoo: ['shampoo', 'ஷாம்பு'],
  biscuit: ['biscuit', 'biscuits', 'பிஸ்கட்'],
  ghee: ['ghee', 'nei', 'நெய்'],
  wheat: ['wheat', 'atta', 'godhumai', 'கோதுமை'],
  onion: ['onion', 'vengayam', 'வெங்காயம்'],
  egg: ['egg', 'eggs', 'muttai', 'முட்டை'],
  tamarind: ['tamarind', 'puli', 'புளி'],
};

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s.]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findMatchingProducts(query, products, productNameFn) {
  const q = normalizeText(query);
  if (!q) return [];
  const qTokens = q.split(' ').filter((w) => w.length >= 2);

  // Expand synonyms
  const expanded = new Set(qTokens);
  Object.entries(PRODUCT_SYNONYMS).forEach(([key, aliases]) => {
    if (aliases.some((a) => q.includes(a))) {
      expanded.add(key);
      aliases.forEach((a) => expanded.add(a));
    }
  });

  const scored = products
    .map((p) => {
      const nameEn = normalizeText(p.name);
      const nameTa = normalizeText(p.nameTa || (productNameFn ? productNameFn(p) : ''));
      const sku = normalizeText(p.sku);
      const cat = normalizeText(p.category?.name || '');
      const hay = `${nameEn} ${nameTa} ${sku} ${cat}`;

      let score = 0;
      if (nameEn === q || nameTa === q) score += 100;
      else if (nameEn.includes(q) || nameTa.includes(q)) score += 60;

      expanded.forEach((tok) => {
        if (tok.length < 2) return;
        if (nameEn.includes(tok)) score += 18;
        else if (nameTa.includes(tok)) score += 18;
        else if (cat.includes(tok)) score += 6;
        else if (hay.includes(tok)) score += 4;
      });

      return { product: p, score };
    })
    .filter((x) => x.score >= 16)
    .sort((a, b) => b.score - a.score);

  return scored.map((x) => x.product);
}

function parseQtyAndClean(clause) {
  const tokens = normalizeText(clause).split(' ').filter(Boolean);
  let qty = 1;
  const remaining = [];
  let foundQty = false;

  for (const tok of tokens) {
    if (!foundQty && /^\d+$/.test(tok)) {
      qty = Math.max(1, Math.min(50, Number(tok)));
      foundQty = true;
      continue;
    }
    if (!foundQty && WORD_NUMBERS[tok] !== undefined) {
      qty = WORD_NUMBERS[tok];
      foundQty = true;
      continue;
    }
    if (
      [
        'add', 'put', 'buy', 'give', 'me', 'please', 'pls', 'want', 'need', 'order', 'take',
        'kg', 'kgs', 'g', 'gm', 'gram', 'grams', 'ltr', 'liter', 'litre', 'pkt', 'packet', 'pack', 'box', 'bottle',
        'of', 'to', 'cart', 'bag', 'tray', 'my', 'the', 'some', 'pannu', 'podu', 'venum', 'kudu', 'சேர்', 'வேண்டும்', 'கொடு',
      ].includes(tok)
    ) {
      continue;
    }
    remaining.push(tok);
  }
  return { qty, itemText: remaining.join(' ').trim() };
}

export function KioskVoiceAssistantModal({
  open,
  onClose,
  lang = 'en',
  products = [],
  categories = [],
  tray = [],
  totalAmount = 0,
  productName,
  categoryName,
  onAddProduct,
  onRemoveProduct,
  onClearTray,
  onFilterCategory,
  onSearch,
  onCheckout,
  onSetPayMethod,
  onOpenScanner,
}) {
  const [listening, setListening] = useState(false);
  const [muted, setMuted] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [inputText, setInputText] = useState('');
  const [speechSupported, setSpeechSupported] = useState(true);
  const [messages, setMessages] = useState(() => [
    {
      id: 'welcome',
      role: 'assistant',
      text:
        lang === 'ta'
          ? 'வணக்கம்! நான் உங்கள் சுய சேவை குரல் உதவியாளர். "2 பால் சேர்", "அரிசி விலை என்ன?", "ரேக் எண் எங்கே?", "பில் போடு", அல்லது "பட்டியல் ஸ்கேன் செய்" என்று சொல்லுங்கள்.'
          : 'Hello! I am your self-service kiosk voice assistant. Try saying: "Add 2 milk", "Price of rice", "Where is turmeric?", "Show my cart", "Pay with UPI", or "Scan list".',
    },
  ]);

  const recognitionRef = useRef(null);
  const scrollEndRef = useRef(null);
  const handleCommandRef = useRef(null);

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, interimText]);

  const speakText = useCallback(
    (text) => {
      if (muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        window.speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance(text);
        const targetLang = lang === 'ta' ? 'ta-IN' : 'en-IN';
        u.lang = targetLang;
        u.rate = 0.98;
        const voices = window.speechSynthesis.getVoices?.() || [];
        const prefix = lang === 'ta' ? 'ta' : 'en';
        const match =
          voices.find((v) => v.lang?.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find((v) => v.lang?.toLowerCase().startsWith(prefix));
        if (match) u.voice = match;
        window.speechSynthesis.speak(u);
      } catch {
        // Ignore restricted audio errors
      }
    },
    [lang, muted]
  );

  const pushMsg = useCallback(
    (role, text, meta = null) => {
      setMessages((prev) => [...prev, { id: `${Date.now()}-${Math.random()}`, role, text, meta }]);
      if (role === 'assistant') speakText(text);
    },
    [speakText]
  );

  const processCommand = useCallback(
    (raw) => {
      const text = String(raw || '').trim();
      if (!text) return;
      pushMsg('user', text);

      const lower = normalizeText(text);

      // 1. Open Handwritten List Scanner
      if (
        /(scan|paper|handwrit|photo|upload|list|ஸ்கேன்|கையெழுத்து|பட்டியல்)/.test(lower) &&
        !/(remove|delete)/.test(lower)
      ) {
        pushMsg(
          'assistant',
          lang === 'ta'
            ? 'கையெழுத்து பட்டியல் ஸ்கேனரைத் திறக்கிறேன். உங்கள் பட்டியலை கேமராவில் காட்டவும் அல்லது பதிவேற்றவும்.'
            : 'Opening the Handwritten List Scanner. Please hold your paper list up to the camera or upload a photo.'
        );
        onClose?.();
        onOpenScanner?.();
        return;
      }

      // 2. Clear Cart / Start Over
      if (/(clear|empty|reset|start over|அழி|காலி)/.test(lower)) {
        onClearTray?.();
        pushMsg(
          'assistant',
          lang === 'ta' ? 'உங்கள் கூடை காலியாக்கப்பட்டது.' : 'Your kiosk bag has been cleared.'
        );
        return;
      }

      // 3. Payment Method & Checkout
      if (/(checkout|pay|bill|proceed|finish|done|பில்|கட்டணம்|செலுத்து)/.test(lower)) {
        if (lower.includes('upi') || lower.includes('qr') || lower.includes('gpay')) {
          onSetPayMethod?.('UPI');
        } else if (lower.includes('cash') || lower.includes('பணம்')) {
          onSetPayMethod?.('CASH');
        } else if (lower.includes('card') || lower.includes('கார்டு')) {
          onSetPayMethod?.('CARD');
        }
        if (tray.length === 0) {
          pushMsg(
            'assistant',
            lang === 'ta'
              ? 'உங்கள் கூடையில் பொருட்கள் இல்லை. முதலில் "2 பால் சேர்" என்று சொல்லி பொருட்களைச் சேர்க்கவும்.'
              : 'Your bag is empty right now. Say something like "Add 2 milk" first.'
          );
          return;
        }
        pushMsg(
          'assistant',
          lang === 'ta'
            ? `மொத்த தொகை ${formatINR(totalAmount)}. கட்டணத் திரை திறக்கப்படுகிறது.`
            : `Your total is ${formatINR(totalAmount)}. Opening checkout and payment screen now.`
        );
        onClose?.();
        onCheckout?.();
        return;
      }

      // 4. Cart Status / Total
      if (/(cart|bag|tray|total|how much|what.*in|கூடை|மொத்தம்)/.test(lower) && !/(add|remove|delete)/.test(lower)) {
        if (tray.length === 0) {
          pushMsg(
            'assistant',
            lang === 'ta' ? 'உங்கள் கூடை காலியாக உள்ளது.' : 'Your bag is currently empty.'
          );
          return;
        }
        const summary = tray
          .map((it) => `${it.quantity} ${productName ? productName(it.product) : it.product.name}`)
          .join(', ');
        pushMsg(
          'assistant',
          lang === 'ta'
            ? `உங்கள் கூடையில்: ${summary}. மொத்தத் தொகை ${formatINR(totalAmount)}.`
            : `In your bag: ${summary}. Total payable is ${formatINR(totalAmount)}.`
        );
        return;
      }

      // 5. Where is / Rack Location query
      if (/(where|rack|shelf|location|find|எங்கே|ரேக்|இடம்)/.test(lower)) {
        const cleaned = lower.replace(/(where|is|the|rack|number|no|shelf|location|find|எங்கே|ரேக்|இடம்)/g, ' ');
        const matches = findMatchingProducts(cleaned, products, productName);
        if (matches.length > 0) {
          const p = matches[0];
          const announcement = buildRackAnnouncement(p, { lang, productNameFn: productName });
          pushMsg('assistant', announcement, { product: p });
          return;
        }
        pushMsg(
          'assistant',
          lang === 'ta'
            ? 'அந்தப் பொருளை கண்டுபிடிக்க முடியவில்லை. வேறு பெயரில் முயற்சிக்கவும்.'
            : 'I could not find that product. Please say the product name again.'
        );
        return;
      }

      // 6. Price Check
      if (/(price|cost|rate|mrp|விலை|எவ்வளவு)/.test(lower)) {
        const cleaned = lower.replace(/(what|is|the|price|cost|rate|mrp|of|விலை|எவ்வளவு)/g, ' ');
        const matches = findMatchingProducts(cleaned, products, productName);
        if (matches.length > 0) {
          const p = matches[0];
          const rInfo = parseRackInfo(p);
          const pName = productName ? productName(p) : p.name;
          pushMsg(
            'assistant',
            lang === 'ta'
              ? `${pName} விலை ${formatINR(p.sellingPrice)}. இருப்பு: ${p.availableStock}. ${rInfo.isAssigned ? `ரேக்: ${rInfo.positionText}.` : ''}`
              : `${pName} is ${formatINR(p.sellingPrice)}. ${p.availableStock} in stock. ${rInfo.isAssigned ? `Located at ${rInfo.positionText}.` : ''}`,
            { product: p }
          );
          return;
        }
      }

      // 7. Remove item
      if (/(remove|delete|drop|take out|cancel|நீக்கு|அகற்று)/.test(lower)) {
        const cleaned = lower.replace(/(remove|delete|drop|take|out|from|cart|bag|my|the|நீக்கு|அகற்று)/g, ' ');
        const matches = findMatchingProducts(cleaned, products, productName);
        if (matches.length > 0) {
          const p = matches[0];
          onRemoveProduct?.(p.id);
          pushMsg(
            'assistant',
            lang === 'ta'
              ? `${productName ? productName(p) : p.name} உங்கள் கூடையிலிருந்து நீக்கப்பட்டது.`
              : `Removed ${productName ? productName(p) : p.name} from your bag.`
          );
          return;
        }
      }

      // 8. Show Category / Search
      if (/^(show|open|search|filter|காட்டு|தேடு)\s+/.test(lower)) {
        const cleaned = lower.replace(/^(show|open|search|filter|me|all|காட்டு|தேடு)\s+/, '').trim();
        const cat = categories.find(
          (c) =>
            normalizeText(c.name).includes(cleaned) ||
            normalizeText(categoryName ? categoryName(c) : '').includes(cleaned)
        );
        if (cat) {
          onFilterCategory?.(String(cat.id));
          pushMsg(
            'assistant',
            lang === 'ta'
              ? `${categoryName ? categoryName(cat) : cat.name} பிரிவு காட்டப்படுகிறது.`
              : `Showing ${categoryName ? categoryName(cat) : cat.name} items.`
          );
          return;
        }
        onSearch?.(cleaned);
        pushMsg(
          'assistant',
          lang === 'ta' ? `"${cleaned}" தேடப்படுகிறது.` : `Searching kiosk for "${cleaned}".`
        );
        return;
      }

      // 9. Multi-item Add Command (e.g., "Add 2 milk and 1 sugar")
      const clauses = text
        .split(/\s*(?:,|&|\band\b|\bplus\b|\bமற்றும்\b)\s*/i)
        .map((s) => s.trim())
        .filter(Boolean);

      const added = [];
      const notFound = [];

      clauses.forEach((cl) => {
        const { qty, itemText } = parseQtyAndClean(cl);
        if (!itemText) return;
        const matches = findMatchingProducts(itemText, products, productName);
        if (matches.length > 0) {
          const p = matches[0];
          if (Number(p.availableStock || 0) > 0) {
            for (let i = 0; i < qty; i += 1) {
              onAddProduct?.(p);
            }
            const rInfo = parseRackInfo(p);
            added.push({
              name: productName ? productName(p) : p.name,
              qty,
              price: p.sellingPrice,
              rack: rInfo.isAssigned ? rInfo.positionText : null,
            });
          } else {
            notFound.push(`${productName ? productName(p) : p.name} (out of stock)`);
          }
        } else {
          notFound.push(itemText);
        }
      });

      if (added.length > 0) {
        const addedStr = added
          .map((a) => `${a.qty} × ${a.name}${a.rack ? ` (${a.rack})` : ''}`)
          .join(', ');
        const reply =
          lang === 'ta'
            ? `சேர்க்கப்பட்டது: ${addedStr}.${notFound.length ? ` கிடைக்கவில்லை: ${notFound.join(', ')}.` : ''}`
            : `Added ${addedStr} to your bag.${notFound.length ? ` Could not find: ${notFound.join(', ')}.` : ''} Anything else?`;
        pushMsg('assistant', reply);
        return;
      }

      // Fallback helpful prompt
      pushMsg(
        'assistant',
        lang === 'ta'
          ? 'மன்னிக்கவும், புரியவில்லை. "2 சர்க்கரை சேர்", "அரிசி விலை என்ன?", அல்லது "பட்டியல் ஸ்கேன்" என்று முயற்சிக்கவும்.'
          : 'Sorry, I did not catch a product name. Try "Add 2 sugar", "Where is rice?", "Checkout", or "Scan list".'
      );
    },
    [
      lang,
      products,
      categories,
      tray,
      totalAmount,
      productName,
      categoryName,
      onAddProduct,
      onRemoveProduct,
      onClearTray,
      onFilterCategory,
      onSearch,
      onCheckout,
      onSetPayMethod,
      onOpenScanner,
      onClose,
      pushMsg,
    ]
  );

  handleCommandRef.current = processCommand;

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
    setInterimText('');
  }, []);

  const startListening = useCallback(() => {
    if (typeof window === 'undefined') return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setSpeechSupported(false);
      return;
    }

    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }

    const rec = new SR();
    rec.lang = lang === 'ta' ? 'ta-IN' : 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setListening(true);
      setInterimText('');
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalTxt = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        if (res.isFinal) finalTxt += res[0].transcript;
        else interim += res[0].transcript;
      }
      setInterimText(interim);
      if (finalTxt.trim()) {
        setInterimText('');
        handleCommandRef.current?.(finalTxt.trim());
      }
    };

    rec.onerror = () => {
      setListening(false);
      setInterimText('');
    };

    rec.onend = () => {
      setListening(false);
      setInterimText('');
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }, [lang]);

  useEffect(() => {
    if (!open) {
      stopListening();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    }
  }, [open, stopListening]);

  if (!open) return null;

  const quickChips =
    lang === 'ta'
      ? ['2 பால் சேர்', 'அரிசி விலை என்ன?', 'ரேக் எண் எங்கே?', 'என் கூடை', 'பில் போடு', 'பட்டியல் ஸ்கேன்']
      : ['Add 2 milk', 'Price of rice', 'Where is turmeric?', 'What is in my cart?', 'Pay with UPI', 'Scan list'];

  return (
    <div
      className="absolute inset-0 z-40 bg-black/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl bg-[#FFFCDD] border-2 border-[#15291D] shadow-2xl flex flex-col max-h-[88%] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#15291D] text-[#FFFCDD] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="h-8 w-8 rounded-full bg-[#D4E664] text-[#15291D] flex items-center justify-center shrink-0">
              <Sparkles className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold truncate">
                {lang === 'ta' ? 'குரல் உதவியாளர் (Kiosk AI)' : 'Kiosk Voice Assistant'}
              </div>
              <div className="text-[10px] text-[#D4E664]">
                {listening
                  ? lang === 'ta' ? 'கேட்டுக்கொண்டிருக்கிறேன்...' : 'Listening...'
                  : lang === 'ta' ? 'ஆங்கிலம் / தமிழ் / Tanglish' : 'Offline Browser Voice · EN / TA'}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMuted((m) => !m);
                if (!muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
              }}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
              title={muted ? 'Unmute Voice' : 'Mute Voice'}
            >
              {muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Conversation */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#FFFCDD]">
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-xs ${
                  m.role === 'user'
                    ? 'bg-[#15291D] text-[#D4E664] font-semibold rounded-br-sm'
                    : 'bg-[#FFFFF5] border border-[#DDDAA6] text-[#15291D] rounded-bl-sm'
                }`}
              >
                {m.text}
              </div>
            </div>
          ))}
          {interimText && (
            <div className="flex justify-end">
              <div className="max-w-[85%] rounded-2xl px-3.5 py-2 text-xs italic bg-[#15291D]/70 text-[#D4E664]">
                “{interimText}...”
              </div>
            </div>
          )}
          <div ref={scrollEndRef} />
        </div>

        {/* Quick Voice Command Chips */}
        <div className="px-3 py-2 border-t border-[#DDDAA6] bg-[#F3F0C8] flex items-center gap-1.5 overflow-x-auto sf-no-scrollbar shrink-0">
          {quickChips.map((chip) => (
            <button
              key={chip}
              type="button"
              onClick={() => processCommand(chip)}
              className="px-2.5 py-1 rounded-full bg-[#FFFFF5] border border-[#DDDAA6] hover:border-[#15291D] text-[11px] font-semibold text-[#15291D] whitespace-nowrap cursor-pointer shrink-0"
            >
              {chip}
            </button>
          ))}
        </div>

        {/* Live Tray Bar */}
        {tray.length > 0 && (
          <div className="px-3.5 py-1.5 bg-[#E8F5E9] border-t border-emerald-200 flex items-center justify-between text-[11px] text-emerald-900 shrink-0">
            <span className="inline-flex items-center gap-1.5 font-bold">
              <ShoppingBag className="h-3.5 w-3.5" />
              {tray.reduce((s, it) => s + it.quantity, 0)} items · {formatINR(totalAmount)}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClearTray}
                className="inline-flex items-center gap-0.5 text-rose-600 font-semibold cursor-pointer"
              >
                <Trash2 className="h-3 w-3" /> Clear
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose?.();
                  onCheckout?.();
                }}
                className="px-2.5 py-0.5 rounded-full bg-emerald-600 text-white font-bold cursor-pointer"
              >
                Checkout
              </button>
            </div>
          </div>
        )}

        {/* Controls: Big Mic Button + Text Fallback */}
        <div className="p-3 border-t border-[#DDDAA6] bg-[#FFFCDD] space-y-2 shrink-0">
          {!speechSupported && (
            <div className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
              Voice recognition is not supported in this browser. Type your command below or use Chrome/Edge.
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={listening ? stopListening : startListening}
              className={`h-11 w-11 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-all shadow-md ${
                listening
                  ? 'bg-rose-600 text-white ring-4 ring-rose-500/30 animate-pulse'
                  : 'bg-[#15291D] text-[#D4E664] hover:brightness-110'
              }`}
              title={listening ? 'Stop Listening' : 'Tap to Speak'}
            >
              {listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
            </button>

            <form
              className="flex-1 flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (!inputText.trim()) return;
                processCommand(inputText.trim());
                setInputText('');
              }}
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  lang === 'ta' ? 'பேசவும் அல்லது இங்கே தட்டச்சு செய்யவும்...' : 'Tap mic to speak or type command...'
                }
                className="flex-1 rounded-full border border-[#DDDAA6] bg-[#FFFFF5] px-3.5 py-2.5 text-xs outline-none focus:border-[#15291D]"
              />
              <button
                type="submit"
                className="h-10 w-10 rounded-full bg-[#10B981] text-white flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#059669]"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
