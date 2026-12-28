import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Plus,
  AlertTriangle,
  Eye,
  IndianRupee,
  Edit2,
  Package,
  Truck,
  ClipboardList,
  CheckCircle2,
  Clock,
  ArrowRight,
  FileDown,
  Trash2,
  Sparkles,
  GripVertical,
  Search,
  History,
  Kanban,
  Users,
  XCircle,
  LayoutGrid,
  List,
  MessageSquare,
  Send,
  Copy,
} from 'lucide-react';
import { SupplierProductDiagram } from './SupplierProductDiagram';
import { VisualTrackingSection } from './VisualTrackingSection';
import { buildPoStageMessage, buildSupplierMessageLinks } from '../../utils/supplierMessaging';
import { api, getErrorMessage } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { useAuth } from '../../contexts/AuthContext';
import { useLanguage } from '../../contexts/LanguageContext';
import { formatINR, formatDateIN } from '../../utils/formatters';
import { downloadPurchaseOrderPdf } from '../../utils/exportUtils';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { DataTable } from '../../components/ui/DataTable';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';

const TRACKING_COLUMNS = [
  {
    key: 'TO_ORDER',
    emoji: '📝',
    title: 'To Order',
    subtitle: 'Products that need to be ordered from the supplier',
    tone: 'neutral',
    accentBorder: 'var(--color-border-strong)',
    headerBg: 'var(--color-surface-subtle)',
    icon: ClipboardList,
    nextStatus: 'DELIVERY_IN_PROGRESS',
    nextLabel: 'Place Order',
  },
  {
    key: 'DELIVERY_IN_PROGRESS',
    emoji: '🚚',
    title: 'Delivery in Progress',
    subtitle: 'Orders placed and waiting for supplier delivery',
    tone: 'warning',
    accentBorder: 'var(--color-warning-soft)',
    headerBg: 'var(--color-warning-soft)',
    icon: Truck,
    nextStatus: 'RECEIVED',
    nextLabel: 'Mark Received',
  },
  {
    key: 'RECEIVED',
    emoji: '📦',
    title: 'Received',
    subtitle: 'Products delivered by supplier, awaiting check',
    tone: 'info',
    accentBorder: 'var(--color-info-soft)',
    headerBg: 'var(--color-info-soft)',
    icon: Package,
    nextStatus: 'VERIFIED',
    nextLabel: 'Verify Order',
  },
  {
    key: 'VERIFIED',
    emoji: '✅',
    title: 'Verified',
    subtitle: 'Checked and confirmed by the shopkeeper',
    tone: 'success',
    accentBorder: 'var(--color-success-soft)',
    headerBg: 'var(--color-success-soft)',
    icon: CheckCircle2,
    nextStatus: null,
    nextLabel: null,
  },
];

const TRACKING_META = Object.fromEntries(TRACKING_COLUMNS.map((c) => [c.key, c]));

function getTrackingStatus(po) {
  if (po.trackingStatus === 'VERIFIED_CLEARED') return 'VERIFIED';
  if (po.trackingStatus && TRACKING_META[po.trackingStatus]) return po.trackingStatus;
  if (po.status === 'RECEIVED') return 'VERIFIED';
  if (po.status === 'APPROVED' || po.status === 'PARTIAL') return 'DELIVERY_IN_PROGRESS';
  return 'TO_ORDER';
}

function hasStockAddedToInventory(po) {
  if (!po) return false;
  if (po.status === 'RECEIVED' || po.status === 'PARTIAL') return true;
  if (po.trackingStatus === 'VERIFIED' || po.trackingStatus === 'VERIFIED_CLEARED') return true;
  return (po.items || []).some((it) => Number(it.receivedQty || 0) > 0);
}

