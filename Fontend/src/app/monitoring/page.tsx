'use client';

import {
  ArrowRight,
  Building2,
  ExternalLink,
  Eye,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getTenantDisplayHost, getTenantStorefrontUrl } from '@/lib/subdomain';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useGetSuperAdminOverviewQuery } from '@/store/api/pharmacyApi';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getQuotaBarColor(ratio: number): string {
  if (ratio >= 1) return 'bg-rose-500';
  if (ratio >= 0.8) return 'bg-amber-500';
  return 'bg-teal-600';
}

export default function GlobalMonitoringPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'TRIAL' | 'SUSPENDED'>('ALL');
  const { data: overview, isLoading, isFetching, refetch } = useGetSuperAdminOverviewQuery();

  const q = search.trim().toLowerCase();
  const allSubscribers = overview?.subscribers ?? [];

  const statusCounts = {
    ALL: allSubscribers.length,
    ACTIVE: allSubscribers.filter((s) => s.account_status === 'ACTIVE').length,
    TRIAL: allSubscribers.filter((s) => s.account_status === 'TRIAL').length,
    SUSPENDED: allSubscribers.filter((s) => s.account_status === 'SUSPENDED').length,
  };

  const subscribers = allSubscribers.filter((s) => {
    const matchesStatus = statusFilter === 'ALL' || s.account_status === statusFilter;
    const matchesQuery =
      !q ||
      s.pharmacy_name.toLowerCase().includes(q) ||
      s.slug_subdomain.toLowerCase().includes(q) ||
      s.owner_name.toLowerCase().includes(q) ||
      s.owner_email.toLowerCase().includes(q) ||
      s.plan_name.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="space-y-6">
      {/* Focused Header Bar */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/80 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Badge variant="info" className="gap-1">
              <ShieldCheck className="h-3 w-3" />
              Super Admin Monitoring
            </Badge>
            <span className="text-xs font-medium text-slate-500">
              {allSubscribers.length} subscribed pharmacies
            </span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Subscribed Pharmacies</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Select any pharmacy workspace and click <strong>Show Details</strong> to inspect its medicines, staff, doctors, and patient records.
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search pharmacy, subdomain, owner, plan..."
              className="pl-9"
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
            className="h-10 shrink-0"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {/* Subscribed Pharmacies Directory */}
      <Card className="border-slate-200/90 dark:border-slate-800">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-teal-600" />
              Pharmacy Workspaces ({subscribers.length})
            </CardTitle>
            <CardDescription>
              Live plan utilization, billing status, and quick drill-down per pharmacy
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'ACTIVE', 'TRIAL', 'SUSPENDED'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  statusFilter === status
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {status} ({statusCounts[status]})
              </button>
            ))}
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {isLoading ? (
            <div className="grid gap-4 lg:grid-cols-2">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50"
                />
              ))}
            </div>
          ) : subscribers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-500 dark:border-slate-800">
              No subscribed pharmacies matched your current filter.
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {subscribers.map((sub) => {
                const userRatio = sub.max_users > 0 ? sub.active_users / sub.max_users : 0;
                const branchRatio =
                  sub.max_branches > 0 ? sub.active_branches / sub.max_branches : 0;
                const dotColor =
                  sub.account_status === 'ACTIVE'
                    ? 'bg-emerald-500'
                    : sub.account_status === 'SUSPENDED'
                    ? 'bg-rose-500'
                    : 'bg-amber-500';
                return (
                  <div
                    key={sub.tenant_id}
                    className="group flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/90 bg-white p-5 transition-all hover:border-teal-500/60 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    {/* Identity & Show Details CTA */}
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-teal-600 to-indigo-600 text-sm font-bold text-white shadow-xs">
                          {getInitials(sub.pharmacy_name)}
                        </div>
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h2 className="truncate text-base font-bold">{sub.pharmacy_name}</h2>
                            <Badge
                              variant={
                                sub.account_status === 'ACTIVE'
                                  ? 'success'
                                  : sub.account_status === 'SUSPENDED'
                                  ? 'danger'
                                  : 'warning'
                              }
                              className="gap-1.5"
                            >
                              <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                              {sub.account_status}
                            </Badge>
                            <Badge variant="info">{sub.plan_name}</Badge>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                            <a
                              href={getTenantStorefrontUrl(sub.slug_subdomain)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-teal-600 hover:underline dark:text-teal-400"
                            >
                              {getTenantDisplayHost(sub.slug_subdomain)}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                            <span>· {sub.owner_name}</span>
                          </div>
                          <p className="truncate text-[11px] text-slate-400">{sub.owner_email}</p>
                        </div>
                      </div>

                      <Link href={`/monitoring/${sub.tenant_id}`} className="shrink-0">
                        <Button
                          size="sm"
                          className="w-full gap-1.5 bg-teal-600 text-white hover:bg-teal-500 sm:w-auto"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Show Details
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                    </div>

                    {/* Quota Progress Bars */}
                    <div className="grid gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/60 sm:grid-cols-2">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            Team Quota
                          </span>
                          <span className="font-bold tabular-nums">
                            {sub.active_users} / {sub.max_users || '∞'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all ${getQuotaBarColor(userRatio)}`}
                            style={{ width: `${Math.min(100, Math.round(userRatio * 100))}%` }}
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            Branch Quota
                          </span>
                          <span className="font-bold tabular-nums">
                            {sub.active_branches} / {sub.max_branches || '∞'}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full transition-all ${getQuotaBarColor(branchRatio)}`}
                            style={{ width: `${Math.min(100, Math.round(branchRatio * 100))}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Footer Billing Chips */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-3 tabular-nums">
                        <span className="text-slate-500">
                          Paid:{' '}
                          <strong className="text-emerald-600">
                            {formatCurrency(sub.total_paid)}
                          </strong>
                        </span>
                        {Number.parseFloat(sub.pending_amount || '0') > 0 && (
                          <span className="text-slate-500">
                            Due:{' '}
                            <strong className="text-amber-600">
                              {formatCurrency(sub.pending_amount)}
                            </strong>
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-slate-500">
                        {sub.billing_cycle} · Ends {formatDate(sub.end_date)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
