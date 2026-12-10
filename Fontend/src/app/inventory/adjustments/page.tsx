'use client';

import {
  AlertTriangle,
  ArrowLeftRight,
  FileWarning,
  PackageMinus,
  Plus,
  Printer,
  Search,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  AceternityObsidianBanner,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateStockAdjustmentMutation,
  useGetStockAdjustmentsQuery,
  useGetStockBatchesQuery,
  useGetSuppliersQuery,
  useGetTenantsQuery,
} from '@/store/api/pharmacyApi';
import type { StockAdjustment, StockAdjustmentType } from '@/types/schema';

type AdjFilter = 'ALL' | StockAdjustmentType;

const ADJUSTMENT_LABELS: Record<StockAdjustmentType, string> = {
  EXPIRED: 'Expired Write-Off',
  DAMAGED: 'Damaged Stock',
  LOST: 'Lost / Shrinkage',
  SUPPLIER_RETURN: 'Supplier Return (Debit Note)',
  RECOUNT_IN: 'Audit Recount (+)',
  RECOUNT_OUT: 'Audit Recount (-)',
};

export default function InventoryAdjustmentsPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const { data: tenants = [] } = useGetTenantsQuery();
  const { data: adjustments = [], isLoading } = useGetStockAdjustmentsQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: stockBatches = [] } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });
  const { data: suppliers = [] } = useGetSuppliersQuery(activeTenantId);
  const [createAdjustment, { isLoading: isSaving }] = useCreateStockAdjustmentMutation();

  const [typeFilter, setTypeFilter] = useState<AdjFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [debitNoteModal, setDebitNoteModal] = useState<StockAdjustment | null>(null);

  // Form state
  const [batchId, setBatchId] = useState('');
  const [adjType, setAdjType] = useState<StockAdjustmentType>('EXPIRED');
  const [quantity, setQuantity] = useState(1);
  const [supplierId, setSupplierId] = useState('');
  const [reason, setReason] = useState('');

  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const stats = useMemo(() => {
    let totalLoss = 0;
    let totalUnits = 0;
    let debitNotes = 0;
    for (const adj of adjustments) {
      if (adj.adjustment_type !== 'RECOUNT_IN') {
        totalLoss += Number(adj.total_loss_value || 0);
      }
      totalUnits += Number(adj.quantity || 0);
      if (adj.debit_note_no) debitNotes += 1;
    }
    return { total: adjustments.length, totalLoss, totalUnits, debitNotes };
  }, [adjustments]);

  const filteredAdjustments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return adjustments.filter((adj) => {
      if (typeFilter !== 'ALL' && adj.adjustment_type !== typeFilter) return false;
      if (!q) return true;
      return [
        adj.medicine_name,
        adj.batch_number,
        adj.debit_note_no,
        adj.supplier_name,
        adj.reason,
        adj.branch_name,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [adjustments, typeFilter, searchQuery]);

  const selectedBatch = useMemo(
    () => stockBatches.find((b) => b.id === (batchId || stockBatches[0]?.id)),
    [stockBatches, batchId]
  );

  const handleOpenCreate = () => {
    setBatchId(stockBatches[0]?.id ?? '');
    setAdjType('EXPIRED');
    setQuantity(1);
    setSupplierId(stockBatches[0]?.supplier ?? '');
    setReason('');
    setShowCreateModal(true);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBatchId = batchId || stockBatches[0]?.id;
    if (!targetBatchId) {
      toast.error('Select a stock batch.');
      return;
    }
    try {
      const created = await createAdjustment({
        tenant: activeTenantId,
        batch: targetBatchId,
        supplier: adjType === 'SUPPLIER_RETURN' ? supplierId || null : null,
        adjustment_type: adjType,
        quantity: Math.max(1, quantity),
        reason: reason.trim(),
      }).unwrap();
      toast.success(
        created.debit_note_no
          ? `Recorded ${ADJUSTMENT_LABELS[adjType]} · Debit Note ${created.debit_note_no}`
          : `Recorded ${ADJUSTMENT_LABELS[adjType]} (${created.quantity} units).`
      );
      setShowCreateModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record stock adjustment.');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <PackageMinus className="h-3.5 w-3.5 text-purple-300" />
              Inventory Loss &amp; Audit Control
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Stock Adjustments, Wastage &amp; Debit Notes
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Write off expired or damaged stock with reason codes, perform audit recounts, and issue supplier return debit notes.
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Adjustments</p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">{stats.total}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Write-Off Loss</p>
                <p className="font-display mt-0.5 text-sm font-bold text-rose-300">
                  {formatCurrency(stats.totalLoss)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Debit Notes</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {stats.debitNotes}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Units Logged</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {stats.totalUnits}
                </p>
              </div>
            </div>

            <Button
              type="button"
              size="sm"
              onClick={handleOpenCreate}
              className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
            >
              <Plus className="h-4 w-4" />
              Record Adjustment
            </Button>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: 'All' },
              { key: 'EXPIRED', label: 'Expired' },
              { key: 'DAMAGED', label: 'Damaged' },
              { key: 'SUPPLIER_RETURN', label: 'Supplier Return' },
              { key: 'LOST', label: 'Lost' },
              { key: 'RECOUNT_IN', label: 'Recount (+)' },
              { key: 'RECOUNT_OUT', label: 'Recount (-)' },
            ] as { key: AdjFilter; label: string }[]
          ).map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setTypeFilter(pill.key)}
              className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                typeFilter === pill.key
                  ? 'bg-purple-600 text-white shadow-2xs'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search medicine, batch, debit note..."
            className="h-9 pr-8 pl-9 text-xs"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Horizontal Rows Table */}
      {filteredAdjustments.length === 0 ? (
        <AceternitySpotlightCard>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
            <AlertTriangle className="h-8 w-8 text-amber-500" />
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              No stock adjustments recorded matching this filter.
            </p>
            <Button type="button" size="sm" onClick={handleOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              Record Adjustment
            </Button>
          </CardContent>
        </AceternitySpotlightCard>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
          <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <div className="col-span-3">Medicine &amp; Batch</div>
            <div className="col-span-2">Type &amp; Branch</div>
            <div className="col-span-3">Reason &amp; Supplier</div>
            <div className="col-span-2">Qty &amp; Loss Value</div>
            <div className="col-span-2 text-right">Debit Note</div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredAdjustments.map((adj) => {
              const isGain = adj.adjustment_type === 'RECOUNT_IN';
              const isDebit = adj.adjustment_type === 'SUPPLIER_RETURN';
              const borderAccent = isGain
                ? 'border-l-emerald-500'
                : isDebit
                  ? 'border-l-amber-500'
                  : 'border-l-rose-500';

              return (
                <div
                  key={adj.id}
                  className={`grid grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs lg:grid-cols-12 ${borderAccent}`}
                >
                  <div className="min-w-0 space-y-0.5 lg:col-span-3">
                    <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                      {adj.medicine_name}
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Batch <span className="font-mono font-semibold">{adj.batch_number}</span> ·{' '}
                      {formatDate(adj.created_at)}
                    </p>
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <Badge
                      variant={isGain ? 'success' : isDebit ? 'warning' : 'danger'}
                      className="text-[10px]"
                    >
                      {ADJUSTMENT_LABELS[adj.adjustment_type]}
                    </Badge>
                    <p className="text-[11px] text-slate-500">{adj.branch_name || 'Main Branch'}</p>
                  </div>

                  <div className="min-w-0 space-y-0.5 lg:col-span-3">
                    <p className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {adj.reason || 'No note specified'}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {adj.supplier_name ? `Supplier: ${adj.supplier_name}` : 'Internal adjustment'}
                    </p>
                  </div>

                  <div className="space-y-0.5 font-mono tabular-nums lg:col-span-2">
                    <p
                      className={`font-bold ${
                        isGain ? 'text-emerald-600' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {isGain ? '+' : '-'}
                      {adj.quantity} units
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Cost: {formatCurrency(adj.total_loss_value)}
                    </p>
                  </div>

                  <div className="flex justify-start lg:col-span-2 lg:justify-end">
                    {adj.debit_note_no ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setDebitNoteModal(adj)}
                        className="gap-1.5"
                      >
                        <Printer className="h-3.5 w-3.5 text-amber-600" />
                        {adj.debit_note_no}
                      </Button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Logged</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Create Adjustment Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Record Stock Adjustment"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <div className="my-4 w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
                  <FileWarning className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Record Stock Adjustment
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Atomically adjusts batch stock and logs audit trail
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close adjustment modal"
                onClick={() => setShowCreateModal(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 p-6 text-xs">
              <div className="space-y-1.5">
                <Label htmlFor="adj-batch">Stock Batch</Label>
                <select
                  id="adj-batch"
                  value={batchId || stockBatches[0]?.id || ''}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setBatchId(nextId);
                    const b = stockBatches.find((item) => item.id === nextId);
                    if (b?.supplier) setSupplierId(b.supplier);
                  }}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                >
                  {stockBatches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.medicine_name} · Batch {b.batch_number} ({b.available_qty} avail · Exp{' '}
                      {b.expiry_date})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="adj-type">Adjustment Type</Label>
                  <select
                    id="adj-type"
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value as StockAdjustmentType)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="EXPIRED">Expired Write-Off</option>
                    <option value="DAMAGED">Damaged Stock</option>
                    <option value="SUPPLIER_RETURN">Supplier Return (Debit Note)</option>
                    <option value="LOST">Lost / Shrinkage</option>
                    <option value="RECOUNT_IN">Audit Recount (+)</option>
                    <option value="RECOUNT_OUT">Audit Recount (-)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="adj-qty">
                    Quantity {selectedBatch ? `(Avail: ${selectedBatch.available_qty})` : ''}
                  </Label>
                  <Input
                    id="adj-qty"
                    type="number"
                    min={1}
                    max={adjType === 'RECOUNT_IN' ? undefined : selectedBatch?.available_qty}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
              </div>

              {adjType === 'SUPPLIER_RETURN' && (
                <div className="space-y-1.5">
                  <Label htmlFor="adj-supplier">Return Supplier (Debit Note Target)</Label>
                  <select
                    id="adj-supplier"
                    value={supplierId}
                    onChange={(e) => setSupplierId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Auto from batch supplier</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.company_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="adj-reason">Reason / Audit Notes</Label>
                <Input
                  id="adj-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Blister foil damaged / expired on shelf inspection"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSaving || stockBatches.length === 0}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  {isSaving ? 'Saving...' : 'Save Adjustment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Supplier Debit Note Printable Modal */}
      {debitNoteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs print:static print:bg-white print:p-0"
          onClick={() => setDebitNoteModal(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs shadow-2xl print:border-0 print:shadow-none dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
              <div>
                <Badge variant="warning">SUPPLIER DEBIT NOTE</Badge>
                <h2 className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-white">
                  {activeTenant?.pharmacy_name || 'PharmaCloud Pharmacy'}
                </h2>
                <p className="text-slate-500">Debit Note: {debitNoteModal.debit_note_no}</p>
              </div>
              <p className="text-slate-500">{formatDate(debitNoteModal.created_at)}</p>
            </div>

            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-3 dark:bg-slate-950/50">
              <div>
                <span className="text-slate-500">Supplier:</span>{' '}
                <strong>{debitNoteModal.supplier_name || 'Vendor on Batch'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Branch:</span>{' '}
                <strong>{debitNoteModal.branch_name || 'Main Branch'}</strong>
              </div>
              <div>
                <span className="text-slate-500">Medicine:</span>{' '}
                <strong>{debitNoteModal.medicine_name}</strong>
              </div>
              <div>
                <span className="text-slate-500">Batch:</span>{' '}
                <strong className="font-mono">{debitNoteModal.batch_number}</strong>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-800">
              <div>
                <p className="font-semibold">
                  Returned Qty: {debitNoteModal.quantity} × {formatCurrency(debitNoteModal.unit_cost)}
                </p>
                {debitNoteModal.reason && (
                  <p className="mt-0.5 text-slate-500">Reason: {debitNoteModal.reason}</p>
                )}
              </div>
              <p className="font-mono text-base font-bold text-amber-600">
                {formatCurrency(debitNoteModal.total_loss_value)}
              </p>
            </div>

            <div className="flex justify-end gap-2 print:hidden">
              <Button type="button" variant="outline" size="sm" onClick={() => setDebitNoteModal(null)}>
                Close
              </Button>
              <Button type="button" size="sm" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
                Print Debit Note
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
