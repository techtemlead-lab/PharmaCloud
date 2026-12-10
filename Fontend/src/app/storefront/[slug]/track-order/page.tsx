'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  PackageSearch,
  Phone,
  Receipt,
  Search,
  ShoppingBag,
  Truck,
  XCircle,
} from 'lucide-react';

import {
  StorefrontFooter,
  StorefrontLoadingSkeleton,
  StorefrontNavbar,
  StorefrontNotFound,
  groupStorefrontMedicines,
} from '@/components/storefront/StorefrontChrome';
import { apiClient, extractApiError } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  useResolveTenantBySlugQuery,
} from '@/store/api/pharmacyApi';

interface OrderTrackTimelineStep {
  step: string;
  status: 'completed' | 'active' | 'pending' | 'cancelled';
  note: string;
}

interface OrderTrackItem {
  medicine_name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
}

interface TrackedOrderResult {
  invoice_no: string;
  created_at: string;
  payment_status: string;
  payment_method: string;
  payment_gateway?: string;
  fulfillment_status?: string;
  delivery_note?: string;
  status_updated_at?: string | null;
  subtotal: string;
  discount_amount: string;
  tax_amount: string;
  net_total: string;
  branch_name: string;
  branch_phone?: string;
  customer_name: string;
  status_label: string;
  timeline: OrderTrackTimelineStep[];
  items: OrderTrackItem[];
}

