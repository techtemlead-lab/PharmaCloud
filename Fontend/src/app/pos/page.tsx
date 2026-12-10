'use client';

import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  CreditCard,
  FileCheck2,
  History,
  Landmark,
  Layers,
  LayoutGrid,
  List,
  MapPin,
  Minus,
  PackagePlus,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Receipt,
  ScanBarcode,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  Smartphone,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { toast } from 'sonner';

import { ThermalReceiptModal } from '@/components/pos/ThermalReceiptView';

import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { daysUntilExpiry, formatCurrency, formatDate } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  useCreateSalesOrderMutation,
  useGetBranchesQuery,
  useGetEPrescriptionsQuery,
  useGetMedicineCategoriesQuery,
  useGetMedicinesQuery,
  useGetPatientsQuery,
  useGetPrescriptionsQuery,
  useGetSalesOrdersQuery,
  useGetStockBatchesQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
} from '@/store/api/pharmacyApi';
import {
  addToCart,
  clearCart,
  removeFromCart,
  setDiscount,
  setEPrescription,
  setPatient,
  setPaymentMethod,
  setTax,
  updateQuantity,
  type PosCartItem,
} from '@/store/slices/posCartSlice';
import type { SalesOrder, SalesPaymentMethod, StockBatch } from '@/types/schema';

type ShelfQuickFilter = 'ALL' | 'EXPIRING_SOON' | 'RX_ONLY';
type ShelfViewMode = 'GRID' | 'LIST';

interface ParkedBill {
  id: string;
  label: string;
  items: PosCartItem[];
  discountAmount: number;
  taxAmount: number;
  paymentMethod: SalesPaymentMethod;
  selectedPatientId: string;
  selectedEPrescriptionId: string;
  selectedPrescriptionId: string;
  parkedAt: string;
}

const PAYMENT_OPTIONS: {
  id: SalesPaymentMethod;
  label: string;
  icon: typeof Banknote;
}[] = [
  { id: 'CASH', label: 'Cash', icon: Banknote },
  { id: 'CARD', label: 'Card', icon: CreditCard },
  { id: 'MOBILE_BANKING', label: 'bKash / Nagad', icon: Smartphone },
  { id: 'BANK_TRANSFER', label: 'Bank Transfer', icon: Landmark },
  { id: 'INSURANCE', label: 'Insurance', icon: ShieldCheck },
  { id: 'MIXED', label: 'Split / Mixed', icon: Layers },
];

