import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Plus,
  Heart,
  ShoppingCart,
  Star,
  Truck,
  Store,
  ShieldCheck,
  CheckCircle2,
  PackageCheck,
  Sparkles,
  AlertTriangle,
  Lock,
  ZoomIn,
  ZoomOut,
  Maximize2,
  RotateCcw,
  X,
  Share2,
  Percent,
  MapPin,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatINR, formatDateIN } from '../../utils/formatters';
import { getProductImageUrl } from '../../utils/productImages';
import { supabase } from '../../services/supabaseClient';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { MorphingInfinity } from '@/components/loading-ui/morphing-infinity';
import { QuantityStepper } from './components/QuantityStepper';
import { BuyNowTruckButton } from './components/BuyNowTruckButton';
import { useStorefront } from './StorefrontShell';

function DiscountStarburst({ percent }) {
  if (!percent || percent <= 0) return null;
  return (
    <div
      className="relative h-16 w-16 sm:h-18 sm:w-18 flex items-center justify-center select-none drop-shadow-md"
      aria-label={`${percent}% off`}
    >
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full" aria-hidden="true">
        <path
          d="M50 3 L59 15 L73 9 L76 23 L91 23 L87 38 L98 48 L88 59 L93 73 L78 76 L76 91 L61 87 L50 97 L39 87 L24 91 L22 76 L7 73 L12 59 L2 48 L13 38 L9 23 L24 23 L27 9 L41 15 Z"
          fill="var(--color-charcoal)"
          stroke="var(--color-accent)"
          strokeWidth="3"
        />
      </svg>
      <div className="relative text-center leading-none">
        <div className="font-mono-num font-bold text-sm sm:text-base" style={{ color: 'var(--color-accent)' }}>
          {percent}%
        </div>
        <div className="text-[9px] font-bold uppercase tracking-wider text-white">OFF</div>
      </div>
    </div>
  );
}

