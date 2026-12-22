import { api } from '../../services/api';

const STORAGE_KEY = 'grozify_expense_mgmt_v1';

export const DEFAULT_EXPENSE_CATEGORIES = [
  { id: 1, code: 'RENT', name: 'Rent', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 2, code: 'ELECTRICITY', name: 'Electricity', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 3, code: 'WATER', name: 'Water', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 4, code: 'SALARY', name: 'Employee Salary', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 5, code: 'TRANSPORT', name: 'Transportation', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 6, code: 'PACKAGING', name: 'Packaging', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 7, code: 'MAINTENANCE', name: 'Maintenance', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 8, code: 'CLEANING', name: 'Cleaning', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 9, code: 'MARKETING', name: 'Marketing', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 10, code: 'SOFTWARE', name: 'Internet and Software', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 11, code: 'OFFICE', name: 'Office Supplies', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 12, code: 'BANK', name: 'Bank Charges', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 13, code: 'INSURANCE', name: 'Insurance', monthlyBudget: 0, isActive: true, isDefault: true },
  { id: 14, code: 'MISC', name: 'Miscellaneous', monthlyBudget: 0, isActive: true, isDefault: true },
];

export const PAYMENT_METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { value: 'DEBIT_CARD', label: 'Debit Card' },
  { value: 'CREDIT_CARD', label: 'Credit Card' },
  { value: 'OTHER', label: 'Other' },
];

export const APPROVAL_STATUSES = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'PAID', 'CANCELLED'];

function defaultState() {
  return {
    categories: DEFAULT_EXPENSE_CATEGORIES,
    extByExpenseKey: {}, // keyed by db id or expenseRef
    localRequests: [], // employee requests not yet approved/synced as final expenses
    recurring: [],
    budgets: {
      monthlyBudget: 0,
      fyBudget: 0,
      warnThreshold1: 75,
      warnThreshold2: 90,
    },
    pettyCash: {
      openingBalance: 0,
      transactions: [], // { id, txType, amount, employeeName, expenseRef, notes, createdAt, createdBy }
    },
    bankAccounts: [
      { id: 1, name: 'Sri Murugan Stores Current A/C', bankName: 'SBI Dharapuram', last4: '4821' },
      { id: 2, name: 'Store UPI & Merchant Wallet', bankName: 'HDFC Business', last4: '9014' },
    ],
    documents: [], // { id, expenseRef, expenseTitle, category, invoiceNumber, fileName, mimeType, size, dataUrl, uploadedAt }
    auditLogs: [], // { id, expenseRef, userId, userName, action, previousValues, newValues, reason, timestamp }
    notifications: [], // { id, type, severity, title, message, expenseRef, isRead, createdAt }
  };
}

export function loadExpenseState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      categories: Array.isArray(parsed.categories) && parsed.categories.length ? parsed.categories : DEFAULT_EXPENSE_CATEGORIES,
      budgets: { ...defaultState().budgets, ...(parsed.budgets || {}) },
      pettyCash: { ...defaultState().pettyCash, ...(parsed.pettyCash || {}) },
    };
  } catch {
    return defaultState();
  }
}

export function saveExpenseState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota
  }
  return state;
}

export function appendAudit(state, { expenseRef, user, action, previousValues = null, newValues = null, reason = '' }) {
  const entry = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    expenseRef: expenseRef || '-',
    userId: user?.id || null,
    userName: user?.fullName || 'Store Staff',
    action,
    previousValues,
    newValues,
    reason,
    timestamp: new Date().toISOString(),
  };
  return {
    ...state,
    auditLogs: [entry, ...(state.auditLogs || [])].slice(0, 500),
  };
}

export function appendNotif(state, { type, severity = 'INFO', title, message, expenseRef = null }) {
  const n = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    type,
    severity,
    title,
    message,
    expenseRef,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  return {
    ...state,
    notifications: [n, ...(state.notifications || [])].slice(0, 200),
  };
}

