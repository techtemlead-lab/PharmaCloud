'use client';

import {
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Download,
  Printer,
  RefreshCw,
  Wallet,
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
  useCreateCashierShiftCloseMutation,
  useGetBranchesQuery,
  useGetCashierShiftsQuery,
  useGetTenantsQuery,
} from '@/store/api/pharmacyApi';

export default function CashierShiftClosingPage() {
  const auth = useAppSelector((state) => state.auth);
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const isSuperAdmin = getVerifiedPortalRole(auth) === 'SUPER_ADMIN';

  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const effectiveTenant = isSuperAdmin ? selectedTenant || undefined : activeTenantId;

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const { data: branches = [] } = useGetBranchesQuery(effectiveTenant);

  const [branchId, setBranchId] = useState<string>(activeBranchId || '');
  const activeBranchForShift = branchId || branches[0]?.id || '';
  const [shiftDate, setShiftDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [shiftLabel, setShiftLabel] = useState<string>('Evening Closing');
  const [openingCash, setOpeningCash] = useState<string>('');
  const [actualCash, setActualCash] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const { data, isFetching, refetch } = useGetCashierShiftsQuery(
    {
      tenantId: effectiveTenant,
      branchId: activeBranchForShift || undefined,
      shiftDate,
      preview: true,
    },
    { refetchOnMountOrArgChange: true }
  );

  const [closeShift, { isLoading: isClosing }] = useCreateCashierShiftCloseMutation();

  const preview = data?.preview;
  const shifts = data?.results ?? [];

  const resolvedOpeningCashStr = openingCash !== '' ? openingCash : preview?.suggested_opening_cash || '0.00';
  const openingNum = Number(resolvedOpeningCashStr || '0') || 0;
  const cashSalesNum = Number(preview?.cash_sales_total || '0') || 0;
  const bakiCashNum = Number(preview?.baki_collected_cash || '0') || 0;
  const refundsNum = Number(preview?.cash_refunds_total || '0') || 0;
  const expensesNum = Number(preview?.cash_expenses_total || '0') || 0;
  const expectedCash = Math.max(0, openingNum + cashSalesNum + bakiCashNum - refundsNum - expensesNum);
  const actualNum = actualCash === '' ? expectedCash : Number(actualCash || '0') || 0;
  const variance = actualNum - expectedCash;

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBranchForShift) {
      toast.error('Please select a pharmacy branch to close its cash drawer.');
      return;
    }
    const branchObj = branches.find((b) => b.id === activeBranchForShift);
    const targetTenant = effectiveTenant || branchObj?.tenant;
    try {
      await closeShift({
        tenant: targetTenant,
        branch: activeBranchForShift,
        shift_date: shiftDate,
        shift_label: shiftLabel.trim() || 'Main Shift',
        opening_cash: openingNum,
        actual_cash: actualNum,
        notes: notes.trim(),
      }).unwrap();
      toast.success('Cashier shift reconciled and Z-report saved.');
      setActualCash('');
      setNotes('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to close shift.');
    }
  };

  const handleExport = () => {
    downloadExcelCsv(
      'cashier-shift-closings.csv',
      [
        'Shift Date',
        'Branch',
        'Shift Label',
        'Opening Cash',
        'Cash Sales',
        'Card Sales',
        'Mobile Sales',
        'Baki Cash Collected',
        'Cash Refunds',
        'Cash Expenses',
        'Expected Cash',
        'Actual Counted',
        'Variance',
      ],
      shifts.map((s) => [
        s.shift_date,
        s.branch_name || '',
        s.shift_label,
        s.opening_cash,
        s.cash_sales_total,
        s.card_sales_total,
        s.mobile_sales_total,
        s.baki_collected_cash,
        s.cash_refunds_total,
        s.cash_expenses_total,
        s.expected_cash,
        s.actual_cash,
        s.variance,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs print:hidden dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
        <div>
          <Link href="/finance" className="text-xs font-semibold text-purple-600 hover:underline">
            <span className="inline-flex items-center gap-1">
              <ArrowLeft className="h-3.5 w-3.5" /> Finance &amp; P&amp;L
            </span>
          </Link>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight">
            Cashier Shift Closing &amp; Cash Drawer Reconciliation
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Reconcile cash drawer inflows (POS cash sales, Baki cash collected) vs refunds &amp; cash expenses
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" />
            Print Z-Report
          </Button>
        </div>
      </div>

      {/* Live Cash Drawer Reconciliation Form */}
      <div className="grid gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Calculator className="h-4 w-4 text-purple-600" />
              Live Drawer Calculation ({shiftDate})
            </CardTitle>
            <CardDescription>Auto-computed from POS invoices, Baki receipts &amp; cash expenses</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-slate-100 text-xs tabular-nums dark:divide-slate-800">
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">Opening Drawer Float</dt>
                <dd className="font-mono font-semibold">{formatCurrency(openingNum)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">
                  + Cash Sales ({preview?.orders_count ?? 0} total orders today)
                </dt>
                <dd className="font-mono font-semibold text-emerald-600">
                  +{formatCurrency(cashSalesNum)}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">+ Baki Dues Collected in Cash</dt>
                <dd className="font-mono font-semibold text-emerald-600">
                  +{formatCurrency(bakiCashNum)}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">− Cash Refunds Given</dt>
                <dd className="font-mono text-rose-600">-{formatCurrency(refundsNum)}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-slate-500">− Cash Operating Expenses</dt>
                <dd className="font-mono text-rose-600">-{formatCurrency(expensesNum)}</dd>
              </div>
              <div className="flex justify-between bg-purple-50/60 px-2 py-2.5 text-sm font-bold dark:bg-purple-950/30">
                <dt>Expected Cash in Drawer</dt>
                <dd className="font-mono text-purple-700 dark:text-purple-300">
                  {formatCurrency(expectedCash)}
                </dd>
              </div>
              <div className="flex justify-between py-2 text-[11px] text-slate-400">
                <dt>Non-Cash Today (Card / Mobile / Baki Due)</dt>
                <dd className="font-mono">
                  {formatCurrency(preview?.card_sales_total || '0')} /{' '}
                  {formatCurrency(preview?.mobile_sales_total || '0')} /{' '}
                  {formatCurrency(preview?.baki_due_total || '0')}
                </dd>
              </div>
            </dl>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="print:hidden lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Wallet className="h-4 w-4 text-emerald-600" />
              Close &amp; Lock Shift Register
            </CardTitle>
            <CardDescription>Verify physical cash count and save permanent Z-report audit</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCloseShift} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                {isSuperAdmin && tenants.length > 0 && (
                  <div className="space-y-1">
                    <Label>Pharmacy</Label>
                    <select
                      value={selectedTenant}
                      onChange={(e) => {
                        setSelectedTenant(e.target.value);
                        setBranchId('');
                      }}
                      className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="">All / Select...</option>
                      {tenants.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.pharmacy_name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-1">
                  <Label>Branch *</Label>
                  <select
                    value={activeBranchForShift}
                    onChange={(e) => setBranchId(e.target.value)}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <Label>Shift Date *</Label>
                  <Input type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} />
                </div>

                <div className="space-y-1">
                  <Label>Shift Label</Label>
                  <Input
                    value={shiftLabel}
                    onChange={(e) => setShiftLabel(e.target.value)}
                    placeholder="Morning / Evening Closing"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Opening Cash Float (BDT)</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={resolvedOpeningCashStr}
                    onChange={(e) => setOpeningCash(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Actual Counted Cash in Drawer (BDT) *</Label>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    placeholder={expectedCash.toFixed(2)}
                    value={actualCash}
                    onChange={(e) => setActualCash(e.target.value)}
                  />
                </div>
              </div>

              <div
                className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs ${
                  Math.abs(variance) < 0.01
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : variance > 0
                    ? 'border-sky-200 bg-sky-50/70 text-sky-800 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-300'
                    : 'border-rose-200 bg-rose-50/70 text-rose-800 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300'
                }`}
              >
                <span className="font-semibold">
                  Drawer Variance ({Math.abs(variance) < 0.01 ? 'Exact Match' : variance > 0 ? 'Cash Overage' : 'Cash Shortage'})
                </span>
                <span className="font-mono text-sm font-extrabold">
                  {variance >= 0 ? '+' : ''}
                  {formatCurrency(variance)}
                </span>
              </div>

              <div className="space-y-1">
                <Label>Closing Remarks</Label>
                <Input
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Note any till variance or bank deposit"
                />
              </div>

              <Button type="submit" disabled={isClosing} className="w-full">
                <CheckCircle2 className="h-4 w-4" />
                {isClosing ? 'Closing Shift...' : 'Submit & Lock Shift Closing'}
              </Button>
            </form>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Shift History Table */}
      <AceternitySpotlightCard>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Closed Shift Z-Report History</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[740px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Date &amp; Shift</th>
                <th className="px-3 py-2">Branch / Cashier</th>
                <th className="px-3 py-2 text-right">Cash Sales</th>
                <th className="px-3 py-2 text-right">Card / MFS</th>
                <th className="px-3 py-2 text-right">Expected Cash</th>
                <th className="px-3 py-2 text-right">Actual Counted</th>
                <th className="py-2 pl-3 text-right">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {shifts.map((s) => {
                const v = Number(s.variance || 0);
                return (
                  <tr key={s.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3">
                      <p className="font-mono font-semibold">{formatDate(s.shift_date)}</p>
                      <p className="text-[11px] text-slate-400">{s.shift_label}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold">{s.branch_name}</p>
                      <p className="text-[11px] text-slate-400">{s.closed_by_name || s.cashier_name || 'Cashier'}</p>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(s.cash_sales_total)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-500">
                      {formatCurrency(Number(s.card_sales_total) + Number(s.mobile_sales_total))}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(s.expected_cash)}</td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">{formatCurrency(s.actual_cash)}</td>
                    <td className="py-2.5 pl-3 text-right">
                      <Badge variant={Math.abs(v) < 0.01 ? 'success' : v > 0 ? 'info' : 'danger'}>
                        {v >= 0 ? '+' : ''}
                        {formatCurrency(v)}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
              {shifts.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No closed shift Z-reports recorded yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </AceternitySpotlightCard>
    </div>
  );
}
