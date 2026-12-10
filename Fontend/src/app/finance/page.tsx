'use client';

import {
  CalendarRange,
  Download,
  FileSpreadsheet,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { SuperAdminSaasFinancePanel } from '@/components/finance/SuperAdminSaasFinancePanel';
import { AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { downloadExcelCsv } from '@/lib/exportCsv';
import { getVerifiedPortalRole } from '@/lib/rbac';
import { formatCurrency } from '@/lib/utils';
import { useAppSelector } from '@/store';
import { useGetFinanceSummaryQuery } from '@/store/api/pharmacyApi';
import type { FinancePeriodKey } from '@/types/schema';

const PERIODS: Array<{ id: FinancePeriodKey; label: string }> = [
  { id: 'day', label: 'Today (Day)' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom Dates' },
];

export default function FinancePnlPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getVerifiedPortalRole(auth);
  if (role === 'SUPER_ADMIN') {
    return (
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs print:hidden dark:border-slate-800 dark:bg-slate-900">
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            SaaS Subscription Profit &amp; Revenue Report
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Platform owner analytics for subscription settlements, MRR/ARR, plan revenue share &amp; gateway collections
          </p>
        </div>
        <SuperAdminSaasFinancePanel fullReport />
      </div>
    );
  }
  return <PharmacyFinancePnlView />;
}

function PharmacyFinancePnlView() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const isSuperAdmin = false;

  const [period, setPeriod] = useState<FinancePeriodKey>('month');
  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const [selectedBranch, setSelectedBranch] = useState<string>(isSuperAdmin ? '' : activeBranchId || '');
  const [customStart, setCustomStart] = useState<string>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [medSearch, setMedSearch] = useState('');

  const effectiveTenantId = isSuperAdmin ? selectedTenant || undefined : activeTenantId;

  const { data, isLoading, isFetching, refetch } = useGetFinanceSummaryQuery(
    {
      period,
      startDate: period === 'custom' ? customStart : undefined,
      endDate: period === 'custom' ? customEnd : undefined,
      tenantId: effectiveTenantId,
      branchId: selectedBranch || undefined,
    },
    { refetchOnMountOrArgChange: true }
  );

  const pnl = data?.period_pnl;
  const benchmarks = data?.benchmarks;
  const series = data?.series ?? [];
  const marginByCategory = data?.margin_by_category ?? [];
  const marginByMedicine = useMemo(
    () => data?.margin_by_medicine ?? [],
    [data?.margin_by_medicine]
  );
  const taxSummary = data?.tax_summary;
  const expenseCategories = data?.expense_by_category ?? [];
  const tenantBreakdown = data?.tenant_breakdown ?? [];
  const tenants = data?.tenants ?? [];
  const branches = data?.branches ?? [];

  const filteredMedicines = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    if (!q) return marginByMedicine;
    return marginByMedicine.filter(
      (m) =>
        m.medicine_name.toLowerCase().includes(q) ||
        m.generic_name.toLowerCase().includes(q) ||
        m.category_name.toLowerCase().includes(q)
    );
  }, [marginByMedicine, medSearch]);

  const netProfitNum = Number(pnl?.net_profit || 0);
  const isProfitable = netProfitNum >= 0;

  const handleExportCsv = () => {
    if (!pnl || !data) return;
    const rows: Array<Array<string | number>> = [
      ['PROFIT & LOSS STATEMENT', data.pharmacy_name, `${data.start_date} to ${data.end_date}`],
      ['Gross Sales (Subtotal)', pnl.gross_sales, ''],
      ['Less: Discounts Given', pnl.discounts_given, ''],
      ['Plus: Tax / VAT Collected', pnl.tax_collected, ''],
      ['Net Sales', pnl.net_sales, ''],
      ['Less: Customer Returns / Refunds', pnl.sales_returns_total, ''],
      ['Net Revenue', pnl.net_revenue, ''],
      ['Less: Cost of Goods Sold (COGS)', pnl.cogs, ''],
      ['Gross Profit', pnl.gross_profit, `${pnl.gross_margin_pct}%`],
      ['Less: Operating Expenses', pnl.operating_expenses, ''],
      ['Less: Stock Wastage & Expiry Loss', pnl.wastage_loss, ''],
      ['NET PROFIT / (LOSS)', pnl.net_profit, `${pnl.net_margin_pct}%`],
      [],
      ['GROSS MARGIN BY MEDICINE', 'Category', 'Units Sold / Revenue / COGS / Profit / Margin%'],
      ...filteredMedicines.map((m) => [
        `${m.medicine_name} (${m.generic_name})`,
        `${m.category_name} | Qty: ${m.units_sold}`,
        `Rev: ${m.revenue} | COGS: ${m.cogs} | Profit: ${m.gross_profit} (${m.margin_pct}%)`,
      ]),
    ];
    downloadExcelCsv(
      `pnl-report-${data.start_date}-to-${data.end_date}.csv`,
      ['Line Item', 'Amount / Detail', 'Margin / Notes'],
      rows
    );
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs print:hidden dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Profit &amp; Loss (P&amp;L) and Financial Reports
            </h1>
            <Badge variant={isProfitable ? 'success' : 'danger'}>
              {isProfitable ? 'Profitable' : 'Net Loss'}
            </Badge>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {data?.pharmacy_name || 'Workspace'} · Revenue vs COGS, Operating Expenses, Wastage Loss, Tax/VAT &amp; Gross Margin
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={handleExportCsv}>
            <Download className="h-3.5 w-3.5" />
            Export Excel (CSV)
          </Button>
          <Button type="button" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Print-Only Header */}
      <div className="hidden border-b border-slate-300 pb-3 print:block">
        <h1 className="text-xl font-bold">{data?.pharmacy_name || 'PharmaCloud'} — Financial P&amp;L Report</h1>
        <p className="text-xs text-slate-600">
          Period: {data?.start_date} to {data?.end_date} · Generated {new Date().toLocaleString()}
        </p>
      </div>

      {/* Filter Bar & Sub-Navigation */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 print:hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className={`cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  period === p.id
                    ? 'bg-white text-purple-700 shadow-2xs dark:bg-slate-800 dark:text-purple-300'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSuperAdmin && tenants.length > 0 && (
              <select
                value={selectedTenant}
                onChange={(e) => {
                  setSelectedTenant(e.target.value);
                  setSelectedBranch('');
                }}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Pharmacies</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.pharmacy_name}
                  </option>
                ))}
              </select>
            )}

            {branches.length > 0 && (
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-purple-50/60 px-3 py-2 text-xs dark:bg-purple-950/30">
            <span className="flex items-center gap-1.5 font-semibold text-purple-800 dark:text-purple-300">
              <CalendarRange className="h-3.5 w-3.5" />
              Select Date Range:
            </span>
            <Input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-8 w-40 bg-white text-xs dark:bg-slate-900"
            />
            <span className="text-slate-400">to</span>
            <Input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-8 w-40 bg-white text-xs dark:bg-slate-900"
            />
          </div>
        )}

        {/* Finance Module Quick Tabs */}
        <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <Link href="/finance/expenses">
            <Button size="sm" variant="outline" className="h-8 text-xs">
              <Receipt className="h-3.5 w-3.5 text-rose-500" />
              Operating Expenses
            </Button>
          </Link>
          <Link href="/finance/supplier-ledger">
            <Button size="sm" variant="outline" className="h-8 text-xs">
              <Truck className="h-3.5 w-3.5 text-amber-500" />
              Supplier Ledger &amp; Aging ({formatCurrency(pnl?.supplier_payable_due || '0')})
            </Button>
          </Link>
          <Link href="/finance/patient-dues">
            <Button size="sm" variant="outline" className="h-8 text-xs">
              <Users className="h-3.5 w-3.5 text-sky-500" />
              Patient Baki Ledger ({formatCurrency(pnl?.patient_baki_due || '0')})
            </Button>
          </Link>
          <Link href="/finance/shift-closing">
            <Button size="sm" variant="outline" className="h-8 text-xs">
              <Wallet className="h-3.5 w-3.5 text-emerald-500" />
              Cashier Shift Closing
            </Button>
          </Link>
        </div>
      </div>

      {/* 4 Period Sales Benchmarks Strip */}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {(['day', 'week', 'month', 'year'] as const).map((key) => {
          const bm = benchmarks?.[key];
          const prof = Number(bm?.net_profit || 0);
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPeriod(key)}
              className={`cursor-pointer rounded-2xl border p-4 text-left transition ${
                period === key
                  ? 'border-purple-500 bg-purple-50/40 dark:bg-purple-950/30'
                  : 'border-slate-200/80 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider text-slate-500">
                  {bm?.label || key}
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {bm?.orders_count ?? 0} orders
                </span>
              </div>
              <p className="font-display mt-1 text-xl font-extrabold tabular-nums">
                {isLoading ? '—' : formatCurrency(bm?.net_revenue || '0')}
              </p>
              <p
                className={`mt-1 flex items-center gap-1 text-xs font-semibold tabular-nums ${
                  prof >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {prof >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {prof >= 0 ? 'Net Profit' : 'Net Loss'}: {formatCurrency(Math.abs(prof))}
              </p>
            </button>
          );
        })}
      </div>

      {/* Formal Income Statement + Trend Chart */}
      <div className="grid gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileSpreadsheet className="h-4 w-4 text-purple-600" />
              Profit &amp; Loss Statement
            </CardTitle>
            <CardDescription>
              {data?.start_date || '—'} to {data?.end_date || '—'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-slate-100 text-sm tabular-nums dark:divide-slate-800">
              <div className="flex justify-between py-2">
                <dt className="text-slate-600 dark:text-slate-300">Gross Sales (Subtotal)</dt>
                <dd className="font-mono font-semibold">{formatCurrency(pnl?.gross_sales || '0')}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Less: Discounts Given</dt>
                <dd className="font-mono text-amber-600">-{formatCurrency(pnl?.discounts_given || '0')}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Plus: Tax / VAT Collected</dt>
                <dd className="font-mono text-slate-700 dark:text-slate-300">
                  +{formatCurrency(pnl?.tax_collected || '0')}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Less: Customer Returns / Refunds</dt>
                <dd className="font-mono text-rose-600">-{formatCurrency(pnl?.sales_returns_total || '0')}</dd>
              </div>
              <div className="flex justify-between bg-slate-50/80 px-2 py-2.5 font-bold dark:bg-slate-800/40">
                <dt>Net Pharmacy Revenue</dt>
                <dd className="font-mono text-purple-700 dark:text-purple-300">
                  {formatCurrency(pnl?.net_revenue || '0')}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-600 dark:text-slate-300">Less: Cost of Goods Sold (COGS)</dt>
                <dd className="font-mono text-amber-600">-{formatCurrency(pnl?.cogs || '0')}</dd>
              </div>
              <div className="flex justify-between bg-emerald-50/40 px-2 py-2.5 font-bold dark:bg-emerald-950/20">
                <dt>Gross Profit ({pnl?.gross_margin_pct ?? 0}% margin)</dt>
                <dd className="font-mono text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(pnl?.gross_profit || '0')}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-600 dark:text-slate-300">Less: Operating Expenses (Rent, Salaries, etc.)</dt>
                <dd className="font-mono text-rose-600">-{formatCurrency(pnl?.operating_expenses || '0')}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-600 dark:text-slate-300">Less: Wastage &amp; Expiry Write-Off</dt>
                <dd className="font-mono text-rose-600">-{formatCurrency(pnl?.wastage_loss || '0')}</dd>
              </div>
              <div
                className={`flex justify-between rounded-b-xl px-2 py-3 text-base font-extrabold ${
                  isProfitable
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                <dt>{isProfitable ? 'NET PROFIT' : 'NET LOSS'} ({pnl?.net_margin_pct ?? 0}%)</dt>
                <dd className="font-mono">{formatCurrency(pnl?.net_profit || '0')}</dd>
              </div>
              {isSuperAdmin && (
                <div className="flex justify-between py-2.5 text-xs">
                  <dt className="font-semibold text-purple-700 dark:text-purple-300">
                    SaaS Subscription Revenue Collected
                  </dt>
                  <dd className="font-mono font-bold text-purple-700 dark:text-purple-300">
                    {formatCurrency(pnl?.saas_subscription_revenue || '0')}
                  </dd>
                </div>
              )}
            </dl>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader>
            <CardTitle className="text-base">Revenue, COGS, Expenses &amp; Net Profit Trend</CardTitle>
            <CardDescription>
              Daily / Monthly / Intraday breakdown for selected filter period
            </CardDescription>
          </CardHeader>
          <CardContent className="h-80">
            {series.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No transactions in selected date range.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={series}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                  <XAxis dataKey="label" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid rgba(148, 163, 184, 0.25)',
                      backgroundColor: 'rgba(15, 23, 42, 0.94)',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="revenue" name="Revenue" fill="#9333ea" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="cogs" name="COGS" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expenses" name="OpEx" fill="#ef4444" radius={[6, 6, 0, 0]} />
                  <Line
                    type="monotone"
                    dataKey="net_profit"
                    name="Net Profit/Loss"
                    stroke="#10b981"
                    strokeWidth={2.5}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Tax/VAT Summary + Operating Expense Breakdown + Margin by Category */}
      <div className="grid gap-6 lg:grid-cols-3">
        <AceternitySpotlightCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Tax / VAT &amp; Payment Summary</CardTitle>
            <CardDescription>
              Effective Tax Rate: {taxSummary?.effective_tax_rate_pct ?? 0}% across{' '}
              {taxSummary?.orders_count ?? 0} orders
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs tabular-nums">
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/40">
              <div>
                <p className="text-slate-500">Taxable Sales</p>
                <p className="font-mono text-sm font-bold">
                  {formatCurrency(taxSummary?.gross_taxable_sales || '0')}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Total Tax / VAT</p>
                <p className="font-mono text-sm font-bold text-purple-600 dark:text-purple-400">
                  {formatCurrency(taxSummary?.total_tax_collected || '0')}
                </p>
              </div>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {(taxSummary?.by_payment_method ?? []).map((pm) => (
                <div key={pm.method} className="flex items-center justify-between py-2">
                  <span>
                    <strong className="font-semibold">{pm.method.replace(/_/g, ' ')}</strong> ({pm.count})
                  </span>
                  <span className="font-mono font-semibold">{formatCurrency(pm.total)}</span>
                </div>
              ))}
              {(taxSummary?.by_payment_method?.length ?? 0) === 0 && (
                <p className="py-4 text-center text-slate-500">No sales in this period.</p>
              )}
            </div>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-base">Expense Breakdown</CardTitle>
              <CardDescription>Operating costs reducing net profit</CardDescription>
            </div>
            <Link href="/finance/expenses" className="print:hidden">
              <Button size="sm" variant="outline" className="h-7 text-xs">
                Manage
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
            {expenseCategories.map((ec) => (
              <div key={ec.category} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold">{ec.label}</p>
                  <p className="text-[11px] text-slate-400">{ec.count} entry(s)</p>
                </div>
                <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                  {formatCurrency(ec.total)}
                </span>
              </div>
            ))}
            {expenseCategories.length === 0 && (
              <p className="py-6 text-center text-slate-500">
                No operating expenses logged in this period.
              </p>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Gross Margin by Category</CardTitle>
            <CardDescription>Revenue vs COGS margin per medicine category</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
            {marginByCategory.map((cat) => (
              <div key={cat.category_id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold">{cat.category_name}</p>
                  <p className="text-[11px] text-slate-400">
                    {cat.units_sold} units · COGS {formatCurrency(cat.cogs)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(cat.gross_profit)}
                  </p>
                  <p className="text-[10px] text-slate-500">{cat.margin_pct}% margin</p>
                </div>
              </div>
            ))}
            {marginByCategory.length === 0 && (
              <p className="py-6 text-center text-slate-500">No category sales in this period.</p>
            )}
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Super Admin Tenant Comparison */}
      {isSuperAdmin && tenantBreakdown.length > 0 && (
        <AceternitySpotlightCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">All Pharmacies Profit &amp; Loss Comparison</CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">Pharmacy</th>
                  <th className="px-3 py-2 text-right">Orders</th>
                  <th className="px-3 py-2 text-right">Net Revenue</th>
                  <th className="px-3 py-2 text-right">COGS</th>
                  <th className="px-3 py-2 text-right">Expenses</th>
                  <th className="px-3 py-2 text-right">Wastage</th>
                  <th className="px-3 py-2 text-right">SaaS Paid</th>
                  <th className="py-2 pl-3 text-right">Net Profit / Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {tenantBreakdown.map((t) => (
                  <tr key={t.tenant_id}>
                    <td className="py-2 pr-3 font-semibold">{t.pharmacy_name}</td>
                    <td className="px-3 py-2 text-right">{t.orders_count}</td>
                    <td className="px-3 py-2 text-right font-semibold">{formatCurrency(t.sales)}</td>
                    <td className="px-3 py-2 text-right text-amber-600">{formatCurrency(t.cogs)}</td>
                    <td className="px-3 py-2 text-right text-rose-600">{formatCurrency(t.expenses)}</td>
                    <td className="px-3 py-2 text-right text-rose-500">{formatCurrency(t.wastage)}</td>
                    <td className="px-3 py-2 text-right text-purple-600">{formatCurrency(t.saas_paid)}</td>
                    <td
                      className={`py-2 pl-3 text-right font-bold ${
                        t.is_profitable ? 'text-emerald-600' : 'text-rose-600'
                      }`}
                    >
                      {formatCurrency(t.net_profit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </AceternitySpotlightCard>
      )}

      {/* Gross Margin by Medicine Table */}
      <AceternitySpotlightCard>
        <CardHeader className="flex flex-col justify-between gap-3 pb-3 sm:flex-row sm:items-center">
          <div>
            <CardTitle className="text-base">Gross Margin by Medicine</CardTitle>
            <CardDescription>
              Selling revenue vs batch purchase cost (COGS) per medicine
            </CardDescription>
          </div>
          <div className="relative w-full print:hidden sm:w-72">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <Input
              value={medSearch}
              onChange={(e) => setMedSearch(e.target.value)}
              placeholder="Filter medicine, generic or category..."
              className="pl-9"
            />
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Medicine</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2 text-right">Units Sold</th>
                <th className="px-3 py-2 text-right">Sales Revenue</th>
                <th className="px-3 py-2 text-right">COGS</th>
                <th className="px-3 py-2 text-right">Gross Profit</th>
                <th className="py-2 pl-3 text-right">Margin %</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {filteredMedicines.map((m) => (
                <tr key={m.medicine_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{m.medicine_name}</p>
                    <p className="text-[11px] text-slate-400">{m.generic_name}</p>
                  </td>
                  <td className="px-3 py-2.5">{m.category_name}</td>
                  <td className="px-3 py-2.5 text-right font-mono">{m.units_sold}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold">
                    {formatCurrency(m.revenue)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-amber-600">
                    {formatCurrency(m.cogs)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(m.gross_profit)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Badge variant={m.margin_pct >= 20 ? 'success' : 'warning'}>
                      {m.margin_pct}%
                    </Badge>
                  </td>
                </tr>
              ))}
              {filteredMedicines.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500">
                    No medicine sales found for this period.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </AceternitySpotlightCard>
    </div>
  );
}
