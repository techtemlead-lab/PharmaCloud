'use client';

import {
  Building2,
  CheckCircle2,
  CreditCard,
  PauseCircle,
  PlayCircle,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  useGetSubscriptionPlansQuery,
  useGetSuperAdminOverviewQuery,
  useSubscribePlanMutation,
  useUpdateTenantMutation,
} from '@/store/api/pharmacyApi';
import type { BillingCycle, TenantAccountStatus } from '@/types/schema';

export default function SubscribersPage() {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [selectedPlanMap, setSelectedPlanMap] = useState<Record<string, string>>({});
  const [selectedCycleMap, setSelectedCycleMap] = useState<Record<string, BillingCycle>>({});

  const { data: overview, isLoading } = useGetSuperAdminOverviewQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const { data: plans = [] } = useGetSubscriptionPlansQuery(undefined, {
    refetchOnMountOrArgChange: true,
  });
  const [updateTenant, { isLoading: updatingTenant }] = useUpdateTenantMutation();
  const [subscribePlan, { isLoading: upgradingPlan }] = useSubscribePlanMutation();

  const subscribers = overview?.subscribers ?? [];
  const filteredSubscribers = subscribers.filter((sub) => {
    const query = search.trim().toLowerCase();
    const matchesSearch =
      !query ||
      sub.pharmacy_name.toLowerCase().includes(query) ||
      sub.slug_subdomain.toLowerCase().includes(query) ||
      sub.owner_name.toLowerCase().includes(query) ||
      sub.owner_email.toLowerCase().includes(query);
    const matchesStatus = statusFilter === 'ALL' || sub.account_status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  const activeCount = subscribers.filter((s) => s.account_status === 'ACTIVE').length;
  const trialCount = subscribers.filter((s) => s.account_status === 'TRIAL').length;
  const suspendedCount = subscribers.filter((s) => s.account_status === 'SUSPENDED').length;

  const handleToggleAccountStatus = async (
    tenantId: string,
    pharmacyName: string,
    nextStatus: TenantAccountStatus
  ) => {
    try {
      await updateTenant({ id: tenantId, account_status: nextStatus }).unwrap();
      toast.success(`${pharmacyName} status updated to ${nextStatus}.`);
    } catch {
      toast.error('Failed to update subscriber status.');
    }
  };

  const handleAssignPlan = async (tenantId: string, currentPlanCode: string) => {
    const planCode = selectedPlanMap[tenantId] || currentPlanCode;
    const cycle = selectedCycleMap[tenantId] || 'MONTHLY';
    if (!planCode || planCode === 'unassigned') {
      toast.error('Select a valid subscription plan first.');
      return;
    }
    try {
      await subscribePlan({
        tenant: tenantId,
        plan_code: planCode,
        billing_cycle: cycle,
        payment_gateway: 'BANK_TRANSFER',
        pay_now: true,
      }).unwrap();
      toast.success('Subscriber plan updated and activated.');
    } catch {
      toast.error('Could not update subscriber plan.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Super Admin · Subscriber Lifecycle</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Pharmacy Subscribers &amp; Quota Control
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Monitor pharmacy accounts, activate or suspend access, and manage plan upgrades/downgrades.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/subscriptions">
            <Button variant="outline" size="sm">
              Plan Catalog
            </Button>
          </Link>
          <Link href="/billing">
            <Button size="sm">
              <CreditCard className="h-4 w-4" />
              Global Invoices
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Total Subscribers
              <Building2 className="h-4 w-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-2xl">{subscribers.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Registered pharmacy tenants</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Active Pharmacies
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl text-emerald-600">{activeCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Full storefront &amp; POS enabled</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Trial / Onboarding
              <Users className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl text-amber-600">{trialCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Evaluating SaaS features</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Suspended
              <ShieldAlert className="h-4 w-4 text-rose-600" />
            </CardDescription>
            <CardTitle className="text-2xl text-rose-600">{suspendedCount}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Restricted access tenants</CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search pharmacy, subdomain, or owner..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {['ALL', 'ACTIVE', 'TRIAL', 'SUSPENDED', 'PENDING'].map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => setStatusFilter(status)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === status
                  ? 'bg-teal-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {status}
            </button>
          ))}
        </div>
      </div>

      {/* Subscribers List */}
      {isLoading ? (
        <Card>
          <CardContent className="p-6 text-sm text-slate-500">
            Loading pharmacy subscribers...
          </CardContent>
        </Card>
      ) : filteredSubscribers.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-sm text-slate-500">
            No matching pharmacy subscribers found.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredSubscribers.map((sub) => {
            const isSuspended = sub.account_status === 'SUSPENDED';
            const selectedPlan = selectedPlanMap[sub.tenant_id] ?? sub.plan_code;
            const selectedCycle = selectedCycleMap[sub.tenant_id] ?? sub.billing_cycle;
            return (
              <Card key={sub.tenant_id}>
                <CardContent className="flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-base font-bold">{sub.pharmacy_name}</p>
                      <Badge
                        variant={
                          sub.account_status === 'ACTIVE'
                            ? 'success'
                            : sub.account_status === 'SUSPENDED'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {sub.account_status}
                      </Badge>
                      <Badge variant="info">{sub.plan_name}</Badge>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono text-teal-600 dark:text-teal-400">
                        {sub.slug_subdomain}.pharmacy.com
                      </span>{' '}
                      · Owner: <strong>{sub.owner_name}</strong> ({sub.owner_email})
                    </p>
                    <div className="flex flex-wrap gap-3 pt-1 text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        Users: <strong>{sub.active_users}</strong> / {sub.max_users}
                      </span>
                      <span>
                        Branches: <strong>{sub.active_branches}</strong> / {sub.max_branches}
                      </span>
                      <span>
                        Paid: <strong>{formatCurrency(sub.total_paid)}</strong>
                      </span>
                      {Number.parseFloat(sub.pending_amount || '0') > 0 && (
                        <span className="text-amber-600">
                          Due: <strong>{formatCurrency(sub.pending_amount)}</strong>
                        </span>
                      )}
                      {sub.end_date && (
                        <span>Expires: {formatDate(sub.end_date)}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={selectedPlan}
                      onChange={(e) =>
                        setSelectedPlanMap((prev) => ({
                          ...prev,
                          [sub.tenant_id]: e.target.value,
                        }))
                      }
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.plan_code}>
                          {p.plan_name}
                        </option>
                      ))}
                    </select>

                    <select
                      value={selectedCycle}
                      onChange={(e) =>
                        setSelectedCycleMap((prev) => ({
                          ...prev,
                          [sub.tenant_id]: e.target.value as BillingCycle,
                        }))
                      }
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
                    >
                      <option value="MONTHLY">Monthly</option>
                      <option value="YEARLY">Yearly</option>
                    </select>

                    <Button
                      size="sm"
                      variant="outline"
                      disabled={upgradingPlan}
                      onClick={() => handleAssignPlan(sub.tenant_id, sub.plan_code)}
                    >
                      Apply Plan
                    </Button>

                    {isSuspended ? (
                      <Button
                        size="sm"
                        disabled={updatingTenant}
                        onClick={() =>
                          handleToggleAccountStatus(sub.tenant_id, sub.pharmacy_name, 'ACTIVE')
                        }
                      >
                        <PlayCircle className="h-4 w-4" />
                        Activate
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={updatingTenant}
                        onClick={() =>
                          handleToggleAccountStatus(sub.tenant_id, sub.pharmacy_name, 'SUSPENDED')
                        }
                      >
                        <PauseCircle className="h-4 w-4" />
                        Suspend
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
