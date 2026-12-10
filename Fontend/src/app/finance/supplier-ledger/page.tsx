'use client';

import {
  ArrowLeft,
  CreditCard,
  Download,
  PackagePlus,
  Plus,
  RefreshCw,
  Truck,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import { AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { downloadExcelCsv } from '@/lib/exportCsv';
import { getVerifiedPortalRole } from '@/lib/rbac';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateSupplierInvoiceMutation,
  useGetBranchesQuery,
  useGetSupplierLedgerQuery,
  useGetSuppliersQuery,
  useGetTenantsQuery,
  useRecordSupplierPaymentMutation,
} from '@/store/api/pharmacyApi';
import type { SupplierInvoice, SupplierPayment } from '@/types/schema';

export default function SupplierLedgerPage() {
  const auth = useAppSelector((state) => state.auth);
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const isSuperAdmin = getVerifiedPortalRole(auth) === 'SUPER_ADMIN';

  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [supplierFilter, setSupplierFilter] = useState<string>('');
  const [showBillModal, setShowBillModal] = useState(false);
  const [payingInvoice, setPayingInvoice] = useState<SupplierInvoice | null>(null);

  const effectiveTenant = isSuperAdmin ? selectedTenant || undefined : activeTenantId;

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const { data: branches = [] } = useGetBranchesQuery(effectiveTenant);
  const { data: suppliers = [] } = useGetSuppliersQuery(effectiveTenant);
  const { data, isLoading, isFetching, refetch } = useGetSupplierLedgerQuery({
    tenantId: effectiveTenant,
    branchId: isSuperAdmin ? undefined : activeBranchId || undefined,
    supplierId: supplierFilter || undefined,
    status: statusFilter,
  });

  const [createInvoice, { isLoading: isCreatingBill }] = useCreateSupplierInvoiceMutation();
  const [recordPayment, { isLoading: isRecordingPay }] = useRecordSupplierPaymentMutation();

  const [billForm, setBillForm] = useState(() => {
    const today = new Date();
    const due = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
    return {
      tenant: effectiveTenant || '',
      branch: activeBranchId || '',
      supplier: '',
      invoice_no: '',
      invoice_date: today.toISOString().slice(0, 10),
      due_date: due.toISOString().slice(0, 10),
      total_amount: '',
      paid_amount: '0',
      notes: '',
    };
  });

  const [payForm, setPayForm] = useState({
    amount: '',
    payment_method: 'BANK_TRANSFER' as SupplierPayment['payment_method'],
    payment_date: new Date().toISOString().slice(0, 10),
    reference_no: '',
    notes: '',
  });

  const aging = data?.aging_summary;
  const invoices = data?.results ?? [];
  const supplierSummary = data?.supplier_summary ?? [];

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTenant = isSuperAdmin
      ? billForm.tenant || effectiveTenant || tenants[0]?.id
      : activeTenantId;
    if (!targetTenant || !billForm.supplier) {
      toast.error('Please select both pharmacy and supplier.');
      return;
    }
    const totalAmt = Number(billForm.total_amount);
    const paidAmt = Number(billForm.paid_amount || '0');
    if (!Number.isFinite(totalAmt) || totalAmt <= 0) {
      toast.error('Enter a valid total payable amount.');
      return;
    }
    try {
      await createInvoice({
        tenant: targetTenant,
        branch: billForm.branch || null,
        supplier: billForm.supplier,
        invoice_no: billForm.invoice_no.trim() || undefined,
        invoice_date: billForm.invoice_date,
        due_date: billForm.due_date,
        total_amount: totalAmt,
        paid_amount: Number.isFinite(paidAmt) ? paidAmt : 0,
        notes: billForm.notes.trim(),
      }).unwrap();
      toast.success('Supplier payable invoice recorded.');
      setShowBillModal(false);
      setBillForm((p) => ({ ...p, invoice_no: '', total_amount: '', paid_amount: '0', notes: '' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create supplier invoice.');
    }
  };

  const handleOpenPayModal = (inv: SupplierInvoice) => {
    setPayingInvoice(inv);
    setPayForm({
      amount: inv.due_amount,
      payment_method: 'BANK_TRANSFER',
      payment_date: new Date().toISOString().slice(0, 10),
      reference_no: '',
      notes: '',
    });
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    const amt = Number(payForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a positive payment amount.');
      return;
    }
    try {
      await recordPayment({
        supplier_invoice: payingInvoice.id,
        amount: amt,
        payment_method: payForm.payment_method,
        payment_date: payForm.payment_date,
        reference_no: payForm.reference_no.trim(),
        notes: payForm.notes.trim(),
      }).unwrap();
      toast.success(`Recorded ${formatCurrency(amt)} payment for ${payingInvoice.invoice_no}`);
      setPayingInvoice(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to record supplier payment.');
    }
  };

  const handleExport = () => {
    downloadExcelCsv(
      'supplier-ledger-aging.csv',
      ['Invoice No', 'Supplier', 'Invoice Date', 'Due Date', 'Total', 'Paid', 'Due', 'Status', 'Aging Bucket'],
      invoices.map((inv) => [
        inv.invoice_no,
        inv.supplier_name || '',
        inv.invoice_date,
        inv.due_date,
        inv.total_amount,
        inv.paid_amount,
        inv.due_amount,
        inv.status,
        inv.aging_bucket,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
        <div>
          <Link href="/finance" className="text-xs font-semibold text-purple-600 hover:underline">
            <span className="inline-flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> Finance &amp; P&amp;L
            </span>
          </Link>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight">
            Supplier Ledger, Due &amp; Aging Report
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track unpaid purchase invoices, partial supplier disbursements &amp; 30/60/90+ day payables aging
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/pos/purchases">
            <Button variant="outline" size="sm">
              <PackagePlus className="h-3.5 w-3.5" />
              Purchase &amp; Stock-In
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => setShowBillModal(true)}>
            <Plus className="h-4 w-4" />
            Add Supplier Bill
          </Button>
        </div>
      </div>

      {/* Aging Summary KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <AceternitySpotlightCard className="border-t-2 border-t-amber-500">
          <CardHeader className="p-4 pb-1">
            <CardDescription className="text-[11px] font-semibold uppercase">Total Payable Due</CardDescription>
            <CardTitle className="font-display text-xl font-bold text-amber-600 tabular-nums dark:text-amber-400">
              {isLoading ? '—' : formatCurrency(aging?.total_payable || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-4 pt-0 text-[11px] text-slate-500">
            Paid: {formatCurrency(aging?.total_paid || '0')}
          </CardContent>
        </AceternitySpotlightCard>

        {[
          { label: '0–30 Days (Current)', val: aging?.current_0_30, tone: 'border-t-emerald-500' },
          { label: '31–60 Days Overdue', val: aging?.days_31_60, tone: 'border-t-sky-500' },
          { label: '61–90 Days Overdue', val: aging?.days_61_90, tone: 'border-t-orange-500' },
          { label: '90+ Days Critical', val: aging?.days_90_plus, tone: 'border-t-rose-600' },
        ].map((bucket) => (
          <AceternitySpotlightCard key={bucket.label} className={`border-t-2 ${bucket.tone}`}>
            <CardHeader className="p-4 pb-1">
              <CardDescription className="text-[11px] font-semibold uppercase">
                {bucket.label}
              </CardDescription>
              <CardTitle className="font-display text-lg font-bold tabular-nums">
                {isLoading ? '—' : formatCurrency(bucket.val || '0')}
              </CardTitle>
            </CardHeader>
          </AceternitySpotlightCard>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
        {['ALL', 'UNPAID', 'PARTIAL', 'PAID'].map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              statusFilter === st
                ? 'bg-purple-600 text-white'
                : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
            }`}
          >
            {st}
          </button>
        ))}

        <select
          value={supplierFilter}
          onChange={(e) => setSupplierFilter(e.target.value)}
          className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
        >
          <option value="">All Suppliers</option>
          {suppliers.map((s) => (
            <option key={s.id} value={s.id}>
              {s.company_name}
            </option>
          ))}
        </select>

        {isSuperAdmin && tenants.length > 0 && (
          <select
            value={selectedTenant}
            onChange={(e) => setSelectedTenant(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Pharmacies</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.pharmacy_name}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Supplier Summary + Invoices */}
      <div className="grid gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-4">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Truck className="h-4 w-4 text-purple-600" />
              Supplier Balances
            </CardTitle>
            <CardDescription>Total payable grouped by distributor</CardDescription>
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
            {supplierSummary.map((s) => (
              <div key={s.supplier_id} className="flex items-center justify-between py-2.5">
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{s.company_name}</p>
                  <p className="text-[11px] text-slate-400">
                    {s.invoice_count} bill(s) · {s.phone}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-amber-600 dark:text-amber-400">
                    {formatCurrency(s.total_due)}
                  </p>
                  <p className="text-[10px] text-slate-400">of {formatCurrency(s.total_invoiced)}</p>
                </div>
              </div>
            ))}
            {supplierSummary.length === 0 && (
              <p className="py-8 text-center text-slate-500">No supplier invoices yet.</p>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-8">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Purchase Payable Invoices</CardTitle>
            <CardDescription>Record partial or full payments to suppliers</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">Invoice</th>
                  <th className="px-3 py-2">Supplier</th>
                  <th className="px-3 py-2">Due Date / Aging</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">Paid</th>
                  <th className="px-3 py-2 text-right">Balance Due</th>
                  <th className="py-2 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <p className="font-mono font-semibold">{inv.invoice_no}</p>
                      <p className="text-[10px] text-slate-400">{formatDate(inv.invoice_date)}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold">{inv.supplier_name}</p>
                      <p className="text-[10px] text-slate-400">{inv.branch_name}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p>{formatDate(inv.due_date)}</p>
                      <Badge
                        variant={
                          inv.aging_bucket === 'PAID'
                            ? 'success'
                            : inv.aging_bucket === '90+' || inv.aging_bucket === '61-90'
                            ? 'danger'
                            : 'warning'
                        }
                        className="mt-0.5 text-[10px]"
                      >
                        {inv.aging_bucket === 'PAID' ? 'PAID' : `${inv.aging_bucket}d (${inv.days_overdue}d)`}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(inv.total_amount)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-600">
                      {formatCurrency(inv.paid_amount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-amber-600 dark:text-amber-400">
                      {formatCurrency(inv.due_amount)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {Number(inv.due_amount) > 0 ? (
                        <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => handleOpenPayModal(inv)}>
                          <CreditCard className="h-3 w-3" />
                          Pay
                        </Button>
                      ) : (
                        <Badge variant="success">Settled</Badge>
                      )}
                    </td>
                  </tr>
                ))}
                {invoices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      No matching supplier bills found. Click &ldquo;Add Supplier Bill&rdquo; to log a supplier payable.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Add Supplier Bill Modal */}
      {showBillModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowBillModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold">Record Supplier Payable Bill</h2>
              <button type="button" onClick={() => setShowBillModal(false)} className="cursor-pointer p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateBill} className="mt-4 space-y-3.5">
              {isSuperAdmin && tenants.length > 0 && (
                <div className="space-y-1">
                  <Label>Pharmacy Tenant</Label>
                  <select
                    value={billForm.tenant || effectiveTenant || ''}
                    onChange={(e) => setBillForm((p) => ({ ...p, tenant: e.target.value }))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Select pharmacy...</option>
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.pharmacy_name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Supplier *</Label>
                  <select
                    required
                    value={billForm.supplier}
                    onChange={(e) => setBillForm((p) => ({ ...p, supplier: e.target.value }))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Choose supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.company_name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Branch</Label>
                  <select
                    value={billForm.branch}
                    onChange={(e) => setBillForm((p) => ({ ...p, branch: e.target.value }))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">Main Branch</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Invoice No</Label>
                  <Input
                    value={billForm.invoice_no}
                    onChange={(e) => setBillForm((p) => ({ ...p, invoice_no: e.target.value }))}
                    placeholder="Auto if blank"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Invoice Date *</Label>
                  <Input
                    type="date"
                    required
                    value={billForm.invoice_date}
                    onChange={(e) => setBillForm((p) => ({ ...p, invoice_date: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Due Date *</Label>
                  <Input
                    type="date"
                    required
                    value={billForm.due_date}
                    onChange={(e) => setBillForm((p) => ({ ...p, due_date: e.target.value }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Total Bill Amount (BDT) *</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={billForm.total_amount}
                    onChange={(e) => setBillForm((p) => ({ ...p, total_amount: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Paid Now (Optional)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={billForm.paid_amount}
                    onChange={(e) => setBillForm((p) => ({ ...p, paid_amount: e.target.value }))}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Notes</Label>
                <Input
                  value={billForm.notes}
                  onChange={(e) => setBillForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Purchase batch / credit terms"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setShowBillModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreatingBill}>
                  {isCreatingBill ? 'Saving...' : 'Save Payable Bill'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Record Supplier Payment Modal */}
      {payingInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setPayingInvoice(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-bold">Pay Supplier Invoice</h2>
                <p className="text-xs text-slate-500">
                  {payingInvoice.invoice_no} · {payingInvoice.supplier_name} (Due:{' '}
                  {formatCurrency(payingInvoice.due_amount)})
                </p>
              </div>
              <button type="button" onClick={() => setPayingInvoice(null)} className="cursor-pointer p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleRecordPayment} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Payment Amount (BDT) *</Label>
                  <Input
                    type="number"
                    min="0.01"
                    max={payingInvoice.due_amount}
                    step="0.01"
                    required
                    value={payForm.amount}
                    onChange={(e) => setPayForm((p) => ({ ...p, amount: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Payment Date *</Label>
                  <Input
                    type="date"
                    required
                    value={payForm.payment_date}
                    onChange={(e) => setPayForm((p) => ({ ...p, payment_date: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Method</Label>
                  <select
                    value={payForm.payment_method}
                    onChange={(e) =>
                      setPayForm((p) => ({
                        ...p,
                        payment_method: e.target.value as SupplierPayment['payment_method'],
                      }))
                    }
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="CASH">Cash</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="CARD">Card</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Reference / Cheque No</Label>
                  <Input
                    value={payForm.reference_no}
                    onChange={(e) => setPayForm((p) => ({ ...p, reference_no: e.target.value }))}
                    placeholder="TXN / Cheque ID"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Notes</Label>
                <Input
                  value={payForm.notes}
                  onChange={(e) => setPayForm((p) => ({ ...p, notes: e.target.value }))}
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setPayingInvoice(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isRecordingPay}>
                  {isRecordingPay ? 'Recording...' : 'Confirm Payment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
