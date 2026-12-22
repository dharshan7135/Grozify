import { SlidersHorizontal, Tag, CheckCircle2, RotateCcw } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';

function CategoryTwoToneIcon({ slug = '', name = '' }) {
  const key = `${slug} ${name}`.toLowerCase();
  const stroke = 'currentColor';
  const accent = '#D4E664';

  if (key === 'all') {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M9 12h18l-1.5 16a2 2 0 0 1-2 1.8h-11a2 2 0 0 1-2-1.8L9 12Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <path d="M13 12V9a5 5 0 0 1 10 0v3" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        <path d="M13.5 17.5c1.2 2 3 3 4.5 3s3.3-1 4.5-3" stroke={accent} strokeWidth="2.4" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes('rice') || key.includes('grain')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M10 13c0-2 2-3.5 8-3.5s8 1.5 8 3.5l1.5 13.5a2.5 2.5 0 0 1-2.5 2.8H11a2.5 2.5 0 0 1-2.5-2.8L10 13Z" stroke={stroke} strokeWidth="2" />
        <rect x="11" y="18" width="14" height="5" rx="1.5" fill={accent} />
        <path d="M14 9.5L12.5 6.5M18 9.5V6M22 9.5l1.5-3" stroke={stroke} strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes('pulse') || key.includes('lentil')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <rect x="11" y="10" width="14" height="19" rx="3" stroke={stroke} strokeWidth="2" />
        <rect x="13" y="7" width="10" height="3" rx="1" fill={accent} stroke={stroke} strokeWidth="1.5" />
        <rect x="12" y="17" width="12" height="5" fill={accent} />
      </svg>
    );
  }
  if (key.includes('oil') || key.includes('ghee')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M15 7h6v4l3.5 4.5V28a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V15.5L15 11V7Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <path d="M18 18c-2 2.4-2.8 4-2.8 5.2a2.8 2.8 0 0 0 5.6 0c0-1.2-.8-2.8-2.8-5.2Z" fill={accent} />
      </svg>
    );
  }
  if (key.includes('spice') || key.includes('masala')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M8 18h20a10 10 0 0 1-20 0Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <path d="M11 18c1-3.5 3.5-5 7-5s6 1.5 7 5" fill={accent} />
        <path d="M23 9l-3 7" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (key.includes('snack')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <rect x="10" y="8" width="16" height="20" rx="2.5" stroke={stroke} strokeWidth="2" />
        <rect x="11" y="13" width="14" height="5" fill={accent} />
        <circle cx="18" cy="22" r="2" fill={stroke} />
      </svg>
    );
  }
  if (key.includes('beverage') || key.includes('drink')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M10 14h13v10a5 5 0 0 1-5 5h-3a5 5 0 0 1-5-5V14Z" stroke={stroke} strokeWidth="2" />
        <path d="M23 16h2.5a2.5 2.5 0 0 1 0 5H23" stroke={stroke} strokeWidth="2" />
        <rect x="11" y="17" width="11" height="4" fill={accent} />
      </svg>
    );
  }
  if (key.includes('dairy') || key.includes('milk')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M12 13l3-5h6l3 5v15a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2V13Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <rect x="13" y="18" width="10" height="6" fill={accent} />
      </svg>
    );
  }
  if (key.includes('personal') || key.includes('care')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <rect x="13" y="12" width="10" height="17" rx="2" stroke={stroke} strokeWidth="2" />
        <path d="M16 12V8h5" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
        <rect x="14.5" y="17" width="7" height="5" rx="1" fill={accent} />
      </svg>
    );
  }
  if (key.includes('household') || key.includes('home')) {
    return (
      <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
        <path d="M12 9h12l2 10H10l2-10Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
        <path d="M13 10h10l.5 3h-11L13 10Z" fill={accent} />
        <path d="M18 19v9M13 28h10" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  // Cleaning Products
  return (
    <svg viewBox="0 0 36 36" className="h-7 w-7" fill="none">
      <path d="M14 13h8l2 15a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2l2-15Z" stroke={stroke} strokeWidth="2" strokeLinejoin="round" />
      <path d="M15 13V9h7l2 2" stroke={stroke} strokeWidth="2" strokeLinecap="round" />
      <rect x="14" y="19" width="8" height="5" rx="1" fill={accent} />
    </svg>
  );
}

export function CategoryRail({
  categories,
  categoryCounts,
  totalProducts,
  selectedCat,
  onSelectCat,
  inStockOnly,
  onToggleInStockOnly,
  dealsOnly,
  onToggleDealsOnly,
  sortBy,
  onSortChange,
  filteredCount,
  hasActiveFilters,
  onResetFilters,
}) {
  const { t, lang, categoryName } = useLanguage();

  return (
    <section className="space-y-3">
      {/* Flipkart-Style Two-Tone Line-Art Category Icon Strip */}
      <div
        className="erp-card px-3 py-2.5 flex items-stretch gap-2 sm:gap-4 overflow-x-auto sf-no-scrollbar"
      >
        <button
          type="button"
          onClick={() => onSelectCat('')}
          className="relative shrink-0 flex flex-col items-center gap-1.5 px-2.5 py-1.5 cursor-pointer group transition-all"
          style={{ color: selectedCat === '' ? 'var(--color-ink)' : 'var(--color-ink-muted)' }}
        >
          <div
            className="h-12 w-12 rounded-2xl flex items-center justify-center transition-all group-hover:-translate-y-0.5"
            style={{
              backgroundColor: selectedCat === '' ? 'var(--color-accent-subtle)' : 'var(--color-surface-subtle)',
            }}
          >
            <CategoryTwoToneIcon slug="all" name="all" />
          </div>
          <span className={`text-[11px] whitespace-nowrap ${selectedCat === '' ? 'font-extrabold' : 'font-semibold'}`}>
            {lang === 'ta' ? 'உங்களுக்காக' : 'For You'}
          </span>
          {selectedCat === '' && (
            <span
              className="absolute bottom-0 inset-x-2 h-[3px] rounded-full"
              style={{ backgroundColor: 'var(--color-accent)' }}
            />
          )}
        </button>

        {categories.map((c) => {
          const active = String(selectedCat) === String(c.id);
          const count = categoryCounts.get(String(c.id)) || 0;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => onSelectCat(String(c.id))}
              title={`${categoryName(c)} (${count})`}
              className="relative shrink-0 flex flex-col items-center gap-1.5 px-2.5 py-1.5 cursor-pointer group transition-all"
              style={{ color: active ? 'var(--color-ink)' : 'var(--color-ink-muted)' }}
            >
              <div
                className="h-12 w-12 rounded-2xl flex items-center justify-center transition-all group-hover:-translate-y-0.5"
                style={{
                  backgroundColor: active ? 'var(--color-accent-subtle)' : 'var(--color-surface-subtle)',
                }}
              >
                <CategoryTwoToneIcon slug={c.slug} name={c.name} />
              </div>
              <span className={`text-[11px] max-w-[92px] truncate ${active ? 'font-extrabold' : 'font-semibold'}`}>
                {c.name && categoryName(c)}
              </span>
              {active && (
                <span
                  className="absolute bottom-0 inset-x-2 h-[3px] rounded-full"
                  style={{ backgroundColor: 'var(--color-accent)' }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Filter & Sort Toolbar */}
      <div
        className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--color-surface)',
          borderColor: 'var(--color-border)',
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold mr-1" style={{ color: 'var(--color-ink-muted)' }}>
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {t('shop.showingProducts', { count: filteredCount })}
          </span>

          <button
            type="button"
            onClick={onToggleInStockOnly}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: inStockOnly ? 'var(--color-success-soft)' : 'var(--color-surface-subtle)',
              color: inStockOnly ? 'var(--color-success)' : 'var(--color-ink-muted)',
              borderColor: inStockOnly ? 'var(--color-success)' : 'var(--color-border)',
            }}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t('shop.inStockOnly')}
          </button>

          <button
            type="button"
            onClick={onToggleDealsOnly}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer transition-colors"
            style={{
              backgroundColor: dealsOnly ? 'var(--color-accent-soft)' : 'var(--color-surface-subtle)',
              color: dealsOnly ? 'var(--color-accent-text)' : 'var(--color-ink-muted)',
              borderColor: dealsOnly ? 'var(--color-accent)' : 'var(--color-border)',
            }}
          >
            <Tag className="h-3.5 w-3.5" />
            {t('shop.dealsOnly')}
          </button>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold hover:underline cursor-pointer"
              style={{ color: 'var(--color-ink-muted)' }}
            >
              <RotateCcw className="h-3 w-3" />
              {t('shop.clearFilters')}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            value={sortBy}
            onChange={(e) => onSortChange(e.target.value)}
            aria-label="Sort products"
            className="rounded-lg border px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'var(--color-surface-subtle)',
              color: 'var(--color-ink)',
              borderColor: 'var(--color-border-strong)',
            }}
          >
            <option value="featured">{t('shop.sortFeatured')}</option>
            <option value="savings">{t('shop.sortSavings')}</option>
            <option value="price-asc">{t('shop.sortPriceAsc')}</option>
            <option value="price-desc">{t('shop.sortPriceDesc')}</option>
            <option value="name">{t('shop.sortName')}</option>
          </select>
        </div>
      </div>
    </section>
  );
}