export function generateExpenseRef(existingCount = 0) {
  const d = new Date();
  const yymm = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}`;
  const seq = String(existingCount + 1).padStart(4, '0');
  const rand = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `EXP-${yymm}-${seq}-${rand}`;
}

export function normalizeExpenseRecord(dbExp, state) {
  const ext = state.extByExpenseKey[String(dbExp.id)] || (dbExp.reference ? state.extByExpenseKey[dbExp.reference] : null) || {};
  const catObj = state.categories.find(
    (c) => c.code === dbExp.category || c.name.toLowerCase() === String(dbExp.category || '').toLowerCase()
  );
  const amount = Number(dbExp.amount || 0);
  const gstAmount = Number(ext.gstAmount || 0);
  const taxableAmount = Number(ext.taxableAmount || (gstAmount > 0 ? Math.max(0, amount - gstAmount) : 0));

  return {
    id: dbExp.id,
    expenseRef: ext.expenseRef || dbExp.reference || `EXP-DB-${dbExp.id}`,
    title: ext.title || dbExp.description || `${catObj?.name || dbExp.category || 'Store'} Expense`,
    category: catObj?.name || ext.categoryName || dbExp.category || 'Miscellaneous',
    categoryCode: catObj?.code || dbExp.category || 'MISC',
    amount,
    expenseDate: ext.expenseDate || dbExp.expenseDate || new Date().toISOString(),
    paymentMethod: ext.paymentMethod || dbExp.paymentMode || 'CASH',
    vendorName: ext.vendorName || '-',
    invoiceNumber: ext.invoiceNumber || '',
    gstin: ext.gstin || '',
    taxableAmount,
    gstAmount,
    cgst: Number(ext.cgst ?? (gstAmount > 0 ? Number((gstAmount / 2).toFixed(2)) : 0)),
    sgst: Number(ext.sgst ?? (gstAmount > 0 ? Number((gstAmount / 2).toFixed(2)) : 0)),
    igst: Number(ext.igst || 0),
    itcEligible: Boolean(ext.itcEligible),
    description: ext.description || dbExp.description || '',
    notes: ext.notes || '',
    isRecurring: Boolean(ext.isRecurring),
    recurringId: ext.recurringId || null,
    approvalStatus: ext.approvalStatus || 'APPROVED',
    paymentStatus: ext.paymentStatus || 'PAID',
    submittedByName: ext.submittedByName || (dbExp.createdById ? `Staff #${dbExp.createdById}` : 'Owner'),
    submittedById: ext.submittedById || dbExp.createdById || null,
    approvedByName: ext.approvedByName || null,
    rejectionReason: ext.rejectionReason || '',
    bankAccount: ext.bankAccount || '',
    paymentReference: ext.paymentReference || dbExp.reference || '',
    reconciled: Boolean(ext.reconciled),
    receiptDocId: ext.receiptDocId || null,
    source: 'DB',
  };
}

export function getRecurringPeriodKey(rec, date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  if (rec.frequency === 'DAILY') return `${y}-${m}-${d}`;
  if (rec.frequency === 'WEEKLY') {
    const startOfYear = new Date(y, 0, 1);
    const week = Math.ceil(((date - startOfYear) / 86400000 + startOfYear.getDay() + 1) / 7);
    return `${y}-W${String(week).padStart(2, '0')}`;
  }
  if (rec.frequency === 'MONTHLY') return `${y}-${m}`;
  if (rec.frequency === 'QUARTERLY') return `${y}-Q${Math.floor(date.getMonth() / 3) + 1}`;
  return `${y}`;
}

export function advanceDueDate(dueDateStr, frequency) {
  const d = new Date(dueDateStr || Date.now());
  if (frequency === 'DAILY') d.setDate(d.getDate() + 1);
  else if (frequency === 'WEEKLY') d.setDate(d.getDate() + 7);
  else if (frequency === 'MONTHLY') d.setMonth(d.getMonth() + 1);
  else if (frequency === 'QUARTERLY') d.setMonth(d.getMonth() + 3);
  else d.setFullYear(d.getFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

export async function createDbExpense(payload) {
  const res = await api.post('/expenses', {
    category: payload.categoryCode || payload.category || 'MISC',
    description: payload.title || payload.description || 'Store Expense',
    amount: Number(payload.amount),
    paymentMode: payload.paymentMethod || 'CASH',
    expenseDate: payload.expenseDate || new Date().toISOString(),
    reference: payload.expenseRef,
  });
  return res.data?.data;
}
