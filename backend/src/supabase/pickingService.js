function nextId(arr) {
  return (arr || []).reduce((m, item) => Math.max(m, Number(item.id) || 0), 0) + 1;
}

function sortByRack(items) {
  return [...items].sort((a, b) => {
    const rackA = String(a.rack || 'ZZZ').toUpperCase();
    const rackB = String(b.rack || 'ZZZ').toUpperCase();
    if (rackA !== rackB) return rackA.localeCompare(rackB);
    const noA = String(a.rackNo || 'ZZZ').toUpperCase();
    const noB = String(b.rackNo || 'ZZZ').toUpperCase();
    return noA.localeCompare(noB, undefined, { numeric: true });
  });
}

function computeSessionSummary(session) {
  const items = session.items || [];
  const remaining = items.filter((i) => i.status === 'PENDING' || i.status === 'PARTIAL').length;
  const collected = items.filter((i) => i.status === 'COLLECTED').length;
  const unavailable = items.filter((i) => i.status === 'UNAVAILABLE').length;
  const currentItem = items[session.currentIndex] || items.find((i) => i.status === 'PENDING') || null;
  return {
    ...session,
    totalCount: items.length,
    remainingCount: remaining,
    collectedCount: collected,
    unavailableCount: unavailable,
    currentItem,
  };
}

async function createOrGetPickingSession({ supabase, db, profile, params, syncChangesToSupabase }) {
  const { saleId, invoiceNumber, orderNumber } = params || {};
  let referenceType = null;
  let referenceId = null;
  let referenceNumber = null;
  let rawItems = [];

  if (orderNumber) {
    const order = (db.onlineOrders || []).find(
      (o) => String(o.orderNumber || '').toUpperCase() === String(orderNumber).toUpperCase()
    );
    if (!order) {
      return { ok: false, status: 404, message: `Online order ${orderNumber} not found.` };
    }
    referenceType = 'OnlineOrder';
    referenceId = order.id;
    referenceNumber = order.orderNumber;
    rawItems = order.items || [];
  } else {
    const sale = (db.sales || []).find((s) => {
      if (saleId && Number(s.id) === Number(saleId)) return true;
      if (invoiceNumber && String(s.invoiceNumber || '').toUpperCase() === String(invoiceNumber).toUpperCase()) return true;
      return false;
    });
    if (!sale) {
      return { ok: false, status: 404, message: `Invoice ${invoiceNumber || saleId || ''} not found.` };
    }
    referenceType = 'Sale';
    referenceId = sale.id;
    referenceNumber = sale.invoiceNumber;
    rawItems = sale.items || [];
  }

  // Return existing active session if present
  const existing = (db.pickingSessions || []).find(
    (ps) => ps.referenceType === referenceType && Number(ps.referenceId) === Number(referenceId)
  );
  if (existing) {
    return { ok: true, session: computeSessionSummary(existing) };
  }

  const productsById = new Map((db.products || []).map((p) => [Number(p.id), p]));
  // Aggregate duplicate batch-split sale items by productId
  const aggregated = new Map();
  for (const it of rawItems) {
    const pid = Number(it.productId);
    const prod = productsById.get(pid) || {};
    const prev = aggregated.get(pid);
    const qty = Number(it.quantity || 1);
    if (prev) {
      prev.requiredQty += qty;
    } else {
      aggregated.set(pid, {
        productId: pid,
        name: prod.name || it.name || `Product #${pid}`,
        nameTa: prod.nameTa || '',
        sku: prod.sku || '',
        rack: prod.rack || '',
        rackNo: prod.rackNo || '',
        position: prod.position || '',
        requiredQty: qty,
        collectedQty: 0,
        status: 'PENDING',
      });
    }
  }

  const sortedItems = sortByRack(Array.from(aggregated.values()));
  const nextDb = structuredClone(db);
  const newId = nextId(nextDb.pickingSessions);
  const session = {
    id: newId,
    referenceType,
    referenceId,
    referenceNumber,
    status: sortedItems.length === 0 ? 'COMPLETED' : 'IN_PROGRESS',
    currentIndex: 0,
    items: sortedItems,
    createdById: profile.id,
    createdAt: new Date().toISOString(),
  };

  nextDb.pickingSessions = [...(nextDb.pickingSessions || []), session];
  await syncChangesToSupabase(supabase, db, nextDb, false);
  return { ok: true, session: computeSessionSummary(session) };
}

function getPickingSession({ db, sessionId }) {
  const session = (db.pickingSessions || []).find((ps) => Number(ps.id) === Number(sessionId));
  if (!session) return { ok: false, status: 404, message: 'Picking session not found.' };
  return { ok: true, session: computeSessionSummary(session) };
}

async function updatePickingSessionItem({ supabase, db, sessionId, productId, status, collectedQty, moveIndex, syncChangesToSupabase }) {
  const nextDb = structuredClone(db);
  const session = (nextDb.pickingSessions || []).find((ps) => Number(ps.id) === Number(sessionId));
  if (!session) {
    return { ok: false, status: 404, message: 'Picking session not found.' };
  }

  const items = session.items || [];
  if (productId) {
    const item = items.find((i) => Number(i.productId) === Number(productId));
    if (!item) {
      return { ok: false, status: 404, message: `Product #${productId} not in picking session.` };
    }
    const targetStatus = String(status || 'COLLECTED').toUpperCase();
    if (!['PENDING', 'COLLECTED', 'PARTIAL', 'UNAVAILABLE'].includes(targetStatus)) {
      return { ok: false, status: 400, message: `Invalid picking status: ${targetStatus}` };
    }
    item.status = targetStatus;
    if (targetStatus === 'COLLECTED') {
      item.collectedQty = item.requiredQty;
    } else if (targetStatus === 'PARTIAL') {
      item.collectedQty = Math.min(item.requiredQty, Math.max(0, Number(collectedQty ?? 0)));
    } else {
      item.collectedQty = 0;
    }

    // Auto-advance to next pending item
    const nextPendingIdx = items.findIndex((i, idx) => idx > session.currentIndex && i.status === 'PENDING');
    if (nextPendingIdx >= 0) {
      session.currentIndex = nextPendingIdx;
    } else {
      const anyPending = items.findIndex((i) => i.status === 'PENDING');
      if (anyPending >= 0) session.currentIndex = anyPending;
    }
  }

  if (typeof moveIndex === 'number' && items.length > 0) {
    session.currentIndex = Math.max(0, Math.min(items.length - 1, moveIndex));
  }

  const allDone = items.every((i) => i.status !== 'PENDING');
  if (allDone) {
    const anyUnavailable = items.some((i) => i.status === 'UNAVAILABLE' || i.status === 'PARTIAL');
    session.status = anyUnavailable ? 'PARTIAL_COMPLETE' : 'COMPLETED';
  } else {
    session.status = 'IN_PROGRESS';
  }

  await syncChangesToSupabase(supabase, db, nextDb, false);
  return { ok: true, session: computeSessionSummary(session) };
}

module.exports = {
  createOrGetPickingSession,
  getPickingSession,
  updatePickingSessionItem,
};
