'use client';

import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  FolderTree,
  PackageCheck,
  PackageX,
  Pill,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateMedicineMutation,
  useGetMedicineCategoriesQuery,
  useGetMedicinesQuery,
  useGetRacksQuery,
  useGetSuppliersQuery,
} from '@/store/api/pharmacyApi';
import type { Medicine, MedicineStockStatus } from '@/types/schema';

type CatalogFilter = 'ALL' | MedicineStockStatus | 'RX_ONLY';

export default function MedicinesCatalogPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const [stockFilter, setStockFilter] = useState<CatalogFilter>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showAddForm, setShowAddForm] = useState(false);

  // Catalog Identity state
  const [medCategory, setMedCategory] = useState('');
  const [brandName, setBrandName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [strength, setStrength] = useState('');
  const [dosageForm, setDosageForm] = useState('Tablet');
  const [manufacturer, setManufacturer] = useState('');
  const [barcode, setBarcode] = useState('');
  const [reorderThreshold, setReorderThreshold] = useState(20);
  const [requiresRx, setRequiresRx] = useState(false);

  // Opening Stock (Optional) state
  const [includeOpeningStock, setIncludeOpeningStock] = useState(true);
  const [initialStockQty, setInitialStockQty] = useState(50);
  const [purchasePrice, setPurchasePrice] = useState(5);
  const [sellingPrice, setSellingPrice] = useState(10);
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('2027-12-31');
  const [rackId, setRackId] = useState('');
  const [supplierId, setSupplierId] = useState('');

  const { data: tenantCategories = [] } = useGetMedicineCategoriesQuery(activeTenantId);
  const {
    data: tenantMedicines = [],
    isLoading,
    isFetching,
    refetch,
  } = useGetMedicinesQuery(activeTenantId);
  const { data: tenantRacks = [] } = useGetRacksQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: tenantSuppliers = [] } = useGetSuppliersQuery(activeTenantId);
  const [createMedicine, { isLoading: isSavingMed }] = useCreateMedicineMutation();

  useEffect(() => {
    if (!showAddForm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowAddForm(false);
      }
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showAddForm]);

  const handleCreateMedicine = async (e: FormEvent) => {
    e.preventDefault();
    if (!brandName.trim()) {
      toast.error('Brand name is required.');
      return;
    }
    try {
      const openingQty = includeOpeningStock ? Math.max(0, Number(initialStockQty) || 0) : 0;
      const med = await createMedicine({
        tenant: activeTenantId,
        category: medCategory || null,
        brand_name: brandName.trim(),
        generic_name: genericName.trim(),
        strength: strength.trim(),
        dosage_form: dosageForm.trim(),
        manufacturer: manufacturer.trim(),
        barcode: barcode.trim(),
        reorder_threshold: reorderThreshold,
        requires_prescription: requiresRx,
        ...(openingQty > 0
          ? {
              branch: activeBranchId || null,
              rack: rackId || tenantRacks[0]?.id || null,
              supplier: supplierId || tenantSuppliers[0]?.id || null,
              initial_stock_qty: openingQty,
              batch_number: batchNumber.trim() || undefined,
              purchase_price: Math.max(0, Number(purchasePrice) || 0),
              selling_price: Math.max(0, Number(sellingPrice) || 0),
              expiry_date: expiryDate || '2027-12-31',
            }
          : {}),
      }).unwrap();
      toast.success(
        openingQty > 0
          ? `Added ${med.brand_name} with ${openingQty} units in stock.`
          : `Added medicine ${med.brand_name}.`
      );
      setBrandName('');
      setGenericName('');
      setStrength('');
      setManufacturer('');
      setBarcode('');
      setBatchNumber('');
      setInitialStockQty(50);
      setShowAddForm(false);
    } catch (err) {
      const msg = (err as { message?: string })?.message;
      toast.error(msg && msg.trim() ? msg : 'Failed to add medicine.');
    }
  };

  const inStockCount = tenantMedicines.filter(
    (m) => (m.stock_status ?? 'IN_STOCK') === 'IN_STOCK'
  ).length;
  const lowStockCount = tenantMedicines.filter((m) => m.stock_status === 'LOW_STOCK').length;
  const outOfStockCount = tenantMedicines.filter((m) => m.stock_status === 'OUT_OF_STOCK').length;
  const rxOnlyCount = tenantMedicines.filter((m) => m.requires_prescription).length;
  const otcCount = tenantMedicines.length - rxOnlyCount;
  const totalUnits = tenantMedicines.reduce(
    (sum, m) => sum + Number(m.total_available_qty ?? 0),
    0
  );

  const totalSafe = Math.max(1, tenantMedicines.length);
  const healthyPct = Math.round((inStockCount / totalSafe) * 100);
  const lowPct = Math.round((lowStockCount / totalSafe) * 100);
  const outPct = Math.max(0, 100 - healthyPct - lowPct);

  const filteredMedicines = useMemo(() => {
    return tenantMedicines.filter((m) => {
      const matchesCat = categoryFilter === 'ALL' || (m.category ?? '') === categoryFilter;
      if (!matchesCat) return false;
      if (stockFilter === 'ALL') return true;
      if (stockFilter === 'RX_ONLY') return m.requires_prescription;
      return (m.stock_status ?? 'IN_STOCK') === stockFilter;
    });
  }, [tenantMedicines, categoryFilter, stockFilter]);

  const unitMargin = Math.max(0, (Number(sellingPrice) || 0) - (Number(purchasePrice) || 0));

  const medicineColumns = useMemo<ColumnDef<Medicine, unknown>[]>(
    () => [
      {
        accessorKey: 'brand_name',
        header: 'Medicine & Formulation',
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
              <Pill className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  {row.original.brand_name}
                </p>
                {row.original.strength && (
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    {row.original.strength}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                {row.original.generic_name || 'Generic N/A'} ·{' '}
                {row.original.dosage_form || 'Unit'}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'category_name',
        header: 'Category & Maker',
        cell: ({ row }) => (
          <div>
            <Badge variant="outline" className="text-[11px]">
              {row.original.category_name || 'Uncategorized'}
            </Badge>
            <p className="mt-0.5 text-xs text-slate-500">
              {row.original.manufacturer || '—'}
            </p>
          </div>
        ),
      },
      {
        accessorKey: 'barcode',
        header: 'Barcode',
        cell: ({ row }) =>
          row.original.barcode ? (
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              {row.original.barcode}
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      },
      {
        accessorKey: 'total_available_qty',
        header: 'Stock Level & Status',
        cell: ({ row }) => {
          const st = row.original.stock_status ?? 'IN_STOCK';
          const qty = row.original.total_available_qty ?? 0;
          const threshold = Math.max(1, row.original.reorder_threshold || 10);
          const barPct = Math.min(100, Math.round((qty / (threshold * 2)) * 100));
          const dotColor =
            st === 'OUT_OF_STOCK'
              ? 'bg-rose-500'
              : st === 'LOW_STOCK'
              ? 'bg-amber-500'
              : 'bg-emerald-500';
          return (
            <div className="min-w-[140px] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Badge
                  variant={
                    st === 'OUT_OF_STOCK' ? 'danger' : st === 'LOW_STOCK' ? 'warning' : 'success'
                  }
                  className="gap-1.5"
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                  {st === 'OUT_OF_STOCK'
                    ? 'Out of Stock'
                    : st === 'LOW_STOCK'
                    ? 'Low Stock'
                    : 'In Stock'}
                </Badge>
                <span className="font-mono text-xs font-bold tabular-nums">
                  {qty} <span className="font-normal text-slate-400">/ min {threshold}</span>
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full transition-all ${dotColor}`}
                  style={{ width: `${qty === 0 ? 0 : Math.max(8, barPct)}%` }}
                />
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'requires_prescription',
        header: 'Dispensing Rule',
        cell: ({ row }) => (
          <Badge variant={row.original.requires_prescription ? 'warning' : 'info'}>
            {row.original.requires_prescription ? 'Rx Required' : 'OTC'}
          </Badge>
        ),
      },
    ],
    []
  );

  return (
    <div className="space-y-6">
      {/* Executive Obsidian Hero Header */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-emerald-500 text-slate-950 ring-2 ring-white/20">
              <Pill className="h-7 w-7" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 ring-1 ring-white/15">
                  <Sparkles className="h-3 w-3 text-teal-300" />
                  Master Formulary &amp; Stock Control
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                  {tenantCategories.length} Categories
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                  {rxOnlyCount} Rx · {otcCount} OTC
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Medicines Catalog</h1>
              <p className="max-w-2xl text-xs text-slate-300 sm:text-sm">
                Manage medicine formulations, generic equivalents, barcodes, reorder alerts, and receive opening stock directly into rack locations.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:items-end">
            <div className="flex items-center gap-5 rounded-2xl bg-white/[0.05] px-4 py-2.5 text-xs tabular-nums ring-1 ring-white/10 backdrop-blur-sm">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Total SKUs</p>
                <p className="text-base font-bold">{tenantMedicines.length}</p>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">
                  Available Units
                </p>
                <p className="text-base font-bold text-emerald-400">{totalUnits}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => refetch()}
                disabled={isFetching}
                className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Link href="/inventory">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="border-white/20 bg-white/10 text-white hover:bg-white/20"
                >
                  <Boxes className="h-3.5 w-3.5" />
                  Stock Batches
                </Button>
              </Link>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowAddForm(true)}
                className="bg-teal-500 font-semibold text-slate-950 hover:bg-teal-400"
              >
                <Plus className="h-4 w-4" />
                Add Medicine
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Top-Accented Interactive KPI Filter Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setStockFilter('ALL')}
          className="text-left"
        >
          <Card
            className={`h-full rounded-2xl border-t-2 border-t-teal-500 transition-all hover:-translate-y-0.5 hover:shadow-md ${
              stockFilter === 'ALL' ? 'ring-2 ring-teal-500/40' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Medicines
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                  <Pill className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums">
                {tenantMedicines.length}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-500">
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="bg-emerald-500" style={{ width: `${healthyPct}%` }} />
                <div className="bg-amber-500" style={{ width: `${lowPct}%` }} />
                <div className="bg-rose-500" style={{ width: `${outPct}%` }} />
              </div>
              <p className="tabular-nums">{totalUnits} total stocked units</p>
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('IN_STOCK')}
          className="text-left"
        >
          <Card
            className={`h-full rounded-2xl border-t-2 border-t-emerald-500 transition-all hover:-translate-y-0.5 hover:shadow-md ${
              stockFilter === 'IN_STOCK' ? 'ring-2 ring-emerald-500/40' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  In Stock
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums text-emerald-600">
                {inStockCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500 tabular-nums">
              {healthyPct}% of catalog above threshold
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('LOW_STOCK')}
          className="text-left"
        >
          <Card
            className={`h-full rounded-2xl border-t-2 border-t-amber-500 transition-all hover:-translate-y-0.5 hover:shadow-md ${
              stockFilter === 'LOW_STOCK' ? 'ring-2 ring-amber-500/40' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Low Stock
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                  <AlertTriangle className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums text-amber-600">
                {lowStockCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500">
              At or below reorder threshold
            </CardContent>
          </Card>
        </button>

        <button
          type="button"
          onClick={() => setStockFilter('OUT_OF_STOCK')}
          className="text-left"
        >
          <Card
            className={`h-full rounded-2xl border-t-2 border-t-rose-500 transition-all hover:-translate-y-0.5 hover:shadow-md ${
              stockFilter === 'OUT_OF_STOCK' ? 'ring-2 ring-rose-500/40' : ''
            }`}
          >
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Out of Stock
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <PackageX className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums text-rose-600">
                {outOfStockCount}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-slate-500">
              Requires batch replenishment
            </CardContent>
          </Card>
        </button>
      </div>

      {/* Accessible Modal Dialog: Add Medicine & Opening Stock */}
      {showAddForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-medicine-modal-title"
          onClick={() => setShowAddForm(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
          >
            {/* Sticky Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                  <PackageCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="add-medicine-modal-title"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    Add Medicine &amp; Opening Stock
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Create a new medicine entry and optionally receive its first stock batch into a rack bin
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close modal"
                onClick={() => setShowAddForm(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Scrollable Modal Body */}
            <form
              id="add-medicine-form"
              onSubmit={handleCreateMedicine}
              className="flex-1 overflow-y-auto p-6"
            >
              <div className="grid gap-6 lg:grid-cols-2">
                {/* Left Pane: Catalog Identity */}
                <div className="space-y-3 rounded-xl border border-slate-200/80 bg-slate-50/40 p-4 dark:border-slate-800 dark:bg-slate-900/40">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    1. Catalog Identity
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <Label htmlFor="m-brand">Brand Name *</Label>
                      <Input
                        id="m-brand"
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                        placeholder="e.g. Sergel"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-gen">Generic Name</Label>
                      <Input
                        id="m-gen"
                        value={genericName}
                        onChange={(e) => setGenericName(e.target.value)}
                        placeholder="e.g. Esomeprazole"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-cat">Category</Label>
                      <select
                        id="m-cat"
                        value={medCategory}
                        onChange={(e) => setMedCategory(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Uncategorized</option>
                        {tenantCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-mfg">Manufacturer</Label>
                      <Input
                        id="m-mfg"
                        value={manufacturer}
                        onChange={(e) => setManufacturer(e.target.value)}
                        placeholder="Healthcare Pharma"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-str">Strength</Label>
                      <Input
                        id="m-str"
                        value={strength}
                        onChange={(e) => setStrength(e.target.value)}
                        placeholder="20mg"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-form">Dosage Form</Label>
                      <Input
                        id="m-form"
                        value={dosageForm}
                        onChange={(e) => setDosageForm(e.target.value)}
                        placeholder="Capsule"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-bar">Barcode</Label>
                      <Input
                        id="m-bar"
                        value={barcode}
                        onChange={(e) => setBarcode(e.target.value)}
                        placeholder="8901234..."
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="m-re">Reorder Threshold</Label>
                      <Input
                        id="m-re"
                        type="number"
                        min={0}
                        value={reorderThreshold}
                        onChange={(e) => setReorderThreshold(Number(e.target.value) || 0)}
                      />
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold dark:border-slate-800 dark:bg-slate-950">
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-amber-500" />
                      Requires Prescription (Rx)
                    </span>
                    <input
                      type="checkbox"
                      checked={requiresRx}
                      onChange={(e) => setRequiresRx(e.target.checked)}
                      className="h-4 w-4 accent-teal-600"
                    />
                  </label>
                </div>

                {/* Right Pane: Opening Stock & Rack Placement */}
                <div className="space-y-3 rounded-xl border border-teal-200/70 bg-teal-50/30 p-4 dark:border-teal-900/50 dark:bg-teal-950/20">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                      2. Opening Stock &amp; Rack Placement
                    </p>
                    <label className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={includeOpeningStock}
                        onChange={(e) => setIncludeOpeningStock(e.target.checked)}
                        className="h-4 w-4 accent-teal-600"
                      />
                      Add initial batch
                    </label>
                  </div>

                  {includeOpeningStock ? (
                    <div className="space-y-3">
                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="space-y-1">
                          <Label htmlFor="m-qty" className="text-xs">
                            Opening Qty
                          </Label>
                          <Input
                            id="m-qty"
                            type="number"
                            min={1}
                            value={initialStockQty}
                            onChange={(e) => setInitialStockQty(Number(e.target.value) || 0)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="m-pp" className="text-xs">
                            Buy Price
                          </Label>
                          <Input
                            id="m-pp"
                            type="number"
                            min={0}
                            step="0.01"
                            value={purchasePrice}
                            onChange={(e) => setPurchasePrice(Number(e.target.value) || 0)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="m-sp" className="text-xs">
                            Selling MRP
                          </Label>
                          <Input
                            id="m-sp"
                            type="number"
                            min={0}
                            step="0.01"
                            value={sellingPrice}
                            onChange={(e) => setSellingPrice(Number(e.target.value) || 0)}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-xs shadow-2xs dark:bg-slate-900">
                        <span className="text-slate-500">Projected Unit Margin</span>
                        <span className="font-bold text-emerald-600 tabular-nums">
                          +{formatCurrency(unitMargin)} / unit
                        </span>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <div className="space-y-1">
                          <Label htmlFor="m-batch" className="text-xs">
                            Batch Number
                          </Label>
                          <Input
                            id="m-batch"
                            value={batchNumber}
                            onChange={(e) => setBatchNumber(e.target.value)}
                            placeholder="Auto-generated if blank"
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="m-exp" className="text-xs">
                            Expiry Date
                          </Label>
                          <Input
                            id="m-exp"
                            type="date"
                            value={expiryDate}
                            onChange={(e) => setExpiryDate(e.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="m-rack" className="text-xs">
                            Rack Bin Location
                          </Label>
                          <select
                            id="m-rack"
                            value={rackId || tenantRacks[0]?.id || ''}
                            onChange={(e) => setRackId(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="">No rack assigned</option>
                            {tenantRacks.map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.location_label} — {r.zone_label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor="m-sup" className="text-xs">
                            Supplier
                          </Label>
                          <select
                            id="m-sup"
                            value={supplierId || tenantSuppliers[0]?.id || ''}
                            onChange={(e) => setSupplierId(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                          >
                            <option value="">Direct / Unspecified</option>
                            {tenantSuppliers.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.company_name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="flex h-44 items-center justify-center rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-500 dark:border-slate-700">
                      Medicine will be added to the master catalog with 0 stock (Out of Stock) until a batch is received later.
                    </div>
                  )}
                </div>
              </div>
            </form>

            {/* Sticky Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
              <Button type="button" variant="outline" onClick={() => setShowAddForm(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="add-medicine-form"
                disabled={isSavingMed}
                className="bg-teal-600 text-white hover:bg-teal-500"
              >
                {isSavingMed ? 'Saving Medicine...' : 'Save Medicine'}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Full-Width Elevated Medicine Catalog Table */}
      <Card className="rounded-2xl">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <FolderTree className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">
                Medicine Formulary ({filteredMedicines.length})
              </CardTitle>
              <CardDescription>
                Filter by stock status or category, search by brand/generic/barcode, and export CSV
              </CardDescription>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              <option value="ALL">All Categories</option>
              {tenantCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>

            <div className="flex flex-wrap gap-1">
              {(
                [
                  ['ALL', `All (${tenantMedicines.length})`],
                  ['IN_STOCK', `In Stock (${inStockCount})`],
                  ['LOW_STOCK', `Low (${lowStockCount})`],
                  ['OUT_OF_STOCK', `Out (${outOfStockCount})`],
                  ['RX_ONLY', `Rx (${rxOnlyCount})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStockFilter(key)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    stockFilter === key
                      ? 'bg-teal-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {isLoading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : (
            <DataTable
              columns={medicineColumns}
              data={filteredMedicines}
              searchPlaceholder="Search brand, generic, manufacturer, or barcode..."
              exportFilename="pharmacy-medicines"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
