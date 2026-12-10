'use client';

import {
  Activity,
  ArrowUpRight,
  Building2,
  CreditCard,
  GitBranch,
  Globe,
  Layers,
  ScrollText,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserCog,
  Users,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';

import { SuperAdminSaasFinancePanel } from '@/components/finance/SuperAdminSaasFinancePanel';
import {
  AceternityActionDock,
  AceternityObsidianBanner,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetSubscriptionPlansQuery,
  useGetSuperAdminOverviewQuery,
} from '@/store/api/pharmacyApi';

export function SuperAdminDashboard() {
  const auth = useAppSelector((state) => state.auth);
  const { data: overview, isLoading } = useGetSuperAdminOverviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const { data: plans = [] } = useGetSubscriptionPlansQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });

  const counts = overview?.counts;
  const recentSubscriptionInvoices = overview?.recent_subscription_invoices ?? [];
  const subscribers = overview?.subscribers ?? [];
  const activeUsersTotal = subscribers.reduce((sum, s) => sum + Number(s.active_users || 0), 0);

  const quickLinks = [
    {
      href: '/subscriptions',
      title: 'Plans & Feature Locks',
      desc: `${plans.length} pricing tiers & entitlements`,
      icon: CreditCard,
      color: 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/50',
    },
    {
      href: '/subscribers',
      title: 'Subscriber Lifecycle',
      desc: `${counts?.active_tenants ?? 0} active · ${counts?.trial_tenants ?? 0} trial`,
      icon: Users,
      color: 'text-purple-600 bg-purple-50 dark:bg-purple-950/60 dark:text-purple-300',
    },
    {
      href: '/billing',
      title: 'Global Billing & Invoices',
      desc: `Pending: ${formatCurrency(counts?.pending_subscription_revenue || '0')}`,
      icon: ScrollText,
      color: 'text-amber-600 bg-amber-50 dark:bg-amber-950/50',
    },
    {
      href: '/payment-gateways',
      title: 'Platform Payment Gateways',
      desc: 'ShurjoPay, SSLCommerz, bKash & Stripe',
      icon: Wallet,
      color: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/50',
    },
    {
      href: '/tenants',
      title: 'Tenants & Onboarding',
      desc: `${counts?.tenants ?? 0} pharmacy workspaces`,
      icon: Building2,
      color: 'text-violet-600 bg-violet-50 dark:bg-violet-950/50',
    },
    {
      href: '/system-health',
      title: 'System Health & Audits',
      desc: overview?.system_health?.database_status || 'Observability & logs',
      icon: Activity,
      color: 'text-cyan-600 bg-cyan-50 dark:bg-cyan-950/50',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Executive Obsidian Banner */}
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-purple-200 backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-purple-300" />
              Platform Root Control · SaaS Owner
            </div>
            <h1 className="font-display mt-2.5 text-2xl font-bold tracking-tight sm:text-3xl">
              Welcome back, {String(auth.user?.full_name || 'SaaS Owner')}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-300">
              Executive command center for pharmacy onboarding, SaaS subscription profit, feature gating, and platform billing.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/subscriptions">
              <Button size="sm" className="bg-purple-600 text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500">
                Manage Plans
              </Button>
            </Link>
            <Link href="/tenants">
              <Button
                size="sm"
                variant="outline"
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                Onboard Pharmacy
              </Button>
            </Link>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* 4 Core SaaS Spotlight KPIs (Pure SaaS Owner Metrics Only) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <AceternitySpotlightCard className="border-t-2 border-t-indigo-500">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
              Pharmacy Tenants
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Building2 className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {isLoading ? '—' : counts?.tenants ?? 0}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 tabular-nums">
            {counts?.active_tenants ?? 0} Active · {counts?.trial_tenants ?? 0} Trial
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard
          spotlightColor="rgba(16, 185, 129, 0.085)"
          className="border-t-2 border-t-emerald-500"
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
              Total Subscription Profit
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <TrendingUp className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
              {formatCurrency(counts?.subscription_revenue || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 tabular-nums">
            Pending Renewals: {formatCurrency(counts?.pending_subscription_revenue || '0')}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="border-t-2 border-t-purple-500">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
              Subscription Plans
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                <Layers className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {plans.length} Plans
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 tabular-nums">
            {subscribers.length} Enrolled Tenants
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard
          spotlightColor="rgba(14, 165, 233, 0.085)"
          className="border-t-2 border-t-sky-500"
        >
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide">
              Platform Capacity
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                <Activity className="h-4 w-4" />
              </span>
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {counts?.branches ?? 0} Branches
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 tabular-nums">
            {activeUsersTotal} Staff Users · DB {overview?.system_health?.database_status || 'HEALTHY'}
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Pure SaaS Subscription Profit, Today / Week / Month / Year Filters & Interactive Charts */}
      <SuperAdminSaasFinancePanel />

      {/* Quick Access Dock */}
      <AceternityActionDock
        layoutId="superadmin-quick-dock"
        columnsClassName="grid-cols-1 sm:grid-cols-2 lg:grid-cols-3"
        items={quickLinks.map((item) => {
          const Icon = item.icon;
          return {
            href: item.href,
            label: item.title,
            subtitle: item.desc,
            icon: <Icon className="h-4 w-4" />,
            iconClassName: item.color,
          };
        })}
      />

      {/* Recent Subscription Payments + Tenant Governance Shortcuts */}
      <div className="grid gap-6 lg:grid-cols-3">
        <AceternitySpotlightCard className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base">Recent Subscription Payments</CardTitle>
              <CardDescription>SaaS plan payments &amp; billing history across pharmacies</CardDescription>
            </div>
            <Link href="/billing">
              <Button variant="outline" size="sm">
                Full Payment History
              </Button>
            </Link>
          </CardHeader>
          <CardContent>
            {recentSubscriptionInvoices.length === 0 ? (
              <p className="text-sm text-slate-500">No subscription payment invoices yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentSubscriptionInvoices.slice(0, 7).map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        <span className="font-mono text-xs">{inv.invoice_number}</span> ·{' '}
                        {inv.tenant_name}
                      </p>
                      <p className="text-xs text-slate-500">
                        {inv.plan_name} ({inv.billing_cycle}) · {inv.payment_gateway} ·{' '}
                        {formatDate(inv.paid_at || inv.created_at, 'dd MMM, HH:mm')}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge
                        variant={
                          inv.payment_status === 'PAID'
                            ? 'success'
                            : inv.payment_status === 'PENDING'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {inv.payment_status}
                      </Badge>
                      <span className="font-bold tabular-nums">{formatCurrency(inv.amount)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard>
          <CardHeader>
            <CardTitle className="text-base">Tenant Governance Tools</CardTitle>
            <CardDescription>Jump directly to any platform workspace tool</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {[
              { href: '/branding', label: 'Subdomain & Branding', icon: Globe },
              { href: '/branches', label: 'Multi-Branch Registry', icon: GitBranch },
              { href: '/staff', label: 'Staff & Doctors Directory', icon: UserCog },
              { href: '/rbac', label: 'RBAC Permission Matrix', icon: ShieldCheck },
              { href: '/audit-logs', label: 'Tenant Audit Logs', icon: ScrollText },
            ].map((tool) => {
              const Icon = tool.icon;
              return (
                <Link
                  key={tool.href}
                  href={tool.href}
                  className="group flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2.5 text-sm font-medium transition-colors hover:border-purple-200 hover:bg-purple-50/40 dark:border-slate-800 dark:hover:border-purple-800/60 dark:hover:bg-purple-950/30"
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    {tool.label}
                  </span>
                  <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-purple-600" />
                </Link>
              );
            })}
          </CardContent>
        </AceternitySpotlightCard>
      </div>
    </div>
  );
}
