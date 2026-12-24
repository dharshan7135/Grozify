import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Truck as DeliveryTruck,
  Package,
  Phone,
  MapPin,
  Edit2 as EditPencil,
  Eye,
  Plus,
  AlertTriangle as WarningTriangle,
} from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { formatINR } from '../../utils/formatters';

export function SupplierProductDiagram({
  suppliers = [],
  onInspectSupplier,
  onEditSupplier,
  onPlaceOrder,
  canWriteSuppliers = false,
  canWritePurchases = false,
}) {
  const navigate = useNavigate();
  const [filterMode, setFilterMode] = useState('all'); // all | mapped | lowStock
  const [expandedMap, setExpandedMap] = useState({});

  const stats = useMemo(() => {
    let totalLinks = 0;
    let lowStockCount = 0;
    let mappedSuppliers = 0;
    for (const s of suppliers) {
      const list = s.suppliedProducts || [];
      if (list.length > 0) mappedSuppliers += 1;
      totalLinks += list.length;
      for (const sp of list) {
        if (
          sp.availableStock !== undefined &&
          sp.minStockLevel !== undefined &&
          Number(sp.availableStock) <= Number(sp.minStockLevel)
        ) {
          lowStockCount += 1;
        }
      }
    }
    return {
      totalSuppliers: suppliers.length,
      mappedSuppliers,
      totalLinks,
      lowStockCount,
    };
  }, [suppliers]);

  const visibleSuppliers = useMemo(() => {
    return suppliers.filter((s) => {
      const list = s.suppliedProducts || [];
      if (filterMode === 'mapped') return list.length > 0;
      if (filterMode === 'lowStock') {
        return list.some(
          (sp) =>
            sp.availableStock !== undefined &&
            sp.minStockLevel !== undefined &&
            Number(sp.availableStock) <= Number(sp.minStockLevel)
        );
      }
      return true;
    });
  }, [suppliers, filterMode]);

  if (suppliers.length === 0) {
    return (
      <div className="erp-card p-8 text-center">
        <DeliveryTruck className="h-10 w-10 mx-auto mb-3 opacity-50" />
        <h3 className="font-semibold text-sm">No suppliers found</h3>
        <p className="text-xs mt-1" style={{ color: 'var(--color-ink-muted)' }}>
          Add a supplier or adjust your search filter to view the Supplier-Product flow diagram.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Flow Summary & Filter Strip */}
      <div className="erp-card p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div>
            <span style={{ color: 'var(--color-ink-muted)' }}>Suppliers: </span>
            <span className="font-bold font-mono-num">{stats.totalSuppliers}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-ink-muted)' }}>Mapped Products: </span>
            <span className="font-bold font-mono-num">{stats.totalLinks}</span>
          </div>
          <div>
            <span style={{ color: 'var(--color-ink-muted)' }}>Low-Stock Supplied Items: </span>
            <Badge tone={stats.lowStockCount > 0 ? 'warning' : 'success'}>
              {stats.lowStockCount}
            </Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all', label: `All (${stats.totalSuppliers})` },
            { id: 'mapped', label: `With Products (${stats.mappedSuppliers})` },
            { id: 'lowStock', label: 'Has Low Stock' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className="px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors"
              style={{
                backgroundColor: filterMode === f.id ? 'var(--color-active-bg)' : 'var(--color-surface)',
                color: filterMode === f.id ? 'var(--color-active-fg)' : 'var(--color-ink)',
                borderColor: filterMode === f.id ? 'transparent' : 'var(--color-border)',
              }}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {visibleSuppliers.length === 0 ? (
        <div className="erp-card p-8 text-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
          No suppliers match this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleSuppliers.map((supplier) => {
            const products = supplier.suppliedProducts || [];
            const isExpanded = Boolean(expandedMap[supplier.id]);
            const displayedProducts = isExpanded ? products : products.slice(0, 6);
            const hasMore = products.length > 6;
            const lowCount = products.filter(
              (sp) =>
                sp.availableStock !== undefined &&
                sp.minStockLevel !== undefined &&
                Number(sp.availableStock) <= Number(sp.minStockLevel)
            ).length;

            return (
              <div
                key={supplier.id}
                className="erp-card p-4 sm:p-5 overflow-hidden"
              >
                <div className="flex flex-col lg:flex-row items-stretch gap-4">
                  {/* LEFT NODE: Supplier Details */}
                  <div
                    className="lg:w-[300px] shrink-0 rounded-xl border-2 p-4 flex flex-col justify-between gap-3"
                    style={{
                      borderColor: 'var(--color-active-bg)',
                      backgroundColor: 'var(--color-surface-subtle)',
                    }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[10px] font-mono-num uppercase tracking-wider" style={{ color: 'var(--color-ink-muted)' }}>
                            {supplier.supplierCode || `SUP-${supplier.id}`}
                          </div>
                          <h3 className="text-sm font-bold leading-snug truncate">
                            {supplier.businessName}
                          </h3>
                        </div>
                        <Badge tone={supplier.isActive === false ? 'neutral' : 'success'}>
                          {supplier.isActive === false ? 'Inactive' : 'Active'}
                        </Badge>
                      </div>

                      <div className="space-y-1 text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                        {supplier.contactPerson && (
                          <div className="font-medium" style={{ color: 'var(--color-ink)' }}>
                            Contact: {supplier.contactPerson}
                          </div>
                        )}
                        {supplier.phone && (
                          <div className="flex items-center gap-1.5 font-mono-num">
                            <Phone className="h-3.5 w-3.5 shrink-0" />
                            <span>{supplier.phone}</span>
                          </div>
                        )}
                        {(supplier.city || supplier.state) && (
                          <div className="flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">
                              {[supplier.city, supplier.state].filter(Boolean).join(', ')}
                            </span>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                          {supplier.paymentTermsDays != null && (
                            <span className="px-2 py-0.5 rounded border" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
                              Terms: {supplier.paymentTermsDays}d
                            </span>
                          )}
                          {supplier.gstin && (
                            <span className="px-2 py-0.5 rounded border font-mono-num" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}>
                              GST: {supplier.gstin}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--color-border)' }}>
                      <div className="text-[11px] font-semibold">
                        {products.length} Product{products.length === 1 ? '' : 's'}
                        {lowCount > 0 && (
                          <span className="ml-1.5 text-[10px] font-bold" style={{ color: 'var(--color-danger-solid)' }}>
                            ({lowCount} low)
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {onInspectSupplier && (
                          <Button size="sm" variant="secondary" onClick={() => onInspectSupplier(supplier.id, 'products')}>
                            <Eye className="h-3.5 w-3.5" /> View
                          </Button>
                        )}
                        {canWriteSuppliers && onEditSupplier && (
                          <Button size="sm" variant="secondary" onClick={() => onEditSupplier(supplier)}>
                            <EditPencil className="h-3.5 w-3.5" /> Edit
                          </Button>
                        )}
                        {canWritePurchases && onPlaceOrder && (
                          <Button size="sm" onClick={() => onPlaceOrder(supplier.id)}>
                            <Plus className="h-3.5 w-3.5" /> PO
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* CENTER FLOW CONNECTOR (Desktop SVG Arrow Branch) */}
                  <div className="hidden lg:flex items-center justify-center w-12 shrink-0 relative">
                    <svg className="w-12 h-16" viewBox="0 0 48 64" fill="none">
                      <defs>
                        <marker
                          id={`arrow-${supplier.id}`}
                          markerWidth="6"
                          markerHeight="6"
                          refX="5"
                          refY="3"
                          orient="auto"
                        >
                          <path d="M0,0 L6,3 L0,6 Z" fill="var(--color-active-bg)" />
                        </marker>
                      </defs>
                      <path
                        d="M0 32 H38"
                        stroke="var(--color-active-bg)"
                        strokeWidth="2"
                        markerEnd={`url(#arrow-${supplier.id})`}
                      />
                      {products.length > 1 && (
                        <>
                          <path d="M18 32 V10 H38" stroke="var(--color-border-strong)" strokeWidth="1.5" />
                          <path d="M18 32 V54 H38" stroke="var(--color-border-strong)" strokeWidth="1.5" />
                        </>
                      )}
                    </svg>
                  </div>

                  {/* RIGHT NODES: Products Provided by This Supplier */}
                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    {products.length === 0 ? (
                      <div
                        className="rounded-xl border border-dashed p-5 text-center text-xs flex flex-col items-center justify-center gap-2"
                        style={{ borderColor: 'var(--color-border-strong)', color: 'var(--color-ink-muted)' }}
                      >
                        <div>No products assigned to {supplier.businessName} yet.</div>
                        {canWriteSuppliers && onEditSupplier && (
                          <Button size="sm" variant="secondary" onClick={() => onEditSupplier(supplier)}>
                            <Plus className="h-3.5 w-3.5" /> Assign Products
                          </Button>
                        )}
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2.5">
                          {displayedProducts.map((prod) => {
                            const isLow =
                              prod.availableStock !== undefined &&
                              prod.minStockLevel !== undefined &&
                              Number(prod.availableStock) <= Number(prod.minStockLevel);
                            const supplyPrice = prod.supplyPrice ?? prod.supplierCost ?? prod.lastCost ?? 0;

                            return (
                              <div
                                key={prod.productId}
                                onClick={() => navigate(`/products/${prod.productId}`)}
                                className="rounded-xl border p-3 hover:bg-[var(--color-surface-hover)] transition-colors cursor-pointer flex flex-col justify-between gap-2"
                                style={{
                                  borderColor: isLow ? 'var(--color-danger-solid)' : 'var(--color-border)',
                                  backgroundColor: 'var(--color-surface)',
                                }}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                      <Package className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                      <span className="text-xs font-semibold truncate">{prod.name}</span>
                                    </div>
                                    <div className="text-[10px] font-mono-num mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                                      {prod.sku || '—'}
                                      {prod.categoryName ? ` · ${prod.categoryName}` : ''}
                                    </div>
                                  </div>
                                  {isLow && (
                                    <span title="Low stock">
                                      <WarningTriangle className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--color-danger-solid)' }} />
                                    </span>
                                  )}
                                </div>

                                <div className="flex items-center justify-between gap-2 pt-1 border-t text-[11px]" style={{ borderColor: 'var(--color-border)' }}>
                                  <div>
                                    <span style={{ color: 'var(--color-ink-muted)' }}>Cost: </span>
                                    <span className="font-mono-num font-bold">
                                      {Number(supplyPrice) > 0 ? formatINR(supplyPrice) : '—'}
                                    </span>
                                  </div>
                                  <Badge tone={isLow ? 'warning' : 'success'}>
                                    {prod.availableStock ?? '—'} {prod.unitShortCode || ''}
                                  </Badge>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {hasMore && (
                          <div className="mt-2.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedMap((prev) => ({ ...prev, [supplier.id]: !prev[supplier.id] }))
                              }
                              className="text-xs font-semibold underline cursor-pointer"
                              style={{ color: 'var(--color-accent-text)' }}
                            >
                              {isExpanded
                                ? 'Show fewer products'
                                : `Show all ${products.length} products (+${products.length - 6} more)`}
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
