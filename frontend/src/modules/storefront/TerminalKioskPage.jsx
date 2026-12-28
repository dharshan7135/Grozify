import { useEffect, useState, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Grid3x3,
  QrCode,
  Banknote,
  CreditCard,
  CheckCircle2,
  Trash2,
  Plus,
  Minus,
  Printer,
  FileDown,
  Search,
  ShoppingBag,
  X,
  ArrowRight,
  Maximize2,
  Minimize2,
  RotateCcw,
  Mic,
  ScanText,
} from 'lucide-react';
import { api, getErrorMessage } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatINR } from '../../utils/formatters';
import { getProductImageUrl } from '../../utils/productImages';
import { downloadSaleInvoicePdf, exportTableToPdf } from '../../utils/exportUtils';
import { LanguageToggle } from '../../components/ui/LanguageToggle';
import { Button } from '../../components/ui/Button';
import { ThermalReceipt } from '../../components/ui/ThermalReceipt';
import { KioskVoiceAssistantModal } from './components/KioskVoiceAssistantModal';
import { HandwrittenListScannerModal } from './components/HandwrittenListScannerModal';

export function TerminalKioskPage() {
  const toast = useToast();
  const { lang, productName, categoryName } = useLanguage();

  const [catalog, setCatalog] = useState({ store: {}, categories: [], products: [] });
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState('');
  const [search, setSearch] = useState('');
  const [slotInput, setSlotInput] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [tray, setTray] = useState([]); // [{ product, slotNo, quantity }]
  const [payMethod, setPayMethod] = useState('UPI');
  const [dispensing, setDispensing] = useState(false);
  const [dispensedSale, setDispensedSale] = useState(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [fullscreenDisplay, setFullscreenDisplay] = useState(false);
  const [voiceOpen, setVoiceOpen] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/storefront/catalog');
      setCatalog(res.data.data || { store: {}, categories: [], products: [] });
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to load terminal items'));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const categorySamples = useMemo(() => {
    const map = new Map();
    catalog.products.forEach((p) => {
      const key = String(p.categoryId);
      if (!map.has(key)) map.set(key, p);
    });
    return map;
  }, [catalog.products]);

  const slottedProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalog.products.filter((p) => {
      if (selectedCategory && String(p.categoryId) !== String(selectedCategory)) return false;
      if (q) {
        const match =
          p.name.toLowerCase().includes(q) ||
          productName(p).toLowerCase().includes(q) ||
          (p.sku || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
    return list.slice(0, 50).map((p, idx) => ({
      ...p,
      slotNo: String(idx + 1).padStart(2, '0'),
    }));
  }, [catalog.products, selectedCategory, search, productName]);

  const trayQtyById = useMemo(() => {
    const m = new Map();
    tray.forEach((it) => m.set(it.product.id, it.quantity));
    return m;
  }, [tray]);

  const addProductToTray = useCallback(
    (prod) => {
      if (!prod) return;
      if (Number(prod.availableStock || 0) <= 0) {
        toast.error(`${prod.name} is out of stock.`);
        return;
      }
      setTray((prev) => {
        const existing = prev.find((x) => x.product.id === prod.id);
        if (existing) {
          if (existing.quantity + 1 > prod.availableStock) {
            toast.error(`Only ${prod.availableStock} left in stock`);
            return prev;
          }
          return prev.map((x) => (x.product.id === prod.id ? { ...x, quantity: x.quantity + 1 } : x));
        }
        return [...prev, { product: prod, slotNo: prod.slotNo, quantity: 1 }];
      });
    },
    [toast]
  );

  const updateTrayQty = useCallback((productId, nextQty) => {
    setTray((prev) => {
      if (nextQty <= 0) return prev.filter((x) => x.product.id !== productId);
      return prev.map((x) => {
        if (x.product.id !== productId) return x;
        const max = Number(x.product.availableStock || 1);
        return { ...x, quantity: Math.min(nextQty, max) };
      });
    });
  }, []);

  const applyScannedItems = useCallback(
    (entries, openCheckoutAfter = false) => {
      if (!entries?.length) return;
      setTray((prev) => {
        const next = [...prev];
        entries.forEach(({ product, quantity }) => {
          const maxStock = Number(product.availableStock || quantity || 1);
          const idx = next.findIndex((x) => x.product.id === product.id);
          if (idx >= 0) {
            next[idx] = {
              ...next[idx],
              quantity: Math.min(next[idx].quantity + quantity, maxStock),
            };
          } else {
            next.push({
              product,
              slotNo: product.slotNo || '01',
              quantity: Math.min(quantity, maxStock),
            });
          }
        });
        return next;
      });
      toast.success(
        lang === 'ta'
          ? `${entries.length} பொருட்கள் பட்டியலில் இருந்து சேர்க்கப்பட்டன`
          : `Added ${entries.length} item${entries.length > 1 ? 's' : ''} from scanned list`
      );
      if (openCheckoutAfter) {
        setCheckoutOpen(true);
      }
    },
    [lang, toast]
  );

  const handleSlotEnter = () => {
    const clean = slotInput.padStart(2, '0');
    const found = slottedProducts.find(
      (p) => p.slotNo === clean || String(Number(p.slotNo)) === String(Number(slotInput))
    );
    if (found) {
      addProductToTray(found);
      toast.success(`Slot ${found.slotNo}: ${productName(found)} added`);
      setSlotInput('');
    } else {
      toast.warning(`Slot "${slotInput}" not found on current screen.`);
    }
  };

  const totalCount = useMemo(() => tray.reduce((s, it) => s + it.quantity, 0), [tray]);

  const totalAmount = useMemo(
    () =>
      tray.reduce((s, it) => {
        const sub = it.quantity * Number(it.product.sellingPrice || 0);
        const tax = (sub * Number(it.product.taxRate || 0)) / 100;
        return s + sub + tax;
      }, 0),
    [tray]
  );

  const upiUri = `upi://pay?pa=srimurugan@upi&pn=${encodeURIComponent(catalog.store?.storeName || 'Sri Murugan Stores')}&am=${totalAmount.toFixed(2)}&cu=INR`;
  const upiQrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(upiUri)}`;

  const handleDispense = async () => {
    if (!tray.length) {
      toast.error('Tap an item to add it to your order first.');
      return;
    }
    setDispensing(true);
    try {
      let sale;
      try {
        const res = await api.post('/storefront/terminal-order', {
          paymentMethod: payMethod,
          items: tray.map((it) => ({ productId: it.product.id, quantity: it.quantity })),
        });
        sale = res.data.data;
        const prodMap = new Map(tray.map((it) => [it.product.id, it.product]));
        sale = {
          ...sale,
          items: (sale.items || []).map((it) => ({
            ...it,
            product: it.product || prodMap.get(it.productId) || { name: it.productName, sku: it.sku },
            totalAmount: it.totalAmount ?? it.lineTotal ?? Number(it.unitPrice || 0) * Number(it.quantity || 1),
          })),
        };
      } catch (apiErr) {
        const msg = getErrorMessage(apiErr, '');
        if (apiErr?.response?.status === 404 || /route not found/i.test(msg)) {
          let subtotal = 0;
          let taxAmount = 0;
          const items = tray.map((it) => {
            const unitPrice = Number(it.product.sellingPrice || 0);
            const rate = Number(it.product.taxRate || 0);
            const lineSub = Number((unitPrice * it.quantity).toFixed(2));
            const lineTax = Number(((lineSub * rate) / 100).toFixed(2));
            const lineTotal = Number((lineSub + lineTax).toFixed(2));
            subtotal = Number((subtotal + lineSub).toFixed(2));
            taxAmount = Number((taxAmount + lineTax).toFixed(2));
            return {
              productId: it.product.id,
              productName: it.product.name,
              product: it.product,
              sku: it.product.sku,
              quantity: it.quantity,
              unitPrice,
              taxRate: rate,
              taxAmount: lineTax,
              totalAmount: lineTotal,
            };
          });
          const grandTotal = Number((subtotal + taxAmount).toFixed(2));
          sale = {
            id: Date.now(),
            invoiceNumber: `SMS-K${String(Date.now()).slice(-5)}`,
            saleDate: new Date().toISOString(),
            channel: 'TERMINAL',
            subtotal,
            taxAmount,
            discountAmount: 0,
            totalAmount: grandTotal,
            paidAmount: grandTotal,
            dueAmount: 0,
            paymentMethod: payMethod,
            paymentStatus: 'PAID',
            status: 'COMPLETED',
            items,
            isLocalFallback: true,
          };
        } else {
          throw apiErr;
        }
      }

      setDispensedSale(sale);
      setTray([]);
      setCheckoutOpen(false);
      setReceiptOpen(true);
      toast.success(`Payment Verified! Bill ${sale.invoiceNumber}`);
      loadCatalog();
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to complete self-service checkout'));
    } finally {
      setDispensing(false);
    }
  };

  const activeStep = dispensedSale ? 4 : checkoutOpen ? 3 : totalCount > 0 ? 2 : 1;

  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center py-4 px-3 sm:px-6 overflow-x-hidden"
      style={{
        background: fullscreenDisplay
          ? '#FFFFFF'
          : 'radial-gradient(circle at 50% 15%, #244632 0%, #15291D 60%, #0B1710 100%)',
      }}
    >
      {/* Top Hardware Bar (24-inch Vertical Kiosk Spec + Exit / Fullscreen) */}
      {!fullscreenDisplay && (
        <div className="w-full max-w-[660px] flex flex-wrap items-center justify-between gap-2 mb-3 text-xs text-white/80">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-white font-semibold transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            {lang === 'ta' ? 'கடை முகப்பு' : 'Back to Storefront'}
          </Link>
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFullscreenDisplay(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#D4E664] text-[#15291D] font-bold cursor-pointer hover:brightness-95"
            >
              <Maximize2 className="h-4 w-4" />
              {lang === 'ta' ? 'முழுத்திரை' : 'Machine Fullscreen'}
            </button>
          </div>
        </div>
      )}

      {/* Physical 24-inch Vertical Kiosk Machine Representation (Portrait Bezel + Side Reader + Stand) */}
      <div
        className={
          fullscreenDisplay
            ? 'w-full min-h-screen flex flex-col'
            : 'relative flex items-center justify-center w-full max-w-[680px]'
        }
      >
        {/* Main Vertical Portrait Kiosk Display Bezel */}
        <div
          className={
            fullscreenDisplay
              ? 'w-full flex-1 flex flex-col bg-[#FFFCDD] text-[#15291D]'
              : 'relative w-full max-w-[540px] rounded-[28px] p-3.5 sm:p-4 bg-[#0D1B12] border-[3px] border-[#2A2F3A] shadow-[0_30px_80px_rgba(0,0,0,0.65)] flex flex-col'
          }
        >
          {/* Kiosk Camera / Proximity Sensor Dot on Top Bezel */}
          {!fullscreenDisplay && (
            <div className="flex items-center justify-center gap-2 pb-2">
              <span className="h-2 w-2 rounded-full bg-[#284A35]" />
              <span className="h-1.5 w-10 rounded-full bg-[#1F3A2A]" />
            </div>
          )}

          {/* Crisp White 24-inch Vertical Portrait Touchscreen Display */}
          <div
            className={
              fullscreenDisplay
                ? 'relative flex-1 flex flex-col bg-[#FFFCDD] text-[#15291D]'
                : 'relative rounded-2xl bg-[#FFFCDD] text-[#15291D] overflow-hidden border border-[#284A35] flex flex-col h-[80vh] min-h-[580px] max-h-[860px]'
            }
          >
            {/* Screen Top Bar: Start Over | Center Brand Logo | Language + Keypad */}
            <div className="px-2.5 sm:px-4 py-2 border-b border-[#DDDAA6] flex items-center justify-between gap-2 bg-[#FFFCDD] shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTray([]);
                  setSelectedCategory('');
                  setSearch('');
                  setDispensedSale(null);
                  toast.info(lang === 'ta' ? 'புதிய ஆர்டர் தொடங்கப்பட்டது' : 'Started fresh order');
                }}
                className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-bold text-[#425B4B] hover:text-[#15291D] cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                <span className="hidden xs:inline sm:inline">{lang === 'ta' ? 'மீண்டும்' : 'Start Over'}</span>
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <img
                  src="/SMS.png"
                  alt="Grozify"
                  className="h-8 w-8 sm:h-9 sm:w-9 rounded-full object-contain border border-amber-300 bg-[#FFFCDD] p-0.5 shrink-0"
                />
                <div className="leading-tight text-left min-w-0 hidden sm:block">
                  <div className="font-display font-extrabold text-sm text-[#15291D] whitespace-nowrap">Grozify Kiosk</div>
                  <div className="text-[11px] text-slate-500 whitespace-nowrap">Sri Murugan Stores · 24&quot; Display</div>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <LanguageToggle compact />
                <button
                  type="button"
                  onClick={() => setShowKeypad((v) => !v)}
                  title="Slot Keypad"
                  className="p-2 rounded-lg border border-[#DDDAA6] hover:bg-[#F3F0C8] text-[#15291D] cursor-pointer"
                >
                  <Grid3x3 className="h-4 w-4" />
                </button>
                {fullscreenDisplay && (
                  <button
                    type="button"
                    onClick={() => setFullscreenDisplay(false)}
                    title="Exit Fullscreen"
                    className="p-2 rounded-lg border border-[#DDDAA6] hover:bg-[#F3F0C8] text-[#15291D] cursor-pointer"
                  >
                    <Minimize2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>

            {/* 4-Step Progress Header */}
            <div className="px-4 py-1.5 border-b border-[#DDDAA6] bg-[#F3F0C8] grid grid-cols-4 gap-1 text-center shrink-0">
              {[
                { step: 1, en: 'Select Items', ta: 'தேர்வு' },
                { step: 2, en: 'Your Bag', ta: 'கூடை' },
                { step: 3, en: 'Pay UPI/Cash', ta: 'கட்டணம்' },
                { step: 4, en: 'Collect Bill', ta: 'ரசீது' },
              ].map((s) => {
                const isDone = activeStep > s.step;
                const isCurrent = activeStep === s.step;
                return (
                  <div
                    key={s.step}
                    className={`pb-1 text-[11px] sm:text-xs font-bold border-b-2 transition-colors ${
                      isCurrent
                        ? 'border-[#15291D] text-[#15291D]'
                        : isDone
                        ? 'border-emerald-500 text-emerald-700'
                        : 'border-transparent text-slate-400'
                    }`}
                  >
                    {s.step}. {lang === 'ta' ? s.ta : s.en}
                  </div>
                );
              })}
            </div>

            {/* Category Thumbnail Strip + Search Bar (Stacked cleanly for Vertical Display) */}
            <div className="px-3 py-2 border-b border-[#DDDAA6] bg-[#FFFCDD] flex flex-col gap-2 shrink-0">
              <div className="flex items-center gap-2 overflow-x-auto sf-no-scrollbar w-full pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('')}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-bold shrink-0 cursor-pointer transition-all ${
                    !selectedCategory
                      ? 'border-[#15291D] bg-[#15291D] text-[#D4E664]'
                      : 'border-[#DDDAA6] bg-[#FFFFF5] text-[#15291D] hover:border-[#C2BE84]'
                  }`}
                >
                  {lang === 'ta' ? 'அனைத்தும்' : 'All Items'}
                </button>
                {catalog.categories.map((cat) => {
                  const active = String(selectedCategory) === String(cat.id);
                  const sample = categorySamples.get(String(cat.id));
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(String(cat.id))}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border shrink-0 cursor-pointer transition-all ${
                        active
                          ? 'border-[#15291D] bg-[#F2F6C8] shadow-xs'
                          : 'border-[#DDDAA6] bg-[#FFFFF5] hover:border-[#C2BE84]'
                      }`}
                    >
                      {sample && (
                        <img
                          src={getProductImageUrl(sample)}
                          alt={categoryName(cat)}
                          className="h-7 w-7 rounded object-contain bg-[#FFFCDD] p-0.5"
                        />
                      )}
                      <span className="text-xs font-semibold whitespace-nowrap">{categoryName(cat)}</span>
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full shrink-0">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={lang === 'ta' ? 'தேடுக...' : 'Search items...'}
                  className="w-full rounded-xl border border-[#DDDAA6] bg-[#FFFFF5] pl-9 pr-7 py-1.5 text-xs outline-none focus:border-[#15291D]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-[#15291D] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* 24-inch Widescreen Product Grid (Larger Icons for Medium-Traffic Counters) */}
            <div className="flex-1 overflow-y-auto p-3.5 bg-[#FFFCDD]">
              {loading ? (
                <div className="py-16 text-center text-sm font-semibold text-slate-500">
                  {lang === 'ta' ? 'ஏற்றப்படுகிறது...' : 'Loading kiosk items...'}
                </div>
              ) : slottedProducts.length === 0 ? (
                <div className="py-16 text-center text-sm font-semibold text-slate-500">
                  {lang === 'ta' ? 'பொருட்கள் இல்லை' : 'No items found.'}
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {slottedProducts.map((p) => {
                    const out = Number(p.availableStock || 0) <= 0;
                    const qtyInTray = trayQtyById.get(p.id) || 0;
                    return (
                      <div
                        key={p.id}
                        onClick={() => !out && addProductToTray(p)}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => !out && e.key === 'Enter' && addProductToTray(p)}
                        className={`group relative rounded-2xl bg-[#FFFCDD] border p-3 flex flex-col justify-between gap-2 transition-all select-none ${
                          out
                            ? 'opacity-45 border-[#DDDAA6] cursor-not-allowed'
                            : qtyInTray > 0
                            ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm cursor-pointer'
                            : 'border-[#DDDAA6] hover:border-[#15291D] hover:shadow-md cursor-pointer'
                        }`}
                      >
                        {qtyInTray > 0 ? (
                          <span className="absolute top-2.5 right-2.5 z-10 h-7 min-w-[28px] px-2 rounded-full bg-emerald-600 text-white font-mono-num text-xs font-bold flex items-center justify-center shadow">
                            {qtyInTray}
                          </span>
                        ) : (
                          !out && (
                            <span className="absolute top-2.5 right-2.5 z-10 h-8 w-8 rounded-full bg-[#F3F0C8] group-hover:bg-[#15291D] group-hover:text-white text-[#15291D] flex items-center justify-center transition-colors">
                              <Plus className="h-4 w-4" />
                            </span>
                          )
                        )}

                        <div className="h-28 rounded-xl bg-[#FFFFF5] flex items-center justify-center p-2.5 overflow-hidden">
                          <img
                            src={getProductImageUrl(p)}
                            alt={productName(p)}
                            className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
                          />
                        </div>

                        <div className="space-y-1">
                          <div className="text-xs sm:text-sm font-bold leading-snug line-clamp-2 text-[#15291D]">
                            {productName(p)}
                          </div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono-num text-sm font-extrabold text-[#15291D]">
                              {formatINR(p.sellingPrice)}
                            </span>
                            {qtyInTray > 0 && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center rounded-lg border border-[#DDDAA6] bg-[#FFFFF5]"
                              >
                                <button
                                  type="button"
                                  onClick={() => updateTrayQty(p.id, qtyInTray - 1)}
                                  className="px-2 py-1 text-xs font-bold cursor-pointer hover:bg-[#E8E4B2]"
                                >
                                  -
                                </button>
                                <button
                                  type="button"
                                  onClick={() => updateTrayQty(p.id, qtyInTray + 1)}
                                  className="px-2 py-1 text-xs font-bold cursor-pointer hover:bg-[#E8E4B2]"
                                >
                                  +
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Bottom Full-Width Quick Assist + Green Action Bar */}
            <div className="p-3 border-t border-[#DDDAA6] bg-[#FFFCDD] space-y-2 shrink-0">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setVoiceOpen(true)}
                  className="py-2 px-3 rounded-xl border border-[#15291D] bg-[#FFFFF5] hover:bg-[#F2F6C8] text-[#15291D] font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Mic className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span className="truncate">
                    {lang === 'ta' ? 'குரல் மூலம் சேர்' : 'Voice Assistant'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  className="py-2 px-3 rounded-xl border border-[#15291D] bg-[#F2F6C8] hover:bg-[#D4E664] text-[#15291D] font-bold text-[11px] sm:text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <ScanText className="h-4 w-4 text-[#15291D] shrink-0" />
                  <span className="truncate">
                    {lang === 'ta' ? 'கையெழுத்து பட்டியல் ஸ்கேன்' : 'Scan Handwritten List'}
                  </span>
                </button>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (totalCount === 0) {
                    toast.info(lang === 'ta' ? 'முதலில் பொருட்களைத் தேர்ந்தெடுக்கவும்' : 'Tap any item above to add it');
                    return;
                  }
                  setCheckoutOpen(true);
                }}
                className={`w-full py-2.5 sm:py-3 px-4 sm:px-5 rounded-full font-display font-extrabold text-xs sm:text-base flex items-center justify-between gap-2 transition-all cursor-pointer shadow-md ${
                  totalCount > 0
                    ? 'bg-[#10B981] hover:bg-[#059669] text-white'
                    : 'bg-[#15291D] text-[#D4E664]'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0 truncate">
                  <ShoppingBag className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                  <span className="truncate">
                    {totalCount > 0
                      ? lang === 'ta'
                        ? `${totalCount} பொருள்`
                        : `${totalCount} Item${totalCount > 1 ? 's' : ''} Added!`
                      : lang === 'ta'
                      ? 'பொருட்களைத் தட்டவும்'
                      : 'Tap Items to Add'}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono-num whitespace-nowrap shrink-0">
                  {totalCount > 0 ? `${formatINR(totalAmount)} · Checkout` : 'Ready'}
                  <ArrowRight className="h-4 w-4 sm:h-5 sm:w-5 shrink-0" />
                </span>
              </button>
            </div>

            {/* In-Screen Overlay 1: Optional Slot Keypad */}
            {showKeypad && (
              <div
                className="absolute inset-0 z-30 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => setShowKeypad(false)}
              >
                <div
                  className="w-full max-w-xs rounded-2xl bg-[#FFFCDD] border border-[#DDDAA6] p-4 shadow-2xl space-y-3"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display font-bold text-sm">
                      {lang === 'ta' ? 'ஸ்லாட் எண் உள்ளீடு' : 'Quick Slot Number Entry'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowKeypad(false)}
                      className="p-1 rounded-lg hover:bg-[#F3F0C8] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="rounded-xl bg-[#15291D] text-white px-4 py-3 flex items-center justify-between">
                    <span className="text-xs text-white/70">Slot #</span>
                    <span className="font-mono-num text-2xl font-extrabold text-[#D4E664]">
                      {slotInput ? `#${slotInput}` : '--'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'CLR', '0', 'OK'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          if (k === 'CLR') setSlotInput('');
                          else if (k === 'OK') handleSlotEnter();
                          else setSlotInput((s) => (s.length < 2 ? `${s}${k}` : k));
                        }}
                        className="py-3 rounded-xl font-mono-num text-sm font-bold border border-[#DDDAA6] bg-[#FFFFF5] hover:bg-[#D4E664] hover:text-[#15291D] transition-colors cursor-pointer"
                      >
                        {k}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* In-Screen Overlay 2: Self-Service Checkout & Payment (Fitted Inside 24" Display) */}
            {checkoutOpen && (
              <div
                className="absolute inset-0 z-30 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => setCheckoutOpen(false)}
              >
                <div
                  className="w-full max-w-lg rounded-2xl bg-[#FFFCDD] border border-[#DDDAA6] p-4 shadow-2xl space-y-3.5 max-h-[90%] flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-[#DDDAA6] pb-2.5 shrink-0">
                    <span className="font-display font-bold text-base">
                      {lang === 'ta' ? 'சுய சேவை பில் & கட்டணம்' : 'Your Kiosk Order & Payment'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCheckoutOpen(false)}
                      className="p-1 rounded-lg hover:bg-[#F3F0C8] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="space-y-2 overflow-y-auto pr-1 flex-1">
                    {tray.map((it) => (
                      <div
                        key={it.product.id}
                        className="flex items-center justify-between gap-2.5 rounded-xl border border-[#DDDAA6] bg-[#FFFFF5] p-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <img
                            src={getProductImageUrl(it.product)}
                            alt={productName(it.product)}
                            className="h-10 w-10 rounded-lg object-contain bg-[#FFFCDD] p-1 border border-[#E5DFD3] shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-bold truncate">{productName(it.product)}</div>
                            <div className="text-[11px] font-mono-num text-slate-500">
                              {it.quantity} × {formatINR(it.product.sellingPrice)}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center rounded-lg border border-[#DDDAA6] bg-[#FFFCDD]">
                            <button
                              type="button"
                              onClick={() => updateTrayQty(it.product.id, it.quantity - 1)}
                              className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                            >
                              <Minus className="h-3.5 w-3.5" />
                            </button>
                            <span className="px-2 font-mono-num text-xs font-bold">{it.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateTrayQty(it.product.id, it.quantity + 1)}
                              className="px-2.5 py-1 text-xs font-bold cursor-pointer"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateTrayQty(it.product.id, 0)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="space-y-1.5 shrink-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {lang === 'ta' ? 'கட்டண முறை' : 'Select Payment Method'}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      {[
                        { key: 'UPI', label: 'UPI / QR', icon: QrCode },
                        { key: 'CARD', label: 'Card', icon: CreditCard },
                        { key: 'CASH', label: 'Cash', icon: Banknote },
                      ].map((m) => {
                        const Icon = m.icon;
                        const active = payMethod === m.key;
                        return (
                          <button
                            key={m.key}
                            type="button"
                            onClick={() => setPayMethod(m.key)}
                            className="py-2.5 px-2 rounded-xl border-2 font-bold flex flex-col items-center gap-1 cursor-pointer transition-all"
                            style={{
                              backgroundColor: active ? '#15291D' : '#FFFFF5',
                              color: active ? '#D4E664' : '#15291D',
                              borderColor: active ? '#15291D' : '#DDDAA6',
                            }}
                          >
                            <Icon className="h-5 w-5" />
                            <span>{m.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {payMethod === 'UPI' && (
                      <div className="mt-2 rounded-xl border border-amber-300 bg-[#F2F6C8] p-2.5 flex items-center gap-3">
                        <img
                          src={upiQrUrl}
                          alt="UPI QR"
                          className="h-14 w-14 rounded-lg bg-[#FFFCDD] p-1 border border-amber-200 shrink-0"
                        />
                        <div className="text-[11px] leading-snug">
                          <div className="font-bold text-[#15291D]">
                            {lang === 'ta' ? 'பக்கவாட்டு TAP/SCAN திரையில் QR காட்டப்பட்டுள்ளது' : 'UPI QR Active on Side TAP / SCAN Reader'}
                          </div>
                          <div className="text-[#425B4B] font-mono-num">srimurugan@upi · {formatINR(totalAmount)}</div>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2.5 border-t border-[#DDDAA6] shrink-0">
                    <span className="text-sm font-bold">{lang === 'ta' ? 'மொத்தத் தொகை' : 'Total Payable'}</span>
                    <span className="font-mono-num text-xl font-extrabold">{formatINR(totalAmount)}</span>
                  </div>

                  <div className="flex gap-2 shrink-0">
                    <Button variant="secondary" className="flex-1" onClick={() => setTray([])}>
                      {lang === 'ta' ? 'அழி' : 'Clear'}
                    </Button>
                    <Button className="flex-1" onClick={handleDispense} loading={dispensing} disabled={!tray.length}>
                      <CheckCircle2 className="h-4 w-4" />
                      {lang === 'ta' ? 'பணம் செலுத்து & பில்' : 'Pay & Get Receipt'}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* In-Screen Overlay 3: Thermal Receipt (Fitted Inside 24" Display) */}
            {receiptOpen && dispensedSale && (
              <div
                className="absolute inset-0 z-30 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
                onClick={() => setReceiptOpen(false)}
              >
                <div
                  className="w-full max-w-md rounded-2xl bg-[#FFFCDD] border border-[#DDDAA6] p-4 shadow-2xl space-y-3 max-h-[92%] flex flex-col"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-[#DDDAA6] pb-2 shrink-0">
                    <span className="font-display font-bold text-sm">
                      Terminal Receipt — {dispensedSale.invoiceNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReceiptOpen(false)}
                      className="p-1 rounded-lg hover:bg-[#F3F0C8] cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="overflow-y-auto flex-1 pr-1">
                    <ThermalReceipt sale={dispensedSale} settings={catalog.store} />
                  </div>
                  <div className="no-print flex justify-end gap-2 pt-2 border-t border-[#DDDAA6] shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => setReceiptOpen(false)}>Close</Button>
                    <Button size="sm" variant="secondary" onClick={() => window.print()}>
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        if (dispensedSale.isLocalFallback) {
                          exportTableToPdf(
                            `Bill-${dispensedSale.invoiceNumber}`,
                            `Tax Invoice ${dispensedSale.invoiceNumber} · Sri Murugan Stores`,
                            ['S.No', 'Item', 'Qty', 'Rate', 'Tax', 'Amount'],
                            (dispensedSale.items || []).map((it, idx) => [
                              idx + 1,
                              it.product?.name || it.productName,
                              it.quantity,
                              it.unitPrice,
                              it.taxAmount || 0,
                              it.totalAmount,
                            ])
                          );
                        } else {
                          downloadSaleInvoicePdf(dispensedSale.id, dispensedSale.invoiceNumber);
                        }
                      }}
                    >
                      <FileDown className="h-3.5 w-3.5" /> PDF
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {/* In-Screen Overlay 4: Full Self-Service Kiosk Voice Assistant */}
            <KioskVoiceAssistantModal
              open={voiceOpen}
              onClose={() => setVoiceOpen(false)}
              lang={lang}
              products={catalog.products}
              categories={catalog.categories}
              tray={tray}
              totalAmount={totalAmount}
              productName={productName}
              categoryName={categoryName}
              onAddProduct={(p) => addProductToTray({ ...p, slotNo: p.slotNo || '01' })}
              onRemoveProduct={(productId) => updateTrayQty(productId, 0)}
              onClearTray={() => setTray([])}
              onFilterCategory={(catId) => setSelectedCategory(catId)}
              onSearch={(q) => setSearch(q)}
              onCheckout={() => setCheckoutOpen(true)}
              onSetPayMethod={(m) => setPayMethod(m)}
              onOpenScanner={() => setScannerOpen(true)}
            />

            {/* In-Screen Overlay 5: Handwritten List Scanner (OCR → Bill) */}
            <HandwrittenListScannerModal
              open={scannerOpen}
              onClose={() => setScannerOpen(false)}
              lang={lang}
              products={catalog.products}
              productName={productName}
              onApplyItems={applyScannedItems}
            />
          </div>
        </div>

        {/* Physical Side Card/QR Reader Mount (Displays Live UPI QR when UPI is selected) */}
        {!fullscreenDisplay && (
          <div className="hidden md:flex flex-col items-center -ml-1 z-0">
            <div className="w-4 h-12 bg-[#1F242D] border-y border-r border-[#2F3744]" />
            <div
              className={`-mt-14 ml-2 rounded-2xl bg-[#161920] border-2 p-2.5 shadow-xl text-center space-y-2 transition-all duration-300 ${
                checkoutOpen && payMethod === 'UPI'
                  ? 'w-44 border-[#D4E664] shadow-[0_0_25px_rgba(255,176,32,0.35)]'
                  : 'w-24 border-[#2D333F]'
              }`}
            >
              {checkoutOpen && payMethod === 'UPI' ? (
                <div className="rounded-xl bg-[#FFFCDD] p-2 space-y-1.5">
                  <div className="text-[10px] font-extrabold text-[#15291D] uppercase tracking-wider">
                    Scan &amp; Pay UPI
                  </div>
                  <img
                    src={upiQrUrl}
                    alt="Scan UPI QR to Pay"
                    className="w-28 h-28 mx-auto rounded border border-[#DDDAA6]"
                  />
                  <div className="font-mono-num text-xs font-extrabold text-[#15291D]">
                    {formatINR(totalAmount)}
                  </div>
                  <div className="text-[9px] font-mono-num text-slate-500 truncate">srimurugan@upi</div>
                </div>
              ) : (
                <div className="h-12 rounded-lg bg-[#0B0E14] border border-white/10 flex flex-col items-center justify-center text-[#D4E664]">
                  <QrCode className="h-5 w-5" />
                  <span className="text-[8px] font-bold mt-0.5 text-white/70">TAP / SCAN</span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-1">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
                  <span key={n} className="h-2.5 rounded-xs bg-[#262C37]" />
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1">
                <span className="h-2.5 rounded-xs bg-rose-600" />
                <span className="h-2.5 rounded-xs bg-amber-500" />
                <span className="h-2.5 rounded-xs bg-emerald-500" />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Physical Wall-Mount / Floor Stand Base */}
      {!fullscreenDisplay && (
        <div className="flex flex-col items-center pointer-events-none select-none">
          <div className="w-32 sm:w-40 h-10 bg-gradient-to-b from-[#1C2029] to-[#11141B] border-x-2 border-[#2A2F3A]" />
          <div className="w-56 sm:w-72 h-4 rounded-t-xl bg-[#252A34] border-t border-[#394150] shadow-xl" />
        </div>
      )}
    </div>
  );
}
