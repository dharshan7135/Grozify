import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Search,
  X,
  User,
  LogOut,
  PackageCheck,
  ArrowLeft,
  Sun,
  Moon,
  Clock,
  Truck,
  PhoneCall,
  Lock,
  MapPin,
  ChevronDown,
  LayoutGrid,
  Tag,
  Flame,
  Sparkles,
  Crown,
  Menu,
  ShoppingBasket,
  Wheat,
  Utensils,
  HeartHandshake,
  SprayCan,
  Tablet,
} from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { useTheme } from '../../../contexts/ThemeContext';
import { formatINR } from '../../../utils/formatters';
import { getStaffHomeRoute } from '../../../config/constants';
import { Button } from '../../../components/ui/Button';
import { LanguageToggle } from '../../../components/ui/LanguageToggle';
import { SecretOtpDialModal } from './SecretOtpDialModal';

export function StorefrontHeader({
  store,
  baseShopPath = '',
  freeThreshold,
  storePhoneClean,
  search,
  onSearchChange,
  searchInputRef,
  customer,
  staffUser,
  onOpenAuth,
  onOpenOrders,
  onSignOut,
  totalCartCount,
  cartSubtotal,
  onOpenCart,
  deliveryLocation = 'Dharapuram - 638656',
  onUpdateDeliveryLocation,
  activeSubNav = 'all',
  onSubNav,
  categories = [],
  selectedCat = '',
  onSelectCat,
}) {
  const { t, lang, categoryName } = useLanguage();
  const { theme, toggle: toggleTheme } = useTheme();
  const [secretOpen, setSecretOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState(false);
  const [locInput, setLocInput] = useState(deliveryLocation);
  const [spotRect, setSpotRect] = useState(null);

  return (
    <header
      className="sticky top-0 z-30 border-b backdrop-blur-md"
      style={{
        backgroundColor: 'var(--color-surface)',
        borderColor: 'var(--color-border)',
      }}
    >
      {/* Primary Header Row (Amazon.in Dark Navy Bar) */}
      <div
        className="w-full px-2.5 sm:px-6 lg:px-8 py-2 sm:py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 gap-y-2 sm:gap-3 text-white"
        style={{ backgroundColor: '#15291D' }}
      >
        {/* Brand Identity + Deliver To */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink">
          <Link to={baseShopPath || '/'} className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <img
              src="/SMS.png"
              alt={store.storeName || 'Sri Murugan Stores'}
              className="h-7 w-7 sm:h-10 sm:w-10 rounded-lg sm:rounded-xl object-contain bg-[#FFFCDD] p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display font-extrabold text-sm sm:text-base leading-tight truncate flex items-center gap-1.5 text-white">
                <span>Grozify</span>
                <span
                  className="hidden sm:inline-block text-[10px] font-bold px-1.5 py-0.5 rounded"
                  style={{ backgroundColor: '#D4E664', color: '#15291D' }}
                >
                  .in
                </span>
              </div>
              <div className="hidden min-[380px]:block text-[10px] truncate max-w-[78px] sm:max-w-none text-white/75">
                {store.storeName || 'Sri Murugan Stores'}
              </div>
            </div>
          </Link>

          {/* Deliver To Location Pill */}
          <div className="relative hidden lg:block">
            <button
              type="button"
              onClick={() => {
                setLocInput(deliveryLocation);
                setEditingLoc((v) => !v);
              }}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-transparent hover:border-white/30 text-left cursor-pointer transition-colors"
            >
              <MapPin className="h-4 w-4 shrink-0 text-[#D4E664]" />
              <div className="leading-tight">
                <div className="text-[10px] text-white/70">
                  {lang === 'ta' ? 'டெலிவரி இடம்' : 'Delivering to'}
                </div>
                <div className="text-xs font-bold text-white flex items-center gap-1 max-w-[155px] truncate">
                  <span className="truncate">{deliveryLocation}</span>
                  <ChevronDown className="h-3 w-3 shrink-0 opacity-75" />
                </div>
              </div>
            </button>
            {editingLoc && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onUpdateDeliveryLocation?.(locInput);
                  setEditingLoc(false);
                }}
                className="absolute left-0 top-full mt-1.5 w-64 rounded-xl border p-3 shadow-xl z-40 space-y-2"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border-strong)',
                  color: 'var(--color-ink)',
                }}
              >
                <div className="text-xs font-bold">
                  {lang === 'ta' ? 'டெலிவரி முகவரி / பின்கோட்' : 'Change Delivery Location'}
                </div>
                <input
                  type="text"
                  value={locInput}
                  onChange={(e) => setLocInput(e.target.value)}
                  placeholder="e.g. Dharapuram - 638656"
                  className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--color-surface-subtle)',
                    borderColor: 'var(--color-border)',
                    color: 'var(--color-ink)',
                  }}
                />
                <div className="flex justify-end gap-1.5">
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditingLoc(false)}>
                    {lang === 'ta' ? 'ரத்து' : 'Cancel'}
                  </Button>
                  <Button type="submit" size="sm">
                    {lang === 'ta' ? 'சேமி' : 'Apply'}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>

        {/* Amazon.in Integrated Search Bar (Category Select + White Input + Amber Search Button) */}
        <div className="order-last md:order-none w-full md:flex-1 md:max-w-3xl">
          <div className="flex items-stretch rounded-lg overflow-hidden shadow-sm focus-within:ring-2 focus-within:ring-[#D4E664]">
            {categories.length > 0 && (
              <select
                value={selectedCat}
                onChange={(e) => onSelectCat?.(e.target.value)}
                aria-label="Filter category"
                className="hidden sm:block text-xs font-semibold px-2.5 border-r bg-[#E6E6E6] text-[#111827] border-gray-300 cursor-pointer max-w-[135px] truncate outline-none"
              >
                <option value="">{lang === 'ta' ? 'அனைத்தும்' : 'All'}</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={String(cat.id)}>
                    {categoryName(cat)}
                  </option>
                ))}
              </select>
            )}
            <div className="relative flex-1 bg-white">
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder={lang === 'ta' ? 'அரிசி, எண்ணெய், பருப்பு தேடுங்கள்...' : 'Search rice, oil, dal, spices...'}
                className="w-full px-3 sm:px-3.5 py-2 text-sm text-[#111827] bg-white outline-none pr-8"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md hover:bg-black/10 text-gray-500 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => searchInputRef?.current?.focus()}
              aria-label="Search"
              className="px-3.5 flex items-center justify-center cursor-pointer transition-colors hover:brightness-95"
              style={{ backgroundColor: '#D4E664', color: '#15291D' }}
            >
              <Search className="h-4 w-4 stroke-[2.5]" />
            </button>
          </div>
        </div>

        {/* Right Controls (Exact Amazon.in Stacked 2-Line Style) */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0 text-white">
          <LanguageToggle compact dark />

          {/* Hello, sign in / Account & Lists */}
          {customer ? (
            <div className="flex items-center gap-0.5 sm:gap-1">
              <button
                type="button"
                onClick={onOpenOrders}
                className="px-1.5 sm:px-2 py-1 rounded border border-transparent hover:border-white/40 text-left cursor-pointer leading-tight"
              >
                <div className="hidden sm:block text-[10px] text-white/80 truncate max-w-[90px]">
                  {lang === 'ta' ? `வணக்கம், ${customer.fullName?.split(' ')[0]}` : `Hello, ${customer.fullName?.split(' ')[0] || 'User'}`}
                </div>
                <div className="text-[11px] sm:text-xs font-bold flex items-center gap-0.5">
                  <span className="hidden sm:inline">{lang === 'ta' ? 'கணக்கு' : 'Account & Lists'}</span>
                  <span className="sm:hidden max-w-[54px] truncate">{customer.fullName?.split(' ')[0] || (lang === 'ta' ? 'கணக்கு' : 'Account')}</span>
                  <ChevronDown className="h-3 w-3 opacity-75 shrink-0" />
                </div>
              </button>
              <button
                type="button"
                onClick={onSignOut}
                aria-label={t('shop.signOut')}
                title={t('shop.signOut')}
                className="p-1 sm:p-1.5 rounded border border-transparent hover:border-white/40 text-white/80 hover:text-white cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-1.5 sm:px-2 py-1 rounded border border-transparent hover:border-white/40 text-left cursor-pointer leading-tight"
            >
              <div className="hidden sm:block text-[10px] text-white/80">
                {lang === 'ta' ? 'வணக்கம், உள்நுழை' : 'Hello, sign in'}
              </div>
              <div className="text-[11px] sm:text-xs font-bold flex items-center gap-0.5">
                <span className="hidden sm:inline">{lang === 'ta' ? 'கணக்கு & பட்டியல்' : 'Account & Lists'}</span>
                <span className="sm:hidden">{t('shop.signIn')}</span>
                <ChevronDown className="h-3 w-3 opacity-75" />
              </div>
            </button>
          )}

          {/* Returns & Orders */}
          <button
            type="button"
            onClick={customer ? onOpenOrders : onOpenAuth}
            className="hidden sm:block px-2 py-1 rounded border border-transparent hover:border-white/40 text-left cursor-pointer leading-tight"
          >
            <div className="text-[10px] text-white/80">{lang === 'ta' ? 'திரும்பப் பெறல்' : 'Returns'}</div>
            <div className="text-xs font-bold">{lang === 'ta' ? '& ஆர்டர்கள்' : '& Orders'}</div>
          </button>

          {/* Amazon-Style Cart with Amber Count Overlay */}
          <button
            type="button"
            onClick={onOpenCart}
            className="relative px-1.5 sm:px-2 py-1 rounded border border-transparent hover:border-white/40 flex items-end gap-1 cursor-pointer"
            aria-label={t('shop.cart')}
          >
            <div className="relative">
              <ShoppingCart className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
              <span
                className="absolute -top-1.5 left-1/2 -translate-x-1/2 px-1 rounded-full font-mono-num text-[10px] sm:text-[11px] font-extrabold leading-tight"
                style={{ color: '#D4E664', backgroundColor: '#15291D' }}
              >
                {totalCartCount}
              </span>
            </div>
            <span className="hidden md:inline text-xs font-bold pb-0.5">{t('shop.cart')}</span>
          </button>

          {/* Theme Toggle & Secret Staff/Owner Lock */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle Light/Dark theme"
            className="p-1 sm:p-1.5 rounded border border-white/15 hover:border-white/40 text-white/80 hover:text-white cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => setSecretOpen(true)}
            aria-label="Store Owner & Manager Access"
            title="Owner & Manager Access"
            className="p-1 sm:p-1.5 rounded border border-white/15 hover:border-white/40 text-white/75 hover:text-white cursor-pointer"
          >
            <Lock className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
      {/* Mobile Deliver To Bar (< lg) */}
      <div
        className="lg:hidden border-t px-4 py-1.5 flex items-center justify-between text-[11px] text-white"
        style={{ backgroundColor: '#1B3324', borderColor: 'rgba(255,255,255,0.08)' }}
      >
        <button
          type="button"
          onClick={() => {
            setLocInput(deliveryLocation);
            setEditingLoc((v) => !v);
          }}
          className="inline-flex items-center gap-1.5 truncate cursor-pointer"
        >
          <MapPin className="h-3.5 w-3.5 text-[#D4E664] shrink-0" />
          <span className="text-white/75">{lang === 'ta' ? 'டெலிவரி:' : 'Deliver to'}</span>
          <span className="font-bold truncate">{deliveryLocation}</span>
          <ChevronDown className="h-3 w-3 opacity-75 shrink-0" />
        </button>
        <Link to="/terminal" className="text-[#D4E664] font-bold shrink-0">
          {lang === 'ta' ? 'கியோஸ்க்' : 'Kiosk'} →
        </Link>
      </div>

      {/* Spotlight Secondary Nav Bar */}
      <div
        className="relative border-t overflow-x-auto overflow-y-hidden sf-no-scrollbar text-white"
        style={{
          backgroundColor: '#1B3324',
          borderColor: 'rgba(255,252,221,0.1)',
        }}
        onMouseMove={(e) => {
          const bar = e.currentTarget;
          const barRect = bar.getBoundingClientRect();
          const targetItem = e.target.closest('button, a');
          if (targetItem && bar.contains(targetItem)) {
            const itemRect = targetItem.getBoundingClientRect();
            const pad = 16;
            setSpotRect({
              left: itemRect.left - barRect.left + bar.scrollLeft - pad / 2,
              width: itemRect.width + pad,
            });
          } else {
            const defaultW = 176;
            setSpotRect({
              left: e.clientX - barRect.left + bar.scrollLeft - defaultW / 2,
              width: defaultW,
            });
          }
        }}
        onMouseDown={(e) => {
          const bar = e.currentTarget;
          const barRect = bar.getBoundingClientRect();
          const targetItem = e.target.closest('button, a');
          if (targetItem && bar.contains(targetItem)) {
            const itemRect = targetItem.getBoundingClientRect();
            const pad = 16;
            setSpotRect({
              left: itemRect.left - barRect.left + bar.scrollLeft - pad / 2,
              width: itemRect.width + pad,
            });
          } else {
            const defaultW = 176;
            setSpotRect({
              left: e.clientX - barRect.left + bar.scrollLeft - defaultW / 2,
              width: defaultW,
            });
          }
        }}
        onMouseLeave={() => setSpotRect(null)}
      >
        {/* Adaptive-Width Mouse & Click Spotlight Beam */}
        {spotRect !== null && (
          <div
            className="pointer-events-none absolute inset-y-0 z-0 transition-all duration-200 ease-out"
            style={{ left: `${spotRect.left}px`, width: `${spotRect.width}px` }}
          >
            <span
              className="absolute top-0 left-1/2 -translate-x-1/2 w-[45%] min-w-[36px] max-w-[72px] h-[3px] rounded-b-full"
              style={{ backgroundColor: '#D4E664', boxShadow: '0 0 12px 2px rgba(212,230,100,0.95)' }}
            />
            <span
              className="absolute inset-0"
              style={{
                clipPath: 'polygon(14% 0%, 86% 0%, 100% 100%, 0% 100%)',
                background: 'linear-gradient(180deg, rgba(212,230,100,0.34) 0%, rgba(212,230,100,0.08) 76%, transparent 100%)',
              }}
            />
          </div>
        )}
        <div className="relative z-10 w-full px-3 sm:px-6 lg:px-8 h-11 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 h-full">
            <button
              type="button"
              onClick={() => onSubNav?.('categories')}
              className={`group relative h-full inline-flex items-center gap-1.5 px-3 cursor-pointer whitespace-nowrap transition-all ${
                activeSubNav === 'categories'
                  ? 'text-[#FFFCDD] font-bold'
                  : 'text-[#B8CEBF] hover:text-[#FFFCDD] font-medium'
              }`}
            >
              {activeSubNav === 'categories' && spotRect === null && (
                <>
                  <span
                    className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[45%] min-w-[32px] h-[3px] rounded-b-full"
                    style={{ backgroundColor: '#D4E664', boxShadow: '0 0 10px 1px rgba(212,230,100,0.9)' }}
                  />
                  <span
                    className="pointer-events-none absolute inset-0"
                    style={{
                      clipPath: 'polygon(14% 0%, 86% 0%, 100% 100%, 0% 100%)',
                      background: 'linear-gradient(180deg, rgba(212,230,100,0.34) 0%, rgba(212,230,100,0.08) 76%, transparent 100%)',
                    }}
                  />
                </>
              )}
              <Menu className={`relative z-10 h-4 w-4 shrink-0 ${activeSubNav === 'categories' ? 'text-[#D4E664]' : ''}`} />
              <span className="relative z-10">{lang === 'ta' ? 'அனைத்தும்' : 'All'}</span>
            </button>

            {[
              { key: 'all', icon: ShoppingBasket, en: 'Fresh Groceries', ta: 'மளிகை' },
              { key: 'offers', icon: Tag, en: "Today's Deals", ta: 'இன்றைய சலுகைகள்' },
              { key: 'bestsellers', icon: Flame, en: 'Bestsellers', ta: 'சிறந்த விற்பனை' },
              { key: 'new', icon: Sparkles, en: 'New Releases', ta: 'புதிய வரவு' },
              { key: 'plus', icon: Crown, en: 'Grozify Pay & Plus', ta: 'குரோசிஃபை பிளஸ்' },
            ].map((item) => {
              const Icon = item.icon;
              const isActive = activeSubNav === item.key && !selectedCat;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSubNav?.(item.key)}
                  className={`group relative h-full inline-flex items-center gap-1.5 px-3 cursor-pointer whitespace-nowrap transition-all ${
                    isActive
                      ? 'text-[#FFFCDD] font-bold'
                      : 'text-[#B8CEBF] hover:text-[#FFFCDD] font-medium'
                  }`}
                >
                  {isActive && spotRect === null && (
                    <>
                      <span
                        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[45%] min-w-[36px] max-w-[72px] h-[3px] rounded-b-full"
                        style={{ backgroundColor: '#D4E664', boxShadow: '0 0 10px 1px rgba(212,230,100,0.9)' }}
                      />
                      <span
                        className="pointer-events-none absolute inset-0"
                        style={{
                          clipPath: 'polygon(14% 0%, 86% 0%, 100% 100%, 0% 100%)',
                          background: 'linear-gradient(180deg, rgba(212,230,100,0.34) 0%, rgba(212,230,100,0.08) 76%, transparent 100%)',
                        }}
                      />
                    </>
                  )}
                  <Icon
                    className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform group-hover:scale-110 ${
                      isActive ? 'text-[#D4E664] drop-shadow-[0_0_6px_rgba(212,230,100,0.7)]' : 'text-[#D4E664]/75'
                    }`}
                  />
                  <span className="relative z-10">{lang === 'ta' ? item.ta : item.en}</span>
                </button>
              );
            })}

            {[
              { id: '1', icon: Wheat, en: 'Rice & Grains', ta: 'அரிசி' },
              { id: '4', icon: Utensils, en: 'Spices', ta: 'மசாலா' },
              { id: '8', icon: HeartHandshake, en: 'Personal Care', ta: 'தனிப்பட்ட பராமரிப்பு' },
              { id: '10', icon: SprayCan, en: 'Cleaning & Home', ta: 'சுத்தம்' },
            ].map((catLink) => {
              const CatIcon = catLink.icon;
              const isCatActive = String(selectedCat) === catLink.id;
              return (
                <button
                  key={catLink.id}
                  type="button"
                  onClick={() => onSelectCat?.(catLink.id)}
                  className={`group relative hidden md:inline-flex h-full items-center gap-1.5 px-3 cursor-pointer whitespace-nowrap transition-all ${
                    isCatActive
                      ? 'text-[#FFFCDD] font-bold'
                      : 'text-[#B8CEBF] hover:text-[#FFFCDD] font-medium'
                  }`}
                >
                  {isCatActive && spotRect === null && (
                    <>
                      <span
                        className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 w-[45%] min-w-[36px] max-w-[72px] h-[3px] rounded-b-full"
                        style={{ backgroundColor: '#D4E664', boxShadow: '0 0 10px 1px rgba(212,230,100,0.9)' }}
                      />
                      <span
                        className="pointer-events-none absolute inset-0"
                        style={{
                          clipPath: 'polygon(14% 0%, 86% 0%, 100% 100%, 0% 100%)',
                          background: 'linear-gradient(180deg, rgba(212,230,100,0.34) 0%, rgba(212,230,100,0.08) 76%, transparent 100%)',
                        }}
                      />
                    </>
                  )}
                  <CatIcon
                    className={`relative z-10 h-3.5 w-3.5 shrink-0 transition-transform group-hover:scale-110 ${
                      isCatActive ? 'text-[#D4E664] drop-shadow-[0_0_6px_rgba(212,230,100,0.7)]' : 'text-[#D4E664]/75'
                    }`}
                  />
                  <span className="relative z-10">{lang === 'ta' ? catLink.ta : catLink.en}</span>
                </button>
              );
            })}
          </div>
          <Link
            to="/terminal"
            className="hidden lg:inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-full border border-[#D4E664]/50 text-[#D4E664] hover:bg-[#D4E664] hover:text-[#15291D] transition-colors shrink-0"
          >
            <Tablet className="h-3.5 w-3.5 shrink-0" />
            <span>{lang === 'ta' ? 'சுய சேவை கியோஸ்க்' : 'Self-Service Kiosk'}</span>
          </Link>
        </div>
      </div>

      <SecretOtpDialModal open={secretOpen} onClose={() => setSecretOpen(false)} />
    </header>
  );
}
