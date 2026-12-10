'use client';

import {
  ArrowLeft,
  Download,
  Plus,
  Receipt,
  RefreshCw,
  Trash2,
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
  useCreateOperatingExpenseMutation,
  useDeleteOperatingExpenseMutation,
  useGetBranchesQuery,
  useGetOperatingExpensesQuery,
  useGetTenantsQuery,
} from '@/store/api/pharmacyApi';
import type { FinancePeriodKey, OperatingExpense, OperatingExpenseCategory } from '@/types/schema';

const EXPENSE_CATEGORIES: Array<{ value: OperatingExpenseCategory; label: string }> = [
  { value: 'RENT', label: 'Rent & Lease' },
  { value: 'UTILITIES', label: 'Utilities (Electricity/Water/Internet)' },
  { value: 'SALARIES', label: 'Staff Salaries & Wages' },
  { value: 'SUPPLIES', label: 'Packaging & Store Supplies' },
  { value: 'MAINTENANCE', label: 'Repairs & Maintenance' },
  { value: 'MARKETING', label: 'Marketing & Promotions' },
  { value: 'TRANSPORT', label: 'Courier & Transport' },
  { value: 'OTHER', label: 'Miscellaneous' },
];

export default function FinanceExpensesPage() {
  const auth = useAppSelector((state) => state.auth);
  const { activeTenantId, activeBranchId } = useAppSelector((state) => state.workspace);
  const isSuperAdmin = getVerifiedPortalRole(auth) === 'SUPER_ADMIN';

  const [period, setPeriod] = useState<FinancePeriodKey>('month');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [selectedTenant, setSelectedTenant] = useState<string>('');
  const [showAddModal, setShowAddModal] = useState(false);

  const effectiveTenant = isSuperAdmin ? selectedTenant || undefined : activeTenantId;

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const { data: branches = [] } = useGetBranchesQuery(effectiveTenant);
  const { data, isLoading, isFetching, refetch } = useGetOperatingExpensesQuery({
    tenantId: effectiveTenant,
    branchId: isSuperAdmin ? undefined : activeBranchId || undefined,
    category: categoryFilter,
    period,
  });

  const [createExpense, { isLoading: isCreating }] = useCreateOperatingExpenseMutation();
  const [deleteExpense] = useDeleteOperatingExpenseMutation();

  const [formState, setFormState] = useState({
    tenant: effectiveTenant || '',
    branch: activeBranchId || '',
    category: 'RENT' as OperatingExpenseCategory,
    title: '',
    amount: '',
    expense_date: new Date().toISOString().slice(0, 10),
    payment_method: 'CASH' as OperatingExpense['payment_method'],
    reference_no: '',
    notes: '',
  });

  const expenses = data?.results ?? [];
  const byCategory = data?.by_category ?? [];

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTenant = isSuperAdmin ? formState.tenant || effectiveTenant || tenants[0]?.id : activeTenantId;
    if (!targetTenant) {
      toast.error('Please select a pharmacy workspace first.');
      return;
    }
    const amt = Number(formState.amount);
    if (!formState.title.trim() || !Number.isFinite(amt) || amt <= 0) {
      toast.error('Enter an expense title and a positive amount.');
      return;
    }
    try {
      await createExpense({
        tenant: targetTenant,
        branch: formState.branch || null,
        category: formState.category,
        title: formState.title.trim(),
        amount: amt,
        expense_date: formState.expense_date,
        payment_method: formState.payment_method,
        reference_no: formState.reference_no.trim(),
        notes: formState.notes.trim(),
      }).unwrap();
      toast.success('Operating expense recorded.');
      setShowAddModal(false);
      setFormState((prev) => ({ ...prev, title: '', amount: '', reference_no: '', notes: '' }));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save expense.');
    }
  };

  const handleDelete = async (exp: OperatingExpense) => {
    try {
      await deleteExpense(exp.id).unwrap();
      toast.success(`Removed "${exp.title}"`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete expense.');
    }
  };

  const handleExport = () => {
    downloadExcelCsv(
      `operating-expenses-${period}.csv`,
      ['Date', 'Category', 'Title', 'Branch', 'Method', 'Amount', 'Ref', 'Recorded By', 'Notes'],
      expenses.map((e) => [
        e.expense_date,
        e.category_label || e.category,
        e.title,
        e.branch_name || 'Main',
        e.payment_method,
        e.amount,
        e.reference_no,
        e.recorded_by_name || '',
        e.notes,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2">
            <Link href="/finance" className="text-xs font-semibold text-purple-600 hover:underline">
              <span className="inline-flex items-center gap-1">
                <ArrowLeft className="h-3.5 w-3.5" /> Finance &amp; P&amp;L
              </span>
            </Link>
          </div>
          <h1 className="font-display mt-1 text-2xl font-bold tracking-tight">
            Operating Expense Tracker
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Track branch rent, electricity/internet utilities, staff salaries, courier &amp; miscellaneous costs
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            Excel CSV
          </Button>
          <Button size="sm" onClick={() => setShowAddModal(true)}>
            <Plus className="h-4 w-4" />
            Record Expense
          </Button>
        </div>
      </div>

      {/* Filters & Total Banner */}
      <div className="grid gap-4 lg:grid-cols-4">
        <AceternitySpotlightCard className="border-t-2 border-t-rose-500">
          <CardHeader className="pb-1">
            <CardDescription className="text-xs font-semibold uppercase tracking-wider">
              Total Period Expenses
            </CardDescription>
            <CardTitle className="font-display text-2xl font-bold text-rose-600 tabular-nums dark:text-rose-400">
              {isLoading ? '—' : formatCurrency(data?.total_amount || '0')}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {data?.count ?? 0} expense entries
          </CardContent>
        </AceternitySpotlightCard>

        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 lg:col-span-3">
          {(['day', 'week', 'month', 'year'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPeriod(p)}
              className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold capitalize transition ${
                period === p
                  ? 'bg-purple-600 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
              }`}
            >
              {p === 'day' ? 'Today' : `This ${p}`}
            </button>
          ))}

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-xl border border-slate-200 bg-slate-50 px-3 text-xs font-semibold dark:border-slate-700 dark:bg-slate-950"
          >
            <option value="ALL">All Expense Categories</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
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
      </div>

      {/* Category Chips */}
      {byCategory.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {byCategory.map((c) => (
            <div
              key={c.category}
              className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3 py-2 text-xs shadow-2xs dark:border-slate-800 dark:bg-slate-900"
            >
              <span className="font-semibold">{c.label}</span>
              <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                {formatCurrency(c.total)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Expenses Ledger Table */}
      <AceternitySpotlightCard>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Receipt className="h-4 w-4 text-rose-500" />
            Expense Entries
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800">
                <th className="py-2 pr-3">Date</th>
                <th className="px-3 py-2">Category</th>
                <th className="px-3 py-2">Title &amp; Notes</th>
                <th className="px-3 py-2">Branch / Tenant</th>
                <th className="px-3 py-2">Payment</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="py-2 pl-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {expenses.map((exp) => (
                <tr key={exp.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 pr-3 font-mono">{formatDate(exp.expense_date)}</td>
                  <td className="px-3 py-2.5">
                    <Badge variant="outline">{exp.category_label || exp.category}</Badge>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-slate-900 dark:text-slate-100">{exp.title}</p>
                    {exp.notes && <p className="text-[11px] text-slate-400">{exp.notes}</p>}
                  </td>
                  <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300">
                    {exp.branch_name || 'Main'}
                    {isSuperAdmin && exp.tenant_name ? ` · ${exp.tenant_name}` : ''}
                  </td>
                  <td className="px-3 py-2.5">
                    <span>{exp.payment_method.replace(/_/g, ' ')}</span>
                    {exp.reference_no && (
                      <p className="font-mono text-[10px] text-slate-400">#{exp.reference_no}</p>
                    )}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                    {formatCurrency(exp.amount)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="h-7 w-7 text-rose-500 hover:bg-rose-50"
                      onClick={() => handleDelete(exp)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              ))}
              {expenses.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No operating expenses recorded for this period. Click &ldquo;Record Expense&rdquo; to add rent, salaries, or utilities.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </CardContent>
      </AceternitySpotlightCard>

      {/* Add Expense Modal */}
      {showAddModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          onClick={() => setShowAddModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h2 className="font-display text-lg font-bold">Record Operating Expense</h2>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="mt-4 space-y-3.5">
              {isSuperAdmin && tenants.length > 0 && (
                <div className="space-y-1">
                  <Label>Pharmacy Tenant</Label>
                  <select
                    value={formState.tenant || effectiveTenant || ''}
                    onChange={(e) => setFormState((p) => ({ ...p, tenant: e.target.value }))}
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
                  <Label>Category</Label>
                  <select
                    value={formState.category}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        category: e.target.value as OperatingExpenseCategory,
                      }))
                    }
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Branch</Label>
                  <select
                    value={formState.branch}
                    onChange={(e) => setFormState((p) => ({ ...p, branch: e.target.value }))}
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="">All / Head Office</option>
                    {branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.branch_name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <Label>Expense Title *</Label>
                <Input
                  required
                  value={formState.title}
                  onChange={(e) => setFormState((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g., December Branch Rent / DESCO Electricity Bill"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label>Amount (BDT) *</Label>
                  <Input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={formState.amount}
                    onChange={(e) => setFormState((p) => ({ ...p, amount: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Date *</Label>
                  <Input
                    type="date"
                    required
                    value={formState.expense_date}
                    onChange={(e) => setFormState((p) => ({ ...p, expense_date: e.target.value }))}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Method</Label>
                  <select
                    value={formState.payment_method}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        payment_method: e.target.value as OperatingExpense['payment_method'],
                      }))
                    }
                    className="flex h-10 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="CASH">Cash Drawer</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="MOBILE_BANKING">Mobile Banking</option>
                    <option value="CARD">Card</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>Voucher / Reference No</Label>
                  <Input
                    value={formState.reference_no}
                    onChange={(e) => setFormState((p) => ({ ...p, reference_no: e.target.value }))}
                    placeholder="Optional voucher ID"
                  />
                </div>
                <div className="space-y-1">
                  <Label>Notes</Label>
                  <Input
                    value={formState.notes}
                    onChange={(e) => setFormState((p) => ({ ...p, notes: e.target.value }))}
                    placeholder="Optional remark"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3">
                <Button type="button" variant="outline" onClick={() => setShowAddModal(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={isCreating}>
                  {isCreating ? 'Saving...' : 'Save Expense'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
