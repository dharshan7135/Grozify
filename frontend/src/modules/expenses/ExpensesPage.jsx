import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Eye,
  Edit3,
  Ban,
  Download,
  FileSpreadsheet,
  Search,
  RotateCcw,
} from 'lucide-react';
import { api, getErrorMessage } from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR, formatDateIN } from '../../utils/formatters';
import { exportRowsToCsv, exportRowsToExcel, exportTableToPdf } from '../../utils/exportUtils';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { Modal } from '../../components/ui/Modal';
import {
  loadExpenseState,
  saveExpenseState,
  appendAudit,
  appendNotif,
  normalizeExpenseRecord,
  createDbExpense,
  getRecurringPeriodKey,
  advanceDueDate,
  PAYMENT_METHODS,
  APPROVAL_STATUSES,
} from './expenseService';
import { ExpenseDashboardTab } from './ExpenseDashboardTab';
import { ExpenseFormModal } from './ExpenseFormModal';
import {
  CategoriesTab,
  RecurringTab,
  ApprovalsTab,
  DocumentsTab,
  BudgetsTab,
  PettyCashTab,
  CashBankTab,
  GstTaxTab,
  ReportsTab,
  AuditAlertsTab,
} from './ExpenseTabsExtra';

const TABS = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'all', label: 'All Expenses' },
  { id: 'categories', label: 'Categories' },
  { id: 'recurring', label: 'Recurring' },
  { id: 'approvals', label: 'Approvals' },
  { id: 'documents', label: 'Documents' },
  { id: 'budgets', label: 'Budgets' },
  { id: 'pettyCash', label: 'Petty Cash' },
  { id: 'cashBank', label: 'Cash & Bank' },
  { id: 'gst', label: 'GST & Tax' },
  { id: 'reports', label: 'Reports' },
  { id: 'audit', label: 'Audit & Alerts' },
];

