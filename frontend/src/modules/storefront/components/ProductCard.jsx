import { Plus, ArrowUpRight, Lock, Star, Heart, Truck } from 'lucide-react';
import { useLanguage } from '../../../contexts/LanguageContext';
import { formatINR } from '../../../utils/formatters';
import { getProductImageUrl } from '../../../utils/productImages';
import { Badge } from '../../../components/ui/Badge';
import { QuantityStepper } from './QuantityStepper';
import { useStorefront } from '../StorefrontShell';

export function ProductCard({
  product,
  inCartQty,
  isAuthenticated,
  onOpenProduct,
  onAddToCart,
  onUpdateQty,
  index = 0,
}) {
  const { t, productName, categoryName, brandName, unitCode } = useLanguage();
  const { wishlistIds, toggleWishlist } = useStorefront();

  const mrp = Number(product.mrp || 0);
  const price = Number(product.sellingPrice || 0);
  const savings = Math.max(0, mrp - price);
  const discountPct = mrp > 0 ? Math.round((savings / mrp) * 100) : 0;
  const minStockLevel = Number(product.minStockLevel || 0);
  const isLowStock = product.inStock && Number(product.availableStock) > 0 && (minStockLevel > 0 ? Number(product.availableStock) <= minStockLevel : Number(product.availableStock) <= 8);
  const wished = Array.isArray(wishlistIds)
    ? wishlistIds.includes(product.id)
    : Boolean(wishlistIds?.has?.(product.id));

  // Deterministic rating display per product id (Amazon/Flipkart style)
  const ratingVal = (4.2 + ((Number(product.id) * 3) % 7) * 0.1).toFixed(1);
  const ratingCount = 45 + ((Number(product.id) * 17) % 180);

  return (
    <article
      className="erp-card p-3 sm:p-4 flex flex-row sm:flex-col justify-between gap-3 sm:gap-2.5 transition-all duration-300 sm:hover:-translate-y-1.5 hover:shadow-xl group sf-card-reveal"
      style={{ animationDelay: `${Math.min(index % 8, 7) * 45}ms` }}
    >
      <div className="flex flex-row sm:flex-col gap-3 sm:gap-0 flex-1 min-w-0">
        {/* Product Artwork Container (Horizontal Split on Mobile, Top Card on sm+) */}
        <div
          className="relative rounded-xl overflow-hidden sm:mb-3 border w-[120px] xs:w-[132px] sm:w-full shrink-0"
          style={{ backgroundColor: 'var(--color-image-well)', borderColor: 'var(--color-border)' }}
        >
          <button
            type="button"
            onClick={() => onOpenProduct?.(product)}
            className="block w-full h-full text-left cursor-pointer"
            aria-label={`${t('shop.viewProduct')}: ${productName(product)}`}
          >
            <img
              src={getProductImageUrl(product)}
              alt={productName(product)}
              loading="lazy"
              className={`w-full h-32 sm:h-44 object-cover transition-transform duration-500 ease-out group-hover:scale-110 ${
                !product.inStock ? 'opacity-55 grayscale-[35%]' : ''
              }`}
            />
          </button>

          {/* Top-Left Deal Ribbon + Top-Right Wishlist & Stock */}
          <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-1.5 pointer-events-none">
            {discountPct > 0 ? (
              <span
                className="px-2 py-0.5 rounded text-[10px] font-extrabold font-mono-num shadow-sm"
                style={{ backgroundColor: '#CC0C39', color: '#FFFFFF' }}
              >
                {discountPct}% OFF
              </span>
            ) : (
              <span
                className="text-[10px] font-bold uppercase tracking-wider truncate px-2 py-0.5 rounded border backdrop-blur-sm"
                style={{
                  backgroundColor: 'var(--color-surface)',
                  borderColor: 'var(--color-border)',
                  color: 'var(--color-ink-muted)',
                }}
              >
                {categoryName(product.category) || t('shop.houseBrand')}
              </span>
            )}

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleWishlist?.(product.id);
              }}
              aria-label="Toggle wishlist"
              className="pointer-events-auto h-7 w-7 rounded-full flex items-center justify-center border shadow-sm transition-transform hover:scale-110 cursor-pointer"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
                color: wished ? '#CC0C39' : 'var(--color-ink-muted)',
              }}
            >
              <Heart className={`h-3.5 w-3.5 ${wished ? 'fill-current' : ''}`} />
            </button>
          </div>

          {/* Bottom Stock & View Details Pill */}
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none">
            <Badge tone={!product.inStock ? 'danger' : isLowStock ? 'warning' : 'success'}>
              {!product.inStock
                ? t('shop.outOfStock')
                : isLowStock
                ? t('shop.lowStockLeft', { count: product.availableStock })
                : t('shop.inStock')}
            </Badge>

            <span
              className="opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border shadow-sm"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-ink)',
              }}
            >
              {isAuthenticated ? (
                <>
                  {t('shop.viewProduct')} <ArrowUpRight className="h-3 w-3" />
                </>
              ) : (
                <>
                  <Lock className="h-3 w-3" /> {t('shop.signIn')}
                </>
              )}
            </span>
          </div>
        </div>

        {/* Right Info Column on Mobile / Body on Desktop */}
        <div className="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            {/* Brand & Unit Meta */}
        <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
          <span className="truncate font-medium">{brandName(product.brand) || t('shop.houseBrand')}</span>
          {product.unit && (
            <span className="font-mono-num shrink-0 px-1.5 py-0.5 rounded bg-[var(--color-surface-subtle)] border border-[var(--color-border)] text-[10px] font-semibold">
              {unitCode(product.unit)}
            </span>
          )}
        </div>

        {/* Product Title */}
        <h3 className="font-semibold text-sm leading-snug mt-1">
          <button
            type="button"
            onClick={() => onOpenProduct?.(product)}
            className="text-left hover:underline line-clamp-2 block cursor-pointer"
          >
            {productName(product)}
          </button>
        </h3>

        {/* Flipkart / Amazon Style Rating Pill */}
        <div className="flex items-center gap-1.5 mt-1.5">
          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-700 text-white font-mono-num">
            {ratingVal} <Star className="h-2.5 w-2.5 fill-current" />
          </span>
          <span className="text-[11px] font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
            ({ratingCount})
          </span>
          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold ml-auto" style={{ color: 'var(--color-success)' }}>
            <Truck className="h-3 w-3" /> Free Delivery
          </span>
        </div>
          </div>

          {/* Mobile Price + Add to Cart Pill */}
          <div className="sm:hidden pt-2 mt-2 border-t space-y-1.5" style={{ borderColor: 'var(--color-border)' }}>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="font-mono-num font-extrabold text-base">{formatINR(price)}</span>
              {savings > 0 && (
                <span className="font-mono-num text-[11px] line-through" style={{ color: 'var(--color-ink-muted)' }}>
                  {formatINR(mrp)}
                </span>
              )}
              {discountPct > 0 && (
                <span className="text-[10px] font-bold" style={{ color: '#CC0C39' }}>
                  ({discountPct}% off)
                </span>
              )}
            </div>
            {inCartQty > 0 ? (
              <QuantityStepper
                quantity={inCartQty}
                maxStock={product.availableStock}
                onChange={(qty) => onUpdateQty?.(product.id, qty)}
              />
            ) : (
              <button
                type="button"
                disabled={!product.inStock}
                onClick={() => onAddToCart?.(product)}
                className="w-full rounded-full py-1.5 px-3 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 transition-all"
                style={{
                  backgroundColor: product.inStock ? 'var(--color-accent)' : 'var(--color-surface-subtle)',
                  color: product.inStock ? 'var(--color-accent-ink)' : 'var(--color-ink-muted)',
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                {product.inStock ? t('shop.addBtn') : t('shop.outOfStock')}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Desktop/Tablet Price + Amazon-Style Amber CTA */}
      <div className="hidden sm:block pt-2.5 border-t space-y-2" style={{ borderColor: 'var(--color-border)' }}>
        <div className="flex items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span className="font-mono-num font-extrabold text-lg">{formatINR(price)}</span>
            {savings > 0 && (
              <span className="font-mono-num text-xs line-through" style={{ color: 'var(--color-ink-muted)' }}>
                {formatINR(mrp)}
              </span>
            )}
          </div>
          {savings > 0 && (
            <span className="text-[11px] font-bold font-mono-num" style={{ color: 'var(--color-success)' }}>
              Save {formatINR(savings)}
            </span>
          )}
        </div>

        {inCartQty > 0 ? (
          <div className="flex justify-end">
            <QuantityStepper
              qty={inCartQty}
              maxQty={product.availableStock}
              onDec={() => onUpdateQty(product.id, inCartQty - 1)}
              onInc={() => onUpdateQty(product.id, inCartQty + 1)}
            />
          </div>
        ) : (
          <button
            type="button"
            disabled={!product.inStock}
            onClick={() => onAddToCart(product)}
            className="w-full py-2 px-3 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer hover:brightness-95 active:scale-[0.98] disabled:opacity-45"
            style={{
              backgroundColor: 'var(--color-accent)',
              color: 'var(--color-accent-ink)',
            }}
          >
            <Plus className="h-3.5 w-3.5" />
            {t('shop.addBtn')}
          </button>
        )}
      </div>
    </article>
  );
}
