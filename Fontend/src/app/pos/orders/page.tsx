'use client';

import type { ColumnDef } from '@tanstack/react-table';
import {
  CheckCircle2,
  ClipboardCheck,
  Globe,
  MapPin,
  PackageCheck,
  PackagePlus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShoppingCart,
  Store,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { SalesReturnModal } from '@/components/pos/SalesReturnModal';
import { ThermalReceiptModal } from '@/components/pos/ThermalReceiptView';
import { AceternitySegmentedTabs } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetSalesOrdersQuery,
  useGetSalesReturnsQuery,
  useGetTenantsQuery,
  useUpdateSalesOrderMutation,
} from '@/store/api/pharmacyApi';
import type {
  OrderFulfillmentStatus,
  SalesOrder,
  SalesPaymentStatus,
  SalesReturn,
} from '@/types/schema';

type SourceFilter = 'ALL' | 'ONLINE' | 'COUNTER';
type StatusFilter = 'ALL' | SalesPaymentStatus;
type FulfillmentFilter = 'ALL' | OrderFulfillmentStatus;

const FULFILLMENT_OPTIONS: Array<{
  value: OrderFulfillmentStatus;
  label: string;
  shortLabel: string;
  badgeVariant: 'warning' | 'info' | 'default' | 'success' | 'danger';
}> = [
  { value: 'PENDING', label: 'Order Placed', shortLabel: 'Placed', badgeVariant: 'warning' },
  { value: 'CONFIRMED', label: 'Confirmed by Pharmacist', shortLabel: 'Confirmed', badgeVariant: 'info' },
  { value: 'PACKING', label: 'Packing & QC', shortLabel: 'Packing', badgeVariant: 'info' },
  { value: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', shortLabel: 'Dispatched', badgeVariant: 'default' },
  { value: 'DELIVERED', label: 'Delivered / Picked Up', shortLabel: 'Delivered', badgeVariant: 'success' },
  { value: 'CANCELLED', label: 'Cancelled', shortLabel: 'Cancelled', badgeVariant: 'danger' },
];

function getEffectiveFulfillment(order: SalesOrder): OrderFulfillmentStatus {
  if (order.payment_status === 'CANCELLED' || order.payment_status === 'REFUNDED') {
    return 'CANCELLED';
  }
  if (order.fulfillment_status) return order.fulfillment_status;
  return order.payment_status === 'PAID' ? 'CONFIRMED' : 'PENDING';
}

function getFulfillmentMeta(status: OrderFulfillmentStatus) {
  return (
    FULFILLMENT_OPTIONS.find((opt) => opt.value === status) ?? FULFILLMENT_OPTIONS[0]
  );
}

function getNextFulfillmentStage(
  current: OrderFulfillmentStatus
): { next: OrderFulfillmentStatus; label: string } | null {
  switch (current) {
    case 'PENDING':
      return { next: 'CONFIRMED', label: 'Confirm' };
    case 'CONFIRMED':
      return { next: 'PACKING', label: 'Start Packing' };
    case 'PACKING':
      return { next: 'OUT_FOR_DELIVERY', label: 'Dispatch' };
    case 'OUT_FOR_DELIVERY':
      return { next: 'DELIVERED', label: 'Mark Delivered' };
    default:
      return null;
  }
}

function getOrderSource(order: SalesOrder): 'ONLINE' | 'COUNTER' {
  if (order.order_source) return order.order_source;
  return order.invoice_no.toUpperCase().startsWith('WEB-') ? 'ONLINE' : 'COUNTER';
}

export default function PosOrdersPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const { data: tenants = [] } = useGetTenantsQuery();
  const {
    data: orders = [],
    isLoading,
    isFetching,
    refetch,
  } = useGetSalesOrdersQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: salesReturns = [], refetch: refetchReturns } = useGetSalesReturnsQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const [updateSalesOrder, { isLoading: isUpdating }] = useUpdateSalesOrderMutation();

  const [ledgerTab, setLedgerTab] = useState<'orders' | 'returns'>('orders');
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [fulfillmentFilter, setFulfillmentFilter] = useState<FulfillmentFilter>('ALL');
  const [activeInvoice, setActiveInvoice] = useState<SalesOrder | null>(null);
  const [activeReturnReceipt, setActiveReturnReceipt] = useState<SalesReturn | null>(null);
  const [returningOrder, setReturningOrder] = useState<SalesOrder | null>(null);
  const [editingOrder, setEditingOrder] = useState<SalesOrder | null>(null);
  const [editFulfillment, setEditFulfillment] = useState<OrderFulfillmentStatus>('PENDING');
  const [editPaymentStatus, setEditPaymentStatus] = useState<SalesPaymentStatus>('PENDING');
  const [editDeliveryNote, setEditDeliveryNote] = useState('');

  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const stats = useMemo(() => {
    const pendingWeb = orders.filter(
      (o) => getOrderSource(o) === 'ONLINE' && getEffectiveFulfillment(o) !== 'DELIVERED' && getEffectiveFulfillment(o) !== 'CANCELLED'
    );
    const paid = orders.filter((o) => o.payment_status === 'PAID');
    const returned = orders.filter(
      (o) => o.payment_status === 'CANCELLED' || o.payment_status === 'REFUNDED'
    );
    const paidRevenue = paid.reduce((sum, o) => sum + Number(o.net_total || 0), 0);
    const totalRevenue = orders
      .filter((o) => o.payment_status !== 'CANCELLED' && o.payment_status !== 'REFUNDED')
      .reduce((sum, o) => sum + Number(o.net_total || 0), 0);

    return {
      totalCount: orders.length,
      totalRevenue,
      pendingWebCount: pendingWeb.length,
      paidCount: paid.length,
      paidRevenue,
      returnedCount: returned.length,
    };
  }, [orders]);

  const filteredOrders = useMemo(
    () =>
      orders.filter((order) => {
        const src = getOrderSource(order);
        if (sourceFilter !== 'ALL' && src !== sourceFilter) return false;
        if (statusFilter !== 'ALL' && order.payment_status !== statusFilter) return false;
        if (
          fulfillmentFilter !== 'ALL' &&
          getEffectiveFulfillment(order) !== fulfillmentFilter
        ) {
          return false;
        }
        return true;
      }),
    [orders, sourceFilter, statusFilter, fulfillmentFilter]
  );

  const handleStatusChange = async (
    order: SalesOrder,
    updates: {
      payment_status?: SalesPaymentStatus;
      fulfillment_status?: OrderFulfillmentStatus;
      delivery_note?: string;
    },
    successMessage: string
  ) => {
    try {
      const updated = await updateSalesOrder({
        id: order.id,
        ...updates,
      }).unwrap();
      if (activeInvoice?.id === updated.id) {
        setActiveInvoice(updated);
      }
      toast.success(successMessage);
      return updated;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Unable to update order status.');
      return null;
    }
  };

  const openManageOrderModal = (order: SalesOrder) => {
    setEditingOrder(order);
    setEditFulfillment(getEffectiveFulfillment(order));
    setEditPaymentStatus(order.payment_status);
    setEditDeliveryNote(order.delivery_note || '');
  };

  const handleSaveOrderModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder) return;
    const updated = await handleStatusChange(
      editingOrder,
      {
        fulfillment_status: editFulfillment,
        ...(editingOrder.payment_status !== 'CANCELLED' &&
        editingOrder.payment_status !== 'REFUNDED' &&
        editFulfillment !== 'CANCELLED'
          ? { payment_status: editPaymentStatus }
          : {}),
        delivery_note: editDeliveryNote.trim(),
      },
      `Order ${editingOrder.invoice_no} updated to "${getFulfillmentMeta(editFulfillment).label}".`
    );
    if (updated) {
      setEditingOrder(null);
    }
  };

  const columns: ColumnDef<SalesOrder, unknown>[] = [
    {
      accessorKey: 'invoice_no',
      header: 'Invoice & Channel',
      cell: ({ row }) => {
        const order = row.original;
        const isOnline = getOrderSource(order) === 'ONLINE';
        return (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-xs font-bold">{order.invoice_no}</span>
              <Badge variant={isOnline ? 'info' : 'outline'} className="gap-1 text-[10px]">
                {isOnline ? <Globe className="h-2.5 w-2.5" /> : <Store className="h-2.5 w-2.5" />}
                {isOnline ? 'ONLINE' : 'COUNTER'}
              </Badge>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{formatDate(order.created_at)}</p>
          </div>
        );
      },
    },
    {
      accessorKey: 'patient_name',
      header: 'Customer & Cashier',
      cell: ({ row }) => {
        const order = row.original;
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-medium">{order.patient_name || 'Walk-in Customer'}</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Cashier: {order.cashier_name || (getOrderSource(order) === 'ONLINE' ? 'Self-Checkout' : 'POS Staff')}
            </p>
          </div>
        );
      },
    },
    {
      id: 'items_racks',
      header: 'Items & Rack Picking',
      cell: ({ row }) => {
        const items = row.original.line_items || [];
        return (
          <div className="flex max-w-xs flex-wrap gap-1">
            {items.slice(0, 3).map((item) => (
              <span
                key={item.id}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50/80 px-1.5 py-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-800/60"
              >
                <span className="font-medium">{item.medicine_name}</span>
                <span className="font-mono text-slate-500 dark:text-slate-400">x{item.quantity}</span>
                {item.rack_location && (
                  <span className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400">
                    <MapPin className="h-2.5 w-2.5" />
                    {item.rack_location}
                  </span>
                )}
              </span>
            ))}
            {items.length > 3 && (
              <Badge variant="outline" className="text-[10px]">
                +{items.length - 3} more
              </Badge>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: 'net_total',
      header: 'Payment & Progress',
      cell: ({ row }) => {
        const order = row.original;
        const payVariant =
          order.payment_status === 'PAID'
            ? 'success'
            : order.payment_status === 'PENDING' || order.payment_status === 'PARTIAL'
              ? 'warning'
              : 'danger';
        const effectiveFul = getEffectiveFulfillment(order);
        const fulMeta = getFulfillmentMeta(effectiveFul);
        return (
          <div className="space-y-1.5">
            <p className="font-mono text-sm font-bold">{formatCurrency(order.net_total)}</p>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant={fulMeta.badgeVariant} className="text-[10px]">
                {fulMeta.shortLabel}
              </Badge>
              <Badge variant={payVariant} className="text-[10px]">
                Pay: {order.payment_status}
              </Badge>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {order.payment_method.replace('_', ' ')}
              </span>
            </div>
            {order.delivery_note && (
              <p className="max-w-[210px] truncate text-[11px] text-sky-700 dark:text-sky-300">
                Note: {order.delivery_note}
              </p>
            )}
          </div>
        );
      },
    },
    {
      id: 'actions',
      header: 'Fulfillment Controls',
      cell: ({ row }) => {
        const order = row.original;
        const isClosed =
          order.payment_status === 'CANCELLED' || order.payment_status === 'REFUNDED';
        const effectiveFul = getEffectiveFulfillment(order);
        const nextStage = isClosed ? null : getNextFulfillmentStage(effectiveFul);
        const hasReturnable = order.line_items.some(
          (item) => item.quantity - Number(order.returned_qty_by_item?.[item.id] ?? 0) > 0
        );
        const canReturn =
          (order.payment_status === 'PAID' || order.payment_status === 'PARTIAL') && hasReturnable;
        return (
          <div className="flex flex-col gap-1.5">
            {!isClosed && (
              <div className="flex flex-wrap items-center gap-1.5">
                <select
                  aria-label={`Change fulfillment status for ${order.invoice_no}`}
                  value={effectiveFul}
                  disabled={isUpdating}
                  onChange={(e) => {
                    const nextFul = e.target.value as OrderFulfillmentStatus;
                    if (nextFul === effectiveFul) return;
                    void handleStatusChange(
                      order,
                      { fulfillment_status: nextFul },
                      nextFul === 'CANCELLED'
                        ? `Order ${order.invoice_no} cancelled and stock restored atomically.`
                        : `Order ${order.invoice_no} status set to ${getFulfillmentMeta(nextFul).label}.`
                    );
                  }}
                  className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-800 focus:border-sky-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {FULFILLMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>

                {nextStage && (
                  <Button
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    disabled={isUpdating}
                    onClick={() =>
                      void handleStatusChange(
                        order,
                        { fulfillment_status: nextStage.next },
                        `Order ${order.invoice_no} updated to ${getFulfillmentMeta(nextStage.next).label}.`
                      )
                    }
                  >
                    {nextStage.next === 'DELIVERED' ? (
                      <PackageCheck className="h-3.5 w-3.5" />
                    ) : nextStage.next === 'OUT_FOR_DELIVERY' ? (
                      <Truck className="h-3.5 w-3.5" />
                    ) : (
                      <ClipboardCheck className="h-3.5 w-3.5" />
                    )}
                    {nextStage.label}
                  </Button>
                )}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {order.payment_status === 'PENDING' && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 border-emerald-200 px-2 text-xs text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                  disabled={isUpdating}
                  onClick={() =>
                    void handleStatusChange(
                      order,
                      { payment_status: 'PAID' },
                      `Order ${order.invoice_no} confirmed & marked PAID.`
                    )
                  }
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Mark Paid
                </Button>
              )}
              {!isClosed && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs"
                  onClick={() => openManageOrderModal(order)}
                >
                  Update / Note
                </Button>
              )}
              {order.payment_status === 'PENDING' && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs text-rose-600 hover:text-rose-700"
                  disabled={isUpdating}
                  onClick={() =>
                    void handleStatusChange(
                      order,
                      { payment_status: 'CANCELLED', fulfillment_status: 'CANCELLED' },
                      `Order ${order.invoice_no} cancelled and stock restored atomically.`
                    )
                  }
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Cancel
                </Button>
              )}
              {canReturn && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 px-2 text-xs text-amber-600 hover:text-amber-700"
                  onClick={() => setReturningOrder(order)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Return
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="h-7 gap-1 px-2 text-xs"
                onClick={() => setActiveInvoice(order)}
              >
                <Printer className="h-3.5 w-3.5" />
                Receipt
              </Button>
            </div>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-sky-500/25 bg-gradient-to-r from-sky-500/10 via-emerald-500/5 to-white p-5 sm:flex-row sm:items-center sm:justify-between dark:to-slate-900">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-sky-600 text-white">
              <Receipt className="h-4 w-4" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight">Online &amp; Counter Orders</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Process patient online portal orders, verify counter invoices, and cancel or refund with automatic atomic batch restocking.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={isFetching}
            onClick={() => {
              void refetch();
              void refetchReturns();
            }}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link href="/pos">
            <Button size="sm" className="gap-1.5">
              <ShoppingCart className="h-4 w-4" />
              POS Counter
            </Button>
          </Link>
          <Link href="/pos/purchases">
            <Button variant="outline" size="sm" className="gap-1.5">
              <PackagePlus className="h-4 w-4" />
              Purchase &amp; Stock-In
            </Button>
          </Link>
        </div>
      </div>

      {/* Clickable KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setSourceFilter('ALL');
            setStatusFilter('ALL');
            setFulfillmentFilter('ALL');
          }}
          className="text-left"
        >
          <Card
            className={`transition hover:border-teal-400/70 ${
              sourceFilter === 'ALL' && statusFilter === 'ALL' ? 'border-teal-500 ring-1 ring-teal-500/25' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <CardDescription>Active Gross Orders</CardDescription>
              <CardTitle className="text-2xl">{stats.totalCount}</CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 dark:text-slate-400">
              {formatCurrency(stats.totalRevenue)} total non-cancelled sales
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('ONLINE');
            setStatusFilter('ALL');
            setFulfillmentFilter('PENDING');
          }}
          className="text-left"
        >
          <Card
            className={`transition hover:border-amber-500/50 ${
              sourceFilter === 'ONLINE' && statusFilter === 'PENDING'
                ? 'border-amber-500 ring-1 ring-amber-500/30'
                : ''
            }`}
          >
            <CardHeader className="pb-2">
              <CardDescription>Pending Online Web Orders</CardDescription>
              <CardTitle className="flex items-center gap-2 text-2xl text-amber-600 dark:text-amber-400">
                {stats.pendingWebCount}
                {stats.pendingWebCount > 0 && <Badge variant="warning">Action Needed</Badge>}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 dark:text-slate-400">
              Patient portal orders waiting counter dispatch confirmation
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('ALL');
            setStatusFilter('PAID');
            setFulfillmentFilter('ALL');
          }}
          className="text-left"
        >
          <Card
            className={`transition hover:border-emerald-500/50 ${
              statusFilter === 'PAID' ? 'border-emerald-500 ring-1 ring-emerald-500/30' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <CardDescription>Settled &amp; Paid Orders</CardDescription>
              <CardTitle className="text-2xl text-emerald-600 dark:text-emerald-400">
                {stats.paidCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 dark:text-slate-400">
              {formatCurrency(stats.paidRevenue)} collected revenue
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => {
            setSourceFilter('ALL');
            setStatusFilter('CANCELLED');
            setFulfillmentFilter('ALL');
          }}
          className="text-left"
        >
          <Card
            className={`transition hover:border-rose-500/50 ${
              statusFilter === 'CANCELLED' || statusFilter === 'REFUNDED'
                ? 'border-rose-500 ring-1 ring-rose-500/30'
                : ''
            }`}
          >
            <CardHeader className="pb-2">
              <CardDescription>Cancelled &amp; Refunded</CardDescription>
              <CardTitle className="text-2xl text-rose-600 dark:text-rose-400">
                {stats.returnedCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 dark:text-slate-400">
              Stock quantities automatically restored to original batches
            </CardContent>
          </Card>
        </button>
      </div>

      {/* Segmented Switch: Sales Orders vs Returns & Credit Notes */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AceternitySegmentedTabs
          layoutId="pos-orders-ledger-tab"
          value={ledgerTab}
          onChange={setLedgerTab}
          options={[
            { value: 'orders', label: `Sales Orders (${orders.length})` },
            { value: 'returns', label: `Returns & Credit Notes (${salesReturns.length})` },
          ]}
        />
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {ledgerTab === 'orders'
            ? 'Issue partial/full sales returns or print 80mm/58mm/A4 receipts from any order'
            : 'Credit notes automatically restock returned batches and update invoice totals'}
        </p>
      </div>

      {/* Filter Bar & Ledger */}
      {ledgerTab === 'orders' ? (
      <Card>
        <CardHeader className="space-y-3 pb-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <CardTitle className="text-base">Sales &amp; Online Order Fulfillment Ledger</CardTitle>
              <CardDescription>
                Showing {filteredOrders.length} of {orders.length} orders
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/60 p-1 dark:border-slate-800 dark:bg-slate-800/40">
                {(['ALL', 'ONLINE', 'COUNTER'] as SourceFilter[]).map((src) => (
                  <Button
                    key={src}
                    type="button"
                    size="sm"
                    variant={sourceFilter === src ? 'default' : 'ghost'}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setSourceFilter(src)}
                  >
                    {src}
                  </Button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/60 p-1 dark:border-slate-800 dark:bg-slate-800/40">
                {(['ALL', 'PENDING', 'PAID', 'CANCELLED', 'REFUNDED'] as StatusFilter[]).map(
                  (st) => (
                    <Button
                      key={st}
                      type="button"
                      size="sm"
                      variant={statusFilter === st ? 'default' : 'ghost'}
                      className="h-7 px-2.5 text-xs"
                      onClick={() => setStatusFilter(st)}
                    >
                      {st}
                    </Button>
                  )
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/60 p-1 dark:border-slate-800 dark:bg-slate-800/40">
                <Button
                  type="button"
                  size="sm"
                  variant={fulfillmentFilter === 'ALL' ? 'default' : 'ghost'}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setFulfillmentFilter('ALL')}
                >
                  All Stages
                </Button>
                {FULFILLMENT_OPTIONS.map((opt) => (
                  <Button
                    key={opt.value}
                    type="button"
                    size="sm"
                    variant={fulfillmentFilter === opt.value ? 'default' : 'ghost'}
                    className="h-7 px-2.5 text-xs"
                    onClick={() => setFulfillmentFilter(opt.value)}
                  >
                    {opt.shortLabel}
                  </Button>
                ))}
              </div>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading sales &amp; online orders...
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={filteredOrders}
              searchPlaceholder="Search invoice number, customer, medicine..."
              exportFilename="sales-orders-ledger.csv"
              pageSize={10}
            />
          )}
        </CardContent>
      </Card>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
          <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <div className="col-span-3">Credit Note &amp; Invoice</div>
            <div className="col-span-3">Customer &amp; Reason</div>
            <div className="col-span-3">Returned Items</div>
            <div className="col-span-1">Refund</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>

          {salesReturns.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No sales returns or credit notes issued yet. Click <strong>Return</strong> on any PAID order to process a return.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {salesReturns.map((ret) => (
                <div
                  key={ret.id}
                  className="grid grid-cols-1 items-center gap-3 border-l-4 border-l-rose-500 px-4 py-3 text-xs lg:grid-cols-12"
                >
                  <div className="space-y-0.5 lg:col-span-3">
                    <p className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                      {ret.credit_note_no}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Orig: <span className="font-mono font-semibold">{ret.invoice_no}</span> ·{' '}
                      {formatDate(ret.created_at)}
                    </p>
                  </div>

                  <div className="min-w-0 space-y-0.5 lg:col-span-3">
                    <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                      {ret.patient_name || 'Walk-in Customer'}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {ret.reason || 'Customer return'}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1 lg:col-span-3">
                    {ret.line_items.map((item) => (
                      <Badge key={item.id} variant="outline" className="text-[10.5px]">
                        {item.medicine_name} x{item.quantity}
                      </Badge>
                    ))}
                    <Badge variant={ret.restock_items ? 'success' : 'warning'} className="text-[10px]">
                      {ret.restock_items ? 'Restocked' : 'Damaged'}
                    </Badge>
                  </div>

                  <div className="space-y-0.5 lg:col-span-1">
                    <p className="font-mono font-bold text-rose-600 tabular-nums">
                      -{formatCurrency(ret.total_refund)}
                    </p>
                    <p className="text-[10px] text-slate-500">
                      {ret.refund_method.replace('_', ' ')}
                    </p>
                  </div>

                  <div className="flex justify-start lg:col-span-2 lg:justify-end">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setActiveReturnReceipt(ret)}
                      className="gap-1.5"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Print Credit Note
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Sales Return & Credit Note Modal */}
      <SalesReturnModal
        order={returningOrder}
        tenantId={activeTenantId}
        onClose={() => setReturningOrder(null)}
        onCreated={(created) => {
          setReturningOrder(null);
          setActiveReturnReceipt(created);
          setLedgerTab('returns');
        }}
      />

      {/* Printable Thermal / A4 Order Receipt Modal */}
      <ThermalReceiptModal
        order={activeInvoice}
        pharmacyName={activeTenant?.pharmacy_name}
        pharmacyPhone={activeTenant?.owner_phone}
        onClose={() => setActiveInvoice(null)}
      />

      {/* Pharmacist Order Fulfillment & Delivery Note Modal */}
      {editingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setEditingOrder(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Update Order Fulfillment Status
                </h3>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {editingOrder.invoice_no} · {editingOrder.patient_name || 'Walk-in Customer'}
                </p>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setEditingOrder(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form onSubmit={handleSaveOrderModal} className="space-y-4 p-5 text-xs">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/50">
                <p className="mb-1.5 font-semibold text-slate-700 dark:text-slate-300">
                  Ordered Medicines ({editingOrder.line_items.length})
                </p>
                <div className="space-y-1">
                  {editingOrder.line_items.map((item) => (
                    <div key={item.id} className="flex items-center justify-between">
                      <span>
                        {item.medicine_name} × {item.quantity}
                        {item.rack_location ? ` (${item.rack_location})` : ''}
                      </span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Fulfillment Stage
                  </label>
                  <select
                    value={editFulfillment}
                    onChange={(e) => setEditFulfillment(e.target.value as OrderFulfillmentStatus)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
                  >
                    {FULFILLMENT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700 dark:text-slate-300">
                    Payment Status
                  </label>
                  <select
                    value={editPaymentStatus}
                    disabled={editFulfillment === 'CANCELLED'}
                    onChange={(e) => setEditPaymentStatus(e.target.value as SalesPaymentStatus)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="PARTIAL">PARTIAL</option>
                    <option value="PAID">PAID</option>
                    <option value="CANCELLED">CANCELLED</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block font-semibold text-slate-700 dark:text-slate-300">
                  Pharmacist / Delivery Update Note (Visible to Customer)
                </label>
                <Input
                  value={editDeliveryNote}
                  onChange={(e) => setEditDeliveryNote(e.target.value)}
                  placeholder="e.g. Packed & sealed. Rider Karim (+88017...) on the way"
                  className="h-9 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setEditingOrder(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={isUpdating}>
                  {isUpdating ? 'Saving...' : 'Save Status Update'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Thermal / A4 Credit Note Modal */}
      <ThermalReceiptModal
        salesReturn={activeReturnReceipt}
        pharmacyName={activeTenant?.pharmacy_name}
        pharmacyPhone={activeTenant?.owner_phone}
        onClose={() => setActiveReturnReceipt(null)}
      />
    </div>
  );
}
