import { formatDateIN, formatINR } from './formatters';

export const OWNER_CONTACT_NUMBER = '7373382999';

const STAGE_HEADERS = {
  TO_ORDER: {
    label: 'TO ORDER (Draft / Re-opened)',
    intro: 'Purchase Order has been moved back to To Order / Draft.',
  },
  DELIVERY_IN_PROGRESS: {
    label: 'ORDER PLACED — DELIVERY IN PROGRESS',
    intro: 'New Purchase Order placed! Please dispatch the following items:',
  },
  RECEIVED: {
    label: 'GOODS RECEIVED AT STORE',
    intro: 'We have received your delivery for the Purchase Order below. Verification is in progress:',
  },
  VERIFIED: {
    label: 'VERIFIED & STOCKED',
    intro: 'Your Purchase Order has been verified and added to store inventory. Thank you!',
  },
};

export function normalizeSupplierPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return { waPhone: '', smsPhone: '', display: '' };
  if (digits.length === 10) {
    return {
      waPhone: `91${digits}`,
      smsPhone: `+91${digits}`,
      display: `+91 ${digits}`,
    };
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return {
      waPhone: digits,
      smsPhone: `+${digits}`,
      display: `+${digits}`,
    };
  }
  return {
    waPhone: digits,
    smsPhone: `+${digits}`,
    display: rawPhone,
  };
}

export function buildPoStageMessage(order, supplier, trackingStatus, productNameFn) {
  const stage = STAGE_HEADERS[trackingStatus] || {
    label: String(trackingStatus || 'UPDATED').replace(/_/g, ' '),
    intro: 'Purchase Order status has been updated:',
  };
  const supplierName = supplier?.businessName || order?.supplier?.businessName || 'Supplier';
  const items = order?.items || [];

  const itemLines = items.map((it, idx) => {
    const name =
      (typeof productNameFn === 'function' ? productNameFn(it.product) : null) ||
      it.product?.name ||
      it.productName ||
      `Item #${it.productId || idx + 1}`;
    const qty = Number(it.orderedQty || 0);
    const cost = Number(it.unitCost || 0);
    const lineTotal = qty * cost;
    return `${idx + 1}. ${name} — Qty: ${qty} x ${formatINR(cost)} = ${formatINR(lineTotal)}`;
  });

  const lines = [
    '*SREE MURUGAN STORES — PURCHASE ORDER BILL*',
    `From Owner: +91 ${OWNER_CONTACT_NUMBER}`,
    `Status: *${stage.label}*`,
    `PO No: ${order?.poNumber || '-'}`,
    `Date: ${formatDateIN(order?.orderDate || new Date().toISOString())}`,
    `Supplier: ${supplierName}`,
    '',
    stage.intro,
    '',
    '*Items Requested:*',
    ...(itemLines.length > 0 ? itemLines : ['(No items listed)']),
    '',
    `Subtotal: ${formatINR(order?.subtotal ?? order?.totalAmount ?? 0)}`,
    `Tax: ${formatINR(order?.taxAmount ?? 0)}`,
    `*Grand Total: ${formatINR(order?.totalAmount ?? 0)}*`,
  ];

  if (order?.expectedDate && trackingStatus === 'DELIVERY_IN_PROGRESS') {
    lines.push(`Expected Delivery: ${formatDateIN(order.expectedDate)}`);
  }
  if (order?.notes) {
    lines.push(`Notes: ${order.notes}`);
  }

  return lines.join('\n');
}

export function buildSupplierMessageLinks(phone, message) {
  const { waPhone, smsPhone, display } = normalizeSupplierPhone(phone);
  const encoded = encodeURIComponent(message || '');
  return {
    hasPhone: Boolean(waPhone),
    displayPhone: display,
    whatsappUrl: waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : '',
    smsUrl: smsPhone ? `sms:${smsPhone}?body=${encoded}` : `sms:?body=${encoded}`,
  };
}
