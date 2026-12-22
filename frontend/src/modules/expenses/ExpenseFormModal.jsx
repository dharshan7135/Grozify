import { useEffect, useState } from 'react';
import { Upload, FileText, AlertTriangle } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { PAYMENT_METHODS, generateExpenseRef } from './expenseService';

const ALLOWED_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function ExpenseFormModal({
  open,
  onClose,
  categories,
  existingExpenses,
  editingExpense,
  isEmployeeRequest = false,
  onSave,
}) {
  const [form, setForm] = useState({
    expenseRef: '',
    title: '',
    categoryCode: 'MISC',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    paymentMethod: 'CASH',
    vendorName: '',
    invoiceNumber: '',
    gstin: '',
    taxableAmount: '',
    gstAmount: '',
    itcEligible: false,
    description: '',
    isRecurring: false,
    notes: '',
    receiptDoc: null,
  });
  const [error, setError] = useState('');
  const [dupWarning, setDupWarning] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setDupWarning(false);
    if (editingExpense) {
      setForm({
        expenseRef: editingExpense.expenseRef,
        title: editingExpense.title || '',
        categoryCode: editingExpense.categoryCode || 'MISC',
        amount: String(editingExpense.amount || ''),
        expenseDate: String(editingExpense.expenseDate || '').slice(0, 10) || new Date().toISOString().slice(0, 10),
        paymentMethod: editingExpense.paymentMethod || 'CASH',
        vendorName: editingExpense.vendorName === '-' ? '' : editingExpense.vendorName || '',
        invoiceNumber: editingExpense.invoiceNumber || '',
        gstin: editingExpense.gstin || '',
        taxableAmount: editingExpense.taxableAmount ? String(editingExpense.taxableAmount) : '',
        gstAmount: editingExpense.gstAmount ? String(editingExpense.gstAmount) : '',
        itcEligible: Boolean(editingExpense.itcEligible),
        description: editingExpense.description || '',
        isRecurring: Boolean(editingExpense.isRecurring),
        notes: editingExpense.notes || '',
        receiptDoc: null,
      });
    } else {
      setForm({
        expenseRef: generateExpenseRef(existingExpenses.length),
        title: '',
        categoryCode: categories.find((c) => c.isActive)?.code || 'MISC',
        amount: '',
        expenseDate: new Date().toISOString().slice(0, 10),
        paymentMethod: 'CASH',
        vendorName: '',
        invoiceNumber: '',
        gstin: '',
        taxableAmount: '',
        gstAmount: '',
        itcEligible: false,
        description: '',
        isRecurring: false,
        notes: '',
        receiptDoc: null,
      });
    }
  }, [open, editingExpense, categories, existingExpenses.length]);

  const handleFile = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_MIME.includes(file.type)) {
      setError('Only PDF, JPG, PNG, or WEBP receipts are allowed.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Receipt file size must be 5 MB or less.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      setForm((f) => ({
        ...f,
        receiptDoc: {
          name: file.name,
          mimeType: file.type,
          size: file.size,
          dataUrl: String(reader.result || ''),
        },
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const amt = Number(form.amount);
    if (!form.title.trim()) {
      setError('Expense title is required.');
      return;
    }
    if (!(amt > 0)) {
      setError('Amount must be greater than zero.');
      return;
    }
    if (!form.expenseDate) {
      setError('Expense date is required.');
      return;
    }

    // Duplicate prevention check
    if (!editingExpense && !dupWarning) {
      const possibleDup = existingExpenses.find(
        (ex) =>
          ex.approvalStatus !== 'CANCELLED' &&
          ex.title.toLowerCase().trim() === form.title.toLowerCase().trim() &&
          Number(ex.amount) === amt &&
          String(ex.expenseDate || '').slice(0, 10) === form.expenseDate
      );
      if (possibleDup) {
        setDupWarning(true);
        return;
      }
    }

    setSaving(true);
    try {
      await onSave({
        ...form,
        amount: amt,
        taxableAmount: form.taxableAmount ? Number(form.taxableAmount) : 0,
        gstAmount: form.gstAmount ? Number(form.gstAmount) : 0,
      });
      onClose();
    } catch (err) {
      setError(err?.message || 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        editingExpense
          ? `Edit Expense — ${editingExpense.expenseRef}`
          : isEmployeeRequest
          ? 'Submit Employee Expense Request'
          : 'Add New Expense'
      }
      subtitle={`Reference ID: ${form.expenseRef}`}
      size="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && (
          <div className="rounded-lg p-2.5 border text-xs font-semibold" style={{ backgroundColor: 'var(--color-danger-soft)', color: 'var(--color-danger)', borderColor: 'var(--color-danger)' }}>
            {error}
          </div>
        )}
        {dupWarning && (
          <div className="rounded-lg p-3 border flex items-start gap-2" style={{ backgroundColor: 'var(--color-warning-soft)', borderColor: 'var(--color-warning)' }}>
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" style={{ color: 'var(--color-warning)' }} />
            <div>
              <div className="font-bold">Possible Duplicate Expense Detected</div>
              <p className="mt-0.5">An expense with the same title, amount, and date already exists. Click Save again if this is intentional.</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">Expense Title *</label>
            <input
              required
              type="text"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              placeholder="e.g. Monthly EB Bill / Shop Rent"
              className="w-full rounded-lg border px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Expense ID</label>
            <input
              readOnly
              type="text"
              value={form.expenseRef}
              className="w-full rounded-lg border px-3 py-2 font-mono-num opacity-75"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Category *</label>
            <select
              value={form.categoryCode}
              onChange={(e) => setForm((f) => ({ ...f, categoryCode: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2"
            >
              {categories.filter((c) => c.isActive).map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Amount (₹) *</label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={form.amount}
              onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
              placeholder="0.00"
              className="w-full rounded-lg border px-3 py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Expense Date *</label>
            <input
              required
              type="date"
              value={form.expenseDate}
              onChange={(e) => setForm((f) => ({ ...f, expenseDate: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Payment Method *</label>
            <select
              value={form.paymentMethod}
              onChange={(e) => setForm((f) => ({ ...f, paymentMethod: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2"
            >
              {PAYMENT_METHODS.map((pm) => (
                <option key={pm.value} value={pm.value}>{pm.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Paid To / Vendor Name</label>
            <input
              type="text"
              value={form.vendorName}
              onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))}
              placeholder="Vendor or Payee"
              className="w-full rounded-lg border px-3 py-2"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Invoice Number</label>
            <input
              type="text"
              value={form.invoiceNumber}
              onChange={(e) => setForm((f) => ({ ...f, invoiceNumber: e.target.value }))}
              placeholder="INV-001"
              className="w-full rounded-lg border px-3 py-2 font-mono-num"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">Supplier GSTIN (Optional)</label>
            <input
              type="text"
              value={form.gstin}
              onChange={(e) => setForm((f) => ({ ...f, gstin: e.target.value.toUpperCase() }))}
              placeholder="33AABCS1429B1Z5"
              className="w-full rounded-lg border px-3 py-2 font-mono-num uppercase"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Taxable Amount (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.taxableAmount}
              onChange={(e) => setForm((f) => ({ ...f, taxableAmount: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2 font-mono-num"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">GST Amount (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={form.gstAmount}
              onChange={(e) => setForm((f) => ({ ...f, gstAmount: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2 font-mono-num"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold mb-1">Description</label>
            <textarea
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2"
              placeholder="Details of the expense..."
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              className="w-full rounded-lg border px-3 py-2"
              placeholder="Internal remarks..."
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3" style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}>
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <Upload className="h-4 w-4" />
            <span>{form.receiptDoc ? `Attached: ${form.receiptDoc.name}` : 'Upload Receipt / Invoice (PDF, JPG, PNG · Max 5MB)'}</span>
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={handleFile} className="hidden" />
          </label>
          {form.receiptDoc && (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono-num">
              <FileText className="h-3.5 w-3.5" /> {Math.round(form.receiptDoc.size / 1024)} KB
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-5">
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={form.isRecurring}
              onChange={(e) => setForm((f) => ({ ...f, isRecurring: e.target.checked }))}
              className="accent-amber-500"
            />
            <span>Recurring Expense</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer font-semibold">
            <input
              type="checkbox"
              checked={form.itcEligible}
              onChange={(e) => setForm((f) => ({ ...f, itcEligible: e.target.checked }))}
              className="accent-amber-500"
            />
            <span>Eligible for Input Tax Credit (ITC Review)</span>
          </label>
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--color-border)' }}>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" loading={saving}>
            {dupWarning ? 'Confirm & Save Duplicate' : isEmployeeRequest ? 'Submit Request' : 'Save Expense'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
