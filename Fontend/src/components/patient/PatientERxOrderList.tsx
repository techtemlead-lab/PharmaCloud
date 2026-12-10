'use client';

import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileText,
  FlaskConical,
  Minus,
  Pill,
  Plus,
  RotateCcw,
  Search,
  ShoppingBag,
  Stethoscope,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  LabReportUploadModal,
  type LabReportTarget,
} from '@/components/patient/LabReportUploadModal';
import {
  type DoctorSummary,
  PatientPrescriptionModal,
} from '@/components/patient/PatientPrescriptionModal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatCurrency, formatDate } from '@/lib/utils';
import {
  deriveSalesPaymentMethod,
  StoreGatewaySelector,
} from '@/components/payments/StoreGatewaySelector';
import {
  useInitiateGatewayCheckoutMutation,
  usePatientCreateOrderMutation,
} from '@/store/api/pharmacyApi';
import type {
  EPrescription,
  EPrescriptionItem,
  Patient,
  PublicPaymentGateway,
  SalesPaymentMethod,
  StockBatch,
} from '@/types/schema';

type ERxFilter = 'all' | 'ready' | 'ordered' | 'labs';

function matchBatchForItem(item: EPrescriptionItem, batches: StockBatch[]): StockBatch | undefined {
  if (item.medicine) {
    const byId = batches.find((b) => b.medicine === item.medicine && b.available_qty > 0);
    if (byId) return byId;
  }
  const needle = (item.medicine_name_text || '').trim().toLowerCase();
  if (!needle) return undefined;
  return batches.find((b) => {
    const hay = `${b.medicine_name} ${b.generic_name}`.toLowerCase();
    return (
      b.available_qty > 0 &&
      (hay.includes(needle) || needle.includes(b.medicine_name.toLowerCase()))
    );
  });
}

function buildPrescribedQuantities(
  erx: EPrescription,
  availableBatches: StockBatch[]
): Record<string, number> {
  const init: Record<string, number> = {};
  erx.items.forEach((item) => {
    const batch = matchBatchForItem(item, availableBatches);
    if (batch) {
      init[item.id] = Math.max(1, Math.min(item.total_quantity || 1, batch.available_qty));
    } else {
      init[item.id] = 0;
    }
  });
  return init;
}

function estimateERxInitialTotal(erx: EPrescription, availableBatches: StockBatch[]): number {
  return erx.items.reduce((sum, item) => {
    const batch = matchBatchForItem(item, availableBatches);
    if (!batch) return sum;
    const qty = Math.max(1, Math.min(item.total_quantity || 1, batch.available_qty));
    return sum + Number(batch.selling_price || 0) * qty;
  }, 0);
}

