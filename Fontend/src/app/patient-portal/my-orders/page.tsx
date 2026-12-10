'use client';

import {
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Globe,
  PackageCheck,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  Store,
  Truck,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  AceternityObsidianBanner,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  useInitiateGatewayCheckoutMutation,
} from '@/store/api/pharmacyApi';
import type {
  OrderFulfillmentStatus,
  OrderTrackingStep,
  SalesOrder,
} from '@/types/schema';

type OrderFilter = 'ALL' | 'IN_PROGRESS' | 'UNPAID' | 'DELIVERED' | 'CANCELLED';

const PROGRESS_STAGES: Array<{ key: OrderFulfillmentStatus; label: string }> = [
  { key: 'PENDING', label: 'Placed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'PACKING', label: 'Packing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On Way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function resolveFulfillmentStatus(order: SalesOrder): OrderFulfillmentStatus {
  if (order.payment_status === 'CANCELLED' || order.payment_status === 'REFUNDED') {
    return 'CANCELLED';
  }
  if (order.fulfillment_status) return order.fulfillment_status;
  return order.payment_status === 'PAID' ? 'CONFIRMED' : 'PENDING';
}

function getFulfillmentBadge(status: OrderFulfillmentStatus): {
  label: string;
  variant: 'warning' | 'info' | 'default' | 'success' | 'danger';
} {
  switch (status) {
    case 'CONFIRMED':
      return { label: 'Confirmed by Pharmacist', variant: 'info' };
    case 'PACKING':
      return { label: 'Packing & QC', variant: 'info' };
    case 'OUT_FOR_DELIVERY':
      return { label: 'Out for Delivery', variant: 'default' };
    case 'DELIVERED':
      return { label: 'Delivered / Picked Up', variant: 'success' };
    case 'CANCELLED':
      return { label: 'Cancelled / Returned', variant: 'danger' };
    default:
      return { label: 'Order Placed', variant: 'warning' };
  }
}

function buildOrderTimeline(order: SalesOrder): OrderTrackingStep[] {
  if (order.tracking_timeline && order.tracking_timeline.length > 0) {
    return order.tracking_timeline;
  }
  const st = resolveFulfillmentStatus(order);
  if (st === 'CANCELLED') {
    return [
      { step: 'Order Placed', status: 'completed', note: 'Received by dispensary' },
      {
        step: 'Order Cancelled',
        status: 'cancelled',
        note: order.delivery_note || 'This order has been cancelled or refunded',
      },
    ];
  }
  const idx = PROGRESS_STAGES.findIndex((s) => s.key === st);
  return PROGRESS_STAGES.map((stage, i) => ({
    step: stage.label,
    status:
      idx === PROGRESS_STAGES.length - 1 || i < idx
        ? 'completed'
        : i === idx
          ? 'active'
          : 'pending',
    note:
      i === idx && order.delivery_note
        ? order.delivery_note
        : i <= idx
          ? 'Step completed'
          : 'Awaiting next step',
  }));
}

function PatientMyOrdersContent() {
  const auth = useAppSelector((state) => state.auth);
  const searchParams = useSearchParams();
  const orderParamId = (searchParams.get('order') || '').trim();

  const {
    data: overview,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !auth.verified || !auth.isAuthenticated || auth.actorType !== 'PATIENT',
  });
  const [initiateCheckout, { isLoading: isInitiatingCheckout }] =
    useInitiateGatewayCheckoutMutation();

  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<OrderFilter>('ALL');
  const [selectedOrderId, setSelectedOrderId] = useState<string>(() => orderParamId);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);

  const salesOrders = useMemo(() => overview?.sales_orders ?? [], [overview?.sales_orders]);
  const onlineStoreGateways = useMemo(
    () => (overview?.store_payment_gateways ?? []).filter((g) => g.provider !== 'manual'),
    [overview?.store_payment_gateways]
  );

  const stats = useMemo(() => {
    let inProgress = 0;
    let delivered = 0;
    let pendingPayment = 0;
    salesOrders.forEach((ord) => {
      const ful = resolveFulfillmentStatus(ord);
      if (ful === 'DELIVERED') delivered += 1;
      else if (ful !== 'CANCELLED') inProgress += 1;
      if (ord.payment_status === 'PENDING' || ord.payment_status === 'PARTIAL') {
        pendingPayment += 1;
      }
    });
    return {
      total: salesOrders.length,
      inProgress,
      delivered,
      pendingPayment,
    };
  }, [salesOrders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return salesOrders.filter((ord) => {
      const ful = resolveFulfillmentStatus(ord);
      if (filter === 'DELIVERED' && ful !== 'DELIVERED') return false;
      if (filter === 'IN_PROGRESS' && (ful === 'DELIVERED' || ful === 'CANCELLED')) return false;
      if (
        filter === 'UNPAID' &&
        ord.payment_status !== 'PENDING' &&
        ord.payment_status !== 'PARTIAL'
      ) {
        return false;
      }
      if (filter === 'CANCELLED' && ful !== 'CANCELLED') return false;
      if (!q) return true;
      return (
        ord.invoice_no.toLowerCase().includes(q) ||
        (ord.branch_name || '').toLowerCase().includes(q) ||
        ord.line_items.some((item) => item.medicine_name.toLowerCase().includes(q))
      );
    });
  }, [salesOrders, searchQuery, filter]);

  const activeOrder = useMemo(() => {
    const preferredId = selectedOrderId || orderParamId;
    if (preferredId) {
      const exactFiltered = filteredOrders.find((o) => o.id === preferredId);
      if (exactFiltered) return exactFiltered;
      const exactAll = salesOrders.find((o) => o.id === preferredId);
      if (exactAll && filter === 'ALL' && !searchQuery.trim()) return exactAll;
    }
    return filteredOrders[0] ?? null;
  }, [selectedOrderId, orderParamId, filteredOrders, salesOrders, filter, searchQuery]);

  const handlePayPendingOrder = async (order: SalesOrder, provider: string) => {
    setPayingOrderId(order.id);
    try {
      const checkout = await initiateCheckout({
        scope: 'store',
        provider,
        target_type: 'order',
        target_id: order.id,
        frontend_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
      }).unwrap();
      if (checkout.payment_url) {
        toast.success(`Redirecting to ${provider.toUpperCase()} payment page...`);
        window.location.assign(checkout.payment_url);
        return;
      }
      throw new Error('Payment gateway did not return a checkout URL.');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not start online payment checkout.';
      toast.error(`${msg} (Order ${order.invoice_no})`);
    } finally {
      setPayingOrderId(null);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-rose-900/50 dark:bg-slate-900 dark:text-slate-300">
        Unable to load your orders right now. Please sign in with your Patient account on your registered pharmacy subdomain.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="print:hidden">
        <AceternityObsidianBanner tone="indigo">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
                <Truck className="h-3.5 w-3.5 text-indigo-300" />
                Live Order Tracking &amp; Invoices
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                My Orders &amp; Delivery Status
              </h1>
              <p className="max-w-2xl text-sm text-slate-300">
                Track pharmacist verification, packing progress, courier dispatch updates, and itemized medicine invoices in real time.
              </p>
            </div>

            <div className="flex flex-col gap-3 xl:items-end">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Total Orders
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-white">
                    {stats.total}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    In Progress
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                    {stats.inProgress}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Delivered
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                    {stats.delivered}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Pending Pay
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                    {stats.pendingPayment}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isFetching}
                  onClick={() => void refetch()}
                  className="border-white/20 bg-white/10 text-white hover:bg-white/20"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                  Refresh Status
                </Button>
                <Link href="/patient-portal/orders">
                  <Button
                    size="sm"
                    className="bg-white font-semibold text-slate-950 hover:bg-slate-100"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    Order Medicines
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </AceternityObsidianBanner>
      </div>

      {/* Master-Detail View */}
      {salesOrders.length === 0 ? (
        <AceternitySpotlightCard>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center text-xs text-slate-500">
            <PackageCheck className="h-10 w-10 text-purple-400" />
            <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              You haven&apos;t placed any medicine orders yet.
            </p>
            <p className="max-w-md text-slate-500">
              Browse verified in-stock medicines from your pharmacy or order directly from an issued E-Prescription.
            </p>
            <div className="mt-1 flex flex-wrap gap-2">
              <Link href="/patient-portal/orders">
                <Button size="sm">
                  <ShoppingBag className="h-3.5 w-3.5" />
                  Open Order Store
                </Button>
              </Link>
              <Link href="/patient-portal/prescriptions">
                <Button size="sm" variant="outline">
                  View My E-Prescriptions
                </Button>
              </Link>
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          {/* Left 5 Columns: Order Selector List */}
          <AceternitySpotlightCard className="lg:col-span-5 print:hidden">
            <CardHeader className="space-y-3 border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Receipt className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                  All My Orders ({filteredOrders.length})
                </CardTitle>
                <CardDescription>
                  Click any order to view live status &amp; full invoice details
                </CardDescription>
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search invoice, medicine, or branch..."
                  className="h-9 pl-8 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: `All (${stats.total})` },
                    { id: 'IN_PROGRESS', label: `In Progress (${stats.inProgress})` },
                    { id: 'UNPAID', label: `Pending Pay (${stats.pendingPayment})` },
                    { id: 'DELIVERED', label: `Delivered (${stats.delivered})` },
                    { id: 'CANCELLED', label: 'Cancelled' },
                  ] as Array<{ id: OrderFilter; label: string }>
                ).map((pill) => (
                  <Button
                    key={pill.id}
                    type="button"
                    size="sm"
                    variant={filter === pill.id ? 'default' : 'outline'}
                    className="h-7 rounded-full px-2.5 text-[11px]"
                    onClick={() => setFilter(pill.id)}
                  >
                    {pill.label}
                  </Button>
                ))}
              </div>
            </CardHeader>

            <CardContent className="max-h-[680px] space-y-2.5 overflow-y-auto pt-4 text-xs">
              {filteredOrders.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center text-slate-500 dark:border-slate-800">
                  <p>No orders match your filter.</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="mt-2 h-7 text-[11px]"
                    onClick={() => {
                      setFilter('ALL');
                      setSearchQuery('');
                    }}
                  >
                    Reset Filters
                  </Button>
                </div>
              ) : (
                filteredOrders.map((order) => {
                  const ful = resolveFulfillmentStatus(order);
                  const fulMeta = getFulfillmentBadge(ful);
                  const stageIdx = PROGRESS_STAGES.findIndex((s) => s.key === ful);
                  const isSelected = activeOrder?.id === order.id;
                  const isOnline =
                    order.order_source === 'ONLINE' ||
                    order.invoice_no.toUpperCase().startsWith('WEB-');

                  return (
                    <button
                      key={order.id}
                      type="button"
                      onClick={() => setSelectedOrderId(order.id)}
                      className={`w-full cursor-pointer space-y-2 rounded-2xl border p-3.5 text-left transition ${
                        isSelected
                          ? 'border-purple-500 bg-purple-50/70 ring-1 ring-purple-500/30 dark:border-purple-500 dark:bg-purple-950/30'
                          : 'border-slate-200/80 bg-white hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-purple-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              {order.invoice_no}
                            </span>
                            <Badge variant={isOnline ? 'info' : 'outline'} className="gap-1 text-[10px]">
                              {isOnline ? (
                                <Globe className="h-2.5 w-2.5" />
                              ) : (
                                <Store className="h-2.5 w-2.5" />
                              )}
                              {isOnline ? 'ONLINE' : 'COUNTER'}
                            </Badge>
                          </div>
                          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {order.branch_name || 'Main Branch'} · {order.line_items.length} item(s) ·{' '}
                            {formatDate(order.created_at)}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="font-mono text-sm font-extrabold text-slate-900 dark:text-white">
                            {formatCurrency(order.net_total)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={fulMeta.variant} className="text-[10px]">
                          {fulMeta.label}
                        </Badge>
                        <Badge
                          variant={
                            order.payment_status === 'PAID'
                              ? 'success'
                              : order.payment_status === 'CANCELLED' ||
                                  order.payment_status === 'REFUNDED'
                                ? 'danger'
                                : 'warning'
                          }
                          className="text-[10px]"
                        >
                          Pay: {order.payment_status}
                        </Badge>
                      </div>

                      {ful !== 'CANCELLED' && (
                        <div className="grid grid-cols-5 gap-1 pt-0.5">
                          {PROGRESS_STAGES.map((stage, idx) => {
                            const done =
                              stageIdx === PROGRESS_STAGES.length - 1 || idx <= stageIdx;
                            const isCurrent = idx === stageIdx;
                            return (
                              <div
                                key={stage.key}
                                className={`h-1.5 rounded-full ${
                                  done
                                    ? isCurrent && stageIdx < PROGRESS_STAGES.length - 1
                                      ? 'bg-purple-600'
                                      : 'bg-emerald-500'
                                    : 'bg-slate-200 dark:bg-slate-800'
                                }`}
                              />
                            );
                          })}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </CardContent>
          </AceternitySpotlightCard>

          {/* Right 7 Columns: Full Tracking & Order Details */}
          <div className="lg:col-span-7">
            {activeOrder ? (
              (() => {
                const ful = resolveFulfillmentStatus(activeOrder);
                const fulMeta = getFulfillmentBadge(ful);
                const stageIdx = PROGRESS_STAGES.findIndex((s) => s.key === ful);
                const timeline = buildOrderTimeline(activeOrder);
                const savedProv = String(activeOrder.payment_breakdown?.gateway || '')
                  .trim()
                  .toLowerCase();
                const matchedGw =
                  onlineStoreGateways.find((g) => g.provider === savedProv) ||
                  onlineStoreGateways[0];
                const gwLabel = matchedGw
                  ? matchedGw.display_name || matchedGw.provider.toUpperCase()
                  : '';
                const gwDisplay = String(
                  activeOrder.payment_breakdown?.gateway_name ||
                    activeOrder.payment_breakdown?.gateway ||
                    activeOrder.payment_method.replace('_', ' ')
                );
                const txRef = activeOrder.payment_breakdown?.transaction_ref
                  ? String(activeOrder.payment_breakdown.transaction_ref)
                  : '';

                return (
                  <AceternitySpotlightCard>
                    <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <PackageCheck className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                            <CardTitle className="font-mono text-lg">
                              {activeOrder.invoice_no}
                            </CardTitle>
                          </div>
                          <CardDescription className="mt-1">
                            Placed on {formatDate(activeOrder.created_at)} ·{' '}
                            <Building2 className="mr-1 inline h-3.5 w-3.5" />
                            {activeOrder.branch_name || 'Main Branch'}
                          </CardDescription>
                        </div>

                        <div className="text-right">
                          <p className="font-mono text-xl font-extrabold text-purple-600 dark:text-purple-400">
                            {formatCurrency(activeOrder.net_total)}
                          </p>
                          <div className="mt-1 flex flex-wrap justify-end gap-1.5">
                            <Badge variant={fulMeta.variant}>
                              {activeOrder.fulfillment_status_label || fulMeta.label}
                            </Badge>
                            <Badge
                              variant={
                                activeOrder.payment_status === 'PAID'
                                  ? 'success'
                                  : activeOrder.payment_status === 'CANCELLED' ||
                                      activeOrder.payment_status === 'REFUNDED'
                                    ? 'danger'
                                    : 'warning'
                              }
                            >
                              Payment: {activeOrder.payment_status}
                            </Badge>
                          </div>
                          {activeOrder.status_updated_at && (
                            <p className="mt-1 text-[11px] text-slate-500">
                              Updated: {formatDate(activeOrder.status_updated_at)}
                            </p>
                          )}
                        </div>
                      </div>
                    </CardHeader>

                    <CardContent className="space-y-5 pt-5 text-xs">
                      {/* Pharmacist / Delivery Update Banner */}
                      {activeOrder.delivery_note && (
                        <div className="flex items-start gap-2.5 rounded-2xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                          <Truck className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                          <div>
                            <p className="font-bold">Pharmacist / Delivery Update</p>
                            <p className="mt-0.5">{activeOrder.delivery_note}</p>
                          </div>
                        </div>
                      )}

                      {/* 5-Stage Progress Strip */}
                      {ful !== 'CANCELLED' && (
                        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
                          <div className="grid grid-cols-5 gap-2">
                            {PROGRESS_STAGES.map((stage, idx) => {
                              const done =
                                stageIdx === PROGRESS_STAGES.length - 1 || idx <= stageIdx;
                              const isCurrent = idx === stageIdx;
                              return (
                                <div key={stage.key} className="space-y-1.5 text-center">
                                  <div
                                    className={`h-2 w-full rounded-full ${
                                      done
                                        ? isCurrent && stageIdx < PROGRESS_STAGES.length - 1
                                          ? 'bg-purple-600'
                                          : 'bg-emerald-500'
                                        : 'bg-slate-200 dark:bg-slate-800'
                                    }`}
                                  />
                                  <p
                                    className={`truncate text-[11px] font-bold ${
                                      done
                                        ? 'text-slate-900 dark:text-white'
                                        : 'text-slate-400 dark:text-slate-500'
                                    }`}
                                  >
                                    {stage.label}
                                  </p>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Live Vertical Timeline */}
                      <div className="space-y-2.5">
                        <p className="font-bold uppercase tracking-wider text-slate-500">
                          Live Fulfillment Timeline
                        </p>
                        <div className="space-y-2">
                          {timeline.map((step) => {
                            const isDone = step.status === 'completed';
                            const isActive = step.status === 'active';
                            const isCancelled = step.status === 'cancelled';
                            return (
                              <div
                                key={step.step}
                                className={`flex items-start gap-3 rounded-xl border px-3.5 py-2.5 ${
                                  isCancelled
                                    ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/50 dark:bg-rose-950/30'
                                    : isDone
                                      ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30'
                                      : isActive
                                        ? 'border-purple-200 bg-purple-50/70 dark:border-purple-900/50 dark:bg-purple-950/30'
                                        : 'border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40'
                                }`}
                              >
                                <div className="mt-0.5 shrink-0">
                                  {isCancelled ? (
                                    <XCircle className="h-4 w-4 text-rose-600" />
                                  ) : isDone ? (
                                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                                  ) : (
                                    <Clock
                                      className={`h-4 w-4 ${
                                        isActive ? 'text-purple-600' : 'text-slate-400'
                                      }`}
                                    />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="font-bold text-slate-900 dark:text-white">
                                    {step.step}
                                  </p>
                                  <p className="text-slate-600 dark:text-slate-400">{step.note}</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Itemized Medicines Table */}
                      <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800">
                        <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-bold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                          Ordered Medicines ({activeOrder.line_items.length})
                        </div>
                        <div className="divide-y divide-slate-100 dark:divide-slate-800">
                          {activeOrder.line_items.map((item) => {
                            const returnedQty = Number(
                              activeOrder.returned_qty_by_item?.[item.id] ?? 0
                            );
                            return (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-3 px-4 py-3"
                              >
                                <div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <p className="font-bold text-slate-900 dark:text-white">
                                      {item.medicine_name}
                                    </p>
                                    {returnedQty > 0 && (
                                      <Badge variant="warning" className="text-[10px]">
                                        Returned ×{returnedQty}
                                      </Badge>
                                    )}
                                  </div>
                                  <p className="text-[11px] text-slate-500">
                                    Qty: {item.quantity} × {formatCurrency(item.unit_price)}
                                    {item.batch_number ? ` · Batch ${item.batch_number}` : ''}
                                  </p>
                                </div>
                                <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                                  {formatCurrency(item.line_total)}
                                </span>
                              </div>
                            );
                          })}
                        </div>

                        {/* Billing Breakdown */}
                        <div className="space-y-1.5 border-t border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                          <div className="flex justify-between text-slate-600 dark:text-slate-400">
                            <span>Payment Method / Gateway</span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {gwDisplay}
                            </span>
                          </div>
                          {txRef && (
                            <div className="flex justify-between text-slate-600 dark:text-slate-400">
                              <span>Transaction Reference</span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                {txRef}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between text-slate-600 dark:text-slate-400">
                            <span>Subtotal</span>
                            <span className="font-mono">{formatCurrency(activeOrder.subtotal)}</span>
                          </div>
                          {Number(activeOrder.discount_amount || 0) > 0 && (
                            <div className="flex justify-between text-emerald-600">
                              <span>Discount</span>
                              <span className="font-mono">
                                -{formatCurrency(activeOrder.discount_amount)}
                              </span>
                            </div>
                          )}
                          {Number(activeOrder.tax_amount || 0) > 0 && (
                            <div className="flex justify-between text-slate-600 dark:text-slate-400">
                              <span>Tax / VAT</span>
                              <span className="font-mono">
                                {formatCurrency(activeOrder.tax_amount)}
                              </span>
                            </div>
                          )}
                          {Number(activeOrder.returned_total || 0) > 0 && (
                            <div className="flex justify-between text-rose-600">
                              <span>Returned / Refunded</span>
                              <span className="font-mono">
                                -{formatCurrency(activeOrder.returned_total || '0')}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900 dark:border-slate-800 dark:text-white">
                            <span>Net Total</span>
                            <span className="font-mono text-purple-600 dark:text-purple-400">
                              {formatCurrency(activeOrder.net_total)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Footer Actions */}
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 print:hidden">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => window.print()}
                            className="gap-1.5"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            Print Invoice
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isFetching}
                            onClick={() => void refetch()}
                            className="gap-1.5"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
                            />
                            Refresh Status
                          </Button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {activeOrder.payment_status === 'PENDING' && matchedGw && (
                            <Button
                              type="button"
                              size="sm"
                              disabled={payingOrderId === activeOrder.id || isInitiatingCheckout}
                              onClick={() =>
                                void handlePayPendingOrder(activeOrder, matchedGw.provider)
                              }
                              className="gap-1.5 bg-purple-600 text-white hover:bg-purple-500"
                            >
                              <CreditCard className="h-3.5 w-3.5" />
                              {payingOrderId === activeOrder.id
                                ? 'Redirecting...'
                                : `Pay Now (${gwLabel})`}
                              <ExternalLink className="h-3 w-3" />
                            </Button>
                          )}
                          <Link href="/patient-portal/orders">
                            <Button size="sm" variant="secondary" className="gap-1.5">
                              <ShoppingBag className="h-3.5 w-3.5" />
                              Order More Medicines
                            </Button>
                          </Link>
                        </div>
                      </div>
                    </CardContent>
                  </AceternitySpotlightCard>
                );
              })()
            ) : (
              <AceternitySpotlightCard>
                <CardContent className="py-12 text-center text-xs text-slate-500">
                  Select an order from the list to inspect live status and full invoice details.
                </CardContent>
              </AceternitySpotlightCard>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function PatientMyOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-80 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        </div>
      }
    >
      <PatientMyOrdersContent />
    </Suspense>
  );
}
