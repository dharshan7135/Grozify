const crypto = require('crypto');
const { createOrGetPickingSession } = require('./pickingService');

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || 'http://127.0.0.1:8000';

// In-memory store for short-lived confirmation proposals (TTL 15 min)
const pendingProposals = new Map();
const confirmedKeys = new Set();

const TOOL_PERMISSIONS = {
  navigate_erp: null,
  search_products: 'products.view',
  get_low_stock_products: 'inventory.view',
  get_sales_and_profit_analytics: 'reports.view',
  get_pending_online_orders: 'orders.view',
  prepare_bill: 'pos.access',
  finalize_bill: 'pos.access',
  prepare_purchase_orders: 'purchases.write',
  create_purchase_orders: 'purchases.write',
  adjust_inventory_stock: 'inventory.adjust',
  update_online_order_status: 'orders.manage',
  get_customer_credit: 'customers.view',
  get_supplier_pipeline_summary: 'suppliers.view',
  start_or_get_picking_session: 'pos.access',
  update_picking_item: 'pos.access',
  get_expenses_summary: 'reports.financial',
  record_expense: 'expenses.manage',
  update_purchase_order_tracking: 'purchases.approve',
  delete_purchase_order: 'purchases.write',
  record_supplier_payment: 'suppliers.write',
  create_product: 'products.write',
  update_product_details: 'products.write',
  get_expiry_alerts: 'expiry.manage',
  record_customer_credit_payment: 'credit.manage',
  adjust_customer_loyalty_points: 'loyalty.manage',
  create_customer: 'customers.write',
  get_sales_invoices: 'sales.view',
  get_notifications: 'dashboard.view',
  get_store_settings: 'settings.manage',
  get_dashboard_overview: 'dashboard.view',
  get_quotations: 'pos.access',
  create_quotation: 'pos.access',
  create_supplier: 'suppliers.write',
  clear_verified_purchase_orders: 'purchases.write',
  get_categories_and_brands: 'products.view',
  create_category: 'products.write',
  get_employees_summary: 'employees.view',
  mark_employee_attendance: 'employees.manage',
  set_ui_theme: null,
  set_ui_language: null,
  get_profit_improvement_insights: 'reports.financial',
};

const TANGLISH_PRODUCT_ALIASES = {
  uppu: 'salt',
  sarkarai: 'sugar',
  cheeni: 'sugar',
  arisi: 'rice',
  paruppu: 'dal',
  ennai: 'oil',
  paal: 'milk',
  maavu: 'flour',
  thool: 'powder',
  soppu: 'soap',
  paste: 'toothpaste',
  kaapi: 'coffee',
  theneer: 'tea',
};

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

function hasPerm(profile, perm) {
  if (!perm) return true;
  if (profile.role === 'SUPER_ADMIN') return true;
  return Array.isArray(profile.permissions) && profile.permissions.includes(perm);
}

function nextNumericId(arr) {
  return (arr || []).reduce((m, item) => Math.max(m, Number(item.id) || 0), 0) + 1;
}

function cleanupExpiredProposals() {
  const now = Date.now();
  for (const [key, val] of pendingProposals.entries()) {
    if (now - val.createdAt > 15 * 60 * 1000) {
      pendingProposals.delete(key);
    }
  }
}

async function callAiService(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs || 15000);
  try {
    const resp = await fetch(`${AI_SERVICE_URL}${path}`, {
      method: options.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error(`AI service HTTP ${resp.status}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function findProducts(db, query, lowStockOnly = false, limit = 10) {
  const rawQ = String(query || '').trim().toLowerCase();
  const expandedTokens = rawQ
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => TANGLISH_PRODUCT_ALIASES[w] || w);
  const q = expandedTokens.join(' ');
  const products = (db.products || []).filter((p) => p.isActive !== false);
  const scored = [];
  for (const p of products) {
    const stock = Number(p.availableStock ?? 0);
    const min = Number(p.minStockLevel ?? 0);
    if (lowStockOnly && stock > min) continue;

    const name = String(p.name || '').toLowerCase();
    const nameTa = String(p.nameTa || '').toLowerCase();
    const sku = String(p.sku || '').toLowerCase();
    const barcode = String(p.barcode || '').toLowerCase();

    let score = 0;
    if (!q) score = 1;
    else if (sku === q || barcode === q) score = 100;
    else if (name === q || nameTa === q) score = 90;
    else if (name.includes(q) || nameTa.includes(q)) score = 60;
    else {
      const words = q.split(/\s+/).filter(Boolean);
      const matched = words.filter((w) => name.includes(w) || nameTa.includes(w) || sku.includes(w));
      if (matched.length > 0) score = matched.length * 15;
    }

    if (score > 0) {
      scored.push({
        score,
        product: {
          id: p.id,
          name: p.name,
          nameTa: p.nameTa || '',
          sku: p.sku,
          barcode: p.barcode || '',
          sellingPrice: Number(p.sellingPrice || 0),
          mrp: Number(p.mrp || 0),
          taxRate: Number(p.taxRate || 0),
          availableStock: stock,
          minStockLevel: min,
          rack: p.rack || '',
          rackNo: p.rackNo || '',
          position: p.position || '',
        },
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.product);
}

function getLowStockWithSuppliers(db, includeOutOfStock = true) {
  const suppliersById = new Map((db.suppliers || []).map((s) => [Number(s.id), s]));
  const spLinks = db.supplierProducts || [];
  const items = [];

  for (const p of db.products || []) {
    if (p.isActive === false) continue;
    const stock = Number(p.availableStock ?? 0);
    const min = Number(p.minStockLevel ?? 0);
    if (stock > min) continue;
    if (!includeOutOfStock && stock <= 0) continue;

    const links = spLinks.filter((sp) => Number(sp.productId) === Number(p.id));
    const suppliers = links
      .map((sp) => {
        const sup = suppliersById.get(Number(sp.supplierId));
        if (!sup || sup.isActive === false) return null;
        return {
          supplierId: sup.id,
          businessName: sup.businessName,
          supplierCost: Number(sp.supplierCost || p.purchasePrice || 0),
          isPreferred: Boolean(sp.isPreferred),
        };
      })
      .filter(Boolean);

    const targetStock = Math.max(min * 2, 10);
    const suggestedReorderQty = Math.max(targetStock - stock, 1);

    items.push({
      productId: p.id,
      name: p.name,
      nameTa: p.nameTa || '',
      sku: p.sku,
      availableStock: stock,
      minStockLevel: min,
      purchasePrice: Number(p.purchasePrice || 0),
      taxRate: Number(p.taxRate || 0),
      suggestedReorderQty,
      suppliers,
    });
  }
  return items;
}

function getIstDayStart(daysAgo = 0) {
  // Compute midnight in Asia/Kolkata (UTC+05:30) regardless of server timezone (e.g. Render UTC)
  const IST_OFFSET_MS = 5.5 * 3600 * 1000;
  const nowIstMs = Date.now() + IST_OFFSET_MS;
  const istDate = new Date(nowIstMs);
  istDate.setUTCHours(0, 0, 0, 0);
  return new Date(istDate.getTime() - daysAgo * 86400000 - IST_OFFSET_MS);
}

function computeSalesAndProfit(db, args = {}) {
  const days = Math.max(1, Number(args.days || 30));
  const now = new Date();
  const start = args.startDate
    ? new Date(`${args.startDate}T00:00:00+05:30`)
    : getIstDayStart(days - 1);

  const productsById = new Map((db.products || []).map((p) => [Number(p.id), p]));
  const sales = (db.sales || []).filter((s) => {
    if (String(s.status || '').toUpperCase() === 'CANCELLED') return false;
    const d = new Date(s.invoiceDate || s.createdAt || s.date || now);
    return d >= start && d <= now;
  });

  let revenueExclTax = 0;
  let totalGrossSales = 0;
  let cogs = 0;

  for (const s of sales) {
    totalGrossSales += Number(s.totalAmount || 0);
    const items = s.items || [];
    if (items.length > 0) {
      for (const it of items) {
        const qty = Number(it.quantity || 0);
        const lineTotal = Number(it.totalAmount ?? Number(it.unitPrice || 0) * qty);
        const lineTax = Number(it.taxAmount || 0);
        revenueExclTax += lineTotal - lineTax;
        const unitCost =
          it.costPrice != null
            ? Number(it.costPrice)
            : Number(productsById.get(Number(it.productId))?.purchasePrice || 0);
        cogs += unitCost * qty;
      }
    } else {
      revenueExclTax += Number(s.subtotal || s.totalAmount || 0) - Number(s.taxAmount || 0);
    }
  }

  const expenses = (db.expenses || [])
    .filter((e) => {
      const d = new Date(e.expenseDate || e.createdAt || now);
      return d >= start && d <= now;
    })
    .reduce((sum, e) => sum + Number(e.amount || 0), 0);

  const grossProfit = roundMoney(revenueExclTax - cogs);
  const netProfit = roundMoney(grossProfit - expenses);
  const profitPercentage = revenueExclTax > 0 ? roundMoney((grossProfit / revenueExclTax) * 100) : 0;

  return {
    days,
    invoiceCount: sales.length,
    totalGrossSales: roundMoney(totalGrossSales),
    revenueExclTax: roundMoney(revenueExclTax),
    cogs: roundMoney(cogs),
    expenses: roundMoney(expenses),
    grossProfit,
    netProfit,
    profitPercentage,
  };
}

function prepareBillProposal(db, args, actorId) {
  const requestedItems = Array.isArray(args?.items) ? args.items : [];
  const paymentMethod = String(args?.paymentMethod || 'CASH').toUpperCase();
  const resolvedItems = [];
  const stockWarnings = [];
  let subtotal = 0;
  let taxAmount = 0;

  for (const reqItem of requestedItems) {
    const qty = Math.max(1, Number(reqItem.quantity ?? reqItem.qty ?? 1));
    const itemQuery = reqItem.query || reqItem.name || reqItem.product || reqItem.productName;
    let product = null;
    if (reqItem.productId) {
      product = (db.products || []).find((p) => Number(p.id) === Number(reqItem.productId) && p.isActive !== false);
    } else if (itemQuery) {
      const matches = findProducts(db, itemQuery, false, 1);
      if (matches.length > 0) {
        product = (db.products || []).find((p) => Number(p.id) === Number(matches[0].id));
      }
    }

    if (!product) {
      stockWarnings.push(`Product not found for "${itemQuery || reqItem.productId || 'unknown item'}"`);
      continue;
    }

    const available = Number(product.availableStock ?? 0);
    if (available < qty) {
      stockWarnings.push(`Insufficient stock for ${product.name}: requested ${qty}, available ${available}`);
    }

    const unitPrice = Number(product.sellingPrice || 0);
    const taxRate = Number(product.taxRate || 0);
    const lineGross = roundMoney(unitPrice * qty);
    const lineTax = roundMoney(lineGross - lineGross / (1 + taxRate / 100));
    const lineSub = roundMoney(lineGross - lineTax);

    subtotal = roundMoney(subtotal + lineSub);
    taxAmount = roundMoney(taxAmount + lineTax);

    resolvedItems.push({
      productId: product.id,
      name: product.name,
      sku: product.sku,
      quantity: qty,
      unitPrice,
      costPrice: Number(product.purchasePrice || 0),
      taxRate,
      taxAmount: lineTax,
      totalAmount: lineGross,
      availableStock: available,
      rack: product.rack || '',
      rackNo: product.rackNo || '',
    });
  }

  const totalAmount = roundMoney(subtotal + taxAmount);
  const previewId = `bill_${crypto.randomUUID()}`;
  const idempotencyKey = `sms_bill_${crypto.randomUUID()}`;

  const proposal = {
    type: 'finalize_bill',
    previewId,
    idempotencyKey,
    actorId,
    createdAt: Date.now(),
    payload: {
      items: resolvedItems,
      customerId: args?.customerId ? Number(args.customerId) : null,
      paymentMethod,
      subtotal,
      taxAmount,
      totalAmount,
    },
  };

  if (resolvedItems.length > 0 && stockWarnings.length === 0) {
    cleanupExpiredProposals();
    pendingProposals.set(previewId, proposal);
  }

  return {
    previewId,
    idempotencyKey,
    canConfirm: resolvedItems.length > 0 && stockWarnings.length === 0,
    items: resolvedItems,
    subtotal,
    taxAmount,
    totalAmount,
    paymentMethod,
    stockWarnings,
  };
}

function preparePurchaseOrderProposals(db, args, actorId) {
  const lowStock = getLowStockWithSuppliers(db, true);
  const filterIds = Array.isArray(args?.productIds) ? new Set(args.productIds.map(Number)) : null;

  const bySupplier = new Map();
  const unassignedProducts = [];

  for (const item of lowStock) {
    if (filterIds && !filterIds.has(Number(item.productId))) continue;
    const preferred = item.suppliers.find((s) => s.isPreferred) || item.suppliers[0];
    if (!preferred) {
      unassignedProducts.push({ productId: item.productId, name: item.name, availableStock: item.availableStock });
      continue;
    }

    if (!bySupplier.has(preferred.supplierId)) {
      bySupplier.set(preferred.supplierId, {
        supplierId: preferred.supplierId,
        supplierName: preferred.businessName,
        items: [],
        subtotal: 0,
        taxAmount: 0,
        totalAmount: 0,
      });
    }

    const group = bySupplier.get(preferred.supplierId);
    const unitCost = Number(preferred.supplierCost || item.purchasePrice || 0);
    const qty = item.suggestedReorderQty;
    const lineSub = roundMoney(unitCost * qty);
    const lineTax = roundMoney((lineSub * Number(item.taxRate || 0)) / 100);

    group.items.push({
      productId: item.productId,
      name: item.name,
      sku: item.sku,
      orderedQty: qty,
      unitCost,
      taxRate: item.taxRate,
      taxAmount: lineTax,
      totalAmount: roundMoney(lineSub + lineTax),
    });
    group.subtotal = roundMoney(group.subtotal + lineSub);
    group.taxAmount = roundMoney(group.taxAmount + lineTax);
    group.totalAmount = roundMoney(group.totalAmount + lineSub + lineTax);
  }

  const proposedOrders = Array.from(bySupplier.values());
  const previewId = `po_${crypto.randomUUID()}`;
  const idempotencyKey = `sms_po_${crypto.randomUUID()}`;

  if (proposedOrders.length > 0) {
    cleanupExpiredProposals();
    pendingProposals.set(previewId, {
      type: 'create_purchase_orders',
      previewId,
      idempotencyKey,
      actorId,
      createdAt: Date.now(),
      payload: { proposedOrders },
    });
  }

  return {
    previewId,
    idempotencyKey,
    canConfirm: proposedOrders.length > 0,
    proposedOrders,
    unassignedProducts,
  };
}

function getSupplierPipelineSummary(db, args = {}) {
  const suppliers = (db.suppliers || []).filter((s) => s.isActive !== false);
  const suppliersById = new Map(suppliers.map((s) => [Number(s.id), s.businessName]));
  const counts = {
    TO_ORDER: 0,
    DELIVERY_IN_PROGRESS: 0,
    RECEIVED: 0,
    VERIFIED: 0,
  };

  const pos = (db.purchaseOrders || []).map((po) => {
    const ts = String(po.trackingStatus || 'TO_ORDER').toUpperCase();
    if (counts[ts] !== undefined) counts[ts] += 1;
    else counts.TO_ORDER += 1;
    return {
      id: po.id,
      poNumber: po.poNumber,
      supplierName: suppliersById.get(Number(po.supplierId)) || `Supplier #${po.supplierId}`,
      trackingStatus: ts,
      status: po.status,
      totalAmount: Number(po.totalAmount || 0),
      itemCount: Array.isArray(po.items) ? po.items.length : 0,
    };
  });

  const filter = args?.trackingStatus ? String(args.trackingStatus).toUpperCase() : null;
  const filteredOrders = filter ? pos.filter((p) => p.trackingStatus === filter) : pos;

  return {
    supplierCount: suppliers.length,
    totalPOs: pos.length,
    counts,
    filteredStatus: filter,
    orders: filteredOrders.slice(0, 15),
  };
}

