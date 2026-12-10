'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Clock, CreditCard, Receipt, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  mapSubscriptionGatewayToProvider,
  PlatformGatewaySelect,
  resolveEffectivePlatformGateway,
} from '@/components/payments/PlatformGatewaySelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { apiClient } from '@/lib/api';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  useGetActivePlatformGatewaysQuery,
  useGetSubscriptionInvoicesQuery,
  useGetTenantsQuery,
  useInitiateGatewayCheckoutMutation,
  usePaySubscriptionInvoiceMutation,
  useVerifyGatewayPaymentMutation,
} from '@/store/api/pharmacyApi';
import { updateAuthSession, type AuthSessionPayload } from '@/store/slices/authSlice';
import type { InvoicePaymentStatus, PaymentGateway, SubscriptionInvoice } from '@/types/schema';

const STATUS_FILTERS: Array<'ALL' | InvoicePaymentStatus> = ['ALL', 'PAID', 'PENDING', 'FAILED'];

export default function BillingPage() {
  const dispatch = useAppDispatch();
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const [tenantFilter, setTenantFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | InvoicePaymentStatus>('ALL');

  const {
    data: invoices = [],
    isLoading,
    isFetching,
    refetch,
  } = useGetSubscriptionInvoicesQuery(
    isSuperAdmin ? (tenantFilter || undefined) : activeTenantId,
    { refetchOnMountOrArgChange: true }
  );
  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const { data: activePlatformGateways = [], isLoading: gatewaysLoading } =
    useGetActivePlatformGatewaysQuery(undefined, {
      skip: isSuperAdmin,
      refetchOnMountOrArgChange: true,
    });
  const [payInvoice, { isLoading: payingInvoice }] = usePaySubscriptionInvoiceMutation();
  const [initiateCheckout, { isLoading: initiatingCheckout }] = useInitiateGatewayCheckoutMutation();
  const [verifyGatewayPayment, { isLoading: verifyingGateway }] = useVerifyGatewayPaymentMutation();
  const [selectedGateway, setSelectedGateway] = useState<PaymentGateway | ''>('');
  const [payingInvoiceId, setPayingInvoiceId] = useState<string | null>(null);
  const [verifyingInvoiceId, setVerifyingInvoiceId] = useState<string | null>(null);
  const effectiveGateway = resolveEffectivePlatformGateway(activePlatformGateways, selectedGateway);

  const filteredInvoices = useMemo(
    () =>
      statusFilter === 'ALL'
        ? invoices
        : invoices.filter((inv) => inv.payment_status === statusFilter),
    [invoices, statusFilter]
  );

  const totalPaid = invoices
    .filter((i) => i.payment_status === 'PAID')
    .reduce((sum, i) => sum + Number.parseFloat(i.amount || '0'), 0);
  const totalPending = invoices
    .filter((i) => i.payment_status === 'PENDING')
    .reduce((sum, i) => sum + Number.parseFloat(i.amount || '0'), 0);

  const canVerifyOnlineInvoice = (invoice: SubscriptionInvoice) => {
    if (invoice.payment_status === 'PAID') return false;
    const prov = mapSubscriptionGatewayToProvider(invoice.payment_gateway);
    return prov !== 'manual' && Boolean(invoice.transaction_ref || invoice.gateway_session_id);
  };

  const handleVerifyInvoice = async (invoice: SubscriptionInvoice) => {
    setVerifyingInvoiceId(invoice.id);
    try {
      const provider = mapSubscriptionGatewayToProvider(invoice.payment_gateway);
      const res = await verifyGatewayPayment({
        scope: 'platform',
        provider,
        target_type: 'invoice',
        target_id: invoice.id,
        tx_id: invoice.transaction_ref,
        session_id: invoice.gateway_session_id || undefined,
      }).unwrap();

      if (res.paid) {
        toast.success(`Payment confirmed! ${invoice.invoice_number} is settled and subscription activated.`);
        if (!isSuperAdmin) {
          apiClient
            .get<AuthSessionPayload>('/auth/me/')
            .then((meRes) => {
              if (meRes.data) {
                dispatch(
                  updateAuthSession({
                    user: meRes.data.user,
                    tenant: meRes.data.tenant,
                    branch: meRes.data.branch,
                    permissions: meRes.data.permissions,
                    plan_features: meRes.data.plan_features,
                  })
                );
              }
            })
            .catch(() => {});
        }
        refetch();
      } else {
        toast.warning(res.message || 'Gateway has not confirmed this payment yet.');
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not verify payment with gateway.';
      toast.error(msg);
    } finally {
      setVerifyingInvoiceId(null);
    }
  };

  const handleMarkPaid = async (invoice: SubscriptionInvoice) => {
    setPayingInvoiceId(invoice.id);
    try {
      if (isSuperAdmin) {
        await payInvoice(invoice.id).unwrap();
        toast.success(`Invoice ${invoice.invoice_number} marked as PAID and plan activated.`);
        refetch();
        return;
      }

      if (!effectiveGateway) {
        toast.error(
          'No active platform payment gateway is configured. Please ask the SaaS Owner to enable one in Payment Gateways.'
        );
        return;
      }

      const provider = mapSubscriptionGatewayToProvider(effectiveGateway);
      if (provider === 'manual') {
        toast.info(
          `Complete bank transfer for ${invoice.invoice_number} and wait for platform admin approval.`
        );
        return;
      }

      const checkout = await initiateCheckout({
        scope: 'platform',
        provider,
        target_type: 'invoice',
        target_id: invoice.id,
        frontend_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }).unwrap();

      if (checkout.payment_url) {
        toast.success(`Redirecting to ${effectiveGateway} payment page...`);
        window.location.assign(checkout.payment_url);
        return;
      }
      toast.error('Gateway did not return a hosted payment URL.');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to process invoice payment.';
      toast.error(msg);
    } finally {
      setPayingInvoiceId(null);
    }
  };

  const columns: ColumnDef<SubscriptionInvoice, unknown>[] = [
    {
      accessorKey: 'invoice_number',
      header: 'Invoice #',
      cell: ({ row }) => (
        <span className="font-mono text-xs font-semibold">{row.original.invoice_number}</span>
      ),
    },
    ...(isSuperAdmin
      ? [
          {
            accessorKey: 'tenant_name',
            header: 'Pharmacy Tenant',
            cell: ({ row }: { row: { original: SubscriptionInvoice } }) => (
              <span className="font-medium">
                {row.original.tenant_name || row.original.tenant}
              </span>
            ),
          } as ColumnDef<SubscriptionInvoice, unknown>,
        ]
      : []),
    {
      accessorKey: 'plan_name',
      header: 'Plan & Cycle',
      cell: ({ row }) => (
        <div className="text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {row.original.plan_name || 'Subscription'}
          </span>
          {row.original.billing_cycle && (
            <span className="ml-1.5 text-[11px] text-slate-500">
              ({row.original.billing_cycle})
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'amount',
      header: 'Amount',
      cell: ({ row }) => (
        <span className="font-semibold">{formatCurrency(row.original.amount)}</span>
      ),
    },
    {
      accessorKey: 'payment_gateway',
      header: 'Gateway',
      cell: ({ row }) => <Badge variant="default">{row.original.payment_gateway}</Badge>,
    },
    {
      accessorKey: 'transaction_ref',
      header: 'Transaction Ref',
      cell: ({ row }) => (
        <span className="font-mono text-xs text-slate-500">
          {row.original.transaction_ref || '—'}
        </span>
      ),
    },
    {
      accessorKey: 'payment_status',
      header: 'Status',
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.payment_status === 'PAID'
              ? 'success'
              : row.original.payment_status === 'PENDING'
              ? 'warning'
              : 'danger'
          }
        >
          {row.original.payment_status}
        </Badge>
      ),
    },
    {
      accessorKey: 'paid_at',
      header: 'Date / Paid At',
      cell: ({ row }) => (
        <span className="text-xs text-slate-500">
          {row.original.paid_at
            ? formatDate(row.original.paid_at)
            : row.original.created_at
              ? formatDate(row.original.created_at)
              : '—'}
        </span>
      ),
    },
    {
      id: 'actions',
      header: 'Action',
      cell: ({ row }) =>
        row.original.payment_status !== 'PAID' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {canVerifyOnlineInvoice(row.original) && (
              <Button
                size="sm"
                variant="secondary"
                disabled={verifyingGateway || Boolean(verifyingInvoiceId)}
                onClick={() => handleVerifyInvoice(row.original)}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {verifyingInvoiceId === row.original.id ? 'Checking...' : 'Verify'}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              disabled={payingInvoice || initiatingCheckout || Boolean(payingInvoiceId)}
              onClick={() => handleMarkPaid(row.original)}
            >
              {payingInvoiceId === row.original.id
                ? isSuperAdmin
                  ? 'Saving...'
                  : 'Redirecting...'
                : isSuperAdmin
                  ? 'Mark Paid'
                  : 'Pay Now'}
            </Button>
          </div>
        ) : (
          <span className="text-xs font-medium text-emerald-600">Settled</span>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant={isSuperAdmin ? 'info' : 'success'}>
            {isSuperAdmin ? 'Global SaaS Revenue & Payment History' : 'Pharmacy Subscription Billing'}
          </Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Billing &amp; Invoices</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isSuperAdmin
              ? 'Track platform-wide subscription payment history, gateways, and pending invoices.'
              : 'Review your pharmacy subscription invoices and settle pending balances.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isSuperAdmin && (
            <PlatformGatewaySelect
              value={effectiveGateway}
              onChange={setSelectedGateway}
              activeGateways={activePlatformGateways}
              isLoading={gatewaysLoading}
            />
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link href="/subscriptions">
            <Button variant="outline" size="sm">
              <CreditCard className="h-4 w-4" />
              Subscription Plans
            </Button>
          </Link>
        </div>
      </div>

      {/* Billing KPIs */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Settled Revenue
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="text-2xl text-emerald-600">
              {formatCurrency(totalPaid)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Confirmed subscription payouts</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Pending Receivables
              <Clock className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl text-amber-600">
              {formatCurrency(totalPending)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Awaiting settlement</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Total Invoices
              <Receipt className="h-4 w-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-2xl">{invoices.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">Generated billing records</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">
              {isSuperAdmin ? 'Platform Payment History & Invoice Ledger' : 'Invoice Ledger'}
            </CardTitle>
            <CardDescription>
              Filter by status{isSuperAdmin ? ' or pharmacy tenant' : ''}, export CSV, verify gateway payments, or settle pending invoices.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-800 dark:bg-slate-900">
              {STATUS_FILTERS.map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                    statusFilter === st
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            {isSuperAdmin && (
              <select
                value={tenantFilter}
                onChange={(e) => setTenantFilter(e.target.value)}
                aria-label="Filter by pharmacy tenant"
                className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200"
              >
                <option value="">All Pharmacies</option>
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.pharmacy_name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading subscription invoices...</p>
          ) : (
            <DataTable
              columns={columns}
              data={filteredInvoices}
              searchPlaceholder="Search invoice #, pharmacy, plan, or transaction ref..."
              exportFilename="subscription-invoices"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
