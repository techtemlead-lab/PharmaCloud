'use client';

import { RotateCcw, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { useCreateSalesReturnMutation } from '@/store/api/pharmacyApi';
import type { RefundMethod, SalesOrder, SalesReturn } from '@/types/schema';

interface SalesReturnModalProps {
  order: SalesOrder | null;
  tenantId: string;
  onClose: () => void;
  onCreated: (created: SalesReturn) => void;
}

export function SalesReturnModal({
  order,
  tenantId,
  onClose,
  onCreated,
}: SalesReturnModalProps) {
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('CASH');
  const [restockItems, setRestockItems] = useState(true);
  const [reason, setReason] = useState('');

  const [createSalesReturn, { isLoading }] = useCreateSalesReturnMutation();

  const returnableByItem = useMemo(() => {
    const map: Record<string, number> = {};
    if (!order) return map;
    for (const item of order.line_items) {
      const alreadyReturned = Number(order.returned_qty_by_item?.[item.id] ?? 0);
      map[item.id] = Math.max(0, item.quantity - alreadyReturned);
    }
    return map;
  }, [order]);

  useEffect(() => {
    if (!order) return;
    const initial: Record<string, number> = {};
    for (const item of order.line_items) {
      initial[item.id] = 0;
    }
    setQuantities(initial);
    setRefundMethod('CASH');
    setRestockItems(true);
    setReason('');

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [order, onClose]);

  const totalRefund = useMemo(() => {
    if (!order) return 0;
    return order.line_items.reduce((sum, item) => {
      const qty = quantities[item.id] || 0;
      return sum + Number(item.unit_price) * qty;
    }, 0);
  }, [order, quantities]);

  if (!order) return null;

  const selectedItems = Object.entries(quantities)
    .filter(([, qty]) => qty > 0)
    .map(([sale_item, quantity]) => ({ sale_item, quantity }));

  const handleReturnAll = () => {
    setQuantities({ ...returnableByItem });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedItems.length === 0) {
      toast.error('Enter return quantity for at least one medicine.');
      return;
    }
    try {
      const created = await createSalesReturn({
        tenant: tenantId,
        sale_order: order.id,
        refund_method: refundMethod,
        restock_items: restockItems,
        reason: reason.trim(),
        items: selectedItems,
      }).unwrap();
      toast.success(`Credit Note ${created.credit_note_no} issued (${formatCurrency(created.total_refund)}).`);
      onCreated(created);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to process sales return.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Return items for ${order.invoice_no}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-4 w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
              <RotateCcw className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Sales Return &amp; Credit Note — {order.invoice_no}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Customer: {order.patient_name || 'Walk-in'} · Paid {formatCurrency(order.net_total)}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close return modal"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="max-h-[76vh] space-y-4 overflow-y-auto p-6 text-xs">
          <div className="flex items-center justify-between">
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              Select quantities to return
            </p>
            <Button type="button" size="sm" variant="outline" onClick={handleReturnAll}>
              Select All Returnable
            </Button>
          </div>

          <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 dark:divide-slate-800 dark:border-slate-800">
            {order.line_items.map((item) => {
              const maxReturnable = returnableByItem[item.id] ?? 0;
              const currentQty = quantities[item.id] ?? 0;
              return (
                <div
                  key={item.id}
                  className="flex flex-col justify-between gap-2 bg-white px-4 py-3 sm:flex-row sm:items-center dark:bg-slate-900"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-semibold text-slate-900 dark:text-white">
                      {item.medicine_name}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span className="font-mono">Batch {item.batch_number}</span>
                      <span>Rate: {formatCurrency(item.unit_price)}</span>
                      <Badge variant="outline" className="text-[10px]">
                        Returnable: {maxReturnable} / {item.quantity}
                      </Badge>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`ret-qty-${item.id}`} className="text-[11px]">
                      Return Qty:
                    </Label>
                    <Input
                      id={`ret-qty-${item.id}`}
                      type="number"
                      min={0}
                      max={maxReturnable}
                      disabled={maxReturnable === 0}
                      value={currentQty}
                      onChange={(e) => {
                        const raw = Math.max(0, Math.min(maxReturnable, Number(e.target.value) || 0));
                        setQuantities((prev) => ({ ...prev, [item.id]: raw }));
                      }}
                      className="h-8 w-20 text-right font-mono"
                    />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="ret-method">Refund Method</Label>
              <select
                id="ret-method"
                value={refundMethod}
                onChange={(e) => setRefundMethod(e.target.value as RefundMethod)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="CASH">Cash Refund</option>
                <option value="MOBILE_BANKING">bKash / Nagad</option>
                <option value="CARD">Card Reversal</option>
                <option value="BANK_TRANSFER">Bank Transfer</option>
                <option value="STORE_CREDIT">Store Credit</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ret-reason">Reason</Label>
              <Input
                id="ret-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Excess strip returned / doctor changed dose"
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <input
              type="checkbox"
              checked={restockItems}
              onChange={(e) => setRestockItems(e.target.checked)}
              className="h-4 w-4 rounded accent-purple-600"
            />
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">
                Restock returned items back into inventory batch
              </p>
              <p className="text-[11px] text-slate-500">
                Uncheck if returned medicine is opened or unsellable
              </p>
            </div>
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-500">Total Refund</p>
              <p className="font-display text-lg font-bold text-rose-600 tabular-nums">
                {formatCurrency(totalRefund)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={isLoading || selectedItems.length === 0}>
                <RotateCcw className="h-3.5 w-3.5" />
                {isLoading ? 'Issuing Credit Note...' : 'Issue Credit Note'}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
