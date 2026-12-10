'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Boxes,
  MapPin,
  PackagePlus,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingCart,
  TrendingUp,
  Truck,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { daysUntilExpiry, formatCurrency, formatDate } from '@/lib/utils';
import { stockBatchFormSchema, type StockBatchFormValues } from '@/lib/validations';
import { useAppSelector } from '@/store';
import {
  useCreateStockBatchMutation,
  useCreateSupplierInvoiceMutation,
  useGetMedicinesQuery,
  useGetRacksQuery,
  useGetStockBatchesQuery,
  useGetSuppliersQuery,
} from '@/store/api/pharmacyApi';
import type { StockBatch } from '@/types/schema';

export default function PosPurchasesPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const {
    data: stockBatches = [],
    isLoading,
    isFetching,
    refetch,
  } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: medicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: racks = [] } = useGetRacksQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: suppliers = [] } = useGetSuppliersQuery(activeTenantId);
  const [createStockBatch, { isLoading: isSaving }] = useCreateStockBatchMutation();
  const [createSupplierInvoice] = useCreateSupplierInvoiceMutation();

  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [logToSupplierLedger, setLogToSupplierLedger] = useState(true);
  const [ledgerPaidNow, setLedgerPaidNow] = useState('0');
  const [ledgerDueDate, setLedgerDueDate] = useState(
    () => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10)
  );

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<StockBatchFormValues>({
    resolver: zodResolver(stockBatchFormSchema),
    defaultValues: {
      medicine: '',
      rack: '',
      supplier: '',
      batch_number: '',
      initial_qty: 100,
      available_qty: 100,
      purchase_price: 8,
      selling_price: 12,
      mfg_date: new Date().toISOString().slice(0, 10),
      expiry_date: '2027-12-31',
    },
  });

  useEffect(() => {
    if (!showPurchaseModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPurchaseModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPurchaseModal]);

  const watchedQty = watch('initial_qty') || 0;
  const watchedCost = watch('purchase_price') || 0;
  const watchedSelling = watch('selling_price') || 0;
  const previewTotalCost = watchedQty * watchedCost;
  const previewGrossProfit = watchedQty * (watchedSelling - watchedCost);
  const previewMarginPct =
    watchedSelling > 0 ? (((watchedSelling - watchedCost) / watchedSelling) * 100).toFixed(1) : '0.0';

  const metrics = useMemo(() => {
    let totalPurchaseOutflow = 0;
    let totalInitialUnits = 0;
    let totalAvailableUnits = 0;
    let remainingRetailValue = 0;
    let remainingCostValue = 0;

    for (const batch of stockBatches) {
      const cost = Number(batch.purchase_price || 0);
      const mrp = Number(batch.selling_price || 0);
      totalPurchaseOutflow += batch.initial_qty * cost;
      totalInitialUnits += batch.initial_qty;
      totalAvailableUnits += batch.available_qty;
      remainingRetailValue += batch.available_qty * mrp;
      remainingCostValue += batch.available_qty * cost;
    }

    return {
      totalBatches: stockBatches.length,
      totalPurchaseOutflow,
      totalInitialUnits,
      totalAvailableUnits,
      remainingRetailValue,
      projectedProfit: remainingRetailValue - remainingCostValue,
    };
  }, [stockBatches]);

  const onSubmit = async (values: StockBatchFormValues) => {
    try {
      const created = await createStockBatch({
        tenant: activeTenantId,
        branch: activeBranchId || 'b-dc-main',
        ...values,
      }).unwrap();
      if (logToSupplierLedger && values.supplier && values.initial_qty * values.purchase_price > 0) {
        const totalCost = Number((values.initial_qty * values.purchase_price).toFixed(2));
        const paidNow = Math.min(totalCost, Math.max(0, Number(ledgerPaidNow || '0') || 0));
        await createSupplierInvoice({
          tenant: activeTenantId,
          branch: activeBranchId || 'b-dc-main',
          supplier: values.supplier,
          stock_batch: created.id,
          invoice_date: new Date().toISOString().slice(0, 10),
          due_date: ledgerDueDate,
          total_amount: totalCost,
          paid_amount: paidNow,
          notes: `Stock-In Batch ${created.batch_number} (${values.initial_qty} units)`,
        }).unwrap();
      }
      toast.success(
        `Stock-In recorded: Batch ${created.batch_number} (+${created.initial_qty} units)`
      );
      setShowPurchaseModal(false);
      setLedgerPaidNow('0');
      reset();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to record purchase batch.');
    }
  };

  const columns: ColumnDef<StockBatch, unknown>[] = [
    {
      accessorKey: 'medicine_name',
      header: 'Medicine & Batch',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div>
            <p className="font-medium">{b.medicine_name}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {b.generic_name} &bull; Batch{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{b.batch_number}</span>
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: 'supplier_name',
      header: 'Supplier & Rack',
      cell: ({ row }) => {
        const b = row.original;
        return (
          <div className="space-y-1 text-xs">
            <p className="flex items-center gap-1 font-medium">
              <Truck className="h-3 w-3 text-slate-500 dark:text-slate-400" />
              {b.supplier_name || 'Direct Vendor'}
            </p>
            <p className="flex items-center gap-1 text-slate-500 dark:text-slate-400">
              <MapPin className="h-3 w-3 text-sky-500" />
              {b.rack_location || 'Unassigned'}
              {b.rack_zone ? ` (${b.rack_zone})` : ''}
            </p>
          </div>
        );
      },
    },
    {
      accessorKey: 'available_qty',
      header: 'Stock Flow (Avl / Purchased)',
      cell: ({ row }) => {
        const b = row.original;
        const soldOrAdjusted = Math.max(0, b.initial_qty - b.available_qty);
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-mono font-semibold">
              {b.available_qty} / {b.initial_qty} units
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{soldOrAdjusted} dispensed</p>
          </div>
        );
      },
    },
    {
      accessorKey: 'purchase_price',
      header: 'Purchase Cost / MRP',
      cell: ({ row }) => {
        const b = row.original;
        const cost = Number(b.purchase_price || 0);
        const mrp = Number(b.selling_price || 0);
        const marginPct = mrp > 0 ? (((mrp - cost) / mrp) * 100).toFixed(0) : '0';
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-mono">
              Buy {formatCurrency(cost)} &rarr; MRP{' '}
              <span className="font-semibold text-teal-600 dark:text-teal-400">{formatCurrency(mrp)}</span>
            </p>
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              {marginPct}% unit margin
            </p>
          </div>
        );
      },
    },
    {
      id: 'total_purchase_cost',
      header: 'Batch Outflow',
      cell: ({ row }) => {
        const b = row.original;
        const total = b.initial_qty * Number(b.purchase_price || 0);
        return <span className="font-mono text-sm font-bold">{formatCurrency(total)}</span>;
      },
    },
    {
      accessorKey: 'expiry_date',
      header: 'Expiry',
      cell: ({ row }) => {
        const b = row.original;
        const days = daysUntilExpiry(b.expiry_date);
        const variant = days < 0 ? 'danger' : days <= 45 ? 'warning' : 'success';
        return (
          <div className="space-y-1">
            <p className="text-xs">{formatDate(b.expiry_date)}</p>
            <Badge variant={variant}>
              {days < 0 ? 'Expired' : days <= 45 ? `${days}d left` : 'Valid'}
            </Badge>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-indigo-500/25 bg-gradient-to-r from-indigo-500/10 via-sky-500/5 to-white p-5 sm:flex-row sm:items-center sm:justify-between dark:to-slate-900">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <PackagePlus className="h-4 w-4" />
            </span>
            <h1 className="text-2xl font-bold tracking-tight">Purchase &amp; Stock-In Ledger</h1>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Receive supplier shipments into physical racks, track unit purchase costs, and keep POS FEFO shelves stocked.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            disabled={isFetching}
            onClick={() => refetch()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link href="/pos">
            <Button variant="outline" size="sm" className="gap-1.5">
              <ShoppingCart className="h-4 w-4" />
              POS Counter
            </Button>
          </Link>
          <Link href="/finance/supplier-ledger">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Truck className="h-4 w-4" />
              Supplier Ledger &amp; Aging
            </Button>
          </Link>
          <Link href="/pos/orders">
            <Button variant="outline" size="sm" className="gap-1.5">
              <Receipt className="h-4 w-4" />
              Orders Ledger
            </Button>
          </Link>
          <Button
            size="sm"
            className="gap-1.5"
            onClick={() => {
              reset({
                medicine: medicines[0]?.id ?? '',
                rack: racks[0]?.id ?? '',
                supplier: suppliers[0]?.id ?? '',
                batch_number: `PO-${String(Date.now()).slice(-5)}`,
                initial_qty: 100,
                available_qty: 100,
                purchase_price: 8,
                selling_price: 12,
                mfg_date: new Date().toISOString().slice(0, 10),
                expiry_date: '2027-12-31',
              });
              setShowPurchaseModal(true);
            }}
          >
            <Plus className="h-4 w-4" />
            Record Purchase / Stock-In
          </Button>
        </div>
      </div>

      {/* Valuation KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Purchase Cost Recorded</CardDescription>
            <CardTitle className="text-2xl">{formatCurrency(metrics.totalPurchaseOutflow)}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 dark:text-slate-400">
            Across {metrics.totalBatches} received batches
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Units Purchased / Remaining</CardDescription>
            <CardTitle className="flex items-center gap-2 text-2xl">
              {metrics.totalAvailableUnits}
              <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                / {metrics.totalInitialUnits}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <Boxes className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            Live balance after POS &amp; Web deductions
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Current Shelf Retail Value</CardDescription>
            <CardTitle className="text-2xl text-sky-600 dark:text-sky-400">
              {formatCurrency(metrics.remainingRetailValue)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 dark:text-slate-400">
            At active batch MRP selling rates
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Projected Remaining Profit</CardDescription>
            <CardTitle className="flex items-center gap-1.5 text-2xl text-emerald-600 dark:text-emerald-400">
              <TrendingUp className="h-5 w-5" />
              {formatCurrency(metrics.projectedProfit)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500 dark:text-slate-400">
            Net margin on remaining in-stock units
          </CardContent>
        </Card>
      </div>

      {/* Purchase Ledger Table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">Received Purchase Batches &amp; Supplier Intake</CardTitle>
              <CardDescription>
                Exportable procurement history linked directly to POS shelf availability
              </CardDescription>
            </div>
            <Link href="/inventory">
              <Button variant="ghost" size="sm">
                Open Rack Map View
              </Button>
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Loading purchase &amp; stock-in records...
            </div>
          ) : (
            <DataTable
              columns={columns}
              data={stockBatches}
              searchPlaceholder="Search medicine, supplier, batch, rack..."
              exportFilename="purchase-stock-in-ledger.csv"
              pageSize={10}
            />
          )}
        </CardContent>
      </Card>

      {/* Accessible Record Purchase / Stock-In Modal */}
      {showPurchaseModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onClick={() => setShowPurchaseModal(false)}
        >
          <Card
            role="dialog"
            aria-modal="true"
            aria-labelledby="purchase-modal-title"
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto border-indigo-500/30 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <CardHeader className="border-b border-slate-200/80 pb-4 dark:border-slate-800">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <CardTitle id="purchase-modal-title" className="flex items-center gap-2 text-lg">
                    <PackagePlus className="h-5 w-5 text-indigo-500" />
                    Record Supplier Purchase / Stock-In
                  </CardTitle>
                  <CardDescription>
                    Creates a new inventory batch on the assigned physical rack and updates POS catalog stock immediately.
                  </CardDescription>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowPurchaseModal(false)}
                  aria-label="Close purchase modal"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </CardHeader>

            <CardContent className="pt-4">
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="purchase-medicine">Medicine</Label>
                    <select
                      id="purchase-medicine"
                      {...register('medicine')}
                      className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 shadow-2xs transition-colors focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">Select medicine...</option>
                      {medicines.map((med) => (
                        <option key={med.id} value={med.id}>
                          {med.brand_name} ({med.strength})
                        </option>
                      ))}
                    </select>
                    {errors.medicine && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.medicine.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-supplier">Supplier</Label>
                    <select
                      id="purchase-supplier"
                      {...register('supplier')}
                      className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 shadow-2xs transition-colors focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">Select supplier...</option>
                      {suppliers.map((sup) => (
                        <option key={sup.id} value={sup.id}>
                          {sup.company_name}
                        </option>
                      ))}
                    </select>
                    {errors.supplier && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.supplier.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-rack">Physical Rack</Label>
                    <select
                      id="purchase-rack"
                      {...register('rack')}
                      className="flex h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-900 shadow-2xs transition-colors focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                    >
                      <option value="">Select rack...</option>
                      {racks.map((rack) => (
                        <option key={rack.id} value={rack.id}>
                          {rack.location_label} ({rack.zone_label})
                        </option>
                      ))}
                    </select>
                    {errors.rack && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.rack.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-batch-no">Batch / Invoice Lot Number</Label>
                    <Input id="purchase-batch-no" {...register('batch_number')} />
                    {errors.batch_number && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.batch_number.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-initial-qty">Purchased Qty (Units)</Label>
                    <Input
                      id="purchase-initial-qty"
                      type="number"
                      min={1}
                      {...register('initial_qty', {
                        valueAsNumber: true,
                        onChange: (e) => {
                          const nextVal = Number(e.target.value) || 0;
                          setValue('available_qty', nextVal, { shouldValidate: true });
                        },
                      })}
                    />
                    {errors.initial_qty && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.initial_qty.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-available-qty">Available Shelf Qty</Label>
                    <Input
                      id="purchase-available-qty"
                      type="number"
                      min={0}
                      {...register('available_qty', { valueAsNumber: true })}
                    />
                    {errors.available_qty && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.available_qty.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-unit-cost">Unit Purchase Price (BDT)</Label>
                    <Input
                      id="purchase-unit-cost"
                      type="number"
                      min={0}
                      step="0.01"
                      {...register('purchase_price', { valueAsNumber: true })}
                    />
                    {errors.purchase_price && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.purchase_price.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-selling-price">Unit Selling MRP (BDT)</Label>
                    <Input
                      id="purchase-selling-price"
                      type="number"
                      min={0}
                      step="0.01"
                      {...register('selling_price', { valueAsNumber: true })}
                    />
                    {errors.selling_price && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.selling_price.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-mfg-date">Manufacturing Date</Label>
                    <Input id="purchase-mfg-date" type="date" {...register('mfg_date')} />
                    {errors.mfg_date && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.mfg_date.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="purchase-expiry-date">Expiry Date</Label>
                    <Input id="purchase-expiry-date" type="date" {...register('expiry_date')} />
                    {errors.expiry_date && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">{errors.expiry_date.message}</p>
                    )}
                  </div>
                </div>

                {/* Live Cost & Margin Preview */}
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-indigo-500/25 bg-indigo-500/5 p-3 text-xs">
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Total Purchase Cost</p>
                    <p className="font-mono text-sm font-bold">
                      {formatCurrency(previewTotalCost)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Projected Gross Profit</p>
                    <p className="font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                      {formatCurrency(previewGrossProfit)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500 dark:text-slate-400">Unit Margin</p>
                    <p className="font-mono text-sm font-bold">{previewMarginPct}%</p>
                  </div>
                </div>

                <div className="rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 text-xs dark:border-amber-900/50 dark:bg-amber-950/20">
                  <label className="flex cursor-pointer items-center gap-2 font-semibold text-amber-900 dark:text-amber-200">
                    <input
                      type="checkbox"
                      checked={logToSupplierLedger}
                      onChange={(e) => setLogToSupplierLedger(e.target.checked)}
                      className="h-4 w-4 accent-purple-600"
                    />
                    Also log bill in Supplier Payable &amp; Aging Ledger
                  </label>
                  {logToSupplierLedger && (
                    <div className="mt-2.5 grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-[11px]">Paid Now (BDT)</Label>
                        <Input
                          type="number"
                          min={0}
                          max={previewTotalCost}
                          step="0.01"
                          value={ledgerPaidNow}
                          onChange={(e) => setLedgerPaidNow(e.target.value)}
                          className="h-8 bg-white font-mono text-xs dark:bg-slate-900"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[11px]">Due Date</Label>
                        <Input
                          type="date"
                          value={ledgerDueDate}
                          onChange={(e) => setLedgerDueDate(e.target.value)}
                          className="h-8 bg-white text-xs dark:bg-slate-900"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-slate-200/80 pt-3 dark:border-slate-800">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowPurchaseModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" disabled={isSaving}>
                    <PackagePlus className="mr-1.5 h-4 w-4" />
                    {isSaving ? 'Recording Stock-In...' : 'Save Purchase & Add Stock'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
