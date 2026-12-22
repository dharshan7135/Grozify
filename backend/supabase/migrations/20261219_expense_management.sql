-- Grozify (Sri Murugan Stores) — Complete Expense Management Schema (11 Tables)
-- Compatible with PostgreSQL / Supabase

CREATE TABLE IF NOT EXISTS expense_categories (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL UNIQUE,
  code VARCHAR(40) NOT NULL UNIQUE,
  monthly_budget NUMERIC(12,2) DEFAULT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS recurring_expenses (
  id SERIAL PRIMARY KEY,
  expense_name VARCHAR(180) NOT NULL,
  category_id INTEGER REFERENCES expense_categories(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  vendor_name VARCHAR(160),
  frequency VARCHAR(20) NOT NULL CHECK (frequency IN ('DAILY','WEEKLY','MONTHLY','QUARTERLY','YEARLY')),
  start_date DATE NOT NULL,
  next_due_date DATE NOT NULL,
  end_date DATE,
  payment_method VARCHAR(30) NOT NULL DEFAULT 'BANK_TRANSFER',
  reminder_days INTEGER NOT NULL DEFAULT 3,
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','CANCELLED')),
  last_generated_key VARCHAR(80),
  created_by_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expenses (
  id SERIAL PRIMARY KEY,
  expense_ref VARCHAR(40) NOT NULL UNIQUE,
  title VARCHAR(200) NOT NULL,
  category_id INTEGER REFERENCES expense_categories(id),
  category VARCHAR(80) NOT NULL,
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  expense_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  payment_method VARCHAR(30) NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH','UPI','BANK_TRANSFER','DEBIT_CARD','CREDIT_CARD','OTHER')),
  vendor_name VARCHAR(160),
  invoice_number VARCHAR(80),
  gstin VARCHAR(20),
  taxable_amount NUMERIC(12,2) DEFAULT 0,
  gst_amount NUMERIC(12,2) DEFAULT 0,
  cgst NUMERIC(12,2) DEFAULT 0,
  sgst NUMERIC(12,2) DEFAULT 0,
  igst NUMERIC(12,2) DEFAULT 0,
  itc_eligible BOOLEAN NOT NULL DEFAULT FALSE,
  description TEXT,
  notes TEXT,
  is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
  recurring_id INTEGER REFERENCES recurring_expenses(id),
  approval_status VARCHAR(20) NOT NULL DEFAULT 'APPROVED' CHECK (approval_status IN ('DRAFT','SUBMITTED','UNDER_REVIEW','APPROVED','REJECTED','PAID','CANCELLED')),
  payment_status VARCHAR(20) NOT NULL DEFAULT 'PAID' CHECK (payment_status IN ('PAID','UNPAID','PARTIAL','REVERSED')),
  submitted_by_id INTEGER REFERENCES users(id),
  created_by_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_category ON expenses(category_id);
CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(approval_status, payment_status);

CREATE TABLE IF NOT EXISTS expense_documents (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE CASCADE,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(80) NOT NULL,
  file_size_bytes INTEGER NOT NULL,
  storage_url TEXT NOT NULL,
  invoice_number VARCHAR(80),
  ocr_verified BOOLEAN NOT NULL DEFAULT FALSE,
  uploaded_by_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_approvals (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  reviewer_id INTEGER NOT NULL REFERENCES users(id),
  status VARCHAR(20) NOT NULL CHECK (status IN ('UNDER_REVIEW','APPROVED','REJECTED','PAID')),
  reason TEXT,
  reviewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_budgets (
  id SERIAL PRIMARY KEY,
  scope VARCHAR(20) NOT NULL CHECK (scope IN ('MONTHLY','FINANCIAL_YEAR','CATEGORY')),
  category_id INTEGER REFERENCES expense_categories(id),
  period_key VARCHAR(20) NOT NULL,
  budget_amount NUMERIC(12,2) NOT NULL CHECK (budget_amount >= 0),
  warn_pct_1 INTEGER NOT NULL DEFAULT 75,
  warn_pct_2 INTEGER NOT NULL DEFAULT 90,
  updated_by_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(scope, category_id, period_key)
);

CREATE TABLE IF NOT EXISTS petty_cash_accounts (
  id SERIAL PRIMARY KEY,
  account_name VARCHAR(120) NOT NULL,
  opening_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  current_balance NUMERIC(12,2) NOT NULL DEFAULT 0,
  custodian_user_id INTEGER REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS petty_cash_transactions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES petty_cash_accounts(id) ON DELETE CASCADE,
  tx_type VARCHAR(25) NOT NULL CHECK (tx_type IN ('OPENING','ISSUE_TO_EMPLOYEE','EXPENSE','SETTLEMENT','TOPUP')),
  amount NUMERIC(12,2) NOT NULL,
  employee_name VARCHAR(140),
  expense_id INTEGER REFERENCES expenses(id),
  notes TEXT,
  created_by_id INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_payments (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  payment_method VARCHAR(30) NOT NULL,
  bank_account VARCHAR(120),
  payment_reference VARCHAR(120),
  paid_amount NUMERIC(12,2) NOT NULL,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reconciled BOOLEAN NOT NULL DEFAULT FALSE,
  created_by_id INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS expense_audit_logs (
  id SERIAL PRIMARY KEY,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id),
  action VARCHAR(40) NOT NULL,
  previous_values JSONB,
  new_values JSONB,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS expense_notifications (
  id SERIAL PRIMARY KEY,
  category VARCHAR(40) NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'INFO',
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  expense_id INTEGER REFERENCES expenses(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
