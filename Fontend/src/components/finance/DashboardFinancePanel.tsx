'use client';

import {
  ArrowUpRight,
  CalendarRange,
  FileSpreadsheet,
  Receipt,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Truck,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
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

import { AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/lib/utils';
import { useGetFinanceSummaryQuery } from '@/store/api/pharmacyApi';
import type { FinancePeriodKey } from '@/types/schema';

interface DashboardFinancePanelProps {
  mode: 'super_admin' | 'owner' | 'pharmacist';
  tenantId?: string;
  branchId?: string;
}

const PERIOD_OPTIONS: Array<{ id: FinancePeriodKey; label: string }> = [
  { id: 'day', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
];

export function DashboardFinancePanel({ mode, tenantId, branchId }: DashboardFinancePanelProps) {
  const [period, setPeriod] = useState<FinancePeriodKey>('month');
  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const [customStart, setCustomStart] = useState<string>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const effectiveTenantId = mode === 'super_admin' ? selectedTenant || undefined : tenantId;

  const { data, isLoading, isFetching, refetch } = useGetFinanceSummaryQuery(
    {
      period,
      startDate: period === 'custom' ? customStart : undefined,
      endDate: period === 'custom' ? customEnd : undefined,
      tenantId: effectiveTenantId,
      branchId: mode === 'super_admin' ? undefined : branchId,
    },
    { refetchOnMountOrArgChange: true }
  );

  const benchmarks = data?.benchmarks;
  const pnl = data?.period_pnl;
  const series = data?.series ?? [];
  const tenants = data?.tenants ?? [];
  const tenantBreakdown = data?.tenant_breakdown ?? [];

  const netProfitNum = Number(pnl?.net_profit || 0);
  const isProfitable = netProfitNum >= 0;
  const totalLossExp = Number(pnl?.operating_expenses || 0) + Number(pnl?.wastage_loss || 0);

  const roleSubtitle =
    mode === 'super_admin'
      ? 'Platform-wide & per-pharmacy Revenue, COGS, Expenses, Loss & SaaS Billing'
      : mode === 'pharmacist'
      ? 'Counter & Dispensary Sales, Margin, Baki Collection & Shift Cash Summary'
      : 'Store Revenue, COGS, Operating Expenses, Wastage Loss & Net Profit';

  const quickBenchmarks: Array<{ key: 'day' | 'week' | 'month' | 'year'; title: string; accent: string }> = [
    { key: 'day', title: "Today's Sales", accent: 'border-l-purple-500' },
    { key: 'week', title: 'This Week Sales', accent: 'border-l-indigo-500' },
    { key: 'month', title: 'This Month Sales', accent: 'border-l-sky-500' },
    { key: 'year', title: 'This Year Sales', accent: 'border-l-emerald-500' },
  ];

  return (
    <section className="space-y-4">
      {/* Header & Interactive Period Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Financial Performance, Profit &amp; Loss
              </h2>
              <Badge variant={isProfitable ? 'success' : 'danger'} className="text-[11px]">
                {isProfitable ? 'Net Profit' : 'Net Loss'}: {formatCurrency(pnl?.net_profit || 0)}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{roleSubtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {mode === 'super_admin' && tenants.length > 0 && (
              <select
                value={selectedTenant}
                onChange={(e) => setSelectedTenant(e.target.value)}
                aria-label="Filter pharmacy tenant"
                className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-slate-800 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              >
                <option value="">All Pharmacies ({tenants.length})</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.pharmacy_name}
                  </option>
                ))}
              </select>
            )}

            <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950">
              {PERIOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                    period === opt.id
                      ? 'bg-white text-purple-700 shadow-2xs dark:bg-slate-800 dark:text-purple-300'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => refetch()}
              disabled={isFetching}
              className="h-9 rounded-xl"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            </Button>

            <Link href="/finance">
              <Button size="sm" className="h-9 rounded-xl bg-purple-600 text-white hover:bg-purple-500">
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Full P&amp;L Report
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </div>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-purple-200/70 bg-purple-50/40 px-3 py-2 text-xs dark:border-purple-900/50 dark:bg-purple-950/20">
            <span className="flex items-center gap-1.5 font-semibold text-purple-800 dark:text-purple-300">
              <CalendarRange className="h-3.5 w-3.5" />
              Custom Range:
            </span>
            <Input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="h-8 w-36 bg-white text-xs dark:bg-slate-900"
            />
            <span className="text-slate-400">to</span>
            <Input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="h-8 w-36 bg-white text-xs dark:bg-slate-900"
            />
          </div>
        )}

        {/* 4 Instant Benchmark Strip Cards (Today / Week / Month / Year) */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickBenchmarks.map((item) => {
            const bm = benchmarks?.[item.key];
            const active = period === item.key;
            const bmProfit = Number(bm?.net_profit || 0);
            const bmPositive = bmProfit >= 0;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setPeriod(item.key)}
                className={`cursor-pointer rounded-xl border border-l-4 p-3.5 text-left transition-all ${
                  item.accent
                } ${
                  active
                    ? 'border-purple-400 bg-purple-50/50 ring-1 ring-purple-300/60 dark:border-purple-600 dark:bg-purple-950/30 dark:ring-purple-700/40'
                    : 'border-slate-200/80 bg-slate-50/50 hover:border-slate-300 hover:bg-white dark:border-slate-800 dark:bg-slate-950/50 dark:hover:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {item.title}
                  </span>
                  <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {isLoading ? '—' : `${bm?.orders_count ?? 0} orders`}
                  </span>
                </div>
                <p className="font-display mt-1.5 text-xl font-extrabold text-slate-900 tabular-nums dark:text-slate-100">
                  {isLoading ? '—' : formatCurrency(bm?.net_revenue || '0')}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[11px] tabular-nums">
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      bmPositive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {bmPositive ? (
                      <TrendingUp className="h-3 w-3" />
                    ) : (
                      <TrendingDown className="h-3 w-3" />
                    )}
                    {bmPositive ? 'Profit' : 'Loss'}: {formatCurrency(Math.abs(bmProfit))}
                  </span>
                  {mode === 'super_admin' && Number(bm?.saas_subscription_revenue || 0) > 0 && (
                    <span className="text-purple-600 dark:text-purple-400">
                      SaaS: {formatCurrency(bm?.saas_subscription_revenue || '0')}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Filtered Period P&L Summary + Chart */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-5">
          <div className="grid grid-cols-2 gap-3">
            <AceternitySpotlightCard className="border-t-2 border-t-purple-500">
              <CardHeader className="p-4 pb-1">
                <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
                  Period Net Revenue
                </CardDescription>
                <CardTitle className="font-display text-lg font-bold tabular-nums">
                  {isLoading ? '—' : formatCurrency(pnl?.net_revenue || '0')}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
                Tax: {formatCurrency(pnl?.tax_collected || '0')} · Returns:{' '}
                {formatCurrency(pnl?.sales_returns_total || '0')}
              </CardContent>
            </AceternitySpotlightCard>

            <AceternitySpotlightCard className="border-t-2 border-t-amber-500">
              <CardHeader className="p-4 pb-1">
                <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
                  COGS (Purchase Cost)
                </CardDescription>
                <CardTitle className="font-display text-lg font-bold tabular-nums">
                  {isLoading ? '—' : formatCurrency(pnl?.cogs || '0')}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
                Gross Profit: {formatCurrency(pnl?.gross_profit || '0')} ({pnl?.gross_margin_pct ?? 0}%)
              </CardContent>
            </AceternitySpotlightCard>

            <AceternitySpotlightCard className="border-t-2 border-t-rose-500">
              <CardHeader className="p-4 pb-1">
                <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
                  Expenses &amp; Stock Loss
                </CardDescription>
                <CardTitle className="font-display text-lg font-bold text-rose-600 tabular-nums dark:text-rose-400">
                  {isLoading ? '—' : formatCurrency(totalLossExp)}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
                OpEx: {formatCurrency(pnl?.operating_expenses || '0')} · Wastage:{' '}
                {formatCurrency(pnl?.wastage_loss || '0')}
              </CardContent>
            </AceternitySpotlightCard>

            <AceternitySpotlightCard
              className={`border-t-2 ${isProfitable ? 'border-t-emerald-500' : 'border-t-rose-600'}`}
            >
              <CardHeader className="p-4 pb-1">
                <CardDescription className="text-[11px] font-semibold uppercase tracking-wider">
                  {isProfitable ? 'Period Net Profit' : 'Period Net Loss'}
                </CardDescription>
                <CardTitle
                  className={`font-display text-lg font-bold tabular-nums ${
                    isProfitable
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isLoading ? '—' : formatCurrency(pnl?.net_profit || '0')}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
                Net Margin: {pnl?.net_margin_pct ?? 0}%
                {mode === 'super_admin'
                  ? ` · SaaS: ${formatCurrency(pnl?.saas_subscription_revenue || '0')}`
                  : ''}
              </CardContent>
            </AceternitySpotlightCard>
          </div>

          {/* Accounting Shortcuts Strip */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2">
            <Link
              href="/finance/expenses"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex items-center gap-2">
                <Receipt className="h-3.5 w-3.5 text-rose-500" />
                Expenses
              </span>
              <span className="font-mono text-[11px] text-slate-500">
                {formatCurrency(pnl?.operating_expenses || '0')}
              </span>
            </Link>
            <Link
              href="/finance/supplier-ledger"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex items-center gap-2">
                <Truck className="h-3.5 w-3.5 text-amber-500" />
                Supplier Due
              </span>
              <span className="font-mono text-[11px] text-amber-600 dark:text-amber-400">
                {formatCurrency(pnl?.supplier_payable_due || '0')}
              </span>
            </Link>
            <Link
              href="/finance/patient-dues"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex items-center gap-2">
                <Users className="h-3.5 w-3.5 text-sky-500" />
                Patient Baki
              </span>
              <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                {formatCurrency(pnl?.patient_baki_due || '0')}
              </span>
            </Link>
            <Link
              href="/finance/shift-closing"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="flex items-center gap-2">
                <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                Shift Closing
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </div>
        </div>

        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">Revenue vs COGS &amp; Net Profit / Loss</CardTitle>
                <CardDescription>
                  {data?.pharmacy_name || 'Workspace'} ({data?.start_date || '—'} to{' '}
                  {data?.end_date || '—'})
                </CardDescription>
              </div>
              <Badge variant="outline" className="text-[11px] uppercase">
                {period}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="h-64">
            {series.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No financial transactions recorded in this period.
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
                  <Bar dataKey="revenue" name="Revenue (BDT)" fill="#9333ea" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="cogs" name="COGS (BDT)" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="expenses" name="OpEx (BDT)" fill="#ef4444" radius={[6, 6, 0, 0]} />
                  <Line
                    type="monotone"
                    dataKey="net_profit"
                    name="Net Profit/Loss"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Super Admin All-Pharmacy P&L Leaderboard */}
      {mode === 'super_admin' && !selectedTenant && tenantBreakdown.length > 0 && (
        <AceternitySpotlightCard>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Pharmacy-Wise Sales, Profit &amp; Loss Breakdown</CardTitle>
            <CardDescription>
              Period comparison across onboarded pharmacies ({data?.start_date} – {data?.end_date})
            </CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">Pharmacy</th>
                  <th className="px-3 py-2 text-right">Orders</th>
                  <th className="px-3 py-2 text-right">Net Sales</th>
                  <th className="px-3 py-2 text-right">COGS</th>
                  <th className="px-3 py-2 text-right">Expenses &amp; Loss</th>
                  <th className="px-3 py-2 text-right">SaaS Paid</th>
                  <th className="py-2 pl-3 text-right">Net Profit / Loss</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
                {tenantBreakdown.map((row) => (
                  <tr key={row.tenant_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <button
                        type="button"
                        onClick={() => setSelectedTenant(row.tenant_id)}
                        className="cursor-pointer font-semibold text-slate-900 hover:text-purple-600 dark:text-slate-100"
                      >
                        {row.pharmacy_name}
                      </button>
                      <p className="font-mono text-[10px] text-slate-400">{row.slug_subdomain}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right">{row.orders_count}</td>
                    <td className="px-3 py-2.5 text-right font-semibold">{formatCurrency(row.sales)}</td>
                    <td className="px-3 py-2.5 text-right text-amber-600 dark:text-amber-400">
                      {formatCurrency(row.cogs)}
                    </td>
                    <td className="px-3 py-2.5 text-right text-rose-600 dark:text-rose-400">
                      {formatCurrency(Number(row.expenses) + Number(row.wastage))}
                    </td>
                    <td className="px-3 py-2.5 text-right text-purple-600 dark:text-purple-400">
                      {formatCurrency(row.saas_paid)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-bold">
                      <span
                        className={
                          row.is_profitable
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }
                      >
                        {formatCurrency(row.net_profit)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </AceternitySpotlightCard>
      )}
    </section>
  );
}
