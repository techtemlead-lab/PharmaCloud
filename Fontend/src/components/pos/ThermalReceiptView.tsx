'use client';

import { Printer, QrCode, Receipt, RotateCcw, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { SalesOrder, SalesReturn } from '@/types/schema';

export type ReceiptPaperSize = 'A4' | '80mm' | '58mm';

interface ThermalReceiptModalProps {
  order?: SalesOrder | null;
  salesReturn?: SalesReturn | null;
  pharmacyName?: string;
  pharmacyPhone?: string;
  branchName?: string;
  fallbackCashierName?: string;
  onClose: () => void;
  actionSlot?: React.ReactNode;
}

export function ThermalReceiptModal({
  order,
  salesReturn,
  pharmacyName = 'PharmaCloud Pharmacy',
  pharmacyPhone = '',
  branchName = '',
  fallbackCashierName = 'Counter Staff',
  onClose,
  actionSlot,
}: ThermalReceiptModalProps) {
  const [paperSize, setPaperSize] = useState<ReceiptPaperSize>('80mm');

  const isOpen = Boolean(order || salesReturn);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    document.body.classList.add('pos-receipt-print-active');
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.classList.remove(
        'pos-receipt-print-active',
        'pos-print-80mm',
        'pos-print-58mm',
        'pos-print-a4'
      );
    };
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    document.body.classList.remove('pos-print-80mm', 'pos-print-58mm', 'pos-print-a4');
    if (paperSize === '80mm') {
      document.body.classList.add('pos-print-80mm');
    } else if (paperSize === '58mm') {
      document.body.classList.add('pos-print-58mm');
    } else {
      document.body.classList.add('pos-print-a4');
    }
  }, [isOpen, paperSize]);

  if (!order && !salesReturn) return null;

  const isCreditNote = Boolean(salesReturn);
  const docNo = salesReturn ? salesReturn.credit_note_no : (order?.invoice_no ?? '');
  const createdAt = salesReturn ? salesReturn.created_at : (order?.created_at ?? '');
  const customerName = (salesReturn ? salesReturn.patient_name : order?.patient_name) || 'Walk-in Customer';
  const resolvedBranch = (salesReturn ? salesReturn.branch_name : order?.branch_name) || branchName || 'Main Counter';
  const cashierLabel =
    (salesReturn ? salesReturn.processed_by_name : order?.cashier_name) || fallbackCashierName;

  const breakdownEntries =
    order?.payment_breakdown && typeof order.payment_breakdown === 'object'
      ? Object.entries(order.payment_breakdown).filter(([, v]) => Number(v) > 0)
      : [];

  const isThermal = paperSize !== 'A4';
  const modalWidthClass =
    paperSize === '58mm' ? 'max-w-xs' : paperSize === '80mm' ? 'max-w-md' : 'max-w-2xl';

  return (
    <div
      className="pos-receipt-print-root fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs print:static print:bg-white print:p-0"
      role="dialog"
      aria-modal="true"
      aria-label={isCreditNote ? `Credit Note ${docNo}` : `Invoice ${docNo}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`my-4 w-full ${modalWidthClass} overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl transition-all print:max-w-full print:border-0 print:shadow-none dark:border-slate-800 dark:bg-slate-900`}
      >
        {/* Top Toolbar (Hidden on Print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50 px-4 py-3 print:hidden dark:border-slate-800 dark:bg-slate-950/70">
          <div className="flex items-center gap-2">
            {isCreditNote ? (
              <RotateCcw className="h-4 w-4 text-rose-600" />
            ) : (
              <Receipt className="h-4 w-4 text-purple-600" />
            )}
            <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {isCreditNote ? 'Credit Note Receipt' : 'POS Tax Receipt'}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            {(['80mm', '58mm', 'A4'] as const).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                  paperSize === sz
                    ? 'bg-purple-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
                }`}
              >
                {sz === 'A4' ? 'A4 Full' : `Thermal ${sz}`}
              </button>
            ))}
            <button
              type="button"
              aria-label="Close receipt modal"
              onClick={onClose}
              className="ml-1 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div className="max-h-[75vh] overflow-y-auto p-5 print:max-h-none print:overflow-visible print:p-0">
          <div
            className={`pos-receipt-paper mx-auto text-slate-900 dark:text-slate-100 ${
              isThermal ? 'font-mono text-[11px] leading-snug' : 'space-y-4 text-xs'
            }`}
          >
            {/* Header */}
            <div
              className={`${
                isThermal
                  ? 'border-b border-dashed border-slate-400 pb-2.5 text-center'
                  : 'flex items-start justify-between border-b border-slate-200 pb-3 dark:border-slate-800'
              }`}
            >
              <div>
                <h2 className={`font-bold uppercase tracking-wide ${isThermal ? 'text-sm' : 'text-lg font-display'}`}>
                  {pharmacyName}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {resolvedBranch}
                  {pharmacyPhone ? ` · ${pharmacyPhone}` : ''}
                </p>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 print:justify-center">
                  <Badge variant={isCreditNote ? 'danger' : 'success'} className="text-[10px]">
                    {isCreditNote ? 'SALES RETURN / CREDIT NOTE' : 'TAX INVOICE'}
                  </Badge>
                </div>
              </div>
              {!isThermal && (
                <div className="text-right">
                  <p className="font-mono text-sm font-bold">{docNo}</p>
                  <p className="text-[11px] text-slate-500">{formatDate(createdAt)}</p>
                </div>
              )}
            </div>

            {/* Metadata */}
            <div
              className={
                isThermal
                  ? 'my-2.5 space-y-0.5 border-b border-dashed border-slate-400 pb-2.5 text-[11px]'
                  : 'grid grid-cols-2 gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40'
              }
            >
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Ref #:</span>
                <span className="font-bold">{docNo}</span>
              </div>
              {salesReturn && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Orig Invoice:</span>
                  <span className="font-semibold">{salesReturn.invoice_no}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Date:</span>
                <span>{formatDate(createdAt)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Customer:</span>
                <span className="font-semibold">{customerName}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Staff:</span>
                <span>{cashierLabel}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">{isCreditNote ? 'Refund:' : 'Payment:'}</span>
                <span className="font-semibold">
                  {salesReturn
                    ? salesReturn.refund_method.replace('_', ' ')
                    : `${order?.payment_method.replace('_', ' ')} (${order?.payment_status})`}
                </span>
              </div>
            </div>

            {/* Items */}
            {isThermal ? (
              <div className="border-b border-dashed border-slate-400 pb-2">
                <div className="mb-1 flex justify-between border-b border-slate-300 pb-1 font-bold">
                  <span>ITEM (QTY x RATE)</span>
                  <span>TOTAL</span>
                </div>
                <div className="space-y-1.5">
                  {salesReturn
                    ? salesReturn.line_items.map((item) => (
                        <div key={item.id}>
                          <div className="flex justify-between gap-2 font-semibold">
                            <span className="truncate">{item.medicine_name}</span>
                            <span>{formatCurrency(item.line_refund)}</span>
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500">
                            <span>
                              {item.quantity} x {formatCurrency(item.unit_price)} · {item.batch_number}
                            </span>
                            <span>{item.restocked ? 'Restocked' : 'Damaged'}</span>
                          </div>
                        </div>
                      ))
                    : order?.line_items.map((item) => (
                        <div key={item.id}>
                          <div className="flex justify-between gap-2 font-semibold">
                            <span className="truncate">{item.medicine_name}</span>
                            <span>{formatCurrency(item.line_total)}</span>
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {item.quantity} x {formatCurrency(item.unit_price)} · Batch {item.batch_number}
                          </div>
                        </div>
                      ))}
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
                    <tr>
                      <th className="px-3 py-2 font-medium">Medicine</th>
                      <th className="px-3 py-2 font-medium">Batch / Rack</th>
                      <th className="px-3 py-2 text-right font-medium">Qty</th>
                      <th className="px-3 py-2 text-right font-medium">Rate</th>
                      <th className="px-3 py-2 text-right font-medium">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {salesReturn
                      ? salesReturn.line_items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-semibold">{item.medicine_name}</td>
                            <td className="px-3 py-2 text-slate-500">
                              <span className="font-mono">{item.batch_number}</span>
                              {item.restocked ? ' · Restocked' : ' · Not Restocked'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">{item.quantity}</td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatCurrency(item.unit_price)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold text-rose-600">
                              -{formatCurrency(item.line_refund)}
                            </td>
                          </tr>
                        ))
                      : order?.line_items.map((item) => (
                          <tr key={item.id}>
                            <td className="px-3 py-2 font-semibold">{item.medicine_name}</td>
                            <td className="px-3 py-2 text-slate-500">
                              <span className="font-mono">{item.batch_number}</span>
                              {item.rack_location ? ` (${item.rack_location})` : ''}
                            </td>
                            <td className="px-3 py-2 text-right font-mono">{item.quantity}</td>
                            <td className="px-3 py-2 text-right font-mono">
                              {formatCurrency(item.unit_price)}
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold">
                              {formatCurrency(item.line_total)}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Totals & Payment Breakdown */}
            <div className={isThermal ? 'mt-2 space-y-1' : 'ml-auto max-w-xs space-y-1'}>
              {salesReturn ? (
                <>
                  {salesReturn.reason && (
                    <p className="text-[10.5px] text-slate-500">Reason: {salesReturn.reason}</p>
                  )}
                  <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold text-rose-600">
                    <span>TOTAL REFUND</span>
                    <span>{formatCurrency(salesReturn.total_refund)}</span>
                  </div>
                </>
              ) : (
                order && (
                  <>
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal</span>
                      <span>{formatCurrency(order.subtotal)}</span>
                    </div>
                    {Number(order.discount_amount) > 0 && (
                      <div className="flex justify-between text-slate-500">
                        <span>Discount</span>
                        <span>-{formatCurrency(order.discount_amount)}</span>
                      </div>
                    )}
                    {Number(order.tax_amount) > 0 && (
                      <div className="flex justify-between text-slate-500">
                        <span>Tax / VAT</span>
                        <span>+{formatCurrency(order.tax_amount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-1.5 text-sm font-bold dark:border-slate-700">
                      <span>NET TOTAL</span>
                      <span>{formatCurrency(order.net_total)}</span>
                    </div>
                    {Number(order.returned_total || 0) > 0 && (
                      <div className="flex justify-between text-xs font-semibold text-rose-600">
                        <span>Returned / Refunded</span>
                        <span>-{formatCurrency(order.returned_total || 0)}</span>
                      </div>
                    )}
                    {breakdownEntries.length > 0 && (
                      <div className="mt-1.5 rounded-lg border border-slate-200/80 bg-slate-50 p-2 text-[10.5px] dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="mb-1 font-semibold uppercase tracking-wider text-slate-500">
                          Split Payment Breakdown
                        </p>
                        {breakdownEntries.map(([method, amount]) => (
                          <div key={method} className="flex justify-between">
                            <span>{method.replace('_', ' ')}</span>
                            <span className="font-mono font-semibold">{formatCurrency(amount)}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )
              )}
            </div>

            {/* QR Verification Footer */}
            <div className="mt-3 flex flex-col items-center gap-1.5 border-t border-dashed border-slate-300 pt-3 text-center dark:border-slate-700">
              <div className="rounded-lg border border-slate-200 bg-white p-1.5">
                <QRCodeSVG
                  value={JSON.stringify({
                    doc: docNo,
                    total: salesReturn ? salesReturn.total_refund : order?.net_total,
                    type: isCreditNote ? 'CREDIT_NOTE' : 'INVOICE',
                  })}
                  size={isThermal ? 56 : 68}
                />
              </div>
              <p className="flex items-center gap-1 text-[10px] text-slate-500">
                <QrCode className="h-3 w-3 text-purple-600" />
                Thank you for choosing {pharmacyName}
              </p>
            </div>
          </div>
        </div>

        {/* Bottom Actions (Hidden on Print) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50 px-4 py-3 print:hidden dark:border-slate-800 dark:bg-slate-950/70">
          <div>{actionSlot}</div>
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button type="button" size="sm" className="gap-1.5" onClick={() => window.print()}>
              <Printer className="h-3.5 w-3.5" />
              Print {paperSize === 'A4' ? 'Invoice' : `${paperSize} Receipt`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