function buildErpSnapshot(db) {
  const pipeline = getSupplierPipelineSummary(db);
  const lowStockCount = (db.products || []).filter(
    (p) => p.isActive !== false && Number(p.availableStock ?? 0) <= Number(p.minStockLevel ?? 0)
  ).length;
  const expAlerts = getExpiryAlerts(db, { days: Number(db.settings?.expiryAlertDays || 30) });
  const todayStats = computeSalesAndProfit(db, { days: 1 });
  const pendingOrdersCount = (db.onlineOrders || []).filter(
    (o) => !['DELIVERED', 'CANCELLED'].includes(String(o.status || '').toUpperCase())
  ).length;
  const unreadNotifications = (db.notifications || []).filter((n) => !n.isRead).length;
  return {
    activeProducts: (db.products || []).filter((p) => p.isActive !== false).length,
    lowStockCount,
    expiredCount: expAlerts.expiredCount,
    expiringSoonCount: expAlerts.expiringSoonCount,
    expiryAlertCount: expAlerts.expiredCount + expAlerts.expiringSoonCount,
    todaySales: todayStats.totalGrossSales,
    todayInvoices: todayStats.invoiceCount,
    todayProfit: todayStats.netProfit,
    supplierCount: pipeline.supplierCount,
    poCounts: pipeline.counts,
    onlineOrderCount: (db.onlineOrders || []).length,
    pendingOrdersCount,
    unreadNotifications,
  };
}

function lookupCustomerCredit(db, query) {
  const q = String(query || '').trim().toLowerCase();
  const ledgerByCustomer = new Map();
  for (const entry of db.customerLedger || []) {
    const cid = Number(entry.customerId);
    const list = ledgerByCustomer.get(cid) || [];
    list.push(entry);
    ledgerByCustomer.set(cid, list);
  }

  return (db.customers || [])
    .filter((c) => c.isActive !== false)
    .filter((c) => {
      const name = String(c.fullName || '').toLowerCase();
      const phone = String(c.phone || '').toLowerCase();
      const code = String(c.customerCode || '').toLowerCase();
      return !q || name.includes(q) || phone.includes(q) || code.includes(q);
    })
    .slice(0, 10)
    .map((c) => {
      const entries = ledgerByCustomer.get(Number(c.id)) || [];
      const balance =
        entries.length > 0
          ? Number(entries[entries.length - 1].balanceAfter || 0)
          : roundMoney(
              entries.reduce((s, e) => s + Number(e.debit || 0) - Number(e.credit || 0), 0)
            );
      return {
        id: c.id,
        customerCode: c.customerCode || '',
        fullName: c.fullName,
        phone: c.phone || '',
        creditLimit: Number(c.creditLimit || 0),
        creditBalance: roundMoney(balance),
      };
    });
}

function prepareStockAdjustmentProposal(db, args, actorId) {
  let product = null;
  if (args?.productId) {
    product = (db.products || []).find((p) => Number(p.id) === Number(args.productId) && p.isActive !== false);
  } else if (args?.query) {
    const matches = findProducts(db, args.query, false, 1);
    if (matches.length > 0) {
      product = (db.products || []).find((p) => Number(p.id) === Number(matches[0].id));
    }
  }

  if (!product) {
    return { canConfirm: false, error: `Product not found for "${args?.query || args?.productId}".` };
  }

  const adjType = String(args?.type || 'STOCK_IN').toUpperCase();
  const qty = Math.max(0.001, Number(args?.quantity || 0));
  const currentStock = Number(product.availableStock ?? 0);
  const delta = adjType === 'STOCK_IN' ? qty : -qty;
  const newStock = roundMoney(currentStock + delta);

  if (newStock < 0) {
    return {
      canConfirm: false,
      error: `Cannot reduce ${product.name} by ${qty}; only ${currentStock} in stock.`,
    };
  }

  const previewId = `stk_${crypto.randomUUID()}`;
  const idempotencyKey = `sms_stk_${crypto.randomUUID()}`;
  cleanupExpiredProposals();
  pendingProposals.set(previewId, {
    type: 'adjust_inventory_stock',
    previewId,
    idempotencyKey,
    actorId,
    createdAt: Date.now(),
    payload: {
      productId: product.id,
      productName: product.name,
      type: adjType,
      quantity: qty,
      delta,
      previousStock: currentStock,
      newStock,
      reason: String(args?.reason || `SMS ${adjType}`),
    },
  });

  return {
    previewId,
    idempotencyKey,
    canConfirm: true,
    productId: product.id,
    productName: product.name,
    type: adjType,
    quantity: qty,
    previousStock: currentStock,
    newStock,
  };
}

function prepareOrderStatusProposal(db, args, actorId) {
  const orderNumber = String(args?.orderNumber || '').trim().toUpperCase();
  const targetStatus = String(args?.status || '').trim().toUpperCase();
  const allowed = ['CONFIRMED', 'PREPARING', 'READY_FOR_PICKUP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'];

  const order = (db.onlineOrders || []).find(
    (o) => String(o.orderNumber || '').toUpperCase() === orderNumber || Number(o.id) === Number(args?.orderId)
  );
  if (!order) {
    return { canConfirm: false, error: `Online order "${orderNumber || args?.orderId}" not found.` };
  }
  if (!allowed.includes(targetStatus)) {
    return { canConfirm: false, error: `Invalid target status "${targetStatus}".` };
  }

  const previewId = `ord_${crypto.randomUUID()}`;
  const idempotencyKey = `sms_ord_${crypto.randomUUID()}`;
  cleanupExpiredProposals();
  pendingProposals.set(previewId, {
    type: 'update_online_order_status',
    previewId,
    idempotencyKey,
    actorId,
    createdAt: Date.now(),
    payload: {
      orderId: order.id,
      orderNumber: order.orderNumber,
      previousStatus: order.status,
      newStatus: targetStatus,
    },
  });

  return {
    previewId,
    idempotencyKey,
    canConfirm: true,
    orderId: order.id,
    orderNumber: order.orderNumber,
    previousStatus: order.status,
    newStatus: targetStatus,
  };
}

function getExpensesSummary(db, args = {}) {
  const categoryFilter = args.category ? String(args.category).toUpperCase() : null;
  const limit = Math.min(Math.max(Number(args.limit || 15), 1), 50);
  const rows = (db.expenses || [])
    .filter((e) => !categoryFilter || String(e.category || '').toUpperCase() === categoryFilter)
    .sort((a, b) => new Date(b.expenseDate || b.createdAt || 0) - new Date(a.expenseDate || a.createdAt || 0));
  const byCategory = {};
  let totalAmount = 0;
  for (const e of rows) {
    const amt = Number(e.amount || 0);
    const cat = String(e.category || 'OTHER').toUpperCase();
    totalAmount += amt;
    byCategory[cat] = roundMoney((byCategory[cat] || 0) + amt);
  }
  return {
    totalAmount: roundMoney(totalAmount),
    count: rows.length,
    byCategory,
    items: rows.slice(0, limit),
  };
}