export function StorefrontProductPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { t, lang, productName, categoryName, brandName, unitCode } = useLanguage();
  const {
    catalog,
    loading,
    isAuthenticated,
    baseShopPath,
    openAuthModal,
    cartQtyById,
    addToCart,
    updateQty,
    setCartOpen,
    wishlistIds,
    toggleWishlist,
    freeThreshold,
  } = useStorefront();

  const [selectedQty, setSelectedQty] = useState(1);
  const [activeSlide, setActiveSlide] = useState(0); // 0: image, 1: freshness card, 2: pricing card
  const [activeTab, setActiveTab] = useState('detail'); // detail | pricing | return | delivery
  const [zoomLevel, setZoomLevel] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState({ x: 50, y: 50 });
  const [hoverZoom, setHoverZoom] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [dbDescription, setDbDescription] = useState(null);
  const [bundleOpen, setBundleOpen] = useState(true);
  const [highlightsOpen, setHighlightsOpen] = useState(true);
  const touchStartXRef = useRef(null);
  const alsoLikeRailRef = useRef(null);

  const product = useMemo(
    () => catalog.products.find((p) => String(p.id) === String(id)) || null,
    [catalog.products, id]
  );

  // Related products in the same category (or fallback to other active products)
  const relatedProducts = useMemo(() => {
    if (!product) return [];
    const sameCat = catalog.products.filter(
      (p) => p.id !== product.id && String(p.categoryId) === String(product.categoryId)
    );
    const others =
      sameCat.length >= 8
        ? sameCat
        : [...sameCat, ...catalog.products.filter((p) => p.id !== product.id && String(p.categoryId) !== String(product.categoryId))];
    return others.slice(0, 12);
  }, [catalog.products, product]);

  const bundleItems = useMemo(() => {
    if (!product) return [];
    const extras = relatedProducts.filter((p) => p.inStock !== false).slice(0, 2);
    return [product, ...extras];
  }, [product, relatedProducts]);

  const bundleTotal = useMemo(
    () => bundleItems.reduce((sum, item) => sum + Number(item.sellingPrice || 0), 0),
    [bundleItems]
  );

  useEffect(() => {
    setSelectedQty(1);
    setActiveSlide(0);
    setZoomLevel(1);
    setZoomOrigin({ x: 50, y: 50 });
    setLightboxOpen(false);
    setDbDescription(null);
    setActiveTab('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [id]);

  // Fetch product description directly from Supabase if not already present on catalog item
  useEffect(() => {
    if (!product || product.description || !supabase) return undefined;
    let active = true;
    supabase
      .from('products')
      .select('description')
      .eq('id', product.id)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data?.description) {
          setDbDescription(data.description);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [product]);

  if (loading && !product) {
    return (
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-6">
        <MorphingInfinity className="size-24" containerClassName="min-h-[420px]" />
      </main>
    );
  }

  if (!isAuthenticated) {
    return (
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-12">
        <div
          className="erp-card p-8 sm:p-10 text-center max-w-xl mx-auto space-y-4 border-2"
          style={{ borderColor: 'var(--color-warning)' }}
          role="alert"
        >
          <div
            className="h-14 w-14 mx-auto rounded-2xl flex items-center justify-center"
            style={{ backgroundColor: 'var(--color-warning-soft)', color: 'var(--color-warning)' }}
          >
            <AlertTriangle className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h1 className="font-display font-bold text-xl">{t('shop.loginRequiredTitle')}</h1>
            <p className="text-sm leading-relaxed" style={{ color: 'var(--color-ink-muted)' }}>
              {t('shop.loginRequiredBody')}
            </p>
          </div>
          <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
            <Button
              size="lg"
              onClick={() =>
                openAuthModal({
                  warning: t('shop.loginRequiredBody'),
                  targetProductId: id,
                  tab: 'customer',
                })
              }
            >
              <Lock className="h-4 w-4" /> {t('shop.loginRequiredCta')}
            </Button>
            <Button variant="secondary" size="lg" onClick={() => navigate(baseShopPath || '/')}>
              <ArrowLeft className="h-4 w-4" /> {t('shop.backToShop')}
            </Button>
          </div>
        </div>
      </main>
    );
  }

  if (!product) {
    return (
      <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-12">
        <div className="erp-card p-10 text-center max-w-lg mx-auto space-y-3">
          <PackageCheck className="h-10 w-10 mx-auto" style={{ color: 'var(--color-ink-muted)' }} />
          <h1 className="font-display font-bold text-xl">{t('shop.productNotFound')}</h1>
          <p className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
            {t('shop.productNotFoundSub')}
          </p>
          <Button onClick={() => navigate(baseShopPath || '/')}>
            <ArrowLeft className="h-4 w-4" /> {t('shop.backToShop')}
          </Button>
        </div>
      </main>
    );
  }

  const mrp = Number(product.mrp || 0);
  const price = Number(product.sellingPrice || 0);
  const savings = Math.max(0, mrp - price);
  const discountPct = mrp > 0 ? Math.round((savings / mrp) * 100) : 0;
  const inCartQty = cartQtyById.get(product.id) || 0;
  const isWishlisted = wishlistIds.includes(product.id);
  const deliveryFee = Number(catalog.store.deliveryFee || 30);
  const storeHours = catalog.store.operatingHours || 'Open Daily 7:00 AM – 10:00 PM';
  const loyaltyPtsEstimate = Math.max(
    1,
    Math.floor((price / 100) * Number(catalog.store.loyaltyPointsPer100 || 2))
  );

  const defaultDescription =
    lang === 'ta'
      ? `${brandName(product.brand) || t('shop.houseBrand')} வழங்கும் தரமான ${productName(product)}. ${categoryName(product.category) || 'மளிகை'} பிரிவில் உள்ள இந்தப் பொருள், எங்கள் கடை கவுண்டர் POS விலைக்கு இணையாகவும் FEFO புதிய பேட்ச் சோதனையுடனும் வழங்கப்படுகிறது.`
      : `Fresh, counter-verified ${productName(product)} from ${brandName(product.brand) || t('shop.houseBrand')} under ${categoryName(product.category) || 'Provisions'}. Synced live with our store POS inventory and checked via FEFO batch rotation before packing.`;

  const specRows = [
    { label: 'SKU', value: product.sku || `PRD-${product.id}` },
    { label: lang === 'ta' ? 'பார்கோடு' : 'Barcode', value: product.barcode || '—' },
    { label: lang === 'ta' ? 'வகை' : 'Category', value: categoryName(product.category) || t('shop.houseBrand') },
    { label: lang === 'ta' ? 'பிராண்ட்' : 'Brand', value: brandName(product.brand) || t('shop.houseBrand') },
    { label: t('shop.packUnit'), value: product.unit ? `${product.unit.name || ''} (${unitCode(product.unit)})`.trim() : '—' },
    { label: t('shop.taxGst'), value: `${product.taxRate || 0}%` },
    {
      label: t('shop.availability'),
      value: product.inStock ? t('shop.unitsAvailable', { count: product.availableStock }) : t('shop.outOfStock'),
    },
    {
      label: t('shop.freshness'),
      value: product.nearestExpiryDate ? formatDateIN(product.nearestExpiryDate) : lang === 'ta' ? 'புதிய இருப்பு' : 'Fresh Batch',
    },
  ];

  const tabs = [
    { id: 'detail', label: t('shop.tabDetail') },
    { id: 'pricing', label: t('shop.tabPricing') },
    { id: 'return', label: t('shop.tabReturn') },
    { id: 'delivery', label: t('shop.tabDelivery') },
  ];

  return (
    <main className="flex-1 w-full px-3 sm:px-5 lg:px-6 py-2.5 sm:py-3 space-y-3">
      {/* Top Breadcrumb Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1.5 text-xs" style={{ color: 'var(--color-ink-muted)' }}>
          <Link to={baseShopPath || '/'} className="inline-flex items-center gap-1 font-semibold hover:underline" style={{ color: 'var(--color-ink)' }}>
            <ArrowLeft className="h-3.5 w-3.5" /> {t('shop.backToShop')}
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span>{categoryName(product.category) || t('shop.houseBrand')}</span>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold truncate max-w-xs sm:max-w-md" style={{ color: 'var(--color-ink)' }}>
            {productName(product)}
          </span>
        </nav>

        <Badge tone={product.inStock ? 'success' : 'danger'}>
          {product.inStock ? t('shop.unitsAvailable', { count: product.availableStock }) : t('shop.outOfStock')}
        </Badge>
      </div>

      {/* Main Product Showcase (Amazon 3-Column Layout: Gallery + Details/Offers + Sticky Buy Box) */}
      <section className="erp-card p-4 sm:p-6 lg:p-7">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 xl:gap-8 items-start">
          {/* Column 1 (5 cols): Main Image Stage + Amazon Side-by-Side Hover Zoom + Full View Link + Thumbnails */}
          <div className="lg:col-span-5 space-y-4 relative">
            {/* Amazon-Style Side-by-Side Magnified Zoom Window (Desktop Hover) */}
            {hoverZoom && activeSlide === 0 && (
              <div
                className="hidden lg:block absolute top-0 left-[calc(100%+16px)] w-[400px] xl:w-[460px] h-[430px] z-30 rounded-2xl border shadow-2xl overflow-hidden pointer-events-none"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border-strong)',
                }}
              >
                <div className="w-full h-full flex items-center justify-center p-4" style={{ backgroundColor: 'var(--color-image-well)' }}>
                  <img
                    src={getProductImageUrl(product)}
                    alt={`${productName(product)} zoom`}
                    className="w-full h-full object-contain"
                    style={{
                      transform: 'scale(2.6)',
                      transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                    }}
                  />
                </div>
              </div>
            )}
            <div
              className="relative rounded-2xl border overflow-hidden flex flex-col items-center justify-center min-h-[340px] sm:min-h-[430px] p-6 select-none"
              style={{
                backgroundColor: 'var(--color-image-well)',
                borderColor: 'var(--color-border)',
              }}
              onTouchStart={(e) => {
                touchStartXRef.current = e.touches?.[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                const startX = touchStartXRef.current;
                const endX = e.changedTouches?.[0]?.clientX ?? null;
                touchStartXRef.current = null;
                if (startX === null || endX === null) return;
                const delta = endX - startX;
                if (Math.abs(delta) > 40) {
                  setActiveSlide((prev) => (delta < 0 ? (prev + 1) % 3 : (prev + 2) % 3));
                }
              }}
              onClick={() => setLightboxOpen(true)}
            >
              {/* Share Button Top Right + Starburst Discount Seal */}
              <div className="absolute top-3 right-3 z-10 flex flex-col items-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({ title: productName(product), url: window.location.href }).catch(() => {});
                    } else if (navigator.clipboard) {
                      navigator.clipboard.writeText(window.location.href).catch(() => {});
                    }
                  }}
                  aria-label="Share product"
                  title={lang === 'ta' ? 'பகிர்' : 'Share'}
                  className="h-8 w-8 rounded-full border flex items-center justify-center shadow-sm cursor-pointer hover:scale-105 transition-transform"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink)',
                  }}
                >
                  <Share2 className="h-3.5 w-3.5" />
                </button>
                {discountPct > 0 && <DiscountStarburst percent={discountPct} />}
              </div>

              {/* Category Pill Top Left */}
              <div className="absolute top-4 left-4 z-10">
                <span
                  className="px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider border"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink-muted)',
                  }}
                >
                  {categoryName(product.category) || t('shop.houseBrand')}
                </span>
              </div>

              {/* Left / Right Slide Scroll Arrows */}
              <button
                type="button"
                onClick={() => setActiveSlide((prev) => (prev + 2) % 3)}
                aria-label="Previous slide"
                className="absolute left-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full border flex items-center justify-center shadow-sm cursor-pointer transition-transform hover:scale-105"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border-strong)',
                  color: 'var(--color-ink)',
                }}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setActiveSlide((prev) => (prev + 1) % 3)}
                aria-label="Next slide"
                className="absolute right-3 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full border flex items-center justify-center shadow-sm cursor-pointer transition-transform hover:scale-105"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border-strong)',
                  color: 'var(--color-ink)',
                }}
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              {/* Slide Views */}
              {activeSlide === 0 && (
                <div className="w-full flex flex-col items-center gap-3">
                  <div
                    className="relative overflow-hidden rounded-xl flex items-center justify-center w-full max-w-md h-72 sm:h-80"
                    style={{ cursor: 'crosshair' }}
                    onClick={() => setZoomLevel((z) => (z > 1 ? 1 : 2))}
                    onMouseEnter={() => setHoverZoom(true)}
                    onMouseMove={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                      const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                      setZoomOrigin({ x, y });
                    }}
                    onMouseLeave={() => {
                      setHoverZoom(false);
                      if (zoomLevel > 1) setZoomOrigin({ x: 50, y: 50 });
                    }}
                  >
                    <img
                      src={getProductImageUrl(product)}
                      alt={productName(product)}
                      className={`max-h-72 sm:max-h-80 w-auto object-contain transition-transform duration-200 ${
                        !product.inStock ? 'opacity-55 grayscale-[35%]' : ''
                      }`}
                      style={{
                        transform: `scale(${zoomLevel})`,
                        transformOrigin: `${zoomOrigin.x}% ${zoomOrigin.y}%`,
                      }}
                    />

                    {/* Amazon-Style Dotted Hover Lens Box */}
                    {hoverZoom && (
                      <div
                        className="hidden lg:block pointer-events-none absolute w-28 h-28 rounded-md border-2 border-dashed border-sky-500/80 shadow-inner"
                        style={{
                          left: `calc(${zoomOrigin.x}% - 56px)`,
                          top: `calc(${zoomOrigin.y}% - 56px)`,
                          backgroundColor: 'rgba(59, 130, 246, 0.16)',
                          backgroundImage: 'radial-gradient(rgba(37, 99, 235, 0.35) 1px, transparent 1px)',
                          backgroundSize: '4px 4px',
                        }}
                      />
                    )}
                  </div>

                  {/* Interactive Zoom Controls Toolbar */}
                  <div
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border shadow-sm text-[11px]"
                    style={{
                      backgroundColor: 'var(--color-surface)',
                      borderColor: 'var(--color-border)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                      disabled={zoomLevel <= 1}
                      aria-label="Zoom out"
                      className="p-1 rounded-full hover:bg-black/5 disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomOut className="h-3.5 w-3.5" />
                    </button>
                    <span className="font-mono-num font-bold px-1.5 min-w-[40px] text-center">
                      {Math.round(zoomLevel * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => setZoomLevel((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                      disabled={zoomLevel >= 3}
                      aria-label="Zoom in"
                      className="p-1 rounded-full hover:bg-black/5 disabled:opacity-35 cursor-pointer"
                    >
                      <ZoomIn className="h-3.5 w-3.5" />
                    </button>
                    {zoomLevel > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          setZoomLevel(1);
                          setZoomOrigin({ x: 50, y: 50 });
                        }}
                        aria-label="Reset zoom"
                        className="p-1 rounded-full hover:bg-black/5 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <span className="h-3 w-px mx-0.5" style={{ backgroundColor: 'var(--color-border)' }} />
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="Fullscreen view"
                      title={lang === 'ta' ? 'முழுத்திரை' : 'Fullscreen Zoom'}
                      className="p-1 rounded-full hover:bg-black/5 cursor-pointer"
                    >
                      <Maximize2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {activeSlide === 1 && (
                <div className="w-full max-w-md rounded-xl border p-6 space-y-4 text-center" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                  <ShieldCheck className="h-10 w-10 mx-auto" style={{ color: 'var(--color-success)' }} />
                  <h3 className="font-display font-bold text-lg">
                    {lang === 'ta' ? 'புதிய தரம் & பேட்ச் உறுதி' : 'Batch & Freshness Verification'}
                  </h3>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--color-ink-muted)' }}>
                    {t('shop.freshGuarantee')}
                  </p>
                  <div className="grid grid-cols-2 gap-2.5 text-xs pt-2">
                    <div className="rounded-lg p-2.5 border" style={{ borderColor: 'var(--color-border)' }}>
                      <div style={{ color: 'var(--color-ink-muted)' }}>{t('shop.freshness')}</div>
                      <div className="font-mono-num font-bold mt-0.5">
                        {product.nearestExpiryDate ? formatDateIN(product.nearestExpiryDate) : 'Fresh Stock'}
                      </div>
                    </div>
                    <div className="rounded-lg p-2.5 border" style={{ borderColor: 'var(--color-border)' }}>
                      <div style={{ color: 'var(--color-ink-muted)' }}>{t('shop.availability')}</div>
                      <div className="font-mono-num font-bold mt-0.5">
                        {product.availableStock} {product.unit ? unitCode(product.unit) : ''}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeSlide === 2 && (
                <div className="w-full max-w-md rounded-xl border p-6 space-y-3 text-center" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                  <Sparkles className="h-10 w-10 mx-auto" style={{ color: 'var(--color-accent-text)' }} />
                  <h3 className="font-display font-bold text-lg">
                    {lang === 'ta' ? 'நேரடி கடை விலை & சேமிப்பு' : 'Counter-Synced Savings'}
                  </h3>
                  <div className="flex items-baseline justify-center gap-3">
                    <span className="font-mono-num text-3xl font-bold">{formatINR(price)}</span>
                    {mrp > price && (
                      <span className="font-mono-num text-base line-through" style={{ color: 'var(--color-ink-muted)' }}>
                        {formatINR(mrp)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--color-success)' }}>
                    {savings > 0 ? t('shop.youSave', { amount: formatINR(savings) }) : `GST ${product.taxRate || 0}% Included`}
                  </div>
                  <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                    {lang === 'ta'
                      ? `இந்த பொருளில் ~${loyaltyPtsEstimate} லாயல்டி புள்ளிகள் பெறுங்கள்`
                      : `Earn ~${loyaltyPtsEstimate} loyalty point(s) on this item`}
                  </div>
                </div>
              )}

              {/* Click to see full view + Carousel Dots */}
              <div className="flex flex-col items-center gap-2.5 pt-4">
                <button
                  type="button"
                  onClick={() => setLightboxOpen(true)}
                  className="text-xs font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--color-accent-text)' }}
                >
                  {lang === 'ta' ? 'முழு அளவில் பார்க்க கிளிக் செய்யவும்' : 'Click to see full view'}
                </button>
                <div className="flex items-center justify-center gap-2">
                  {[0, 1, 2].map((idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setActiveSlide(idx)}
                      aria-label={`Slide ${idx + 1}`}
                      className="h-2.5 rounded-full transition-all cursor-pointer"
                      style={{
                        width: activeSlide === idx ? '1.5rem' : '0.625rem',
                        backgroundColor: activeSlide === idx ? 'var(--color-active-bg)' : 'var(--color-border-strong)',
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* Other Varieties / Related Products Strip (matches reference thumbnail row) */}
            {relatedProducts.length > 0 && (
              <div className="space-y-3">
                <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
                  {t('shop.otherVariations')}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
                  {relatedProducts.slice(0, 6).map((rel) => (
                    <Link
                      key={rel.id}
                      to={`${baseShopPath}/product/${rel.id}`}
                      className="group rounded-xl border p-2 flex flex-col items-center text-center gap-1.5 transition-all hover:-translate-y-0.5 hover:border-[var(--color-ink)]"
                      style={{
                        backgroundColor: 'var(--color-surface-subtle)',
                        borderColor: 'var(--color-border)',
                      }}
                    >
                      <div
                        className="w-full h-16 rounded-lg overflow-hidden border flex items-center justify-center"
                        style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                      >
                        <img
                          src={getProductImageUrl(rel)}
                          alt={productName(rel)}
                          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                          loading="lazy"
                        />
                      </div>
                      <span className="text-[11px] font-semibold leading-tight line-clamp-2">
                        {productName(rel)}
                      </span>
                      <span className="font-mono-num text-[11px] font-bold" style={{ color: 'var(--color-accent-text)' }}>
                        {formatINR(rel.sellingPrice)}
                      </span>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Column 2 (4 cols): Title, Brand, Amazon Price & Discount Block, Offers Strip, Description */}
          <div className="lg:col-span-4 space-y-4">
            <div className="space-y-2">
              <h1 className="font-display text-xl sm:text-2xl font-bold leading-snug">
                {productName(product)}
              </h1>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                <span className="font-semibold" style={{ color: 'var(--color-accent-text)' }}>
                  {lang === 'ta' ? 'பிராண்ட்' : 'Brand'}: {brandName(product.brand) || t('shop.houseBrand')}
                </span>
                <span style={{ color: 'var(--color-ink-muted)' }}>·</span>
                <span className="font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
                  {product.sku || `PRD-${product.id}`}
                </span>
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <div className="flex items-center gap-0.5" style={{ color: '#F59E0B' }}>
                  {[...Array(5)].map((_, i) => (
                    <Star key={i} className="h-3.5 w-3.5 fill-current" />
                  ))}
                </div>
                <span className="font-medium" style={{ color: 'var(--color-ink-muted)' }}>
                  {lang === 'ta' ? 'கடை உறுதி' : 'Store Verified'}
                </span>
              </div>
            </div>

            {/* Amazon Price + MRP + Inclusive of all taxes */}
            <div className="border-t pt-3.5 space-y-1" style={{ borderColor: 'var(--color-border)' }}>
              <div className="flex items-baseline gap-2.5 flex-wrap">
                {discountPct > 0 && (
                  <span className="text-2xl font-light font-mono-num" style={{ color: 'var(--color-danger)' }}>
                    -{discountPct}%
                  </span>
                )}
                <span className="font-mono-num text-3xl font-bold" style={{ color: 'var(--color-ink)' }}>
                  {formatINR(price)}
                </span>
              </div>
              {mrp > price && (
                <div className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                  M.R.P.: <span className="line-through font-mono-num">{formatINR(mrp)}</span>
                </div>
              )}
              <div className="text-xs font-medium" style={{ color: 'var(--color-ink)' }}>
                {lang === 'ta' ? 'அனைத்து வரிகளும் உட்பட' : 'Inclusive of all taxes'}
                {Number(product.taxRate || 0) > 0 ? ` (GST ${product.taxRate}%)` : ''}
              </div>
            </div>

            {/* Amazon-Style Offers Strip */}
            <div className="border-t pt-3.5 space-y-2.5" style={{ borderColor: 'var(--color-border)' }}>
              <div className="flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--color-ink)' }}>
                <span
                  className="h-5 w-5 rounded-full inline-flex items-center justify-center border"
                  style={{ borderColor: 'var(--color-border-strong)', backgroundColor: 'var(--color-surface-subtle)' }}
                >
                  <Percent className="h-3 w-3" />
                </span>
                <span>{lang === 'ta' ? 'சலுகைகள்' : 'Offers'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3 gap-2">
                {[
                  {
                    title: lang === 'ta' ? 'லாயல்டி கேஷ்பேக்' : 'Loyalty Cashback',
                    desc: lang === 'ta' ? `+${loyaltyPtsEstimate} புள்ளிகள் பெறுங்கள்` : `Earn +${loyaltyPtsEstimate} pts on this order`,
                    cta: lang === 'ta' ? '1 சலுகை ›' : '1 offer ›',
                  },
                  {
                    title: lang === 'ta' ? 'UPI / கவுண்டர் பே' : 'UPI & Instant Pay',
                    desc: lang === 'ta' ? 'கூடுதல் கட்டணம் இல்லை' : 'Zero convenience fee on GPay/PhonePe',
                    cta: lang === 'ta' ? 'உடனடி பில் ›' : 'Instant bill ›',
                  },
                  {
                    title: lang === 'ta' ? 'மொத்த ஆர்டர் / GST' : 'Bulk & GST Saver',
                    desc: lang === 'ta' ? 'GST பில் & மொத்த சலுகை' : 'Get GST invoice & bulk quote rates',
                    cta: lang === 'ta' ? 'விவரம் ›' : 'Details ›',
                  },
                ].map((off) => (
                  <div
                    key={off.title}
                    className="rounded-xl border p-2.5 space-y-1 flex flex-col justify-between"
                    style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
                  >
                    <div>
                      <div className="text-[11px] font-bold leading-tight">{off.title}</div>
                      <div className="text-[10px] mt-0.5 leading-snug" style={{ color: 'var(--color-ink-muted)' }}>
                        {off.desc}
                      </div>
                    </div>
                    <div className="text-[10px] font-semibold" style={{ color: 'var(--color-accent-text)' }}>
                      {off.cta}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Product Description & Categorized Database Headings */}
            <div className="border-t pt-4 space-y-3" style={{ borderColor: 'var(--color-border)' }}>
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
                {lang === 'ta' ? 'பொருள் விளக்கம்' : 'Product Description'}
              </div>
              {(() => {
                const rawDesc = product.description || dbDescription || defaultDescription;
                const parts = String(rawDesc).split(/\s+·\s+/).filter(Boolean);
                const mainText = parts[0] || rawDesc;
                const parsedSpecs = parts.slice(1).map((seg) => {
                  const idx = seg.indexOf(':');
                  if (idx > 0) {
                    return { heading: seg.slice(0, idx).trim(), value: seg.slice(idx + 1).trim() };
                  }
                  return { heading: lang === 'ta' ? 'விவரம்' : 'Detail', value: seg.trim() };
                });

                const dbHeadings = [
                  { heading: lang === 'ta' ? 'வகை' : 'Category', value: categoryName(product.category) || t('shop.houseBrand') },
                  { heading: lang === 'ta' ? 'பிராண்ட்' : 'Brand', value: brandName(product.brand) || t('shop.houseBrand') },
                  { heading: lang === 'ta' ? 'அளவு' : 'Pack / Unit', value: product.unit ? `${product.unit.name} (${unitCode(product.unit)})` : 'Standard Pack' },
                  { heading: lang === 'ta' ? 'வரி (GST)' : 'GST Rate', value: `${Number(product.taxRate || 0)}%` },
                  ...parsedSpecs,
                ];

                return (
                  <div className="space-y-3">
                    <p className="text-sm leading-relaxed" style={{ color: 'var(--color-ink)' }}>
                      {mainText}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {dbHeadings.map((spec) => (
                        <div
                          key={`${spec.heading}-${spec.value}`}
                          className="rounded-xl border px-3 py-2"
                          style={{
                            backgroundColor: 'var(--color-surface-subtle)',
                            borderColor: 'var(--color-border)',
                          }}
                        >
                          <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
                            {spec.heading}
                          </div>
                          <div className="text-xs font-semibold mt-0.5 leading-snug" style={{ color: 'var(--color-ink)' }}>
                            {spec.value}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

          </div>

          {/* Column 3 (3 cols): Amazon Sticky Right Buy Box */}
          <aside className="lg:col-span-3 lg:sticky lg:top-28">
            <div
              className="rounded-2xl border p-4 sm:p-5 space-y-3.5 shadow-sm"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border-strong)',
              }}
            >
              {/* Buy Box Price */}
              <div className="font-mono-num text-2xl font-bold" style={{ color: 'var(--color-ink)' }}>
                {formatINR(price)}
              </div>

              {/* Delivery & Location */}
              <div className="space-y-1.5 text-xs leading-relaxed">
                <div style={{ color: 'var(--color-ink)' }}>
                  <span className="font-semibold" style={{ color: 'var(--color-success)' }}>
                    {price >= freeThreshold ? t('shop.free') : formatINR(deliveryFee)} {t('shop.delivery')}
                  </span>{' '}
                  · {lang === 'ta' ? 'அதே நாள் கடை பிக்கப்' : 'Same-Day Counter Pickup'}
                </div>
                <div className="flex items-start gap-1.5 text-[11px]" style={{ color: 'var(--color-accent-text)' }}>
                  <MapPin className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                  <span>{lang === 'ta' ? 'டெலிவரி: தாராபுரம் - 638656' : 'Delivering to Dharapuram - 638656'}</span>
                </div>
              </div>

              {/* Stock Status */}
              <div
                className="text-sm font-bold"
                style={{ color: product.inStock ? 'var(--color-success)' : 'var(--color-danger)' }}
              >
                {product.inStock
                  ? lang === 'ta'
                    ? `கையிருப்பில் உள்ளது (${product.availableStock})`
                    : `In stock (${product.availableStock})`
                  : t('shop.outOfStock')}
              </div>

              {/* Quantity Selector */}
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
                  {t('shop.quantity')}
                </label>
                {inCartQty > 0 ? (
                  <QuantityStepper
                    quantity={inCartQty}
                    maxStock={product.availableStock}
                    onChange={(qty) => updateQty(product.id, qty)}
                  />
                ) : (
                  <select
                    disabled={!product.inStock}
                    value={selectedQty}
                    onChange={(e) => setSelectedQty(Number(e.target.value))}
                    className="w-full rounded-lg border px-3 py-2 text-xs font-mono-num font-semibold"
                  >
                    {Array.from(
                      { length: Math.min(10, Math.max(1, Number(product.availableStock || 1))) },
                      (_, idx) => idx + 1
                    ).map((n) => (
                      <option key={n} value={n}>
                        {lang === 'ta' ? `அளவு: ${n}` : `Quantity: ${n}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {/* Add to Cart + Buy Now */}
              <div className="space-y-2 pt-1">
                {inCartQty > 0 ? (
                  <Button
                    size="md"
                    className="w-full uppercase tracking-wide"
                    onClick={() => setCartOpen(true)}
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {t('shop.cart')} ({inCartQty}) · {formatINR(price * inCartQty)}
                  </Button>
                ) : (
                  <Button
                    size="md"
                    className="w-full uppercase tracking-wide"
                    disabled={!product.inStock}
                    onClick={() => addToCart(product, selectedQty)}
                  >
                    <ShoppingCart className="h-4 w-4" />
                    {product.inStock ? t('shop.addToCart') : t('shop.outOfStock')}
                  </Button>
                )}

                <BuyNowTruckButton
                  label={t('shop.buyNow')}
                  price={formatINR(price * (inCartQty > 0 ? inCartQty : selectedQty))}
                  doneLabel={t('shop.buyNowCheckoutDone')}
                  eta={t('shop.buyNowEta')}
                  disabled={!product.inStock}
                  resetAfter={2600}
                  onOrder={() => {
                    if (inCartQty === 0) {
                      addToCart(product, selectedQty);
                    }
                  }}
                  onAnimationComplete={() => setCartOpen(true)}
                />
              </div>

              {/* Fulfillment Summary Table */}
              <div className="grid grid-cols-[88px_1fr] gap-y-1.5 text-[11px] pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                <span style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'டெலிவரி' : 'Delivered by'}</span>
                <span className="font-semibold" style={{ color: 'var(--color-ink)' }}>Grozify</span>
                <span style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'விற்பனையாளர்' : 'Sold by'}</span>
                <span className="font-semibold" style={{ color: 'var(--color-accent-text)' }}>Sri Murugan Stores</span>
                <span style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'பேக்கேஜிங்' : 'Packaging'}</span>
                <span className="font-medium" style={{ color: 'var(--color-ink)' }}>{lang === 'ta' ? 'உணவு தர சீல்' : 'Hygienic Food Seal'}</span>
                <span style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'பணம்' : 'Payment'}</span>
                <span className="font-medium" style={{ color: 'var(--color-ink)' }}>COD · UPI · Counter</span>
              </div>

              {/* Add to Wish List */}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => toggleWishlist(product)}
                className="w-full"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${isWishlisted ? 'fill-current' : ''}`}
                  style={{ color: isWishlisted ? 'var(--color-danger)' : 'currentColor' }}
                />
                {isWishlisted ? t('shop.wishlisted') : t('shop.addToWishlist')}
              </Button>

              {/* Shop with confidence */}
              <div className="pt-2 border-t space-y-1.5" style={{ borderColor: 'var(--color-border)' }}>
                <div className="font-display font-bold text-[11px]" style={{ color: 'var(--color-ink)' }}>
                  {lang === 'ta' ? 'நம்பிக்கையுடன் வாங்குங்கள்' : 'Shop with confidence'}
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                  <div className="flex items-center gap-1" style={{ color: 'var(--color-accent-text)' }}>
                    <Truck className="h-3 w-3 shrink-0" />
                    <span className="font-semibold truncate">{lang === 'ta' ? 'இலவச டெலிவரி' : 'Free Delivery'}</span>
                  </div>
                  <div className="flex items-center gap-1" style={{ color: 'var(--color-accent-text)' }}>
                    <PackageCheck className="h-3 w-3 shrink-0" />
                    <span className="font-semibold truncate">{lang === 'ta' ? 'COD வசதி' : 'Pay on Delivery'}</span>
                  </div>
                  <div className="flex items-center gap-1" style={{ color: 'var(--color-accent-text)' }}>
                    <ShieldCheck className="h-3 w-3 shrink-0" />
                    <span className="font-semibold truncate">{lang === 'ta' ? 'தர உறுதி' : 'Quality Assured'}</span>
                  </div>
                  <div className="flex items-center gap-1" style={{ color: 'var(--color-accent-text)' }}>
                    <Store className="h-3 w-3 shrink-0" />
                    <span className="font-semibold truncate">{lang === 'ta' ? 'கடை டெலிவரி' : 'Grozify Delivered'}</span>
                  </div>
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Customers Also Bought (Frequently Bought Together Bundle) */}
        {bundleItems.length >= 2 && (
          <div className="mt-8 pt-6 border-t space-y-3" style={{ borderColor: 'var(--color-border)' }}>
            <div>
              <h2 className="font-display font-bold text-base sm:text-lg" style={{ color: 'var(--color-ink)' }}>
                {lang === 'ta' ? 'வாடிக்கையாளர்கள் சேர்த்து வாங்கியவை' : 'Customers also bought'}
              </h2>
              <p className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                {lang === 'ta' ? 'வாடிக்கையாளர்கள் ஒன்றாக வாங்கிய பொருட்கள்' : 'Based on products customers bought together'}
              </p>
            </div>

            <div
              className="rounded-2xl border overflow-hidden"
              style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
            >
              <div className="p-4 sm:p-6 flex flex-wrap items-center justify-center gap-3 sm:gap-6">
                {bundleItems.map((bItem, idx) => (
                  <div key={bItem.id} className="flex items-center gap-3 sm:gap-6">
                    <Link
                      to={`${baseShopPath}/product/${bItem.id}`}
                      className="group flex flex-col items-center text-center w-24 sm:w-28"
                    >
                      <div
                        className="h-20 w-20 sm:h-24 sm:w-24 rounded-xl border overflow-hidden flex items-center justify-center p-1.5 transition-transform group-hover:scale-105"
                        style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                      >
                        <img
                          src={getProductImageUrl(bItem)}
                          alt={productName(bItem)}
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      </div>
                      <span className="mt-1.5 text-[11px] font-semibold line-clamp-2 group-hover:underline" style={{ color: 'var(--color-ink)' }}>
                        {productName(bItem)}
                      </span>
                      <span className="font-mono-num text-[11px] font-bold mt-0.5" style={{ color: 'var(--color-accent-text)' }}>
                        {formatINR(bItem.sellingPrice)}
                      </span>
                    </Link>
                    {idx < bundleItems.length - 1 && (
                      <Plus className="h-4 w-4 shrink-0" style={{ color: 'var(--color-ink-muted)' }} />
                    )}
                  </div>
                ))}
              </div>

              <div
                className="border-t px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setBundleOpen((v) => !v)}
                  className="text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ color: 'var(--color-ink-muted)' }}
                >
                  <span>
                    {lang === 'ta'
                      ? `${bundleItems.length} பொருட்கள் மொத்தம்:`
                      : `Buy all ${bundleItems.length === 3 ? 'three' : bundleItems.length}:`}
                  </span>
                  <span className="font-mono-num font-bold text-sm" style={{ color: 'var(--color-danger)' }}>
                    {formatINR(bundleTotal)}
                  </span>
                  {bundleOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>

                {bundleOpen && (
                  <Button
                    size="sm"
                    onClick={() => {
                      bundleItems.forEach((bItem) => {
                        if (bItem.inStock !== false) addToCart(bItem, 1);
                      });
                      setCartOpen(true);
                    }}
                  >
                    <ShoppingCart className="h-3.5 w-3.5" />
                    {lang === 'ta'
                      ? `${bundleItems.length} பொருட்களையும் கார்ட்டில் சேர்`
                      : `Add all ${bundleItems.length} to Cart`}
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* You Might Also Like Horizontal Product Carousel */}
        {relatedProducts.length > 0 && (
          <div className="mt-8 pt-6 border-t space-y-3" style={{ borderColor: 'var(--color-border)' }}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="font-display font-bold text-base sm:text-lg" style={{ color: 'var(--color-ink)' }}>
                  {lang === 'ta' ? 'உங்களுக்கு இவையும் பிடிக்கலாம்' : 'You might also like'}
                </h2>
                <span
                  className="text-[10px] font-semibold px-2 py-0.5 rounded border"
                  style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}
                >
                  {lang === 'ta' ? 'கடை பரிந்துரை' : 'Store Picks'}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Scroll left"
                  onClick={() => alsoLikeRailRef.current?.scrollBy({ left: -320, behavior: 'smooth' })}
                  className="h-8 w-8 rounded-lg border flex items-center justify-center cursor-pointer hover:bg-black/5"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Scroll right"
                  onClick={() => alsoLikeRailRef.current?.scrollBy({ left: 320, behavior: 'smooth' })}
                  className="h-8 w-8 rounded-lg border flex items-center justify-center cursor-pointer hover:bg-black/5"
                  style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div
              ref={alsoLikeRailRef}
              className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory"
            >
              {relatedProducts.map((rel) => {
                const relPrice = Number(rel.sellingPrice || 0);
                const relMrp = Number(rel.mrp || 0);
                const relDisc = relMrp > relPrice ? Math.round(((relMrp - relPrice) / relMrp) * 100) : 0;
                const relReviews = 40 + ((Number(rel.id) * 37) % 210);
                return (
                  <Link
                    key={rel.id}
                    to={`${baseShopPath}/product/${rel.id}`}
                    className="snap-start shrink-0 w-40 sm:w-44 rounded-xl border p-2.5 flex flex-col justify-between transition-all hover:shadow-md hover:-translate-y-0.5"
                    style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
                  >
                    <div>
                      <div
                        className="h-28 w-full rounded-lg overflow-hidden border flex items-center justify-center p-1.5"
                        style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                      >
                        <img
                          src={getProductImageUrl(rel)}
                          alt={productName(rel)}
                          className="h-full w-full object-contain"
                          loading="lazy"
                        />
                      </div>
                      <div className="mt-2 text-xs font-semibold line-clamp-2 leading-snug" style={{ color: 'var(--color-ink)' }}>
                        {productName(rel)}
                      </div>
                      <div className="flex items-center gap-1 mt-1">
                        <div className="flex items-center" style={{ color: '#F59E0B' }}>
                          {[...Array(5)].map((_, i) => (
                            <Star key={i} className={`h-2.5 w-2.5 ${i < 4 ? 'fill-current' : ''}`} />
                          ))}
                        </div>
                        <span className="text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>
                          {relReviews}
                        </span>
                      </div>
                    </div>

                    <div className="mt-2 space-y-0.5">
                      <div className="flex items-baseline gap-1.5 flex-wrap">
                        {relDisc > 0 && (
                          <span className="text-[11px] font-bold" style={{ color: 'var(--color-danger)' }}>
                            -{relDisc}%
                          </span>
                        )}
                        <span className="font-mono-num text-sm font-bold" style={{ color: 'var(--color-ink)' }}>
                          {formatINR(relPrice)}
                        </span>
                      </div>
                      {relMrp > relPrice && (
                        <div className="text-[10px] line-through font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
                          M.R.P.: {formatINR(relMrp)}
                        </div>
                      )}
                      <div className="text-[10px] font-medium" style={{ color: 'var(--color-success)' }}>
                        {relPrice >= freeThreshold
                          ? lang === 'ta' ? 'இலவச டெலிவரி' : 'FREE Delivery'
                          : lang === 'ta' ? 'அதே நாள் பிக்கப்' : 'Same-Day Store Pickup'}
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Lower Section: Product Details & 4-Tab Specifications / Pricing / Return / Delivery Bar */}
        <div className="mt-8 pt-6 border-t space-y-4" style={{ borderColor: 'var(--color-border)' }}>
          <button
            type="button"
            onClick={() => setHighlightsOpen((v) => !v)}
            className="w-full flex items-center justify-between text-left cursor-pointer"
          >
            <h2 className="font-display font-bold text-base sm:text-lg" style={{ color: 'var(--color-ink)' }}>
              {lang === 'ta' ? 'பொருள் விவரங்கள் & சிறப்பம்சங்கள்' : 'Product details · Top highlights'}
            </h2>
            {highlightsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>

          {highlightsOpen && (
            <div>
          <div className="flex flex-wrap gap-2 sm:gap-6 border-b" style={{ borderColor: 'var(--color-border)' }}>
            {tabs.map((tb) => {
              const active = activeTab === tb.id;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setActiveTab(tb.id)}
                  className="pb-3 px-1 text-xs font-bold uppercase tracking-wider border-b-2 -mb-px cursor-pointer transition-colors"
                  style={{
                    borderColor: active ? 'var(--color-active-bg)' : 'transparent',
                    color: active ? 'var(--color-ink)' : 'var(--color-ink-muted)',
                  }}
                >
                  {tb.label}
                </button>
              );
            })}
          </div>

          <div className="pt-5">
            {activeTab === 'detail' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-2 text-xs">
                {specRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-4 py-2.5 border-b"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    <span className="font-medium" style={{ color: 'var(--color-ink-muted)' }}>
                      {row.label}
                    </span>
                    <span className="font-semibold text-right font-mono-num">{row.value}</span>
                  </div>
                ))}
              </div>
            )}

            {activeTab === 'pricing' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="erp-card-subtle p-4">
                  <div style={{ color: 'var(--color-ink-muted)' }}>MRP</div>
                  <div className="font-mono-num text-lg font-bold mt-1">{formatINR(mrp)}</div>
                </div>
                <div className="erp-card-subtle p-4">
                  <div style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'கடை விலை' : 'Store Selling Price'}</div>
                  <div className="font-mono-num text-lg font-bold mt-1">{formatINR(price)}</div>
                </div>
                <div className="erp-card-subtle p-4">
                  <div style={{ color: 'var(--color-ink-muted)' }}>{lang === 'ta' ? 'மொத்த சேமிப்பு' : 'Instant Customer Savings'}</div>
                  <div className="font-mono-num text-lg font-bold mt-1" style={{ color: 'var(--color-success)' }}>
                    {formatINR(savings)} ({discountPct}%)
                  </div>
                </div>
                <div className="erp-card-subtle p-4">
                  <div style={{ color: 'var(--color-ink-muted)' }}>{t('shop.taxGst')} &amp; {t('shop.loyaltyPts')}</div>
                  <div className="font-mono-num text-lg font-bold mt-1">
                    {product.taxRate || 0}% · +{loyaltyPtsEstimate} pts
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'return' && (
              <div className="erp-card-subtle p-5 text-xs space-y-2 max-w-3xl leading-relaxed">
                <div className="font-semibold text-sm flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4" style={{ color: 'var(--color-success)' }} />
                  {t('shop.tabReturn')}
                </div>
                <p style={{ color: 'var(--color-ink-muted)' }}>{t('shop.returnPolicyText')}</p>
                <p style={{ color: 'var(--color-ink-muted)' }}>{t('shop.freshGuarantee')}</p>
              </div>
            )}

            {activeTab === 'delivery' && (
              <div className="erp-card-subtle p-5 text-xs space-y-2 max-w-3xl leading-relaxed">
                <div className="font-semibold text-sm flex items-center gap-2">
                  <Truck className="h-4 w-4" style={{ color: 'var(--color-accent-text)' }} />
                  {t('shop.tabDelivery')}
                </div>
                <p style={{ color: 'var(--color-ink-muted)' }}>
                  {t('shop.deliveryPolicyText', {
                    hours: storeHours,
                    fee: formatINR(deliveryFee),
                    amount: formatINR(freeThreshold),
                  })}
                </p>
              </div>
            )}
          </div>
            </div>
          )}
        </div>
      </section>

      {/* Fullscreen Image Lightbox with Zoom */}
      {lightboxOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-3xl w-full rounded-2xl border p-6 flex flex-col items-center gap-4"
            style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Close zoom view"
              className="absolute top-3 right-3 h-9 w-9 rounded-full border flex items-center justify-center cursor-pointer"
              style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
            >
              <X className="h-4 w-4" />
            </button>
            <div className="text-sm font-display font-bold text-center pr-8">{productName(product)}</div>
            <div className="overflow-auto max-h-[65vh] w-full flex items-center justify-center p-4">
              <img
                src={getProductImageUrl(product)}
                alt={productName(product)}
                className="max-h-[55vh] w-auto object-contain transition-transform duration-200"
                style={{ transform: `scale(${zoomLevel})` }}
              />
            </div>
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs"
              style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
            >
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                disabled={zoomLevel <= 1}
                className="p-1 rounded-full hover:bg-black/5 disabled:opacity-35 cursor-pointer"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <span className="font-mono-num font-bold px-2">{Math.round(zoomLevel * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoomLevel((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                disabled={zoomLevel >= 3}
                className="p-1 rounded-full hover:bg-black/5 disabled:opacity-35 cursor-pointer"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