export function SuppliersPage() {
  const toast = useToast();
  const { hasPermission } = useAuth();
  const { t, productName, unitCode } = useLanguage();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get('tab');
  const [activeTab, setActiveTab] = useState(
    ['board', 'suppliers', 'history'].includes(initialTab) ? initialTab : 'board'
  );
  const [suppliersViewMode, setSuppliersViewMode] = useState(() => {
    const saved = localStorage.getItem('suppliers-view-mode');
    return ['table', 'grid', 'diagram'].includes(saved) ? saved : 'table';
  });
  const [historyViewMode, setHistoryViewMode] = useState(() => {
    const saved = localStorage.getItem('supplier-history-view-mode');
    return ['table', 'grid'].includes(saved) ? saved : 'table';
  });

  const [suppliers, setSuppliers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [boardSupplierId, setBoardSupplierId] = useState('');
  const [historyStatusFilter, setHistoryStatusFilter] = useState('');
  const [supplierSortMode, setSupplierSortMode] = useState('best_score');
  const [draggedOrderId, setDraggedOrderId] = useState(null);
  const [dropTargetCol, setDropTargetCol] = useState(null);

  // Supplier Add/Edit Modal
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    businessName: '',
    contactPerson: '',
    phone: '',
    email: '',
    address: '',
    city: '',
    state: 'Tamil Nadu',
    gstin: '',
    paymentTermsDays: 30,
    productIds: [],
  });
  const [productPickerSearch, setProductPickerSearch] = useState('');

  // Supplier Detail Modal
  const [detail, setDetail] = useState(null);
  const [detailTab, setDetailTab] = useState('products'); // products | orders | ledger
  const [linkProductId, setLinkProductId] = useState('');

  // Low Stock Products Modal
  const [lowStockModalOpen, setLowStockModalOpen] = useState(false);

  // Supplier Payment Modal
  const [payModal, setPayModal] = useState(null);
  const [payForm, setPayForm] = useState({ amount: '', method: 'BANK_TRANSFER', reference: '', notes: '' });

  // Place Stock Order Modal
  const [orderModalOpen, setOrderModalOpen] = useState(searchParams.get('newOrder') === '1');
  const [showAllProductsInOrder, setShowAllProductsInOrder] = useState(false);
  const [orderForm, setOrderForm] = useState({
    supplierId: '',
    trackingStatus: 'TO_ORDER',
    expectedDate: '',
    notes: '',
    items: [{ productId: '', orderedQty: 10, unitCost: 0, taxRate: 5 }],
  });

  // Order Detail Modal
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [deletePoTarget, setDeletePoTarget] = useState(null);
  const [deletingPo, setDeletingPo] = useState(false);
  const [movingOrderId, setMovingOrderId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [poDispatch, setPoDispatch] = useState(null);
  const [waModalOpen, setWaModalOpen] = useState(false);
  const [waStatus, setWaStatus] = useState({ connected: false, qrDataUrl: null, pairingCode: null, ownerPhone: '917373382999' });
  const [waLoading, setWaLoading] = useState(false);
  const [visualOrder, setVisualOrder] = useState(null);

  const switchTab = (nextTab) => {
    setActiveTab(nextTab);
    setSearchParams(nextTab === 'board' ? {} : { tab: nextTab });
  };

  const handleSuppliersViewMode = (mode) => {
    setSuppliersViewMode(mode);
    localStorage.setItem('suppliers-view-mode', mode);
  };

  const handleHistoryViewMode = (mode) => {
    setHistoryViewMode(mode);
    localStorage.setItem('supplier-history-view-mode', mode);
  };

  const renderHistoryStatus = (r) => {
    if (r.status === 'DELETED') return <Badge tone="danger">Deleted</Badge>;
    if (r.status === 'CANCELLED') return <Badge tone="danger">Cancelled</Badge>;
    const st = getTrackingStatus(r);
    const meta = TRACKING_META[st];
    return <Badge tone={meta.tone}>{meta.title}</Badge>;
  };

  const loadAll = async () => {
    setLoading(true);
    try {
      const [supRes, poRes, prodRes] = await Promise.all([
        api.get('/suppliers'),
        api.get('/purchases?limit=200'),
        api.get('/products?limit=250&isActive=true'),
      ]);
      setSuppliers(supRes.data.data || []);
      setOrders(poRes.data.data || []);
      setProducts(prodRes.data.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (searchParams.get('newOrder') === '1' && suppliers.length > 0 && products.length > 0) {
      openPlaceOrderModal();
    }
  }, [searchParams, suppliers.length, products.length]);

  const openDetails = async (id, initialSubTab = 'products') => {
    try {
      const res = await api.get(`/suppliers/${id}`);
      setDetail(res.data.data);
      setDetailTab(initialSubTab);
      setLinkProductId('');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const openCreateSupplier = () => {
    setEditing(null);
    setProductPickerSearch('');
    setForm({
      businessName: '',
      contactPerson: '',
      phone: '',
      email: '',
      address: '',
      city: '',
      state: 'Tamil Nadu',
      gstin: '',
      paymentTermsDays: 30,
      productIds: [],
    });
    setFormOpen(true);
  };

  const openEditSupplier = (r) => {
    setEditing(r);
    setProductPickerSearch('');
    setForm({
      businessName: r.businessName,
      contactPerson: r.contactPerson || '',
      phone: r.phone,
      email: r.email || '',
      address: r.address || '',
      city: r.city || '',
      state: r.state || 'Tamil Nadu',
      gstin: r.gstin || '',
      paymentTermsDays: r.paymentTermsDays,
      productIds: (r.suppliedProducts || []).map((sp) => sp.productId),
    });
    setFormOpen(true);
  };

  const handleSaveSupplier = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/suppliers/${editing.id}`, form);
        toast.success('Supplier and supplied products updated');
      } else {
        await api.post('/suppliers', form);
        toast.success('Supplier created');
      }
      setFormOpen(false);
      await loadAll();
      if (detail?.id === editing?.id) openDetails(editing.id, detailTab);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleLinkProduct = async () => {
    if (!detail || !linkProductId) return;
    try {
      await api.post(`/suppliers/${detail.id}/products`, { productId: Number(linkProductId), isPreferred: true });
      toast.success('Product assigned to supplier');
      setLinkProductId('');
      await Promise.all([loadAll(), openDetails(detail.id, 'products')]);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handleUnlinkProduct = async (productId) => {
    if (!detail) return;
    try {
      await api.delete(`/suppliers/${detail.id}/products/${productId}`);
      toast.success('Product removed from supplier');
      await Promise.all([loadAll(), openDetails(detail.id, 'products')]);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const handlePayment = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/suppliers/payments', {
        supplierId: payModal.id,
        amount: Number(payForm.amount),
        method: payForm.method,
        reference: payForm.reference || null,
        notes: payForm.notes || null,
      });
      toast.success('Supplier payment recorded');
      setPayModal(null);
      await loadAll();
      if (detail?.id === payModal.id) openDetails(payModal.id, 'ledger');
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const openPlaceOrderModal = (presetSupplierId = '', presetItems = null) => {
    const supId = presetSupplierId ? String(presetSupplierId) : String(suppliers[0]?.id || '');
    const sup = suppliers.find((s) => String(s.id) === supId);
    const supProdIds = new Set((sup?.suppliedProducts || []).map((sp) => sp.productId));
    const defaultProd =
      products.find((p) => supProdIds.has(p.id)) || products[0] || null;

    setShowAllProductsInOrder(supProdIds.size === 0);
    setOrderForm({
      supplierId: supId,
      trackingStatus: 'TO_ORDER',
      expectedDate: '',
      notes: '',
      items:
        presetItems && presetItems.length > 0
          ? presetItems
          : defaultProd
          ? [
              {
                productId: String(defaultProd.id),
                orderedQty: Math.max(10, Math.round(Number(defaultProd.minStockLevel || 10))),
                unitCost: Number(defaultProd.purchasePrice || 0),
                taxRate: Number(defaultProd.taxRate || 0),
              },
            ]
          : [{ productId: '', orderedQty: 10, unitCost: 0, taxRate: 5 }],
    });
    setOrderModalOpen(true);
  };

  const handleOrderSupplierChange = (supId) => {
    const sup = suppliers.find((s) => String(s.id) === String(supId));
    const supProdIds = new Set((sup?.suppliedProducts || []).map((sp) => sp.productId));
    setShowAllProductsInOrder(supProdIds.size === 0);
    const firstSupProd = products.find((p) => supProdIds.has(p.id));
    setOrderForm((f) => ({
      ...f,
      supplierId: supId,
      items: firstSupProd
        ? [
            {
              productId: String(firstSupProd.id),
              orderedQty: Math.max(10, Math.round(Number(firstSupProd.minStockLevel || 10))),
              unitCost: Number(firstSupProd.purchasePrice || 0),
              taxRate: Number(firstSupProd.taxRate || 0),
            },
          ]
        : f.items,
    }));
  };

  const autofillLowStockForSupplier = () => {
    const sup = suppliers.find((s) => String(s.id) === String(orderForm.supplierId));
    const supProdIds = new Set((sup?.suppliedProducts || []).map((sp) => sp.productId));
    const lowItems = products.filter((p) => supProdIds.has(p.id) && p.isLowStock);
    if (lowItems.length === 0) {
      toast.info('No low-stock products found for this supplier.');
      return;
    }
    setOrderForm((f) => ({
      ...f,
      items: lowItems.map((p) => ({
        productId: String(p.id),
        orderedQty: Math.max(10, Math.round(Math.max(0, Number(p.minStockLevel || 10) * 2 - Number(p.availableStock || 0)))),
        unitCost: Number(p.purchasePrice || 0),
        taxRate: Number(p.taxRate || 0),
      })),
    }));
    toast.success(`Loaded ${lowItems.length} low-stock product(s)`);
  };

  const handleCreateOrder = async (e) => {
    e.preventDefault();
    if (!orderForm.supplierId) {
      toast.error('Select a supplier');
      return;
    }
    const validItems = orderForm.items.filter((it) => it.productId && Number(it.orderedQty) > 0);
    if (validItems.length === 0) {
      toast.error('Add at least one product to order');
      return;
    }
    setSaving(true);
    try {
      const res = await api.post('/purchases', {
        supplierId: Number(orderForm.supplierId),
        trackingStatus: orderForm.trackingStatus,
        expectedDate: orderForm.expectedDate || null,
        notes: orderForm.notes || null,
        items: validItems.map((it) => ({
          productId: Number(it.productId),
          orderedQty: Number(it.orderedQty),
          unitCost: Number(it.unitCost),
          taxRate: Number(it.taxRate),
        })),
      });
      const createdOrder = res.data?.data;
      toast.success(`Stock order created in "${TRACKING_META[orderForm.trackingStatus]?.title}"`);
      setOrderModalOpen(false);
      if (createdOrder) {
        triggerSupplierPoNotification(createdOrder, createdOrder.trackingStatus || orderForm.trackingStatus);
      }
      await loadAll();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const fetchWaStatus = async () => {
    try {
      const token = localStorage.getItem('smartmart_staff_token') || '';
      const r = await fetch('/api/purchases/whatsapp-status', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (r.ok) {
        const j = await r.json();
        if (j?.data) setWaStatus(j.data);
      }
    } catch {
      // ignore
    }
  };

  const requestWaPairingCode = async () => {
    setWaLoading(true);
    try {
      const token = localStorage.getItem('smartmart_staff_token') || '';
      const r = await fetch('/api/purchases/whatsapp-pair', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ phone: '917373382999' }),
      });
      const j = await r.json().catch(() => null);
      if (j?.data?.pairingCode) {
        setWaStatus((cur) => ({ ...cur, pairingCode: j.data.pairingCode }));
        toast.success(`Pairing code ready: ${j.data.pairingCode}`);
      } else if (j?.data?.connected) {
        setWaStatus((cur) => ({ ...cur, connected: true }));
        toast.success('WhatsApp (+91 7373382999) is already linked!');
      } else if (j?.data?.error) {
        toast.error(j.data.error);
        await fetchWaStatus();
      } else {
        await fetchWaStatus();
      }
    } catch {
      toast.error('Failed to request WhatsApp pairing code');
    } finally {
      setWaLoading(false);
    }
  };

  useEffect(() => {
    fetchWaStatus();
  }, []);

  useEffect(() => {
    if (!waModalOpen || waStatus.connected) return undefined;
    fetchWaStatus();
    const timer = setInterval(fetchWaStatus, 2000);
    return () => clearInterval(timer);
  }, [waModalOpen, waStatus.connected]);

  const triggerSupplierPoNotification = (order, nextTrackingStatus) => {
    if (!order || nextTrackingStatus === 'VERIFIED_CLEARED') return;
    const sup = suppliers.find((s) => Number(s.id) === Number(order.supplierId)) || order.supplier || {};
    const message = buildPoStageMessage(order, sup, nextTrackingStatus, productName);
    const links = buildSupplierMessageLinks(sup.phone, message);
    setPoDispatch({
      poNumber: order.poNumber,
      supplierName: sup.businessName || 'Supplier',
      stageLabel: TRACKING_META[nextTrackingStatus]?.title || nextTrackingStatus,
      ...links,
      message,
      statusText: links.hasPhone ? 'Sending silently in background...' : 'No supplier phone saved',
    });

    // Silent background auto-send (strictly NO browser popup / WhatsApp tab opened)
    if (links.hasPhone && typeof window !== 'undefined') {
      const token = localStorage.getItem('smartmart_staff_token') || '';
      fetch('/api/purchases/notify-supplier', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          poNumber: order.poNumber,
          trackingStatus: nextTrackingStatus,
          supplierPhone: sup.phone,
          supplierName: sup.businessName || 'Supplier',
          message,
        }),
      })
        .then(async (r) => {
          const json = await r.json().catch(() => null);
          if (!r.ok) {
            const errMsg = json?.message || `HTTP ${r.status}`;
            setPoDispatch((cur) =>
              cur?.poNumber === order.poNumber ? { ...cur, statusText: errMsg, needsPairing: r.status !== 401 } : cur
            );
            return;
          }
          const d = json?.data;
          if (d?.whatsappSent || d?.smsSent) {
            const channels = [d.whatsappSent && 'WhatsApp', d.smsSent && 'SMS'].filter(Boolean).join(' & ');
            const okText = `Auto-sent via ${channels} to ${links.displayPhone}`;
            toast.success(`${order.poNumber}: ${okText}`);
            setPoDispatch((cur) => (cur?.poNumber === order.poNumber ? { ...cur, statusText: okText } : cur));
          } else {
            const reason = d?.whatsappReason || 'WhatsApp not linked yet';
            setPoDispatch((cur) =>
              cur?.poNumber === order.poNumber ? { ...cur, statusText: reason, needsPairing: true } : cur
            );
          }
        })
        .catch(() => {
          setPoDispatch((cur) =>
            cur?.poNumber === order.poNumber
              ? { ...cur, statusText: 'Background relay unreachable', needsPairing: true }
              : cur
          );
        });
    }
  };

  const moveOrderStatus = async (order, nextTrackingStatus, receiveToStock = false) => {
    const current = getTrackingStatus(order);
    if (current === nextTrackingStatus && !receiveToStock) return;
    const prevOrder = order;
    // Optimistic update so Kanban drag/drop and stage transitions happen instantaneously
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id ? { ...o, trackingStatus: nextTrackingStatus } : o
      )
    );
    if (selectedOrder?.id === order.id) {
      setSelectedOrder((cur) => (cur ? { ...cur, trackingStatus: nextTrackingStatus } : cur));
    }
    const label =
      nextTrackingStatus === 'VERIFIED_CLEARED'
        ? 'Cleared'
        : TRACKING_META[nextTrackingStatus]?.title || nextTrackingStatus;
    if (!receiveToStock) {
      toast.success(
        nextTrackingStatus === 'VERIFIED_CLEARED'
          ? `${order.poNumber} cleared from Kanban board`
          : `${order.poNumber} moved to ${label}`
      );
      triggerSupplierPoNotification(order, nextTrackingStatus);
    } else {
      setMovingOrderId(order.id);
    }
    try {
      const res = await api.patch(`/purchases/${order.id}/tracking`, {
        trackingStatus: nextTrackingStatus,
        receiveToStock,
      });
      const updated = res.data.data;
      setOrders((prev) => prev.map((o) => (o.id === order.id ? updated : o)));
      if (selectedOrder?.id === order.id) setSelectedOrder(updated);
      if (receiveToStock) {
        toast.success(`${order.poNumber} moved to ${label} & stock added to inventory`);
        triggerSupplierPoNotification(updated, nextTrackingStatus);
        loadAll();
      }
    } catch (err) {
      setOrders((prev) => prev.map((o) => (o.id === order.id ? prevOrder : o)));
      if (selectedOrder?.id === order.id) setSelectedOrder(prevOrder);
      toast.error(getErrorMessage(err));
    } finally {
      if (receiveToStock) setMovingOrderId(null);
    }
  };

  const clearAllVerifiedOrders = async () => {
    const prevOrders = orders;
    setOrders((prev) =>
      prev.map((o) =>
        o.status !== 'CANCELLED' && o.status !== 'DELETED' && getTrackingStatus(o) === 'VERIFIED'
          ? { ...o, trackingStatus: 'VERIFIED_CLEARED' }
          : o
      )
    );
    setSaving(true);
    try {
      const res = await api.post('/purchases/clear-verified');
      const count = res.data?.data?.clearedCount ?? 0;
      toast.success(count > 0 ? `Cleared ${count} verified PO(s) from Kanban board` : 'No verified POs to clear');
    } catch (err) {
      setOrders(prevOrders);
      toast.error(getErrorMessage(err, 'Failed to clear verified POs'));
    } finally {
      setSaving(false);
    }
  };

  const downloadPoPdf = async (po) => {
    try {
      await downloadPurchaseOrderPdf(po.id, po.poNumber);
    } catch {
      toast.error('Failed to download order PDF');
    }
  };

  const confirmDeleteOrder = async () => {
    if (!deletePoTarget) return;
    const target = deletePoTarget;
    const isPermanent = target.status === 'DELETED';
    const prevOrders = orders;
    setOrders((prev) =>
      isPermanent
        ? prev.filter((o) => o.id !== target.id)
        : prev.map((o) => (o.id === target.id ? { ...o, status: 'DELETED' } : o))
    );
    if (selectedOrder?.id === target.id) setSelectedOrder(null);
    setDeletePoTarget(null);
    setDeletingPo(true);
    try {
      await api.delete(`/purchases/${target.id}`);
      toast.success(
        isPermanent
          ? `Purchase order ${target.poNumber} permanently deleted`
          : `Purchase order ${target.poNumber} removed from Kanban board and moved to Order History`
      );
    } catch (err) {
      setOrders(prevOrders);
      toast.error(getErrorMessage(err, 'Failed to delete purchase order'));
    } finally {
      setDeletingPo(false);
    }
  };

  // Filtered datasets
  const activeOrders = useMemo(
    () => orders.filter((o) => o.status !== 'CANCELLED' && o.status !== 'DELETED' && o.trackingStatus !== 'VERIFIED_CLEARED'),
    [orders]
  );

  const filteredBoardOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeOrders.filter((o) => {
      if (boardSupplierId && String(o.supplierId) !== String(boardSupplierId)) return false;
      if (!q) return true;
      return (
        o.poNumber.toLowerCase().includes(q) ||
        (o.supplier?.businessName || '').toLowerCase().includes(q) ||
        (o.items || []).some((it) => (it.product?.name || '').toLowerCase().includes(q))
      );
    });
  }, [activeOrders, boardSupplierId, search]);

  // Compute per-supplier best-price, fulfillment & value score metrics
  const supplierMetricsById = useMemo(() => {
    const productById = new Map(products.map((p) => [p.id, p]));
    const costSamplesBySup = new Map();
    const poStatsBySup = new Map();

    orders.forEach((po) => {
      if (!po.supplierId || po.status === 'DELETED' || po.status === 'CANCELLED') return;
      const key = String(po.supplierId);
      const stat = poStatsBySup.get(key) || { total: 0, verified: 0 };
      stat.total += 1;
      const st = getTrackingStatus(po);
      if (st === 'VERIFIED' || st === 'RECEIVED') stat.verified += 1;
      poStatsBySup.set(key, stat);

      (po.items || []).forEach((it) => {
        const cost = Number(it.unitCost || 0);
        if (cost > 0) {
          const list = costSamplesBySup.get(key) || [];
          list.push(cost);
          costSamplesBySup.set(key, list);
        }
      });
    });

    const raw = suppliers.map((s) => {
      const key = String(s.id);
      const poCosts = costSamplesBySup.get(key) || [];
      const linkedCosts = (s.suppliedProducts || [])
        .map((sp) => {
          const p = productById.get(sp.productId);
          return Number(sp.unitCost ?? sp.purchasePrice ?? p?.purchasePrice ?? p?.costPrice ?? 0);
        })
        .filter((c) => c > 0);
      const allCosts = poCosts.length ? poCosts : linkedCosts;
      const avgUnitCost = allCosts.length
        ? allCosts.reduce((sum, c) => sum + c, 0) / allCosts.length
        : 0;
      const poStat = poStatsBySup.get(key) || { total: 0, verified: 0 };
      const fulfillmentPct = poStat.total ? Math.round((poStat.verified / poStat.total) * 100) : 75;
      const productCount = (s.suppliedProducts || []).length;
      return { id: s.id, avgUnitCost, fulfillmentPct, productCount };
    });

    const maxCost = Math.max(1, ...raw.map((r) => r.avgUnitCost));
    const maxProds = Math.max(1, ...raw.map((r) => r.productCount));
    const result = {};

    raw.forEach((r) => {
      const priceScore = r.avgUnitCost > 0 ? Math.max(0, 100 - (r.avgUnitCost / maxCost) * 45) : 55;
      const coverageScore = (r.productCount / maxProds) * 100;
      const valueScore = Math.round(priceScore * 0.45 + r.fulfillmentPct * 0.35 + coverageScore * 0.2);
      result[r.id] = {
        avgUnitCost: r.avgUnitCost,
        fulfillmentPct: r.fulfillmentPct,
        productCount: r.productCount,
        valueScore,
      };
    });
    return result;
  }, [suppliers, orders, products]);

  // Best-price supplier finder for any product
  const getBestSuppliersForProduct = (product) => {
    if (!product) return [];
    const candidates = [];
    suppliers.forEach((s) => {
      const linked = (s.suppliedProducts || []).find((sp) => String(sp.productId) === String(product.id));
      let poCost = 0;
      orders.forEach((po) => {
        if (String(po.supplierId) !== String(s.id) || po.status === 'DELETED') return;
        const item = (po.items || []).find((it) => String(it.productId) === String(product.id));
        if (item && Number(item.unitCost || 0) > 0) {
          poCost = Number(item.unitCost);
        }
      });
      if (linked || poCost > 0) {
        const unitCost =
          poCost ||
          Number(linked?.unitCost ?? linked?.purchasePrice ?? product.purchasePrice ?? product.sellingPrice ?? 0);
        candidates.push({
          supplier: s,
          unitCost,
          score: supplierMetricsById[s.id]?.valueScore || 50,
          fulfillmentPct: supplierMetricsById[s.id]?.fulfillmentPct || 75,
        });
      }
    });
    if (candidates.length === 0 && suppliers.length > 0) {
      // Fallback: show top scored suppliers
      return [...suppliers]
        .sort((a, b) => (supplierMetricsById[b.id]?.valueScore || 0) - (supplierMetricsById[a.id]?.valueScore || 0))
        .slice(0, 2)
        .map((s) => ({
          supplier: s,
          unitCost: Number(product.purchasePrice ?? product.sellingPrice ?? 0),
          score: supplierMetricsById[s.id]?.valueScore || 50,
          fulfillmentPct: supplierMetricsById[s.id]?.fulfillmentPct || 75,
        }));
    }
    return candidates.sort((a, b) => a.unitCost - b.unitCost || b.score - a.score);
  };

  const filteredSuppliers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = !q
      ? [...suppliers]
      : suppliers.filter(
          (s) =>
            s.businessName.toLowerCase().includes(q) ||
            s.supplierCode.toLowerCase().includes(q) ||
            (s.phone || '').includes(q) ||
            (s.contactPerson || '').toLowerCase().includes(q) ||
            (s.suppliedProducts || []).some((sp) => sp.name.toLowerCase().includes(q))
        );
    list.sort((a, b) => {
      const ma = supplierMetricsById[a.id] || { valueScore: 0, avgUnitCost: 0, productCount: 0 };
      const mb = supplierMetricsById[b.id] || { valueScore: 0, avgUnitCost: 0, productCount: 0 };
      if (supplierSortMode === 'lowest_price') {
        const ca = ma.avgUnitCost > 0 ? ma.avgUnitCost : Number.MAX_SAFE_INTEGER;
        const cb = mb.avgUnitCost > 0 ? mb.avgUnitCost : Number.MAX_SAFE_INTEGER;
        return ca - cb;
      }
      if (supplierSortMode === 'most_products') return mb.productCount - ma.productCount;
      if (supplierSortMode === 'payment_terms') return Number(b.paymentTermsDays || 0) - Number(a.paymentTermsDays || 0);
      if (supplierSortMode === 'lowest_due') return Number(a.outstandingAmount || 0) - Number(b.outstandingAmount || 0);
      if (supplierSortMode === 'name') return a.businessName.localeCompare(b.businessName);
      return mb.valueScore - ma.valueScore;
    });
    return list;
  }, [suppliers, search, supplierSortMode, supplierMetricsById]);

  const filteredHistoryOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (boardSupplierId && String(o.supplierId) !== String(boardSupplierId)) return false;
      if (historyStatusFilter === 'DELETED') {
        if (o.status !== 'DELETED') return false;
      } else if (historyStatusFilter) {
        if (o.status === 'DELETED' || getTrackingStatus(o) !== historyStatusFilter) return false;
      }
      if (!q) return true;
      return (
        o.poNumber.toLowerCase().includes(q) ||
        (o.supplier?.businessName || '').toLowerCase().includes(q) ||
        (o.items || []).some((it) => (it.product?.name || '').toLowerCase().includes(q))
      );
    });
  }, [orders, boardSupplierId, historyStatusFilter, search]);

  const pipelineCounts = useMemo(() => {
    const counts = { TO_ORDER: 0, DELIVERY_IN_PROGRESS: 0, RECEIVED: 0, VERIFIED: 0 };
    activeOrders.forEach((o) => {
      const st = getTrackingStatus(o);
      counts[st] = (counts[st] || 0) + 1;
    });
    return counts;
  }, [activeOrders]);

  const totalPayables = useMemo(
    () => suppliers.reduce((sum, s) => sum + Number(s.outstandingAmount || 0), 0),
    [suppliers]
  );

  const selectedOrderSupplier = useMemo(
    () => suppliers.find((s) => String(s.id) === String(orderForm.supplierId)) || null,
    [suppliers, orderForm.supplierId]
  );

  const availableOrderProducts = useMemo(() => {
    if (showAllProductsInOrder || !selectedOrderSupplier?.suppliedProducts?.length) {
      return products;
    }
    const ids = new Set(selectedOrderSupplier.suppliedProducts.map((sp) => sp.productId));
    return products.filter((p) => ids.has(p.id));
  }, [products, selectedOrderSupplier, showAllProductsInOrder]);

  const lowStockProducts = useMemo(
    () => products.filter((p) => p.isLowStock || Number(p.availableStock ?? p.stock ?? 0) < 5),
    [products]
  );
  const criticalBelowFiveProducts = useMemo(
    () => products.filter((p) => Number(p.availableStock ?? p.stock ?? 0) < 5),
    [products]
  );

  const supplierColumns = [
    {
      key: 'businessName',
      label: 'Supplier',
      render: (r) => (
        <div>
          <div className="font-semibold">{r.businessName}</div>
          <div className="font-mono-num text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
            {r.supplierCode} · {r.city || 'Local'} {r.gstin ? `· ${r.gstin}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'phone',
      label: 'Contact',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium">{r.contactPerson || '—'}</div>
          <div className="font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>{r.phone}</div>
        </div>
      ),
    },
    {
      key: 'valueScore',
      label: 'Price & Best Value',
      render: (r) => {
        const m = supplierMetricsById[r.id] || { valueScore: 0, avgUnitCost: 0, fulfillmentPct: 0 };
        const isTop = filteredSuppliers[0]?.id === r.id && filteredSuppliers.length > 1;
        return (
          <div className="space-y-0.5 text-xs">
            <div className="flex items-center gap-1.5">
              <Badge tone={m.valueScore >= 75 ? 'success' : m.valueScore >= 55 ? 'warning' : 'neutral'}>
                Score {m.valueScore}/100
              </Badge>
              {isTop && <Badge tone="accent">Best Pick</Badge>}
            </div>
            <div className="font-mono-num text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
              {m.avgUnitCost > 0 ? `Avg ${formatINR(m.avgUnitCost)}` : 'No cost data'} · {m.fulfillmentPct}% fulfilled
            </div>
          </div>
        );
      },
    },
    {
      key: 'suppliedProducts',
      label: 'Products Supplied',
      render: (r) => {
        const list = r.suppliedProducts || [];
        if (list.length === 0) {
          return <span className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>No products assigned</span>;
        }
        return (
          <div className="flex flex-wrap items-center gap-1 max-w-xs">
            <Badge tone="accent">{list.length} items</Badge>
            {list.slice(0, 2).map((sp) => (
              <span
                key={sp.productId}
                className="text-[11px] px-1.5 py-0.5 rounded border truncate max-w-[130px]"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
                title={productName(sp)}
              >
                {productName(sp)}
              </span>
            ))}
            {list.length > 2 && (
              <button
                type="button"
                onClick={() => openDetails(r.id, 'products')}
                className="text-[11px] font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--color-accent-text)' }}
              >
                +{list.length - 2} more
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: 'activeOrdersCount',
      label: 'Open Orders',
      align: 'center',
      render: (r) => (
        <Badge tone={r.activeOrdersCount > 0 ? 'info' : 'neutral'}>
          {r.activeOrdersCount || 0} active
        </Badge>
      ),
    },
    {
      key: 'outstandingAmount',
      label: 'Payable',
      align: 'right',
      render: (r) => (
        <Badge tone={r.outstandingAmount > 0 ? 'warning' : 'success'}>
          {formatINR(r.outstandingAmount)}
        </Badge>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={() => openDetails(r.id, 'products')} title="Products, Orders & Ledger">
            <Eye className="h-3.5 w-3.5" /> View
          </Button>
          {hasPermission('purchases.write') && (
            <Button size="sm" onClick={() => openPlaceOrderModal(r.id)} title="Place Stock Order">
              <Plus className="h-3.5 w-3.5" /> Order
            </Button>
          )}
          {hasPermission('suppliers.write') && (
            <>
              <Button variant="ghost" size="sm" onClick={() => openEditSupplier(r)} title="Edit Supplier">
                <Edit2 className="h-3.5 w-3.5" />
              </Button>
              {r.outstandingAmount > 0 && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setPayModal(r);
                    setPayForm({ amount: String(r.outstandingAmount), method: 'BANK_TRANSFER', reference: '', notes: '' });
                  }}
                >
                  <IndianRupee className="h-3 w-3" /> Pay
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  const historyColumns = [
    {
      key: 'poNumber',
      label: 'Order #',
      mono: true,
      render: (r) => (
        <div>
          <div className="font-semibold">{r.poNumber}</div>
          <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>{formatDateIN(r.orderDate)}</div>
        </div>
      ),
    },
    {
      key: 'supplier',
      label: 'Supplier',
      render: (r) => (
        <div>
          <div className="font-medium">{r.supplier?.businessName}</div>
          <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>{r.supplier?.phone}</div>
        </div>
      ),
    },
    {
      key: 'items',
      label: 'Products Ordered',
      render: (r) => (
        <div className="text-xs max-w-xs space-y-0.5">
          {(r.items || []).slice(0, 2).map((it) => (
            <div key={it.id} className="truncate">
              <span className="font-medium">{it.product?.name}</span>{' '}
              <span className="font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
                × {Number(it.orderedQty)}
              </span>
            </div>
          ))}
          {(r.items || []).length > 2 && (
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
              +{r.items.length - 2} more product(s)
            </div>
          )}
        </div>
      ),
    },
    { key: 'totalAmount', label: 'Amount', align: 'right', mono: true, render: (r) => formatINR(r.totalAmount) },
    {
      key: 'trackingStatus',
      label: 'Order Stage',
      render: (r) => renderHistoryStatus(r),
    },
    {
      key: 'actions',
      label: 'Actions',
      align: 'right',
      render: (r) => (
        <div className="inline-flex items-center gap-1">
          <Button variant="secondary" size="sm" onClick={() => setSelectedOrder(r)}>
            <Eye className="h-3.5 w-3.5" /> Details
          </Button>
          <Button variant="ghost" size="sm" onClick={() => downloadPoPdf(r)} title="Download Order PDF">
            <FileDown className="h-3.5 w-3.5" />
          </Button>
          {hasPermission('purchases.write') && r.status === 'DELETED' && (
            <Button variant="ghost" size="sm" onClick={() => setDeletePoTarget(r)} title="Permanently Delete PO from Database">
              <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
            </Button>
          )}
        </div>
      ),
    },
  ];

  const orderPreviewTotals = useMemo(() => {
    let sub = 0;
    let tax = 0;
    orderForm.items.forEach((it) => {
      const lineSub = Number(it.orderedQty || 0) * Number(it.unitCost || 0);
      const lineTax = (lineSub * Number(it.taxRate || 0)) / 100;
      sub += lineSub;
      tax += lineTax;
    });
    return { subtotal: sub, tax, total: sub + tax };
  }, [orderForm.items]);

  return (
    <div className="space-y-4">
      <PageHeader
        breadcrumbs={[{ label: t('nav.groups.catalog') }, { label: t('nav.suppliers') }]}
        title={t('suppliers.title')}
        subtitle={t('suppliers.subtitle')}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setWaModalOpen(true);
                fetchWaStatus();
              }}
            >
              <Send className="h-3.5 w-3.5" /> {waStatus.connected ? 'WhatsApp Linked ✓' : 'Link WhatsApp (+91 7373382999)'}
            </Button>
            {hasPermission('suppliers.write') && (
              <Button variant="secondary" size="sm" onClick={openCreateSupplier}>
                <Plus className="h-3.5 w-3.5" /> {t('suppliers.addSupplier')}
              </Button>
            )}
            <Button variant="danger" size="sm" onClick={() => setLowStockModalOpen(true)}>
              <AlertTriangle className="h-3.5 w-3.5" /> {t('suppliers.showLowStock')}
            </Button>
            {hasPermission('purchases.write') && (
              <Button size="sm" onClick={() => openPlaceOrderModal()}>
                <ClipboardList className="h-3.5 w-3.5" /> {t('suppliers.placeStockOrder')}
              </Button>
            )}
          </>
        }
      />

      {/* Pipeline KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="erp-card p-3.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--color-ink-muted)' }}>{t('suppliers.suppliersCount')}</div>
          <div className="font-mono-num text-xl font-bold mt-1">{suppliers.length}</div>
          <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
            {t('suppliers.payableLabel')}: {formatINR(totalPayables)}
          </div>
        </div>
        {TRACKING_COLUMNS.map((col) => {
          const Icon = col.icon;
          const stageLabel = t(`suppliers.stages.${col.key}`);
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => switchTab('board')}
              className="erp-card p-3.5 text-left hover:-translate-y-0.5 transition-transform cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium" style={{ color: 'var(--color-ink-muted)' }}>
                  {stageLabel}
                </span>
                <Icon className="h-3.5 w-3.5" style={{ color: 'var(--color-ink-muted)' }} />
              </div>
              <div className="font-mono-num text-xl font-bold mt-1">{pipelineCounts[col.key] || 0}</div>
              <div className="mt-1">
                <Badge tone={col.tone}>{stageLabel}</Badge>
              </div>
            </button>
          );
        })}
      </div>

      {/* Workspace Tabs + Shared Filter Bar */}
      <div className="erp-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div
          className="inline-flex p-1 rounded-xl border gap-1 self-start flex-wrap"
          style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
          role="tablist"
        >
          {[
            { id: 'board', label: `${t('suppliers.tabs.board')}`, icon: Kanban },
            { id: 'suppliers', label: `${t('suppliers.tabs.suppliers')}`, icon: Users },
            { id: 'history', label: `${t('suppliers.tabs.history')}`, icon: History },
          ].map((tb) => {
            const Icon = tb.icon;
            const active = activeTab === tb.id;
            return (
              <button
                key={tb.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => switchTab(tb.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
                style={{
                  backgroundColor: active ? 'var(--color-active-bg)' : 'transparent',
                  color: active ? 'var(--color-active-fg)' : 'var(--color-ink-muted)',
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                {tb.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 flex-1 lg:justify-end">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2" style={{ color: 'var(--color-ink-muted)' }} />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={activeTab === 'suppliers' ? t('suppliers.searchSuppliers') : t('suppliers.searchOrders')}
              className="w-full rounded-md border pl-8 pr-3 py-1.5 text-xs"
              style={{ borderColor: 'var(--color-border-strong)' }}
            />
          </div>
          {activeTab !== 'suppliers' && (
            <select
              value={boardSupplierId}
              onChange={(e) => setBoardSupplierId(e.target.value)}
              className="rounded-md border px-2.5 py-1.5 text-xs"
              style={{ borderColor: 'var(--color-border-strong)' }}
            >
              <option value="">{t('suppliers.allSuppliers')}</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.businessName}</option>
              ))}
            </select>
          )}
          {activeTab === 'history' && (
            <select
              value={historyStatusFilter}
              onChange={(e) => setHistoryStatusFilter(e.target.value)}
              className="rounded-md border px-2.5 py-1.5 text-xs"
              style={{ borderColor: 'var(--color-border-strong)' }}
            >
              <option value="">{t('suppliers.allTrackingStages')}</option>
              {TRACKING_COLUMNS.map((c) => (
                <option key={c.key} value={c.key}>{t(`suppliers.stages.${c.key}`)}</option>
              ))}
              <option value="DELETED">Deleted</option>
            </select>
          )}
        </div>
      </div>

      {/* TAB 1: JIRA-LIKE 4-STATUS ORDER TRACKING BOARD (WITH PER-PO VISUAL TRACKING DROPDOWN) */}
      {(activeTab === 'board' || activeTab === 'visual') && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
          {TRACKING_COLUMNS.map((col) => {
            const colOrders = filteredBoardOrders.filter((o) => getTrackingStatus(o) === col.key);
            const colTotal = colOrders.reduce((s, o) => s + Number(o.totalAmount || 0), 0);
            const isDropActive = dropTargetCol === col.key;

            return (
              <div
                key={col.key}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  if (dropTargetCol !== col.key) setDropTargetCol(col.key);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget)) {
                    setDropTargetCol((cur) => (cur === col.key ? null : cur));
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDropTargetCol(null);
                  const oid = Number(e.dataTransfer.getData('text/plain') || draggedOrderId);
                  const order = orders.find((o) => o.id === oid);
                  setDraggedOrderId(null);
                  if (order && hasPermission('purchases.write')) {
                    moveOrderStatus(order, col.key, false);
                  }
                }}
                className={`rounded-xl border flex flex-col min-h-[420px] transition-all duration-150 ${
                  isDropActive ? 'ring-2 ring-[var(--color-accent)] shadow-md' : ''
                }`}
                style={{
                  backgroundColor: isDropActive ? 'var(--color-accent-soft)' : 'var(--color-surface-subtle)',
                  borderColor: isDropActive ? 'var(--color-accent)' : col.accentBorder,
                }}
              >
                {/* Column Header */}
                <div
                  className="p-3.5 border-b rounded-t-xl"
                  style={{ backgroundColor: col.headerBg, borderColor: col.accentBorder }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-display text-sm font-bold">
                      <span aria-hidden="true">{col.emoji}</span>
                      <span>{t(`suppliers.stages.${col.key}`)}</span>
                    </div>
                    <Badge tone={col.tone}>{colOrders.length}</Badge>
                  </div>
                  <p className="text-[11px] mt-1 leading-snug" style={{ color: 'var(--color-ink-muted)' }}>
                    {t(`suppliers.stages.${col.key}_DESC`)}
                  </p>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <div className="font-mono-num text-[11px] font-semibold" style={{ color: 'var(--color-ink)' }}>
                      {t('suppliers.valueLabel')}: {formatINR(colTotal)}
                    </div>
                    {col.key === 'VERIFIED' && colOrders.length > 0 && hasPermission('purchases.write') && (
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={saving}
                        onClick={clearAllVerifiedOrders}
                        title="Clear all Verified POs from Kanban board"
                      >
                        <XCircle className="h-3 w-3" style={{ color: 'var(--color-danger)' }} />
                        Clear All
                      </Button>
                    )}
                  </div>
                </div>

                {/* Column Cards */}
                <div className="p-2.5 space-y-2.5 flex-1">
                  {loading ? (
                    <div className="erp-card h-28 animate-pulse" />
                  ) : colOrders.length === 0 ? (
                    <div
                      className="rounded-lg border border-dashed p-5 text-center text-xs"
                      style={{ borderColor: 'var(--color-border-strong)', color: 'var(--color-ink-muted)' }}
                    >
                      No orders in &ldquo;{col.title}&rdquo;.
                      {col.key === 'TO_ORDER' && hasPermission('purchases.write') && (
                        <div className="mt-2">
                          <Button size="sm" variant="secondary" onClick={() => openPlaceOrderModal()}>
                            <Plus className="h-3 w-3" /> New Order
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : (
                    colOrders.map((order) => {
                      const canEdit = hasPermission('purchases.write');
                      const isMoving = movingOrderId === order.id;
                      const hasUnreceived = (order.items || []).some(
                        (it) => Number(it.orderedQty) > Number(it.receivedQty || 0)
                      );

                      return (
                        <div
                          key={order.id}
                          draggable={canEdit}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', String(order.id));
                            requestAnimationFrame(() => setDraggedOrderId(order.id));
                          }}
                          onDragEnd={() => {
                            setDraggedOrderId(null);
                            setDropTargetCol(null);
                          }}
                          className={`erp-card p-3 space-y-2.5 hover:border-[var(--color-border-strong)] transition-all duration-150 ${
                            canEdit ? 'cursor-grab active:cursor-grabbing' : ''
                          } ${draggedOrderId === order.id ? 'opacity-45 scale-[0.98]' : 'opacity-100'}`}
                        >
                          {/* Card Top Row */}
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="text-left min-w-0 cursor-pointer group"
                            >
                              <div className="flex items-center gap-1.5">
                                {canEdit && <GripVertical className="h-3.5 w-3.5 shrink-0 opacity-40" />}
                                <span className="font-mono-num text-xs font-bold group-hover:underline">
                                  {order.poNumber}
                                </span>
                              </div>
                              <div className="text-xs font-semibold truncate mt-0.5">
                                {order.supplier?.businessName || 'Supplier'}
                              </div>
                            </button>
                            <div className="text-right shrink-0">
                              <div className="font-mono-num text-xs font-bold">{formatINR(order.totalAmount)}</div>
                              <div className="text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>
                                {formatDateIN(order.orderDate)}
                              </div>
                            </div>
                          </div>

                          {/* Ordered Products Preview */}
                          <div
                            className="rounded-md p-2 space-y-1 text-[11px]"
                            style={{ backgroundColor: 'var(--color-surface-subtle)' }}
                          >
                            {(order.items || []).slice(0, 3).map((it) => (
                              <div key={it.id} className="flex items-center justify-between gap-2">
                                <span className="truncate">{productName(it.product) || `Product #${it.productId}`}</span>
                                <span className="font-mono-num font-semibold shrink-0">
                                  {Number(it.orderedQty)} {unitCode(it.product?.unit)}
                                </span>
                              </div>
                            ))}
                            {(order.items || []).length > 3 && (
                              <div className="text-[10px] font-medium" style={{ color: 'var(--color-ink-muted)' }}>
                                +{order.items.length - 3} more item(s)
                              </div>
                            )}
                          </div>

                          {order.notes && (
                            <p className="text-[11px] line-clamp-2" style={{ color: 'var(--color-ink-muted)' }}>
                              {order.notes}
                            </p>
                          )}

                          {order.expectedDate && col.key !== 'VERIFIED' && (
                            <div className="flex items-center gap-1 text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>
                              <span>📅</span>
                              Expected: {formatDateIN(order.expectedDate)}
                            </div>
                          )}

                          {/* Visual Workflow Popup Trigger Button */}
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="w-full justify-between"
                            onClick={() => setVisualOrder(order)}
                          >
                            <span className="flex items-center gap-1.5">
                              <span>📊</span>
                              <span>Visual Workflow</span>
                            </span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Button>

                          {/* Card Footer Actions */}
                          <div className="pt-2 border-t flex flex-wrap items-center justify-between gap-1.5" style={{ borderColor: 'var(--color-border)' }}>
                            {canEdit ? (
                              <select
                                aria-label={`Move ${order.poNumber} status`}
                                value={col.key}
                                disabled={isMoving}
                                onChange={(e) => moveOrderStatus(order, e.target.value, false)}
                                className="rounded border px-1.5 py-1 text-[11px] font-medium"
                                style={{ borderColor: 'var(--color-border-strong)' }}
                              >
                                {TRACKING_COLUMNS.map((c) => (
                                  <option key={c.key} value={c.key}>{t(`suppliers.stages.${c.key}`)}</option>
                                ))}
                              </select>
                            ) : (
                              <span />
                            )}

                            <div className="flex items-center gap-1">
                              {col.key === 'VERIFIED' && canEdit && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={isMoving}
                                  onClick={() => moveOrderStatus(order, 'VERIFIED_CLEARED', false)}
                                  title="Clear verified PO from Kanban board"
                                >
                                  <XCircle className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
                                  {t('suppliers.clear')}
                                </Button>
                              )}

                              {col.key === 'RECEIVED' && hasUnreceived && canEdit && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={isMoving}
                                  onClick={() => moveOrderStatus(order, 'VERIFIED', true)}
                                  title="Confirm receipt and add products to Inventory stock"
                                >
                                  {t('suppliers.verifyAndStockBtn')}
                                </Button>
                              )}
                              {canEdit && col.nextStatus && !(col.key === 'RECEIVED' && hasUnreceived) && (
                                <Button
                                  size="sm"
                                  variant={col.nextStatus === 'VERIFIED' ? 'primary' : 'secondary'}
                                  loading={isMoving}
                                  onClick={() => moveOrderStatus(order, col.nextStatus, false)}
                                >
                                  {col.nextStatus === 'DELIVERY_IN_PROGRESS'
                                    ? t('suppliers.placeOrderBtn')
                                    : col.nextStatus === 'RECEIVED'
                                    ? t('suppliers.markReceivedBtn')
                                    : t('suppliers.verifyOrderBtn')}{' '}
                                  <ArrowRight className="h-3 w-3" />
                                </Button>
                              )}
                              <Button variant="ghost" size="sm" onClick={() => setSelectedOrder(order)} title="Inspect Order">
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              {canEdit && col.key !== 'VERIFIED' && !hasStockAddedToInventory(order) && (
                                <Button
                                  size="sm"
                                  variant="danger"
                                  onClick={() => setDeletePoTarget(order)}
                                  title="Delete Purchase Order (moves to Order History)"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  Delete
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* TAB 2: SUPPLIERS & PRODUCTS */}
      {activeTab === 'suppliers' && (
        <div className="space-y-3">
          {/* Critical Stock (< 5) Owner Alert & Best-Price Supplier Recommendation */}
          {criticalBelowFiveProducts.length > 0 && (
            <div
              className="erp-card p-3.5 border-l-4 space-y-2.5"
              style={{ borderLeftColor: '#DC2626', backgroundColor: 'var(--color-danger-soft)' }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                  <div>
                    <div className="text-xs font-extrabold text-rose-800 dark:text-rose-200">
                      OWNER ALERT: {criticalBelowFiveProducts.length} Product{criticalBelowFiveProducts.length > 1 ? 's' : ''} Below 5 Qty — Order Now
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      Best-price suppliers ranked automatically below. Click WhatsApp to send order message to the owner/supplier.
                    </div>
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => setLowStockModalOpen(true)}
                >
                  View All Low Stock ({criticalBelowFiveProducts.length})
                </Button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {criticalBelowFiveProducts.slice(0, 3).map((p) => {
                  const bestList = getBestSuppliersForProduct(p);
                  const best = bestList[0];
                  const qtyLeft = Number(p.availableStock ?? p.stock ?? 0);
                  const reorderMsg = `URGENT REORDER ALERT (<5 qty): ${productName(p)} (${p.sku}) has only ${qtyLeft} left. Best supplier: ${best?.supplier?.businessName || 'Unassigned'} @ ${formatINR(best?.unitCost || 0)}. Please order 20 units.`;
                  const waLinks = buildSupplierMessageLinks(best?.supplier?.phone || '7373382999', reorderMsg);
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl border p-2.5 flex flex-col gap-1.5"
                      style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold truncate">{productName(p)}</div>
                          <div className="text-[10px] font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>
                            {p.sku} · Stock: <strong className="text-rose-600">{qtyLeft} left</strong>
                          </div>
                        </div>
                        <Badge tone="danger">&lt; 5 Qty</Badge>
                      </div>
                      {best && (
                        <div className="text-[11px] flex items-center justify-between gap-2">
                          <span className="truncate">
                            Best: <strong>{best.supplier.businessName}</strong>
                          </span>
                          <span className="font-mono-num font-bold text-emerald-700 shrink-0">
                            {formatINR(best.unitCost)}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 pt-1">
                        {best && (
                          <button
                            type="button"
                            onClick={() => {
                              setOrderForm({
                                supplierId: String(best.supplier.id),
                                trackingStatus: 'TO_ORDER',
                                expectedDate: '',
                                notes: `Auto-reorder alert: stock below 5 (${qtyLeft} left)`,
                                items: [
                                  {
                                    productId: String(p.id),
                                    orderedQty: 20,
                                    unitCost: Number(best.unitCost || 0),
                                    taxRate: Number(p.taxRate || 5),
                                  },
                                ],
                              });
                              setOrderModalOpen(true);
                            }}
                            className="flex-1 px-2 py-1 rounded-lg text-[10px] font-bold bg-[#15291D] text-[#D4E664] cursor-pointer hover:brightness-110"
                          >
                            + Order 20
                          </button>
                        )}
                        <a
                          href={waLinks.whatsappUrl || waLinks.smsUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold border bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100"
                        >
                          <Send className="h-3 w-3" /> Msg
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold" style={{ color: 'var(--color-ink-muted)' }}>
                Sort Best Supplier By:
              </span>
              <select
                value={supplierSortMode}
                onChange={(e) => setSupplierSortMode(e.target.value)}
                className="erp-input text-xs py-1.5 px-2.5 w-auto"
              >
                <option value="best_score">Best Overall (Price + Quality + Coverage)</option>
                <option value="lowest_price">Lowest Avg Price (Best Price)</option>
                <option value="most_products">Most Products Supplied</option>
                <option value="payment_terms">Best Payment Terms (Days)</option>
                <option value="lowest_due">Lowest Pending Due</option>
                <option value="name">Supplier Name (A–Z)</option>
              </select>
            </div>
            <div
              className="inline-flex p-1 rounded-xl border gap-1"
              style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
            >
              {[
                { id: 'table', label: 'Table View', icon: List },
                { id: 'grid', label: 'Grid View', icon: LayoutGrid },
                { id: 'diagram', label: 'Flow Diagram' },
              ].map((mode) => {
                const ModeIcon = mode.icon;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleSuppliersViewMode(mode.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5"
                    style={{
                      backgroundColor: suppliersViewMode === mode.id ? 'var(--color-active-bg)' : 'transparent',
                      color: suppliersViewMode === mode.id ? 'var(--color-active-fg)' : 'var(--color-ink-muted)',
                    }}
                  >
                    {ModeIcon && <ModeIcon className="h-3.5 w-3.5" />}
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {suppliersViewMode === 'table' ? (
            <DataTable columns={supplierColumns} rows={filteredSuppliers} loading={loading} />
          ) : suppliersViewMode === 'grid' ? (
            loading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {Array.from({ length: 6 }).map((_, i) => (
                  <div key={i} className="erp-card h-52 animate-pulse" />
                ))}
              </div>
            ) : filteredSuppliers.length === 0 ? (
              <div className="erp-card p-8 text-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                No suppliers found.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
                {filteredSuppliers.map((r) => {
                  const list = r.suppliedProducts || [];
                  return (
                    <div key={r.id} className="erp-card p-4 flex flex-col gap-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-sm truncate" style={{ color: 'var(--color-ink)' }}>
                            {r.businessName}
                          </div>
                          <div className="font-mono-num text-[11px] truncate mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                            {r.supplierCode} · {r.city || 'Local'} {r.gstin ? `· ${r.gstin}` : ''}
                          </div>
                        </div>
                        <Badge tone={r.outstandingAmount > 0 ? 'warning' : 'success'}>
                          {formatINR(r.outstandingAmount)}
                        </Badge>
                      </div>

                      <div className="text-xs space-y-0.5">
                        <div className="font-medium">{r.contactPerson || '—'}</div>
                        <div className="font-mono-num" style={{ color: 'var(--color-ink-muted)' }}>{r.phone}</div>
                        {r.email && (
                          <div className="truncate text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>{r.email}</div>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-semibold" style={{ color: 'var(--color-ink-muted)' }}>
                            Products Supplied
                          </span>
                          <Badge tone="accent">{list.length} items</Badge>
                        </div>
                        {list.length === 0 ? (
                          <span className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>No products assigned</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            {list.slice(0, 4).map((sp) => (
                              <span
                                key={sp.productId}
                                className="text-[11px] px-1.5 py-0.5 rounded border truncate max-w-[150px]"
                                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
                                title={productName(sp)}
                              >
                                {productName(sp)}
                              </span>
                            ))}
                            {list.length > 4 && (
                              <button
                                type="button"
                                onClick={() => openDetails(r.id, 'products')}
                                className="text-[11px] font-semibold hover:underline cursor-pointer"
                                style={{ color: 'var(--color-accent-text)' }}
                              >
                                +{list.length - 4} more
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                        <span>Open Orders</span>
                        <Badge tone={r.activeOrdersCount > 0 ? 'info' : 'neutral'}>
                          {r.activeOrdersCount || 0} active
                        </Badge>
                      </div>

                      <div
                        className="pt-3 border-t flex flex-wrap items-center gap-1.5 mt-auto"
                        style={{ borderColor: 'var(--color-border)' }}
                      >
                        <Button variant="secondary" size="sm" onClick={() => openDetails(r.id, 'products')} title="Products, Orders & Ledger">
                          <Eye className="h-3.5 w-3.5" /> View
                        </Button>
                        {hasPermission('purchases.write') && (
                          <Button size="sm" onClick={() => openPlaceOrderModal(r.id)} title="Place Stock Order">
                            <Plus className="h-3.5 w-3.5" /> Order
                          </Button>
                        )}
                        {hasPermission('suppliers.write') && (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => openEditSupplier(r)} title="Edit Supplier">
                              <Edit2 className="h-3.5 w-3.5" />
                            </Button>
                            {r.outstandingAmount > 0 && (
                              <Button
                                variant="secondary"
                                size="sm"
                                onClick={() => {
                                  setPayModal(r);
                                  setPayForm({ amount: String(r.outstandingAmount), method: 'BANK_TRANSFER', reference: '', notes: '' });
                                }}
                              >
                                <IndianRupee className="h-3 w-3" /> Pay
                              </Button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <SupplierProductDiagram
              suppliers={filteredSuppliers}
              onInspectSupplier={openDetails}
              onEditSupplier={openEditSupplier}
              onPlaceOrder={openPlaceOrderModal}
              canWriteSuppliers={hasPermission('suppliers.write')}
              canWritePurchases={hasPermission('purchases.write')}
            />
          )}
        </div>
      )}

      {/* TAB 3: ORDER HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-3">
          <div className="flex items-center justify-end">
            <div
              className="inline-flex p-1 rounded-xl border gap-1"
              style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}
            >
              {[
                { id: 'table', label: 'Table View', icon: List },
                { id: 'grid', label: 'Grid View', icon: LayoutGrid },
              ].map((mode) => {
                const ModeIcon = mode.icon;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => handleHistoryViewMode(mode.id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5"
                    style={{
                      backgroundColor: historyViewMode === mode.id ? 'var(--color-active-bg)' : 'transparent',
                      color: historyViewMode === mode.id ? 'var(--color-active-fg)' : 'var(--color-ink-muted)',
                    }}
                  >
                    <ModeIcon className="h-3.5 w-3.5" />
                    {mode.label}
                  </button>
                );
              })}
            </div>
          </div>

          {historyViewMode === 'table' ? (
            <DataTable columns={historyColumns} rows={filteredHistoryOrders} loading={loading} />
          ) : loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="erp-card h-52 animate-pulse" />
              ))}
            </div>
          ) : filteredHistoryOrders.length === 0 ? (
            <div className="erp-card p-8 text-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
              No purchase orders found.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredHistoryOrders.map((r) => (
                <div key={r.id} className="erp-card p-4 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedOrder(r)}
                      className="text-left min-w-0 cursor-pointer group"
                    >
                      <div className="font-mono-num text-xs font-bold group-hover:underline" style={{ color: 'var(--color-ink)' }}>
                        {r.poNumber}
                      </div>
                      <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                        {formatDateIN(r.orderDate)}
                      </div>
                    </button>
                    {renderHistoryStatus(r)}
                  </div>

                  <div className="text-xs">
                    <div className="font-medium">{r.supplier?.businessName || 'Supplier'}</div>
                    <div className="font-mono-num text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      {r.supplier?.phone || '—'}
                    </div>
                  </div>

                  <div
                    className="rounded-md p-2 space-y-1 text-[11px]"
                    style={{ backgroundColor: 'var(--color-surface-subtle)' }}
                  >
                    {(r.items || []).length === 0 ? (
                      <span style={{ color: 'var(--color-ink-muted)' }}>No products listed</span>
                    ) : (
                      <>
                        {(r.items || []).slice(0, 3).map((it) => (
                          <div key={it.id} className="flex items-center justify-between gap-2">
                            <span className="truncate">{productName(it.product) || it.product?.name || `Product #${it.productId}`}</span>
                            <span className="font-mono-num font-semibold shrink-0">
                              × {Number(it.orderedQty)} {unitCode(it.product?.unit)}
                            </span>
                          </div>
                        ))}
                        {(r.items || []).length > 3 && (
                          <div className="text-[10px] font-medium" style={{ color: 'var(--color-ink-muted)' }}>
                            +{r.items.length - 3} more product(s)
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  <div
                    className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 mt-auto"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    <div>
                      <div className="text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>Amount</div>
                      <div className="font-mono-num text-sm font-bold">{formatINR(r.totalAmount)}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button variant="secondary" size="sm" onClick={() => setSelectedOrder(r)}>
                        <Eye className="h-3.5 w-3.5" /> Details
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => downloadPoPdf(r)} title="Download Order PDF">
                        <FileDown className="h-3.5 w-3.5" />
                      </Button>
                      {hasPermission('purchases.write') && r.status === 'DELETED' && (
                        <Button variant="ghost" size="sm" onClick={() => setDeletePoTarget(r)} title="Permanently Delete PO from Database">
                          <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADD / EDIT SUPPLIER (with Products Handled checklist) */}
      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editing ? 'Edit Supplier & Supplied Products' : 'Add Supplier'} size="lg">
        <form onSubmit={handleSaveSupplier} className="space-y-4 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Business Name *</label>
              <input required value={form.businessName} onChange={(e) => setForm((f) => ({ ...f, businessName: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Contact Person</label>
              <input value={form.contactPerson} onChange={(e) => setForm((f) => ({ ...f, contactPerson: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone *</label>
              <input required value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} className="w-full rounded-md border px-3 py-2 font-mono-num" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Email</label>
              <input type="email" value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">GSTIN</label>
              <input value={form.gstin} onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value }))} className="w-full rounded-md border px-3 py-2 font-mono-num" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">City</label>
              <input value={form.city} onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Payment Terms (Days)</label>
              <input type="number" value={form.paymentTermsDays} onChange={(e) => setForm((f) => ({ ...f, paymentTermsDays: e.target.value }))} className="w-full rounded-md border px-3 py-2 font-mono-num" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium mb-1">Address</label>
              <input value={form.address} onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }} />
            </div>
          </div>

          <div className="border-t pt-3" style={{ borderColor: 'var(--color-border)' }}>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <div className="text-xs font-bold">Products Handled by this Supplier ({form.productIds.length} selected)</div>
                <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                  Assign products supplied by this vendor for quick restocking and tracking.
                </div>
              </div>
              <input
                type="search"
                value={productPickerSearch}
                onChange={(e) => setProductPickerSearch(e.target.value)}
                placeholder="Filter products..."
                className="rounded-md border px-2.5 py-1 text-xs"
                style={{ borderColor: 'var(--color-border-strong)' }}
              />
            </div>
            <div
              className="max-h-44 overflow-y-auto rounded-md border p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs"
              style={{ borderColor: 'var(--color-border)' }}
            >
              {products
                .filter((p) => {
                  const q = productPickerSearch.trim().toLowerCase();
                  return !q || p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q);
                })
                .map((p) => {
                  const checked = form.productIds.includes(p.id);
                  return (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 rounded px-2 py-1 cursor-pointer hover:bg-[var(--color-surface-hover)]"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          setForm((f) => ({
                            ...f,
                            productIds: e.target.checked
                              ? [...f.productIds, p.id]
                              : f.productIds.filter((id) => id !== p.id),
                          }));
                        }}
                      />
                      <span className="truncate flex-1">{p.name}</span>
                      <span className="font-mono-num text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>
                        {formatINR(p.purchasePrice)}
                      </span>
                    </label>
                  );
                })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Cancel</Button>
            <Button type="submit" loading={saving}>Save Supplier</Button>
          </div>
        </form>
      </Modal>

      {/* MODAL: LOW STOCK PRODUCTS */}
      <Modal
        open={lowStockModalOpen}
        onClose={() => setLowStockModalOpen(false)}
        title={t('suppliers.showLowStock')}
        subtitle="Products below their minimum stock level"
        size="lg"
      >
        <div className="space-y-3 text-xs">
          {lowStockProducts.length === 0 ? (
            <div className="py-6 text-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
              No products are currently below the minimum stock level.
            </div>
          ) : (
            <div className="border rounded-md overflow-x-auto" style={{ borderColor: 'var(--color-border)' }}>
              <table className="w-full text-left">
                <thead className="border-b" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
                  <tr>
                    <th className="p-2" style={{ color: 'var(--color-ink)' }}>Product</th>
                    <th className="p-2" style={{ color: 'var(--color-ink)' }}>SKU</th>
                    <th className="p-2 text-right" style={{ color: 'var(--color-ink)' }}>On Hand</th>
                    <th className="p-2 text-right" style={{ color: 'var(--color-ink)' }}>Min Level</th>
                    <th className="p-2 text-right" style={{ color: 'var(--color-ink)' }}>Unit Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                  {lowStockProducts.map((p) => (
                    <tr key={p.id} className="cursor-pointer hover:bg-[var(--color-surface-subtle)]">
                      <td className="p-2">
                        <div className="font-medium">{p.name}</div>
                        <div className="font-mono-num text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>{p.sku}</div>
                      </td>
                      <td className="p-2 text-right">{p.availableStock ?? '—'} {p.unit?.shortCode || ''}</td>
                      <td className="p-2 text-right font-mono-num">{p.minStockLevel ?? '—'} {p.unit?.shortCode || ''}</td>
                      <td className="p-2 text-right font-mono-num">{formatINR(p.purchasePrice ?? 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL: SUPPLIER DETAILS (Products Handled, Order History, Payable Ledger) */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail?.businessName || ''}
        subtitle={detail ? `${detail.supplierCode} · ${detail.contactPerson || 'Contact'}: ${detail.phone} · GSTIN ${detail.gstin || 'N/A'}` : ''}
        size="xl"
      >
        {detail && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="erp-card-subtle p-3">
                <div style={{ color: 'var(--color-ink-muted)' }}>Products Handled</div>
                <div className="font-mono-num text-base font-bold">{detail.suppliedProducts?.length || 0}</div>
              </div>
              <div className="erp-card-subtle p-3">
                <div style={{ color: 'var(--color-ink-muted)' }}>Total Purchases</div>
                <div className="font-mono-num text-base font-bold">{formatINR(detail.summary.totalPurchases)}</div>
              </div>
              <div className="erp-card-subtle p-3">
                <div style={{ color: 'var(--color-ink-muted)' }}>Total Payments</div>
                <div className="font-mono-num text-base font-bold">{formatINR(detail.summary.totalPayments)}</div>
              </div>
              <div className="erp-card-subtle p-3">
                <div style={{ color: 'var(--color-ink-muted)' }}>Outstanding Payable</div>
                <div className="font-mono-num text-base font-bold" style={{ color: 'var(--color-warning)' }}>
                  {formatINR(detail.summary.outstandingAmount)}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2" style={{ borderColor: 'var(--color-border)' }}>
              <div className="flex gap-1.5">
                {[
                  { id: 'products', label: `Products Handled (${detail.suppliedProducts?.length || 0})` },
                  { id: 'orders', label: `Order History (${detail.purchaseOrders?.length || 0})` },
                  { id: 'ledger', label: `Payable Ledger (${detail.ledger?.length || 0})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDetailTab(t.id)}
                    className="px-3 py-1.5 rounded-md font-semibold cursor-pointer"
                    style={{
                      backgroundColor: detailTab === t.id ? 'var(--color-active-bg)' : 'var(--color-surface-subtle)',
                      color: detailTab === t.id ? 'var(--color-active-fg)' : 'var(--color-ink-muted)',
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              {hasPermission('purchases.write') && (
                <Button size="sm" onClick={() => { setDetail(null); openPlaceOrderModal(detail.id); }}>
                  <Plus className="h-3.5 w-3.5" /> Place Order with Supplier
                </Button>
              )}
            </div>

            {/* Sub-tab: Products Handled */}
            {detailTab === 'products' && (
              <div className="space-y-3">
                {hasPermission('suppliers.write') && (
                  <div className="flex flex-wrap gap-2 items-center">
                    <select
                      value={linkProductId}
                      onChange={(e) => setLinkProductId(e.target.value)}
                      className="flex-1 min-w-[220px] rounded-md border px-2.5 py-1.5"
                      style={{ borderColor: 'var(--color-border-strong)' }}
                    >
                      <option value="">Assign another store product to this supplier...</option>
                      {products
                        .filter((p) => !(detail.suppliedProducts || []).some((sp) => sp.productId === p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.sku}) — Stock: {p.availableStock}
                          </option>
                        ))}
                    </select>
                    <Button size="sm" variant="secondary" disabled={!linkProductId} onClick={handleLinkProduct}>
                      <Plus className="h-3.5 w-3.5" /> Assign Product
                    </Button>
                  </div>
                )}

                <div className="border rounded-md overflow-x-auto" style={{ borderColor: 'var(--color-border)' }}>
                  <table className="w-full text-left">
                    <thead className="border-b" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
                      <tr>
                        <th className="p-2">Product</th>
                        <th className="p-2">Category</th>
                        <th className="p-2 text-right">Current Stock</th>
                        <th className="p-2 text-right">Supply Cost</th>
                        <th className="p-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                      {(detail.suppliedProducts || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-4 text-center" style={{ color: 'var(--color-ink-muted)' }}>
                            No products mapped to this supplier yet.
                          </td>
                        </tr>
                      ) : (
                        detail.suppliedProducts.map((sp) => {
                          const isLow = sp.availableStock !== undefined && sp.minStockLevel !== undefined && Number(sp.availableStock) <= Number(sp.minStockLevel);
                          return (
                            <tr key={sp.productId}>
                              <td className="p-2">
                                <div className="font-medium">{sp.name}</div>
                                <div className="font-mono-num text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>{sp.sku}</div>
                              </td>
                              <td className="p-2">{sp.categoryName || '—'}</td>
                              <td className="p-2 text-right">
                                <Badge tone={isLow ? 'warning' : 'success'}>
                                  {sp.availableStock ?? '—'} {sp.unitShortCode || ''}
                                </Badge>
                              </td>
                              <td className="p-2 text-right font-mono-num">{formatINR(sp.supplyPrice ?? sp.lastCost ?? 0)}</td>
                              <td className="p-2 text-right">
                                <div className="inline-flex gap-1">
                                  {hasPermission('purchases.write') && (
                                    <Button
                                      size="sm"
                                      variant="secondary"
                                      onClick={() => {
                                        const prod = products.find((p) => p.id === sp.productId);
                                        setDetail(null);
                                        openPlaceOrderModal(detail.id, [
                                          {
                                            productId: String(sp.productId),
                                            orderedQty: Math.max(10, Number(sp.minStockLevel || 10)),
                                            unitCost: Number(sp.supplyPrice ?? prod?.purchasePrice ?? 0),
                                            taxRate: Number(prod?.taxRate ?? 5),
                                          },
                                        ]);
                                      }}
                                    >
                                      Order
                                    </Button>
                                  )}
                                  {hasPermission('suppliers.write') && sp.mapped && (
                                    <Button variant="ghost" size="sm" onClick={() => handleUnlinkProduct(sp.productId)} title="Unassign">
                                      <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
                                    </Button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Sub-tab: Supplier Order History */}
            {detailTab === 'orders' && (
              <div className="border rounded-md overflow-x-auto" style={{ borderColor: 'var(--color-border)' }}>
                <table className="w-full text-left">
                  <thead className="border-b" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
                    <tr>
                      <th className="p-2">Order #</th>
                      <th className="p-2">Date</th>
                      <th className="p-2">Products Ordered</th>
                      <th className="p-2 text-right">Amount</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                    {(detail.purchaseOrders || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center" style={{ color: 'var(--color-ink-muted)' }}>
                          No stock orders placed with this supplier yet.
                        </td>
                      </tr>
                    ) : (
                      detail.purchaseOrders.map((po) => {
                        const st = getTrackingStatus(po);
                        const meta = TRACKING_META[st];
                        return (
                          <tr key={po.id} className="cursor-pointer hover:bg-[var(--color-surface-subtle)]" onClick={() => setSelectedOrder(po)}>
                            <td className="p-2 font-mono-num font-semibold">{po.poNumber}</td>
                            <td className="p-2 font-mono-num">{formatDateIN(po.orderDate)}</td>
                            <td className="p-2">
                              {(po.items || []).map((it) => `${it.product?.name || 'Item'} (×${Number(it.orderedQty)})`).join(', ') || '—'}
                            </td>
                            <td className="p-2 text-right font-mono-num font-semibold">{formatINR(po.totalAmount)}</td>
                            <td className="p-2">
                              <Badge tone={po.status === 'CANCELLED' ? 'danger' : meta.tone}>
                                {po.status === 'CANCELLED' ? 'Cancelled' : meta.title}
                              </Badge>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {/* Sub-tab: Payable Ledger */}
            {detailTab === 'ledger' && (
              <div className="border rounded-md overflow-x-auto" style={{ borderColor: 'var(--color-border)' }}>
                <table className="w-full text-left">
                  <thead className="border-b" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
                    <tr>
                      <th className="p-2">Date</th>
                      <th className="p-2">Reference</th>
                      <th className="p-2">Details</th>
                      <th className="p-2 text-right">Credit (+)</th>
                      <th className="p-2 text-right">Paid (-)</th>
                      <th className="p-2 text-right">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                    {(detail.ledger || []).length === 0 ? (
                      <tr>
                        <td colSpan={6} className="p-4 text-center" style={{ color: 'var(--color-ink-muted)' }}>
                          No ledger transactions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      detail.ledger.map((l, idx) => (
                        <tr key={idx}>
                          <td className="p-2 font-mono-num">{formatDateIN(l.date)}</td>
                          <td className="p-2 font-mono-num">{l.reference}</td>
                          <td className="p-2">{l.description}</td>
                          <td className="p-2 text-right font-mono-num">{l.credit ? formatINR(l.credit) : '—'}</td>
                          <td className="p-2 text-right font-mono-num">{l.debit ? formatINR(l.debit) : '—'}</td>
                          <td className="p-2 text-right font-mono-num font-semibold">{formatINR(l.balanceAfter)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* MODAL: RICH VISUAL WORKFLOW FOR SELECTED PO */}
      <Modal
        open={Boolean(visualOrder)}
        onClose={() => setVisualOrder(null)}
        title={visualOrder ? `📊 Visual Workflow — ${visualOrder.poNumber}` : 'Visual Workflow'}
        size="lg"
      >
        {(() => {
          const liveOrder = visualOrder
            ? orders.find((o) => o.id === visualOrder.id) || visualOrder
            : null;
          if (!liveOrder) return null;
          const stageKey = getTrackingStatus(liveOrder);
          const stageIdx = Math.max(0, TRACKING_COLUMNS.findIndex((c) => c.key === stageKey));
          const activeCol = TRACKING_COLUMNS[stageIdx] || TRACKING_COLUMNS[0];
          const progressPct = Math.round((stageIdx / (TRACKING_COLUMNS.length - 1)) * 100);
          const items = liveOrder.items || [];
          const totalOrd = items.reduce((s, it) => s + Number(it.orderedQty || 0), 0);
          const totalRec = stageKey === 'VERIFIED'
            ? totalOrd
            : items.reduce((s, it) => s + Number(it.receivedQty || 0), 0);
          const hasUnrec = items.some((it) => Number(it.orderedQty || 0) > Number(it.receivedQty || 0));
          const canEdit = hasPermission('purchases.write');

          return (
            <div className="space-y-5">
              {/* Amazon / Swiggy-style Live Status Banner */}
              <div
                className="rounded-2xl border p-4 space-y-3"
                style={{ backgroundColor: activeCol.headerBg, borderColor: activeCol.accentBorder }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold" style={{ backgroundColor: 'var(--color-surface)', color: 'var(--color-accent)' }}>
                      <span>{activeCol.emoji}</span>
                      <span>LIVE TRACKING · {liveOrder.poNumber}</span>
                    </div>
                    <h3 className="font-display text-lg font-extrabold tracking-tight">
                      {stageKey === 'TO_ORDER'
                        ? 'Order Drafted — Ready to Send to Supplier'
                        : stageKey === 'DELIVERY_IN_PROGRESS'
                        ? 'On the Way from Supplier'
                        : stageKey === 'RECEIVED'
                        ? 'Delivered to Store — Awaiting Verification'
                        : 'Verified & Added to Store Inventory'}
                    </h3>
                    <p className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                      {liveOrder.expectedDate && stageKey !== 'VERIFIED'
                        ? `Expected Delivery: ${formatDateIN(liveOrder.expectedDate)} · `
                        : ''}
                      Ordered on {formatDateIN(liveOrder.orderDate)}
                    </p>
                  </div>
                  <div className="text-right rounded-xl px-3.5 py-2 border" style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}>
                    <div className="text-[10px] uppercase tracking-wider font-semibold" style={{ color: 'var(--color-ink-muted)' }}>
                      PO Bill Total
                    </div>
                    <div className="font-mono-num text-lg font-extrabold">{formatINR(liveOrder.totalAmount)}</div>
                    <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      {totalRec}/{totalOrd} units
                    </div>
                  </div>
                </div>

                {/* Swiggy-style Route Strip: Supplier ---> Store */}
                <div
                  className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
                >
                  <div className="flex items-center gap-2 font-semibold">
                    <span>🏭</span>
                    <span>{liveOrder.supplier?.businessName || 'Supplier'}</span>
                    {liveOrder.supplier?.phone && (
                      <span className="font-mono-num text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                        ({liveOrder.supplier.phone})
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] font-bold tracking-widest" style={{ color: 'var(--color-accent)' }}>
                    • • • • 🚚 • • • • ▶
                  </div>
                  <div className="flex items-center gap-1.5 font-semibold">
                    <span>🏪</span>
                    <span>Sree Murugan Stores</span>
                  </div>
                </div>
              </div>

              {/* Amazon / Swiggy Vertical Step-by-Step Tracking Timeline */}
              <div className="erp-card p-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--color-ink-muted)' }}>
                    📍 Order Timeline (Click any stage to update)
                  </span>
                  <span className="font-mono-num text-xs font-bold" style={{ color: 'var(--color-accent)' }}>
                    {progressPct === 0 ? '25' : progressPct}% Complete
                  </span>
                </div>
                <div className="space-y-0">
                  {TRACKING_COLUMNS.map((stCol, sIdx) => {
                    const isCurrent = sIdx === stageIdx;
                    const isDone = sIdx < stageIdx || (stageKey === 'VERIFIED' && sIdx === stageIdx);
                    const isLast = sIdx === TRACKING_COLUMNS.length - 1;
                    const stepTimestamp =
                      stCol.key === 'TO_ORDER'
                        ? formatDateIN(liveOrder.orderDate)
                        : stCol.key === 'DELIVERY_IN_PROGRESS' && liveOrder.approvedAt
                        ? formatDateIN(liveOrder.approvedAt)
                        : stCol.key === 'VERIFIED' && liveOrder.verifiedAt
                        ? formatDateIN(liveOrder.verifiedAt)
                        : null;
                    return (
                      <div key={stCol.key} className="flex items-stretch gap-3">
                        {/* Vertical Connector & Node */}
                        <div className="flex flex-col items-center w-7 shrink-0">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => moveOrderStatus(liveOrder, stCol.key, false)}
                            className={`h-7 w-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-all cursor-pointer disabled:opacity-60 ${
                              isCurrent ? 'ring-4 ring-emerald-500/20 scale-105' : ''
                            }`}
                            style={{
                              backgroundColor: isDone || isCurrent ? '#16a34a' : 'var(--color-surface)',
                              borderColor: isDone || isCurrent ? '#16a34a' : 'var(--color-border-strong)',
                              color: isDone || isCurrent ? '#ffffff' : 'var(--color-ink-muted)',
                            }}
                            title={`Move to ${stCol.title}`}
                          >
                            {isDone ? '✓' : stCol.emoji}
                          </button>
                          {!isLast && (
                            <div
                              className="w-0.5 flex-1 my-1 min-h-[24px]"
                              style={{
                                backgroundColor: sIdx < stageIdx ? '#16a34a' : 'var(--color-border-strong)',
                              }}
                            />
                          )}
                        </div>

                        {/* Stage Details Row */}
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => moveOrderStatus(liveOrder, stCol.key, false)}
                          className="flex-1 text-left pb-4 pt-0.5 cursor-pointer disabled:opacity-70 group"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold group-hover:underline">
                              {stCol.emoji} {stCol.title}
                            </span>
                            <span
                              className="text-[11px] font-semibold px-2 py-0.5 rounded-full"
                              style={{
                                backgroundColor: isCurrent
                                  ? 'var(--color-accent-soft)'
                                  : isDone
                                  ? 'var(--color-success-soft)'
                                  : 'var(--color-surface-subtle)',
                                color: isCurrent || isDone ? 'var(--color-accent)' : 'var(--color-ink-muted)',
                              }}
                            >
                              {isDone ? 'Completed' : isCurrent ? 'Current Stage' : 'Upcoming'}
                              {stepTimestamp ? ` · ${stepTimestamp}` : ''}
                            </span>
                          </div>
                          <p className="text-xs mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                            {stCol.subtitle}
                          </p>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Detailed Itemized Delivery Progress */}
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--color-ink-muted)' }}>
                  📦 Itemized Receipt &amp; Pricing Breakdown
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-64 overflow-y-auto pr-1">
                  {items.map((it) => {
                    const ordQ = Number(it.orderedQty || 0);
                    const recQ = stageKey === 'VERIFIED' ? ordQ : Number(it.receivedQty || 0);
                    const itemPct = ordQ > 0 ? Math.min(100, Math.round((recQ / ordQ) * 100)) : 0;
                    return (
                      <div
                        key={it.id}
                        className="rounded-xl border p-3 space-y-2"
                        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-xs font-bold leading-snug">{productName(it.product)}</div>
                          <div className="font-mono-num text-xs font-bold shrink-0">
                            {formatINR(Number(it.unitCost || 0) * ordQ)}
                          </div>
                        </div>
                        <div className="flex items-center justify-between text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                          <span>Ordered: <strong>{ordQ}</strong> · Received: <strong>{recQ}</strong></span>
                          <span className="font-mono-num font-bold">{itemPct}%</span>
                        </div>
                        <div className="h-2 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--color-surface)' }}>
                          <div
                            className="h-full rounded-full transition-all duration-300"
                            style={{
                              width: `${itemPct}%`,
                              backgroundColor: itemPct >= 100 ? '#16a34a' : 'var(--color-accent)',
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Action Footer */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t" style={{ borderColor: 'var(--color-border)' }}>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => downloadPoPdf(liveOrder)}>
                    📄 Download PO Bill (PDF)
                  </Button>
                  {canEdit && stageKey !== 'VERIFIED' && !hasStockAddedToInventory(liveOrder) && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        setVisualOrder(null);
                        setDeletePoTarget(liveOrder);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" /> Delete PO
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {stageKey === 'VERIFIED' && canEdit && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        moveOrderStatus(liveOrder, 'VERIFIED_CLEARED', false);
                        setVisualOrder(null);
                      }}
                    >
                      <XCircle className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} /> Clear from Board
                    </Button>
                  )}
                  {stageKey === 'RECEIVED' && hasUnrec && canEdit && (
                    <Button size="sm" onClick={() => moveOrderStatus(liveOrder, 'VERIFIED', true)}>
                      ✅ Verify &amp; Add Stock
                    </Button>
                  )}
                  {canEdit && activeCol.nextStatus && !(stageKey === 'RECEIVED' && hasUnrec) && (
                    <Button size="sm" onClick={() => moveOrderStatus(liveOrder, activeCol.nextStatus, false)}>
                      {activeCol.nextStatus === 'DELIVERY_IN_PROGRESS'
                        ? '🚚 Place Order'
                        : activeCol.nextStatus === 'RECEIVED'
                        ? '📦 Mark Received'
                        : '✅ Verify Order'}{' '}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* MODAL: PLACE STOCK ORDER */}
      <Modal open={orderModalOpen} onClose={() => setOrderModalOpen(false)} title="Place Supplier Stock Order" size="lg">
        <form onSubmit={handleCreateOrder} className="space-y-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium mb-1">Supplier *</label>
              <select
                required
                value={orderForm.supplierId}
                onChange={(e) => handleOrderSupplierChange(e.target.value)}
                className="w-full rounded-md border px-2.5 py-2"
                style={{ borderColor: 'var(--color-border-strong)' }}
              >
                <option value="">Select supplier</option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.businessName}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Initial Tracking Stage</label>
              <select
                value={orderForm.trackingStatus}
                onChange={(e) => setOrderForm((f) => ({ ...f, trackingStatus: e.target.value }))}
                className="w-full rounded-md border px-2.5 py-2"
                style={{ borderColor: 'var(--color-border-strong)' }}
              >
                {TRACKING_COLUMNS.map((c) => (
                  <option key={c.key} value={c.key}>{c.title}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium mb-1">Expected Delivery Date</label>
              <input
                type="date"
                value={orderForm.expectedDate}
                onChange={(e) => setOrderForm((f) => ({ ...f, expectedDate: e.target.value }))}
                className="w-full rounded-md border px-2.5 py-2"
                style={{ borderColor: 'var(--color-border-strong)' }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-3">
              <span className="font-semibold">Order Items</span>
              {selectedOrderSupplier?.suppliedProducts?.length > 0 && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer" style={{ color: 'var(--color-ink-muted)' }}>
                  <input
                    type="checkbox"
                    checked={showAllProductsInOrder}
                    onChange={(e) => setShowAllProductsInOrder(e.target.checked)}
                  />
                  Show all store products (default: {selectedOrderSupplier.suppliedProducts.length} supplied by vendor)
                </label>
              )}
            </div>
            <div className="flex gap-1.5">
              {orderForm.supplierId && (
                <Button type="button" size="sm" variant="secondary" onClick={autofillLowStockForSupplier}>
                  <Sparkles className="h-3 w-3" /> Auto-fill Low Stock
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  const first = availableOrderProducts[0];
                  setOrderForm((f) => ({
                    ...f,
                    items: [
                      ...f.items,
                      {
                        productId: first ? String(first.id) : '',
                        orderedQty: 10,
                        unitCost: first ? Number(first.purchasePrice) : 0,
                        taxRate: first ? Number(first.taxRate) : 5,
                      },
                    ],
                  }));
                }}
              >
                + Add Item
              </Button>
            </div>
          </div>

          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
            {orderForm.items.map((it, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-end border rounded-md p-2" style={{ borderColor: 'var(--color-border)' }}>
                <div className="col-span-5">
                  <label className="block text-[10px] mb-0.5">Product</label>
                  <select
                    required
                    value={it.productId}
                    onChange={(e) => {
                      const prod = products.find((p) => String(p.id) === e.target.value);
                      setOrderForm((f) => ({
                        ...f,
                        items: f.items.map((row, i) =>
                          i === idx
                            ? {
                                ...row,
                                productId: e.target.value,
                                unitCost: prod ? Number(prod.purchasePrice) : row.unitCost,
                                taxRate: prod ? Number(prod.taxRate) : row.taxRate,
                              }
                            : row
                        ),
                      }));
                    }}
                    className="w-full rounded border px-2 py-1.5"
                    style={{ borderColor: 'var(--color-border-strong)' }}
                  >
                    <option value="">Select product</option>
                    {availableOrderProducts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} (Stock: {p.availableStock}{p.isLowStock ? ' · LOW' : ''})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] mb-0.5">Qty</label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={it.orderedQty}
                    onChange={(e) =>
                      setOrderForm((f) => ({
                        ...f,
                        items: f.items.map((row, i) => (i === idx ? { ...row, orderedQty: Math.round(Number(e.target.value)) } : row)),
                      }))
                    }
                    className="w-full rounded border px-2 py-1.5 font-mono-num"
                    style={{ borderColor: 'var(--color-border-strong)' }}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] mb-0.5">Unit Cost (₹)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={it.unitCost}
                    onChange={(e) =>
                      setOrderForm((f) => ({
                        ...f,
                        items: f.items.map((row, i) => (i === idx ? { ...row, unitCost: e.target.value } : row)),
                      }))
                    }
                    className="w-full rounded border px-2 py-1.5 font-mono-num"
                    style={{ borderColor: 'var(--color-border-strong)' }}
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] mb-0.5">GST %</label>
                  <input
                    type="number"
                    min="0"
                    max="28"
                    value={it.taxRate}
                    onChange={(e) =>
                      setOrderForm((f) => ({
                        ...f,
                        items: f.items.map((row, i) => (i === idx ? { ...row, taxRate: e.target.value } : row)),
                      }))
                    }
                    className="w-full rounded border px-2 py-1.5 font-mono-num"
                    style={{ borderColor: 'var(--color-border-strong)' }}
                  />
                </div>
                <div className="col-span-1 text-right">
                  {orderForm.items.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        setOrderForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" style={{ color: 'var(--color-danger)' }} />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div>
            <label className="block font-medium mb-1">Order Notes</label>
            <input
              value={orderForm.notes}
              onChange={(e) => setOrderForm((f) => ({ ...f, notes: e.target.value }))}
              placeholder="e.g., Morning delivery required, check expiry dates..."
              className="w-full rounded-md border px-2.5 py-1.5"
              style={{ borderColor: 'var(--color-border-strong)' }}
            />
          </div>

          <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
            <div className="font-mono-num">
              Estimated Total: <strong>{formatINR(orderPreviewTotals.total)}</strong>{' '}
              <span style={{ color: 'var(--color-ink-muted)' }}>(incl. {formatINR(orderPreviewTotals.tax)} GST)</span>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setOrderModalOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saving}>Create Stock Order</Button>
            </div>
          </div>
        </form>
      </Modal>

      {/* MODAL: ORDER DETAILS & TRACKING */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={`Stock Order ${selectedOrder?.poNumber || ''}`}
        subtitle={selectedOrder ? `${selectedOrder.supplier?.businessName || ''} · ${selectedOrder.supplier?.phone || ''} · Placed ${formatDateIN(selectedOrder.orderDate)}` : ''}
        size="lg"
      >
        {selectedOrder && (() => {
          const st = getTrackingStatus(selectedOrder);
          const hasUnreceived = (selectedOrder.items || []).some(
            (it) => Number(it.orderedQty) > Number(it.receivedQty || 0)
          );
          return (
            <div className="space-y-4 text-xs">
              {/* 4-Stage Visual Stepper */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TRACKING_COLUMNS.map((c) => {
                  const isCurrent = st === c.key;
                  const Icon = c.icon;
                  return (
                    <button
                      key={c.key}
                      type="button"
                      disabled={!hasPermission('purchases.write') || selectedOrder.status === 'CANCELLED' || movingOrderId === selectedOrder.id}
                      onClick={() => moveOrderStatus(selectedOrder, c.key, false)}
                      className="rounded-lg border p-2.5 text-left transition-all cursor-pointer disabled:cursor-default"
                      style={{
                        backgroundColor: isCurrent ? 'var(--color-active-bg)' : 'var(--color-surface-subtle)',
                        color: isCurrent ? 'var(--color-active-fg)' : 'var(--color-ink)',
                        borderColor: isCurrent ? 'var(--color-active-border)' : 'var(--color-border)',
                      }}
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <Icon className="h-3.5 w-3.5" />
                        <span>{c.title}</span>
                      </div>
                      <div className="text-[10px] mt-0.5 opacity-80">
                        {isCurrent ? 'Current Stage' : 'Click to move'}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="border rounded-md overflow-x-auto" style={{ borderColor: 'var(--color-border)' }}>
                <table className="w-full text-left">
                  <thead className="border-b" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
                    <tr>
                      <th className="p-2">Product</th>
                      <th className="p-2 text-right">Ordered</th>
                      <th className="p-2 text-right">Received</th>
                      <th className="p-2 text-right">Unit Cost</th>
                      <th className="p-2 text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--color-border)' }}>
                    {(selectedOrder.items || []).map((it) => (
                      <tr key={it.id}>
                        <td className="p-2">
                          <div className="font-medium">{productName(it.product)}</div>
                          <div className="font-mono-num text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>{it.product?.sku}</div>
                        </td>
                        <td className="p-2 text-right font-mono-num">{Number(it.orderedQty)}</td>
                        <td className="p-2 text-right font-mono-num">{Number(it.receivedQty || 0)}</td>
                        <td className="p-2 text-right font-mono-num">{formatINR(it.unitCost)}</td>
                        <td className="p-2 text-right font-mono-num font-semibold">{formatINR(it.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {selectedOrder.notes && (
                <div className="erp-card-subtle p-2.5">
                  <span className="font-semibold">Notes: </span>{selectedOrder.notes}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" onClick={() => downloadPoPdf(selectedOrder)}>
                    <FileDown className="h-3.5 w-3.5" /> Download PO PDF
                  </Button>
                  {hasPermission('purchases.write') && (!hasStockAddedToInventory(selectedOrder) || selectedOrder?.status === 'DELETED') && (
                    <Button variant="danger" size="sm" onClick={() => setDeletePoTarget(selectedOrder)}>
                      <Trash2 className="h-3.5 w-3.5" /> {selectedOrder?.status === 'DELETED' ? 'Permanently Delete' : 'Delete PO'}
                    </Button>
                  )}
                  {hasPermission('purchases.write') && hasUnreceived && selectedOrder.status !== 'CANCELLED' && (
                    <Button
                      size="sm"
                      loading={movingOrderId === selectedOrder.id}
                      onClick={() => moveOrderStatus(selectedOrder, 'VERIFIED', true)}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Verify &amp; Add Stock to Inventory
                    </Button>
                  )}
                </div>
                <div className="font-mono-num text-sm font-bold">
                  Order Total: {formatINR(selectedOrder.totalAmount)}
                </div>
              </div>
            </div>
          );
        })()}
      </Modal>

      {/* MODAL: RECORD SUPPLIER PAYMENT */}
      <Modal open={Boolean(payModal)} onClose={() => setPayModal(null)} title={`Pay ${payModal?.businessName || ''}`} size="sm">
        <form onSubmit={handlePayment} className="space-y-3 text-sm">
          <div>
            <label className="block text-xs font-medium mb-1">Amount (₹) *</label>
            <input type="number" step="0.01" min="0.01" required value={payForm.amount} onChange={(e) => setPayForm((f) => ({ ...f, amount: e.target.value }))} className="w-full rounded-md border px-3 py-2 font-mono-num" style={{ borderColor: 'var(--color-border-strong)' }} />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Payment Method</label>
            <select value={payForm.method} onChange={(e) => setPayForm((f) => ({ ...f, method: e.target.value }))} className="w-full rounded-md border px-3 py-2" style={{ borderColor: 'var(--color-border-strong)' }}>
              <option value="BANK_TRANSFER">Bank Transfer / NEFT</option>
              <option value="UPI">UPI</option>
              <option value="CASH">Cash</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Reference / UTR</label>
            <input value={payForm.reference} onChange={(e) => setPayForm((f) => ({ ...f, reference: e.target.value }))} className="w-full rounded-md border px-3 py-2 font-mono-num" style={{ borderColor: 'var(--color-border-strong)' }} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayModal(null)}>Cancel</Button>
            <Button type="submit" loading={saving}>Record Payment</Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePoTarget)}
        onClose={() => setDeletePoTarget(null)}
        onConfirm={confirmDeleteOrder}
        loading={deletingPo}
        title={
          deletePoTarget?.status === 'DELETED'
            ? `Permanently Delete ${deletePoTarget?.poNumber || ''}?`
            : `Delete Purchase Order ${deletePoTarget?.poNumber || ''}?`
        }
        message={
          deletePoTarget?.status === 'DELETED'
            ? 'This will permanently delete this purchase order from the database. This action cannot be undone.'
            : 'This will remove the purchase order from the Kanban board and move it to Order History as Deleted.'
        }
        confirmLabel={deletePoTarget?.status === 'DELETED' ? 'Permanently Delete' : 'Delete PO'}
        variant="danger"
      />

      {/* SUPPLIER SILENT AUTO-SEND PO BILL STATUS BAR */}
      {poDispatch && (
        <div
          className="fixed bottom-4 left-4 z-40 w-[380px] max-w-[calc(100vw-2rem)] rounded-2xl border shadow-2xl p-4 space-y-2.5"
          style={{
            backgroundColor: 'var(--color-surface)',
            borderColor: 'var(--color-accent)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <MessageSquare className="h-4 w-4" style={{ color: 'var(--color-accent)' }} />
                <span>PO Bill Auto-Dispatch · {poDispatch.supplierName}</span>
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--color-ink-muted)' }}>
                {poDispatch.poNumber} · Stage: <strong>{poDispatch.stageLabel}</strong>
                {poDispatch.displayPhone ? ` · ${poDispatch.displayPhone}` : ''}
              </div>
              <div className="text-[11px] font-semibold mt-1" style={{ color: 'var(--color-accent)' }}>
                {poDispatch.statusText}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPoDispatch(null)}
              className="text-xs px-1.5 py-0.5 rounded hover:opacity-75 cursor-pointer"
              aria-label="Close supplier message panel"
            >
              ✕
            </button>
          </div>

          <pre
            className="text-[11px] whitespace-pre-wrap rounded-lg border p-2.5 max-h-32 overflow-y-auto font-sans"
            style={{
              backgroundColor: 'var(--color-surface-subtle)',
              borderColor: 'var(--color-border)',
            }}
          >
            {poDispatch.message}
          </pre>

          <div className="flex flex-wrap gap-2">
            {poDispatch.needsPairing && (
              <Button
                size="sm"
                onClick={() => {
                  setWaModalOpen(true);
                  fetchWaStatus();
                }}
              >
                <Send className="h-3.5 w-3.5" /> Link WhatsApp (+91 7373382999)
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(poDispatch.message);
                  toast.success('PO bill message copied');
                } catch {
                  toast.error('Copy failed');
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </Button>
          </div>
        </div>
      )}

      {/* MODAL: ONE-TIME OPEN-SOURCE WHATSAPP RELAY LINKING (+91 7373382999) */}
      <Modal
        open={waModalOpen}
        onClose={() => setWaModalOpen(false)}
        title="Link Owner WhatsApp (+91 7373382999) for Silent Auto-Send"
        size="sm"
      >
        <div className="space-y-3 text-xs">
          <p style={{ color: 'var(--color-ink-muted)' }}>
            Link your WhatsApp once inside the ERP (powered by open-source Baileys). After linking, every PO stage change sends automatically in the background without opening any browser window.
          </p>
          {waStatus.connected ? (
            <div className="rounded-lg border p-3 font-semibold" style={{ borderColor: 'var(--color-success-soft)', backgroundColor: 'var(--color-success-soft)' }}>
              Connected and ready! PO bills are auto-sending silently.
            </div>
          ) : waStatus.registered ? (
            <div className="rounded-lg border p-3 space-y-2" style={{ borderColor: 'var(--color-border)' }}>
              <div className="font-semibold">WhatsApp paired! Finishing background connection...</div>
              <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                {waStatus.lastError ? `Status: ${waStatus.lastError}` : 'Please wait a few seconds while the session connects.'}
              </div>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" onClick={fetchWaStatus}>
                  Refresh Status
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    const token = localStorage.getItem('smartmart_staff_token') || '';
                    const r = await fetch('/api/purchases/whatsapp-reset', {
                      method: 'POST',
                      headers: token ? { Authorization: `Bearer ${token}` } : {},
                    });
                    const j = await r.json().catch(() => null);
                    if (j?.data) setWaStatus(j.data);
                  }}
                >
                  Reset &amp; Re-link
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {waStatus.qrDataUrl && (
                <div className="flex flex-col items-center gap-1">
                  <img src={waStatus.qrDataUrl} alt="WhatsApp Link QR" className="w-44 h-44 rounded-lg border" />
                  <span className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                    Scan in WhatsApp → Linked Devices → Link a Device
                  </span>
                </div>
              )}
              {waStatus.pairingCode && (
                <div className="rounded-lg border p-3 text-center">
                  <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                    Enter this code in WhatsApp → Linked Devices → Link with phone number:
                  </div>
                  <div className="text-lg font-mono-num font-bold tracking-widest mt-1">
                    {waStatus.pairingCode}
                  </div>
                </div>
              )}
              <div className="flex gap-2">
                <Button size="sm" loading={waLoading} onClick={requestWaPairingCode}>
                  Get 8-Digit Pairing Code (+91 7373382999)
                </Button>
                <Button size="sm" variant="secondary" onClick={fetchWaStatus}>
                  Refresh Status
                </Button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
}
