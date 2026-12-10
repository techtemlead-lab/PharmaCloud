'use client';

import {
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  FileText,
  Globe,
  Minus,
  PackageCheck,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingBag,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  buildCartMapFromPendingAndParams,
  clearPendingCartItems,
} from '@/lib/storefrontCart';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  deriveSalesPaymentMethod,
  StoreGatewaySelector,
} from '@/components/payments/StoreGatewaySelector';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  useInitiateGatewayCheckoutMutation,
  usePatientCreateOrderMutation,
} from '@/store/api/pharmacyApi';
import type {
  OrderFulfillmentStatus,
  OrderTrackingStep,
  SalesOrder,
  SalesPaymentMethod,
} from '@/types/schema';

type CustomerOrderFilter = 'ALL' | 'IN_PROGRESS' | 'DELIVERED' | 'UNPAID' | 'CANCELLED';

const PROGRESS_STAGES: Array<{ key: OrderFulfillmentStatus; label: string }> = [
  { key: 'PENDING', label: 'Placed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'PACKING', label: 'Packing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On Way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function resolveOrderFulfillment(order: SalesOrder): OrderFulfillmentStatus {
  if (order.payment_status === 'CANCELLED' || order.payment_status === 'REFUNDED') {
    return 'CANCELLED';
  }
  if (order.fulfillment_status) return order.fulfillment_status;
  return order.payment_status === 'PAID' ? 'CONFIRMED' : 'PENDING';
}

function getFulfillmentBadgeProps(status: OrderFulfillmentStatus): {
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

function buildFallbackTimeline(order: SalesOrder): OrderTrackingStep[] {
  if (order.tracking_timeline && order.tracking_timeline.length > 0) {
    return order.tracking_timeline;
  }
  const st = resolveOrderFulfillment(order);
  if (st === 'CANCELLED') {
    return [
      { step: 'Order Placed', status: 'completed', note: 'Received by pharmacy' },
      {
        step: 'Order Cancelled',
        status: 'cancelled',
        note: order.delivery_note || 'Order cancelled / refunded',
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
          ? 'Completed'
          : 'Upcoming step',
  }));
}

function PatientOrdersContent() {
  const auth = useAppSelector((state) => state.auth);
  const router = useRouter();
  const searchParams = useSearchParams();
  const {
    data: overview,
    isLoading,
    isFetching,
    isError,
    refetch,
  } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !auth.verified || !auth.isAuthenticated || auth.actorType !== 'PATIENT',
  });
  const [createOnlineOrder, { isLoading: isOrdering }] = usePatientCreateOrderMutation();
  const [initiateCheckout, { isLoading: isInitiatingCheckout }] = useInitiateGatewayCheckoutMutation();

  const [activeTab, setActiveTab] = useState<'store' | 'orders'>('store');
  const [searchQuery, setSearchQuery] = useState('');
  const [orderSearchQuery, setOrderSearchQuery] = useState('');
  const [orderFilter, setOrderFilter] = useState<CustomerOrderFilter>('ALL');
  const [trackedOrderModal, setTrackedOrderModal] = useState<SalesOrder | null>(null);
  const [cartQuantities, setCartQuantities] = useState<Record<string, number>>(
    () => buildCartMapFromPendingAndParams(searchParams).quantities
  );
  const [paymentMethod, setPaymentMethod] = useState<SalesPaymentMethod>('MOBILE_BANKING');
  const [selectedGateway, setSelectedGateway] = useState<string>('');
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const handledPendingRef = useRef(false);

  const storeGateways = overview?.store_payment_gateways ?? [];
  const onlineStoreGateways = storeGateways.filter((g) => g.provider !== 'manual');
  const resolvedGateway =
    selectedGateway &&
    (selectedGateway === 'cod' || storeGateways.some((g) => g.provider === selectedGateway))
      ? selectedGateway
      : storeGateways[0]?.provider || 'cod';
  const effectivePaymentMethod =
    storeGateways.length > 0 ? deriveSalesPaymentMethod(resolvedGateway) : paymentMethod;
  const isOnlineGatewaySelected =
    storeGateways.length > 0 && resolvedGateway !== 'cod' && resolvedGateway !== 'manual';

  const batches = overview?.available_batches ?? [];
  const salesOrders = overview?.sales_orders ?? [];
  const primaryProfile = overview?.profiles[0];

  useEffect(() => {
    if (!overview || handledPendingRef.current) return;
    const { quantities, addedNames, hadPending } = buildCartMapFromPendingAndParams(searchParams);
    if (!hadPending) return;
    handledPendingRef.current = true;
    clearPendingCartItems();

    const matchedCount = batches.filter((b) => (quantities[b.id] ?? 0) > 0).length;
    if (matchedCount > 0) {
      const label = addedNames.length > 0 ? addedNames.join(', ') : `${matchedCount} item(s)`;
      toast.success(`${label} added to your cart — ready to checkout!`);
    }
    if (searchParams.get('add_batch')) {
      router.replace('/patient-portal/orders', { scroll: false });
    }
  }, [overview, batches, searchParams, router]);

  const filteredBatches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter(
      (b) =>
        b.medicine_name.toLowerCase().includes(q) ||
        b.generic_name.toLowerCase().includes(q) ||
        b.batch_number.toLowerCase().includes(q)
    );
  }, [batches, searchQuery]);

  const cartLines = useMemo(
    () =>
      batches
        .map((b) => ({
          batch: b,
          quantity: Math.min(b.available_qty, cartQuantities[b.id] ?? 0),
        }))
        .filter((l) => l.quantity > 0),
    [batches, cartQuantities]
  );

  const cartSubtotal = cartLines.reduce(
    (sum, line) => sum + Number(line.batch.selling_price || 0) * line.quantity,
    0
  );
  const totalSpent = salesOrders
    .filter((o) => o.payment_status !== 'CANCELLED' && o.payment_status !== 'REFUNDED')
    .reduce((sum, o) => sum + Number(o.net_total || 0), 0);

  const filteredOrders = useMemo(() => {
    const q = orderSearchQuery.trim().toLowerCase();
    return salesOrders.filter((ord) => {
      const ful = resolveOrderFulfillment(ord);
      if (orderFilter === 'DELIVERED' && ful !== 'DELIVERED') return false;
      if (
        orderFilter === 'IN_PROGRESS' &&
        (ful === 'DELIVERED' || ful === 'CANCELLED')
      ) {
        return false;
      }
      if (orderFilter === 'UNPAID' && ord.payment_status !== 'PENDING' && ord.payment_status !== 'PARTIAL') {
        return false;
      }
      if (orderFilter === 'CANCELLED' && ful !== 'CANCELLED') return false;
      if (!q) return true;
      return (
        ord.invoice_no.toLowerCase().includes(q) ||
        (ord.branch_name || '').toLowerCase().includes(q) ||
        ord.line_items.some((item) => item.medicine_name.toLowerCase().includes(q))
      );
    });
  }, [salesOrders, orderSearchQuery, orderFilter]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  if (isError || !overview) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-white p-8 text-center text-sm text-slate-600 dark:border-rose-900/50 dark:bg-slate-900 dark:text-slate-300">
        Unable to verify Patient Portal session. Please sign in with a valid Patient access token to order medicines or view invoices.
      </div>
    );
  }

  const startOrderGatewayCheckout = async (
    orderId: string,
    provider: string
  ): Promise<boolean> => {
    const checkout = await initiateCheckout({
      scope: 'store',
      provider,
      target_type: 'order',
      target_id: orderId,
      frontend_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
    }).unwrap();

    if (checkout.payment_url) {
      toast.success(`Redirecting to ${provider.toUpperCase()} payment page...`);
      window.location.assign(checkout.payment_url);
      return true;
    }
    throw new Error('Payment gateway did not return a checkout URL.');
  };

  const handlePayExistingOrder = async (orderId: string, invoiceNo: string, provider: string) => {
    setPayingOrderId(orderId);
    try {
      await startOrderGatewayCheckout(orderId, provider);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not start online payment checkout.';
      toast.error(`${msg} (Order ${invoiceNo})`);
    } finally {
      setPayingOrderId(null);
    }
  };

  const handlePlaceOrder = async () => {
    if (cartLines.length === 0) {
      toast.error('Add quantity for at least one in-stock medicine.');
      return;
    }
    let createdOrderId = '';
    let createdInvoiceNo = '';
    try {
      const order = await createOnlineOrder({
        patient: primaryProfile?.id,
        payment_method: effectivePaymentMethod,
        ...(storeGateways.length > 0 && resolvedGateway !== 'cod'
          ? { payment_gateway: resolvedGateway }
          : {}),
        items: cartLines.map((l) => ({ batch: l.batch.id, quantity: l.quantity })),
      }).unwrap();

      createdOrderId = order.id;
      createdInvoiceNo = order.invoice_no;
      setCartQuantities({});
      clearPendingCartItems();

      if (isOnlineGatewaySelected) {
        await startOrderGatewayCheckout(order.id, resolvedGateway);
        return;
      }

      if (storeGateways.length > 0 && resolvedGateway === 'manual') {
        toast.info(
          `Order ${order.invoice_no} placed (Pending). Complete bank transfer using the instructions provided.`
        );
      } else {
        toast.success(
          `Order ${order.invoice_no} placed (${formatCurrency(order.net_total)}) and sent to Pharmacy!`
        );
      }
      setActiveTab('orders');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to place online order.';
      if (createdOrderId && createdInvoiceNo) {
        setActiveTab('orders');
        toast.error(
          `${msg} Order ${createdInvoiceNo} is saved as Pending — click Pay Now to retry.`
        );
      } else {
        toast.error(msg);
      }
    }
  };

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <ShoppingBag className="h-3.5 w-3.5 text-purple-300" />
              Online Pharmacy Store
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Order Medicines &amp; View Invoices
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Order verified in-stock medicines directly from your linked pharmacy branch and track every invoice synced with counter fulfillment.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">In Stock</p>
              <p className="font-display mt-0.5 text-sm font-bold text-white">{batches.length}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">In Cart</p>
              <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                {cartLines.length}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">My Orders</p>
              <p className="font-display mt-0.5 text-sm font-bold text-purple-300">
                {salesOrders.length}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total Spent</p>
              <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                {formatCurrency(totalSpent)}
              </p>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <AceternitySegmentedTabs
          layoutId="pt-orders-tab"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'store', label: `Order Medicines Online (${batches.length})` },
            { value: 'orders', label: `My Orders & Invoices (${salesOrders.length})` },
          ]}
        />

        {activeTab === 'store' && (
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search medicine or generic..."
              className="h-9 pl-9 text-xs"
            />
          </div>
        )}
      </div>

      {activeTab === 'store' ? (
        <div className="grid items-start gap-6 lg:grid-cols-12">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:col-span-8">
            {filteredBatches.length === 0 ? (
              <AceternitySpotlightCard className="sm:col-span-2">
                <CardContent className="py-10 text-center text-xs text-slate-500">
                  No in-stock medicines match your search.
                </CardContent>
              </AceternitySpotlightCard>
            ) : (
              filteredBatches.map((batch) => {
                const qty = cartQuantities[batch.id] ?? 0;
                return (
                  <AceternitySpotlightCard
                    key={batch.id}
                    className={
                      qty > 0
                        ? 'border-purple-300 ring-1 ring-purple-200 dark:border-purple-700 dark:ring-purple-900/50'
                        : undefined
                    }
                  >
                    <CardContent className="space-y-3 pt-4 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                            {batch.medicine_name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {batch.generic_name} · Batch {batch.batch_number}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-purple-600 dark:text-purple-400">
                          {formatCurrency(batch.selling_price)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {batch.available_qty} left
                          </span>{' '}
                          · Exp {formatDate(batch.expiry_date)}
                        </div>
                        {qty === 0 ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setCartQuantities((prev) => ({
                                ...prev,
                                [batch.id]: 1,
                              }))
                            }
                            className="h-7 border-purple-200 bg-purple-50/70 px-2.5 text-[11px] font-semibold text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300"
                          >
                            <Plus className="h-3 w-3" />
                            Add to Cart
                          </Button>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease ${batch.medicine_name}`}
                              onClick={() =>
                                setCartQuantities((prev) => ({
                                  ...prev,
                                  [batch.id]: Math.max(0, (prev[batch.id] ?? 0) - 1),
                                }))
                              }
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <Input
                              type="number"
                              min={0}
                              max={batch.available_qty}
                              aria-label={`${batch.medicine_name} quantity`}
                              value={qty}
                              onChange={(e) =>
                                setCartQuantities((prev) => ({
                                  ...prev,
                                  [batch.id]: Math.max(
                                    0,
                                    Math.min(batch.available_qty, Number(e.target.value) || 0)
                                  ),
                                }))
                              }
                              className="h-7 w-14 text-center font-mono text-xs"
                            />
                            <button
                              type="button"
                              aria-label={`Increase ${batch.medicine_name}`}
                              onClick={() =>
                                setCartQuantities((prev) => ({
                                  ...prev,
                                  [batch.id]: Math.min(batch.available_qty, (prev[batch.id] ?? 0) + 1),
                                }))
                              }
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </CardContent>
                  </AceternitySpotlightCard>
                );
              })
            )}
          </div>

          <AceternitySpotlightCard className="lg:sticky lg:top-6 lg:col-span-4">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <ShoppingCart className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                  Order Summary
                </CardTitle>
                <CardDescription>Direct checkout into Pharmacy Orders</CardDescription>
              </div>
              {cartLines.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setCartQuantities({})}
                  className="h-7 text-[11px] text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </Button>
              )}
            </CardHeader>
            <CardContent className="space-y-4 pt-4 text-xs">
              {cartLines.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-slate-500 dark:border-slate-800">
                  Add medicines from the left to build your order.
                </p>
              ) : (
                <div className="space-y-2">
                  {cartLines.map(({ batch, quantity }) => (
                    <div
                      key={batch.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-slate-50/80 px-2.5 py-2 dark:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">
                          {batch.medicine_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {quantity} × {formatCurrency(batch.selling_price)}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {formatCurrency(Number(batch.selling_price) * quantity)}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex items-center justify-between text-sm font-bold">
                  <span>Order Total</span>
                  <span className="font-mono text-purple-600 dark:text-purple-400">
                    {formatCurrency(cartSubtotal)}
                  </span>
                </div>

                {storeGateways.length > 0 ? (
                  <StoreGatewaySelector
                    gateways={storeGateways}
                    value={resolvedGateway}
                    onChange={setSelectedGateway}
                    fallbackValue="cod"
                    fallbackLabel="Cash on Delivery"
                    ariaLabel="Online Payment Method"
                  />
                ) : (
                  <div className="space-y-1.5">
                    <select
                      aria-label="Online Payment Method"
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as SalesPaymentMethod)}
                      className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="MOBILE_BANKING">bKash / Mobile Banking</option>
                      <option value="CARD">Card Payment</option>
                      <option value="CASH">Cash on Delivery</option>
                    </select>
                    {paymentMethod !== 'CASH' && (
                      <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-200">
                        Online gateway is not enabled by this pharmacy yet; order will be saved as Pending for pharmacy confirmation.
                      </p>
                    )}
                  </div>
                )}

                <Button
                  type="button"
                  disabled={isOrdering || isInitiatingCheckout || cartLines.length === 0}
                  onClick={handlePlaceOrder}
                  className="w-full bg-purple-600 text-white hover:bg-purple-500"
                >
                  <ShoppingBag className="h-4 w-4" />
                  {isInitiatingCheckout
                    ? 'Redirecting to Payment...'
                    : isOrdering
                      ? 'Placing Order...'
                      : 'Place Online Medicine Order'}
                </Button>
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Customer Order Filters & Refresh */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `All (${salesOrders.length})` },
                  { id: 'IN_PROGRESS', label: 'In Progress' },
                  { id: 'UNPAID', label: 'Pending Payment' },
                  { id: 'DELIVERED', label: 'Delivered' },
                  { id: 'CANCELLED', label: 'Cancelled' },
                ] as Array<{ id: CustomerOrderFilter; label: string }>
              ).map((pill) => (
                <Button
                  key={pill.id}
                  type="button"
                  size="sm"
                  variant={orderFilter === pill.id ? 'default' : 'outline'}
                  className="h-7 rounded-full px-3 text-xs"
                  onClick={() => setOrderFilter(pill.id)}
                >
                  {pill.label}
                </Button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-400" />
                <Input
                  value={orderSearchQuery}
                  onChange={(e) => setOrderSearchQuery(e.target.value)}
                  placeholder="Search invoice or medicine..."
                  className="h-8 pl-8 text-xs"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 px-3 text-xs"
                disabled={isFetching}
                onClick={() => void refetch()}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {filteredOrders.length === 0 ? (
              <AceternitySpotlightCard className="md:col-span-2">
                <CardContent className="flex flex-col items-center gap-3 py-10 text-center text-xs text-slate-500">
                  <p>
                    {salesOrders.length === 0
                      ? 'No pharmacy orders placed yet.'
                      : 'No orders match your selected filter or search.'}
                  </p>
                  {salesOrders.length === 0 ? (
                    <Link href="/patient-portal/prescriptions">
                      <Button size="sm" variant="outline">
                        <FileText className="h-3.5 w-3.5" />
                        View My E-Prescriptions
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setOrderFilter('ALL');
                        setOrderSearchQuery('');
                      }}
                    >
                      Show All Orders
                    </Button>
                  )}
                </CardContent>
              </AceternitySpotlightCard>
            ) : (
              filteredOrders.map((order) => {
                const effectiveFul = resolveOrderFulfillment(order);
                const fulMeta = getFulfillmentBadgeProps(effectiveFul);
                const activeStageIdx = PROGRESS_STAGES.findIndex((s) => s.key === effectiveFul);
                const isOnline =
                  order.order_source === 'ONLINE' ||
                  order.invoice_no.toUpperCase().startsWith('WEB-');
                const gwName = String(order.payment_breakdown?.gateway_name || order.payment_breakdown?.gateway || '').trim();
                const savedProv = String(order.payment_breakdown?.gateway || '').trim().toLowerCase();
                const matchedGw =
                  onlineStoreGateways.find((g) => g.provider === savedProv) ||
                  onlineStoreGateways[0];
                const gwLabel = matchedGw ? matchedGw.display_name || matchedGw.provider.toUpperCase() : '';
                const isThisPaying = payingOrderId === order.id;

                return (
                  <AceternitySpotlightCard key={order.id}>
                    <CardContent className="space-y-3.5 pt-5 text-xs">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <Receipt className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                              {order.invoice_no}
                            </span>
                            <Badge variant={isOnline ? 'info' : 'outline'} className="gap-1 text-[10px]">
                              {isOnline ? <Globe className="h-2.5 w-2.5" /> : <Store className="h-2.5 w-2.5" />}
                              {isOnline ? 'ONLINE' : 'COUNTER'}
                            </Badge>
                          </div>
                          <p className="mt-1 text-slate-500 dark:text-slate-400">
                            {order.branch_name ? `${order.branch_name} · ` : ''}
                            {gwName || order.payment_method.replace('_', ' ')} · {formatDate(order.created_at)}
                          </p>
                        </div>

                        <div className="text-right">
                          <p className="font-mono text-base font-extrabold text-slate-900 dark:text-white">
                            {formatCurrency(order.net_total)}
                          </p>
                          <div className="mt-1 flex flex-wrap justify-end gap-1">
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
                              {order.payment_status}
                            </Badge>
                          </div>
                        </div>
                      </div>

                      {/* Live 5-Step Progress Strip */}
                      {effectiveFul === 'CANCELLED' ? (
                        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
                          <XCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            {order.delivery_note || 'This order was cancelled or refunded.'}
                          </span>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-950/50">
                          <div className="grid grid-cols-5 gap-1">
                            {PROGRESS_STAGES.map((stage, idx) => {
                              const done =
                                activeStageIdx === PROGRESS_STAGES.length - 1 ||
                                idx <= activeStageIdx;
                              const isCurrent = idx === activeStageIdx;
                              return (
                                <div key={stage.key} className="space-y-1 text-center">
                                  <div
                                    className={`h-1.5 w-full rounded-full transition-colors ${
                                      done
                                        ? isCurrent && activeStageIdx < PROGRESS_STAGES.length - 1
                                          ? 'bg-purple-600'
                                          : 'bg-emerald-500'
                                        : 'bg-slate-200 dark:bg-slate-800'
                                    }`}
                                  />
                                  <p
                                    className={`truncate text-[10px] font-semibold ${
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

                      {order.delivery_note && effectiveFul !== 'CANCELLED' && (
                        <div className="flex items-start gap-2 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                          <Truck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
                          <span>
                            <strong>Pharmacy Update:</strong> {order.delivery_note}
                          </span>
                        </div>
                      )}

                      {order.line_items && order.line_items.length > 0 && (
                        <div className="space-y-1 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                          {order.line_items.map((item) => (
                            <div key={item.id} className="flex items-center justify-between">
                              <span className="text-slate-700 dark:text-slate-300">
                                {item.medicine_name} × {item.quantity}
                              </span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {formatCurrency(item.line_total)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setTrackedOrderModal(order)}
                          className="h-7 gap-1.5 px-3 text-[11px]"
                        >
                          <Truck className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                          Track &amp; View Invoice
                        </Button>

                        {order.payment_status === 'PENDING' && matchedGw && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={isThisPaying || isInitiatingCheckout}
                            onClick={() =>
                              handlePayExistingOrder(order.id, order.invoice_no, matchedGw.provider)
                            }
                            className="h-7 gap-1 bg-purple-600 px-3 text-[11px] text-white hover:bg-purple-500"
                          >
                            <CreditCard className="h-3 w-3" />
                            {isThisPaying ? 'Redirecting...' : `Pay Now (${gwLabel})`}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </AceternitySpotlightCard>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Detailed Customer Order Tracking & Invoice Modal */}
      {trackedOrderModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
          onClick={() => setTrackedOrderModal(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800 print:hidden">
              <div>
                <div className="flex items-center gap-2">
                  <PackageCheck className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Order Tracking &amp; Invoice Details
                  </h3>
                </div>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {trackedOrderModal.invoice_no} · Placed {formatDate(trackedOrderModal.created_at)}
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setTrackedOrderModal(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/50">
                <div className="space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Current Status
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={getFulfillmentBadgeProps(resolveOrderFulfillment(trackedOrderModal)).variant}>
                      {trackedOrderModal.fulfillment_status_label ||
                        getFulfillmentBadgeProps(resolveOrderFulfillment(trackedOrderModal)).label}
                    </Badge>
                    <Badge
                      variant={
                        trackedOrderModal.payment_status === 'PAID'
                          ? 'success'
                          : trackedOrderModal.payment_status === 'CANCELLED'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      Payment: {trackedOrderModal.payment_status}
                    </Badge>
                  </div>
                  {trackedOrderModal.status_updated_at && (
                    <p className="text-[11px] text-slate-500">
                      Last updated: {formatDate(trackedOrderModal.status_updated_at)}
                    </p>
                  )}
                </div>

                <div className="text-right">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    Net Payable
                  </p>
                  <p className="font-mono text-xl font-extrabold text-purple-600 dark:text-purple-400">
                    {formatCurrency(trackedOrderModal.net_total)}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    <Building2 className="mr-1 inline h-3 w-3" />
                    {trackedOrderModal.branch_name || 'Main Branch'}
                  </p>
                </div>
              </div>

              {trackedOrderModal.delivery_note && (
                <div className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50/80 px-3.5 py-2.5 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200">
                  <Truck className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  <div>
                    <p className="font-bold">Pharmacist / Delivery Update</p>
                    <p>{trackedOrderModal.delivery_note}</p>
                  </div>
                </div>
              )}

              {/* Vertical Timeline */}
              <div className="space-y-2">
                <p className="font-bold uppercase tracking-wider text-slate-500">
                  Live Order Timeline
                </p>
                <div className="space-y-2.5">
                  {buildFallbackTimeline(trackedOrderModal).map((step) => {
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
                          <p className="font-bold text-slate-900 dark:text-white">{step.step}</p>
                          <p className="text-slate-600 dark:text-slate-400">{step.note}</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Itemized Receipt Breakdown */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-2 font-bold uppercase tracking-wider text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
                  Medicines &amp; Invoice Breakdown
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {trackedOrderModal.line_items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between px-4 py-2.5"
                    >
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {item.medicine_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {item.quantity} × {formatCurrency(item.unit_price)}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {formatCurrency(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="space-y-1 border-t border-slate-200 bg-slate-50/60 px-4 py-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-mono">{formatCurrency(trackedOrderModal.subtotal)}</span>
                  </div>
                  {Number(trackedOrderModal.discount_amount || 0) > 0 && (
                    <div className="flex justify-between text-emerald-600">
                      <span>Discount</span>
                      <span className="font-mono">
                        -{formatCurrency(trackedOrderModal.discount_amount)}
                      </span>
                    </div>
                  )}
                  {Number(trackedOrderModal.tax_amount || 0) > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>Tax / VAT</span>
                      <span className="font-mono">{formatCurrency(trackedOrderModal.tax_amount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-extrabold text-slate-900 dark:border-slate-800 dark:text-white">
                    <span>Net Total</span>
                    <span className="font-mono">{formatCurrency(trackedOrderModal.net_total)}</span>
                  </div>
                  {trackedOrderModal.payment_breakdown?.transaction_ref && (
                    <div className="flex justify-between pt-1 text-[11px] text-slate-500">
                      <span>Transaction Ref</span>
                      <span className="font-mono font-semibold">
                        {String(trackedOrderModal.payment_breakdown.transaction_ref)}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60 print:hidden">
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
              <Button type="button" size="sm" onClick={() => setTrackedOrderModal(null)}>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function PatientOrdersPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        </div>
      }
    >
      <PatientOrdersContent />
    </Suspense>
  );
}
