import { useMemo, useState } from 'react';
import {
  Plus,
  Pause,
  Play,
  Trash2,
  CheckCircle2,
  XCircle,
  FileText,
  Download,
  Eye,
  Printer,
  FileSpreadsheet,
  AlertTriangle,
  Wallet,
  Building2,
  ShieldCheck,
  Bell,
} from 'lucide-react';
import { formatINR, formatDateIN, formatDateTimeIN } from '../../utils/formatters';
import { exportRowsToCsv, exportRowsToExcel, exportTableToPdf } from '../../utils/exportUtils';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { PAYMENT_METHODS } from './expenseService';

/* 4. EXPENSE CATEGORIES TAB */
export function CategoriesTab({ state, allExpenses, canManage, onAddCat, onUpdateCat, onToggleCat, onDeleteCat }) {
  const [name, setName] = useState('');
  const [budget, setBudget] = useState('');
  const [editId, setEditId] = useState(null);

  const spendingByCat = useMemo(() => {
    const m = new Map();
    allExpenses
      .filter((e) => e.approvalStatus !== 'CANCELLED' && e.approvalStatus !== 'REJECTED')
      .forEach((e) => {
        m.set(e.categoryCode, (m.get(e.categoryCode) || 0) + Number(e.amount || 0));
      });
    return m;
  }, [allExpenses]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (editId) {
      onUpdateCat(editId, { name: name.trim(), monthlyBudget: Number(budget || 0) });
      setEditId(null);
    } else {
      onAddCat({ name: name.trim(), monthlyBudget: Number(budget || 0) });
    }
    setName('');
    setBudget('');
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <form onSubmit={handleSubmit} className="erp-card p-4 flex flex-wrap items-end gap-3 text-xs">
          <div className="flex-1 min-w-[180px]">
            <label className="block font-semibold mb-1">{editId ? 'Edit Category Name' : 'New Category Name'}</label>
            <input
              required
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Cold Storage"
              className="w-full rounded-lg border px-3 py-2"
            />
          </div>
          <div className="w-44">
            <label className="block font-semibold mb-1">Monthly Budget (₹ Optional)</label>
            <input
              type="number"
              min="0"
              value={budget}
              onChange={(e) => setBudget(e.target.value)}
              placeholder="0"
              className="w-full rounded-lg border px-3 py-2 font-mono-num"
            />
          </div>
          <Button type="submit" size="sm">
            <Plus className="h-3.5 w-3.5" /> {editId ? 'Update' : 'Add Category'}
          </Button>
          {editId && (
            <Button type="button" size="sm" variant="ghost" onClick={() => { setEditId(null); setName(''); setBudget(''); }}>
              Cancel
            </Button>
          )}
        </form>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {state.categories.map((cat) => {
          const spent = spendingByCat.get(cat.code) || 0;
          const hasRecords = allExpenses.some((e) => e.categoryCode === cat.code);
          return (
            <div key={cat.id} className="erp-card p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-display font-bold text-sm">{cat.name}</div>
                <Badge tone={cat.isActive ? 'success' : 'neutral'}>{cat.isActive ? 'Active' : 'Disabled'}</Badge>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--color-ink-muted)' }}>Total Spending</span>
                <span className="font-mono-num font-bold">{formatINR(spent)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span style={{ color: 'var(--color-ink-muted)' }}>Monthly Budget</span>
                <span className="font-mono-num font-semibold">{cat.monthlyBudget > 0 ? formatINR(cat.monthlyBudget) : 'Not set'}</span>
              </div>
              {canManage && (
                <div className="flex items-center justify-end gap-1.5 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => { setEditId(cat.id); setName(cat.name); setBudget(String(cat.monthlyBudget || '')); }}
                  >
                    Edit
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => onToggleCat(cat.id)}>
                    {cat.isActive ? 'Disable' : 'Enable'}
                  </Button>
                  {!hasRecords && !cat.isDefault && (
                    <Button size="sm" variant="ghost" onClick={() => onDeleteCat(cat.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 5. RECURRING EXPENSES TAB */
export function RecurringTab({ state, canManage, onAddRecurring, onToggleStatus, onRunDueNow }) {
  const [form, setForm] = useState({
    expenseName: '',
    categoryCode: 'RENT',
    amount: '',
    vendorName: '',
    frequency: 'MONTHLY',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    paymentMethod: 'BANK_TRANSFER',
    reminderDays: 3,
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.expenseName.trim() || !(Number(form.amount) > 0)) return;
    onAddRecurring({ ...form, amount: Number(form.amount), reminderDays: Number(form.reminderDays || 3) });
    setForm((f) => ({ ...f, expenseName: '', amount: '', vendorName: '' }));
  };

  return (
    <div className="space-y-4">
      {canManage && (
        <form onSubmit={handleSubmit} className="erp-card p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-sm">Create Recurring Expense Schedule</div>
            <Button type="button" size="sm" variant="secondary" onClick={onRunDueNow}>
              Run Due Schedules Now (Idempotent)
            </Button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input required type="text" placeholder="Expense Name *" value={form.expenseName} onChange={(e) => setForm((f) => ({ ...f, expenseName: e.target.value }))} className="rounded-lg border px-3 py-2" />
            <select value={form.categoryCode} onChange={(e) => setForm((f) => ({ ...f, categoryCode: e.target.value }))} className="rounded-lg border px-3 py-2">
              {state.categories.filter((c) => c.isActive).map((c) => (
                <option key={c.code} value={c.code}>{c.name}</option>
              ))}
            </select>
            <input required type="number" min="1" step="0.01" placeholder="Amount (₹) *" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="rounded-lg border px-3 py-2 font-mono-num" />
            <input type="text" placeholder="Vendor Name" value={form.vendorName} onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))} className="rounded-lg border px-3 py-2" />
            <select value={form.frequency} onChange={(e) => setForm((f) => ({ ...f, frequency: e.target.value }))} className="rounded-lg border px-3 py-2">
              {['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY'].map((fr) => (
                <option key={fr} value={fr}>{fr}</option>
              ))}
            </select>
            <input type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} className="rounded-lg border px-3 py-2" />
            <select value={form.paymentMethod} onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))} className="rounded-lg border px-3 py-2">
              {PAYMENT_METHODS.map((pm) => <option key={pm.value} value={pm.value}>{pm.label}</option>)}
            </select>
            <Button type="submit" size="sm"><Plus className="h-3.5 w-3.5" /> Add Schedule</Button>
          </div>
        </form>
      )}

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              <th className="p-3">Schedule</th>
              <th className="p-3">Category</th>
              <th className="p-3">Vendor</th>
              <th className="p-3">Frequency</th>
              <th className="p-3">Next Due</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {state.recurring.length === 0 ? (
              <tr><td colSpan={8} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No recurring schedules configured yet.</td></tr>
            ) : (
              state.recurring.map((r) => (
                <tr key={r.id} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <td className="p-3 font-bold">{r.expenseName}</td>
                  <td className="p-3">{state.categories.find((c) => c.code === r.categoryCode)?.name || r.categoryCode}</td>
                  <td className="p-3">{r.vendorName || '-'}</td>
                  <td className="p-3"><Badge tone="neutral">{r.frequency}</Badge></td>
                  <td className="p-3 font-mono-num">{r.nextDueDate}</td>
                  <td className="p-3 font-mono-num font-bold">{formatINR(r.amount)}</td>
                  <td className="p-3">
                    <Badge tone={r.status === 'ACTIVE' ? 'success' : r.status === 'PAUSED' ? 'warning' : 'danger'}>
                      {r.status}
                    </Badge>
                  </td>
                  <td className="p-3 text-right space-x-1">
                    {canManage && r.status !== 'CANCELLED' && (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => onToggleStatus(r.id, r.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE')}>
                          {r.status === 'ACTIVE' ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                          {r.status === 'ACTIVE' ? 'Pause' : 'Resume'}
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => onToggleStatus(r.id, 'CANCELLED')}>Cancel</Button>
                      </>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* 6. EMPLOYEE EXPENSE SUBMISSION & APPROVALS TAB */
export function ApprovalsTab({ requests, canApprove, currentUser, onOpenNewRequest, onApprove, onReject, onMarkPaid, onPreviewDoc, documents }) {
  const [rejectTarget, setRejectTarget] = useState(null);
  const [reason, setReason] = useState('');

  const visible = canApprove
    ? requests
    : requests.filter((r) => String(r.submittedById) === String(currentUser?.id));

  return (
    <div className="space-y-4">
      <div className="erp-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-display font-bold text-sm">Employee Expense Requests & Owner Approvals</div>
          <p className="text-xs" style={{ color: 'var(--color-ink-muted)' }}>
            Workflow: Draft / Submitted → Under Review → Approved / Rejected → Reimbursed (Paid)
          </p>
        </div>
        <Button size="sm" onClick={onOpenNewRequest}>
          <Plus className="h-3.5 w-3.5" /> Submit Expense Request
        </Button>
      </div>

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              <th className="p-3">Ref</th>
              <th className="p-3">Title</th>
              <th className="p-3">Submitted By</th>
              <th className="p-3">Category</th>
              <th className="p-3">Date</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Status</th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr><td colSpan={8} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No expense requests found.</td></tr>
            ) : (
              visible.map((r) => {
                const doc = documents.find((d) => d.expenseRef === r.expenseRef);
                return (
                  <tr key={r.expenseRef} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                    <td className="p-3 font-mono-num font-bold">{r.expenseRef}</td>
                    <td className="p-3">
                      <div className="font-semibold">{r.title}</div>
                      {r.rejectionReason && <div className="text-[11px] text-rose-600">Reason: {r.rejectionReason}</div>}
                    </td>
                    <td className="p-3">{r.submittedByName}</td>
                    <td className="p-3">{r.categoryName || r.categoryCode}</td>
                    <td className="p-3 font-mono-num">{formatDateIN(r.expenseDate)}</td>
                    <td className="p-3 font-mono-num font-bold">{formatINR(r.amount)}</td>
                    <td className="p-3">
                      <Badge
                        tone={
                          r.approvalStatus === 'APPROVED' || r.approvalStatus === 'PAID'
                            ? 'success'
                            : r.approvalStatus === 'REJECTED'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {r.approvalStatus}
                      </Badge>
                    </td>
                    <td className="p-3 text-right space-x-1 whitespace-nowrap">
                      {doc && (
                        <Button size="sm" variant="ghost" onClick={() => onPreviewDoc(doc)}>
                          <Eye className="h-3.5 w-3.5" /> Receipt
                        </Button>
                      )}
                      {canApprove && ['SUBMITTED', 'UNDER_REVIEW'].includes(r.approvalStatus) && (
                        <>
                          <Button size="sm" onClick={() => onApprove(r)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                          </Button>
                          <Button size="sm" variant="secondary" onClick={() => { setRejectTarget(r); setReason(''); }}>
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </Button>
                        </>
                      )}
                      {canApprove && r.approvalStatus === 'APPROVED' && r.paymentStatus !== 'PAID' && (
                        <Button size="sm" onClick={() => onMarkPaid(r)}>Mark Paid</Button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal open={Boolean(rejectTarget)} onClose={() => setRejectTarget(null)} title="Reject Expense Request" size="sm">
        <div className="space-y-3 text-xs">
          <div>Provide a rejection reason for <strong>{rejectTarget?.title}</strong>:</div>
          <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-lg border px-3 py-2" placeholder="Rejection reason..." />
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="secondary" onClick={() => setRejectTarget(null)}>Cancel</Button>
            <Button size="sm" onClick={() => { onReject(rejectTarget, reason || 'Rejected by Owner'); setRejectTarget(null); }}>
              Confirm Reject
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* 7. RECEIPT & INVOICE DOCUMENTS TAB */
export function DocumentsTab({ state, onPreviewDoc }) {
  const [invSearch, setInvSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');

  const filtered = state.documents.filter((d) => {
    if (catFilter && d.category !== catFilter) return false;
    if (invSearch.trim()) {
      const q = invSearch.toLowerCase();
      return (
        (d.invoiceNumber || '').toLowerCase().includes(q) ||
        (d.fileName || '').toLowerCase().includes(q) ||
        (d.expenseTitle || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-4">
      <div className="erp-card p-4 flex flex-wrap items-center gap-3 text-xs">
        <input
          type="search"
          value={invSearch}
          onChange={(e) => setInvSearch(e.target.value)}
          placeholder="Search by invoice number, title, or file name..."
          className="flex-1 min-w-[220px] rounded-lg border px-3 py-2"
        />
        <select value={catFilter} onChange={(e) => setCatFilter(e.target.value)} className="rounded-lg border px-3 py-2">
          <option value="">All Categories</option>
          {state.categories.map((c) => <option key={c.code} value={c.name}>{c.name}</option>)}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="erp-card p-10 text-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
          No uploaded receipts or invoices yet. Attach receipts when adding an expense.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {filtered.map((d) => (
            <div key={d.id} className="erp-card p-4 space-y-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="h-5 w-5 shrink-0" style={{ color: 'var(--color-accent-text)' }} />
                  <div className="min-w-0">
                    <div className="font-bold truncate">{d.fileName}</div>
                    <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      {d.expenseTitle} · {d.expenseRef}
                    </div>
                  </div>
                </div>
                <Badge tone="neutral">{d.mimeType?.includes('pdf') ? 'PDF' : 'IMG'}</Badge>
              </div>
              <div className="text-[11px] flex justify-between" style={{ color: 'var(--color-ink-muted)' }}>
                <span>Invoice: {d.invoiceNumber || '-'}</span>
                <span>{formatDateIN(d.uploadedAt)}</span>
              </div>
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="secondary" className="flex-1" onClick={() => onPreviewDoc(d)}>
                  <Eye className="h-3.5 w-3.5" /> Preview
                </Button>
                <a href={d.dataUrl} download={d.fileName} className="flex-1">
                  <Button size="sm" className="w-full">
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                </a>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* 8. BUDGET MANAGEMENT TAB */
export function BudgetsTab({ state, allExpenses, canManage, onSaveBudgets }) {
  const [monthly, setMonthly] = useState(String(state.budgets?.monthlyBudget || ''));
  const [fy, setFy] = useState(String(state.budgets?.fyBudget || ''));
  const [t1, setT1] = useState(String(state.budgets?.warnThreshold1 ?? 75));
  const [t2, setT2] = useState(String(state.budgets?.warnThreshold2 ?? 90));

  const now = new Date();
  const monthKey = now.toISOString().slice(0, 7);
  const fyStart = new Date(now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1, 3, 1);

  const valid = allExpenses.filter((e) => e.approvalStatus !== 'CANCELLED' && e.approvalStatus !== 'REJECTED');
  const monthActual = valid.filter((e) => String(e.expenseDate || '').slice(0, 7) === monthKey).reduce((s, e) => s + Number(e.amount || 0), 0);
  const fyActual = valid.filter((e) => new Date(e.expenseDate || 0) >= fyStart).reduce((s, e) => s + Number(e.amount || 0), 0);

  const mBudget = Number(state.budgets?.monthlyBudget || 0);
  const mPct = mBudget > 0 ? Math.round((monthActual / mBudget) * 100) : 0;

  return (
    <div className="space-y-4">
      {canManage && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSaveBudgets({
              monthlyBudget: Number(monthly || 0),
              fyBudget: Number(fy || 0),
              warnThreshold1: Number(t1 || 75),
              warnThreshold2: Number(t2 || 90),
            });
          }}
          className="erp-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end text-xs"
        >
          <div>
            <label className="block font-semibold mb-1">Overall Monthly Budget (₹)</label>
            <input type="number" min="0" value={monthly} onChange={(e) => setMonthly(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-mono-num" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Financial Year Budget (₹)</label>
            <input type="number" min="0" value={fy} onChange={(e) => setFy(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-mono-num" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Alert Threshold 1 (%)</label>
            <input type="number" min="1" max="100" value={t1} onChange={(e) => setT1(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-mono-num" />
          </div>
          <div>
            <label className="block font-semibold mb-1">Alert Threshold 2 (%)</label>
            <input type="number" min="1" max="100" value={t2} onChange={(e) => setT2(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-mono-num" />
          </div>
          <Button type="submit" size="sm">Save Budget Settings</Button>
        </form>
      )}

      {mBudget > 0 && mPct >= Number(state.budgets?.warnThreshold1 || 75) && (
        <div
          className="rounded-xl border p-3.5 flex items-center gap-2.5 text-xs font-bold"
          style={{
            backgroundColor: mPct >= 100 ? 'var(--color-danger-soft)' : 'var(--color-warning-soft)',
            borderColor: mPct >= 100 ? 'var(--color-danger)' : 'var(--color-warning)',
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>
            {mPct >= 100
              ? `Monthly budget exceeded (${mPct}% used — Overspent by ${formatINR(monthActual - mBudget)})`
              : `Monthly budget utilization alert: ${mPct}% used (${formatINR(monthActual)} of ${formatINR(mBudget)})`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        {[
          { label: 'This Month Budget', budget: mBudget, actual: monthActual },
          { label: 'Financial Year Budget', budget: Number(state.budgets?.fyBudget || 0), actual: fyActual },
        ].map((b) => {
          const pct = b.budget > 0 ? Math.min(100, Math.round((b.actual / b.budget) * 100)) : 0;
          const over = b.budget > 0 ? Math.max(0, b.actual - b.budget) : 0;
          return (
            <div key={b.label} className="erp-card p-4 space-y-2.5">
              <div className="flex justify-between font-display font-bold text-sm">
                <span>{b.label}</span>
                <span className="font-mono-num">{b.budget > 0 ? `${Math.round((b.actual / b.budget) * 100)}%` : 'Not set'}</span>
              </div>
              <div className="h-2.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--color-surface-subtle)' }}>
                <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: over > 0 ? 'var(--color-danger)' : '#0D9488' }} />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1">
                <div><span style={{ color: 'var(--color-ink-muted)' }}>Budget:</span> <strong className="font-mono-num">{formatINR(b.budget)}</strong></div>
                <div><span style={{ color: 'var(--color-ink-muted)' }}>Actual:</span> <strong className="font-mono-num">{formatINR(b.actual)}</strong></div>
                <div><span style={{ color: 'var(--color-ink-muted)' }}>Remaining:</span> <strong className="font-mono-num">{formatINR(Math.max(0, b.budget - b.actual))}</strong></div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* 9. PETTY CASH MANAGEMENT TAB */
export function PettyCashTab({ state, canManage, onSetOpening, onAddTx }) {
  const [opening, setOpening] = useState(String(state.pettyCash?.openingBalance || 0));
  const [txType, setTxType] = useState('ISSUE_TO_EMPLOYEE');
  const [amount, setAmount] = useState('');
  const [empName, setEmpName] = useState('');
  const [notes, setNotes] = useState('');

  const txs = state.pettyCash?.transactions || [];
  const totalIn = txs.filter((t) => ['TOPUP', 'SETTLEMENT'].includes(t.txType)).reduce((s, t) => s + Number(t.amount || 0), 0);
  const totalOut = txs.filter((t) => ['ISSUE_TO_EMPLOYEE', 'EXPENSE'].includes(t.txType)).reduce((s, t) => s + Number(t.amount || 0), 0);
  const closingBalance = Number(state.pettyCash?.openingBalance || 0) + totalIn - totalOut;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Opening Cash</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(state.pettyCash?.openingBalance || 0)}</div></div>
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Top-ups / Settlements</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(totalIn)}</div></div>
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Issued / Petty Expenses</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(totalOut)}</div></div>
        <div className="erp-card-dark p-4"><div style={{ color: 'var(--color-charcoal-muted)' }}>Closing Cash Balance</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(closingBalance)}</div></div>
      </div>

      {canManage && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <form onSubmit={(e) => { e.preventDefault(); onSetOpening(Number(opening || 0)); }} className="erp-card p-4 space-y-2.5">
            <div className="font-display font-bold text-sm flex items-center gap-1.5"><Wallet className="h-4 w-4" /> Opening Cash Balance</div>
            <input type="number" min="0" step="0.01" value={opening} onChange={(e) => setOpening(e.target.value)} className="w-full rounded-lg border px-3 py-2 font-mono-num" />
            <Button type="submit" size="sm" className="w-full">Update Opening Balance</Button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!(Number(amount) > 0)) return;
              onAddTx({ txType, amount: Number(amount), employeeName: empName, notes });
              setAmount('');
              setEmpName('');
              setNotes('');
            }}
            className="erp-card p-4 lg:col-span-2 space-y-2.5"
          >
            <div className="font-display font-bold text-sm">Record Petty Cash Transaction</div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select value={txType} onChange={(e) => setTxType(e.target.value)} className="rounded-lg border px-2.5 py-2">
                <option value="ISSUE_TO_EMPLOYEE">Issue to Employee</option>
                <option value="EXPENSE">Small Cash Expense</option>
                <option value="SETTLEMENT">Cash Settlement</option>
                <option value="TOPUP">Cash Top-up</option>
              </select>
              <input required type="number" min="1" step="0.01" placeholder="Amount (₹)" value={amount} onChange={(e) => setAmount(e.target.value)} className="rounded-lg border px-2.5 py-2 font-mono-num" />
              <input type="text" placeholder="Employee Name" value={empName} onChange={(e) => setEmpName(e.target.value)} className="rounded-lg border px-2.5 py-2" />
              <Button type="submit" size="sm">Record Entry</Button>
            </div>
            <input type="text" placeholder="Notes / Particulars" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border px-2.5 py-1.5" />
          </form>
        </div>
      )}

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              <th className="p-3">Date</th>
              <th className="p-3">Type</th>
              <th className="p-3">Employee</th>
              <th className="p-3">Notes</th>
              <th className="p-3 text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {txs.length === 0 ? (
              <tr><td colSpan={5} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No petty cash ledger entries yet.</td></tr>
            ) : (
              txs.map((t) => (
                <tr key={t.id} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <td className="p-3 font-mono-num">{formatDateTimeIN(t.createdAt)}</td>
                  <td className="p-3"><Badge tone={['TOPUP', 'SETTLEMENT'].includes(t.txType) ? 'success' : 'warning'}>{t.txType.replace(/_/g, ' ')}</Badge></td>
                  <td className="p-3">{t.employeeName || '-'}</td>
                  <td className="p-3">{t.notes || '-'}</td>
                  <td className="p-3 text-right font-mono-num font-bold">{formatINR(t.amount)}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* 10. CASH & BANK RECONCILIATION TAB */
export function CashBankTab({ allExpenses, state, canManage, onToggleReconcile }) {
  const byMethod = useMemo(() => {
    const m = new Map();
    allExpenses.filter((e) => e.approvalStatus !== 'CANCELLED').forEach((e) => {
      m.set(e.paymentMethod, (m.get(e.paymentMethod) || 0) + Number(e.amount || 0));
    });
    return Array.from(m.entries());
  }, [allExpenses]);

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {PAYMENT_METHODS.map((pm) => {
          const sum = byMethod.find(([k]) => k === pm.value)?.[1] || 0;
          return (
            <div key={pm.value} className="erp-card p-3.5">
              <div className="flex items-center gap-1.5" style={{ color: 'var(--color-ink-muted)' }}><Building2 className="h-3.5 w-3.5" /> {pm.label}</div>
              <div className="font-mono-num text-base font-bold mt-1">{formatINR(sum)}</div>
            </div>
          );
        })}
      </div>

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              <th className="p-3">Ref</th>
              <th className="p-3">Title</th>
              <th className="p-3">Method</th>
              <th className="p-3">Payment Reference</th>
              <th className="p-3">Amount</th>
              <th className="p-3">Reconciliation</th>
              <th className="p-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {allExpenses.length === 0 ? (
              <tr><td colSpan={7} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No payment transactions yet.</td></tr>
            ) : (
              allExpenses.map((e) => (
                <tr key={e.id} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <td className="p-3 font-mono-num font-bold">{e.expenseRef}</td>
                  <td className="p-3">{e.title}</td>
                  <td className="p-3"><Badge tone="neutral">{e.paymentMethod}</Badge></td>
                  <td className="p-3 font-mono-num">{e.paymentReference || '-'}</td>
                  <td className="p-3 font-mono-num font-bold">{formatINR(e.amount)}</td>
                  <td className="p-3"><Badge tone={e.reconciled ? 'success' : 'warning'}>{e.reconciled ? 'Reconciled' : 'Unmatched'}</Badge></td>
                  <td className="p-3 text-right">
                    {canManage && (
                      <Button size="sm" variant="secondary" onClick={() => onToggleReconcile(e)}>
                        {e.reconciled ? 'Mark Unmatched' : 'Reconcile'}
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* 11. GST & TAX EXPENSE RECORDS TAB */
export function GstTaxTab({ allExpenses, canManage, onToggleItc }) {
  const gstRows = allExpenses.filter((e) => e.gstin || e.gstAmount > 0);
  const totalGst = gstRows.reduce((s, e) => s + Number(e.gstAmount || 0), 0);
  const eligibleItc = gstRows.filter((e) => e.itcEligible).reduce((s, e) => s + Number(e.gstAmount || 0), 0);

  return (
    <div className="space-y-4 text-xs">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Total GST Paid on Expenses</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(totalGst)}</div></div>
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Verified Eligible ITC</div><div className="font-mono-num text-lg font-bold mt-1 text-emerald-700">{formatINR(eligibleItc)}</div></div>
        <div className="erp-card p-4"><div style={{ color: 'var(--color-ink-muted)' }}>Non-ITC / Pending Review</div><div className="font-mono-num text-lg font-bold mt-1">{formatINR(Math.max(0, totalGst - eligibleItc))}</div></div>
      </div>

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              <th className="p-3">Supplier / Title</th>
              <th className="p-3">GSTIN</th>
              <th className="p-3">Invoice #</th>
              <th className="p-3">Taxable</th>
              <th className="p-3">CGST</th>
              <th className="p-3">SGST</th>
              <th className="p-3">Total</th>
              <th className="p-3">ITC Eligibility</th>
            </tr>
          </thead>
          <tbody>
            {gstRows.length === 0 ? (
              <tr><td colSpan={8} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No GST-tagged expense invoices recorded yet.</td></tr>
            ) : (
              gstRows.map((e) => (
                <tr key={e.id} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <td className="p-3 font-semibold">{e.vendorName !== '-' ? e.vendorName : e.title}</td>
                  <td className="p-3 font-mono-num">{e.gstin || '-'}</td>
                  <td className="p-3 font-mono-num">{e.invoiceNumber || '-'}</td>
                  <td className="p-3 font-mono-num">{formatINR(e.taxableAmount)}</td>
                  <td className="p-3 font-mono-num">{formatINR(e.cgst)}</td>
                  <td className="p-3 font-mono-num">{formatINR(e.sgst)}</td>
                  <td className="p-3 font-mono-num font-bold">{formatINR(e.amount)}</td>
                  <td className="p-3">
                    {canManage ? (
                      <Button size="sm" variant={e.itcEligible ? 'primary' : 'secondary'} onClick={() => onToggleItc(e)}>
                        <ShieldCheck className="h-3.5 w-3.5" /> {e.itcEligible ? 'ITC Eligible' : 'Review / Non-ITC'}
                      </Button>
                    ) : (
                      <Badge tone={e.itcEligible ? 'success' : 'neutral'}>{e.itcEligible ? 'Eligible' : 'Review'}</Badge>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* 12. REPORTS & ANALYTICS TAB */
export function ReportsTab({ allExpenses, pendingRequests, state }) {
  const [reportType, setReportType] = useState('MONTHLY');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const rows = useMemo(() => {
    const inRange = (dStr) => {
      const d = String(dStr || '').slice(0, 10);
      if (fromDate && d < fromDate) return false;
      if (toDate && d > toDate) return false;
      return true;
    };
    if (reportType === 'RECURRING') {
      return state.recurring.map((r) => ({ Name: r.expenseName, Category: r.categoryCode, Frequency: r.frequency, NextDue: r.nextDueDate, Amount: r.amount, Status: r.status }));
    }
    if (reportType === 'PENDING_APPROVAL') {
      return pendingRequests.map((r) => ({ Ref: r.expenseRef, Title: r.title, SubmittedBy: r.submittedByName, Category: r.categoryCode, Date: String(r.expenseDate).slice(0, 10), Amount: r.amount, Status: r.approvalStatus }));
    }
    if (reportType === 'CATEGORY') {
      const m = new Map();
      allExpenses.filter((e) => inRange(e.expenseDate)).forEach((e) => m.set(e.category, (m.get(e.category) || 0) + Number(e.amount || 0)));
      return Array.from(m.entries()).map(([Category, TotalAmount]) => ({ Category, TotalAmount }));
    }
    if (reportType === 'PAYMENT_METHOD') {
      const m = new Map();
      allExpenses.filter((e) => inRange(e.expenseDate)).forEach((e) => m.set(e.paymentMethod, (m.get(e.paymentMethod) || 0) + Number(e.amount || 0)));
      return Array.from(m.entries()).map(([PaymentMethod, TotalAmount]) => ({ PaymentMethod, TotalAmount }));
    }
    return allExpenses.filter((e) => inRange(e.expenseDate)).map((e) => ({
      Ref: e.expenseRef,
      Title: e.title,
      Category: e.category,
      Vendor: e.vendorName,
      Date: String(e.expenseDate).slice(0, 10),
      Method: e.paymentMethod,
      Amount: e.amount,
      Status: e.approvalStatus,
    }));
  }, [reportType, fromDate, toDate, allExpenses, pendingRequests, state.recurring]);

  const cols = rows[0] ? Object.keys(rows[0]) : ['Info'];

  return (
    <div className="space-y-4 text-xs">
      <div className="erp-card p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-2.5">
          <div>
            <label className="block font-semibold mb-1">Report Type</label>
            <select value={reportType} onChange={(e) => setReportType(e.target.value)} className="rounded-lg border px-3 py-2">
              <option value="DAILY">Daily Expense Report</option>
              <option value="WEEKLY">Weekly Expense Report</option>
              <option value="MONTHLY">Monthly Expense Report</option>
              <option value="YEARLY">Yearly Expense Report</option>
              <option value="CATEGORY">Category-wise Expense Report</option>
              <option value="EMPLOYEE">Employee-wise Expense Report</option>
              <option value="VENDOR">Vendor-wise Expense Report</option>
              <option value="PAYMENT_METHOD">Payment Method Report</option>
              <option value="BUDGET">Budget vs Actual Report</option>
              <option value="RECURRING">Recurring Expense Report</option>
              <option value="PENDING_APPROVAL">Pending Approval Report</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">From</label>
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="rounded-lg border px-3 py-2" />
          </div>
          <div>
            <label className="block font-semibold mb-1">To</label>
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="rounded-lg border px-3 py-2" />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => exportRowsToCsv(`Grozify-${reportType}`, rows)} disabled={!rows.length}>CSV</Button>
          <Button size="sm" variant="secondary" onClick={() => exportRowsToExcel(`Grozify-${reportType}`, reportType, rows)} disabled={!rows.length}>
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </Button>
          <Button size="sm" variant="secondary" onClick={() => exportTableToPdf(`Grozify-${reportType}`, `Expense Report: ${reportType}`, cols, rows.map((r) => cols.map((c) => r[c])))} disabled={!rows.length}>
            PDF
          </Button>
          <Button size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print</Button>
        </div>
      </div>

      <div className="erp-card overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-left" style={{ borderColor: 'var(--color-border)', color: 'var(--color-ink-muted)' }}>
              {cols.map((c) => <th key={c} className="p-3">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={cols.length} className="p-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No records match this report filter.</td></tr>
            ) : (
              rows.map((r, i) => (
                <tr key={i} className="border-b" style={{ borderColor: 'var(--color-border)' }}>
                  {cols.map((c) => <td key={c} className="p-3">{typeof r[c] === 'number' ? formatINR(r[c]) : String(r[c] ?? '-')}</td>)}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* 13 & 14. NOTIFICATIONS & IMMUTABLE AUDIT HISTORY TAB */
export function AuditAlertsTab({ state, onMarkAllRead }) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      <div className="erp-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-display font-bold text-sm flex items-center gap-1.5"><Bell className="h-4 w-4" /> Expense Alerts</span>
          {state.notifications.length > 0 && (
            <Button size="sm" variant="ghost" onClick={onMarkAllRead}>Mark All Read</Button>
          )}
        </div>
        {state.notifications.length === 0 ? (
          <p className="py-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>No expense alerts yet.</p>
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {state.notifications.map((n) => (
              <div key={n.id} className="rounded-lg border p-2.5 space-y-0.5" style={{ borderColor: 'var(--color-border)', opacity: n.isRead ? 0.7 : 1 }}>
                <div className="flex justify-between font-bold">
                  <span>{n.title}</span>
                  <Badge tone={n.severity === 'WARNING' ? 'warning' : 'neutral'}>{n.type}</Badge>
                </div>
                <div style={{ color: 'var(--color-ink-muted)' }}>{n.message}</div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="erp-card p-4 space-y-3">
        <div className="font-display font-bold text-sm">Immutable Expense Audit Trail</div>
        {state.auditLogs.length === 0 ? (
          <p className="py-8 text-center" style={{ color: 'var(--color-ink-muted)' }}>Audit events will appear as expenses are created, approved, paid, or reversed.</p>
        ) : (
          <div className="space-y-2 max-h-96 overflow-y-auto">
            {state.auditLogs.map((a) => (
              <div key={a.id} className="rounded-lg border p-2.5 space-y-1" style={{ borderColor: 'var(--color-border)' }}>
                <div className="flex items-center justify-between gap-2">
                  <Badge tone="neutral">{a.action}</Badge>
                  <span className="font-mono-num text-[10px]" style={{ color: 'var(--color-ink-muted)' }}>{formatDateTimeIN(a.timestamp)}</span>
                </div>
                <div className="font-semibold">{a.expenseRef} · by {a.userName}</div>
                {a.reason && <div style={{ color: 'var(--color-ink-muted)' }}>Reason: {a.reason}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
