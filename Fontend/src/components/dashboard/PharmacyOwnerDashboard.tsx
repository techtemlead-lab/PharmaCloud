'use client';

import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BellRing,
  Building2,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FolderTree,
  Globe,
  MapPin,
  Package,
  Pill,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';

import { DashboardFinancePanel } from '@/components/finance/DashboardFinancePanel';
import {
  AceternityActionDock,
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getVerifiedPortalRole } from '@/lib/rbac';
import { getTenantDisplayHost, getTenantStorefrontUrl } from '@/lib/subdomain';
import { daysUntilExpiry, formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useEvaluateSmartNotificationsMutation,
  useGetDashboardSummaryQuery,
  useRefillMedicationCourseMutation,
} from '@/store/api/pharmacyApi';

const BAR_PALETTE = ['#9333ea', '#7c3aed', '#6366f1', '#0ea5e9', '#10b981', '#a855f7'];

const CHART_TOOLTIP_STYLE = {
  borderRadius: '12px',
  border: '1px solid rgba(148, 163, 184, 0.25)',
  backgroundColor: 'rgba(15, 23, 42, 0.94)',
  color: '#f8fafc',
  fontSize: '12px',
  boxShadow: '0 10px 25px rgba(2, 6, 23, 0.35)',
};

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function PharmacyOwnerDashboard() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);
  const portalRole = getVerifiedPortalRole(auth);
  const [chartView, setChartView] = useState<'category' | 'rack'>('category');
  const [trendMode, setTrendMode] = useState<'pnl' | 'channel'>('pnl');

  const {
    data: summary,
    isLoading,
    isFetching,
    refetch,
  } = useGetDashboardSummaryQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId || undefined,
  });

  const [evaluateAlerts, { isLoading: isEvaluating }] = useEvaluateSmartNotificationsMutation();
  const [refillCourse, { isLoading: isRefilling }] = useRefillMedicationCourseMutation();

  const handleRunSmartAlerts = async () => {
    try {
      const res = await evaluateAlerts({ tenant: activeTenantId }).unwrap();
      toast.success(
        res.created_count > 0
          ? `Dispatched ${res.created_count} new 9-day refill notification(s).`
          : 'All due 9-day course notifications are already dispatched.'
      );
    } catch {
      toast.error('Sign in as pharmacy staff to run live smart alert evaluation.');
    }
  };

  const handleQuickRefill = async (courseId: string, remainingDays: number, patientName: string) => {
    const days = Math.min(10, remainingDays);
    if (days <= 0) return;
    try {
      await refillCourse({ id: courseId, additional_days: days }).unwrap();
      toast.success(`Refilled +${days} days for ${patientName}.`);
    } catch {
      toast.error('Failed to process course refill.');
    }
  };

  if (isLoading || !summary) {
    return (
      <div className="space-y-6">
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/70" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/70"
            />
          ))}
        </div>
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="h-72 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/70 lg:col-span-2" />
          <div className="h-72 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/70" />
        </div>
      </div>
    );
  }

  const {
    workspace,
    kpis,
    revenue_series,
    category_distribution,
    rack_zones,
    out_of_stock_medicines,
    low_stock_batches,
    active_courses,
    smart_notifications,
    recent_orders,
    upcoming_appointments,
  } = summary;

  const statusDot =
    workspace.account_status === 'ACTIVE'
      ? 'bg-emerald-400'
      : workspace.account_status === 'SUSPENDED'
      ? 'bg-rose-400'
      : 'bg-amber-400';

  const totalMedsSafe = Math.max(1, kpis.total_medicines);
  const healthyMeds = Math.max(
    0,
    kpis.total_medicines - kpis.low_stock_count - kpis.out_of_stock_count
  );
  const healthyPct = Math.round((healthyMeds / totalMedsSafe) * 100);
  const lowPct = Math.round((kpis.low_stock_count / totalMedsSafe) * 100);
  const outPct = Math.max(0, 100 - healthyPct - lowPct);

  const sevenDayRevenue = revenue_series.reduce(
    (sum, item) => sum + Number(item.posSales || 0) + Number(item.teleRx || 0),
    0
  );
  const totalCategoryUnits = category_distribution.reduce(
    (sum, item) => sum + Number(item.available_units || 0),
    0
  );
  const totalRackUnits = rack_zones.reduce((sum, item) => sum + Number(item.units || 0), 0);

  const financials = summary.financials ?? {
    gross_sales: kpis.total_pos_revenue,
    net_sales: kpis.total_pos_revenue,
    today_sales: kpis.today_pos_revenue,
    total_cogs: '0.00',
    today_cogs: '0.00',
    gross_profit: kpis.total_pos_revenue,
    today_profit: kpis.today_pos_revenue,
    profit_margin_pct: 0,
    total_discounts: '0.00',
    total_tax: '0.00',
    refunded_loss: '0.00',
    refunded_orders_count: 0,
    expired_stock_loss: '0.00',
    near_expiry_at_risk_value: '0.00',
    net_profit_after_loss: kpis.total_pos_revenue,
    stock_purchase_value: '0.00',
    stock_retail_value: '0.00',
    potential_stock_profit: '0.00',
    total_purchase_investment: '0.00',
    avg_order_value: '0.00',
    unpaid_due_amount: '0.00',
    pending_orders_count: 0,
  };
  const paymentBreakdown = summary.payment_breakdown ?? [];
  const topMedicines = summary.top_medicines ?? [];
  const totalLoss = Number(financials.expired_stock_loss) + Number(financials.refunded_loss);
  const netProfitNum = Number(financials.net_profit_after_loss);
  const todayProfitNum = Number(financials.today_profit);
  const isProfitable = netProfitNum >= 0;
  const totalPaymentCollected = paymentBreakdown.reduce((sum, p) => sum + Number(p.total || 0), 0);
  const trendSeries = revenue_series.map((d) => ({
    ...d,
    totalRevenue: Number(d.posSales || 0) + Number(d.teleRx || 0),
    cost: Number(d.cost ?? 0),
    profit: Number(d.profit ?? Number(d.posSales || 0)),
  }));
  const sevenDayCost = trendSeries.reduce((sum, item) => sum + item.cost, 0);
  const sevenDayProfit = trendSeries.reduce((sum, item) => sum + item.profit, 0);

  return (
    <div className="space-y-6">
      {/* Executive Obsidian Pharmacy Hero */}
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-6 xl:flex-row xl:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-500 to-violet-600 font-display text-xl font-bold text-white ring-2 ring-white/20 shadow-lg shadow-purple-500/25">
              {getInitials(workspace.pharmacy_name)}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-white/15 backdrop-blur-md">
                  <span className={`h-2 w-2 rounded-full ${statusDot}`} />
                  {workspace.account_status}
                </span>
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-white/90 backdrop-blur-md">
                  {workspace.plan_name}
                  {workspace.subscription_end_date
                    ? ` · Ends ${formatDate(workspace.subscription_end_date)}`
                    : ''}
                </span>
                <a
                  href={getTenantStorefrontUrl(workspace.slug_subdomain)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full border border-purple-400/30 bg-purple-500/20 px-2.5 py-0.5 font-mono text-[11px] text-purple-100 transition-colors hover:bg-purple-500/30"
                >
                  <Globe className="h-3 w-3" />
                  {getTenantDisplayHost(workspace.slug_subdomain)}
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                {workspace.pharmacy_name}
              </h1>
              <p className="max-w-2xl text-xs text-slate-300 sm:text-sm">
                {workspace.tagline ||
                  'Unified command center for counter POS billing, rack inventory, clinical E-Prescriptions, and 9-day medication course automation.'}
              </p>
            </div>
          </div>

          {/* Right Pulse + Primary Actions */}
          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Today Sales</p>
                <p className="mt-0.5 font-display text-sm font-bold text-purple-300">
                  {formatCurrency(financials.today_sales)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Today Profit</p>
                <p
                  className={`mt-0.5 font-display text-sm font-bold ${
                    todayProfitNum >= 0 ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {formatCurrency(financials.today_profit)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total Orders</p>
                <p className="mt-0.5 font-display text-sm font-bold text-white">{kpis.total_orders}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Unread Alerts</p>
                <p className="mt-0.5 font-display text-sm font-bold text-amber-300">
                  {kpis.unread_smart_notifications_count}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                disabled={isFetching}
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                {isFetching ? 'Syncing...' : 'Refresh'}
              </Button>
              <a
                href={getTenantStorefrontUrl(workspace.slug_subdomain)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
                >
                  Storefront
                  <ExternalLink className="h-3.5 w-3.5" />
                </Button>
              </a>
              <Link href="/pos">
                <Button
                  size="sm"
                  className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
                >
                  <ShoppingCart className="h-4 w-4" />
                  Open POS Terminal
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {!auth.isAuthenticated && (
        <div className="flex flex-col justify-between gap-2 rounded-2xl border border-purple-200/80 bg-purple-50/70 px-4 py-3 text-xs text-purple-950 dark:border-purple-900/60 dark:bg-purple-950/35 dark:text-purple-200 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
            <span>
              Viewing <strong>Pharmacy Owner Demo Preview</strong>. Use the top Preview selector to switch roles, or sign in for live Django data.
            </span>
          </div>
          <Link href="/login">
            <Button size="sm" variant="outline" className="shrink-0 bg-white dark:bg-slate-900">
              Sign In
            </Button>
          </Link>
        </div>
      )}

      {/* 4 Executive Financial P&L + Capital KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href="/pos/orders" className="block">
          <AceternitySpotlightCard className="h-full border-t-2 border-t-purple-500 transition-transform hover:-translate-y-0.5">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Sales &amp; Revenue
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                  <TrendingUp className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="font-display text-2xl font-bold tabular-nums">
                {formatCurrency(financials.net_sales)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500 tabular-nums">
              <div className="flex items-center justify-between">
                <span>
                  Today:{' '}
                  <strong className="text-purple-600 dark:text-purple-400">
                    {formatCurrency(financials.today_sales)}
                  </strong>
                </span>
                <span>{kpis.total_orders} orders</span>
              </div>
              <p className="text-[11px] text-slate-400">
                Avg {formatCurrency(financials.avg_order_value)} · Disc {formatCurrency(financials.total_discounts)}
              </p>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/pos" className="block">
          <AceternitySpotlightCard
            spotlightColor={isProfitable ? 'rgba(16, 185, 129, 0.085)' : 'rgba(244, 63, 94, 0.085)'}
            className={`h-full border-t-2 transition-transform hover:-translate-y-0.5 ${
              isProfitable ? 'border-t-emerald-500' : 'border-t-rose-500'
            }`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Net Profit &amp; Margin
                </CardDescription>
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${
                    isProfitable
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400'
                      : 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400'
                  }`}
                >
                  {isProfitable ? <Wallet className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <CardTitle
                  className={`font-display text-2xl font-bold tabular-nums ${
                    isProfitable
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatCurrency(financials.net_profit_after_loss)}
                </CardTitle>
                <Badge variant={isProfitable ? 'success' : 'danger'} className="text-[10px]">
                  {financials.profit_margin_pct}% margin
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500 tabular-nums">
              <div className="flex items-center justify-between">
                <span>COGS: {formatCurrency(financials.total_cogs)}</span>
                <span>Gross: {formatCurrency(financials.gross_profit)}</span>
              </div>
              <p className="text-[11px] text-slate-400">
                After {formatCurrency(financials.expired_stock_loss)} expired write-off
              </p>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/inventory" className="block">
          <AceternitySpotlightCard
            spotlightColor="rgba(244, 63, 94, 0.085)"
            className="h-full border-t-2 border-t-rose-500 transition-transform hover:-translate-y-0.5"
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Loss &amp; Expiry Risk
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <ShieldAlert className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="font-display text-2xl font-bold text-rose-600 tabular-nums dark:text-rose-400">
                {formatCurrency(totalLoss)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500 tabular-nums">
              <div className="flex items-center justify-between">
                <span>Expired: {formatCurrency(financials.expired_stock_loss)}</span>
                <span>Refund: {formatCurrency(financials.refunded_loss)}</span>
              </div>
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                45d At-Risk Value: <strong>{formatCurrency(financials.near_expiry_at_risk_value)}</strong>
              </p>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/inventory/racks" className="block">
          <AceternitySpotlightCard
            spotlightColor="rgba(99, 102, 241, 0.085)"
            className="h-full border-t-2 border-t-indigo-500 transition-transform hover:-translate-y-0.5"
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Stock Capital &amp; Health
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                  <Package className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="font-display text-2xl font-bold tabular-nums">
                {formatCurrency(financials.stock_purchase_value)}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1.5 text-xs text-slate-500 tabular-nums">
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="bg-emerald-500" style={{ width: `${healthyPct}%` }} />
                <div className="bg-amber-500" style={{ width: `${lowPct}%` }} />
                <div className="bg-rose-500" style={{ width: `${outPct}%` }} />
              </div>
              <p className="flex items-center justify-between text-[11px]">
                <span>MRP: {formatCurrency(financials.stock_retail_value)}</span>
                <span className="text-rose-600">
                  {kpis.out_of_stock_count} out · {kpis.near_expiry_count} exp
                </span>
              </p>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>
      </div>

      {/* Multi-Period Sales, Profit & Loss Center (Day / Week / Month / Year / Custom) */}
      <DashboardFinancePanel
        mode={portalRole === 'STAFF' ? 'pharmacist' : 'owner'}
        tenantId={activeTenantId}
        branchId={activeBranchId || undefined}
      />

      {/* Aceternity Command Action Dock */}
      <AceternityActionDock
        layoutId="owner-action-dock"
        items={[
          { href: '/pos', label: 'POS Sale', icon: <ShoppingCart className="h-4 w-4" /> },
          {
            href: '/inventory',
            label: 'Inventory',
            icon: <Package className="h-4 w-4" />,
            iconClassName: 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300',
          },
          {
            href: '/patients',
            label: 'Courses',
            icon: <BellRing className="h-4 w-4" />,
            iconClassName: 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300',
          },
          {
            href: '/telemedicine',
            label: 'Telehealth',
            icon: <Stethoscope className="h-4 w-4" />,
            iconClassName: 'bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-300',
          },
          {
            href: '/branches',
            label: 'Branches',
            icon: <Building2 className="h-4 w-4" />,
            iconClassName: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300',
          },
          {
            href: '/subscriptions',
            label: 'Billing',
            icon: <CreditCard className="h-4 w-4" />,
            iconClassName: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300',
          },
        ]}
      />

      {/* Analytics Bento Row */}
      <div className="grid gap-5 lg:grid-cols-3">
        <AceternitySpotlightCard className="lg:col-span-2">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                {trendMode === 'pnl'
                  ? '7-Day Sales, Purchase Cost & Profit Trend'
                  : '7-Day POS & Telemedicine Dispensing Trend'}
              </CardTitle>
              <CardDescription className="tabular-nums">
                {trendMode === 'pnl' ? (
                  <>
                    7d Revenue:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {formatCurrency(sevenDayRevenue)}
                    </strong>{' '}
                    · Cost: {formatCurrency(sevenDayCost)} · Profit:{' '}
                    <strong className="text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(sevenDayProfit)}
                    </strong>
                  </>
                ) : (
                  <>
                    Combined 7-day volume:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">
                      {formatCurrency(sevenDayRevenue)}
                    </strong>
                  </>
                )}
              </CardDescription>
            </div>
            <AceternitySegmentedTabs
              layoutId="owner-trend-mode-tab"
              value={trendMode}
              onChange={setTrendMode}
              options={[
                { value: 'pnl', label: 'Profit & Loss' },
                { value: 'channel', label: 'POS vs Tele-Rx' },
              ]}
            />
          </CardHeader>
          <CardContent>
            <div className="mb-3 flex flex-wrap items-center gap-4 text-xs">
              {trendMode === 'pnl' ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-purple-600" />
                    Sales Revenue
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                    Purchase Cost (COGS)
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    Net Profit
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-purple-600" />
                    POS Sales
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                    Telemedicine E-Rx
                  </span>
                </>
              )}
            </div>
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {trendMode === 'pnl' ? (
                  <AreaChart
                    data={trendSeries}
                    margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="revPnlGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#9333ea" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#9333ea" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="profitPnlGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#10b981" stopOpacity={0.25} />
                        <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="day" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      formatter={(value) => formatCurrency(Number(value ?? 0))}
                    />
                    <Area
                      type="monotone"
                      dataKey="totalRevenue"
                      name="Sales Revenue"
                      stroke="#9333ea"
                      strokeWidth={2.2}
                      fill="url(#revPnlGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="cost"
                      name="Purchase Cost"
                      stroke="#f59e0b"
                      strokeWidth={2}
                      fill="transparent"
                    />
                    <Area
                      type="monotone"
                      dataKey="profit"
                      name="Net Profit"
                      stroke="#10b981"
                      strokeWidth={2.2}
                      fill="url(#profitPnlGrad)"
                    />
                  </AreaChart>
                ) : (
                  <AreaChart
                    data={trendSeries}
                    margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="posGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#9333ea" stopOpacity={0.32} />
                        <stop offset="95%" stopColor="#9333ea" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="teleGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="day" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={CHART_TOOLTIP_STYLE}
                      formatter={(value) => formatCurrency(Number(value ?? 0))}
                    />
                    <Area
                      type="monotone"
                      dataKey="posSales"
                      name="POS Sales"
                      stroke="#9333ea"
                      strokeWidth={2.2}
                      fill="url(#posGrad)"
                    />
                    <Area
                      type="monotone"
                      dataKey="teleRx"
                      name="Telemedicine E-Rx"
                      stroke="#6366f1"
                      strokeWidth={2.2}
                      fill="url(#teleGrad)"
                    />
                  </AreaChart>
                )}
              </ResponsiveContainer>
            </div>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard>
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle className="flex items-center gap-1.5 text-base">
                <FolderTree className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                Stock Distribution
              </CardTitle>
              <CardDescription className="tabular-nums">
                {chartView === 'category'
                  ? `${totalCategoryUnits} units across categories`
                  : `${totalRackUnits} units across rack zones`}
              </CardDescription>
            </div>
            <AceternitySegmentedTabs
              layoutId="owner-stock-chart-tab"
              value={chartView}
              onChange={setChartView}
              options={[
                { value: 'category', label: 'Category' },
                { value: 'rack', label: 'Rack' },
              ]}
            />
          </CardHeader>
          <CardContent>
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {chartView === 'category' ? (
                  <BarChart
                    data={category_distribution}
                    margin={{ top: 10, right: 10, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="name" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Bar dataKey="available_units" name="Units in Stock" radius={[8, 8, 0, 0]}>
                      {category_distribution.map((entry, idx) => (
                        <Cell
                          key={entry.id || entry.name}
                          fill={BAR_PALETTE[idx % BAR_PALETTE.length]}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart
                    data={rack_zones}
                    margin={{ top: 10, right: 10, left: -12, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.18} />
                    <XAxis dataKey="zone" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis allowDecimals={false} fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                    <Bar dataKey="units" name="Units" radius={[8, 8, 0, 0]}>
                      {rack_zones.map((entry, idx) => (
                        <Cell key={entry.zone} fill={BAR_PALETTE[idx % BAR_PALETTE.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Owner Business Intelligence Row: Top Profitable Medicines + Payment Channels */}
      <div className="grid gap-5 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                <BarChart3 className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base">Top Profitable Medicines</CardTitle>
                <CardDescription>Sales revenue vs purchase cost &amp; net margin</CardDescription>
              </div>
            </div>
            <Link href="/inventory/medicines">
              <Button variant="ghost" size="sm">
                Catalog <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="pt-4">
            {topMedicines.length === 0 ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 p-6 text-xs text-slate-500 dark:border-slate-800">
                <Pill className="h-4 w-4 text-purple-500" />
                No line-item sales recorded yet. Complete a POS checkout to view per-medicine margins.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:border-slate-800">
                      <th className="pb-2.5 pr-3">Medicine</th>
                      <th className="pb-2.5 pr-3 text-right">Units</th>
                      <th className="pb-2.5 pr-3 text-right">Sales</th>
                      <th className="pb-2.5 pr-3 text-right">Cost</th>
                      <th className="pb-2.5 pr-3 text-right">Profit</th>
                      <th className="pb-2.5 text-right">Margin</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {topMedicines.map((med) => (
                      <tr key={med.medicine_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-2.5 pr-3 font-medium text-slate-900 dark:text-slate-100">
                          {med.medicine_name}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-slate-600 dark:text-slate-300">
                          {med.units_sold}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-medium">
                          {formatCurrency(med.revenue)}
                        </td>
                        <td className="py-2.5 pr-3 text-right text-slate-500">
                          {formatCurrency(med.cost)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatCurrency(med.profit)}
                        </td>
                        <td className="py-2.5 text-right">
                          <Badge variant={med.margin_pct >= 20 ? 'success' : 'info'} className="text-[10px]">
                            {med.margin_pct}%
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-3.5 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CreditCard className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base">Payment Channels &amp; Balance Sheet</CardTitle>
                <CardDescription>Collections, receivables &amp; stock investment</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            {paymentBreakdown.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500 dark:border-slate-800">
                No payment transactions recorded yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {paymentBreakdown.map((ch) => {
                  const pct =
                    totalPaymentCollected > 0
                      ? Math.round((Number(ch.total) / totalPaymentCollected) * 100)
                      : 0;
                  return (
                    <div key={ch.method} className="space-y-1 text-xs tabular-nums">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-slate-700 dark:text-slate-200">
                          {ch.method.replace('_', ' ')}{' '}
                          <span className="text-slate-400">({ch.count})</span>
                        </span>
                        <span className="font-semibold">
                          {formatCurrency(ch.total)}{' '}
                          <span className="text-[11px] font-normal text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-purple-600 dark:bg-purple-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 border-t border-slate-100 pt-3.5 text-xs tabular-nums dark:border-slate-800">
              <div className="rounded-xl bg-slate-50/80 p-2.5 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Stock Invested</p>
                <p className="mt-0.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                  {formatCurrency(financials.total_purchase_investment)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50/80 p-2.5 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Potential Margin</p>
                <p className="mt-0.5 font-display text-sm font-bold text-emerald-600 dark:text-emerald-400">
                  +{formatCurrency(financials.potential_stock_profit)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-50/80 p-2.5 dark:bg-slate-800/50">
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Unpaid / Due</p>
                <p className="mt-0.5 font-display text-sm font-bold text-amber-600 dark:text-amber-400">
                  {formatCurrency(financials.unpaid_due_amount)}{' '}
                  <span className="text-[10px] font-normal text-slate-400">
                    ({financials.pending_orders_count})
                  </span>
                </p>
              </div>
              <div className="rounded-xl bg-slate-50/80 p-2.5 dark:bg-slate-800/50">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-400">
                  <Users className="h-3 w-3" /> Branches &amp; Team
                </p>
                <p className="mt-0.5 font-display text-sm font-bold text-slate-900 dark:text-white">
                  {kpis.total_branches}B · {kpis.active_staff_count}S · {kpis.total_patients}P
                </p>
              </div>
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* 3 Operational Command Panels */}
      <div className="grid gap-5 lg:grid-cols-3">
        {/* Panel 1: 9-Day Smart Refill Engine */}
        <AceternitySpotlightCard className="flex flex-col justify-between">
          <div>
            <CardHeader className="flex flex-row items-start justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60">
                  <CalendarCheck2 className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base">9-Day Smart Refill Engine</CardTitle>
                  <CardDescription>Automated course alerts &amp; refills</CardDescription>
                </div>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isEvaluating}
                onClick={handleRunSmartAlerts}
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                {isEvaluating ? 'Checking...' : 'Check Due'}
              </Button>
            </CardHeader>

            <CardContent className="space-y-3 pt-4">
              {smart_notifications.length === 0 && active_courses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  No active medication courses or due alerts right now.
                </div>
              ) : (
                <>
                  {smart_notifications.slice(0, 2).map((notif) => (
                    <div
                      key={notif.id}
                      className="space-y-1 rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/25"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-amber-950 dark:text-amber-200">
                          {notif.title}
                        </span>
                        <Badge variant={notif.is_read ? 'outline' : 'warning'}>
                          {notif.is_read ? 'Read' : 'New'}
                        </Badge>
                      </div>
                      <p className="text-slate-700 dark:text-slate-300">{notif.message}</p>
                    </div>
                  ))}

                  {active_courses.slice(0, 3).map((course) => {
                    const progressPct =
                      course.prescribed_days > 0
                        ? Math.min(
                            100,
                            Math.round((course.dispensed_days / course.prescribed_days) * 100)
                          )
                        : 0;
                    return (
                      <div
                        key={course.id}
                        className="space-y-2 rounded-xl border border-slate-100 p-3 text-xs dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate font-semibold">
                              {course.patient_name} · {course.medicine_name}
                            </p>
                            <p className="text-slate-500 tabular-nums">
                              Dispensed {course.dispensed_days}/{course.prescribed_days}d ·{' '}
                              <span className="text-emerald-600">{course.taken_count} Taken</span> /{' '}
                              <span className="text-rose-600">{course.missed_count} Missed</span>
                            </p>
                          </div>
                          {course.remaining_days > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isRefilling}
                              onClick={() =>
                                handleQuickRefill(
                                  course.id,
                                  course.remaining_days,
                                  course.patient_name
                                )
                              }
                            >
                              +{Math.min(10, course.remaining_days)}d
                            </Button>
                          )}
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </CardContent>
          </div>

          <CardContent className="pt-0">
            <Link href="/patients" className="block">
              <Button variant="ghost" size="sm" className="w-full justify-between">
                Manage All Courses &amp; Alerts
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardContent>
        </AceternitySpotlightCard>

        {/* Panel 2: Out-of-Stock & FEFO Rack Alerts */}
        <AceternitySpotlightCard className="flex flex-col justify-between">
          <div>
            <CardHeader className="flex flex-row items-start justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base">Stockout &amp; FEFO Rack Alerts</CardTitle>
                  <CardDescription>Zero-stock items &amp; expiring bins</CardDescription>
                </div>
              </div>
              <Link href="/inventory">
                <Button variant="ghost" size="sm">
                  Inventory <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>

            <CardContent className="space-y-2.5 pt-4">
              {out_of_stock_medicines.length === 0 && low_stock_batches.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 rounded-xl border border-dashed border-emerald-200 bg-emerald-50/40 p-6 text-center text-xs text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-emerald-300">
                  <CheckCircle2 className="h-5 w-5" />
                  All stocked medicines and rack batches look healthy.
                </div>
              ) : (
                <>
                  {out_of_stock_medicines.slice(0, 3).map((med) => (
                    <div
                      key={med.id}
                      className="flex items-center justify-between rounded-xl border border-rose-200/80 bg-rose-50/60 p-3 text-xs dark:border-rose-900/50 dark:bg-rose-950/20"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-rose-950 dark:text-rose-100">
                          {med.brand_name} {med.strength}
                        </p>
                        <p className="text-slate-500">
                          {med.category_name || 'Uncategorized'} · {med.generic_name}
                        </p>
                      </div>
                      <Badge variant={med.stock_status === 'OUT_OF_STOCK' ? 'danger' : 'warning'}>
                        {med.stock_status === 'OUT_OF_STOCK'
                          ? 'Out of Stock'
                          : `${med.total_available_qty ?? 0} left`}
                      </Badge>
                    </div>
                  ))}

                  {low_stock_batches.slice(0, 3).map((batch) => {
                    const daysLeft = daysUntilExpiry(batch.expiry_date);
                    return (
                      <div
                        key={batch.id}
                        className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-xs dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold">
                            {batch.medicine_name} ({batch.batch_number})
                          </p>
                          <p className="mt-0.5 flex items-center gap-1 text-slate-500">
                            <MapPin className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                            <span className="rounded bg-purple-50 px-1.5 py-0.5 font-mono text-[11px] text-purple-700 dark:bg-purple-950/50 dark:text-purple-300">
                              {batch.rack_location ?? 'Unassigned'}
                            </span>
                            <span>· Exp {formatDate(batch.expiry_date)}</span>
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Badge variant={batch.available_qty <= 25 ? 'warning' : 'outline'}>
                            {batch.available_qty} left
                          </Badge>
                          {daysLeft <= 45 && <Badge variant="danger">{daysLeft}d</Badge>}
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </CardContent>
          </div>

          <CardContent className="pt-0">
            <Link href="/inventory" className="block">
              <Button variant="ghost" size="sm" className="w-full justify-between">
                Open Full Rack &amp; Batch Map
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardContent>
        </AceternitySpotlightCard>

        {/* Panel 3: Live Orders & Telemedicine Queue */}
        <AceternitySpotlightCard className="flex flex-col justify-between">
          <div>
            <CardHeader className="flex flex-row items-start justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex items-start gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
                  <Receipt className="h-4 w-4" />
                </div>
                <div>
                  <CardTitle className="text-base">Recent Orders &amp; Consults</CardTitle>
                  <CardDescription>POS invoices, web orders &amp; queue</CardDescription>
                </div>
              </div>
              <Link href="/telemedicine">
                <Button variant="ghost" size="sm">
                  Consults <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>

            <CardContent className="space-y-3 pt-4">
              {recent_orders.length === 0 && upcoming_appointments.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                  No POS invoices or upcoming consultations yet.
                </div>
              ) : (
                <>
                  {recent_orders.slice(0, 3).map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-xs dark:border-slate-800"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-semibold">{order.invoice_no}</p>
                        <p className="truncate text-slate-500">
                          {order.patient_name} · {order.payment_method}
                        </p>
                      </div>
                      <div className="text-right tabular-nums">
                        <p className="font-bold">{formatCurrency(order.net_total)}</p>
                        <Badge variant={order.payment_status === 'PAID' ? 'success' : 'warning'}>
                          {order.payment_status}
                        </Badge>
                      </div>
                    </div>
                  ))}

                  {upcoming_appointments.slice(0, 2).map((appt) => (
                    <div
                      key={appt.id}
                      className="flex items-center justify-between rounded-xl border border-indigo-100/80 bg-indigo-50/40 p-3 text-xs dark:border-indigo-900/40 dark:bg-indigo-950/20"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{appt.patient_name}</p>
                        <p className="flex items-center gap-1 text-slate-500">
                          <CalendarClock className="h-3 w-3 text-indigo-500" />
                          {appt.doctor_name} · {formatDate(appt.scheduled_at, 'dd MMM, HH:mm')}
                        </p>
                      </div>
                      <Badge variant={appt.booking_status === 'COMPLETED' ? 'success' : 'info'}>
                        {appt.booking_status}
                      </Badge>
                    </div>
                  ))}
                </>
              )}
            </CardContent>
          </div>

          <CardContent className="pt-0">
            <Link href="/pos" className="block">
              <Button variant="ghost" size="sm" className="w-full justify-between">
                Open POS Billing &amp; Invoices
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardContent>
        </AceternitySpotlightCard>
      </div>
    </div>
  );
}