export default function StorefrontTrackOrderPage() {
  const params = useParams<{ slug: string }>();
  const slug = (params?.slug || '').toLowerCase();
  const auth = useAppSelector((state) => state.auth);
  const isPatientSignedIn =
    auth.verified && auth.isAuthenticated && auth.actorType === 'PATIENT';

  const { data, isLoading, isError } = useResolveTenantBySlugQuery(slug, {
    skip: !slug,
  });

  const { data: patientOverview } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !isPatientSignedIn,
  });

  const [invoiceNo, setInvoiceNo] = useState('');
  const [phone, setPhone] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrderResult | null>(null);

  const groupedMedicines = useMemo(() => {
    if (!data?.featured_batches) return [];
    return groupStorefrontMedicines(data.featured_batches);
  }, [data]);

  if (isLoading) return <StorefrontLoadingSkeleton />;
  if (isError || !data) return <StorefrontNotFound slug={slug} />;

  const { tenant, branches, active_payment_methods } = data;
  const recentOrders = patientOverview?.sales_orders ?? [];
  const defaultPatientPhone = patientOverview?.profiles?.[0]?.phone || '';

  const runTrackLookup = async (inv: string, ph: string) => {
    const cleanInv = inv.trim();
    if (!cleanInv) {
      setLookupError('Please enter your invoice number (e.g. INV-...).');
      return;
    }
    setIsSearching(true);
    setLookupError('');
    try {
      const res = await apiClient.get<TrackedOrderResult>(
        `/tenants/resolve/${encodeURIComponent(slug)}/track-order/`,
        {
          params: {
            invoice_no: cleanInv,
            phone: ph.trim(),
          },
        }
      );
      setTrackedOrder(res.data);
    } catch (err) {
      setTrackedOrder(null);
      setLookupError(extractApiError(err));
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runTrackLookup(invoiceNo, phone);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <StorefrontNavbar
        tenant={tenant}
        slug={slug}
        activePage="track"
        medicines={groupedMedicines}
        branches={branches}
      />

      {/* Banner */}
      <section className="bg-gradient-to-r from-[#0E483A] to-[#0B3C2F] text-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-emerald-200/85 mb-2">
              <Link href="/" className="hover:text-white">
                Home
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#9BF05A] font-semibold">Order Tracking</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight flex items-center gap-3">
              <PackageSearch className="w-8 h-8 text-[#9BF05A]" />
              <span>Track Your Pharmacy Order</span>
            </h1>
            <p className="text-sm text-emerald-100/85 mt-1.5 max-w-2xl">
              Check real-time pharmacist verification, payment confirmation, and pickup/delivery progress from {tenant.pharmacy_name}.
            </p>
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        {/* Lookup Card */}
        <div className="bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 shadow-2xs">
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
            <div className="md:col-span-5 space-y-1.5">
              <label
                htmlFor="track-invoice"
                className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400"
              >
                Invoice / Order Number *
              </label>
              <div className="relative">
                <Receipt className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="track-invoice"
                  type="text"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="e.g. INV-20261209-..."
                  className="w-full h-11 pl-10 pr-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-mono focus:outline-none focus:border-[#0E483A]"
                />
              </div>
            </div>

            <div className="md:col-span-4 space-y-1.5">
              <label
                htmlFor="track-phone"
                className="block text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400"
              >
                Registered Mobile Number
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="track-phone"
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. +88017..."
                  className="w-full h-11 pl-10 pr-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm focus:outline-none focus:border-[#0E483A]"
                />
              </div>
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                disabled={isSearching}
                className="w-full h-11 rounded-2xl bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60 cursor-pointer"
              >
                <Search className="w-4 h-4 text-[#9BF05A]" />
                <span>{isSearching ? 'Checking...' : 'Track Order'}</span>
              </button>
            </div>
          </form>

          {lookupError && (
            <div className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 dark:border-rose-900/50 dark:bg-rose-950/40 px-4 py-3 text-xs font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{lookupError}</span>
            </div>
          )}

          {/* Signed-in Patient Recent Orders Quick-Track */}
          {isPatientSignedIn && recentOrders.length > 0 && (
            <div className="mt-6 pt-5 border-t border-slate-200/80 dark:border-slate-800 space-y-2.5">
              <p className="text-xs font-bold text-slate-600 dark:text-slate-400">
                Your Recent Orders (Click to Track):
              </p>
              <div className="flex flex-wrap gap-2">
                {recentOrders.slice(0, 6).map((ord) => (
                  <button
                    key={ord.id}
                    type="button"
                    onClick={() => {
                      setInvoiceNo(ord.invoice_no);
                      setPhone(defaultPatientPhone);
                      void runTrackLookup(ord.invoice_no, defaultPatientPhone);
                    }}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#0E483A] text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer transition-colors"
                  >
                    <span className="font-mono text-[#0E483A] dark:text-emerald-400">
                      {ord.invoice_no}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700">
                      {ord.fulfillment_status_label || ord.fulfillment_status || ord.payment_status}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Tracking Result */}
        {trackedOrder && (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-6 sm:p-8 shadow-sm space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <span className="text-xs font-semibold text-slate-500">Order Invoice</span>
                <h2 className="text-2xl font-black font-mono text-slate-900 dark:text-white mt-0.5">
                  {trackedOrder.invoice_no}
                </h2>
                <p className="text-xs text-slate-500 mt-1">
                  Placed on {formatDate(trackedOrder.created_at)} • Customer: {trackedOrder.customer_name}
                </p>
              </div>

              <div className="text-right space-y-1.5">
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span
                    className={`inline-flex items-center gap-1.5 text-xs font-extrabold uppercase px-3 py-1 rounded-full ${
                      trackedOrder.fulfillment_status === 'DELIVERED' ||
                      (trackedOrder.payment_status === 'PAID' && !trackedOrder.fulfillment_status)
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : trackedOrder.fulfillment_status === 'CANCELLED' ||
                            trackedOrder.payment_status === 'CANCELLED'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    <Truck className="w-3.5 h-3.5" />
                    <span>{trackedOrder.status_label}</span>
                  </span>
                  <span
                    className={`inline-flex items-center text-[11px] font-bold uppercase px-2.5 py-1 rounded-full ${
                      trackedOrder.payment_status === 'PAID'
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    Pay: {trackedOrder.payment_status}
                  </span>
                </div>
                {trackedOrder.status_updated_at && (
                  <p className="text-[11px] text-slate-500">
                    Updated: {formatDate(trackedOrder.status_updated_at)}
                  </p>
                )}
                <p className="text-xl font-black text-[#0E483A] dark:text-emerald-400">
                  {formatCurrency(trackedOrder.net_total)}
                </p>
              </div>
            </div>

            {trackedOrder.delivery_note && (
              <div className="rounded-2xl border border-sky-200 bg-sky-50/80 dark:border-sky-900/50 dark:bg-sky-950/30 px-4 py-3 text-xs text-sky-900 dark:text-sky-200 flex items-start gap-2">
                <Truck className="w-4 h-4 text-sky-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-extrabold">Pharmacist / Delivery Update: </span>
                  <span>{trackedOrder.delivery_note}</span>
                </div>
              </div>
            )}

            {/* Multi-Step Visual Timeline */}
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                trackedOrder.timeline.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'
              } gap-4`}
            >
              {trackedOrder.timeline.map((step, idx) => {
                const isDone = step.status === 'completed';
                const isActive = step.status === 'active';
                const isCancelled = step.status === 'cancelled';
                return (
                  <div
                    key={step.step}
                    className={`rounded-2xl border p-4 ${
                      isCancelled
                        ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/50 dark:bg-rose-950/30'
                        : isDone
                          ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/50 dark:bg-emerald-950/30'
                          : isActive
                            ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900/50 dark:bg-amber-950/30'
                            : 'border-slate-200 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-950/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span className="text-[11px] font-bold text-slate-500">Step {idx + 1}</span>
                      {isCancelled ? (
                        <XCircle className="w-4.5 h-4.5 text-rose-600" />
                      ) : isDone ? (
                        <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600" />
                      ) : (
                        <Clock className={`w-4.5 h-4.5 ${isActive ? 'text-amber-600' : 'text-slate-400'}`} />
                      )}
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {step.step}
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{step.note}</p>
                  </div>
                );
              })}
            </div>

            {/* Branch & Item Breakdown */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-2">
              <div className="lg:col-span-8 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-3 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400 flex items-center gap-2">
                  <ShoppingBag className="w-3.5 h-3.5 text-[#0E483A]" />
                  <span>Ordered Items ({trackedOrder.items.length})</span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {trackedOrder.items.map((item, idx) => (
                    <div key={`${item.medicine_name}-${idx}`} className="px-4 py-3 flex items-center justify-between text-xs">
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{item.medicine_name}</p>
                        <p className="text-slate-500">
                          {item.quantity} × {formatCurrency(item.unit_price)}
                        </p>
                      </div>
                      <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                        {formatCurrency(item.line_total)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3 text-xs">
                <p className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Building2 className="w-4 h-4 text-[#0E483A]" />
                  <span>Dispensary Branch</span>
                </p>
                <p className="font-bold text-slate-700 dark:text-slate-300">
                  {trackedOrder.branch_name}
                </p>
                {trackedOrder.branch_phone && (
                  <a
                    href={`tel:${trackedOrder.branch_phone}`}
                    className="inline-flex items-center gap-1.5 text-[#0E483A] dark:text-emerald-400 font-bold hover:underline"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>{trackedOrder.branch_phone}</span>
                  </a>
                )}
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Payment Method</span>
                    <span className="font-bold">{trackedOrder.payment_method}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Net Total</span>
                    <span className="font-black text-[#0E483A] dark:text-emerald-400">
                      {formatCurrency(trackedOrder.net_total)}
                    </span>
                  </div>
                </div>
                <Link
                  href="/patient-portal/orders"
                  prefetch={false}
                  className="mt-2 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-full bg-[#0E483A] text-white font-bold"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>View All Orders</span>
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>

      <StorefrontFooter
        tenant={tenant}
        slug={slug}
        branches={branches}
        activePaymentMethods={active_payment_methods}
      />
    </div>
  );
}