function OrderERxModal({
  erx,
  availableBatches,
  patientId,
  storeGateways = [],
  onClose,
  onOrderSuccess,
}: {
  erx: EPrescription | null;
  availableBatches: StockBatch[];
  patientId?: string;
  storeGateways?: PublicPaymentGateway[];
  onClose: () => void;
  onOrderSuccess?: () => void;
}) {
  const [createOnlineOrder, { isLoading: isOrdering }] = usePatientCreateOrderMutation();
  const [initiateCheckout, { isLoading: isInitiatingCheckout }] = useInitiateGatewayCheckoutMutation();
  const [paymentMethod, setPaymentMethod] = useState<SalesPaymentMethod>('MOBILE_BANKING');
  const [selectedGateway, setSelectedGateway] = useState<string>('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});

  const resolvedGateway =
    selectedGateway &&
    (selectedGateway === 'cod' || storeGateways.some((g) => g.provider === selectedGateway))
      ? selectedGateway
      : storeGateways[0]?.provider || 'cod';
  const effectivePaymentMethod =
    storeGateways.length > 0 ? deriveSalesPaymentMethod(resolvedGateway) : paymentMethod;

  useEffect(() => {
    if (!erx) return;
    setQuantities(buildPrescribedQuantities(erx, availableBatches));
  }, [erx, availableBatches]);

  useEffect(() => {
    if (!erx) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [erx, onClose]);

  const itemLines = useMemo(() => {
    if (!erx) return [];
    return erx.items.map((item) => {
      const batch = matchBatchForItem(item, availableBatches);
      const qty = quantities[item.id] ?? 0;
      return {
        item,
        batch,
        qty,
        lineTotal: batch ? Number(batch.selling_price || 0) * qty : 0,
      };
    });
  }, [erx, availableBatches, quantities]);

  const orderableLines = itemLines.filter((l) => l.batch && l.qty > 0);
  const estimatedTotal = orderableLines.reduce((sum, l) => sum + l.lineTotal, 0);

  const handleResetQuantities = () => {
    if (!erx) return;
    setQuantities(buildPrescribedQuantities(erx, availableBatches));
    toast.success('Quantities reset to doctor-prescribed amounts.');
  };

  const handleConfirmOrder = async () => {
    if (!erx) return;
    if (orderableLines.length === 0) {
      toast.error('Select at least 1 in-stock prescribed medicine with quantity > 0.');
      return;
    }
    const isOnlineGateway =
      storeGateways.length > 0 && resolvedGateway !== 'cod' && resolvedGateway !== 'manual';
    let createdOrderId = '';
    let createdInvoiceNo = '';
    try {
      const order = await createOnlineOrder({
        patient: patientId,
        e_prescription: erx.id,
        payment_method: effectivePaymentMethod,
        ...(storeGateways.length > 0 && resolvedGateway !== 'cod'
          ? { payment_gateway: resolvedGateway }
          : {}),
        items: orderableLines.map((l) => ({
          batch: l.batch!.id,
          quantity: l.qty,
        })),
      }).unwrap();

      createdOrderId = order.id;
      createdInvoiceNo = order.invoice_no;

      if (isOnlineGateway) {
        const checkout = await initiateCheckout({
          scope: 'store',
          provider: resolvedGateway,
          target_type: 'order',
          target_id: order.id,
          frontend_origin: typeof window !== 'undefined' ? window.location.origin : undefined,
        }).unwrap();
        if (checkout.payment_url) {
          toast.success(`Redirecting to ${resolvedGateway.toUpperCase()} payment page...`);
          window.location.assign(checkout.payment_url);
          return;
        }
        throw new Error('Payment gateway did not return a checkout URL.');
      }

      if (storeGateways.length > 0 && resolvedGateway === 'manual') {
        toast.info(
          `Order ${order.invoice_no} placed (Pending). Complete bank transfer using the instructions provided.`
        );
      } else {
        toast.success(
          `Order ${order.invoice_no} sent to Pharmacy (${formatCurrency(order.net_total)})!`
        );
      }
      onOrderSuccess?.();
      onClose();
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to place medicine order.';
      if (createdOrderId && createdInvoiceNo) {
        toast.error(
          `${msg} Order ${createdInvoiceNo} is saved as Pending in My Orders.`
        );
        onOrderSuccess?.();
        onClose();
      } else {
        toast.error(msg);
      }
    }
  };

  const refCode = erx?.notepad_meta?.reference_no?.trim() || erx?.reference_code?.trim();

  return (
    <AnimatePresence>
      {erx && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={`Order Medicines for ${erx.diagnosis}`}
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                  <ShoppingBag className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-bold text-slate-950 dark:text-white">
                      {erx.diagnosis}
                    </h2>
                    {refCode && (
                      <span className="rounded-md border border-indigo-200/80 bg-indigo-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                        {refCode}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Prescribed by <strong className="text-slate-800 dark:text-slate-200">{erx.doctor_name}</strong> · Adjust medicine quantities before checkout
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 shrink-0"
                onClick={onClose}
                aria-label="Close order modal"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Scrollable Medicines List */}
            <div className="flex-1 space-y-2.5 overflow-y-auto px-5 py-4 text-xs">
              {itemLines.map(({ item, batch, qty, lineTotal }, idx) => (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white text-[11px] font-bold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                      {idx + 1}.
                    </span>
                    <div className="min-w-0 space-y-1">
                      <p className="text-[13px] font-bold text-slate-900 dark:text-slate-100">
                        {item.medicine_name_text}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-slate-800 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                          {item.dosage_schedule || '1+0+1'}
                        </span>
                        <span className="rounded-md bg-white px-2 py-0.5 font-medium text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700">
                          {item.duration_days} days · Rx Qty {item.total_quantity}
                        </span>
                        {batch ? (
                          <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                            {formatCurrency(batch.selling_price)}/unit · {batch.available_qty} in stock
                          </span>
                        ) : (
                          <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700 dark:bg-amber-950/50 dark:text-amber-300">
                            Counter Prep on Arrival
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {batch && (
                    <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                      <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {formatCurrency(lineTotal)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Decrease ${item.medicine_name_text} quantity`}
                          onClick={() =>
                            setQuantities((prev) => ({
                              ...prev,
                              [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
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
                          aria-label={`${item.medicine_name_text} order quantity`}
                          value={qty}
                          onChange={(e) =>
                            setQuantities((prev) => ({
                              ...prev,
                              [item.id]: Math.max(
                                0,
                                Math.min(batch.available_qty, Number(e.target.value) || 0)
                              ),
                            }))
                          }
                          className="h-7 w-14 text-center font-mono text-xs"
                        />
                        <button
                          type="button"
                          aria-label={`Increase ${item.medicine_name_text} quantity`}
                          onClick={() =>
                            setQuantities((prev) => ({
                              ...prev,
                              [item.id]: Math.min(batch.available_qty, (prev[item.id] ?? 0) + 1),
                            }))
                          }
                          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Footer Actions */}
            <div className="flex flex-col justify-between gap-3 border-t border-slate-200/80 bg-slate-50/80 px-5 py-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-start gap-2">
                {storeGateways.length > 0 ? (
                  <div className="min-w-[230px]">
                    <StoreGatewaySelector
                      gateways={storeGateways}
                      value={resolvedGateway}
                      onChange={setSelectedGateway}
                      fallbackValue="cod"
                      fallbackLabel="Cash on Delivery"
                      ariaLabel="Order Payment Method"
                    />
                  </div>
                ) : (
                  <select
                    aria-label="Order Payment Method"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value as SalesPaymentMethod)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="MOBILE_BANKING">bKash / Mobile Banking</option>
                    <option value="CARD">Card Payment</option>
                    <option value="CASH">Cash on Delivery</option>
                  </select>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={handleResetQuantities}
                  className="h-9 text-xs text-slate-600 hover:text-slate-900 dark:text-slate-300"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Prescribed Qty
                </Button>
              </div>

              <div className="flex items-center justify-between gap-3 sm:justify-end">
                <div className="text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    Estimated Total
                  </p>
                  <p className="font-mono text-base font-bold text-slate-950 dark:text-white">
                    {formatCurrency(estimatedTotal)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={isOrdering || isInitiatingCheckout || orderableLines.length === 0}
                  onClick={handleConfirmOrder}
                  className="h-9 bg-purple-600 px-4 font-semibold text-white shadow-sm hover:bg-purple-500"
                >
                  <ShoppingBag className="h-3.5 w-3.5" />
                  {isInitiatingCheckout
                    ? 'Redirecting to Payment...'
                    : isOrdering
                      ? 'Placing Order...'
                      : 'Confirm & Order to Pharmacy'}
                </Button>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function PatientERxOrderList({
  ePrescriptions,
  availableBatches,
  patientId,
  patient = null,
  doctors = [],
  storeGateways = [],
  onOrderSuccess,
}: {
  ePrescriptions: EPrescription[];
  availableBatches: StockBatch[];
  patientId?: string;
  patient?: Patient | null;
  doctors?: DoctorSummary[];
  storeGateways?: PublicPaymentGateway[];
  onOrderSuccess?: () => void;
}) {
  const [viewingErx, setViewingErx] = useState<EPrescription | null>(null);
  const [orderingErx, setOrderingErx] = useState<EPrescription | null>(null);
  const [uploadingLabTest, setUploadingLabTest] = useState<LabReportTarget | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ERxFilter>('all');

  const readyCount = useMemo(
    () =>
      ePrescriptions.filter(
        (e) => e.fulfillment_status !== 'FULFILLED' && e.fulfillment_status !== 'CANCELLED'
      ).length,
    [ePrescriptions]
  );

  const fulfilledCount = useMemo(
    () => ePrescriptions.filter((e) => e.fulfillment_status === 'FULFILLED').length,
    [ePrescriptions]
  );

  const withLabsCount = useMemo(
    () => ePrescriptions.filter((e) => (e.tests?.length ?? 0) > 0).length,
    [ePrescriptions]
  );

  const filteredErx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ePrescriptions.filter((erx) => {
      if (
        statusFilter === 'ready' &&
        (erx.fulfillment_status === 'FULFILLED' || erx.fulfillment_status === 'CANCELLED')
      ) {
        return false;
      }
      if (statusFilter === 'ordered' && erx.fulfillment_status !== 'FULFILLED') {
        return false;
      }
      if (statusFilter === 'labs' && (erx.tests?.length ?? 0) === 0) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        erx.diagnosis,
        erx.doctor_name,
        erx.chief_complaints,
        erx.reference_code,
        erx.notepad_meta?.reference_no,
        ...erx.items.map((i) => i.medicine_name_text),
        ...(erx.tests ?? []).map((t) => t.test_name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [ePrescriptions, searchQuery, statusFilter]);

  if (ePrescriptions.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
          <FileText className="h-6 w-6" />
        </div>
        <div className="max-w-md space-y-1">
          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
            No digital E-Prescriptions yet
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Once your doctor completes a consultation and writes your prescription, it appears here automatically so you can view, print, track doses, and order medicines.
          </p>
        </div>
        <Link href="/patient-portal/doctors">
          <Button size="sm" className="bg-indigo-600 text-white hover:bg-indigo-500">
            <Stethoscope className="h-3.5 w-3.5" />
            Book a Doctor
          </Button>
        </Link>
      </div>
    );
  }

  const matchedDoctor = viewingErx
    ? doctors.find((d) => d.id === viewingErx.doctor_user) ?? null
    : null;

  const filterOptions: { key: ERxFilter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: ePrescriptions.length },
    { key: 'ready', label: 'Ready to Order', count: readyCount },
    { key: 'ordered', label: 'Ordered', count: fulfilledCount },
    { key: 'labs', label: 'With Lab Tests', count: withLabsCount },
  ];

  const handleOrderFromModal = () => {
    if (!viewingErx) return;
    const target = viewingErx;
    setViewingErx(null);
    setOrderingErx(target);
  };

  return (
    <>
      {/* Unified Search & Status Filter Toolbar */}
      <div className="mb-4 flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/70">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search diagnosis, doctor, medicine, ref..."
            className="h-9 pr-8 pl-9 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear prescription search"
              onClick={() => setSearchQuery('')}
              className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {filterOptions.map((opt) => {
            const active = statusFilter === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                onClick={() => setStatusFilter(opt.key)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                }`}
              >
                <span>{opt.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {filteredErx.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
          <p className="font-semibold text-slate-700 dark:text-slate-200">
            No prescriptions match your current search or filter.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
            }}
          >
            Reset Filters
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredErx.map((erx) => {
            const isFulfilled = erx.fulfillment_status === 'FULFILLED';
            const isCancelled = erx.fulfillment_status === 'CANCELLED';
            const refCode = erx.notepad_meta?.reference_no?.trim() || erx.reference_code?.trim();
            const pageCount = erx.notepad_meta?.pages?.length ?? 1;
            const followUpLabel =
              erx.notepad_meta?.follow_up_text?.trim() ||
              erx.follow_up_note?.trim() ||
              (erx.next_visit_date ? formatDate(erx.next_visit_date, 'dd MMM yyyy') : '');

            const inStockCount = erx.items.filter((item) =>
              Boolean(matchBatchForItem(item, availableBatches))
            ).length;
            const estTotal = estimateERxInitialTotal(erx, availableBatches);
            const testsCount = erx.tests?.length ?? 0;
            const doneTestsCount = (erx.tests ?? []).filter((t) => t.is_completed).length;

            const statusBadge = isFulfilled
              ? { label: 'Ordered & Synced', variant: 'success' as const }
              : isCancelled
                ? { label: 'Cancelled', variant: 'danger' as const }
                : { label: 'Ready to Order', variant: 'warning' as const };

            const stripeClass = isFulfilled
              ? 'bg-emerald-500'
              : isCancelled
                ? 'bg-rose-400'
                : 'bg-gradient-to-b from-indigo-500 to-purple-500';

            return (
              <div
                key={erx.id}
                onClick={() => setViewingErx(erx)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setViewingErx(erx);
                  }
                }}
                className="group relative flex cursor-pointer overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-xs shadow-2xs transition-all hover:border-purple-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/75 dark:hover:border-purple-700"
              >
                {/* Thin Left Clinical Status Bar */}
                <div className={`w-1.5 shrink-0 ${stripeClass}`} />

                <div className="flex flex-1 flex-col justify-between gap-4 p-4 lg:flex-row lg:items-center">
                  {/* Left: Diagnosis & Prescribing Metadata */}
                  <div className="flex min-w-0 items-start gap-3 lg:w-[34%]">
                    <div className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 ring-1 ring-purple-100 sm:flex dark:bg-purple-950/60 dark:text-purple-300 dark:ring-purple-900/60">
                      <Stethoscope className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate font-display text-sm font-bold text-slate-950 transition-colors group-hover:text-purple-700 dark:text-white dark:group-hover:text-purple-300">
                          {erx.diagnosis}
                        </h3>
                        {refCode && (
                          <span className="rounded-md border border-indigo-200/70 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {refCode}
                          </span>
                        )}
                        <Badge variant={statusBadge.variant} className="text-[10px]">
                          {statusBadge.label}
                        </Badge>
                        {pageCount > 1 && (
                          <Badge variant="outline" className="text-[10px]">
                            {pageCount} Pages
                          </Badge>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Dr. <strong className="text-slate-800 dark:text-slate-200">{erx.doctor_name}</strong>
                        </span>
                        <span>· {formatDate(erx.issued_at, 'dd MMM yyyy')}</span>
                        {followUpLabel && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10.5px] font-medium text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            <CalendarClock className="h-3 w-3" />
                            Follow-up: {followUpLabel}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Middle: Medicine & Lab Summary Chips */}
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {erx.items.slice(0, 3).map((item) => (
                      <span
                        key={item.id}
                        className="inline-flex max-w-[230px] items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50/90 px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200"
                      >
                        <Pill className="h-3 w-3 shrink-0 text-purple-500" />
                        <span className="truncate font-semibold">{item.medicine_name_text}</span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-500">
                          {item.dosage_schedule || '1+0+1'}
                        </span>
                      </span>
                    ))}
                    {erx.items.length > 3 && (
                      <span className="rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        +{erx.items.length - 3} more
                      </span>
                    )}
                    {testsCount > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-indigo-200/80 bg-indigo-50/80 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300">
                        <FlaskConical className="h-3 w-3" />
                        {doneTestsCount > 0
                          ? `${doneTestsCount}/${testsCount} Labs Done`
                          : `${testsCount} Lab Test${testsCount > 1 ? 's' : ''}`}
                      </span>
                    )}
                  </div>

                  {/* Right: Actions */}
                  <div
                    className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setViewingErx(erx)}
                      className="h-8 border-slate-200 text-xs font-semibold hover:border-purple-300 hover:bg-purple-50 hover:text-purple-700 dark:border-slate-700"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      View / Print
                    </Button>

                    {isFulfilled ? (
                      <div className="flex items-center gap-1.5">
                        <Link href="/patient-portal/orders">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-8 border-emerald-200 bg-emerald-50/70 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Track Order
                          </Button>
                        </Link>
                        <Link href="/patient-portal/courses">
                          <Button size="sm" variant="ghost" className="h-8 px-2 text-[11px]">
                            Doses <ArrowRight className="h-3 w-3" />
                          </Button>
                        </Link>
                      </div>
                    ) : (
                      !isCancelled &&
                      inStockCount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setOrderingErx(erx)}
                          className="h-8 bg-purple-600 text-xs font-semibold text-white shadow-xs hover:bg-purple-500"
                        >
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Order · {formatCurrency(estTotal)}
                        </Button>
                      )
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <PatientPrescriptionModal
        isOpen={Boolean(viewingErx)}
        onClose={() => setViewingErx(null)}
        prescription={viewingErx}
        patient={patient}
        doctor={matchedDoctor}
        onUploadLabReport={(test) => setUploadingLabTest(test)}
        onOrderClick={
          viewingErx && viewingErx.fulfillment_status !== 'FULFILLED'
            ? handleOrderFromModal
            : undefined
        }
      />

      <OrderERxModal
        erx={orderingErx}
        availableBatches={availableBatches}
        patientId={patientId}
        storeGateways={storeGateways}
        onClose={() => setOrderingErx(null)}
        onOrderSuccess={onOrderSuccess}
      />

      <LabReportUploadModal
        test={uploadingLabTest}
        onClose={() => setUploadingLabTest(null)}
      />
    </>
  );
}
