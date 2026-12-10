'use client';

import {
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  Layers,
  Printer,
  RefreshCw,
  ScrollText,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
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
import { downloadExcelCsv } from '@/lib/exportCsv';
import { formatCurrency } from '@/lib/utils';
import { useGetFinanceSummaryQuery } from '@/store/api/pharmacyApi';
import type { FinancePeriodKey } from '@/types/schema';

interface SuperAdminSaasFinancePanelProps {
  fullReport?: boolean;
}

const PERIOD_OPTIONS: Array<{ id: FinancePeriodKey; label: string }> = [
  { id: 'day', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'year', label: 'This Year' },
  { id: 'custom', label: 'Custom' },
];

const PLAN_PIE_COLORS = ['#9333ea', '#10b981', '#6366f1', '#0ea5e9', '#f59e0b', '#ec4899'];

const CHART_TOOLTIP_STYLE = {
  borderRadius: '12px',
  border: '1px solid rgba(148, 163, 184, 0.25)',
  backgroundColor: 'rgba(15, 23, 42, 0.95)',
  color: '#f8fafc',
  fontSize: '12px',
  boxShadow: '0 12px 28px rgba(2, 6, 23, 0.35)',
};

export function SuperAdminSaasFinancePanel({ fullReport = false }: SuperAdminSaasFinancePanelProps) {
  const [period, setPeriod] = useState<FinancePeriodKey>('month');
  const [customStart, setCustomStart] = useState<string>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState<string>(() => new Date().toISOString().slice(0, 10));

  const { data, isLoading, isFetching, refetch } = useGetFinanceSummaryQuery(
    {
      period,
      startDate: period === 'custom' ? customStart : undefined,
      endDate: period === 'custom' ? customEnd : undefined,
    },
    { refetchOnMountOrArgChange: true }
  );

  const saas = data?.saas_analytics;
  const benchmarks = saas?.benchmarks;
  const summary = saas?.period_summary;
  const series = saas?.series ?? [];
  const planRevenue = saas?.revenue_by_plan ?? [];
  const gatewayRevenue = saas?.revenue_by_gateway ?? [];
  const subscriberBreakdown = saas?.subscriber_breakdown ?? [];

  const totalPlanPaid = planRevenue.reduce((acc, row) => acc + Number(row.paid_revenue || 0), 0);
  const pieData = planRevenue
    .filter((p) => p.paid_revenue > 0 || p.active_count > 0)
    .map((p) => ({
      ...p,
      chartValue: p.paid_revenue > 0 ? p.paid_revenue : p.active_count,
    }));

  const netProfitNum = Number(summary?.net_profit || 0);
  const isProfitable = netProfitNum >= 0;

  const quickBenchmarks: Array<{
    key: 'day' | 'week' | 'month' | 'year';
    title: string;
    accent: string;
  }> = [
    { key: 'day', title: "Today's SaaS Profit", accent: 'border-l-purple-500' },
    { key: 'week', title: 'This Week SaaS Profit', accent: 'border-l-indigo-500' },
    { key: 'month', title: 'This Month SaaS Profit', accent: 'border-l-sky-500' },
    { key: 'year', title: 'This Year SaaS Profit', accent: 'border-l-emerald-500' },
  ];

  const handleExportCsv = () => {
    if (!saas || !summary) return;
    downloadExcelCsv(
      `saas-subscription-profit-${saas.start_date}-to-${saas.end_date}.csv`,
      [
        'Pharmacy Name',
        'Subdomain',
        'Current Plan',
        'Billing Cycle',
        'Status',
        'Paid Invoices',
        'Paid Revenue (BDT)',
        'Pending (BDT)',
        'Refunded (BDT)',
        'Net SaaS Profit (BDT)',
      ],
      [
        ...subscriberBreakdown.map((r) => [
          r.pharmacy_name,
          r.slug_subdomain,
          r.plan_name,
          r.billing_cycle,
          r.subscription_status,
          r.invoices_count,
          r.paid_revenue,
          r.pending_amount,
          r.refunded_loss,
          r.net_profit,
        ]),
        [],
        [
          'PERIOD TOTAL',
          `${saas.start_date} to ${saas.end_date}`,
          `MRR: ${summary.mrr_estimate}`,
          `ARR: ${summary.arr_estimate}`,
          `Collection: ${summary.collection_rate_pct}%`,
          summary.paid_invoices_count,
          summary.paid_revenue,
          summary.pending_amount,
          summary.refunded_loss,
          summary.net_profit,
        ],
      ]
    );
  };

  return (
    <section className="space-y-5">
      {/* Executive SaaS Filter Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs print:hidden dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                <Sparkles className="h-4 w-4" />
              </span>
              <h2 className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
                SaaS Subscription Revenue &amp; Profit Analytics
              </h2>
              <Badge variant={isProfitable ? 'success' : 'danger'} className="text-[11px]">
                Period Net Profit: {formatCurrency(summary?.net_profit || '0')}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Platform subscription billing profit across Today, This Week, This Month &amp; This Year · Recurring MRR &amp; Plan performance
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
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

            {fullReport ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleExportCsv}
                  className="h-9 rounded-xl"
                >
                  <Download className="h-3.5 w-3.5" />
                  Excel CSV
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => window.print()}
                  className="h-9 rounded-xl bg-purple-600 text-white hover:bg-purple-500"
                >
                  <Printer className="h-3.5 w-3.5" />
                  Print / PDF
                </Button>
              </>
            ) : (
              <Link href="/finance">
                <Button
                  size="sm"
                  className="h-9 rounded-xl bg-purple-600 text-white hover:bg-purple-500"
                >
                  Full SaaS Profit Report
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            )}
          </div>
        </div>

        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-purple-200/70 bg-purple-50/40 px-3 py-2 text-xs dark:border-purple-900/50 dark:bg-purple-950/20">
            <span className="flex items-center gap-1.5 font-semibold text-purple-800 dark:text-purple-300">
              <CalendarRange className="h-3.5 w-3.5" />
              Custom Date Range:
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

        {/* 4 Benchmark Cards: Today / Week / Month / Year Subscription Profit */}
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {quickBenchmarks.map((item) => {
            const bm = benchmarks?.[item.key];
            const active = period === item.key;
            const bmProfit = Number(bm?.net_profit || 0);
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
                  <span className="rounded-full bg-purple-100/80 px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                    {isLoading ? '—' : `${bm?.paid_invoices_count ?? 0} paid`}
                  </span>
                </div>
                <p className="font-display mt-1.5 text-xl font-extrabold text-emerald-600 tabular-nums dark:text-emerald-400">
                  {isLoading ? '—' : formatCurrency(bmProfit)}
                </p>
                <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 tabular-nums">
                  <span>Pending: {formatCurrency(bm?.pending_amount || '0')}</span>
                  <span>New Subs: {bm?.new_subscriptions_count ?? 0}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Period SaaS Executive Metrics */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AceternitySpotlightCard
          spotlightColor="rgba(16, 185, 129, 0.09)"
          className="border-t-2 border-t-emerald-500"
        >
          <CardHeader className="p-4 pb-1">
            <CardDescription className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
              Net Subscription Profit
              <TrendingUp className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
              {isLoading ? '—' : formatCurrency(summary?.net_profit || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
            Settled: {formatCurrency(summary?.paid_revenue || '0')} · Refunded:{' '}
            {formatCurrency(summary?.refunded_loss || '0')}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="border-t-2 border-t-purple-500">
          <CardHeader className="p-4 pb-1">
            <CardDescription className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
              Est. Monthly Recurring (MRR)
              <Layers className="h-4 w-4 text-purple-600" />
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {isLoading ? '—' : formatCurrency(summary?.mrr_estimate || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
            Run-rate ARR: {formatCurrency(summary?.arr_estimate || '0')}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="border-t-2 border-t-amber-500">
          <CardHeader className="p-4 pb-1">
            <CardDescription className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
              Pending Subscription Dues
              <Clock className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold text-amber-600 tabular-nums dark:text-amber-400">
              {isLoading ? '—' : formatCurrency(summary?.pending_amount || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
            {summary?.pending_invoices_count ?? 0} pending · Collection:{' '}
            {summary?.collection_rate_pct ?? 100}%
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="border-t-2 border-t-sky-500">
          <CardHeader className="p-4 pb-1">
            <CardDescription className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider">
              Active &amp; Trial Pharmacies
              <Users className="h-4 w-4 text-sky-600" />
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {isLoading ? '—' : summary?.active_subscribers_count ?? 0} Active
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-[11px] text-slate-500 tabular-nums">
            {summary?.trial_subscribers_count ?? 0} Trial ·{' '}
            {summary?.suspended_tenants_count ?? 0} Suspended
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Beautiful Gradient Area Chart + Plan Distribution Donut Chart */}
      <div className="grid gap-5 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-8">
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base">
                  Subscription Revenue &amp; Net Profit Curve
                </CardTitle>
                <CardDescription>
                  Settled SaaS subscription profit vs pending invoices ({saas?.start_date || '—'} to{' '}
                  {saas?.end_date || '—'})
                </CardDescription>
              </div>
              <Badge variant="outline" className="text-[11px] uppercase">
                {period}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="h-72">
            {series.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-slate-500">
                No subscription billing activity in this period.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={series} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="saasProfitGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.38} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="saasRevenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#9333ea" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#9333ea" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.16} />
                  <XAxis dataKey="label" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis fontSize={11} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="paid_revenue"
                    name="Paid Revenue (BDT)"
                    stroke="#9333ea"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#saasRevenueGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="net_profit"
                    name="Net Profit (BDT)"
                    stroke="#10b981"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#saasProfitGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pending_amount"
                    name="Pending (BDT)"
                    stroke="#f59e0b"
                    strokeWidth={1.75}
                    strokeDasharray="4 4"
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Revenue Share by Plan</CardTitle>
            <CardDescription>Active subscribers &amp; collected plan totals</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {pieData.length === 0 ? (
              <div className="flex h-48 items-center justify-center text-sm text-slate-500">
                No active plan subscriptions yet.
              </div>
            ) : (
              <div className="h-44">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={pieData}
                      dataKey="chartValue"
                      nameKey="plan_name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={72}
                      paddingAngle={3}
                    >
                      {pieData.map((entry, idx) => (
                        <Cell
                          key={entry.plan_id}
                          fill={PLAN_PIE_COLORS[idx % PLAN_PIE_COLORS.length]}
                        />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}

            <div className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
              {planRevenue.map((row, idx) => {
                const share =
                  totalPlanPaid > 0
                    ? Math.round((row.paid_revenue / totalPlanPaid) * 100)
                    : 0;
                return (
                  <div key={row.plan_id} className="flex items-center justify-between py-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: PLAN_PIE_COLORS[idx % PLAN_PIE_COLORS.length],
                        }}
                      />
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">
                          {row.plan_name}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {row.active_count} active · {share}% share
                        </p>
                      </div>
                    </div>
                    <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(row.paid_revenue)}
                    </span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Payment Gateway Mix + Quick SaaS Billing Links */}
      <div className="grid gap-4 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="h-4 w-4 text-purple-600" />
              SaaS Gateway Collection Mix
            </CardTitle>
            <CardDescription>Settled subscription revenue by gateway</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-xs tabular-nums">
            {gatewayRevenue.length === 0 ? (
              <p className="py-4 text-center text-slate-500">
                No settled gateway payments in this period.
              </p>
            ) : (
              gatewayRevenue.map((gw) => (
                <div
                  key={gw.gateway}
                  className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 dark:border-slate-800"
                >
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="font-semibold">{gw.gateway.replace(/_/g, ' ')}</span>
                    <Badge variant="outline" className="text-[10px]">
                      {gw.count} txn
                    </Badge>
                  </div>
                  <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(gw.paid_revenue)}
                  </span>
                </div>
              ))
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="print:hidden lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">SaaS Monetization Controls</CardTitle>
            <CardDescription>Manage pricing tiers, invoices &amp; platform gateways</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2.5">
            <Link
              href="/subscriptions"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 p-3 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800"
            >
              <span className="flex items-center gap-2">
                <CreditCard className="h-4 w-4 text-purple-600" />
                Subscription Plans
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
            <Link
              href="/subscribers"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 p-3 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800"
            >
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4 text-indigo-600" />
                Subscribers
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
            <Link
              href="/billing"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 p-3 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800"
            >
              <span className="flex items-center gap-2">
                <ScrollText className="h-4 w-4 text-amber-600" />
                Billing &amp; Invoices
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
            <Link
              href="/payment-gateways"
              className="flex items-center justify-between rounded-xl border border-slate-200/80 p-3 text-xs font-semibold transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800"
            >
              <span className="flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-600" />
                Payment Gateways
              </span>
              <ArrowUpRight className="h-3.5 w-3.5 text-slate-400" />
            </Link>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Subscriber Subscription Profit Table */}
      <AceternitySpotlightCard>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Subscriber Subscription Profit Ledger
          </CardTitle>
          <CardDescription>
            Subscription payments, pending renewals &amp; net SaaS profit per pharmacy tenant ({saas?.start_date} –{' '}
            {saas?.end_date})
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Subscriber Pharmacy</th>
                <th className="px-3 py-2">Plan &amp; Cycle</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Paid Invoices</th>
                <th className="px-3 py-2 text-right">Paid Revenue</th>
                <th className="px-3 py-2 text-right">Pending</th>
                <th className="px-3 py-2 text-right">Refunded</th>
                <th className="py-2 pl-3 text-right">Net SaaS Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {subscriberBreakdown.map((row) => (
                <tr key={row.tenant_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">
                      {row.pharmacy_name}
                    </p>
                    <p className="font-mono text-[10px] text-slate-400">{row.slug_subdomain}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className="font-semibold">{row.plan_name}</span>{' '}
                    <span className="text-[11px] text-slate-400">({row.billing_cycle})</span>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge
                      variant={
                        row.subscription_status === 'ACTIVE'
                          ? 'success'
                          : row.subscription_status === 'TRIAL'
                          ? 'warning'
                          : 'danger'
                      }
                    >
                      {row.subscription_status}
                    </Badge>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono">{row.invoices_count}</td>
                  <td className="px-3 py-2.5 text-right font-mono font-semibold text-purple-600 dark:text-purple-400">
                    {formatCurrency(row.paid_revenue)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-amber-600">
                    {formatCurrency(row.pending_amount)}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-rose-600">
                    {formatCurrency(row.refunded_loss)}
                  </td>
                  <td className="py-2.5 pl-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(row.net_profit)}
                  </td>
                </tr>
              ))}
              {subscriberBreakdown.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-500">
                    No subscribers registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </AceternitySpotlightCard>
    </section>
  );
}