function prepareExpenseProposal(args, profileId) {
  const title = String(args.title || '').trim();
  const amount = roundMoney(args.amount || 0);
  const category = String(args.category || 'OTHER').toUpperCase();
  if (!title || amount <= 0) {
    return { canConfirm: false, error: 'Expense title and positive amount are required.' };
  }
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = { title, amount, category, notes: String(args.notes || '') };
  pendingProposals.set(previewId, {
    type: 'record_expense',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function preparePoTrackingProposal(db, args, profileId) {
  const poRef = String(args.poNumber || '').trim().toLowerCase();
  const trackingStatus = String(args.trackingStatus || '').toUpperCase();
  const po = (db.purchaseOrders || []).find(
    (p) => String(p.poNumber || '').toLowerCase() === poRef || String(p.supplierName || '').toLowerCase().includes(poRef)
  );
  if (!po) return { canConfirm: false, error: `Purchase Order "${args.poNumber}" not found.` };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    poId: po.id,
    poNumber: po.poNumber,
    previousStatus: po.trackingStatus || 'TO_ORDER',
    newStatus: trackingStatus || 'RECEIVED',
  };
  pendingProposals.set(previewId, {
    type: 'update_purchase_order_tracking',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareDeletePoProposal(db, args, profileId) {
  const poRef = String(args.poNumber || '').trim().toLowerCase();
  const po = (db.purchaseOrders || []).find((p) => String(p.poNumber || '').toLowerCase() === poRef);
  if (!po) return { canConfirm: false, error: `Purchase Order "${args.poNumber}" not found.` };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = { poId: po.id, poNumber: po.poNumber, totalAmount: Number(po.totalAmount || 0) };
  pendingProposals.set(previewId, {
    type: 'delete_purchase_order',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareSupplierPaymentProposal(db, args, profileId) {
  const q = String(args.supplierName || '').trim().toLowerCase();
  const amount = roundMoney(args.amount || 0);
  const sup = (db.suppliers || []).find(
    (s) =>
      String(s.businessName || s.name || '').toLowerCase().includes(q) ||
      String(s.supplierCode || '').toLowerCase() === q
  );
  if (!sup) return { canConfirm: false, error: `Supplier "${args.supplierName}" not found.` };
  if (amount <= 0) return { canConfirm: false, error: 'Payment amount must be greater than zero.' };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    supplierId: sup.id,
    supplierName: sup.businessName || sup.name,
    amount,
    paymentMode: String(args.paymentMode || 'BANK_TRANSFER').toUpperCase(),
  };
  pendingProposals.set(previewId, {
    type: 'record_supplier_payment',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareCreateProductProposal(args, profileId) {
  const name = String(args.name || '').trim();
  const sellingPrice = roundMoney(args.sellingPrice || 0);
  if (!name || sellingPrice <= 0) return { canConfirm: false, error: 'Product name and sellingPrice are required.' };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    name,
    sellingPrice,
    costPrice: roundMoney(args.costPrice || sellingPrice * 0.8),
    mrp: roundMoney(args.mrp || sellingPrice),
    availableStock: Number(args.availableStock || 0),
    unit: String(args.unit || 'pcs'),
    rack: String(args.rack || ''),
  };
  pendingProposals.set(previewId, {
    type: 'create_product',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareUpdateProductProposal(db, args, profileId) {
  const matches = findProducts(db, args.query, false, 1);
  if (!matches.length) return { canConfirm: false, error: `Product "${args.query}" not found.` };
  const prod = matches[0];
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    productId: prod.id,
    productName: prod.name,
    sellingPrice: args.sellingPrice !== undefined ? roundMoney(args.sellingPrice) : undefined,
    mrp: args.mrp !== undefined ? roundMoney(args.mrp) : undefined,
    minStockLevel: args.minStockLevel !== undefined ? Number(args.minStockLevel) : undefined,
    rack: args.rack !== undefined ? String(args.rack) : undefined,
  };
  pendingProposals.set(previewId, {
    type: 'update_product_details',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function getExpiryAlerts(db, args = {}) {
  const days = Math.max(1, Number(args.days || db.settings?.expiryAlertDays || 30));
  const now = new Date();
  const cutoff = new Date(now.getTime() + days * 86400000);
  const productsById = new Map((db.products || []).map((p) => [Number(p.id), p]));
  const items = [];
  let expiredCount = 0;
  let expiringSoonCount = 0;
  const expiredProductIds = new Set();
  const expiringProductIds = new Set();

  // Primary source: product_batches (matches ExpiryPage & expiryService.js)
  const sortedBatches = [...(db.batches || [])]
    .filter((b) => b.expiryDate && Number(b.availableQty || 0) > 0 && String(b.status || '').toUpperCase() !== 'DISCARDED')
    .sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));

  for (const b of sortedBatches) {
    const prod = productsById.get(Number(b.productId));
    if (prod && prod.isActive === false) continue;
    const exp = new Date(b.expiryDate);
    if (Number.isNaN(exp.getTime())) continue;
    const daysLeft = Math.ceil((exp.getTime() - now.getTime()) / 86400000);
    const qty = Number(b.availableQty || 0);

    if (exp <= now) {
      expiredCount += 1;
      expiredProductIds.add(Number(b.productId));
      items.push({
        id: b.id,
        productId: b.productId,
        batchNumber: b.batchNumber || `B-${b.id}`,
        name: prod?.name || `Product #${b.productId}`,
        expiryDate: b.expiryDate,
        daysLeft,
        availableQty: qty,
        availableStock: qty,
        status: 'EXPIRED',
      });
    } else if (exp <= cutoff) {
      expiringSoonCount += 1;
      expiringProductIds.add(Number(b.productId));
      items.push({
        id: b.id,
        productId: b.productId,
        batchNumber: b.batchNumber || `B-${b.id}`,
        name: prod?.name || `Product #${b.productId}`,
        expiryDate: b.expiryDate,
        daysLeft,
        availableQty: qty,
        availableStock: qty,
        status: 'EXPIRING_SOON',
      });
    }
  }

  return {
    days,
    expiredCount,
    expiringSoonCount,
    expiredProductCount: expiredProductIds.size,
    expiringSoonProductCount: expiringProductIds.size,
    totalAlertCount: expiredCount + expiringSoonCount,
    items: items.slice(0, 30),
    allItems: items,
  };
}

function prepareCustomerCreditPaymentProposal(db, args, profileId) {
  const matches = lookupCustomerCredit(db, args.query);
  if (!matches.length) return { canConfirm: false, error: `Customer "${args.query}" not found.` };
  const cust = matches[0];
  const amount = roundMoney(args.amount || 0);
  if (amount <= 0) return { canConfirm: false, error: 'Payment amount must be greater than zero.' };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    customerId: cust.id,
    fullName: cust.fullName,
    amount,
    previousBalance: cust.creditBalance,
    newBalance: roundMoney(Math.max(0, cust.creditBalance - amount)),
  };
  pendingProposals.set(previewId, {
    type: 'record_customer_credit_payment',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareLoyaltyProposal(db, args, profileId) {
  const matches = lookupCustomerCredit(db, args.query);
  if (!matches.length) return { canConfirm: false, error: `Customer "${args.query}" not found.` };
  const cust = matches[0];
  const points = Math.trunc(Number(args.points || 0));
  if (!points) return { canConfirm: false, error: 'Non-zero points delta is required.' };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = {
    customerId: cust.id,
    fullName: cust.fullName,
    points,
    reason: String(args.reason || 'SMS Loyalty Adjustment'),
  };
  pendingProposals.set(previewId, {
    type: 'adjust_customer_loyalty_points',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function prepareCreateCustomerProposal(args, profileId) {
  const fullName = String(args.fullName || '').trim();
  const phone = String(args.phone || '').trim();
  if (!fullName || !phone) return { canConfirm: false, error: 'Customer fullName and phone are required.' };
  const previewId = crypto.randomUUID();
  const idempotencyKey = crypto.randomUUID();
  const payload = { fullName, phone, creditLimit: roundMoney(args.creditLimit || 0) };
  pendingProposals.set(previewId, {
    type: 'create_customer',
    userId: profileId,
    idempotencyKey,
    createdAt: Date.now(),
    payload,
  });
  return { previewId, idempotencyKey, canConfirm: true, ...payload };
}

function getSalesInvoices(db, args = {}) {
  const q = String(args.query || '').trim().toLowerCase();
  const limit = Math.min(Math.max(Number(args.limit || 10), 1), 30);
  const customersById = new Map((db.customers || []).map((c) => [Number(c.id), c.fullName]));
  const rows = (db.sales || [])
    .map((s) => ({
      ...s,
      customerName: s.customerName || customersById.get(Number(s.customerId)) || 'Walk-in Customer',
    }))
    .filter((s) => {
      if (!q) return true;
      return (
        String(s.invoiceNumber || '').toLowerCase().includes(q) ||
        String(s.customerName || '').toLowerCase().includes(q) ||
        String(s.paymentMethod || '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => new Date(b.invoiceDate || b.saleDate || b.createdAt || 0) - new Date(a.invoiceDate || a.saleDate || a.createdAt || 0))
    .slice(0, limit);
  const totalAmount = roundMoney(rows.reduce((sum, s) => sum + Number(s.grandTotal || s.totalAmount || 0), 0));
  return { count: rows.length, totalAmount, items: rows };
}

function getNotificationsList(db, args = {}) {
  const unreadOnly = Boolean(args.unreadOnly);
  const all = db.notifications || [];
  const items = all.filter((n) => !unreadOnly || !n.isRead).slice(0, 20);
  const unreadCount = all.filter((n) => !n.isRead).length;
  return { unreadCount, items };
}

function getStoreSettingsInfo(db) {
  const s = db.settings || {};
  return {
    storeName: s.storeName || 'Sree Murugan Stores',
    gstin: s.gstin || '',
    invoicePrefix: s.invoicePrefix || 'INV',
    lowStockThreshold: Number(s.lowStockDefault || s.lowStockThreshold || 10),
    expiryAlertDays: Number(s.expiryAlertDays || 30),
  };
}

function executeReadTool(db, profile, toolCall) {
  const toolName = toolCall.tool;
  const args = toolCall.args || {};
  const requiredPerm = TOOL_PERMISSIONS[toolName];

  if (!hasPerm(profile, requiredPerm)) {
    return {
      tool: toolName,
      ok: false,
      error: `Permission denied: requires '${requiredPerm}'.`,
    };
  }

  switch (toolName) {
    case 'navigate_erp': {
      let route = args.route || '/dashboard';
      const qStr = args.query ? String(args.query).replace(/^\?/, '') : '';
      if (qStr && !route.includes('?')) {
        route = `${route}?${qStr}`;
      }
      return {
        tool: toolName,
        ok: true,
        data: { route, label: args.label || 'Page' },
      };
    }
    case 'search_products':
      return {
        tool: toolName,
        ok: true,
        data: { items: findProducts(db, args.query, Boolean(args.lowStockOnly), Number(args.limit || 10)) },
      };
    case 'get_low_stock_products': {
      const items = getLowStockWithSuppliers(db, args.includeOutOfStock !== false);
      return { tool: toolName, ok: true, data: { count: items.length, items } };
    }
    case 'get_sales_and_profit_analytics':
      return { tool: toolName, ok: true, data: computeSalesAndProfit(db, args) };
    case 'get_pending_online_orders': {
      const statusFilter = args.status ? String(args.status).toUpperCase() : null;
      const orders = (db.onlineOrders || [])
        .filter((o) =>
          statusFilter
            ? o.status === statusFilter
            : !['DELIVERED', 'CANCELLED'].includes(String(o.status || '').toUpperCase())
        )
        .slice(0, Number(args.limit || 20));
      return { tool: toolName, ok: true, data: { count: orders.length, orders } };
    }
    case 'prepare_bill':
      return { tool: toolName, ok: true, data: prepareBillProposal(db, args, profile.id), requiresConfirmation: true };
    case 'prepare_purchase_orders':
      return { tool: toolName, ok: true, data: preparePurchaseOrderProposals(db, args, profile.id), requiresConfirmation: true };
    case 'adjust_inventory_stock': {
      const prop = prepareStockAdjustmentProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'update_online_order_status': {
      const prop = prepareOrderStatusProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'get_customer_credit':
      return { tool: toolName, ok: true, data: { items: lookupCustomerCredit(db, args.query) } };
    case 'get_supplier_pipeline_summary':
      return { tool: toolName, ok: true, data: getSupplierPipelineSummary(db, args) };
    case 'get_expenses_summary':
      return { tool: toolName, ok: true, data: getExpensesSummary(db, args) };
    case 'record_expense': {
      const prop = prepareExpenseProposal(args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'update_purchase_order_tracking': {
      const prop = preparePoTrackingProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'delete_purchase_order': {
      const prop = prepareDeletePoProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'record_supplier_payment': {
      const prop = prepareSupplierPaymentProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'create_product': {
      const prop = prepareCreateProductProposal(args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'update_product_details': {
      const prop = prepareUpdateProductProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'get_expiry_alerts':
      return { tool: toolName, ok: true, data: getExpiryAlerts(db, args) };
    case 'record_customer_credit_payment': {
      const prop = prepareCustomerCreditPaymentProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'adjust_customer_loyalty_points': {
      const prop = prepareLoyaltyProposal(db, args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'create_customer': {
      const prop = prepareCreateCustomerProposal(args, profile.id);
      if (!prop.canConfirm) return { tool: toolName, ok: false, error: prop.error };
      return { tool: toolName, ok: true, data: prop, requiresConfirmation: true };
    }
    case 'get_sales_invoices':
      return { tool: toolName, ok: true, data: getSalesInvoices(db, args) };
    case 'get_notifications':
      return { tool: toolName, ok: true, data: getNotificationsList(db, args) };
    case 'get_store_settings':
      return { tool: toolName, ok: true, data: getStoreSettingsInfo(db) };
    case 'get_dashboard_overview': {
      const todayStats = computeSalesAndProfit(db, { days: 1 });
      const lowItems = getLowStockWithSuppliers(db, true);
      const expiryDays = Number(db.settings?.expiryAlertDays || 30);
      const expAlerts = getExpiryAlerts(db, { days: expiryDays });
      const pendingOrders = (db.onlineOrders || []).filter(
        (o) => !['DELIVERED', 'CANCELLED'].includes(String(o.status || '').toUpperCase())
      ).length;
      const unreadNotifications = (db.notifications || []).filter((n) => !n.isRead).length;
      return {
        tool: toolName,
        ok: true,
        data: {
          todaySales: todayStats.totalGrossSales,
          todayInvoices: todayStats.invoiceCount,
          todayProfit: todayStats.netProfit,
          lowStockCount: lowItems.length,
          expiredCount: expAlerts.expiredCount,
          expiringSoonCount: expAlerts.expiringSoonCount,
          expiryAlertCount: expAlerts.expiredCount + expAlerts.expiringSoonCount,
          expiryDays,
          pendingOrdersCount: pendingOrders,
          unreadNotifications,
        },
      };
    }
    case 'get_quotations': {
      const q = String(args.query || '').trim().toLowerCase();
      const limit = Math.min(Math.max(Number(args.limit || 10), 1), 30);
      const items = (db.quotations || [])
        .filter((qt) => !q || String(qt.quotationNumber || '').toLowerCase().includes(q) || String(qt.customerName || '').toLowerCase().includes(q))
        .slice(0, limit);
      return { tool: toolName, ok: true, data: { count: items.length, items } };
    }
    case 'create_quotation': {
      const billProp = prepareBillProposal(db, { items: args.items || [] }, profile.id);
      if (!billProp.items || billProp.items.length === 0) {
        return { tool: toolName, ok: false, error: 'No matching products found for quotation.' };
      }
      const previewId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        customerName: String(args.customerName || 'Walk-in Customer'),
        items: billProp.items,
        totalAmount: billProp.totalAmount,
      };
      pendingProposals.set(previewId, {
        type: 'create_quotation',
        userId: profile.id,
        idempotencyKey,
        createdAt: Date.now(),
        payload,
      });
      return { tool: toolName, ok: true, data: { previewId, idempotencyKey, canConfirm: true, ...payload }, requiresConfirmation: true };
    }
    case 'create_supplier': {
      const businessName = String(args.businessName || '').trim();
      const phone = String(args.phone || '').trim();
      if (!businessName || !phone) return { tool: toolName, ok: false, error: 'Supplier businessName and phone are required.' };
      const previewId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const payload = {
        businessName,
        phone,
        contactPerson: String(args.contactPerson || businessName),
        city: String(args.city || ''),
      };
      pendingProposals.set(previewId, {
        type: 'create_supplier',
        userId: profile.id,
        idempotencyKey,
        createdAt: Date.now(),
        payload,
      });
      return { tool: toolName, ok: true, data: { previewId, idempotencyKey, canConfirm: true, ...payload }, requiresConfirmation: true };
    }
    case 'clear_verified_purchase_orders': {
      const count = (db.purchaseOrders || []).filter(
        (po) => po.status !== 'CANCELLED' && po.status !== 'DELETED' && po.trackingStatus === 'VERIFIED'
      ).length;
      if (count === 0) return { tool: toolName, ok: false, error: 'No Verified POs on the Kanban board to clear.' };
      const previewId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const payload = { verifiedCount: count };
      pendingProposals.set(previewId, {
        type: 'clear_verified_purchase_orders',
        userId: profile.id,
        idempotencyKey,
        createdAt: Date.now(),
        payload,
      });
      return { tool: toolName, ok: true, data: { previewId, idempotencyKey, canConfirm: true, ...payload }, requiresConfirmation: true };
    }
    case 'get_categories_and_brands':
      return {
        tool: toolName,
        ok: true,
        data: {
          categories: db.categories || [],
          brands: db.brands || [],
          units: db.units || [],
        },
      };
    case 'create_category': {
      const name = String(args.name || '').trim();
      if (!name) return { tool: toolName, ok: false, error: 'Category name is required.' };
      const previewId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const payload = { name };
      pendingProposals.set(previewId, {
        type: 'create_category',
        userId: profile.id,
        idempotencyKey,
        createdAt: Date.now(),
        payload,
      });
      return { tool: toolName, ok: true, data: { previewId, idempotencyKey, canConfirm: true, ...payload }, requiresConfirmation: true };
    }
    case 'get_employees_summary': {
      const today = new Date().toISOString().slice(0, 10);
      const emps = db.employees || [];
      const todayAtt = (db.employeeAttendance || []).filter((a) => String(a.date || '').startsWith(today));
      return {
        tool: toolName,
        ok: true,
        data: { employeeCount: emps.length, employees: emps.slice(0, 20), todayAttendanceCount: todayAtt.length },
      };
    }
    case 'mark_employee_attendance': {
      const q = String(args.employeeName || '').trim().toLowerCase();
      const status = String(args.status || 'PRESENT').toUpperCase();
      const emp = (db.employees || []).find(
        (e) => String(e.fullName || '').toLowerCase().includes(q) || String(e.employeeCode || '').toLowerCase() === q
      );
      if (!emp) return { tool: toolName, ok: false, error: `Employee "${args.employeeName}" not found.` };
      const previewId = crypto.randomUUID();
      const idempotencyKey = crypto.randomUUID();
      const payload = { employeeId: emp.id, fullName: emp.fullName, date: new Date().toISOString().slice(0, 10), status };
      pendingProposals.set(previewId, {
        type: 'mark_employee_attendance',
        userId: profile.id,
        idempotencyKey,
        createdAt: Date.now(),
        payload,
      });
      return { tool: toolName, ok: true, data: { previewId, idempotencyKey, canConfirm: true, ...payload }, requiresConfirmation: true };
    }
    case 'set_ui_theme':
      return { tool: toolName, ok: true, data: { theme: String(args.theme || 'toggle').toLowerCase() } };
    case 'set_ui_language': {
      const rawLang = String(args.language || args.lang || 'en').trim().toLowerCase();
      const normLang = rawLang.startsWith('ta') || rawLang.includes('தமிழ்') ? 'ta' : 'en';
      return { tool: toolName, ok: true, data: { language: normLang } };
    }
    case 'get_profit_improvement_insights': {
      const days = Math.max(1, Number(args.days || 30));
      const salesStats = computeSalesAndProfit(db, { days });
      const expStats = getExpensesSummary(db, { limit: 50 });
      const lowItems = getLowStockWithSuppliers(db, true);
      const expAlerts = getExpiryAlerts(db, { days: 30 });
      const topExpCat = Object.entries(expStats.byCategory || {}).sort((a, b) => b[1] - a[1])[0];
      const recommendations = [];
      if (salesStats.profitPercentage < 18) {
        recommendations.push(`Gross margin is ${salesStats.profitPercentage}%. Review high-volume staples vs. higher-margin snacks/personal care combos to lift margin above 20%.`);
      } else {
        recommendations.push(`Healthy ${salesStats.profitPercentage}% gross margin over ${days}d (Gross Profit ₹${salesStats.grossProfit}). Bundle top sellers with high-margin items to raise average bill value.`);
      }
      if (topExpCat) {
        recommendations.push(`Highest operating expense is ${topExpCat[0]} (₹${topExpCat[1]} of ₹${expStats.totalAmount} total). Audit this category to boost Net Profit (currently ₹${salesStats.netProfit}).`);
      }
      if (lowItems.length > 0) {
        const names = lowItems.slice(0, 3).map((p) => p.name).join(', ');
        recommendations.push(`Restock ${lowItems.length} low-stock item(s) (${names}) via Supplier POs to stop losing daily walk-in sales.`);
      }
      if (expAlerts.expiringSoonCount > 0 || expAlerts.expiredCount > 0) {
        recommendations.push(`${expAlerts.expiringSoonCount} batch(es) expiring within 30 days & ${expAlerts.expiredCount} expired. Run a 10–15% clearance promo on near-expiry stock to recover cost.`);
      }
      return {
        tool: toolName,
        ok: true,
        data: {
          days,
          totalGrossSales: salesStats.totalGrossSales,
          grossProfit: salesStats.grossProfit,
          marginPct: salesStats.profitPercentage,
          netProfit: salesStats.netProfit,
          totalExpenses: expStats.totalAmount,
          topExpenseCategory: topExpCat ? `${topExpCat[0]} (₹${topExpCat[1]})` : 'None',
          lowStockCount: lowItems.length,
          expiryRiskCount: expAlerts.expiringSoonCount + expAlerts.expiredCount,
          recommendations,
        },
      };
    }
    default:
      return { tool: toolName, ok: false, error: `Tool '${toolName}' is not executable in read phase.` };
  }
}

async function handleSmsChat(req, res, { supabase, db, profile, syncChangesToSupabase }) {
  const message = String(req.body?.message || '').trim();
  const history = Array.isArray(req.body?.history) ? req.body.history : [];
  if (!message) {
    return res.status(400).json({ success: false, message: 'Message is required.' });
  }

  let plan;
  try {
    const aiResp = await callAiService('/agent/chat', {
      method: 'POST',
      body: {
        message,
        permissions: profile.permissions || [],
        history,
        erp_snapshot: buildErpSnapshot(db),
      },
      timeoutMs: 45000,
    });
    plan = aiResp?.data;
    if (!plan) {
      return res.status(502).json({ success: false, message: 'AI service returned an empty plan.' });
    }
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: `SMS AI service (port 8000 / local LLM) is unavailable: ${err?.message || 'offline'}. Run "npm run dev" from the project root and wait a few seconds for the local model to finish loading.`,
    });
  }

  const executedTools = [];
  const actionTimeline = [];
  let navigateTo = null;
  let pendingConfirmation = null;

  for (const tc of plan.tool_calls || []) {
    if (tc.tool === 'start_or_get_picking_session') {
      if (!hasPerm(profile, 'pos.access')) {
        executedTools.push({ tool: tc.tool, ok: false, error: "Permission denied: requires 'pos.access'." });
        actionTimeline.push({ type: 'error', label: "Permission denied: 'pos.access' required" });
      } else {
        const pickRes = await createOrGetPickingSession({
          supabase,
          db,
          profile,
          params: tc.args || {},
          syncChangesToSupabase,
        });
        executedTools.push(
          pickRes.ok
            ? { tool: tc.tool, ok: true, data: pickRes.session }
            : { tool: tc.tool, ok: false, error: pickRes.message }
        );
        actionTimeline.push({
          type: pickRes.ok ? 'picking' : 'error',
          label: pickRes.ok
            ? `Loaded picking session ${pickRes.session.referenceNumber} (${pickRes.session.totalCount} items)`
            : pickRes.message,
        });
      }
      continue;
    }
    const result = executeReadTool(db, profile, tc);
    executedTools.push(result);
    if (result.ok && result.tool === 'navigate_erp') {
      navigateTo = result.data.route;
      actionTimeline.push({
        type: 'navigate',
        route: result.data.route,
        label: `Navigated to ${result.data.label || result.data.route}`,
      });
    } else if (result.ok && result.tool === 'search_products') {
      actionTimeline.push({
        type: 'query',
        label: `Searched products (${result.data?.items?.length || 0} found)`,
      });
    } else if (result.ok && result.tool === 'get_sales_and_profit_analytics') {
      actionTimeline.push({
        type: 'query',
        label: `Calculated ${result.data?.days || 30}-day sales & profit (${result.data?.invoiceCount || 0} invoices)`,
      });
    } else if (result.ok && result.tool === 'get_low_stock_products') {
      actionTimeline.push({
        type: 'query',
        label: `Checked low-stock products (${result.data?.count || 0} items)`,
      });
    } else if (result.ok && result.tool === 'prepare_bill') {
      actionTimeline.push({
        type: result.data?.canConfirm ? 'confirm' : 'error',
        label: result.data?.canConfirm
          ? `Prepared bill for ${result.data.items.length} item(s) — awaiting confirmation`
          : `Bill check failed: ${(result.data?.stockWarnings || []).join('; ') || 'No matching items'}`,
      });
    } else if (result.ok && result.tool === 'prepare_purchase_orders') {
      actionTimeline.push({
        type: result.data?.canConfirm ? 'confirm' : 'error',
        label: result.data?.canConfirm
          ? `Prepared ${result.data.proposedOrders.length} purchase order(s) — awaiting confirmation`
          : 'No supplier-mapped low-stock items to order',
      });
    } else if (result.ok && result.tool === 'get_supplier_pipeline_summary') {
      const c = result.data.counts || {};
      actionTimeline.push({
        type: 'query',
        label: `Supplier Pipeline: ${c.TO_ORDER || 0} To Order, ${c.DELIVERY_IN_PROGRESS || 0} Delivery in Progress, ${c.RECEIVED || 0} Received, ${c.VERIFIED || 0} Verified`,
      });
    } else if (result.ok && result.tool === 'get_expenses_summary') {
      actionTimeline.push({
        type: 'query',
        label: `Loaded ${result.data?.count || 0} expense(s) totaling ₹${result.data?.totalAmount || 0}`,
      });
    } else if (result.ok && result.tool === 'get_expiry_alerts') {
      actionTimeline.push({
        type: 'query',
        label: `Checked expiry alerts (${result.data?.expiredCount || 0} expired, ${result.data?.expiringSoonCount || 0} expiring soon)`,
      });
    } else if (result.ok && result.tool === 'get_sales_invoices') {
      actionTimeline.push({
        type: 'query',
        label: `Fetched ${result.data?.count || 0} sales invoice(s)`,
      });
    } else if (result.ok && result.tool === 'get_notifications') {
      actionTimeline.push({
        type: 'query',
        label: `Checked notifications (${result.data?.unreadCount || 0} unread)`,
      });
    } else if (result.ok && result.tool === 'get_store_settings') {
      actionTimeline.push({
        type: 'query',
        label: 'Read store settings from Supabase',
      });
    } else if (result.ok && result.tool === 'get_dashboard_overview') {
      actionTimeline.push({
        type: 'query',
        label: `Loaded store KPIs (Today Sales: ₹${result.data?.todaySales || 0}, Low Stock: ${result.data?.lowStockCount || 0})`,
      });
    } else if (result.ok && result.tool === 'get_quotations') {
      actionTimeline.push({
        type: 'query',
        label: `Fetched ${result.data?.count || 0} quotation(s)`,
      });
    } else if (result.ok && result.tool === 'get_categories_and_brands') {
      actionTimeline.push({
        type: 'query',
        label: `Loaded ${result.data?.categories?.length || 0} categories & ${result.data?.brands?.length || 0} brands`,
      });
    } else if (result.ok && result.tool === 'get_employees_summary') {
      actionTimeline.push({
        type: 'query',
        label: `Loaded ${result.data?.employeeCount || 0} employee(s) & ${result.data?.todayAttendanceCount || 0} attendance record(s) today`,
      });
    } else if (result.ok && result.tool === 'set_ui_theme') {
      actionTimeline.push({
        type: 'ui_theme',
        theme: result.data?.theme || 'toggle',
        label: `Switched UI theme to ${result.data?.theme || 'toggle'} mode`,
      });
    } else if (result.ok && result.tool === 'set_ui_language') {
      actionTimeline.push({
        type: 'ui_language',
        language: result.data?.language || 'en',
        label: `Switched UI language to ${result.data?.language === 'ta' ? 'Tamil (தமிழ்)' : 'English'}`,
      });
    } else if (result.ok && result.tool === 'get_profit_improvement_insights') {
      actionTimeline.push({
        type: 'query',
        label: `Analyzed ${result.data?.days || 30}d margins, expenses & stock risks`,
      });
    } else if (result.ok && result.tool === 'get_customer_credit') {
      actionTimeline.push({
        type: 'query',
        label: `Checked customer credit (${result.data?.items?.length || 0} match(es))`,
      });
    } else if (result.ok && result.tool === 'get_pending_online_orders') {
      actionTimeline.push({
        type: 'query',
        label: `Loaded ${result.data?.count || 0} pending online order(s)`,
      });
    } else if (result.ok && result.requiresConfirmation) {
      actionTimeline.push({
        type: 'confirm',
        label: `Prepared ${result.tool.replace(/_/g, ' ')} — awaiting owner confirmation`,
      });
    } else if (!result.ok) {
      actionTimeline.push({ type: 'error', label: result.error || `Failed: ${result.tool}` });
    }
    if (result.ok && result.requiresConfirmation && result.data?.canConfirm) {
      const actionMap = {
        prepare_bill: 'finalize_bill',
        prepare_purchase_orders: 'create_purchase_orders',
        adjust_inventory_stock: 'adjust_inventory_stock',
        update_online_order_status: 'update_online_order_status',
      };
      pendingConfirmation = {
        previewId: result.data.previewId,
        idempotencyKey: result.data.idempotencyKey,
        actionType: actionMap[result.tool] || result.tool,
        summary: result.data,
      };
    }
  }

function buildPdfReportFromTools(executedTools = []) {
  const okTools = executedTools.filter((t) => t.ok && t.data);
  const lowTool = okTools.find((t) => t.tool === 'get_low_stock_products');
  if (lowTool && Array.isArray(lowTool.data.items) && lowTool.data.items.length > 0) {
    const items = lowTool.data.items;
    return {
      title: 'Low-Stock Products Report',
      category: 'Inventory',
      filename: 'SMS-Low-Stock-Report.pdf',
      itemCount: items.length,
      summaryCards: [
        { label: 'Low-Stock Products', value: items.length, tone: 'warning' },
        { label: 'Out of Stock', value: items.filter((i) => Number(i.availableStock || 0) <= 0).length, tone: 'danger' },
        { label: 'Total Reorder Qty', value: items.reduce((s, i) => s + Number(i.suggestedReorderQty || 0), 0), tone: 'default' },
      ],
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Product' },
        { key: 'availableStock', label: 'Stock', align: 'right' },
        { key: 'minStockLevel', label: 'Min Level', align: 'right' },
        { key: 'suggestedReorderQty', label: 'Reorder Qty', align: 'right' },
        { key: 'preferredSupplier', label: 'Supplier' },
      ],
      rows: items.map((i) => ({
        sku: i.sku || '—',
        name: i.name,
        availableStock: i.availableStock ?? 0,
        minStockLevel: i.minStockLevel ?? 0,
        suggestedReorderQty: i.suggestedReorderQty ?? 0,
        preferredSupplier: i.suppliers?.[0]?.businessName || 'Unassigned',
      })),
    };
  }

  const expiryTool = okTools.find((t) => t.tool === 'get_expiry_alerts');
  if (expiryTool) {
    const ed = expiryTool.data;
    const all = Array.isArray(ed.allItems) ? ed.allItems : ed.items || [];
    if (all.length > 0) {
      return {
        title: `Expiry & FEFO Alerts (${ed.days} Days)`,
        category: 'Expiry & FEFO',
        filename: 'SMS-Expiry-Alerts-Report.pdf',
        itemCount: all.length,
        summaryCards: [
          { label: 'Expired Batches', value: ed.expiredCount ?? 0, tone: 'danger' },
          { label: 'Expiring Soon', value: ed.expiringSoonCount ?? 0, tone: 'warning' },
          { label: 'Total Alert Batches', value: all.length, tone: 'default' },
        ],
        columns: [
          { key: 'batchNumber', label: 'Batch #' },
          { key: 'name', label: 'Product' },
          { key: 'expiryDate', label: 'Expiry Date' },
          { key: 'daysLeft', label: 'Days Left', align: 'right' },
          { key: 'availableQty', label: 'Qty', align: 'right' },
          { key: 'status', label: 'Status' },
        ],
        rows: all.map((b) => ({
          batchNumber: b.batchNumber || `B-${b.id}`,
          name: b.name,
          expiryDate: String(b.expiryDate || '').slice(0, 10),
          daysLeft: b.daysLeft ?? '—',
          availableQty: b.availableQty ?? b.availableStock ?? 0,
          status: b.status || 'EXPIRING_SOON',
        })),
      };
    }
  }

  const prodTool = okTools.find((t) => t.tool === 'search_products');
  if (prodTool && Array.isArray(prodTool.data.items) && prodTool.data.items.length > 3) {
    const items = prodTool.data.items;
    return {
      title: 'Product Inventory Search Report',
      category: 'Catalog & Stock',
      filename: 'SMS-Product-List-Report.pdf',
      itemCount: items.length,
      summaryCards: [
        { label: 'Matching Products', value: items.length, tone: 'default' },
        { label: 'In Stock', value: items.filter((i) => Number(i.availableStock || 0) > 0).length, tone: 'success' },
      ],
      columns: [
        { key: 'sku', label: 'SKU' },
        { key: 'name', label: 'Product' },
        { key: 'sellingPrice', label: 'Price (INR)', align: 'right' },
        { key: 'availableStock', label: 'Stock', align: 'right' },
        { key: 'rack', label: 'Rack' },
      ],
      rows: items.map((p) => ({
        sku: p.sku || '—',
        name: p.name,
        sellingPrice: p.sellingPrice ?? 0,
        availableStock: p.availableStock ?? 0,
        rack: p.rack ? `${p.rack}${p.rackNo ? `-${p.rackNo}` : ''}` : '—',
      })),
    };
  }

  const supTool = okTools.find((t) => t.tool === 'get_supplier_pipeline_summary');
  if (supTool && Array.isArray(supTool.data.orders) && supTool.data.orders.length > 3) {
    const d = supTool.data;
    return {
      title: 'Supplier & Purchase Order Pipeline Report',
      category: 'Suppliers & POs',
      filename: 'SMS-Supplier-PO-Report.pdf',
      itemCount: d.orders.length,
      summaryCards: [
        { label: 'Active Suppliers', value: d.supplierCount ?? 0, tone: 'default' },
        { label: 'To Order', value: d.counts?.TO_ORDER ?? 0, tone: 'warning' },
        { label: 'In Progress', value: d.counts?.DELIVERY_IN_PROGRESS ?? 0, tone: 'default' },
        { label: 'Verified', value: d.counts?.VERIFIED ?? 0, tone: 'success' },
      ],
      columns: [
        { key: 'poNumber', label: 'PO Number' },
        { key: 'supplierName', label: 'Supplier' },
        { key: 'itemCount', label: 'Items', align: 'right' },
        { key: 'totalAmount', label: 'Amount (INR)', align: 'right' },
        { key: 'trackingStatus', label: 'Stage' },
      ],
      rows: d.orders,
    };
  }

  const invTool = okTools.find((t) => t.tool === 'get_sales_invoices');
  if (invTool && Array.isArray(invTool.data.items) && invTool.data.items.length > 3) {
    const items = invTool.data.items;
    return {
      title: 'Sales & Invoices Report',
      category: 'Billing & Sales',
      filename: 'SMS-Sales-Invoices-Report.pdf',
      itemCount: items.length,
      summaryCards: [
        { label: 'Invoices', value: items.length, tone: 'default' },
        { label: 'Total Amount', value: `Rs. ${invTool.data.totalAmount ?? 0}`, tone: 'success' },
      ],
      columns: [
        { key: 'invoiceNumber', label: 'Invoice #' },
        { key: 'customerName', label: 'Customer' },
        { key: 'paymentMethod', label: 'Payment' },
        { key: 'totalAmount', label: 'Total (INR)', align: 'right' },
        { key: 'status', label: 'Status' },
      ],
      rows: items.map((s) => ({
        invoiceNumber: s.invoiceNumber || `#${s.id}`,
        customerName: s.customerName || 'Walk-in Customer',
        paymentMethod: s.paymentMethod || 'CASH',
        totalAmount: s.grandTotal ?? s.totalAmount ?? 0,
        status: s.status || 'COMPLETED',
      })),
    };
  }

  const expTool = okTools.find((t) => t.tool === 'get_expenses_summary');
  if (expTool && Array.isArray(expTool.data.items) && expTool.data.items.length > 3) {
    const items = expTool.data.items;
    return {
      title: 'Store Expenses Report',
      category: 'Expenses',
      filename: 'SMS-Expenses-Report.pdf',
      itemCount: items.length,
      summaryCards: [
        { label: 'Expense Entries', value: items.length, tone: 'default' },
        { label: 'Total Spent', value: `Rs. ${expTool.data.totalAmount ?? 0}`, tone: 'warning' },
      ],
      columns: [
        { key: 'title', label: 'Title' },
        { key: 'category', label: 'Category' },
        { key: 'expenseDate', label: 'Date' },
        { key: 'amount', label: 'Amount (INR)', align: 'right' },
      ],
      rows: items.map((e) => ({
        title: e.title || 'Expense',
        category: e.category || 'OTHER',
        expenseDate: String(e.expenseDate || e.createdAt || '').slice(0, 10),
        amount: e.amount ?? 0,
      })),
    };
  }

  const ordTool = okTools.find((t) => t.tool === 'get_pending_online_orders');
  if (ordTool && Array.isArray(ordTool.data.items) && ordTool.data.items.length > 3) {
    const items = ordTool.data.items;
    return {
      title: 'Online Orders Report',
      category: 'Online Orders',
      filename: 'SMS-Online-Orders-Report.pdf',
      itemCount: items.length,
      summaryCards: [{ label: 'Pending Orders', value: items.length, tone: 'warning' }],
      columns: [
        { key: 'orderNumber', label: 'Order #' },
        { key: 'customerName', label: 'Customer' },
        { key: 'totalAmount', label: 'Total (INR)', align: 'right' },
        { key: 'status', label: 'Status' },
      ],
      rows: items.map((o) => ({
        orderNumber: o.orderNumber || `#${o.id}`,
        customerName: o.customerName || 'Customer',
        totalAmount: o.totalAmount ?? 0,
        status: o.status || 'PENDING',
      })),
    };
  }

  const credTool = okTools.find((t) => t.tool === 'get_customer_credit');
  if (credTool && Array.isArray(credTool.data.items) && credTool.data.items.length > 3) {
    const items = credTool.data.items;
    return {
      title: 'Customer Credit & Receivables Report',
      category: 'Credit Ledger',
      filename: 'SMS-Customer-Credit-Report.pdf',
      itemCount: items.length,
      summaryCards: [{ label: 'Customers', value: items.length, tone: 'default' }],
      columns: [
        { key: 'customerCode', label: 'Code' },
        { key: 'fullName', label: 'Customer' },
        { key: 'phone', label: 'Phone' },
        { key: 'creditBalance', label: 'Credit Due (INR)', align: 'right' },
        { key: 'creditLimit', label: 'Limit (INR)', align: 'right' },
      ],
      rows: items,
    };
  }

  const profitTool = okTools.find((t) => t.tool === 'get_profit_improvement_insights');
  if (profitTool) {
    const d = profitTool.data;
    return {
      title: `Profit Growth Plan (${d.days} Days)`,
      category: 'Analytics',
      filename: 'SMS-Profit-Growth-Plan.pdf',
      itemCount: (d.recommendations || []).length,
      summaryCards: [
        { label: 'Gross Sales', value: `Rs. ${d.totalGrossSales}`, tone: 'default' },
        { label: 'Margin %', value: `${d.marginPct}%`, tone: 'success' },
        { label: 'Net Profit', value: `Rs. ${d.netProfit}`, tone: Number(d.netProfit) >= 0 ? 'success' : 'danger' },
      ],
      sections: [
        {
          heading: 'Actionable Recommendations',
          bullets: d.recommendations || [],
        },
      ],
    };
  }

  return null;
}

  // Ground the final reply in verified DB results so the LLM never contradicts Supabase
  let finalReply = plan.reply;
  const supTool = executedTools.find((t) => t.ok && t.tool === 'get_supplier_pipeline_summary');
  const salesTool = executedTools.find((t) => t.ok && t.tool === 'get_sales_and_profit_analytics');
  const lowTool = executedTools.find((t) => t.ok && t.tool === 'get_low_stock_products');
  const prodTool = executedTools.find((t) => t.ok && t.tool === 'search_products');
  const ordTool = executedTools.find((t) => t.ok && t.tool === 'get_pending_online_orders');
  const credTool = executedTools.find((t) => t.ok && t.tool === 'get_customer_credit');
  const expTool = executedTools.find((t) => t.ok && t.tool === 'get_expenses_summary');
  const expiryTool = executedTools.find((t) => t.ok && t.tool === 'get_expiry_alerts');
  const invTool = executedTools.find((t) => t.ok && t.tool === 'get_sales_invoices');
  const notifTool = executedTools.find((t) => t.ok && t.tool === 'get_notifications');
  const setTool = executedTools.find((t) => t.ok && t.tool === 'get_store_settings');
  const dashTool = executedTools.find((t) => t.ok && t.tool === 'get_dashboard_overview');
  const quoteTool = executedTools.find((t) => t.ok && t.tool === 'get_quotations');
  const catTool = executedTools.find((t) => t.ok && t.tool === 'get_categories_and_brands');
  const empTool = executedTools.find((t) => t.ok && t.tool === 'get_employees_summary');
  const themeTool = executedTools.find((t) => t.ok && t.tool === 'set_ui_theme');
  const langTool = executedTools.find((t) => t.ok && t.tool === 'set_ui_language');
  const profitInsightTool = executedTools.find((t) => t.ok && t.tool === 'get_profit_improvement_insights');

  if (supTool) {
    const c = supTool.data.counts || {};
    const f = supTool.data.filteredStatus;
    const preview = (supTool.data.orders || [])
      .slice(0, 5)
      .map((o) => `- **${o.poNumber}** (${o.supplierName}) — ₹${o.totalAmount} · ${o.trackingStatus}`);
    if (f) {
      finalReply = `### ${f.replace(/_/g, ' ')}: **${c[f] ?? 0}** order(s)\n(Total — To Order: ${c.TO_ORDER || 0}, Delivery in Progress: ${c.DELIVERY_IN_PROGRESS || 0}, Received: ${c.RECEIVED || 0}, Verified: ${c.VERIFIED || 0})`;
    } else {
      finalReply = `### Supplier & PO Pipeline\n- **Active Suppliers:** ${supTool.data.supplierCount}\n- **To Order:** ${c.TO_ORDER || 0} · **In Progress:** ${c.DELIVERY_IN_PROGRESS || 0} · **Received:** ${c.RECEIVED || 0} · **Verified:** ${c.VERIFIED || 0}`;
    }
    if (preview.length > 0) {
      finalReply += `\n${preview.join('\n')}`;
      if ((supTool.data.orders || []).length > 5) {
        finalReply += `\n> Showing **5** of **${supTool.data.orders.length}** orders. Download the full PDF below.`;
      }
    }
  } else if (salesTool) {
    const d = salesTool.data;
    finalReply = `### Sales & Profit (${d.days}d)\n- **Gross Sales:** ₹${d.totalGrossSales} (${d.invoiceCount} invoice(s))\n- **Gross Profit:** ₹${d.grossProfit} (${d.profitPercentage}%)\n- **Net Profit:** ₹${d.netProfit}`;
  } else if (lowTool) {
    const items = lowTool.data.items || [];
    const preview = items.slice(0, 5).map((i) => `- **${i.name}** — Stock: ${i.availableStock} / Min: ${i.minStockLevel}`);
    finalReply = `### Low-Stock Products (**${lowTool.data.count}** total)` + (preview.length ? `\n${preview.join('\n')}` : '');
    if (items.length > 5) {
      finalReply += `\n> Showing **5** of **${items.length}** products. Click **Download Full Report PDF** below to view all.`;
    }
  } else if (prodTool) {
    const items = prodTool.data.items || [];
    if (items.length === 0) {
      finalReply = 'No matching active products found in inventory.';
    } else {
      const preview = items.slice(0, 5).map((p) => {
        const rackInfo = p.rack ? ` (Rack ${p.rack}${p.rackNo ? `-${p.rackNo}` : ''})` : '';
        return `- **${p.name}** — ₹${p.sellingPrice}, Stock: ${p.availableStock}${rackInfo}`;
      });
      finalReply = `### Matching Products (**${items.length}** found)\n${preview.join('\n')}`;
      if (items.length > 5) {
        finalReply += `\n> Showing **5** of **${items.length}** products. Click **Download Full Report PDF** below to view all.`;
      }
    }
  } else if (ordTool) {
    const items = ordTool.data.items || [];
    const preview = items.slice(0, 5).map((o) => `- **${o.orderNumber || `#${o.id}`}** (${o.customerName || 'Customer'}) — ₹${o.totalAmount || 0} · ${o.status}`);
    finalReply = `### Pending Online Orders (**${ordTool.data.count}**)` + (preview.length ? `\n${preview.join('\n')}` : '');
    if (items.length > 5) {
      finalReply += `\n> Showing **5** of **${items.length}** orders. Download the full PDF below.`;
    }
  } else if (credTool) {
    const items = credTool.data.items || [];
    if (items.length > 0) {
      const preview = items.slice(0, 5).map((c) => `- **${c.fullName}** — Due: ₹${c.creditBalance} / Limit: ₹${c.creditLimit}`);
      finalReply = `### Customer Credit (**${items.length}**)\n${preview.join('\n')}`;
      if (items.length > 5) {
        finalReply += `\n> Showing **5** of **${items.length}** customers. Download the full PDF below.`;
      }
    } else {
      finalReply = 'No matching customer found.';
    }
  } else if (expTool) {
    const items = expTool.data.items || [];
    const preview = items.slice(0, 5).map((e) => `- **${e.title}** (${e.category || 'OTHER'}) — ₹${e.amount}`);
    finalReply = `### Expenses (**${expTool.data.count}** entries · Total ₹${expTool.data.totalAmount})` + (preview.length ? `\n${preview.join('\n')}` : '');
    if (items.length > 5) {
      finalReply += `\n> Showing **5** of **${items.length}** expenses. Download the full PDF below.`;
    }
  } else if (expiryTool) {
    const ed = expiryTool.data;
    const all = ed.allItems || ed.items || [];
    const preview = all.slice(0, 5).map((b) => `- **${b.name}** (${b.batchNumber || `B-${b.id}`}) — ${b.status} · Qty: ${b.availableQty ?? b.availableStock ?? 0}`);
    finalReply = `### Expiry & FEFO Check (${ed.days}d)\n- EXPIRED: **${ed.expiredCount}** batch(es) (${ed.expiredProductCount ?? ed.expiredCount} product(s))\n- EXPIRING_SOON: **${ed.expiringSoonCount}** batch(es) (${ed.expiringSoonProductCount ?? ed.expiringSoonCount} product(s))` + (preview.length ? `\n${preview.join('\n')}` : '');
    if (all.length > 5) {
      finalReply += `\n> Showing **5** of **${all.length}** batches. Click **Download Full Report PDF** below to view all.`;
    }
  } else if (invTool) {
    const items = invTool.data.items || [];
    const preview = items.slice(0, 5).map((s) => `- **${s.invoiceNumber}** (${s.customerName}) — ₹${s.grandTotal ?? s.totalAmount ?? 0}`);
    finalReply = `### Sales Invoices (**${invTool.data.count}** · Total ₹${invTool.data.totalAmount})` + (preview.length ? `\n${preview.join('\n')}` : '');
    if (items.length > 5) {
      finalReply += `\n> Showing **5** of **${items.length}** invoices. Download the full PDF below.`;
    }
  } else if (notifTool) {
    finalReply = `You have **${notifTool.data.unreadCount}** unread notification(s) (${notifTool.data.items.length} shown).`;
  } else if (setTool) {
    finalReply = `**Store:** ${setTool.data.storeName} | **GSTIN:** ${setTool.data.gstin || 'Not set'} | **Invoice Prefix:** \`${setTool.data.invoicePrefix}\``;
  } else if (dashTool) {
    const d = dashTool.data;
    finalReply = `### Store Overview\n- **Today's Sales:** ₹${d.todaySales} (${d.todayInvoices} bills)\n- **Low Stock:** ${d.lowStockCount} product(s)\n- **Expiry Alerts:** ${d.expiryAlertCount} (${d.expiredCount ?? 0} EXPIRED, ${d.expiringSoonCount ?? 0} expiring ≤${d.expiryDays || 30}d)\n- **Pending Online Orders:** ${d.pendingOrdersCount}\n- **Unread Alerts:** ${d.unreadNotifications}`;
  } else if (quoteTool) {
    finalReply = `Found ${quoteTool.data.count} quotation(s).`;
  } else if (catTool) {
    finalReply = `Catalog has ${catTool.data.categories.length} category(ies), ${catTool.data.brands.length} brand(s), and ${catTool.data.units.length} unit(s).`;
  } else if (empTool) {
    finalReply = `Staff: ${empTool.data.employeeCount} employee(s), ${empTool.data.todayAttendanceCount} attendance record(s) marked today.`;
  } else if (themeTool) {
    finalReply = `Switched the ERP interface to ${themeTool.data.theme} mode.`;
  } else if (langTool) {
    finalReply = `Switched the ERP display language to ${langTool.data.language === 'ta' ? 'Tamil (தமிழ்)' : 'English'}.`;
  } else if (profitInsightTool) {
    const d = profitInsightTool.data;
    finalReply = `### Profit Growth Plan (${d.days}d)\n**Sales:** ₹${d.totalGrossSales} · **Margin:** ${d.marginPct}% · **Net Profit:** ₹${d.netProfit}\n` + (d.recommendations || []).map((r) => `- ${r}`).join('\n');
  } else if (pendingConfirmation) {
    const label = String(pendingConfirmation.actionType || '').replace(/_/g, ' ');
    finalReply = `Ready to ${label}. Please review the preview below and click Confirm to save to Supabase.`;
  } else if (navigateTo && (!finalReply || /not (currently )?(supported|available)/i.test(finalReply))) {
    const navTool = executedTools.find((t) => t.ok && t.tool === 'navigate_erp');
    finalReply = `Opened ${navTool?.data?.label || navigateTo}.`;
  }

  const pdfReport = buildPdfReportFromTools(executedTools);

  return res.json({
    success: true,
    data: {
      language: plan.language || 'en',
      intent: plan.intent,
      reply: finalReply,
      steps: plan.steps || [],
      actionTimeline,
      toolResults: executedTools,
      navigateTo,
      pendingConfirmation,
      pdfReport,
      codeReferences: plan.code_references || [],
      aiOffline: Boolean(plan.aiOffline),
    },
  });
}

async function handleSmsConfirm(req, res, { supabase, db, profile, syncChangesToSupabase }) {
  const { previewId, idempotencyKey } = req.body || {};
  if (!previewId || !idempotencyKey) {
    return res.status(400).json({ success: false, message: 'previewId and idempotencyKey are required.' });
  }

  if (confirmedKeys.has(idempotencyKey)) {
    return res.status(409).json({ success: false, message: 'Duplicate confirmation blocked (already executed).' });
  }

  const proposal = pendingProposals.get(previewId);
  if (!proposal || proposal.idempotencyKey !== idempotencyKey) {
    return res.status(404).json({ success: false, message: 'Confirmation proposal expired or not found.' });
  }
  if (Number(proposal.actorId ?? proposal.userId) !== Number(profile.id)) {
    return res.status(403).json({ success: false, message: 'Only the requesting user can confirm this operation.' });
  }

  const perm = TOOL_PERMISSIONS[proposal.type];
  if (!hasPerm(profile, perm)) {
    return res.status(403).json({ success: false, message: `Permission denied: requires '${perm}'.` });
  }

  const nextDb = structuredClone(db);
  const nowIso = new Date().toISOString();

  if (proposal.type === 'finalize_bill') {
    const existingDup = (nextDb.sales || []).find((s) => s.idempotencyKey === idempotencyKey);
    if (existingDup) {
      return res.status(409).json({ success: false, message: 'Duplicate bill prevented.' });
    }

    const { items, customerId, paymentMethod, subtotal, taxAmount, totalAmount } = proposal.payload;
    const settings = nextDb.settings || {};
    const prefix = settings.invoicePrefix || 'INV';
    const nextNum = Number(settings.nextInvoiceNumber || (nextDb.sales || []).length + 1001);
    const invoiceNumber = `${prefix}-${nextNum}`;
    settings.nextInvoiceNumber = nextNum + 1;
    nextDb.settings = settings;

    const saleId = nextNumericId(nextDb.sales);
    const remainingStocks = [];

    // Re-validate live stock and deduct both product.availableStock & FEFO batches + log SALE inventoryTransaction
    for (const item of items) {
      const qtyToDeduct = Number(item.quantity);
      const prod = (nextDb.products || []).find((p) => Number(p.id) === Number(item.productId));
      if (!prod || Number(prod.availableStock ?? 0) < qtyToDeduct) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${item.name} during confirmation.`,
        });
      }
      prod.availableStock = roundMoney(Number(prod.availableStock) - qtyToDeduct);

      // Deduct active batches in FEFO order
      let rem = qtyToDeduct;
      const prodBatches = (nextDb.batches || [])
        .filter((b) => Number(b.productId) === Number(item.productId) && Number(b.availableQty || 0) > 0 && b.status === 'ACTIVE')
        .sort((a, b) => new Date(a.expiryDate || '9999-12-31') - new Date(b.expiryDate || '9999-12-31'));
      for (const batch of prodBatches) {
        if (rem <= 0) break;
        const take = Math.min(rem, Number(batch.availableQty || 0));
        batch.availableQty = roundMoney(Number(batch.availableQty) - take);
        if (batch.availableQty <= 0) batch.status = 'DEPLETED';
        rem = roundMoney(rem - take);
      }

      nextDb.inventoryTransactions = [
        {
          id: nextNumericId(nextDb.inventoryTransactions),
          productId: Number(item.productId),
          type: 'SALE',
          quantityChange: -qtyToDeduct,
          balanceAfter: prod.availableStock,
          unitCost: Number(prod.purchasePrice || item.unitPrice || 0),
          location: 'MAIN_STORE',
          referenceType: 'SALE',
          referenceId: saleId,
          reason: `Sold via SMS Bill ${invoiceNumber}`,
          createdById: profile.id,
          createdAt: nowIso,
          isDemo: false,
        },
        ...(nextDb.inventoryTransactions || []),
      ];
      remainingStocks.push({ productId: prod.id, name: prod.name, remainingStock: prod.availableStock });
    }
    const newSale = {
      id: saleId,
      invoiceNumber,
      idempotencyKey,
      customerId: customerId || null,
      cashierId: profile.id,
      channel: 'POS',
      status: 'COMPLETED',
      subtotal,
      discountAmount: 0,
      loyaltyDiscount: 0,
      freightCharges: 0,
      roundOff: 0,
      inclusiveOfTax: true,
      taxAmount,
      totalAmount,
      paidAmount: paymentMethod === 'CREDIT' ? 0 : totalAmount,
      creditAmount: paymentMethod === 'CREDIT' ? totalAmount : 0,
      notes: 'Created via SMS AI Companion',
      items,
      payments: [{ method: paymentMethod, amount: totalAmount }],
      returns: [],
      isDemo: false,
      createdAt: nowIso,
    };

    nextDb.sales = [...(nextDb.sales || []), newSale];
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_BILL_CREATED',
        entityType: 'Sale',
        entityId: saleId,
        details: { invoiceNumber, totalAmount },
        createdAt: nowIso,
      },
    ];

    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);

    return res.json({
      success: true,
      data: {
        actionType: 'finalize_bill',
        saleId,
        invoiceNumber,
        totalAmount,
        items,
        remainingStocks,
      },
    });
  }

  if (proposal.type === 'create_purchase_orders') {
    const createdOrders = [];
    for (const poProp of proposal.payload.proposedOrders) {
      const poId = nextNumericId(nextDb.purchaseOrders);
      const poNumber = `PO-SMS-${poId}`;
      const newPo = {
        id: poId,
        poNumber,
        supplierId: poProp.supplierId,
        status: 'DRAFT',
        trackingStatus: 'TO_ORDER',
        orderDate: nowIso,
        expectedDate: null,
        notes: 'Created via SMS AI Companion',
        subtotal: poProp.subtotal,
        taxAmount: poProp.taxAmount,
        totalAmount: poProp.totalAmount,
        createdById: profile.id,
        items: poProp.items,
        isDemo: false,
      };
      nextDb.purchaseOrders = [...(nextDb.purchaseOrders || []), newPo];
      createdOrders.push({ id: poId, poNumber, supplierName: poProp.supplierName, totalAmount: poProp.totalAmount });
    }

    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_PURCHASE_ORDERS_CREATED',
        entityType: 'PurchaseOrder',
        entityId: createdOrders[0]?.id || null,
        details: { count: createdOrders.length, orders: createdOrders },
        createdAt: nowIso,
      },
    ];

    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);

    return res.json({
      success: true,
      data: {
        actionType: 'create_purchase_orders',
        createdOrders,
      },
    });
  }

  if (proposal.type === 'adjust_inventory_stock') {
    const { productId, productName, type, quantity, delta, previousStock, newStock, reason } = proposal.payload;
    const prod = (nextDb.products || []).find((p) => Number(p.id) === Number(productId));
    if (!prod) {
      return res.status(404).json({ success: false, message: 'Product no longer exists.' });
    }
    const liveStock = Number(prod.availableStock ?? 0);
    const computed = roundMoney(liveStock + delta);
    if (computed < 0) {
      return res.status(400).json({ success: false, message: `Insufficient stock for ${productName}.` });
    }
    prod.availableStock = computed;

    const txnId = nextNumericId(nextDb.inventoryTransactions);
    nextDb.inventoryTransactions = [
      ...(nextDb.inventoryTransactions || []),
      {
        id: txnId,
        productId,
        type,
        quantityChange: delta,
        balanceAfter: computed,
        unitCost: Number(prod.purchasePrice || 0),
        location: 'MAIN_STORE',
        referenceType: 'SMS_ADJUSTMENT',
        referenceId: txnId,
        reason,
        createdById: profile.id,
        createdAt: nowIso,
      },
    ];
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_STOCK_ADJUSTED',
        entityType: 'Product',
        entityId: productId,
        details: { productName, type, quantity, previousStock: liveStock, newStock: computed },
        createdAt: nowIso,
      },
    ];

    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);

    return res.json({
      success: true,
      data: {
        actionType: 'adjust_inventory_stock',
        productId,
        productName,
        previousStock: liveStock,
        newStock: computed,
        transactionId: txnId,
      },
    });
  }

  if (proposal.type === 'update_online_order_status') {
    const { orderId, orderNumber, previousStatus, newStatus } = proposal.payload;
    const order = (nextDb.onlineOrders || []).find((o) => Number(o.id) === Number(orderId));
    if (!order) {
      return res.status(404).json({ success: false, message: `Order ${orderNumber} not found.` });
    }
    order.status = newStatus;
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_ORDER_STATUS_UPDATED',
        entityType: 'OnlineOrder',
        entityId: orderId,
        details: { orderNumber, previousStatus, newStatus },
        createdAt: nowIso,
      },
    ];

    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);

    return res.json({
      success: true,
      data: {
        actionType: 'update_online_order_status',
        orderId,
        orderNumber,
        previousStatus,
        newStatus,
      },
    });
  }

  if (proposal.type === 'record_expense') {
    const { title, amount, category, notes } = proposal.payload;
    const expenseId = nextNumericId(nextDb.expenses);
    nextDb.expenses = [
      ...(nextDb.expenses || []),
      {
        id: expenseId,
        title,
        amount,
        category,
        notes,
        expenseDate: nowIso.slice(0, 10),
        createdById: profile.id,
        createdAt: nowIso,
      },
    ];
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_EXPENSE_RECORDED',
        entityType: 'Expense',
        entityId: expenseId,
        details: { title, amount, category },
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'record_expense', expenseId, title, amount, category } });
  }

  if (proposal.type === 'update_purchase_order_tracking') {
    const { poId, poNumber, previousStatus, newStatus } = proposal.payload;
    const po = (nextDb.purchaseOrders || []).find((p) => Number(p.id) === Number(poId));
    if (!po) return res.status(404).json({ success: false, message: `PO ${poNumber} not found.` });
    po.trackingStatus = newStatus;
    if (newStatus === 'RECEIVED' || newStatus === 'VERIFIED') po.status = 'RECEIVED';
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_PO_TRACKING_UPDATED',
        entityType: 'PurchaseOrder',
        entityId: poId,
        details: { poNumber, previousStatus, newStatus },
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'update_purchase_order_tracking', poId, poNumber, previousStatus, newStatus } });
  }

  if (proposal.type === 'delete_purchase_order') {
    const { poId, poNumber } = proposal.payload;
    nextDb.purchaseOrders = (nextDb.purchaseOrders || []).filter((p) => Number(p.id) !== Number(poId));
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_PO_DELETED',
        entityType: 'PurchaseOrder',
        entityId: poId,
        details: { poNumber },
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'delete_purchase_order', poId, poNumber, deleted: true } });
  }

  if (proposal.type === 'record_supplier_payment') {
    const { supplierId, supplierName, amount, paymentMode } = proposal.payload;
    const sup = (nextDb.suppliers || []).find((s) => Number(s.id) === Number(supplierId));
    if (!sup) return res.status(404).json({ success: false, message: `Supplier ${supplierName} not found.` });
    const prevBal = Number(sup.outstandingBalance || 0);
    const remainingBalance = roundMoney(Math.max(0, prevBal - amount));
    sup.outstandingBalance = remainingBalance;
    nextDb.auditLogs = [
      ...(nextDb.auditLogs || []),
      {
        id: nextNumericId(nextDb.auditLogs),
        logType: 'AUDIT',
        userId: profile.id,
        action: 'SMS_SUPPLIER_PAYMENT_RECORDED',
        entityType: 'Supplier',
        entityId: supplierId,
        details: { supplierName, amount, paymentMode, remainingBalance },
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'record_supplier_payment', supplierId, supplierName, paidAmount: amount, remainingBalance } });
  }

  if (proposal.type === 'create_product') {
    const { name, sellingPrice, costPrice, mrp, availableStock, unit, rack } = proposal.payload;
    const productId = nextNumericId(nextDb.products);
    const sku = `SKU-${String(productId).padStart(4, '0')}`;
    nextDb.products = [
      ...(nextDb.products || []),
      {
        id: productId,
        sku,
        name,
        sellingPrice,
        purchasePrice: costPrice,
        mrp,
        availableStock,
        minStockLevel: 10,
        unit,
        rack,
        isActive: true,
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'create_product', productId, sku, name, sellingPrice, availableStock } });
  }

  if (proposal.type === 'update_product_details') {
    const { productId, productName, sellingPrice, mrp, minStockLevel, rack } = proposal.payload;
    const prod = (nextDb.products || []).find((p) => Number(p.id) === Number(productId));
    if (!prod) return res.status(404).json({ success: false, message: `Product ${productName} not found.` });
    if (sellingPrice !== undefined) prod.sellingPrice = sellingPrice;
    if (mrp !== undefined) prod.mrp = mrp;
    if (minStockLevel !== undefined) prod.minStockLevel = minStockLevel;
    if (rack !== undefined) prod.rack = rack;
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'update_product_details', productId, productName, sellingPrice: prod.sellingPrice, mrp: prod.mrp, rack: prod.rack } });
  }

  if (proposal.type === 'record_customer_credit_payment') {
    const { customerId, fullName, amount } = proposal.payload;
    const cust = (nextDb.customers || []).find((c) => Number(c.id) === Number(customerId));
    if (!cust) return res.status(404).json({ success: false, message: `Customer ${fullName} not found.` });
    const remainingBalance = roundMoney(Math.max(0, Number(cust.creditBalance || 0) - amount));
    cust.creditBalance = remainingBalance;
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'record_customer_credit_payment', customerId, fullName, paidAmount: amount, remainingBalance } });
  }

  if (proposal.type === 'adjust_customer_loyalty_points') {
    const { customerId, fullName, points } = proposal.payload;
    const cust = (nextDb.customers || []).find((c) => Number(c.id) === Number(customerId));
    if (!cust) return res.status(404).json({ success: false, message: `Customer ${fullName} not found.` });
    const newPoints = Math.max(0, Number(cust.loyaltyPoints || 0) + points);
    cust.loyaltyPoints = newPoints;
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'adjust_customer_loyalty_points', customerId, fullName, delta: points, newPoints } });
  }

  if (proposal.type === 'create_customer') {
    const { fullName, phone, creditLimit } = proposal.payload;
    const customerId = nextNumericId(nextDb.customers);
    const customerCode = `CUST-${String(customerId).padStart(4, '0')}`;
    nextDb.customers = [
      ...(nextDb.customers || []),
      {
        id: customerId,
        customerCode,
        fullName,
        phone,
        creditLimit,
        creditBalance: 0,
        loyaltyPoints: 0,
        createdAt: nowIso,
      },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'create_customer', customerId, customerCode, fullName, phone } });
  }

  if (proposal.type === 'create_quotation') {
    const { customerName, items, totalAmount } = proposal.payload;
    const quotationId = nextNumericId(nextDb.quotations);
    const quotationNumber = `QT-${String(quotationId).padStart(4, '0')}`;
    nextDb.quotations = [
      ...(nextDb.quotations || []),
      { id: quotationId, quotationNumber, customerName, items, totalAmount, status: 'OPEN', createdAt: nowIso },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'create_quotation', quotationId, quotationNumber, totalAmount } });
  }

  if (proposal.type === 'create_supplier') {
    const { businessName, phone, contactPerson, city } = proposal.payload;
    const supplierId = nextNumericId(nextDb.suppliers);
    const supplierCode = `SUP-${String(supplierId).padStart(4, '0')}`;
    nextDb.suppliers = [
      ...(nextDb.suppliers || []),
      { id: supplierId, supplierCode, businessName, phone, contactPerson, city, isActive: true, createdAt: nowIso },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'create_supplier', supplierId, supplierCode, businessName, phone } });
  }

  if (proposal.type === 'clear_verified_purchase_orders') {
    let clearedCount = 0;
    nextDb.purchaseOrders = (nextDb.purchaseOrders || []).map((po) => {
      if (po.status !== 'CANCELLED' && po.status !== 'DELETED' && po.trackingStatus === 'VERIFIED') {
        clearedCount += 1;
        return { ...po, trackingStatus: 'VERIFIED_CLEARED' };
      }
      return po;
    });
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'clear_verified_purchase_orders', clearedCount } });
  }

  if (proposal.type === 'create_category') {
    const { name } = proposal.payload;
    const categoryId = nextNumericId(nextDb.categories);
    nextDb.categories = [...(nextDb.categories || []), { id: categoryId, name, isActive: true }];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'create_category', categoryId, name } });
  }

  if (proposal.type === 'mark_employee_attendance') {
    const { employeeId, fullName, date, status } = proposal.payload;
    const attId = nextNumericId(nextDb.employeeAttendance);
    nextDb.employeeAttendance = [
      ...(nextDb.employeeAttendance || []),
      { id: attId, employeeId, date, status, markedById: profile.id, createdAt: nowIso },
    ];
    await syncChangesToSupabase(supabase, db, nextDb, false);
    confirmedKeys.add(idempotencyKey);
    pendingProposals.delete(previewId);
    return res.json({ success: true, data: { actionType: 'mark_employee_attendance', employeeId, fullName, date, status } });
  }

  return res.status(400).json({ success: false, message: 'Unsupported confirmation action.' });
}

async function handleSmsStatus(req, res) {
  try {
    const health = await callAiService('/health', { timeoutMs: 2500 });
    return res.json({ success: true, data: { aiReachable: true, ...health } });
  } catch (err) {
    return res.json({
      success: true,
      data: { aiReachable: false, error: err?.message || 'AI service offline' },
    });
  }
}

async function handleSmsVoiceStt(req, res, db = null) {
  const { audioBase64, mimeType = 'audio/webm', languageHint } = req.body || {};
  if (!audioBase64) {
    return res.status(400).json({ success: false, message: 'audioBase64 is required.' });
  }

  try {
    const buffer = Buffer.from(audioBase64, 'base64');
    const ext = mimeType.includes('wav') ? 'wav' : mimeType.includes('ogg') ? 'ogg' : 'webm';
    const form = new FormData();
    form.append('audio', new Blob([buffer], { type: mimeType }), `recording.${ext}`);
    if (languageHint) form.append('language_hint', languageHint);
    if (db?.products?.length) {
      const productNames = db.products
        .filter((p) => p.isActive !== false && p.name)
        .slice(0, 35)
        .map((p) => p.name)
        .join(', ');
      if (productNames) form.append('prompt_hint', productNames);
    }

    const resp = await fetch(`${AI_SERVICE_URL}/voice/stt`, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(45000),
    });
    const payload = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return res.status(resp.status).json({
        success: false,
        message: payload?.detail || `STT failed with HTTP ${resp.status}`,
      });
    }
    return res.json(payload);
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: `Local STT service unavailable: ${err?.message || 'offline'}`,
    });
  }
}

async function handleSmsVoiceTts(req, res) {
  const { text, language = 'en' } = req.body || {};
  if (!text) {
    return res.status(400).json({ success: false, message: 'text is required.' });
  }

  try {
    const resp = await fetch(`${AI_SERVICE_URL}/voice/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, language }),
      signal: AbortSignal.timeout(30000),
    });
    if (!resp.ok) {
      const errJson = await resp.json().catch(() => ({}));
      return res.status(resp.status).json({
        success: false,
        message: errJson?.detail || `TTS failed with HTTP ${resp.status}`,
      });
    }
    const arrayBuf = await resp.arrayBuffer();
    res.setHeader('Content-Type', 'audio/wav');
    return res.status(200).send(Buffer.from(arrayBuf));
  } catch (err) {
    return res.status(503).json({
      success: false,
      message: `Local TTS service unavailable: ${err?.message || 'offline'}`,
    });
  }
}

module.exports = {
  TOOL_PERMISSIONS,
  getExpiryAlerts,
  buildErpSnapshot,
  handleSmsChat,
  handleSmsConfirm,
  handleSmsStatus,
  handleSmsVoiceStt,
  handleSmsVoiceTts,
};