export function ExpensesPage() {
  const { user, hasPermission } = useAuth();
  const toast = useToast();

  const canManage = user?.role === 'SUPER_ADMIN' || hasPermission('expenses.manage');
  const canApprove = user?.role === 'SUPER_ADMIN' || user?.role === 'STORE_MANAGER' || hasPermission('expenses.manage');

  const [activeTab, setActiveTab] = useState('dashboard');
  const [dbExpenses, setDbExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [state, setState] = useState(loadExpenseState);

  // Modals
  const [formOpen, setFormOpen] = useState(false);
  const [formAsRequest, setFormAsRequest] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [detailTarget, setDetailTarget] = useState(null);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('');
  const [previewDoc, setPreviewDoc] = useState(null);

  // All Expenses Filters & Pagination
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [pmFilter, setPmFilter] = useState('');
  const [appFilter, setAppFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [sortField, setSortField] = useState('date'); // date | amount
  const [sortDir, setSortDir] = useState('desc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const updateState = useCallback((updater) => {
    setState((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      return saveExpenseState(next);
    });
  }, []);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/expenses');
      setDbExpenses(res.data?.data || []);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to load expenses from database'));
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  const allExpenses = useMemo(
    () => dbExpenses.map((e) => normalizeExpenseRecord(e, state)),
    [dbExpenses, state]
  );

  const pendingRequests = state.localRequests || [];

  // Idempotent Recurring Runner
  const runDueRecurring = useCallback(async () => {
    if (!canManage) return;
    const today = new Date().toISOString().slice(0, 10);
    const due = (state.recurring || []).filter(
      (r) => r.status === 'ACTIVE' && r.nextDueDate && r.nextDueDate <= today
    );
    if (due.length === 0) {
      toast.info('No due recurring expenses to generate today.');
      return;
    }

    let createdCount = 0;
    let nextState = state;

    for (const rec of due) {
      const periodKey = getRecurringPeriodKey(rec, new Date());
      if (rec.lastGeneratedKey === periodKey) continue; // Idempotent guard

      const expenseRef = `EXP-REC-${rec.id}-${periodKey}`;
      try {
        const created = await createDbExpense({
          categoryCode: rec.categoryCode,
          title: `${rec.expenseName} (${periodKey})`,
          amount: rec.amount,
          paymentMethod: rec.paymentMethod,
          expenseDate: new Date().toISOString(),
          expenseRef,
        });

        nextState = {
          ...nextState,
          extByExpenseKey: {
            ...nextState.extByExpenseKey,
            [String(created.id)]: {
              expenseRef,
              title: `${rec.expenseName} (${periodKey})`,
              vendorName: rec.vendorName || '-',
              isRecurring: true,
              recurringId: rec.id,
              approvalStatus: 'APPROVED',
              paymentStatus: 'UNPAID',
              submittedByName: 'Auto-Recurring',
            },
          },
          recurring: nextState.recurring.map((x) =>
            x.id === rec.id
              ? { ...x, lastGeneratedKey: periodKey, nextDueDate: advanceDueDate(rec.nextDueDate, rec.frequency) }
              : x
          ),
        };
        nextState = appendAudit(nextState, {
          expenseRef,
          user,
          action: 'RECURRING_GENERATED',
          newValues: { amount: rec.amount, periodKey },
        });
        nextState = appendNotif(nextState, {
          type: 'RECURRING_DUE',
          severity: 'INFO',
          title: `Recurring Expense Generated: ${rec.expenseName}`,
          message: `${formatINR(rec.amount)} scheduled for ${periodKey}.`,
          expenseRef,
        });
        createdCount++;
      } catch (err) {
        toast.error(getErrorMessage(err, `Failed generating ${rec.expenseName}`));
      }
    }

    if (createdCount > 0) {
      updateState(nextState);
      await loadExpenses();
      toast.success(`Generated ${createdCount} scheduled recurring expense(s).`);
    } else {
      toast.info('All due recurring occurrences for this period were already recorded.');
    }
  }, [canManage, state, user, updateState, loadExpenses, toast]);

  // Save New / Edited Expense or Employee Request
  const handleSaveExpense = async (payload) => {
    // 1. Editing existing DB expense metadata
    if (editingExpense) {
      updateState((prev) => {
        let next = {
          ...prev,
          extByExpenseKey: {
            ...prev.extByExpenseKey,
            [String(editingExpense.id)]: {
              ...(prev.extByExpenseKey[String(editingExpense.id)] || {}),
              expenseRef: editingExpense.expenseRef,
              title: payload.title,
              categoryName: prev.categories.find((c) => c.code === payload.categoryCode)?.name,
              vendorName: payload.vendorName || '-',
              invoiceNumber: payload.invoiceNumber,
              gstin: payload.gstin,
              taxableAmount: payload.taxableAmount,
              gstAmount: payload.gstAmount,
              itcEligible: payload.itcEligible,
              description: payload.description,
              notes: payload.notes,
              isRecurring: payload.isRecurring,
              paymentMethod: payload.paymentMethod,
              expenseDate: payload.expenseDate,
            },
          },
        };
        if (payload.receiptDoc) {
          next.documents = [
            {
              id: Date.now(),
              expenseRef: editingExpense.expenseRef,
              expenseTitle: payload.title,
              category: prev.categories.find((c) => c.code === payload.categoryCode)?.name || payload.categoryCode,
              invoiceNumber: payload.invoiceNumber,
              ...payload.receiptDoc,
              uploadedAt: new Date().toISOString(),
            },
            ...prev.documents,
          ];
        }
        next = appendAudit(next, {
          expenseRef: editingExpense.expenseRef,
          user,
          action: 'UPDATED',
          previousValues: { title: editingExpense.title, amount: editingExpense.amount },
          newValues: { title: payload.title, vendorName: payload.vendorName },
        });
        return next;
      });
      toast.success('Expense updated.');
      return;
    }

    // 2. Employee Request Flow (Submitted for Approval)
    if (formAsRequest || !canManage) {
      const catObj = state.categories.find((c) => c.code === payload.categoryCode);
      const reqItem = {
        ...payload,
        categoryName: catObj?.name || payload.categoryCode,
        approvalStatus: 'SUBMITTED',
        paymentStatus: 'UNPAID',
        submittedById: user?.id,
        submittedByName: user?.fullName || 'Employee',
      };
      updateState((prev) => {
        let next = { ...prev, localRequests: [reqItem, ...(prev.localRequests || [])] };
        if (payload.receiptDoc) {
          next.documents = [
            {
              id: Date.now(),
              expenseRef: payload.expenseRef,
              expenseTitle: payload.title,
              category: reqItem.categoryName,
              invoiceNumber: payload.invoiceNumber,
              ...payload.receiptDoc,
              uploadedAt: new Date().toISOString(),
            },
            ...prev.documents,
          ];
        }
        next = appendAudit(next, { expenseRef: payload.expenseRef, user, action: 'SUBMITTED', newValues: { amount: payload.amount } });
        next = appendNotif(next, {
          type: 'NEW_REQUEST',
          severity: 'INFO',
          title: `New Expense Request: ${payload.title}`,
          message: `${user?.fullName || 'Employee'} requested ${formatINR(payload.amount)}.`,
          expenseRef: payload.expenseRef,
        });
        return next;
      });
      toast.success(`Expense request ${payload.expenseRef} submitted for approval.`);
      return;
    }

    // 3. Direct Owner Expense Creation -> Persists to Live Supabase DB
    const created = await createDbExpense(payload);
    const catObj = state.categories.find((c) => c.code === payload.categoryCode);
    updateState((prev) => {
      let next = {
        ...prev,
        extByExpenseKey: {
          ...prev.extByExpenseKey,
          [String(created.id)]: {
            expenseRef: payload.expenseRef,
            title: payload.title,
            categoryName: catObj?.name || payload.categoryCode,
            vendorName: payload.vendorName || '-',
            invoiceNumber: payload.invoiceNumber,
            gstin: payload.gstin,
            taxableAmount: payload.taxableAmount,
            gstAmount: payload.gstAmount,
            itcEligible: payload.itcEligible,
            description: payload.description,
            notes: payload.notes,
            isRecurring: payload.isRecurring,
            paymentMethod: payload.paymentMethod,
            expenseDate: payload.expenseDate,
            approvalStatus: 'APPROVED',
            paymentStatus: 'PAID',
            submittedById: user?.id,
            submittedByName: user?.fullName || 'Owner',
            approvedByName: user?.fullName || 'Owner',
          },
        },
      };
      if (payload.receiptDoc) {
        next.documents = [
          {
            id: Date.now(),
            expenseRef: payload.expenseRef,
            expenseTitle: payload.title,
            category: catObj?.name || payload.categoryCode,
            invoiceNumber: payload.invoiceNumber,
            ...payload.receiptDoc,
            uploadedAt: new Date().toISOString(),
          },
          ...prev.documents,
        ];
      }
      next = appendAudit(next, {
        expenseRef: payload.expenseRef,
        user,
        action: 'CREATED',
        newValues: { title: payload.title, amount: payload.amount, category: catObj?.name },
      });
      return next;
    });
    await loadExpenses();
    toast.success(`Expense ${payload.expenseRef} saved to database.`);
  };

  // Approval Workflow Actions
  const handleApproveRequest = async (req) => {
    try {
      const created = await createDbExpense(req);
      updateState((prev) => {
        let next = {
          ...prev,
          localRequests: prev.localRequests.map((r) =>
            r.expenseRef === req.expenseRef ? { ...r, approvalStatus: 'APPROVED', dbId: created.id } : r
          ),
          extByExpenseKey: {
            ...prev.extByExpenseKey,
            [String(created.id)]: {
              ...req,
              approvalStatus: 'APPROVED',
              paymentStatus: 'UNPAID',
              approvedByName: user?.fullName || 'Owner',
            },
          },
        };
        next = appendAudit(next, { expenseRef: req.expenseRef, user, action: 'APPROVED', newValues: { amount: req.amount } });
        next = appendNotif(next, {
          type: 'APPROVED',
          severity: 'INFO',
          title: `Expense Approved: ${req.title}`,
          message: `${formatINR(req.amount)} approved by ${user?.fullName || 'Owner'}.`,
          expenseRef: req.expenseRef,
        });
        return next;
      });
      await loadExpenses();
      toast.success(`Approved ${req.expenseRef} and recorded in ledger.`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Failed to approve expense'));
    }
  };

  const handleRejectRequest = (req, reason) => {
    updateState((prev) => {
      let next = {
        ...prev,
        localRequests: prev.localRequests.map((r) =>
          r.expenseRef === req.expenseRef ? { ...r, approvalStatus: 'REJECTED', rejectionReason: reason } : r
        ),
      };
      next = appendAudit(next, { expenseRef: req.expenseRef, user, action: 'REJECTED', reason });
      next = appendNotif(next, {
        type: 'REJECTED',
        severity: 'WARNING',
        title: `Expense Rejected: ${req.title}`,
        message: reason,
        expenseRef: req.expenseRef,
      });
      return next;
    });
    toast.warning(`Rejected ${req.expenseRef}.`);
  };

  const handleMarkPaid = (req) => {
    updateState((prev) => {
      let next = {
        ...prev,
        localRequests: prev.localRequests.map((r) =>
          r.expenseRef === req.expenseRef ? { ...r, approvalStatus: 'PAID', paymentStatus: 'PAID' } : r
        ),
      };
      if (req.dbId) {
        next.extByExpenseKey = {
          ...next.extByExpenseKey,
          [String(req.dbId)]: {
            ...(next.extByExpenseKey[String(req.dbId)] || {}),
            approvalStatus: 'PAID',
            paymentStatus: 'PAID',
          },
        };
      }
      next = appendAudit(next, { expenseRef: req.expenseRef, user, action: 'PAID' });
      return next;
    });
    toast.success(`Marked ${req.expenseRef} as Paid.`);
  };

  const handleCancelExpense = () => {
    if (!cancelTarget) return;
    updateState((prev) => {
      let next = {
        ...prev,
        extByExpenseKey: {
          ...prev.extByExpenseKey,
          [String(cancelTarget.id)]: {
            ...(prev.extByExpenseKey[String(cancelTarget.id)] || {}),
            expenseRef: cancelTarget.expenseRef,
            approvalStatus: 'CANCELLED',
            paymentStatus: 'REVERSED',
          },
        },
      };
      next = appendAudit(next, {
        expenseRef: cancelTarget.expenseRef,
        user,
        action: 'CANCELLED_REVERSED',
        previousValues: { status: cancelTarget.approvalStatus, amount: cancelTarget.amount },
        newValues: { status: 'CANCELLED' },
        reason: cancelReason || 'Reversed by Owner',
      });
      return next;
    });
    toast.warning(`Expense ${cancelTarget.expenseRef} cancelled & logged in audit trail.`);
    setCancelTarget(null);
    setCancelReason('');
  };

  // All Expenses filtering & sorting
  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allExpenses.filter((e) => {
      const d = String(e.expenseDate || '').slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      if (catFilter && e.categoryCode !== catFilter) return false;
      if (pmFilter && e.paymentMethod !== pmFilter) return false;
      if (appFilter && e.approvalStatus !== appFilter) return false;
      if (payFilter && e.paymentStatus !== payFilter) return false;
      if (q) {
        return (
          e.expenseRef.toLowerCase().includes(q) ||
          e.title.toLowerCase().includes(q) ||
          e.vendorName.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortField === 'amount') return (a.amount - b.amount) * mul;
      return (new Date(a.expenseDate || 0).getTime() - new Date(b.expenseDate || 0).getTime()) * mul;
    });
  }, [allExpenses, search, fromDate, toDate, catFilter, pmFilter, appFilter, payFilter, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / pageSize));
  const pagedExpenses = filteredExpenses.slice((page - 1) * pageSize, page * pageSize);

  const exportRows = filteredExpenses.map((e) => ({
    ExpenseID: e.expenseRef,
    Title: e.title,
    Category: e.category,
    Date: String(e.expenseDate || '').slice(0, 10),
    Vendor: e.vendorName,
    Amount: e.amount,
    PaymentMethod: e.paymentMethod,
    SubmittedBy: e.submittedByName,
    ApprovalStatus: e.approvalStatus,
    PaymentStatus: e.paymentStatus,
  }));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Expense Management"
        subtitle="Sri Murugan Stores · Owner financial control, approvals, budgets, petty cash & GST records"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditingExpense(null);
                setFormAsRequest(true);
                setFormOpen(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" /> Submit Request
            </Button>
            {canManage && (
              <Button
                size="sm"
                onClick={() => {
                  setEditingExpense(null);
                  setFormAsRequest(false);
                  setFormOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Add Expense
              </Button>
            )}
          </div>
        }
      />

      {/* Responsive Module Sub-Navigation */}
      <div className="erp-card p-2 flex items-center gap-1.5 overflow-x-auto sf-no-scrollbar">
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              style={{
                backgroundColor: active ? 'var(--color-active-bg)' : 'transparent',
                color: active ? 'var(--color-active-fg)' : 'var(--color-ink-muted)',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {activeTab === 'dashboard' && (
        <ExpenseDashboardTab
          allExpenses={allExpenses}
          pendingRequests={pendingRequests}
          state={state}
          canApprove={canApprove}
          onApproveRequest={handleApproveRequest}
          onRejectRequest={(r) => handleRejectRequest(r, 'Rejected from dashboard')}
          onOpenTab={setActiveTab}
        />
      )}

      {activeTab === 'all' && (
        <div className="space-y-4">
          <div className="erp-card p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 opacity-50" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                  placeholder="Search by Expense ID, title, or vendor..."
                  className="w-full rounded-lg border pl-9 pr-3 py-2"
                />
              </div>
              <input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2" />
              <input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2" />
              <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2">
                <option value="">All Categories</option>
                {state.categories.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
              <select value={pmFilter} onChange={(e) => { setPmFilter(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2">
                <option value="">All Methods</option>
                {PAYMENT_METHODS.map((pm) => <option key={pm.value} value={pm.value}>{pm.label}</option>)}
              </select>
              <select value={appFilter} onChange={(e) => { setAppFilter(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2">
                <option value="">Approval Status</option>
                {APPROVAL_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select value={payFilter} onChange={(e) => { setPayFilter(e.target.value); setPage(1); }} className="rounded-lg border px-2.5 py-2">
                <option value="">Payment Status</option>
                {['PAID', 'UNPAID', 'PARTIAL', 'REVERSED'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={() => { setSortField('date'); setSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); }}>
                  Sort Date ({sortField === 'date' ? sortDir.toUpperCase() : '-'})
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setSortField('amount'); setSortDir((d) => (d === 'asc' ? 'desc' : 'asc')); }}>
                  Sort Amount ({sortField === 'amount' ? sortDir.toUpperCase() : '-'})
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setSearch(''); setFromDate(''); setToDate(''); setCatFilter(''); setPmFilter(''); setAppFilter(''); setPayFilter(''); }}>
                  <RotateCcw className="h-3.5 w-3.5" /> Reset
                </Button>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => exportRowsToCsv('Grozify-Expenses', exportRows)} disabled={!exportRows.length}>
                  <Download className="h-3.5 w-3.5" /> CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => exportRowsToExcel('Grozify-Expenses', 'Expenses', exportRows)} disabled={!exportRows.length}>
                  <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    exportTableToPdf(
                      'Grozify-Expenses',
                      'Sri Murugan Stores — Expense Ledger',
                      ['Expense ID', 'Title', 'Category', 'Date', 'Vendor', 'Amount', 'Method', 'Approval', 'Payment'],
                      exportRows.map((r) => [r.ExpenseID, r.Title, r.Category, r.Date, r.Vendor, r.Amount, r.PaymentMethod, r.ApprovalStatus, r.PaymentStatus])
                    )
                  }
                  disabled={!exportRows.length}
                >
                  PDF
                </Button>
              </div>
            </div>
          </div>

          <div className="erp-card overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
                  <th className="p-3">Expense ID</th>
                  <th className="p-3">Title</th>
                  <th className="p-3">Category</th>
                  <th className="p-3">Date</th>
                  <th className="p-3">Vendor</th>
                  <th className="p-3">Amount</th>
                  <th className="p-3">Method</th>
                  <th className="p-3">Submitted By</th>
                  <th className="p-3">Approval</th>
                  <th className="p-3">Payment</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={11} className="p-8 text-center">Loading expenses...</td></tr>
                ) : pagedExpenses.length === 0 ? (
                  <tr><td colSpan={11} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No expenses match your filters.</td></tr>
                ) : (
                  pagedExpenses.map((e) => (
                    <tr key={e.id} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                      <td className="p-3 font-mono-num font-bold whitespace-nowrap">{e.expenseRef}</td>
                      <td className="p-3 font-semibold">{e.title}</td>
                      <td className="p-3">{e.category}</td>
                      <td className="p-3 font-mono-num whitespace-nowrap">{formatDateIN(e.expenseDate)}</td>
                      <td className="p-3">{e.vendorName}</td>
                      <td className="p-3 font-mono-num font-bold whitespace-nowrap">{formatINR(e.amount)}</td>
                      <td className="p-3"><Badge tone="neutral">{e.paymentMethod}</Badge></td>
                      <td className="p-3">{e.submittedByName}</td>
                      <td className="p-3">
                        <Badge tone={e.approvalStatus === 'CANCELLED' || e.approvalStatus === 'REJECTED' ? 'danger' : e.approvalStatus === 'APPROVED' || e.approvalStatus === 'PAID' ? 'success' : 'warning'}>
                          {e.approvalStatus}
                        </Badge>
                      </td>
                      <td className="p-3">
                        <Badge tone={e.paymentStatus === 'PAID' ? 'success' : e.paymentStatus === 'REVERSED' ? 'danger' : 'warning'}>
                          {e.paymentStatus}
                        </Badge>
                      </td>
                      <td className="p-3 text-right space-x-1 whitespace-nowrap">
                        <Button size="sm" variant="ghost" onClick={() => setDetailTarget(e)}><Eye className="h-3.5 w-3.5" /></Button>
                        {canManage && e.approvalStatus !== 'CANCELLED' && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => { setEditingExpense(e); setFormAsRequest(false); setFormOpen(true); }}>
                              <Edit3 className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => { setCancelTarget(e); setCancelReason(''); }}>
                              <Ban className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs">
              <span>Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, filteredExpenses.length)} of {filteredExpenses.length}</span>
              <div className="flex gap-1.5">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Prev</Button>
                <Button size="sm" variant="secondary" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'categories' && (
        <CategoriesTab
          state={state}
          allExpenses={allExpenses}
          canManage={canManage}
          onAddCat={({ name, monthlyBudget }) => {
            const code = name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').slice(0, 20);
            updateState((prev) => ({
              ...prev,
              categories: [...prev.categories, { id: Date.now(), code, name, monthlyBudget, isActive: true, isDefault: false }],
            }));
            toast.success(`Added category "${name}".`);
          }}
          onUpdateCat={(id, patch) => {
            updateState((prev) => ({
              ...prev,
              categories: prev.categories.map((c) => (c.id === id ? { ...c, ...patch } : c)),
            }));
            toast.success('Category updated.');
          }}
          onToggleCat={(id) => {
            updateState((prev) => ({
              ...prev,
              categories: prev.categories.map((c) => (c.id === id ? { ...c, isActive: !c.isActive } : c)),
            }));
          }}
          onDeleteCat={(id) => {
            updateState((prev) => ({
              ...prev,
              categories: prev.categories.filter((c) => c.id !== id),
            }));
            toast.info('Category removed.');
          }}
        />
      )}

      {activeTab === 'recurring' && (
        <RecurringTab
          state={state}
          canManage={canManage}
          onAddRecurring={(rec) => {
            const newRec = { ...rec, id: Date.now(), nextDueDate: rec.startDate, status: 'ACTIVE', lastGeneratedKey: null };
            updateState((prev) => ({ ...prev, recurring: [newRec, ...prev.recurring] }));
            toast.success(`Recurring schedule "${rec.expenseName}" created.`);
          }}
          onToggleStatus={(id, status) => {
            updateState((prev) => ({
              ...prev,
              recurring: prev.recurring.map((r) => (r.id === id ? { ...r, status } : r)),
            }));
          }}
          onRunDueNow={runDueRecurring}
        />
      )}

      {activeTab === 'approvals' && (
        <ApprovalsTab
          requests={pendingRequests}
          canApprove={canApprove}
          currentUser={user}
          documents={state.documents}
          onOpenNewRequest={() => {
            setEditingExpense(null);
            setFormAsRequest(true);
            setFormOpen(true);
          }}
          onApprove={handleApproveRequest}
          onReject={handleRejectRequest}
          onMarkPaid={handleMarkPaid}
          onPreviewDoc={setPreviewDoc}
        />
      )}

      {activeTab === 'documents' && <DocumentsTab state={state} onPreviewDoc={setPreviewDoc} />}

      {activeTab === 'budgets' && (
        <BudgetsTab
          state={state}
          allExpenses={allExpenses}
          canManage={canManage}
          onSaveBudgets={(b) => {
            updateState((prev) => appendAudit({ ...prev, budgets: b }, { expenseRef: 'BUDGET', user, action: 'BUDGET_UPDATED', newValues: b }));
            toast.success('Budget settings saved.');
          }}
        />
      )}

      {activeTab === 'pettyCash' && (
        <PettyCashTab
          state={state}
          canManage={canManage}
          onSetOpening={(openingBalance) => {
            updateState((prev) => ({ ...prev, pettyCash: { ...prev.pettyCash, openingBalance } }));
            toast.success('Opening petty cash balance updated.');
          }}
          onAddTx={(tx) => {
            const entry = { ...tx, id: Date.now(), createdAt: new Date().toISOString(), createdBy: user?.fullName || 'Owner' };
            updateState((prev) => ({
              ...prev,
              pettyCash: { ...prev.pettyCash, transactions: [entry, ...(prev.pettyCash?.transactions || [])] },
            }));
            toast.success('Petty cash entry recorded.');
          }}
        />
      )}

      {activeTab === 'cashBank' && (
        <CashBankTab
          allExpenses={allExpenses}
          state={state}
          canManage={canManage}
          onToggleReconcile={(e) => {
            updateState((prev) => ({
              ...prev,
              extByExpenseKey: {
                ...prev.extByExpenseKey,
                [String(e.id)]: { ...(prev.extByExpenseKey[String(e.id)] || {}), reconciled: !e.reconciled },
              },
            }));
          }}
        />
      )}

      {activeTab === 'gst' && (
        <GstTaxTab
          allExpenses={allExpenses}
          canManage={canManage}
          onToggleItc={(e) => {
            updateState((prev) => ({
              ...prev,
              extByExpenseKey: {
                ...prev.extByExpenseKey,
                [String(e.id)]: { ...(prev.extByExpenseKey[String(e.id)] || {}), itcEligible: !e.itcEligible },
              },
            }));
          }}
        />
      )}

      {activeTab === 'reports' && <ReportsTab allExpenses={allExpenses} pendingRequests={pendingRequests} state={state} />}

      {activeTab === 'audit' && (
        <AuditAlertsTab
          state={state}
          onMarkAllRead={() =>
            updateState((prev) => ({
              ...prev,
              notifications: prev.notifications.map((n) => ({ ...n, isRead: true })),
            }))
          }
        />
      )}

      {/* Add / Edit Expense Modal */}
      <ExpenseFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        categories={state.categories}
        existingExpenses={[...allExpenses, ...pendingRequests]}
        editingExpense={editingExpense}
        isEmployeeRequest={formAsRequest}
        onSave={handleSaveExpense}
      />

      {/* View Expense Details Modal */}
      <Modal open={Boolean(detailTarget)} onClose={() => setDetailTarget(null)} title={`Expense Details — ${detailTarget?.expenseRef || ''}`} size="md">
        {detailTarget && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2.5">
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Title:</span> <div className="font-bold">{detailTarget.title}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Amount:</span> <div className="font-mono-num font-bold text-base">{formatINR(detailTarget.amount)}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Category:</span> <div className="font-semibold">{detailTarget.category}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Date:</span> <div className="font-mono-num">{formatDateIN(detailTarget.expenseDate)}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Vendor:</span> <div>{detailTarget.vendorName}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Payment:</span> <div>{detailTarget.paymentMethod} ({detailTarget.paymentStatus})</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>GSTIN:</span> <div className="font-mono-num">{detailTarget.gstin || '-'}</div></div>
              <div><span style={{ color: 'var(--color-ink-muted)' }}>Invoice #:</span> <div className="font-mono-num">{detailTarget.invoiceNumber || '-'}</div></div>
            </div>
            {detailTarget.description && (
              <div className="pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                <span style={{ color: 'var(--color-ink-muted)' }}>Description:</span>
                <p className="mt-1">{detailTarget.description}</p>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Cancel / Reverse Confirmation Modal */}
      <Modal open={Boolean(cancelTarget)} onClose={() => setCancelTarget(null)} title="Cancel / Reverse Expense" size="sm">
        <div className="space-y-3 text-xs">
          <p>Reversing <strong>{cancelTarget?.expenseRef}</strong> ({formatINR(cancelTarget?.amount)}) retains full history in the audit log.</p>
          <textarea
            rows={2}
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Reason for reversal (required for audit)..."
            className="w-full rounded-lg border px-3 py-2"
          />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setCancelTarget(null)}>Keep</Button>
            <Button size="sm" onClick={handleCancelExpense}>Confirm Reverse</Button>
          </div>
        </div>
      </Modal>

      {/* Document Preview Modal */}
      <Modal open={Boolean(previewDoc)} onClose={() => setPreviewDoc(null)} title={previewDoc?.fileName || 'Receipt Preview'} size="lg">
        {previewDoc && (
          <div className="space-y-3">
            {previewDoc.mimeType?.includes('pdf') ? (
              <iframe src={previewDoc.dataUrl} title={previewDoc.fileName} className="w-full h-[65vh] rounded-lg border" />
            ) : (
              <img src={previewDoc.dataUrl} alt={previewDoc.fileName} className="max-h-[65vh] mx-auto rounded-lg object-contain" />
            )}
            <div className="flex justify-end">
              <a href={previewDoc.dataUrl} download={previewDoc.fileName}>
                <Button size="sm"><Download className="h-3.5 w-3.5" /> Download Document</Button>
              </a>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
