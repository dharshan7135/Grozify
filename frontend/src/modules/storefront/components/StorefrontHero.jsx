import { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  PhoneCall,
  Truck,
  Store,
  ShieldCheck,
  ArrowDownRight,
  Tag,
  Plus,
  Minus,
  ChevronLeft,
  ChevronRight,
  Zap,
  CheckCircle2,
  Package,
  CreditCard,
  Award,
} from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { formatINR } from '../../../utils/formatters';
import { getProductImageUrl } from '../../../utils/productImages';
import { Button } from '../../../components/ui/Button';

export function StorefrontHero({
  store,
  freeThreshold,
  storePhoneClean,
  totalProducts,
  inStockCount,
  categoriesCount,
  categories = [],
  categorySamples = new Map(),
  products = [],
  customer = null,
  onOpenAuth,
  selectedCat = '',
  onSelectCategory,
  onSelectBudget,
  onViewAllCategories,
  topDeals,
  cartQtyById,
  onAddToCart,
  onUpdateQty,
  onOpenProduct,
  onBrowseDeals,
  onScrollToCatalog,
}) {
  const { t, lang, productName, categoryName } = useLanguage();
  const [slideIdx, setSlideIdx] = useState(0);
  const dealsRailRef = useRef(null);
  const heroVideoRef = useRef(null);

  const slides = [
    {
      badge: 'Grozify · ' + (store.storeName || 'Sri Murugan Stores'),
      tag: lang === 'ta' ? 'புதியது · தரம் · விரைவு டெலிவரி' : 'Fresh · Quality · Fast Delivery',
      title: lang === 'ta' ? 'உங்கள் தினசரி மளிகை பொருட்கள், இப்போது ஆன்லைனில்!' : 'Your Daily Groceries, Now Online!',
      sub: t('shop.heroSub', { amount: formatINR(freeThreshold) }),
    },
    {
      badge: lang === 'ta' ? 'சிறப்பு மளிகை சலுகைகள்' : 'Super Saver Grocery Deals',
      tag: lang === 'ta' ? 'தினசரி தள்ளுபடி' : 'Up to 25% Off Daily Staples',
      title:
        lang === 'ta'
          ? 'அரிசி, பருப்பு & எண்ணெய் வகைகளில் சிறந்த தள்ளுபடி!'
          : 'Mega Savings on Rice, Pulses, Oils & Spices.',
      sub:
        lang === 'ta'
          ? `${formatINR(freeThreshold)} மேல் இலவச டெலிவரி அல்லது உடனடி கடை பிக்கப்.`
          : `Fresh FEFO-checked stock delivered free above ${formatINR(freeThreshold)} or pick up at counter.`,
    },
    {
      badge: lang === 'ta' ? 'வேகமான பிக்கப் & டெலிவரி' : 'Express Store Pickup & Delivery',
      tag: lang === 'ta' ? 'கமிஷன் இல்லை · நேரடி கடை விலை' : 'Zero Middleman Markup',
      title:
        lang === 'ta'
          ? 'கடை விலையில் நேரடி ஆன்லைன் ஆர்டர்!'
          : 'Shop Live Store Shelf Stock — Delivered Fast.',
      sub:
        lang === 'ta'
          ? 'ஸ்ரீ முருகன் ஸ்டோர்ஸ் தாராபுரம் — தரமான மளிகை பொருட்கள்.'
          : `${store.address || '116/106, Udumalai Road, Dharapuram'} · COD, UPI & Counter Pickup.`,
    },
  ];

  useEffect(() => {
    const id = setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % slides.length);
    }, 5000);
    return () => clearInterval(id);
  }, [slides.length]);

  useEffect(() => {
    const video = heroVideoRef.current;
    if (!video) return undefined;

    const motionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let inView = true;

    const syncPlayback = () => {
      if (motionQuery?.matches || document.hidden || !inView) {
        video.pause();
        return;
      }
      video.muted = true;
      const playPromise = video.play();
      if (playPromise?.catch) playPromise.catch(() => {});
    };

    syncPlayback();

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            ([entry]) => {
              inView = entry.isIntersecting;
              syncPlayback();
            },
            { threshold: 0.05 }
          )
        : null;
    observer?.observe(video);

    motionQuery?.addEventListener?.('change', syncPlayback);
    document.addEventListener('visibilitychange', syncPlayback);
    video.addEventListener('canplay', syncPlayback);

    return () => {
      observer?.disconnect();
      motionQuery?.removeEventListener?.('change', syncPlayback);
      document.removeEventListener('visibilitychange', syncPlayback);
      video.removeEventListener('canplay', syncPlayback);
    };
  }, []);

  const scrollDeals = (dir) => {
    if (!dealsRailRef.current) return;
    dealsRailRef.current.scrollBy({ left: dir * 320, behavior: 'smooth' });
  };

  const activeSlide = slides[slideIdx];

  const kitchenBento = products.filter((p) => [1, 2, 3].includes(Number(p.categoryId))).slice(0, 4);
  const personalBento = products.filter((p) => Number(p.categoryId) === 8).slice(0, 4);
  const spicesHomeBento = products.filter((p) => [4, 10].includes(Number(p.categoryId))).slice(0, 4);
  const spotlightDeal = topDeals[0] || products[0] || null;

  return (
    <section className="space-y-4">
      {/* Auto-Sliding Hero Banner */}
      <div
        className="erp-card-dark relative isolate overflow-hidden p-5 sm:p-6 lg:p-8 pb-6 sm:pb-7"
        style={{ backgroundColor: '#0B1710' }}
      >
        {/* Full-bleed background video with a scrim to keep hero copy readable */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: 0 }} aria-hidden="true">
          <video
            ref={heroVideoRef}
            src="/intro.mp4"
            poster="/intro-poster.jpg"
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
            tabIndex={-1}
            disablePictureInPicture
            className="h-full w-full object-cover object-center opacity-70"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(98deg, rgba(8,20,13,0.94) 0%, rgba(9,23,15,0.84) 36%, rgba(9,23,15,0.58) 68%, rgba(9,23,15,0.48) 100%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(8,20,13,0.22) 0%, rgba(8,20,13,0.08) 48%, rgba(8,20,13,0.4) 100%)',
            }}
          />
        </div>
        <div
          className="pointer-events-none absolute -top-24 -right-24 h-72 w-72 rounded-full opacity-20 blur-3xl transition-all duration-700"
          style={{ backgroundColor: activeSlide.accent, zIndex: 1 }}
        />
        <div className="relative" style={{ zIndex: 2 }}>

          {/* Prev / Next Carousel Controls */}
          <button
            type="button"
            onClick={() => setSlideIdx((prev) => (prev - 1 + slides.length) % slides.length)}
            aria-label="Previous banner"
            className="hidden sm:flex absolute left-2.5 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full items-center justify-center bg-black/35 hover:bg-black/60 text-white border border-white/15 cursor-pointer transition-all"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => setSlideIdx((prev) => (prev + 1) % slides.length)}
            aria-label="Next banner"
            className="hidden sm:flex absolute right-2.5 top-1/2 -translate-y-1/2 z-10 h-9 w-9 rounded-full items-center justify-center bg-black/35 hover:bg-black/60 text-white border border-white/15 cursor-pointer transition-all"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <div className="relative sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
            <div key={slideIdx} className="lg:col-span-7 space-y-3.5 sf-card-reveal">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
                  style={{ backgroundColor: '#D4E664', color: '#15291D' }}
                >
                  <Sparkles className="h-3 w-3" /> {activeSlide.badge}
                </span>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border"
                  style={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    borderColor: 'rgba(255,255,255,0.18)',
                    color: '#F1ECE3',
                  }}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                  {activeSlide.tag}
                </span>
              </div>

              <h1 className="text-2xl sm:text-3xl lg:text-[2.15rem] font-bold text-white leading-[1.15]">
                {activeSlide.title}
              </h1>

              <p className="text-sm sm:text-[15px] leading-relaxed max-w-2xl text-slate-200">
                {activeSlide.sub}
              </p>

              <div className="pt-1 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onScrollToCatalog}
                  className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-bold whitespace-nowrap transition-all duration-150 cursor-pointer hover:brightness-95 active:scale-[0.98]"
                  style={{ backgroundColor: '#D4E664', color: '#15291D' }}
                >
                  {t('shop.browseAll')}
                  <ArrowDownRight className="h-4 w-4" />
                </button>
                {topDeals.length > 0 && (
                  <button
                    type="button"
                    onClick={onBrowseDeals}
                    className="inline-flex items-center gap-2 rounded-lg border px-4 py-2.5 text-sm font-semibold cursor-pointer transition-colors hover:bg-white/10"
                    style={{
                      borderColor: 'rgba(255,255,255,0.22)',
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: '#F1ECE3',
                    }}
                  >
                    <Zap className="h-4 w-4 text-[#D4E664]" />
                    {t('shop.dealsOnly')} ({topDeals.length}+)
                  </button>
                )}
                <a
                  href={`https://wa.me/91${storePhoneClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline px-2 py-1 text-[#F1ECE3]"
                >
                  <PhoneCall className="h-3.5 w-3.5" /> {t('shop.whatsappDesk')}
                </a>
              </div>
            </div>

            {/* Right Store Highlights Bento Grid */}
            <div className="lg:col-span-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl p-4 border border-white/15 bg-white/5 backdrop-blur-sm">
                <div className="flex items-center justify-between mb-2">
                  <Truck className="h-4 w-4 text-[#D4E664]" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                    {t('shop.deliveryLabel')}
                  </span>
                </div>
                <div className="font-mono-num text-lg font-bold text-white">{formatINR(freeThreshold)}+</div>
                <div className="text-[11px] mt-0.5 text-slate-300">{t('shop.freeHomeDelivery')}</div>
              </div>

              <div className="rounded-xl p-4 border border-white/15 bg-white/5 backdrop-blur-sm">
                <div className="flex items-center justify-between mb-2">
                  <Store className="h-4 w-4 text-[#D4E664]" />
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-300">
                    {t('shop.pickupLabel')}
                  </span>
                </div>
                <div className="text-lg font-bold text-white">{t('shop.counterReady')}</div>
                <div className="text-[11px] mt-0.5 text-slate-300">{t('shop.zeroPackingFee')}</div>
              </div>

              <div className="rounded-xl p-4 border border-white/15 bg-white/5 backdrop-blur-sm">
                <div className="font-mono-num text-2xl font-bold text-white">{inStockCount}</div>
                <div className="text-[11px] mt-0.5 text-slate-300">
                  {t('shop.itemsInStock', { total: totalProducts })}
                </div>
              </div>

              <div className="rounded-xl p-4 border border-white/15 bg-white/5 backdrop-blur-sm">
                <div className="font-mono-num text-2xl font-bold text-white">{categoriesCount}</div>
                <div className="text-[11px] mt-0.5 text-slate-300">{t('shop.groceryAisles')}</div>
                <div className="text-[11px] mt-1 font-medium text-[#D4E664]">
                  {store.city || 'Dharapuram'} · COD / Counter
                </div>
              </div>
            </div>
          </div>

          {/* Slide Progress Dots */}
          <div className="relative flex justify-center gap-1.5 mt-4 z-10">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setSlideIdx(idx)}
                aria-label={`Slide ${idx + 1}`}
                className="h-1.5 rounded-full transition-all duration-300 cursor-pointer"
                style={{
                  width: idx === slideIdx ? '24px' : '8px',
                  backgroundColor: idx === slideIdx ? '#D4E664' : 'rgba(255,255,255,0.35)',
                }}
              />
            ))}
          </div>

        </div>
      </div>

      {/* 4-Column Bento Grid */}
      {products.length > 0 && (
        <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 sm:gap-4">
          {[
            {
              title: lang === 'ta' ? 'சமையலறை அத்தியாவசியங்கள்' : 'Revamp your kitchen staples | Up to 25% off',
              items: kitchenBento,
              cta: lang === 'ta' ? 'அனைத்தையும் பார்' : 'See all offers',
              onClick: () => onSelectCategory?.('1'),
            },
            {
              title: lang === 'ta' ? 'தனிப்பட்ட பராமரிப்பு' : 'Personal care & daily hygiene essentials',
              items: personalBento,
              cta: lang === 'ta' ? 'மேலும் காண்க' : 'Explore more',
              onClick: () => onSelectCategory?.('8'),
            },
            {
              title: lang === 'ta' ? 'மசாலா & வீட்டு சுத்தம்' : 'Spices, masalas & home cleaning',
              items: spicesHomeBento,
              cta: lang === 'ta' ? 'மசாலாக்கள் பார்' : 'Shop spices & home',
              onClick: () => onSelectCategory?.('4'),
            },
          ].map((card) => (
            <div key={card.title} className="erp-card p-4 flex flex-col justify-between gap-3 shadow-md">
              <h3 className="font-display font-bold text-sm sm:text-base leading-snug">{card.title}</h3>
              <div className="grid grid-cols-2 gap-2.5">
                {card.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenProduct?.(item)}
                    className="text-left group cursor-pointer space-y-1"
                  >
                    <div
                      className="h-24 rounded-lg overflow-hidden p-1.5 flex items-center justify-center border"
                      style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                    >
                      <img
                        src={getProductImageUrl(item)}
                        alt={productName(item)}
                        className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-105"
                        loading="lazy"
                      />
                    </div>
                    <div className="text-[11px] font-medium leading-tight line-clamp-1 group-hover:underline">
                      {productName(item)}
                    </div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={card.onClick}
                className="text-left text-xs font-bold cursor-pointer hover:underline"
                style={{ color: 'var(--color-accent-text)' }}
              >
                {card.cta} →
              </button>
            </div>
          ))}

          {/* 4th Amazon.in Bento Card: Sign In / Welcome + Today's Spotlight Deal */}
          <div className="flex flex-col gap-3">
            <div className="erp-card p-4 space-y-3 shadow-md">
              {customer ? (
                <>
                  <div className="font-display font-bold text-sm sm:text-base">
                    {lang === 'ta' ? `வணக்கம், ${customer.fullName?.split(' ')[0]}!` : `Welcome back, ${customer.fullName?.split(' ')[0]}!`}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                    {lang === 'ta' ? 'உங்கள் ஆர்டர்கள் & சலுகைகளைப் பாருங்கள்.' : 'Fast checkout, order tracking & loyalty savings ready.'}
                  </p>
                  <Button size="sm" className="w-full" onClick={onBrowseDeals}>
                    {lang === 'ta' ? 'இன்றைய சலுகைகள்' : "Explore Today's Deals"}
                  </Button>
                </>
              ) : (
                <>
                  <div className="font-display font-bold text-sm sm:text-base">
                    {lang === 'ta' ? 'சிறந்த அனுபவத்திற்கு உள்நுழையவும்' : 'Sign in for your best experience'}
                  </div>
                  <Button size="sm" className="w-full" onClick={() => onOpenAuth?.({ tab: 'customer' })}>
                    {lang === 'ta' ? 'பாதுகாப்பாக உள்நுழையவும்' : 'Sign in securely'}
                  </Button>
                </>
              )}
            </div>

            {spotlightDeal && (
              <div
                onClick={() => onOpenProduct?.(spotlightDeal)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && onOpenProduct?.(spotlightDeal)}
                className="erp-card p-3.5 flex items-center gap-3 cursor-pointer hover:shadow-lg transition-all flex-1"
              >
                <div
                  className="h-20 w-20 rounded-xl p-1.5 flex items-center justify-center shrink-0 border"
                  style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                >
                  <img
                    src={getProductImageUrl(spotlightDeal)}
                    alt={productName(spotlightDeal)}
                    className="h-full w-full object-contain"
                  />
                </div>
                <div className="min-w-0 space-y-1">
                  <span
                    className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded"
                    style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
                  >
                    {lang === 'ta' ? 'சிறப்பு சலுகை' : 'Deal of the Day'}
                  </span>
                  <div className="text-xs font-bold line-clamp-2">{productName(spotlightDeal)}</div>
                  <div className="font-mono-num text-sm font-extrabold">
                    {formatINR(spotlightDeal.sellingPrice)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Amazon.in Mobile-Style Budget Store ("Under ₹99 / ₹199 / ₹299 / ₹499") */}
      <div className="erp-card p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="font-display font-bold text-sm sm:text-base">
            {lang === 'ta' ? 'பட்ஜெட் சலுகைகள் · ₹499க்குள்' : 'All under ₹499 · Shop by Budget'}
          </h2>
          <button
            type="button"
            onClick={onBrowseDeals}
            className="text-xs font-bold cursor-pointer hover:underline"
            style={{ color: 'var(--color-accent-text)' }}
          >
            {lang === 'ta' ? 'அனைத்தும்' : 'See all'} →
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {[
            { cap: 99, label: 'Under ₹99', sub: lang === 'ta' ? 'சிறு மளிகை' : 'Mega savings' },
            { cap: 199, label: 'Under ₹199', sub: lang === 'ta' ? 'தினசரி பொருட்கள்' : 'Daily staples' },
            { cap: 299, label: 'Under ₹299', sub: lang === 'ta' ? 'மதிப்புத் தேர்வு' : 'Value picks' },
            { cap: 499, label: 'Under ₹499', sub: lang === 'ta' ? 'குடும்ப பேக்' : 'Family packs' },
          ].map((b) => (
            <button
              key={b.cap}
              type="button"
              onClick={() => onSelectBudget?.(b.cap)}
              className="rounded-xl p-3 text-left cursor-pointer transition-transform hover:-translate-y-0.5 shadow-xs"
              style={{
                background: 'linear-gradient(135deg, #15291D 0%, #2A523B 100%)',
                color: '#FFFFFF',
              }}
            >
              <div className="font-display font-extrabold text-base sm:text-lg" style={{ color: '#D4E664' }}>
                {b.label}
              </div>
              <div className="text-[11px] text-white/80">{b.sub}</div>
            </button>
          ))}
        </div>
      </div>

      {/* 4-Item Trust Strip (Panel 1) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          {
            icon: Truck,
            title: lang === 'ta' ? 'அதே நாள் டெலிவரி' : 'Same Day Delivery',
            sub: lang === 'ta' ? `₹${freeThreshold}+ மேல் இலவசம்` : `Free above ${formatINR(freeThreshold)}`,
          },
          {
            icon: Package,
            title: lang === 'ta' ? 'பரந்த பொருட்கள்' : 'Wide Range of Products',
            sub: lang === 'ta' ? `${totalProducts}+ நேரடி கடை பொருட்கள்` : `${totalProducts}+ live store SKUs`,
          },
          {
            icon: CreditCard,
            title: lang === 'ta' ? 'பாதுகாப்பான கட்டணம்' : 'Secure Payments',
            sub: lang === 'ta' ? 'UPI, கார்டு & COD வசதி' : 'UPI, Card & Cash on Delivery',
          },
          {
            icon: Award,
            title: lang === 'ta' ? 'தரம் உறுதி' : 'Quality Assured',
            sub: lang === 'ta' ? 'புதிய FEFO சோதனை பொருட்கள்' : 'Fresh FEFO-checked batches',
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.title}
              className="erp-card px-3.5 py-3 flex items-center gap-3 transition-transform hover:-translate-y-0.5"
            >
              <div
                className="h-9 w-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--color-accent-subtle)', color: 'var(--color-accent)' }}
              >
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold truncate">{item.title}</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--color-ink-muted)' }}>
                  {item.sub}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Shop by Category Visual Strip (Panel 1) */}
      {categories.length > 0 && (
        <div className="erp-card p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display font-bold text-sm sm:text-base">
                {lang === 'ta' ? 'வகை வாரியாக வாங்குங்கள்' : 'Shop by Category'}
              </h2>
              <p className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                {lang === 'ta' ? 'விரைவாக தேர்வு செய்ய ஒரு வகையை கிளிக் செய்க' : 'Pick a category to jump straight to shelf items'}
              </p>
            </div>
            <button
              type="button"
              onClick={onViewAllCategories}
              className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors hover:opacity-80"
              style={{ color: 'var(--color-accent)', backgroundColor: 'var(--color-accent-subtle)' }}
            >
              <span>{lang === 'ta' ? 'அனைத்தையும் பார்' : 'View All'}</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto sf-no-scrollbar pb-1">
            {categories.map((cat) => {
              const sample = categorySamples.get(String(cat.id));
              const isSelected = String(selectedCat) === String(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onSelectCategory?.(String(cat.id))}
                  className="w-[120px] sm:w-[136px] shrink-0 rounded-xl border p-2.5 text-center transition-all hover:-translate-y-1 hover:shadow-md cursor-pointer group"
                  style={{
                    backgroundColor: isSelected ? 'var(--color-accent-subtle)' : 'var(--color-surface-subtle)',
                    borderColor: isSelected ? 'var(--color-accent)' : 'var(--color-border)',
                  }}
                >
                  <div
                    className="h-20 rounded-lg overflow-hidden mb-2 flex items-center justify-center p-1.5"
                    style={{ backgroundColor: 'var(--color-image-well)' }}
                  >
                    {sample ? (
                      <img
                        src={getProductImageUrl(sample)}
                        alt={categoryName(cat)}
                        className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-110"
                      />
                    ) : (
                      <CheckCircle2 className="h-6 w-6 opacity-40" />
                    )}
                  </div>
                  <div className="text-[11px] font-bold leading-tight line-clamp-2">
                    {categoryName(cat)}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Amazon / Flipkart Horizontal Scrollable Top Deals Rail */}
      {topDeals.length > 0 && (
        <div className="erp-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                className="inline-flex items-center justify-center h-7 w-7 rounded-lg"
                style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
              >
                <Zap className="h-4 w-4" />
              </span>
              <div>
                <h2 className="font-display font-bold text-base sm:text-lg leading-tight">
                  {t('shop.topDealsTitle')}
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                  {t('shop.topDealsSub')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => scrollDeals(-1)}
                aria-label="Scroll deals left"
                className="p-1.5 rounded-full border hover:bg-[var(--color-surface-subtle)] cursor-pointer"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => scrollDeals(1)}
                aria-label="Scroll deals right"
                className="p-1.5 rounded-full border hover:bg-[var(--color-surface-subtle)] cursor-pointer"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={onBrowseDeals}
                className="text-xs font-bold hover:underline cursor-pointer ml-1"
                style={{ color: 'var(--color-accent-text)' }}
              >
                {lang === 'ta' ? 'அனைத்து சலுகைகள் →' : 'See all deals →'}
              </button>
            </div>
          </div>

          <div
            ref={dealsRailRef}
            className="sf-no-scrollbar flex gap-3 overflow-x-auto pb-2 scroll-smooth snap-x"
          >
            {topDeals.map((p) => {
              const qty = cartQtyById.get(p.id) || 0;
              const discountPct = p.mrp > 0 ? Math.round(((p.mrp - p.sellingPrice) / p.mrp) * 100) : 0;
              return (
                <div
                  key={p.id}
                  className="snap-start shrink-0 w-[235px] rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition-all duration-200 hover:-translate-y-1 hover:shadow-lg"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onOpenProduct?.(p)}
                    className="relative h-28 w-full rounded-lg overflow-hidden border block cursor-pointer group"
                    style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
                  >
                    <img
                      src={getProductImageUrl(p)}
                      alt={productName(p)}
                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      loading="lazy"
                    />
                    {discountPct > 0 && (
                      <span
                        className="absolute top-1.5 left-1.5 rounded px-1.5 py-0.5 text-[10px] font-extrabold font-mono-num"
                        style={{ backgroundColor: '#CC0C39', color: '#FFFFFF' }}
                      >
                        {discountPct}% OFF
                      </span>
                    )}
                  </button>

                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wide truncate" style={{ color: 'var(--color-ink-muted)' }}>
                      {categoryName(p.category) || t('shop.houseBrand')}
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenProduct?.(p)}
                      className="text-left font-semibold text-xs leading-snug line-clamp-2 hover:underline block cursor-pointer mt-0.5"
                    >
                      {productName(p)}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t" style={{ borderColor: 'var(--color-border)' }}>
                    <div>
                      <div className="font-mono-num text-sm font-bold">{formatINR(p.sellingPrice)}</div>
                      <div className="font-mono-num text-[10px] line-through" style={{ color: 'var(--color-ink-muted)' }}>
                        {formatINR(p.mrp)}
                      </div>
                    </div>
                    {qty > 0 ? (
                      <div
                        className="inline-flex items-center rounded-md border overflow-hidden"
                        style={{
                          backgroundColor: 'var(--color-accent)',
                          borderColor: 'var(--color-accent)',
                          color: 'var(--color-accent-ink)',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => onUpdateQty(p.id, qty - 1)}
                          className="px-1.5 py-1 hover:bg-black/10 cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="px-1.5 font-mono-num text-[11px] font-bold">{qty}</span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(p.id, qty + 1)}
                          className="px-1.5 py-1 hover:bg-black/10 cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    ) : (
                      <Button size="sm" onClick={() => onAddToCart(p)}>
                        <Plus className="h-3 w-3" /> {t('shop.addBtn')}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
