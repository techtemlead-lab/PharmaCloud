'use client';

import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  PackageCheck,
  Plus,
  Search,
  Send,
  X,
  XCircle,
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
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateStockTransferMutation,
  useGetBranchesQuery,
  useGetRacksQuery,
  useGetStockBatchesQuery,
  useGetStockTransfersQuery,
  useUpdateStockTransferMutation,
} from '@/store/api/pharmacyApi';
import type { StockTransfer, StockTransferStatus } from '@/types/schema';

type TransferFilter = 'ALL' | StockTransferStatus;

export default function InventoryTransfersPage() {
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);

  const { data: branches = [] } = useGetBranchesQuery(activeTenantId);
  const { data: stockBatches = [] } = useGetStockBatchesQuery({ tenantId: activeTenantId });
  const { data: racks = [] } = useGetRacksQuery({ tenantId: activeTenantId });
  const { data: transfers = [], isLoading } = useGetStockTransfersQuery({
    tenantId: activeTenantId,
  });

  const [createTransfer, { isLoading: isCreating }] = useCreateStockTransferMutation();
  const [updateTransfer, { isLoading: isUpdating }] = useUpdateStockTransferMutation();

  const [statusFilter, setStatusFilter] = useState<TransferFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [receivingTransfer, setReceivingTransfer] = useState<StockTransfer | null>(null);
  const [selectedDestRack, setSelectedDestRack] = useState('');

  // Create form state
  const [sourceBranchId, setSourceBranchId] = useState('');
  const [destBranchId, setDestBranchId] = useState('');
  const [sourceBatchId, setSourceBatchId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');

  const effectiveSourceBranchId = sourceBranchId || activeBranchId || branches[0]?.id || '';
  const sourceBatches = useMemo(
    () =>
      stockBatches.filter(
        (b) =>
          b.branch === effectiveSourceBranchId &&
          b.available_qty > 0 &&
          !b.is_expired
      ),
    [stockBatches, effectiveSourceBranchId]
  );
  const selectedSourceBatch = useMemo(
    () => sourceBatches.find((b) => b.id === sourceBatchId) ?? sourceBatches[0],
    [sourceBatches, sourceBatchId]
  );

  const destRacks = useMemo(
    () =>
      receivingTransfer
        ? racks.filter((r) => r.branch === receivingTransfer.destination_branch)
        : [],
    [racks, receivingTransfer]
  );

  const stats = useMemo(
    () => ({
      total: transfers.length,
      requested: transfers.filter((t) => t.status === 'REQUESTED').length,
      dispatched: transfers.filter((t) => t.status === 'DISPATCHED').length,
      received: transfers.filter((t) => t.status === 'RECEIVED').length,
    }),
    [transfers]
  );

  const filteredTransfers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transfers.filter((trf) => {
      if (statusFilter !== 'ALL' && trf.status !== statusFilter) return false;
      if (!q) return true;
      return [
        trf.transfer_no,
        trf.medicine_name,
        trf.batch_number,
        trf.source_branch_name,
        trf.destination_branch_name,
        trf.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [transfers, statusFilter, searchQuery]);

  const handleOpenCreate = () => {
    const firstBranch = activeBranchId || branches[0]?.id || '';
    const secondBranch = branches.find((b) => b.id !== firstBranch)?.id || '';
    setSourceBranchId(firstBranch);
    setDestBranchId(secondBranch);
    setSourceBatchId('');
    setQuantity(1);
    setNotes('');
    setShowCreateModal(true);
  };

  const handleSubmitTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const batch = selectedSourceBatch;
    if (!effectiveSourceBranchId || !destBranchId) {
      toast.error('Select both source and destination branches.');
      return;
    }
    if (effectiveSourceBranchId === destBranchId) {
      toast.error('Destination branch must differ from source branch.');
      return;
    }
    if (!batch) {
      toast.error('No available stock batch found in selected source branch.');
      return;
    }
    try {
      const created = await createTransfer({
        tenant: activeTenantId,
        source_branch: effectiveSourceBranchId,
        destination_branch: destBranchId,
        source_batch: batch.id,
        quantity: Math.max(1, Math.min(batch.available_qty, quantity)),
        notes: notes.trim(),
      }).unwrap();
      toast.success(`Transfer ${created.transfer_no} requested.`);
      setShowCreateModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to request stock transfer.');
    }
  };

  const handleTransition = async (
    trf: StockTransfer,
    status: StockTransferStatus,
    destinationRack?: string | null
  ) => {
    try {
      await updateTransfer({
        id: trf.id,
        status,
        destination_rack: destinationRack || null,
      }).unwrap();
      toast.success(`Transfer ${trf.transfer_no} marked ${status}.`);
      setReceivingTransfer(null);
      setSelectedDestRack('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update stock transfer.');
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
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <ArrowLeftRight className="h-3.5 w-3.5 text-purple-300" />
              Multi-Branch Inventory Logistics
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Inter-Branch Stock Transfers
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Move stock batches safely between pharmacy branches with Requested → Dispatched → Received verification.
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Transfers</p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">{stats.total}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Requested</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {stats.requested}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Dispatched</p>
                <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                  {stats.dispatched}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Received</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {stats.received}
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
              Request Transfer
            </Button>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Filters & Search */}
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'ALL', label: `All (${transfers.length})` },
              { key: 'REQUESTED', label: `Requested (${stats.requested})` },
              { key: 'DISPATCHED', label: `Dispatched (${stats.dispatched})` },
              { key: 'RECEIVED', label: `Received (${stats.received})` },
              { key: 'CANCELLED', label: 'Cancelled' },
            ] as { key: TransferFilter; label: string }[]
          ).map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setStatusFilter(pill.key)}
              className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                statusFilter === pill.key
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
            placeholder="Search transfer #, medicine, branch..."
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
      {filteredTransfers.length === 0 ? (
        <AceternitySpotlightCard>
          <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
            <ArrowLeftRight className="h-8 w-8 text-purple-500" />
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              No inter-branch stock transfers match this filter.
            </p>
            <Button type="button" size="sm" onClick={handleOpenCreate}>
              <Plus className="h-3.5 w-3.5" />
              Request Transfer
            </Button>
          </CardContent>
        </AceternitySpotlightCard>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
          <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
            <div className="col-span-3">Transfer &amp; Medicine</div>
            <div className="col-span-3">Branch Route</div>
            <div className="col-span-2">Quantity &amp; Notes</div>
            <div className="col-span-2">Status &amp; Timeline</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filteredTransfers.map((trf) => {
              const borderAccent =
                trf.status === 'RECEIVED'
                  ? 'border-l-emerald-500'
                  : trf.status === 'DISPATCHED'
                    ? 'border-l-indigo-500'
                    : trf.status === 'CANCELLED'
                      ? 'border-l-rose-500'
                      : 'border-l-amber-500';

              return (
                <div
                  key={trf.id}
                  className={`grid grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs lg:grid-cols-12 ${borderAccent}`}
                >
                  <div className="min-w-0 space-y-0.5 lg:col-span-3">
                    <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                      {trf.medicine_name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      <span className="font-mono font-semibold text-purple-600 dark:text-purple-400">
                        {trf.transfer_no}
                      </span>{' '}
                      · Batch {trf.batch_number}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-800 lg:col-span-3 dark:text-slate-200">
                    <span>{trf.source_branch_name}</span>
                    <ArrowRight className="h-3.5 w-3.5 text-purple-500" />
                    <span>{trf.destination_branch_name}</span>
                  </div>

                  <div className="min-w-0 space-y-0.5 lg:col-span-2">
                    <p className="font-mono font-bold text-slate-900 dark:text-white">
                      {trf.quantity} units
                    </p>
                    {trf.notes && (
                      <p className="truncate text-[11px] text-slate-500">{trf.notes}</p>
                    )}
                  </div>

                  <div className="space-y-1 lg:col-span-2">
                    <Badge
                      variant={
                        trf.status === 'RECEIVED'
                          ? 'success'
                          : trf.status === 'DISPATCHED'
                            ? 'info'
                            : trf.status === 'CANCELLED'
                              ? 'danger'
                              : 'warning'
                      }
                    >
                      {trf.status}
                    </Badge>
                    <p className="text-[10.5px] text-slate-500">
                      {trf.received_at
                        ? `Rec: ${formatDate(trf.received_at)}`
                        : trf.dispatched_at
                          ? `Sent: ${formatDate(trf.dispatched_at)}`
                          : `Req: ${formatDate(trf.requested_at)}`}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-2 lg:flex-nowrap lg:justify-end">
                    {trf.status === 'REQUESTED' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isUpdating}
                        onClick={() => handleTransition(trf, 'DISPATCHED')}
                        className="px-2.5"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Dispatch
                      </Button>
                    )}
                    {trf.status === 'DISPATCHED' && (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isUpdating}
                        onClick={() => {
                          setReceivingTransfer(trf);
                          setSelectedDestRack('');
                        }}
                        className="bg-emerald-600 px-2.5 text-white hover:bg-emerald-500"
                      >
                        <PackageCheck className="h-3.5 w-3.5" />
                        Receive
                      </Button>
                    )}
                    {(trf.status === 'REQUESTED' || trf.status === 'DISPATCHED') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isUpdating}
                        onClick={() => handleTransition(trf, 'CANCELLED')}
                        className="border-rose-200 px-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                      </Button>
                    )}
                    {(trf.status === 'RECEIVED' || trf.status === 'CANCELLED') && (
                      <span className="text-[11px] text-slate-400">Closed</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Request Transfer Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Request Inter-Branch Transfer"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreateModal(false);
          }}
        >
          <div className="my-4 w-full max-w-xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
              <div>
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Request Inter-Branch Stock Transfer
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Stock moves out of source batch on Dispatch and into destination batch on Receive
                </p>
              </div>
              <button
                type="button"
                aria-label="Close transfer modal"
                onClick={() => setShowCreateModal(false)}
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTransfer} className="space-y-4 p-6 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="trf-src">Source Branch</Label>
                  <select
                    id="trf-src"
                    value={effectiveSourceBranchId}
                    onChange={(e) => {
                      const nextSrc = e.target.value;
                      setSourceBranchId(nextSrc);
                      setSourceBatchId('');
                      if (destBranchId === nextSrc) {
                        setDestBranchId(branches.find((b) => b.id !== nextSrc)?.id || '');
                      }
                    }}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch_name} ({b.branch_code})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="trf-dest">Destination Branch</Label>
                  <select
                    id="trf-dest"
                    value={destBranchId}
                    onChange={(e) => setDestBranchId(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                  >
                    {branches
                      .filter((b) => b.id !== effectiveSourceBranchId)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branch_name} ({b.branch_code})
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trf-batch">Source Batch</Label>
                <select
                  id="trf-batch"
                  value={selectedSourceBatch?.id || ''}
                  onChange={(e) => setSourceBatchId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                >
                  {sourceBatches.length === 0 ? (
                    <option value="">No active stock batches in this branch</option>
                  ) : (
                    sourceBatches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.medicine_name} · Batch {b.batch_number} ({b.available_qty} avail)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="trf-qty">
                    Quantity {selectedSourceBatch ? `(Max: ${selectedSourceBatch.available_qty})` : ''}
                  </Label>
                  <Input
                    id="trf-qty"
                    type="number"
                    min={1}
                    max={selectedSourceBatch?.available_qty}
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="trf-notes">Transfer Notes</Label>
                  <Input
                    id="trf-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Branch stock balancing"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={() => setShowCreateModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreating || !selectedSourceBatch || !destBranchId}>
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  {isCreating ? 'Creating...' : 'Create Transfer'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receive Transfer Modal (Optional Destination Rack Assignment) */}
      {receivingTransfer && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-xs"
          onClick={() => setReceivingTransfer(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 text-xs shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Receive Transfer {receivingTransfer.transfer_no}
            </h2>
            <p className="text-slate-500">
              Receiving <strong>{receivingTransfer.quantity} units</strong> of{' '}
              <strong>{receivingTransfer.medicine_name}</strong> into{' '}
              <strong>{receivingTransfer.destination_branch_name}</strong>.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="recv-rack">Assign Destination Rack (Optional)</Label>
              <select
                id="recv-rack"
                value={selectedDestRack}
                onChange={(e) => setSelectedDestRack(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Unassigned Rack (Assign later)</option>
                {destRacks.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.location_label} ({r.zone_label})
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setReceivingTransfer(null)}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={isUpdating}
                onClick={() => handleTransition(receivingTransfer, 'RECEIVED', selectedDestRack)}
                className="bg-emerald-600 text-white hover:bg-emerald-500"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {isUpdating ? 'Receiving...' : 'Confirm Receive'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
