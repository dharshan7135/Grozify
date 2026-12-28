import { useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  Legend,
} from 'recharts';
import {
  Wallet,
  Calendar,
  TrendingUp,
  CheckCircle2,
  Clock,
  XCircle,
  PiggyBank,
  AlertTriangle,
  Repeat,
} from 'lucide-react';
import { formatINR, formatDateIN } from '../../utils/formatters';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';

const CHART_COLORS = ['#14213D', '#FFB020', '#0D9488', '#6B1E2B', '#2563EB', '#D97706', '#059669', '#7C3AED'];

export function ExpenseDashboardTab({
  allExpenses,
  pendingRequests,
  state,
  canApprove,
  onApproveRequest,
  onRejectRequest,
  onOpenTab,
}) {
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const currentMonthKey = todayStr.slice(0, 7);
  const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  const fyStart = new Date(fyStartYear, 3, 1);

  const metrics = useMemo(() => {
    const valid = allExpenses.filter((e) => e.approvalStatus !== 'CANCELLED' && e.approvalStatus !== 'REJECTED');
    const todayTotal = valid
      .filter((e) => String(e.expenseDate || '').slice(0, 10) === todayStr)
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const monthTotal = valid
      .filter((e) => String(e.expenseDate || '').slice(0, 7) === currentMonthKey)
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthKey = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const lastMonthLabel = lastMonthDate.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const thisMonthLabel = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    const lastMonthTotal = valid
      .filter((e) => String(e.expenseDate || '').slice(0, 7) === lastMonthKey)
      .reduce((s, e) => s + Number(e.amount || 0), 0);
    const allTimeTotal = valid.reduce((s, e) => s + Number(e.amount || 0), 0);
    const momDiff = monthTotal - lastMonthTotal;
    const momPct = lastMonthTotal > 0 ? Math.round((momDiff / lastMonthTotal) * 100) : null;

    const fyTotal = valid
      .filter((e) => new Date(e.expenseDate || 0) >= fyStart)
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const approvedTotal = allExpenses
      .filter((e) => e.approvalStatus === 'APPROVED' || e.approvalStatus === 'PAID')
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const pendingTotal = pendingRequests
      .filter((r) => ['SUBMITTED', 'UNDER_REVIEW'].includes(r.approvalStatus))
      .reduce((s, r) => s + Number(r.amount || 0), 0);

    const rejectedTotal = [...allExpenses, ...pendingRequests]
      .filter((e) => e.approvalStatus === 'REJECTED')
      .reduce((s, e) => s + Number(e.amount || 0), 0);

    const catMap = new Map();
    valid.forEach((e) => {
      const k = e.category || 'Miscellaneous';
      catMap.set(k, (catMap.get(k) || 0) + Number(e.amount || 0));
    });
    const catEntries = Array.from(catMap.entries()).sort((a, b) => b[1] - a[1]);
    const highestCat = catEntries[0] ? { name: catEntries[0][0], amount: catEntries[0][1] } : null;

    const monthlyBudget = Number(state.budgets?.monthlyBudget || 0);
    const remainingBudget = monthlyBudget > 0 ? monthlyBudget - monthTotal : 0;

    return {
      todayTotal,
      monthTotal,
      lastMonthTotal,
      lastMonthLabel,
      thisMonthLabel,
      allTimeTotal,
      momDiff,
      momPct,
      fyTotal,
      approvedTotal,
      pendingTotal,
      rejectedTotal,
      monthlyBudget,
      remainingBudget,
      highestCat,
      catEntries,
    };
  }, [allExpenses, pendingRequests, state.budgets, todayStr, currentMonthKey, fyStart]);

  // Monthly Bar Chart (last 6 months from real expenses)
  const monthlyChartData = useMemo(() => {
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
      const actual = allExpenses
        .filter((e) => e.approvalStatus !== 'CANCELLED' && e.approvalStatus !== 'REJECTED' && String(e.expenseDate || '').slice(0, 7) === key)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      months.push({ month: label, actual, budget: Number(state.budgets?.monthlyBudget || 0) });
    }
    return months;
  }, [allExpenses, state.budgets]);

  // Daily Trend (last 14 days)
  const dailyTrendData = useMemo(() => {
    const days = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(now.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      const total = allExpenses
        .filter((e) => e.approvalStatus !== 'CANCELLED' && e.approvalStatus !== 'REJECTED' && String(e.expenseDate || '').slice(0, 10) === key)
        .reduce((s, e) => s + Number(e.amount || 0), 0);
      days.push({ day: label, total });
    }
    return days;
  }, [allExpenses]);

  const categoryPieData = useMemo(
    () => metrics.catEntries.slice(0, 8).map(([name, value]) => ({ name, value })),
    [metrics.catEntries]
  );

  const upcomingRecurring = useMemo(
    () => (state.recurring || []).filter((r) => r.status === 'ACTIVE').slice(0, 5),
    [state.recurring]
  );

  const kpiCards = [
    { label: "Today's Total Expenses", val: formatINR(metrics.todayTotal), icon: Wallet, tone: 'navy' },
    { label: "This Month's Expenses", val: formatINR(metrics.monthTotal), icon: Calendar, tone: 'default' },
    { label: 'This Financial Year', val: formatINR(metrics.fyTotal), icon: TrendingUp, tone: 'default' },
    { label: 'Total Approved Expenses', val: formatINR(metrics.approvedTotal), icon: CheckCircle2, tone: 'success' },
    { label: 'Pending Approval Amount', val: formatINR(metrics.pendingTotal), icon: Clock, tone: 'warning' },
    { label: 'Rejected Expenses', val: formatINR(metrics.rejectedTotal), icon: XCircle, tone: 'danger' },
    { label: 'Monthly Budget', val: metrics.monthlyBudget > 0 ? formatINR(metrics.monthlyBudget) : 'Not Set', icon: PiggyBank, tone: 'default' },
    {
      label: 'Remaining Budget',
      val: metrics.monthlyBudget > 0 ? formatINR(metrics.remainingBudget) : '-',
      icon: AlertTriangle,
      tone: metrics.monthlyBudget > 0 && metrics.remainingBudget < 0 ? 'danger' : 'default',
    },
    {
      label: 'Highest Expense Category',
      val: metrics.highestCat ? `${metrics.highestCat.name} (${formatINR(metrics.highestCat.amount)})` : 'No data',
      icon: TrendingUp,
      tone: 'default',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Total Expenses Month-over-Month Comparison Summary */}
      <div className="erp-card p-4 space-y-3 border-l-4" style={{ borderLeftColor: '#15291D' }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-display font-bold text-sm">Total Expenses Summary (Last Month vs This Month)</div>
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
              Quick comparison of store spending across months
            </div>
          </div>
          {metrics.momPct !== null && (
            <Badge tone={metrics.momDiff > 0 ? 'danger' : 'success'}>
              {metrics.momDiff > 0 ? `▲ +${metrics.momPct}% vs Last Month` : `▼ ${metrics.momPct}% vs Last Month`}
            </Badge>
          )}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl p-3 border" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>Last Month ({metrics.lastMonthLabel})</div>
            <div className="font-mono-num text-lg font-extrabold mt-0.5">{formatINR(metrics.lastMonthTotal)}</div>
          </div>
          <div className="rounded-xl p-3 border" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>This Month ({metrics.thisMonthLabel})</div>
            <div className="font-mono-num text-lg font-extrabold mt-0.5">{formatINR(metrics.monthTotal)}</div>
          </div>
          <div className="rounded-xl p-3 border" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>Difference (This − Last)</div>
            <div
              className="font-mono-num text-lg font-extrabold mt-0.5"
              style={{ color: metrics.momDiff > 0 ? 'var(--color-danger)' : 'var(--color-success)' }}
            >
              {metrics.momDiff >= 0 ? `+${formatINR(metrics.momDiff)}` : formatINR(metrics.momDiff)}
            </div>
          </div>
          <div className="rounded-xl p-3 border" style={{ backgroundColor: 'var(--color-surface-subtle)', borderColor: 'var(--color-border)' }}>
            <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>All-Time Total Expenses</div>
            <div className="font-mono-num text-lg font-extrabold mt-0.5">{formatINR(metrics.allTimeTotal)}</div>
          </div>
        </div>
      </div>

      {/* 9 Dynamic KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {kpiCards.map((k) => {
          const Icon = k.icon;
          const isDark = k.tone === 'navy';
          return (
            <div
              key={k.label}
              className={isDark ? 'erp-card-dark p-4 space-y-1.5' : 'erp-card p-4 space-y-1.5'}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold" style={{ color: isDark ? 'var(--color-charcoal-muted)' : 'var(--color-ink-muted)' }}>
                  {k.label}
                </span>
                <Icon className="h-4 w-4 shrink-0" style={{ color: isDark ? '#FFB020' : 'var(--color-ink-muted)' }} />
              </div>
              <div className="font-mono-num text-lg font-bold truncate">{k.val}</div>
            </div>
          );
        })}
      </div>

      {/* 4 Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Monthly Expense Bar Chart */}
        <div className="erp-card p-4 space-y-3">
          <div className="font-display font-bold text-sm">Monthly Expense Trend (Last 6 Months)</div>
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatINR(v)} />
                <Bar dataKey="actual" name="Actual Spend" fill="#14213D" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category-wise Expense Pie Chart */}
        <div className="erp-card p-4 space-y-3">
          <div className="font-display font-bold text-sm">Category-wise Expense Distribution</div>
          <div className="h-60">
            {categoryPieData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs" style={{ color: 'var(--color-ink-muted)' }}>
                No expense records yet to chart.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categoryPieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={78} label>
                    {categoryPieData.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => formatINR(v)} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Daily Expense Trend */}
        <div className="erp-card p-4 space-y-3">
          <div className="font-display font-bold text-sm">Daily Expense Trend (Last 14 Days)</div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={dailyTrendData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatINR(v)} />
                <Area type="monotone" dataKey="total" name="Daily Spend" stroke="#FFB020" fill="#FFB020" fillOpacity={0.25} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Budget vs Actual Spending Chart */}
        <div className="erp-card p-4 space-y-3">
          <div className="font-display font-bold text-sm">Budget vs Actual Spending</div>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyChartData}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => formatINR(v)} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="budget" name="Monthly Budget" fill="#0D9488" radius={[4, 4, 0, 0]} />
                <Bar dataKey="actual" name="Actual Spend" fill="#6B1E2B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Recent Transactions, Pending Approvals, Upcoming Recurring */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="erp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm">Recent Expenses</span>
            <button type="button" onClick={() => onOpenTab('all')} className="text-xs font-bold cursor-pointer hover:underline" style={{ color: 'var(--color-accent-text)' }}>
              View All →
            </button>
          </div>
          {allExpenses.length === 0 ? (
            <p className="text-xs py-6 text-center" style={{ color: 'var(--color-ink-muted)' }}>No expenses recorded yet.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {allExpenses.slice(0, 5).map((e) => (
                <div key={e.id} className="flex items-center justify-between gap-2 py-1.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{e.title}</div>
                    <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      {e.category} · {formatDateIN(e.expenseDate)}
                    </div>
                  </div>
                  <div className="font-mono-num font-bold shrink-0">{formatINR(e.amount)}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="erp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm">Pending Approval Requests</span>
            <button type="button" onClick={() => onOpenTab('approvals')} className="text-xs font-bold cursor-pointer hover:underline" style={{ color: 'var(--color-accent-text)' }}>
              Manage →
            </button>
          </div>
          {pendingRequests.filter((r) => ['SUBMITTED', 'UNDER_REVIEW'].includes(r.approvalStatus)).length === 0 ? (
            <p className="text-xs py-6 text-center" style={{ color: 'var(--color-ink-muted)' }}>No pending requests.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {pendingRequests
                .filter((r) => ['SUBMITTED', 'UNDER_REVIEW'].includes(r.approvalStatus))
                .slice(0, 4)
                .map((r) => (
                  <div key={r.expenseRef} className="rounded-lg border p-2.5 space-y-1.5" style={{ borderColor: 'var(--color-border)' }}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold truncate">{r.title}</span>
                      <span className="font-mono-num font-bold">{formatINR(r.amount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      <span>{r.submittedByName} · {r.category}</span>
                      {canApprove && (
                        <div className="flex gap-1">
                          <Button size="sm" onClick={() => onApproveRequest(r)}>Approve</Button>
                          <Button size="sm" variant="ghost" onClick={() => onRejectRequest(r)}>Reject</Button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="erp-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-display font-bold text-sm">Upcoming Recurring Payments</span>
            <button type="button" onClick={() => onOpenTab('recurring')} className="text-xs font-bold cursor-pointer hover:underline" style={{ color: 'var(--color-accent-text)' }}>
              Schedules →
            </button>
          </div>
          {upcomingRecurring.length === 0 ? (
            <p className="text-xs py-6 text-center" style={{ color: 'var(--color-ink-muted)' }}>No active recurring schedules.</p>
          ) : (
            <div className="space-y-2 text-xs">
              {upcomingRecurring.map((r) => (
                <div key={r.id} className="flex items-center justify-between gap-2 py-1.5 border-b" style={{ borderColor: 'var(--color-border)' }}>
                  <div className="min-w-0">
                    <div className="font-semibold truncate flex items-center gap-1.5">
                      <Repeat className="h-3 w-3 shrink-0" /> {r.expenseName}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--color-ink-muted)' }}>
                      {r.frequency} · Next: {r.nextDueDate}
                    </div>
                  </div>
                  <Badge tone="accent">{formatINR(r.amount)}</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
