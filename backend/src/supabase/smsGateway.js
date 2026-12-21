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

function computeSalesAndProfit(db, args = {}) {
  const days = Math.max(1, Number(args.days || 30));
  const now = new Date();
  const start = args.startDate
    ? new Date(`${args.startDate}T00:00:00.000Z`)
    : new Date(now.getTime() - (days - 1) * 86400000);
  if (!args.startDate) start.setHours(0, 0, 0, 0);

  const productsById = new Map((db.products || []).map((p) => [Number(p.id), p]));
  const sales = (db.sales || []).filter((s) => {
    if (s.status === 'CANCELLED') return false;
    const d = new Date(s.createdAt || s.date || now);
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
  return {
    activeProducts: (db.products || []).filter((p) => p.isActive !== false).length,
    lowStockCount,
    supplierCount: pipeline.supplierCount,
    poCounts: pipeline.counts,
    onlineOrderCount: (db.onlineOrders || []).length,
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
    case 'navigate_erp':
      return {
        tool: toolName,
        ok: true,
        data: { route: args.route || '/dashboard', label: args.label || 'Page' },
      };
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
      message: `SMS AI service (port 8000 / Ollama) is unavailable: ${err?.message || 'offline'}. Start Docker Desktop and run npm run dev.`,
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

  // Ground the final reply in verified DB results so the LLM never contradicts Supabase
  let finalReply = plan.reply;
  const supTool = executedTools.find((t) => t.ok && t.tool === 'get_supplier_pipeline_summary');
  if (supTool) {
    const c = supTool.data.counts || {};
    const f = supTool.data.filteredStatus;
    if (f) {
      finalReply = `${f.replace(/_/g, ' ')}: ${c[f] ?? 0} order(s). (Total — To Order: ${c.TO_ORDER || 0}, Delivery in Progress: ${c.DELIVERY_IN_PROGRESS || 0}, Received: ${c.RECEIVED || 0}, Verified: ${c.VERIFIED || 0})`;
    } else {
      finalReply = `Suppliers: ${supTool.data.supplierCount}. PO Pipeline — To Order: ${c.TO_ORDER || 0}, Delivery in Progress: ${c.DELIVERY_IN_PROGRESS || 0}, Received: ${c.RECEIVED || 0}, Verified: ${c.VERIFIED || 0}.`;
    }
  } else if (navigateTo && (!finalReply || /not (currently )?(supported|available)/i.test(finalReply))) {
    const navTool = executedTools.find((t) => t.ok && t.tool === 'navigate_erp');
    finalReply = `Opened ${navTool?.data?.label || navigateTo}.`;
  }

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
  if (Number(proposal.actorId) !== Number(profile.id)) {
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
    // Re-validate live stock before deduction
    for (const item of items) {
      const prod = (nextDb.products || []).find((p) => Number(p.id) === Number(item.productId));
      if (!prod || Number(prod.availableStock ?? 0) < Number(item.quantity)) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${item.name} during confirmation.`,
        });
      }
      prod.availableStock = Number(prod.availableStock) - Number(item.quantity);
    }

    const settings = nextDb.settings || {};
    const prefix = settings.invoicePrefix || 'INV';
    const nextNum = Number(settings.nextInvoiceNumber || (nextDb.sales || []).length + 1001);
    const invoiceNumber = `${prefix}-${nextNum}`;
    settings.nextInvoiceNumber = nextNum + 1;
    nextDb.settings = settings;

    const saleId = nextNumericId(nextDb.sales);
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

async function handleSmsVoiceStt(req, res) {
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

    const resp = await fetch(`${AI_SERVICE_URL}/voice/stt`, {
      method: 'POST',
      body: form,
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
  handleSmsChat,
  handleSmsConfirm,
  handleSmsStatus,
  handleSmsVoiceStt,
  handleSmsVoiceTts,
};