export default function PosPage() {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const authUser = useAppSelector((state) => state.auth.user);
  const cart = useAppSelector((state) => state.posCart);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const { data: tenants = [] } = useGetTenantsQuery();
  const { data: branches = [] } = useGetBranchesQuery(activeTenantId);
  const { data: stockBatches = [] } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: medicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: categories = [] } = useGetMedicineCategoriesQuery(activeTenantId);
  const { data: tenantPatients = [] } = useGetPatientsQuery(activeTenantId);
  const { data: tenantPrescriptions = [] } = useGetPrescriptionsQuery(activeTenantId);
  const { data: tenantEPrescriptions = [] } = useGetEPrescriptionsQuery(activeTenantId);
  const { data: salesOrders = [] } = useGetSalesOrdersQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const [createSalesOrder, { isLoading: isSubmitting }] = useCreateSalesOrderMutation();

  const [query, setQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('ALL');
  const [quickFilter, setQuickFilter] = useState<ShelfQuickFilter>('ALL');
  const [viewMode, setViewMode] = useState<ShelfViewMode>('GRID');
  const [selectedPrescriptionId, setSelectedPrescriptionId] = useState('');
  const [cashReceivedInput, setCashReceivedInput] = useState('');
  const [parkedBills, setParkedBills] = useState<ParkedBill[]>([]);
  const [showReceiptsDrawer, setShowReceiptsDrawer] = useState(false);
  const [receiptsSearch, setReceiptsSearch] = useState('');
  const [invoiceModalOrder, setInvoiceModalOrder] = useState<SalesOrder | null>(null);
  const [showCustomerPanel, setShowCustomerPanel] = useState(false);
  const [scannerMode, setScannerMode] = useState(true);
  const [splitCash, setSplitCash] = useState('');
  const [splitMobile, setSplitMobile] = useState('');
  const [splitCard, setSplitCard] = useState('');
  const [bakiMode, setBakiMode] = useState(false);
  const [bakiPaidNow, setBakiPaidNow] = useState('');

  const activeTenant = tenants.find((t) => t.id === activeTenantId);
  const activeBranch = branches.find((b) => b.id === activeBranchId) ?? branches[0];
  const authCashierName =
    typeof authUser?.full_name === 'string' && authUser.full_name ? authUser.full_name : '';
  const cashierUserObj =
    users.find((u) => u.id === (typeof authUser?.id === 'string' ? authUser.id : '')) ??
    users.find((u) => u.user_type === 'CASHIER') ??
    users[0];
  const currentCashierId = cashierUserObj?.id || 'u-rafiq';
  const currentCashierLabel = authCashierName || cashierUserObj?.full_name || 'Counter Staff';

  const medicineMap = useMemo(
    () => new Map(medicines.map((med) => [med.id, med])),
    [medicines]
  );

  const selectedPatient = useMemo(
    () => tenantPatients.find((p) => p.id === cart.selectedPatientId) ?? null,
    [tenantPatients, cart.selectedPatientId]
  );

  const verifiedPrescriptions = tenantPrescriptions.filter(
    (rx) =>
      rx.verification_status === 'VERIFIED' &&
      (!cart.selectedPatientId || rx.patient === cart.selectedPatientId)
  );

  const eligibleEPrescriptions = tenantEPrescriptions.filter(
    (erx) =>
      erx.fulfillment_status !== 'FULFILLED' &&
      erx.fulfillment_status !== 'CANCELLED' &&
      (!cart.selectedPatientId || erx.patient === cart.selectedPatientId)
  );

  const todayStats = useMemo(() => {
    const todayKey = new Date().toISOString().slice(0, 10);
    let todayRevenue = 0;
    let todayOrders = 0;
    let pendingOnline = 0;

    for (const order of salesOrders) {
      const isOnline =
        order.order_source === 'ONLINE' || order.invoice_no.toUpperCase().startsWith('WEB-');
      if (isOnline && order.payment_status === 'PENDING') {
        pendingOnline += 1;
      }
      if (
        order.created_at.slice(0, 10) === todayKey &&
        order.payment_status !== 'CANCELLED' &&
        order.payment_status !== 'REFUNDED'
      ) {
        todayRevenue += Number(order.net_total || 0);
        todayOrders += 1;
      }
    }

    return { todayRevenue, todayOrders, pendingOnline };
  }, [salesOrders]);

  const activeBatchesBase = useMemo(
    () =>
      [...stockBatches]
        .filter((batch) => batch.available_qty > 0 && !batch.is_expired)
        .sort((a, b) => new Date(a.expiry_date).getTime() - new Date(b.expiry_date).getTime()),
    [stockBatches]
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const batch of activeBatchesBase) {
      const catId = medicineMap.get(batch.medicine)?.category;
      if (catId) {
        counts.set(catId, (counts.get(catId) ?? 0) + 1);
      }
    }
    return counts;
  }, [activeBatchesBase, medicineMap]);

  const availableBatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return activeBatchesBase.filter((batch) => {
      const med = medicineMap.get(batch.medicine);
      if (selectedCategoryId !== 'ALL' && med?.category !== selectedCategoryId) {
        return false;
      }
      if (quickFilter === 'EXPIRING_SOON' && daysUntilExpiry(batch.expiry_date) > 45) {
        return false;
      }
      if (quickFilter === 'RX_ONLY' && !med?.requires_prescription) {
        return false;
      }
      if (!q) return true;
      return (
        batch.medicine_name.toLowerCase().includes(q) ||
        batch.generic_name.toLowerCase().includes(q) ||
        batch.batch_number.toLowerCase().includes(q) ||
        (batch.rack_location ?? '').toLowerCase().includes(q) ||
        (med?.barcode ?? '').toLowerCase().includes(q) ||
        (med?.strength ?? '').toLowerCase().includes(q)
      );
    });
  }, [activeBatchesBase, medicineMap, selectedCategoryId, quickFilter, query]);

  const filteredReceipts = useMemo(() => {
    const q = receiptsSearch.trim().toLowerCase();
    if (!q) return salesOrders.slice(0, 20);
    return salesOrders
      .filter(
        (order) =>
          order.invoice_no.toLowerCase().includes(q) ||
          (order.patient_name ?? '').toLowerCase().includes(q) ||
          order.payment_method.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [salesOrders, receiptsSearch]);

  const cartItemMap = useMemo(
    () => new Map(cart.items.map((item) => [item.batchId, item])),
    [cart.items]
  );

  const addBatchToCart = useCallback(
    (batch: StockBatch, quantity = 1) => {
      dispatch(
        addToCart({
          batchId: batch.id,
          medicineName: batch.medicine_name,
          batchNumber: batch.batch_number,
          rackLocation: batch.rack_location || 'Unassigned Rack',
          unitPrice: Number(batch.selling_price),
          maxAvailable: batch.available_qty,
          quantity,
        })
      );
    },
    [dispatch]
  );

  const handleBarcodeKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    const raw = query.trim().toLowerCase();
    if (!raw) return;

    const exactMed = medicines.find((m) => (m.barcode ?? '').trim().toLowerCase() === raw);
    let matchedBatch: StockBatch | undefined;
    if (exactMed) {
      matchedBatch = activeBatchesBase.find((b) => b.medicine === exactMed.id);
    } else {
      matchedBatch = activeBatchesBase.find((b) => b.batch_number.trim().toLowerCase() === raw);
    }

    if (matchedBatch) {
      e.preventDefault();
      addBatchToCart(matchedBatch, 1);
      setQuery('');
      toast.success(`Scanned & added ${matchedBatch.medicine_name} (${matchedBatch.batch_number})`);
    } else if (availableBatches.length === 1) {
      e.preventDefault();
      addBatchToCart(availableBatches[0], 1);
      setQuery('');
      toast.success(`Added ${availableBatches[0].medicine_name} to bill`);
    }
  };

  const handleLoadEPrescription = (erxId: string) => {
    dispatch(setEPrescription(erxId));
    if (!erxId) return;
    const erx = tenantEPrescriptions.find((item) => item.id === erxId);
    if (!erx) return;

    if (erx.patient) {
      dispatch(setPatient(erx.patient));
    }

    let addedCount = 0;
    let missingCount = 0;
    for (const rxItem of erx.items) {
      const targetQty = Math.max(1, rxItem.total_quantity || 1);
      const matchingBatch = activeBatchesBase.find((b) => {
        if (rxItem.medicine && b.medicine === rxItem.medicine) return true;
        return Boolean(
          rxItem.medicine_name_text &&
            b.medicine_name.toLowerCase().includes(rxItem.medicine_name_text.toLowerCase())
        );
      });

      if (matchingBatch) {
        addBatchToCart(matchingBatch, Math.min(targetQty, matchingBatch.available_qty));
        addedCount += 1;
      } else {
        missingCount += 1;
      }
    }

    if (addedCount > 0) {
      toast.success(
        `Loaded ${addedCount} E-Rx item(s) for ${erx.patient_name}` +
          (missingCount > 0 ? ` (${missingCount} out of stock)` : '')
      );
    } else {
      toast.warning('No in-stock batches matched the medicines in this E-Prescription.');
    }
  };

  const handleParkBill = () => {
    if (cart.items.length === 0) {
      toast.info('Add items to the current bill before holding it.');
      return;
    }
    const label = selectedPatient?.full_name || `Walk-in #${parkedBills.length + 1}`;
    const bill: ParkedBill = {
      id: `hold-${Date.now()}`,
      label,
      items: cart.items,
      discountAmount: cart.discountAmount,
      taxAmount: cart.taxAmount,
      paymentMethod: cart.paymentMethod,
      selectedPatientId: cart.selectedPatientId,
      selectedEPrescriptionId: cart.selectedEPrescriptionId,
      selectedPrescriptionId,
      parkedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    setParkedBills((prev) => [bill, ...prev]);
    dispatch(clearCart());
    setSelectedPrescriptionId('');
    setCashReceivedInput('');
    toast.success(`Held bill for ${label}`);
  };

  const handleResumeBill = (billId: string) => {
    const target = parkedBills.find((b) => b.id === billId);
    if (!target) return;
    if (cart.items.length > 0) {
      toast.warning('Clear or hold the active bill first before resuming a held bill.');
      return;
    }
    dispatch(clearCart());
    for (const item of target.items) {
      const liveBatch = activeBatchesBase.find((b) => b.id === item.batchId);
      dispatch(
        addToCart({
          batchId: item.batchId,
          medicineName: item.medicineName,
          batchNumber: item.batchNumber,
          rackLocation: item.rackLocation,
          unitPrice: item.unitPrice,
          maxAvailable: liveBatch?.available_qty ?? item.maxAvailable,
          quantity: item.quantity,
        })
      );
    }
    dispatch(setDiscount(target.discountAmount));
    dispatch(setTax(target.taxAmount));
    dispatch(setPaymentMethod(target.paymentMethod));
    dispatch(setPatient(target.selectedPatientId));
    dispatch(setEPrescription(target.selectedEPrescriptionId));
    setSelectedPrescriptionId(target.selectedPrescriptionId);
    setParkedBills((prev) => prev.filter((b) => b.id !== billId));
    toast.success(`Resumed held bill for ${target.label}`);
  };

  const totalUnitsInCart = cart.items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = cart.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const netTotal = Math.max(0, subtotal - cart.discountAmount + cart.taxAmount);
  const cashReceived = Number(cashReceivedInput || '0');
  const changeDue = cashReceived - netTotal;
  const splitAllocated =
    (Number(splitCash || '0') || 0) +
    (Number(splitMobile || '0') || 0) +
    (Number(splitCard || '0') || 0);
  const splitRemaining = Number((netTotal - splitAllocated).toFixed(2));

  const applyDiscountPercent = (percent: number) => {
    const computed = Number(((subtotal * percent) / 100).toFixed(2));
    dispatch(setDiscount(computed));
  };

  const handleCheckout = useCallback(async () => {
    if (cart.items.length === 0) {
      toast.error('Add at least one medicine batch to the cart.');
      return;
    }
    if (cart.discountAmount > subtotal) {
      toast.error('Discount cannot exceed subtotal.');
      return;
    }

    let paymentBreakdown: Record<string, number> | undefined;
    if (cart.paymentMethod === 'MIXED') {
      const cashVal = Number(splitCash || '0') || 0;
      const mobileVal = Number(splitMobile || '0') || 0;
      const cardVal = Number(splitCard || '0') || 0;
      const sumSplit = cashVal + mobileVal + cardVal;
      if (sumSplit > 0 && sumSplit + 0.01 < netTotal) {
        toast.error(
          `Split payments (${formatCurrency(sumSplit)}) are less than Net Payable (${formatCurrency(netTotal)}).`
        );
        return;
      }
      paymentBreakdown = {};
      if (cashVal > 0) paymentBreakdown.CASH = cashVal;
      if (mobileVal > 0) paymentBreakdown.MOBILE_BANKING = mobileVal;
      if (cardVal > 0) paymentBreakdown.CARD = cardVal;
      if (Object.keys(paymentBreakdown).length === 0) {
        paymentBreakdown = { CASH: netTotal };
      }
    }

    try {
      let paymentStatusToSend: 'PAID' | 'PARTIAL' = 'PAID';
      let paidAmountToSend: number | undefined;
      if (bakiMode) {
        if (!cart.selectedPatientId) {
          toast.error('Please select a registered customer/patient to record a Baki (credit) bill.');
          setShowCustomerPanel(true);
          return;
        }
        const paidNowVal = Number(bakiPaidNow || '0');
        if (!Number.isFinite(paidNowVal) || paidNowVal < 0 || paidNowVal >= netTotal) {
          toast.error(
            `For Partial / Baki credit, "Paid Now" must be between 0.00 and less than ${formatCurrency(netTotal)}.`
          );
          return;
        }
        paymentStatusToSend = 'PARTIAL';
        paidAmountToSend = Number(paidNowVal.toFixed(2));
      }

      const order = await createSalesOrder({
        tenant: activeTenantId,
        branch: activeBranchId || 'b-dc-main',
        patient: cart.selectedPatientId || null,
        prescription: selectedPrescriptionId || null,
        e_prescription: cart.selectedEPrescriptionId || null,
        cashier_user: currentCashierId,
        discount_amount: cart.discountAmount,
        tax_amount: cart.taxAmount,
        payment_method: cart.paymentMethod,
        payment_status: paymentStatusToSend,
        ...(paidAmountToSend !== undefined ? { paid_amount: paidAmountToSend } : {}),
        payment_breakdown: paymentBreakdown,
        items: cart.items.map((item) => ({
          batch: item.batchId,
          quantity: item.quantity,
        })),
      }).unwrap();

      setInvoiceModalOrder(order);
      dispatch(clearCart());
      setSelectedPrescriptionId('');
      setCashReceivedInput('');
      setSplitCash('');
      setSplitMobile('');
      setSplitCard('');
      setBakiMode(false);
      setBakiPaidNow('');
      toast.success(
        bakiMode
          ? `Baki Invoice ${order.invoice_no} generated (Due: ${formatCurrency(order.due_amount || '0')}).`
          : `Invoice ${order.invoice_no} generated and stock updated atomically.`
      );
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Checkout failed.');
    }
  }, [
    cart.items,
    cart.discountAmount,
    cart.taxAmount,
    cart.selectedPatientId,
    cart.selectedEPrescriptionId,
    cart.paymentMethod,
    subtotal,
    netTotal,
    bakiMode,
    bakiPaidNow,
    splitCash,
    splitMobile,
    splitCard,
    createSalesOrder,
    activeTenantId,
    activeBranchId,
    selectedPrescriptionId,
    currentCashierId,
    dispatch,
  ]);

  // Global keyboard-wedge barcode scanner listener
  useEffect(() => {
    if (!scannerMode || invoiceModalOrder || showReceiptsDrawer) return;
    let buffer = '';
    let lastTime = 0;

    const handleGlobalKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const now = Date.now();
      if (now - lastTime > 90) {
        buffer = '';
      }
      lastTime = now;

      if (e.key === 'Enter') {
        const scanned = buffer.trim().toLowerCase();
        buffer = '';
        if (scanned.length < 3) return;

        const exactMed = medicines.find((m) => (m.barcode ?? '').trim().toLowerCase() === scanned);
        const matchedBatch = exactMed
          ? activeBatchesBase.find((b) => b.medicine === exactMed.id)
          : activeBatchesBase.find((b) => b.batch_number.trim().toLowerCase() === scanned);
        if (matchedBatch) {
          e.preventDefault();
          addBatchToCart(matchedBatch, 1);
          toast.success(
            `Scanned ${matchedBatch.medicine_name} (${matchedBatch.batch_number}) -> Cart`
          );
        } else {
          toast.warning(`No active batch matched barcode "${scanned}".`);
        }
        return;
      }

      if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalKey);
    return () => window.removeEventListener('keydown', handleGlobalKey);
  }, [scannerMode, invoiceModalOrder, showReceiptsDrawer, medicines, activeBatchesBase, addBatchToCart]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (invoiceModalOrder) {
          setInvoiceModalOrder(null);
          return;
        }
        if (showReceiptsDrawer) {
          setShowReceiptsDrawer(false);
          return;
        }
      }
      if (e.key === 'F2') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      if (
        e.key === 'F9' &&
        !invoiceModalOrder &&
        !showReceiptsDrawer &&
        cart.items.length > 0 &&
        !isSubmitting
      ) {
        e.preventDefault();
        void handleCheckout();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [invoiceModalOrder, showReceiptsDrawer, cart.items.length, isSubmitting, handleCheckout]);

  return (
    <div className="space-y-5">
      {/* Compact Obsidian POS Command Bar Header */}
      <AceternityObsidianBanner tone="purple" className="p-4 sm:px-5 sm:py-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-purple-500/20 text-purple-200 ring-1 ring-purple-400/30">
                <ShoppingCart className="h-4 w-4" />
              </span>
              <h1 className="font-display text-xl font-bold tracking-tight sm:text-2xl">
                POS Counter Terminal
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-emerald-300 ring-1 ring-emerald-400/30">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                COUNTER LIVE
              </span>
            </div>
            <p className="text-xs text-slate-300 sm:text-sm">
              {activeTenant?.pharmacy_name || 'Pharmacy Counter'} &bull;{' '}
              <span className="text-purple-300">{activeBranch?.branch_name || 'Main Branch'}</span>{' '}
              &bull; Cashier: <span className="font-medium text-white">{currentCashierLabel}</span>
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
            {/* Live Glass KPI Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-white/15 bg-white/[0.07] px-3 py-2 backdrop-blur-md">
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-300/80">
                  Today Sales
                </p>
                <p className="font-mono text-sm font-bold text-white tabular-nums">
                  {formatCurrency(todayStats.todayRevenue)}
                </p>
              </div>
              <div className="rounded-xl border border-white/15 bg-white/[0.07] px-3 py-2 backdrop-blur-md">
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-300/80">
                  Bills Today
                </p>
                <p className="font-mono text-sm font-bold text-purple-300 tabular-nums">
                  {todayStats.todayOrders}
                </p>
              </div>
              <Link
                href="/pos/orders"
                className="rounded-xl border border-white/15 bg-white/[0.07] px-3 py-2 backdrop-blur-md transition hover:border-amber-400/40 hover:bg-white/15"
              >
                <p className="text-[10px] font-medium uppercase tracking-wider text-slate-300/80">
                  Web Queue
                </p>
                <p className="flex items-center gap-1.5 font-mono text-sm font-bold text-amber-300 tabular-nums">
                  {todayStats.pendingOnline}
                  {todayStats.pendingOnline > 0 && (
                    <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
                  )}
                </p>
              </Link>
            </div>

            {/* Utility Action Buttons */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowReceiptsDrawer(true)}
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20 hover:text-white dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/20"
              >
                <History className="h-3.5 w-3.5" />
                Recent Receipts
              </Button>
              <Link href="/pos/orders">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20 hover:text-white dark:border-white/20 dark:bg-white/10 dark:hover:bg-white/20"
                >
                  <Receipt className="h-3.5 w-3.5" />
                  Orders
                </Button>
              </Link>
              <Link href="/pos/purchases">
                <Button
                  type="button"
                  size="sm"
                  className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/25 hover:bg-purple-500 dark:bg-purple-600 dark:text-white dark:hover:bg-purple-500"
                >
                  <PackagePlus className="h-3.5 w-3.5" />
                  Stock-In
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Main Split-Screen Workspace */}
      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
        {/* LEFT COLUMN: Scanner, Filters & FEFO Shelf Picking */}
        <div className="space-y-4 xl:col-span-7 2xl:col-span-8">
          {/* Unified Scanner & Filter Dock */}
          <AceternitySpotlightCard className="p-4">
            <div className="space-y-3">
              <div className="flex flex-col gap-3 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <ScanBarcode className="pointer-events-none absolute left-3.5 top-3 h-5 w-5 text-purple-600 dark:text-purple-400" />
                  <Input
                    ref={searchInputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleBarcodeKeyDown}
                    placeholder="Scan barcode, brand, generic name, rack or batch (press Enter to auto-add)..."
                    className="h-11 rounded-xl border-slate-200 bg-slate-50/70 pl-11 pr-24 text-sm focus-visible:border-purple-500 focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-purple-500/15 dark:border-slate-800 dark:bg-slate-950/60 dark:focus-visible:bg-slate-950"
                  />
                  <div className="absolute right-2.5 top-2 flex items-center gap-1.5">
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label="Clear search"
                        className="cursor-pointer rounded-md p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <kbd className="hidden rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-500 sm:inline-block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
                      F2
                    </kbd>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setScannerMode((prev) => !prev)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition ${
                      scannerMode
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                    title="Auto-captures rapid USB/Bluetooth barcode scanner bursts anywhere on screen"
                  >
                    <ScanBarcode className="h-3.5 w-3.5" />
                    {scannerMode ? 'Scanner ON' : 'Scanner OFF'}
                  </button>

                  {/* Animated Quick Filter Pills */}
                  <AceternitySegmentedTabs
                    layoutId="pos-quick-filter"
                    value={quickFilter}
                    onChange={setQuickFilter}
                    options={[
                      { value: 'ALL', label: 'All FEFO' },
                      { value: 'EXPIRING_SOON', label: 'Exp <=45d' },
                      { value: 'RX_ONLY', label: 'Rx Only' },
                    ]}
                  />

                  {/* Animated Grid vs List View Switch */}
                  <div className="inline-flex items-center rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900">
                    {(
                      [
                        { id: 'GRID', label: 'Grid view', icon: LayoutGrid },
                        { id: 'LIST', label: 'List view', icon: List },
                      ] as const
                    ).map((mode) => {
                      const ModeIcon = mode.icon;
                      const isActive = viewMode === mode.id;
                      return (
                        <button
                          key={mode.id}
                          type="button"
                          onClick={() => setViewMode(mode.id)}
                          aria-label={mode.label}
                          className={`relative cursor-pointer rounded-lg p-1.5 transition-colors ${
                            isActive
                              ? 'text-purple-600 dark:text-purple-400'
                              : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {isActive && (
                            <motion.span
                              layoutId="pos-view-mode"
                              transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                              className="absolute inset-0 rounded-lg bg-white shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:ring-purple-500/30"
                            />
                          )}
                          <ModeIcon className="relative z-10 h-4 w-4" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Category Chip Rail */}
              <div className="flex items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex flex-1 items-center gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setSelectedCategoryId('ALL')}
                    className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                      selectedCategoryId === 'ALL'
                        ? 'bg-purple-600 text-white shadow-xs dark:bg-purple-600'
                        : 'border border-slate-200/80 bg-slate-50/70 text-slate-600 hover:border-purple-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
                    }`}
                  >
                    All Shelves ({activeBatchesBase.length})
                  </button>
                  {categories.map((cat) => {
                    const count = categoryCounts.get(cat.id) ?? 0;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSelectedCategoryId(cat.id)}
                        className={`shrink-0 cursor-pointer rounded-full px-3 py-1 text-xs font-medium transition ${
                          selectedCategoryId === cat.id
                            ? 'bg-purple-600 text-white shadow-xs dark:bg-purple-600'
                            : 'border border-slate-200/80 bg-slate-50/70 text-slate-600 hover:border-purple-300 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'
                        }`}
                      >
                        {cat.name} ({count})
                      </button>
                    );
                  })}
                </div>
                <Badge variant="info" className="hidden shrink-0 sm:inline-flex">
                  {availableBatches.length} Ready
                </Badge>
              </div>
            </div>
          </AceternitySpotlightCard>

          {/* Shelf Catalog Display */}
          {availableBatches.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 px-6 py-14 text-center dark:border-slate-700 dark:bg-slate-900/40">
              <ScanBarcode className="mb-3 h-10 w-10 text-purple-400" />
              <p className="font-display text-sm font-semibold text-slate-800 dark:text-slate-200">
                No matching in-stock batches found
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Try clearing your search or category filter, or record new inventory on the Stock-In page.
              </p>
              {(query || selectedCategoryId !== 'ALL' || quickFilter !== 'ALL') && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  onClick={() => {
                    setQuery('');
                    setSelectedCategoryId('ALL');
                    setQuickFilter('ALL');
                  }}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          ) : viewMode === 'GRID' ? (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 2xl:grid-cols-3">
              {availableBatches.map((batch) => {
                const daysLeft = daysUntilExpiry(batch.expiry_date);
                const med = medicineMap.get(batch.medicine);
                const inCart = cartItemMap.get(batch.id);
                const stockRatio = Math.min(
                  100,
                  Math.max(8, Math.round((batch.available_qty / Math.max(1, batch.initial_qty)) * 100))
                );
                const stockTone =
                  batch.available_qty <= 15
                    ? 'bg-rose-500'
                    : batch.available_qty <= 35
                      ? 'bg-amber-500'
                      : 'bg-emerald-500';

                return (
                  <div
                    key={batch.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all duration-150 hover:-translate-y-0.5 hover:shadow-md ${
                      inCart
                        ? 'border-purple-500/80 bg-purple-50/35 ring-1 ring-purple-500/20 dark:border-purple-500/70 dark:bg-purple-950/20'
                        : 'border-slate-200/80 bg-white hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="font-display truncate text-sm font-bold text-slate-900 dark:text-slate-100">
                              {batch.medicine_name}
                            </p>
                            {med?.requires_prescription && (
                              <span className="shrink-0 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                                Rx
                              </span>
                            )}
                          </div>
                          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                            {batch.generic_name}
                            {med?.strength ? ` • ${med.strength}` : ''}
                            {med?.dosage_form ? ` • ${med.dosage_form}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-bold text-purple-600 tabular-nums dark:text-purple-400">
                          {formatCurrency(batch.selling_price)}
                        </span>
                      </div>

                      {/* Soft Tinted Shelf & Expiry Strip */}
                      <div className="mt-3 space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 px-3 py-2 text-[11px] dark:border-slate-800 dark:bg-slate-800/40">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-1.5 py-0.5 font-medium text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                            <MapPin className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                            {batch.rack_location || 'Unassigned'}
                          </span>
                          <span
                            className={`font-medium ${
                              daysLeft <= 45
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            Exp {formatDate(batch.expiry_date)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-slate-500 dark:text-slate-400">
                          <span className="font-mono">Lot {batch.batch_number}</span>
                          <span
                            className={`font-semibold tabular-nums ${
                              batch.available_qty <= 15
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                            }`}
                          >
                            {batch.available_qty} left
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-700">
                          <div
                            className={`h-full rounded-full ${stockTone}`}
                            style={{ width: `${stockRatio}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Smart Action Footer */}
                    <div className="mt-3">
                      {inCart ? (
                        <div className="flex items-center justify-between gap-2 rounded-xl border border-purple-400/50 bg-white p-1 dark:border-purple-700/60 dark:bg-slate-950">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 rounded-lg"
                            onClick={() =>
                              dispatch(
                                updateQuantity({
                                  batchId: batch.id,
                                  quantity: inCart.quantity - 1,
                                })
                              )
                            }
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </Button>
                          <span className="font-mono text-xs font-bold text-purple-700 tabular-nums dark:text-purple-300">
                            {inCart.quantity} in cart
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7 rounded-lg"
                            disabled={inCart.quantity >= batch.available_qty}
                            onClick={() =>
                              dispatch(
                                updateQuantity({
                                  batchId: batch.id,
                                  quantity: inCart.quantity + 1,
                                })
                              )
                            }
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1 rounded-xl"
                            onClick={() => {
                              addBatchToCart(batch, 1);
                              toast.success(`Added ${batch.medicine_name}`);
                            }}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add to Bill
                          </Button>
                          {batch.available_qty >= 5 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="rounded-xl px-2.5 font-mono text-xs hover:border-purple-300 hover:text-purple-700 dark:hover:text-purple-300"
                              onClick={() => {
                                addBatchToCart(batch, 5);
                                toast.success(`Added 5x ${batch.medicine_name}`);
                              }}
                            >
                              +5
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Compact High-Speed List View */
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-900">
              {availableBatches.map((batch) => {
                const daysLeft = daysUntilExpiry(batch.expiry_date);
                const med = medicineMap.get(batch.medicine);
                const inCart = cartItemMap.get(batch.id);
                return (
                  <div
                    key={batch.id}
                    className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition ${
                      inCart
                        ? 'bg-purple-50/40 dark:bg-purple-950/20'
                        : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="font-display truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {batch.medicine_name}
                        </p>
                        {med?.requires_prescription && (
                          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                            Rx
                          </span>
                        )}
                        <Badge variant="info" className="text-[10px]">
                          <MapPin className="h-2.5 w-2.5" />
                          {batch.rack_location || 'Unassigned'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {batch.generic_name} &bull; Lot{' '}
                        <span className="font-mono">{batch.batch_number}</span> &bull; Exp{' '}
                        <span
                          className={
                            daysLeft <= 45 ? 'font-medium text-amber-600 dark:text-amber-400' : ''
                          }
                        >
                          {formatDate(batch.expiry_date)}
                        </span>
                      </p>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="font-mono text-sm font-bold text-purple-600 tabular-nums dark:text-purple-400">
                          {formatCurrency(batch.selling_price)}
                        </p>
                        <p
                          className={`text-[11px] font-medium tabular-nums ${
                            batch.available_qty <= 15
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {batch.available_qty} in stock
                        </p>
                      </div>

                      {inCart ? (
                        <div className="flex items-center gap-1 rounded-xl border border-purple-400/50 bg-white p-0.5 dark:border-purple-700/60 dark:bg-slate-950">
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            onClick={() =>
                              dispatch(
                                updateQuantity({
                                  batchId: batch.id,
                                  quantity: inCart.quantity - 1,
                                })
                              )
                            }
                          >
                            <Minus className="h-3 w-3" />
                          </Button>
                          <span className="w-7 text-center font-mono text-xs font-bold text-purple-700 tabular-nums dark:text-purple-300">
                            {inCart.quantity}
                          </span>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-7 w-7"
                            disabled={inCart.quantity >= batch.available_qty}
                            onClick={() =>
                              dispatch(
                                updateQuantity({
                                  batchId: batch.id,
                                  quantity: inCart.quantity + 1,
                                })
                              )
                            }
                          >
                            <Plus className="h-3 w-3" />
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => addBatchToCart(batch, 1)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Sticky Elevated Register & Checkout Terminal */}
        <div className="xl:sticky xl:top-2 xl:col-span-5 2xl:col-span-4">
          <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-md dark:border-slate-800 dark:bg-slate-900">
            {/* Register Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-purple-600 text-white shadow-xs shadow-purple-600/25 dark:bg-purple-500">
                  <Receipt className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Current Counter Bill
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {cart.items.length} line(s) &bull; {totalUnitsInCart} unit(s)
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleParkBill}
                  disabled={cart.items.length === 0}
                  className="h-7 gap-1 px-2 text-xs"
                >
                  <PauseCircle className="h-3.5 w-3.5" />
                  Hold
                </Button>
                {cart.items.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      dispatch(clearCart());
                      setSelectedPrescriptionId('');
                      setCashReceivedInput('');
                    }}
                    className="h-7 px-2 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    Clear
                  </Button>
                )}
              </div>
            </div>

            {/* Held / Parked Bills Pill Rail */}
            {parkedBills.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 border-b border-amber-200/80 bg-amber-50/70 px-4 py-2 dark:border-amber-900/50 dark:bg-amber-950/30">
                <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Held Bills:
                </span>
                {parkedBills.map((bill) => (
                  <button
                    key={bill.id}
                    type="button"
                    onClick={() => handleResumeBill(bill.id)}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-amber-300 bg-white px-2.5 py-0.5 text-[11px] font-medium text-amber-900 transition hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-900 dark:text-amber-200"
                  >
                    <PlayCircle className="h-3 w-3 text-amber-600" />
                    {bill.label} ({bill.items.length}) &bull; {bill.parkedAt}
                  </button>
                ))}
              </div>
            )}

            {/* Collapsible Customer, Rx & E-Rx Clinical Strip */}
            <div className="border-b border-slate-200/80 bg-slate-50/50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
              <button
                type="button"
                aria-expanded={showCustomerPanel}
                onClick={() => setShowCustomerPanel((prev) => !prev)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-left transition hover:border-purple-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-purple-700"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-400" />
                  <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {selectedPatient?.full_name || 'Walk-in Customer'}
                  </span>
                  {cart.selectedEPrescriptionId && (
                    <Badge variant="info" className="text-[10px]">
                      E-Rx Linked
                    </Badge>
                  )}
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {eligibleEPrescriptions.length > 0 && !cart.selectedEPrescriptionId && (
                    <span className="rounded-full bg-purple-100 px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                      {eligibleEPrescriptions.length} E-Rx
                    </span>
                  )}
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-slate-400 transition-transform duration-200 ${
                      showCustomerPanel ? 'rotate-180' : ''
                    }`}
                  />
                </span>
              </button>

              {selectedPatient?.medical_profile?.drug_allergies && (
                <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-300/80 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                  <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>
                    <strong className="font-semibold">Allergy Alert:</strong>{' '}
                    {selectedPatient.medical_profile.drug_allergies}
                  </span>
                </div>
              )}

              <AnimatePresence initial={false}>
                {showCustomerPanel && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: 'easeOut' }}
                    className="overflow-hidden"
                  >
                    <div className="mt-2.5 space-y-2.5 pt-0.5">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                            <UserCheck className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                            Customer / Patient
                          </Label>
                          <select
                            value={cart.selectedPatientId}
                            onChange={(e) => {
                              dispatch(setPatient(e.target.value));
                              setSelectedPrescriptionId('');
                              dispatch(setEPrescription(''));
                            }}
                            className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 shadow-2xs transition-colors focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">Walk-in Customer</option>
                            {tenantPatients.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.full_name} ({p.phone})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <Label className="flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                            <ShieldCheck className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            Verified Uploaded Rx
                          </Label>
                          <select
                            value={selectedPrescriptionId}
                            onChange={(e) => setSelectedPrescriptionId(e.target.value)}
                            className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 shadow-2xs transition-colors focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">None (OTC)</option>
                            {verifiedPrescriptions.map((rx) => (
                              <option key={rx.id} value={rx.id}>
                                Rx #{rx.id.slice(-4)} &bull; {rx.patient_name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {eligibleEPrescriptions.length > 0 && (
                        <div className="space-y-1 pt-0.5">
                          <Label className="flex items-center justify-between text-[11px] font-semibold text-purple-700 dark:text-purple-300">
                            <span className="flex items-center gap-1">
                              <FileCheck2 className="h-3.5 w-3.5" />
                              Telemedicine E-Rx Auto-Fill
                            </span>
                            <span className="rounded-full bg-purple-100 px-1.5 py-0 text-[10px] text-purple-700 dark:bg-purple-900/60 dark:text-purple-300">
                              {eligibleEPrescriptions.length} pending
                            </span>
                          </Label>
                          <select
                            value={cart.selectedEPrescriptionId}
                            onChange={(e) => handleLoadEPrescription(e.target.value)}
                            className="flex h-9 w-full rounded-lg border border-purple-300/70 bg-white px-2.5 text-xs text-slate-900 shadow-2xs transition-colors focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-purple-800 dark:bg-slate-950 dark:text-slate-100"
                          >
                            <option value="">Select E-Prescription to load cart...</option>
                            {eligibleEPrescriptions.map((erx) => (
                              <option key={erx.id} value={erx.id}>
                                {erx.patient_name} &bull; {erx.diagnosis || 'Clinical E-Rx'} (
                                {erx.items.length} meds)
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Line Items Scroll Area */}
            <div className="sidebar-scroll max-h-56 space-y-2 overflow-y-auto p-3.5">
              {cart.items.map((item) => (
                <div
                  key={item.batchId}
                  className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 shadow-2xs dark:border-slate-800 dark:bg-slate-950/60"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {item.medicineName}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="rounded bg-purple-50 px-1 py-0.5 font-mono text-[10px] text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                        {item.rackLocation}
                      </span>{' '}
                      &bull; {formatCurrency(item.unitPrice)}
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg border border-slate-200/80 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-900">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 rounded-md"
                      onClick={() =>
                        dispatch(
                          updateQuantity({
                            batchId: item.batchId,
                            quantity: item.quantity - 1,
                          })
                        )
                      }
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <input
                      type="number"
                      min={1}
                      max={item.maxAvailable}
                      value={item.quantity}
                      onChange={(e) =>
                        dispatch(
                          updateQuantity({
                            batchId: item.batchId,
                            quantity: Math.max(1, Number(e.target.value) || 1),
                          })
                        )
                      }
                      className="w-9 bg-transparent text-center font-mono text-xs font-bold text-slate-900 tabular-nums focus:outline-none dark:text-slate-100"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 rounded-md"
                      disabled={item.quantity >= item.maxAvailable}
                      onClick={() =>
                        dispatch(
                          updateQuantity({
                            batchId: item.batchId,
                            quantity: item.quantity + 1,
                          })
                        )
                      }
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>

                  <div className="w-18 text-right font-mono text-xs font-bold text-slate-900 tabular-nums dark:text-slate-100">
                    {formatCurrency(item.unitPrice * item.quantity)}
                  </div>

                  <button
                    type="button"
                    onClick={() => dispatch(removeFromCart(item.batchId))}
                    aria-label={`Remove ${item.medicineName}`}
                    className="cursor-pointer rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}

              {cart.items.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 px-4 py-8 text-center dark:border-slate-700 dark:bg-slate-800/30">
                  <Sparkles className="mx-auto mb-2 h-6 w-6 text-purple-500/80" />
                  <p className="text-xs font-medium text-slate-700 dark:text-slate-200">
                    Counter bill is empty
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    Click a shelf card, load an E-Rx, or press{' '}
                    <kbd className="rounded border border-slate-300 bg-white px-1 font-mono text-[10px] dark:border-slate-700 dark:bg-slate-900">
                      F2
                    </kbd>{' '}
                    to scan barcode.
                  </p>
                </div>
              )}
            </div>

            {/* Discount, Payment & Checkout Terminal */}
            <div className="space-y-3.5 border-t border-slate-200/80 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              {/* Discount & Tax */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <Label className="text-[11px] text-slate-600 dark:text-slate-300">
                      Discount (BDT)
                    </Label>
                    <div className="flex gap-1">
                      {[0, 5, 10, 15].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => applyDiscountPercent(pct)}
                          className="cursor-pointer rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 transition hover:border-purple-400 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:text-purple-300"
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </div>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cart.discountAmount}
                    onChange={(e) => dispatch(setDiscount(Number(e.target.value) || 0))}
                    className="h-8 font-mono text-xs focus-visible:border-purple-500"
                  />
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-600 dark:text-slate-300">
                    Tax / VAT (BDT)
                  </Label>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={cart.taxAmount}
                    onChange={(e) => dispatch(setTax(Number(e.target.value) || 0))}
                    className="h-8 font-mono text-xs focus-visible:border-purple-500"
                  />
                </div>
              </div>

              {/* Payment Method Grid */}
              <div className="space-y-1.5">
                <Label className="text-[11px] text-slate-600 dark:text-slate-300">
                  Payment Method
                </Label>
                <div className="grid grid-cols-3 gap-1.5">
                  {PAYMENT_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    const active = cart.paymentMethod === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => dispatch(setPaymentMethod(option.id))}
                        className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-medium transition ${
                          active
                            ? 'border-[#1c1c1e] bg-[#1c1c1e] text-white shadow-xs dark:border-purple-500 dark:bg-purple-600'
                            : 'border-slate-200/80 bg-white text-slate-700 hover:border-purple-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{option.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Split / Mixed Payment Breakdown */}
              {cart.paymentMethod === 'MIXED' && (
                <div className="space-y-2 rounded-xl border border-purple-200/80 bg-purple-50/50 p-3 dark:border-purple-900/50 dark:bg-purple-950/20">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-purple-900 dark:text-purple-200">
                      Split Payment Breakdown
                    </span>
                    <span
                      className={`font-mono font-bold ${
                        splitRemaining <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {splitRemaining > 0
                        ? `Remaining: ${formatCurrency(splitRemaining)}`
                        : `Allocated: ${formatCurrency(splitAllocated)}`}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-600 dark:text-slate-300">
                        Cash
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={splitCash}
                        onChange={(e) => setSplitCash(e.target.value)}
                        className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-600 dark:text-slate-300">
                        bKash / Nagad
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={splitMobile}
                        onChange={(e) => setSplitMobile(e.target.value)}
                        className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-600 dark:text-slate-300">
                        Card
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder="0.00"
                        value={splitCard}
                        onChange={(e) => setSplitCard(e.target.value)}
                        className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
                      />
                    </div>
                  </div>
                  {splitRemaining > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setSplitCash(((Number(splitCash || '0') || 0) + splitRemaining).toFixed(2))
                        }
                        className="cursor-pointer rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700"
                      >
                        + Remaining to Cash
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setSplitMobile(
                            ((Number(splitMobile || '0') || 0) + splitRemaining).toFixed(2)
                          )
                        }
                        className="cursor-pointer rounded bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700"
                      >
                        + Remaining to bKash
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Smart Cash Tender Calculator */}
              {cart.paymentMethod === 'CASH' && (
                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-700 dark:bg-slate-900/80">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1 space-y-1">
                      <Label className="text-[11px] text-slate-600 dark:text-slate-300">
                        Cash Received (BDT)
                      </Label>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        placeholder={netTotal.toFixed(2)}
                        value={cashReceivedInput}
                        onChange={(e) => setCashReceivedInput(e.target.value)}
                        className="h-8 font-mono text-xs focus-visible:border-purple-500"
                      />
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {cashReceivedInput && changeDue < 0 ? 'Shortfall' : 'Change Due'}
                      </p>
                      <p
                        className={`font-mono text-base font-bold tabular-nums ${
                          cashReceivedInput && changeDue < 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {cashReceivedInput
                          ? formatCurrency(Math.abs(changeDue))
                          : formatCurrency(0)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setCashReceivedInput(netTotal.toFixed(2))}
                      className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-purple-400 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Exact
                    </button>
                    {[100, 500, 1000, 2000].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        onClick={() => setCashReceivedInput(String(amt))}
                        className="cursor-pointer rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-700 hover:border-purple-400 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {amt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Partial / Baki Credit Toggle */}
              <div className="rounded-xl border border-slate-200/80 bg-white p-2.5 dark:border-slate-700 dark:bg-slate-900/70">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                    <input
                      type="checkbox"
                      checked={bakiMode}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setBakiMode(checked);
                        if (checked && !cart.selectedPatientId) {
                          setShowCustomerPanel(true);
                        }
                      }}
                      className="h-4 w-4 accent-purple-600"
                    />
                    Partial Payment / Patient Baki (Due)
                  </label>
                  <Link href="/finance/patient-dues" className="text-[11px] font-semibold text-purple-600 hover:underline">
                    Baki Ledger →
                  </Link>
                </div>

                {bakiMode && (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2 dark:border-slate-800">
                    <div className="space-y-1">
                      <Label className="text-[10px] text-slate-500">Paid Now (BDT)</Label>
                      <Input
                        type="number"
                        min={0}
                        max={Math.max(0, netTotal - 0.01)}
                        step="0.01"
                        placeholder="0.00"
                        value={bakiPaidNow}
                        onChange={(e) => setBakiPaidNow(e.target.value)}
                        className="h-8 font-mono text-xs"
                      />
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] text-slate-500">Baki Due Balance</p>
                      <p className="font-mono text-sm font-bold text-sky-600 dark:text-sky-400">
                        {formatCurrency(Math.max(0, netTotal - (Number(bakiPaidNow || '0') || 0)))}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Totals Summary */}
              <div className="space-y-1 border-t border-slate-200/80 pt-3 text-xs dark:border-slate-700">
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums">{formatCurrency(subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Discount</span>
                  <span className="font-mono tabular-nums">
                    -{formatCurrency(cart.discountAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                  <span>Tax / VAT</span>
                  <span className="font-mono tabular-nums">+{formatCurrency(cart.taxAmount)}</span>
                </div>
                <div className="flex items-baseline justify-between border-t border-slate-200/80 pt-2 dark:border-slate-700">
                  <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Net Payable
                  </span>
                  <span className="font-mono text-2xl font-extrabold text-purple-600 tabular-nums dark:text-purple-400">
                    {formatCurrency(netTotal)}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                size="lg"
                disabled={cart.items.length === 0 || isSubmitting}
                onClick={handleCheckout}
                className="h-11 w-full rounded-xl bg-gradient-to-r from-purple-600 to-violet-600 text-sm font-semibold text-white shadow-lg shadow-purple-600/25 hover:from-purple-500 hover:to-violet-500 dark:bg-gradient-to-r dark:from-purple-600 dark:to-violet-600"
              >
                <Receipt className="h-4 w-4" />
                {isSubmitting
                  ? 'Processing Atomic Checkout...'
                  : 'Complete Sale & Print Invoice (F9)'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Animated Slide-Over Recent Receipts Drawer */}
      <AnimatePresence>
        {showReceiptsDrawer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-50 flex justify-end bg-slate-950/60 backdrop-blur-xs"
            onClick={() => setShowReceiptsDrawer(false)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-labelledby="recent-receipts-title"
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', bounce: 0, duration: 0.28 }}
              onClick={(e) => e.stopPropagation()}
              className="flex h-full w-full max-w-md flex-col border-l border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex items-center justify-between border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
                <div>
                  <h2
                    id="recent-receipts-title"
                    className="font-display flex items-center gap-2 text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    <History className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    Recent Counter &amp; Web Receipts
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Click any invoice to inspect QR receipt or print
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowReceiptsDrawer(false)}
                  aria-label="Close recent receipts"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="border-b border-slate-200/80 p-3.5 dark:border-slate-800">
                <Input
                  value={receiptsSearch}
                  onChange={(e) => setReceiptsSearch(e.target.value)}
                  placeholder="Filter by invoice number or customer..."
                />
              </div>

              <div className="sidebar-scroll flex-1 space-y-2 overflow-y-auto p-3.5">
                {filteredReceipts.map((order) => (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => {
                      setShowReceiptsDrawer(false);
                      setInvoiceModalOrder(order);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 bg-white p-3 text-left transition hover:border-purple-400/70 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-950/50 dark:hover:border-purple-600/60 dark:hover:bg-slate-800/50"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                          {order.invoice_no}
                        </span>
                        <Badge
                          variant={
                            order.invoice_no.toUpperCase().startsWith('WEB-') ? 'info' : 'outline'
                          }
                          className="text-[10px]"
                        >
                          {order.invoice_no.toUpperCase().startsWith('WEB-') ? 'WEB' : 'COUNTER'}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {order.patient_name || 'Walk-in'} &bull; {order.line_items.length} item(s) &bull;{' '}
                        {formatDate(order.created_at)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-slate-100">
                        {formatCurrency(order.net_total)}
                      </p>
                      <Badge
                        variant={
                          order.payment_status === 'PAID'
                            ? 'success'
                            : order.payment_status === 'PENDING'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {order.payment_status}
                      </Badge>
                    </div>
                  </button>
                ))}

                {filteredReceipts.length === 0 && (
                  <div className="rounded-xl border border-dashed border-slate-300 py-10 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    No matching invoices found.
                  </div>
                )}
              </div>

              <div className="border-t border-slate-200/80 p-3.5 dark:border-slate-800">
                <Link href="/pos/orders" className="block">
                  <Button type="button" variant="outline" className="w-full gap-1.5">
                    <ClipboardList className="h-4 w-4" />
                    Open Full Orders &amp; Refunds Ledger
                  </Button>
                </Link>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Printable Thermal (80mm/58mm) & A4 Tax Invoice Modal */}
      <ThermalReceiptModal
        order={invoiceModalOrder}
        pharmacyName={activeTenant?.pharmacy_name}
        pharmacyPhone={activeTenant?.owner_phone}
        branchName={activeBranch?.branch_name}
        fallbackCashierName={currentCashierLabel}
        onClose={() => setInvoiceModalOrder(null)}
        actionSlot={
          <Link href="/pos/orders">
            <Button type="button" variant="outline" size="sm" className="gap-1.5">
              <ClipboardList className="h-3.5 w-3.5" />
              Orders &amp; Returns
            </Button>
          </Link>
        }
      />
    </div>
  );
}
