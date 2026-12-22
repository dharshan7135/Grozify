import { useMemo, useRef, useState } from 'react';
import {
  PackageSearch,
  SlidersHorizontal,
  ChevronRight,
  Tag,
  X,
  RotateCcw,
} from 'lucide-react';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatINR } from '../../utils/formatters';
import { getProductImageUrl } from '../../utils/productImages';
import { Button } from '../../components/ui/Button';
import { MorphingInfinity } from '@/components/loading-ui/morphing-infinity';
import { StorefrontHero } from './components/StorefrontHero';
import { CategoryRail } from './components/CategoryRail';
import { ProductCard } from './components/ProductCard';
import { useStorefront } from './StorefrontShell';

export function StorefrontPage() {
  const { t, lang, productName, categoryName, brandName } = useLanguage();
  const catalogSectionRef = useRef(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const {
    catalog,
    loading,
    search,
    setSearch,
    selectedCat,
    setSelectedCat,
    selectedBrands,
    setSelectedBrands,
    priceMax,
    setPriceMax,
    inStockOnly,
    setInStockOnly,
    dealsOnly,
    setDealsOnly,
    sortBy,
    setSortBy,
    showCategoryGrid,
    setShowCategoryGrid,
    cartQtyById,
    customer,
    isAuthenticated,
    openAuthModal,
    openProductOrPromptLogin,
    freeThreshold,
    storePhoneClean,
    addToCart,
    updateQty,
  } = useStorefront();

  const categoryCounts = useMemo(() => {
    const map = new Map();
    catalog.products.forEach((p) => {
      const key = String(p.categoryId);
      map.set(key, (map.get(key) || 0) + 1);
    });
    return map;
  }, [catalog.products]);

  const categorySamples = useMemo(() => {
    const map = new Map();
    catalog.products.forEach((p) => {
      const key = String(p.categoryId);
      if (!map.has(key)) map.set(key, p);
    });
    return map;
  }, [catalog.products]);

  const brandOptions = useMemo(() => {
    const map = new Map();
    catalog.products.forEach((p) => {
      if (!p.brand?.id && !p.brand?.name) return;
      const key = String(p.brand.id || p.brand.name);
      const prev = map.get(key) || { key, brand: p.brand, count: 0 };
      prev.count += 1;
      map.set(key, prev);
    });
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [catalog.products]);

  const maxCatalogPrice = useMemo(() => {
    let maxP = 1000;
    catalog.products.forEach((p) => {
      const v = Number(p.sellingPrice || 0);
      if (v > maxP) maxP = v;
    });
    return Math.ceil(maxP / 100) * 100;
  }, [catalog.products]);

  const effectivePriceMax = priceMax === null ? maxCatalogPrice : priceMax;

  const inStockCount = useMemo(
    () => catalog.products.filter((p) => p.inStock).length,
    [catalog.products]
  );

  const topDeals = useMemo(() => {
    return [...catalog.products]
      .filter((p) => p.inStock && Number(p.mrp) > Number(p.sellingPrice))
      .sort((a, b) => {
        const pctA = a.mrp > 0 ? (a.mrp - a.sellingPrice) / a.mrp : 0;
        const pctB = b.mrp > 0 ? (b.mrp - b.sellingPrice) / b.mrp : 0;
        return pctB - pctA;
      })
      .slice(0, 8);
  }, [catalog.products]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = catalog.products.filter((p) => {
      if (selectedCat && String(p.categoryId) !== String(selectedCat)) return false;
      if (selectedBrands.length > 0) {
        const bKey = String(p.brand?.id || p.brand?.name || '');
        if (!selectedBrands.includes(bKey)) return false;
      }
      if (priceMax !== null && Number(p.sellingPrice || 0) > priceMax) return false;
      if (inStockOnly && !p.inStock) return false;
      if (dealsOnly && !(Number(p.mrp) > Number(p.sellingPrice))) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        productName(p).toLowerCase().includes(q) ||
        (p.sku || '').toLowerCase().includes(q) ||
        (p.category?.name || '').toLowerCase().includes(q) ||
        categoryName(p.category).toLowerCase().includes(q) ||
        (p.brand?.name || '').toLowerCase().includes(q) ||
        brandName(p.brand).toLowerCase().includes(q)
      );
    });

    if (sortBy === 'price-asc') {
      return [...list].sort((a, b) => Number(a.sellingPrice) - Number(b.sellingPrice));
    }
    if (sortBy === 'price-desc') {
      return [...list].sort((a, b) => Number(b.sellingPrice) - Number(a.sellingPrice));
    }
    if (sortBy === 'savings') {
      return [...list].sort(
        (a, b) => Math.max(0, b.mrp - b.sellingPrice) - Math.max(0, a.mrp - a.sellingPrice)
      );
    }
    if (sortBy === 'name') {
      return [...list].sort((a, b) => productName(a).localeCompare(productName(b)));
    }
    return list;
  }, [
    catalog.products,
    search,
    selectedCat,
    selectedBrands,
    priceMax,
    inStockOnly,
    dealsOnly,
    sortBy,
    productName,
    categoryName,
    brandName,
  ]);

  const hasActiveFilters = Boolean(
    search.trim() ||
      selectedCat ||
      selectedBrands.length > 0 ||
      priceMax !== null ||
      inStockOnly ||
      dealsOnly ||
      sortBy !== 'featured'
  );

  const resetFilters = () => {
    setSearch('');
    setSelectedCat('');
    setSelectedBrands([]);
    setPriceMax(null);
    setInStockOnly(false);
    setDealsOnly(false);
    setSortBy('featured');
  };

  const toggleBrand = (key) => {
    setSelectedBrands((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const activeCategoryObj = useMemo(
    () => catalog.categories.find((c) => String(c.id) === String(selectedCat)) || null,
    [catalog.categories, selectedCat]
  );

  const scrollToCatalog = () => {
    catalogSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const renderFilterPanel = () => (
    <div className="space-y-4">
      <div className="flex items-center justify-between border-b pb-2.5" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-center gap-2 font-display font-bold text-sm">
          <SlidersHorizontal className="h-4 w-4" style={{ color: 'var(--color-accent)' }} />
          <span>{lang === 'ta' ? 'வடிகட்டிகள்' : 'Filters'}</span>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer hover:underline"
            style={{ color: 'var(--color-accent)' }}
          >
            <RotateCcw className="h-3 w-3" />
            {lang === 'ta' ? 'மீட்டமை' : 'Reset'}
          </button>
        )}
      </div>

      {/* Category Filter */}
      <div className="space-y-2">
        <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
          {lang === 'ta' ? 'வகை' : 'Category'}
        </div>
        <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
          <label className="flex items-center justify-between gap-2 text-xs py-1 cursor-pointer">
            <span className="flex items-center gap-2">
              <input
                type="radio"
                name="sf-cat-filter"
                checked={!selectedCat}
                onChange={() => setSelectedCat('')}
                className="accent-amber-500"
              />
              <span className={!selectedCat ? 'font-bold' : ''}>
                {lang === 'ta' ? 'அனைத்து வகைகள்' : 'All Categories'}
              </span>
            </span>
            <span className="font-mono-num text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
              {catalog.products.length}
            </span>
          </label>
          {catalog.categories.map((cat) => {
            const count = categoryCounts.get(String(cat.id)) || 0;
            const checked = String(selectedCat) === String(cat.id);
            return (
              <label key={cat.id} className="flex items-center justify-between gap-2 text-xs py-1 cursor-pointer">
                <span className="flex items-center gap-2 min-w-0">
                  <input
                    type="radio"
                    name="sf-cat-filter"
                    checked={checked}
                    onChange={() => setSelectedCat(String(cat.id))}
                    className="accent-amber-500 shrink-0"
                  />
                  <span className={`truncate ${checked ? 'font-bold' : ''}`}>{categoryName(cat)}</span>
                </span>
                <span className="font-mono-num text-[11px] shrink-0" style={{ color: 'var(--color-ink-muted)' }}>
                  {count}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Brand Filter */}
      {brandOptions.length > 0 && (
        <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
          <div className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
            {lang === 'ta' ? 'பிராண்ட்' : 'Brand'}
          </div>
          <div className="space-y-1 max-h-44 overflow-y-auto pr-1">
            {brandOptions.map(({ key, brand, count }) => {
              const checked = selectedBrands.includes(key);
              return (
                <label key={key} className="flex items-center justify-between gap-2 text-xs py-1 cursor-pointer">
                  <span className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBrand(key)}
                      className="accent-amber-500 rounded shrink-0"
                    />
                    <span className={`truncate ${checked ? 'font-bold' : ''}`}>{brandName(brand)}</span>
                  </span>
                  <span className="font-mono-num text-[11px] shrink-0" style={{ color: 'var(--color-ink-muted)' }}>
                    {count}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {/* Price Range Slider */}
      <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
            {lang === 'ta' ? 'விலை வரம்பு' : 'Price Range'}
          </span>
          <span className="font-mono-num font-bold">
            ₹0 – {formatINR(effectivePriceMax)}
          </span>
        </div>
        <input
          type="range"
          min={20}
          max={maxCatalogPrice}
          step={10}
          value={effectivePriceMax}
          onChange={(e) => {
            const v = Number(e.target.value);
            setPriceMax(v >= maxCatalogPrice ? null : v);
          }}
          className="w-full accent-amber-500 cursor-pointer"
        />
        <div className="flex justify-between text-[10px] font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
          <span>₹0</span>
          <span>{formatINR(Math.round(maxCatalogPrice / 2))}</span>
          <span>{formatINR(maxCatalogPrice)}+</span>
        </div>
      </div>

      {/* Availability & Deals */}
      <div className="space-y-2 border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={inStockOnly}
            onChange={() => setInStockOnly((v) => !v)}
            className="accent-amber-500 rounded"
          />
          <span>{t('shop.inStockOnly')}</span>
        </label>
        <label className="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={dealsOnly}
            onChange={() => setDealsOnly((v) => !v)}
            className="accent-amber-500 rounded"
          />
          <span>{t('shop.dealsOnly')}</span>
        </label>
      </div>
    </div>
  );

  return (
    <main className="flex-1 w-full px-4 sm:px-6 lg:px-8 py-5 space-y-5 storefront-motion-ready">
      <StorefrontHero
        store={catalog.store}
        freeThreshold={freeThreshold}
        storePhoneClean={storePhoneClean}
        totalProducts={catalog.products.length}
        inStockCount={inStockCount}
        categoriesCount={catalog.categories.length}
        categories={catalog.categories}
        categorySamples={categorySamples}
        products={catalog.products}
        customer={customer}
        onOpenAuth={openAuthModal}
        selectedCat={selectedCat}
        onSelectCategory={(catId) => {
          setSelectedCat(catId);
          setShowCategoryGrid(false);
          scrollToCatalog();
        }}
        onSelectBudget={(cap) => {
          setPriceMax(cap);
          setShowCategoryGrid(false);
          scrollToCatalog();
        }}
        onViewAllCategories={() => {
          setShowCategoryGrid((v) => !v);
        }}
        topDeals={topDeals}
        cartQtyById={cartQtyById}
        onAddToCart={addToCart}
        onUpdateQty={updateQty}
        onOpenProduct={openProductOrPromptLogin}
        onBrowseDeals={() => {
          setShowCategoryGrid(false);
          setDealsOnly(true);
          setSortBy('savings');
          scrollToCatalog();
        }}
        onScrollToCatalog={scrollToCatalog}
      />

      {/* Panel 2: Full Category Grid View (when All Categories / View All is active) */}
      {showCategoryGrid && (
        <section className="erp-card p-5 space-y-4 sf-card-reveal">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <div className="text-[11px] flex items-center gap-1" style={{ color: 'var(--color-ink-muted)' }}>
                <span>{lang === 'ta' ? 'முகப்பு' : 'Home'}</span>
                <ChevronRight className="h-3 w-3" />
                <span className="font-semibold" style={{ color: 'var(--color-ink)' }}>
                  {lang === 'ta' ? 'வகைகள்' : 'Categories'}
                </span>
              </div>
              <h2 className="font-display font-bold text-lg">
                {lang === 'ta' ? 'அனைத்து மளிகை வகைகள்' : 'Browse All Categories'}
              </h2>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setShowCategoryGrid(false)}>
              <X className="h-3.5 w-3.5" />
              {lang === 'ta' ? 'மூடு' : 'Close'}
            </Button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {catalog.categories.map((cat) => {
              const sample = categorySamples.get(String(cat.id));
              const count = categoryCounts.get(String(cat.id)) || 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCat(String(cat.id));
                    setShowCategoryGrid(false);
                    scrollToCatalog();
                  }}
                  className="rounded-2xl border p-4 text-center transition-all hover:-translate-y-1 hover:shadow-lg cursor-pointer group"
                  style={{
                    backgroundColor: 'var(--color-surface-subtle)',
                    borderColor: 'var(--color-border)',
                  }}
                >
                  <div
                    className="h-28 rounded-xl mb-3 flex items-center justify-center p-2 overflow-hidden"
                    style={{ backgroundColor: 'var(--color-image-well)' }}
                  >
                    {sample && (
                      <img
                        src={getProductImageUrl(sample)}
                        alt={categoryName(cat)}
                        className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-110"
                      />
                    )}
                  </div>
                  <div className="font-display font-bold text-sm">{categoryName(cat)}</div>
                  <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                    {count} {lang === 'ta' ? 'பொருட்கள்' : 'items'}
                  </div>
                </button>
              );
            })}
            {/* Offers & Combos Card */}
            <button
              type="button"
              onClick={() => {
                setSelectedCat('');
                setDealsOnly(true);
                setSortBy('savings');
                setShowCategoryGrid(false);
                scrollToCatalog();
              }}
              className="rounded-2xl border p-4 text-center transition-all hover:-translate-y-1 hover:shadow-lg cursor-pointer group flex flex-col items-center justify-center"
              style={{
                backgroundColor: 'var(--color-accent-subtle)',
                borderColor: 'var(--color-accent)',
              }}
            >
              <div
                className="h-16 w-16 rounded-2xl mb-3 flex items-center justify-center"
                style={{ backgroundColor: 'var(--color-accent)', color: 'var(--color-accent-ink)' }}
              >
                <Tag className="h-8 w-8" />
              </div>
              <div className="font-display font-bold text-sm">
                {lang === 'ta' ? 'சலுகைகள் & காம்போ' : 'Offers & Combos'}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                {topDeals.length}+ {lang === 'ta' ? 'தள்ளுபடிகள்' : 'deals'}
              </div>
            </button>
          </div>
        </section>
      )}

      <div ref={catalogSectionRef} className="scroll-mt-24 space-y-4">
        <CategoryRail
          categories={catalog.categories}
          categoryCounts={categoryCounts}
          totalProducts={catalog.products.length}
          selectedCat={selectedCat}
          onSelectCat={setSelectedCat}
          inStockOnly={inStockOnly}
          onToggleInStockOnly={() => setInStockOnly((v) => !v)}
          dealsOnly={dealsOnly}
          onToggleDealsOnly={() => setDealsOnly((v) => !v)}
          sortBy={sortBy}
          onSortChange={setSortBy}
          filteredCount={filteredProducts.length}
          hasActiveFilters={hasActiveFilters}
          onResetFilters={resetFilters}
        />

        {/* Panel 3: Product Listing with Left Filter Sidebar */}
        <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
          {/* Desktop Left Filters Sidebar */}
          <aside className="hidden lg:block erp-card p-4 sticky top-28">
            {renderFilterPanel()}
          </aside>

          <div className="space-y-3 min-w-0">
            {/* Breadcrumb + Mobile Filter Button */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <div className="text-xs flex items-center gap-1.5 flex-wrap" style={{ color: 'var(--color-ink-muted)' }}>
                <button type="button" onClick={resetFilters} className="hover:underline cursor-pointer">
                  {lang === 'ta' ? 'முகப்பு' : 'Home'}
                </button>
                <ChevronRight className="h-3 w-3" />
                <span className="font-semibold" style={{ color: 'var(--color-ink)' }}>
                  {activeCategoryObj ? categoryName(activeCategoryObj) : (lang === 'ta' ? 'அனைத்து பொருட்கள்' : 'All Products')}
                </span>
                {selectedBrands.length > 0 && (
                  <span className="text-[11px] px-2 py-0.5 rounded-full border" style={{ borderColor: 'var(--color-border)' }}>
                    {selectedBrands.length} {lang === 'ta' ? 'பிராண்ட்' : 'brand(s)'}
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="secondary"
                className="lg:hidden"
                onClick={() => setMobileFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                {lang === 'ta' ? 'வடிகட்டிகள்' : 'Filters'}
              </Button>
            </div>

            {mobileFiltersOpen && (
              <div className="lg:hidden erp-card p-4">
                {renderFilterPanel()}
              </div>
            )}

            {loading ? (
              <MorphingInfinity className="size-24" containerClassName="min-h-[320px]" />
            ) : filteredProducts.length === 0 ? (
              <div className="erp-card p-10 text-center space-y-3">
                <PackageSearch className="h-9 w-9 mx-auto" style={{ color: 'var(--color-ink-muted)' }} />
                <div className="font-display font-bold text-base">{t('shop.noProductsTitle')}</div>
                <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--color-ink-muted)' }}>
                  {t('shop.noProductsSub')}
                </p>
                {hasActiveFilters && (
                  <Button size="sm" variant="secondary" onClick={resetFilters}>
                    {t('shop.clearFilters')}
                  </Button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3 sm:gap-4">
                {filteredProducts.map((p, idx) => (
                  <ProductCard
                    key={p.id}
                    product={p}
                    index={idx}
                    inCartQty={cartQtyById.get(p.id) || 0}
                    isAuthenticated={isAuthenticated}
                    onOpenProduct={openProductOrPromptLogin}
                    onAddToCart={addToCart}
                    onUpdateQty={updateQty}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Amazon.in Signature "Back to top" Bar */}
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        className="w-full py-3 rounded-xl text-xs font-bold text-white transition-colors hover:brightness-110 cursor-pointer"
        style={{ backgroundColor: '#37475A' }}
      >
        {lang === 'ta' ? 'மேலே செல்லவும்' : 'Back to top'}
      </button>
    </main>
  );
}
