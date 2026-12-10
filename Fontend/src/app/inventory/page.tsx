'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowLeftRight,
  Boxes,
  MapPin,
  Package,
  PackageMinus,
  Plus,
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
  useGetInventoryAlertsQuery,
  useGetMedicinesQuery,
  useGetRacksQuery,
  useGetStockBatchesQuery,
  useGetSuppliersQuery,
} from '@/store/api/pharmacyApi';
import type { StockBatch } from '@/types/schema';

export default function InventoryPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const [showAddForm, setShowAddForm] = useState(false);

  const { data: tenantRacks = [] } = useGetRacksQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: tenantSuppliers = [] } = useGetSuppliersQuery(activeTenantId);
  const { data: tenantMedicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: tenantBatches = [] } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: alerts } = useGetInventoryAlertsQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });

  const [createStockBatch, { isLoading: isSaving }] = useCreateStockBatchMutation();

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<StockBatchFormValues>({
    resolver: zodResolver(stockBatchFormSchema),
    defaultValues: {
      medicine: tenantMedicines[0]?.id ?? '',
      rack: tenantRacks[0]?.id ?? '',
      supplier: tenantSuppliers[0]?.id ?? '',
      batch_number: '',
      initial_qty: 100,
      available_qty: 100,
      purchase_price: 5,
      selling_price: 8,
      mfg_date: '2026-06-01',
      expiry_date: '2028-06-01',
    },
  });

  useEffect(() => {
    if (!getValues('medicine') && tenantMedicines[0]?.id) {
      setValue('medicine', tenantMedicines[0].id);
    }
    if (!getValues('rack') && tenantRacks[0]?.id) {
      setValue('rack', tenantRacks[0].id);
    }
    if (!getValues('supplier') && tenantSuppliers[0]?.id) {
      setValue('supplier', tenantSuppliers[0].id);
    }
  }, [tenantMedicines, tenantRacks, tenantSuppliers, getValues, setValue]);

  const onSubmitBatch = async (values: StockBatchFormValues) => {
    try {
      const created = await createStockBatch({
        tenant: activeTenantId,
        branch: activeBranchId || 'b-dc-main',
        ...values,
      }).unwrap();

      toast.success(
        `Batch ${created.batch_number} added to ${created.rack_location ?? 'inventory'}.`
      );
      reset();
      setShowAddForm(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to create stock batch.';
      toast.error(msg);
    }
  };

  const batchColumns = useMemo<ColumnDef<StockBatch, unknown>[]>(
    () => [
      {
        accessorKey: 'medicine_name',
        header: 'Medicine',
        cell: ({ row }) => (
          <div>
            <p className="font-semibold">{row.original.medicine_name}</p>
            <p className="text-xs text-slate-500">{row.original.generic_name}</p>
          </div>
        ),
      },
      {
        accessorKey: 'batch_number',
        header: 'Batch #',
        cell: ({ row }) => <span className="font-mono text-xs">{row.original.batch_number}</span>,
      },
      {
        accessorKey: 'rack_location',
        header: 'Rack Location',
        cell: ({ row }) => (
          <div className="flex flex-col">
            <span className="inline-flex items-center gap-1 font-mono text-xs font-semibold text-teal-700 dark:text-teal-300">
              <MapPin className="h-3 w-3" />
              {row.original.rack_location ?? 'Unassigned'}
            </span>
            <span className="text-[11px] text-slate-500">{row.original.rack_zone}</span>
          </div>
        ),
      },
      {
        accessorKey: 'available_qty',
        header: 'Stock',
        cell: ({ row }) => {
          const qty = row.original.available_qty;
          return (
            <Badge variant={qty <= 25 ? 'warning' : 'success'}>
              {qty} / {row.original.initial_qty}
            </Badge>
          );
        },
      },
      {
        accessorKey: 'selling_price',
        header: 'MRP',
        cell: ({ row }) => (
          <span className="font-semibold tabular-nums">
            {formatCurrency(row.original.selling_price)}
          </span>
        ),
      },
      {
        accessorKey: 'expiry_date',
        header: 'Expiry',
        cell: ({ row }) => {
          const days = daysUntilExpiry(row.original.expiry_date);
          return (
            <div className="flex items-center gap-2">
              <span className="text-xs">{formatDate(row.original.expiry_date)}</span>
              {days <= 60 && (
                <Badge variant={days <= 30 ? 'danger' : 'warning'}>{days}d</Badge>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: 'supplier_name',
        header: 'Supplier',
        cell: ({ row }) => (
          <span className="text-xs text-slate-600 dark:text-slate-300">
            {row.original.supplier_name ?? '—'}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Warehouse &amp; Rack Map</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            Stock Batches &amp; Rack Map
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Receive incoming stock batches, monitor 30/60-day expiry alerts, and inspect physical rack placements.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/inventory/adjustments">
            <Button type="button" size="sm" variant="outline">
              <PackageMinus className="h-4 w-4 text-rose-500" />
              Adjust / Write-Off
            </Button>
          </Link>
          <Link href="/inventory/transfers">
            <Button type="button" size="sm" variant="outline">
              <ArrowLeftRight className="h-4 w-4 text-purple-600" />
              Branch Transfers
            </Button>
          </Link>
          <Button type="button" size="sm" onClick={() => setShowAddForm((prev) => !prev)}>
            {showAddForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showAddForm ? 'Close Form' : 'Add Stock Batch'}
          </Button>
        </div>
      </div>

      {/* Live Inventory Alerts Banner */}
      {alerts && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 dark:border-rose-900/60 dark:bg-rose-950/30">
            <div>
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Expired Batches</p>
              <p className="text-xl font-bold tabular-nums">{alerts.expired.length}</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-rose-600" />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/30">
            <div>
              <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Expiring ≤ 30 Days</p>
              <p className="text-xl font-bold tabular-nums">{alerts.expiring_30_days.length}</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-amber-600" />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <p className="text-xs font-semibold text-slate-500">Expiring 31–60 Days</p>
              <p className="text-xl font-bold tabular-nums">{alerts.expiring_60_days.length}</p>
            </div>
            <Package className="h-5 w-5 text-slate-400" />
          </div>
          <div className="flex items-center justify-between rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 dark:border-teal-900/60 dark:bg-teal-950/30">
            <div>
              <p className="text-xs font-semibold text-teal-700 dark:text-teal-300">Low-Stock Reorder</p>
              <p className="text-xl font-bold tabular-nums">{alerts.low_stock.length}</p>
            </div>
            <Boxes className="h-5 w-5 text-teal-600" />
          </div>
        </div>
      )}

      {showAddForm && (
        <Card className="border-teal-200 dark:border-teal-900">
          <CardHeader>
            <CardTitle>Receive New Stock Batch</CardTitle>
            <CardDescription>Validated with Zod and saved via RTK Query</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit(onSubmitBatch)}
              className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
            >
              <div className="space-y-1">
                <Label htmlFor="sb-med">Medicine</Label>
                <select
                  id="sb-med"
                  {...register('medicine')}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {tenantMedicines.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.brand_name} ({m.strength})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-rack">Rack / Shelf / Bin</Label>
                <select
                  id="sb-rack"
                  {...register('rack')}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {tenantRacks.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.location_label} — {r.zone_label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-sup">Supplier</Label>
                <select
                  id="sb-sup"
                  {...register('supplier')}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                >
                  {tenantSuppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.company_name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-num">Batch Number</Label>
                <Input id="sb-num" placeholder="e.g. NP-2612" {...register('batch_number')} />
                {errors.batch_number && (
                  <p className="text-xs text-rose-500">{errors.batch_number.message}</p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-iqty">Initial Qty</Label>
                <Input
                  id="sb-iqty"
                  type="number"
                  {...register('initial_qty', { valueAsNumber: true })}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-aqty">Available Qty</Label>
                <Input
                  id="sb-aqty"
                  type="number"
                  {...register('available_qty', { valueAsNumber: true })}
                />
                {errors.available_qty && (
                  <p className="text-xs text-rose-500">{errors.available_qty.message}</p>
                )}
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-pp">Purchase Price</Label>
                <Input
                  id="sb-pp"
                  type="number"
                  step="0.01"
                  {...register('purchase_price', { valueAsNumber: true })}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="sb-sp">Selling Price</Label>
                <Input
                  id="sb-sp"
                  type="number"
                  step="0.01"
                  {...register('selling_price', { valueAsNumber: true })}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="sb-mfg">Mfg Date</Label>
                  <Input id="sb-mfg" type="date" {...register('mfg_date')} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-exp">Expiry Date</Label>
                  <Input id="sb-exp" type="date" {...register('expiry_date')} />
                  {errors.expiry_date && (
                    <p className="text-xs text-rose-500">{errors.expiry_date.message}</p>
                  )}
                </div>
              </div>

              <div className="flex justify-end sm:col-span-2 lg:col-span-3">
                <Button type="submit" disabled={isSaving}>
                  {isSaving ? 'Saving...' : 'Save Stock Batch'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Visual Digital Rack Map */}
      <div className="grid gap-4 md:grid-cols-3">
        {tenantRacks.map((rack) => {
          const rackBatches = tenantBatches.filter((b) => b.rack === rack.id);
          const totalUnits = rackBatches.reduce((sum, b) => sum + b.available_qty, 0);
          return (
            <Card key={rack.id}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-teal-50 px-2.5 py-1 font-mono text-xs font-bold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                    <Boxes className="h-3.5 w-3.5" />
                    {rack.location_label}
                  </span>
                  <Badge variant="outline">{totalUnits} units</Badge>
                </div>
                <CardTitle className="pt-1 text-sm">{rack.zone_label}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-1.5">
                {rackBatches.length === 0 ? (
                  <p className="text-xs text-slate-400">Empty rack bin</p>
                ) : (
                  rackBatches.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between rounded-md bg-slate-50 px-2.5 py-1.5 text-xs dark:bg-slate-800/60"
                    >
                      <span className="font-medium">{b.medicine_name}</span>
                      <span className="font-mono text-slate-500">
                        {b.batch_number} · <strong>{b.available_qty}</strong>
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Stock Batches Registry</CardTitle>
          <CardDescription>Sortable batch inventory with CSV export</CardDescription>
        </CardHeader>
        <CardContent>
          <DataTable
            columns={batchColumns}
            data={tenantBatches}
            searchPlaceholder="Filter batches by medicine, rack, or supplier..."
            exportFilename="pharmacy-stock-batches"
          />
        </CardContent>
      </Card>
    </div>
  );
}
