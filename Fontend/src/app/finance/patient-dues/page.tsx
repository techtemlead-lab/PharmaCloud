'use client';

import {
  ArrowLeft,
  CheckCircle2,
  CreditCard,
  Download,
  Printer,
  RefreshCw,
  ShoppingCart,
  Users,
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
  useGetPatientDueLedgerQuery,
  useGetTenantsQuery,
  useSettlePatientDueMutation,
} from '@/store/api/pharmacyApi';
import type { PatientDueInvoice, SalesPaymentMethod } from '@/types/schema';

export default function PatientDueLedgerPage() {
  const auth = useAppSelector((state) => state.auth);
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const isSuperAdmin = getVerifiedPortalRole(auth) === 'SUPER_ADMIN';

  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [settlingInvoice, setSettlingInvoice] = useState<PatientDueInvoice | null>(null);

  const effectiveTenant = isSuperAdmin ? selectedTenant || undefined : activeTenantId;

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const { data, isLoading, isFetching, refetch } = useGetPatientDueLedgerQuery({
    tenantId: effectiveTenant,
    branchId: isSuperAdmin ? undefined : activeBranchId || undefined,
    patientId: selectedPatientId || undefined,
  });

  const [settleDue, { isLoading: isSettling }] = useSettlePatientDueMutation();
  const [settleForm, setSettleForm] = useState({
    amount: '',
    payment_method: 'CASH' as SalesPaymentMethod,
    payment_date: new Date().toISOString().slice(0, 10),
    reference_no: '',
    notes: '',
  });

  const patients = data?.patients ?? [];
  const openInvoices = data?.open_invoices ?? [];
  const recentPayments = data?.recent_payments ?? [];

  const handleOpenSettle = (inv: PatientDueInvoice) => {
    setSettlingInvoice(inv);
    setSettleForm({
      amount: inv.due_amount,
      payment_method: 'CASH',
      payment_date: new Date().toISOString().slice(0, 10),
      reference_no: '',
      notes: '',
    });
  };

  const handleSettle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settlingInvoice) return;
    const amt = Number(settleForm.amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter a positive Baki collection amount.');
      return;
    }
    try {
      const res = await settleDue({
        sale_order: settlingInvoice.sale_order_id,
        amount: amt,
        payment_method: settleForm.payment_method,
        payment_date: settleForm.payment_date,
        reference_no: settleForm.reference_no.trim(),
        notes: settleForm.notes.trim(),
      }).unwrap();
      toast.success(
        `Collected ${formatCurrency(amt)} for ${res.invoice_no}. Remaining due: ${formatCurrency(res.due_amount)}`
      );
      setSettlingInvoice(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to collect Baki payment.');
    }
  };

  const handleExport = () => {
    downloadExcelCsv(
      'patient-baki-due-ledger.csv',
      ['Invoice No', 'Patient Name', 'Phone', 'Branch', 'Net Total', 'Paid So Far', 'Due Balance', 'Status'],
      openInvoices.map((inv) => [
        inv.invoice_no,
        inv.patient_name,
        inv.patient_phone,
        inv.branch_name,
        inv.net_total,
        inv.paid_amount,
        inv.due_amount,
        inv.payment_status,
      ])
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs print:hidden dark:border-slate-800 dark:bg-slate-900 lg:flex-row lg:items-center">
        <div>
          <Link href="/finance" className="text-xs font-semibold text-purple-600 hover:underline">
            <span className="inline-flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> Finance &amp; P&amp;L
            </span>
          </Link>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight">
            Patient Due / Credit Account (Baki Ledger)
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track partial POS credit invoices and collect outstanding patient Baki balances
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/pos">
            <Button variant="outline" size="sm">
              <ShoppingCart className="h-3.5 w-3.5" />
              POS Terminal
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print Statement
          </Button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <AceternitySpotlightCard className="border-t-2 border-t-sky-500">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-semibold uppercase">Total Baki Receivable</CardDescription>
            <CardTitle className="font-display text-2xl font-bold text-sky-600 tabular-nums dark:text-sky-400">
              {isLoading ? '—' : formatCurrency(data?.total_due || '0')}
            </CardTitle>
          </CardHeader>
        </AceternitySpotlightCard>
        <AceternitySpotlightCard className="border-t-2 border-t-purple-500">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-semibold uppercase">Customers with Due</CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {isLoading ? '—' : data?.patients_with_due_count ?? 0}
            </CardTitle>
          </CardHeader>
        </AceternitySpotlightCard>
        <AceternitySpotlightCard className="border-t-2 border-t-amber-500">
          <CardHeader className="pb-2">
            <CardDescription className="text-xs font-semibold uppercase">Open Partial Invoices</CardDescription>
            <CardTitle className="font-display text-2xl font-bold tabular-nums">
              {isLoading ? '—' : data?.open_invoices_count ?? 0}
            </CardTitle>
          </CardHeader>
        </AceternitySpotlightCard>
      </div>

      {isSuperAdmin && tenants.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3.5 print:hidden dark:border-slate-800 dark:bg-slate-900">
          <select
            value={selectedTenant}
            onChange={(e) => {
              setSelectedTenant(e.target.value);
              setSelectedPatientId('');
            }}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="">All Pharmacies</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.pharmacy_name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Customer Summary + Open Invoices */}
      <div className="grid gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-4">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Users className="h-4 w-4 text-sky-600" />
                Customer Baki Summary
              </CardTitle>
              <CardDescription>Click a patient to filter invoices</CardDescription>
            </div>
            {selectedPatientId && (
              <Button size="sm" variant="ghost" onClick={() => setSelectedPatientId('')} className="h-7 text-xs">
                All
              </Button>
            )}
          </CardHeader>
          <CardContent className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
            {patients.map((p) => (
              <button
                key={p.patient_id}
                type="button"
                onClick={() => setSelectedPatientId(p.patient_id === selectedPatientId ? '' : p.patient_id)}
                className={`flex w-full cursor-pointer items-center justify-between py-2.5 text-left transition ${
                  selectedPatientId === p.patient_id ? 'rounded-lg bg-sky-50/70 px-2 dark:bg-sky-950/30' : ''
                }`}
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-slate-100">{p.full_name}</p>
                  <p className="text-[11px] text-slate-400">
                    {p.phone} · {p.open_invoices_count} due invoice(s)
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-bold text-sky-600 dark:text-sky-400">
                    {formatCurrency(p.total_due)}
                  </p>
                  <p className="text-[10px] text-slate-400">Paid {formatCurrency(p.total_paid)}</p>
                </div>
              </button>
            ))}
            {patients.length === 0 && (
              <p className="py-8 text-center text-slate-500">All customer accounts are settled!</p>
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-8">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Open Credit / Partial POS Invoices</CardTitle>
            <CardDescription>Collect partial or full Baki settlements</CardDescription>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                  <th className="py-2 pr-3">Invoice</th>
                  <th className="px-3 py-2">Patient / Customer</th>
                  <th className="px-3 py-2 text-right">Net Total</th>
                  <th className="px-3 py-2 text-right">Paid</th>
                  <th className="px-3 py-2 text-right">Baki Due</th>
                  <th className="py-2 pl-3 text-right print:hidden">Collect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {openInvoices.map((inv) => (
                  <tr key={inv.sale_order_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <p className="font-mono font-semibold">{inv.invoice_no}</p>
                      <p className="text-[10px] text-slate-400">{formatDate(inv.created_at)}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold">{inv.patient_name}</p>
                      <p className="text-[10px] text-slate-400">{inv.patient_phone}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(inv.net_total)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-emerald-600">
                      {formatCurrency(inv.paid_amount)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold text-sky-600 dark:text-sky-400">
                      {formatCurrency(inv.due_amount)}
                    </td>
                    <td className="py-2.5 pl-3 text-right print:hidden">
                      <Button size="sm" onClick={() => handleOpenSettle(inv)} className="h-7 text-xs">
                        <CreditCard className="h-3 w-3" />
                        Collect
                      </Button>
                    </td>
                  </tr>
                ))}
                {openInvoices.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      No open Baki invoices. Create a partial sale in POS Billing with a customer selected to track Baki.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Recent Baki Collections */}
      <AceternitySpotlightCard>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Recent Baki Collections
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Date</th>
                <th className="px-3 py-2">Invoice</th>
                <th className="px-3 py-2">Customer</th>
                <th className="px-3 py-2">Method</th>
                <th className="px-3 py-2">Received By</th>
                <th className="py-2 pl-3 text-right">Collected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {recentPayments.map((pay) => (
                <tr key={pay.id}>
                  <td className="py-2 pr-3 font-mono">{formatDate(pay.payment_date)}</td>
                  <td className="px-3 py-2 font-mono font-semibold">{pay.invoice_no}</td>
                  <td className="px-3 py-2 font-semibold">{pay.patient_name}</td>
                  <td className="px-3 py-2">
                    <Badge variant="outline">{pay.payment_method}</Badge>
                  </td>
                  <td className="px-3 py-2 text-slate-500">{pay.received_by_name || 'Counter Staff'}</td>
                  <td className="py-2 pl-3 text-right font-mono font-bold text-emerald-600">
                    +{formatCurrency(pay.amount)}
                  </td>
                </tr>
              ))}
              {recentPayments.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    No Baki collection receipts recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </AceternitySpotlightCard>

      {/* Collect Baki Modal */}
      {settlingInvoice && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setSettlingInvoice(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div>
                <h2 className="font-display text-lg font-bold">Collect Baki Payment</h2>
                <p className="text-xs text-slate-500">
                  {settlingInvoice.patient_name} · {settlingInvoice.invoice_no} (Due:{' '}
                  {formatCurrency(settlingInvoice.due_amount)})
                </p>
              </div>
              <button type="button" onClick={() => setSettlingInvoice(null)} className="cursor-pointer p-1 text-slate-400">
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSettle} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Amount Received (BDT) *</Label>
                  <Input
                    type="number"
                    min="0.01"
                    max={settlingInvoice.due_amount}
                    step="0.01"
                    required
                    value={settleForm.amount}
                    onChange={(e) => setSettleForm((p) => ({ ...p, amount: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Date *</Label>
                  <Input
                    type="date"
                    required
                    value={settleForm.payment_date}
                    onChange={(e) => setSettleForm((p) => ({ ...p, payment_date: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Payment Method</Label>
                  <select
                    value={settleForm.payment_method}
                    onChange={(e) =>
                      setSettleForm((p) => ({
                        ...p,
                        payment_method: e.target.value as SalesPaymentMethod,
                      }))
                    }
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="CASH">Cash Drawer</option>
                    <option value="MOBILE_BANKING">bKash / Nagad</option>
                    <option value="CARD">Card</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Reference No</Label>
                  <Input
                    value={settleForm.reference_no}
                    onChange={(e) => setSettleForm((p) => ({ ...p, reference_no: e.target.value }))}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Notes</Label>
                <Input
                  value={settleForm.notes}
                  onChange={(e) => setSettleForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Optional receipt note"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setSettlingInvoice(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isSettling}>
                  {isSettling ? 'Collecting...' : 'Confirm Settlement'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
