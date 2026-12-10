'use client';

import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronRight,
  CreditCard,
  ExternalLink,
  GitBranch,
  HeartPulse,
  Layers,
  Mail,
  MapPin,
  Package,
  Phone,
  Pill,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Stethoscope,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { getTenantStorefrontUrl } from '@/lib/subdomain';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useGetSuperAdminTenantDetailQuery } from '@/store/api/pharmacyApi';
import type {
  SuperAdminTenantDoctor,
  SuperAdminTenantMedicine,
  SuperAdminTenantPatient,
  SuperAdminTenantStaffMember,
} from '@/types/schema';

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getQuotaBarColor(ratio: number): string {
  if (ratio >= 1) return 'bg-rose-400';
  if (ratio >= 0.8) return 'bg-amber-400';
  return 'bg-teal-400';
}

export default function TenantMonitoringDetailPage() {
  const params = useParams<{ tenantId: string }>();
  const tenantId = params?.tenantId || '';

  const [stockFilter, setStockFilter] = useState<
    'ALL' | 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' | 'RX_ONLY'
  >('ALL');
  const [staffTypeFilter, setStaffTypeFilter] = useState<string>('ALL');
  const [selectedMedicineId, setSelectedMedicineId] = useState<string | null>(null);
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);

  const { data, isLoading, isFetching, isError, refetch } = useGetSuperAdminTenantDetailQuery(
    tenantId,
    { skip: !tenantId }
  );

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/monitoring">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back to Monitoring
            </Button>
          </Link>
        </div>
        <div className="h-48 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800"
            />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          <div className="h-64 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <Link href="/monitoring">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4" />
            Back to Monitoring
          </Button>
        </Link>
        <Card className="rounded-2xl border-rose-200 dark:border-rose-900/50">
          <CardContent className="flex flex-col items-start gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-semibold text-rose-600">
                Could not load pharmacy monitoring details.
              </p>
              <p className="text-xs text-slate-500">
                Verify you are signed in as Super Admin and the tenant exists.
              </p>
            </div>
            <Button size="sm" variant="outline" onClick={() => refetch()}>
              <RefreshCw className="h-3.5 w-3.5" />
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const {
    tenant,
    subscription,
    counts,
    branches,
    medicines,
    staff,
    doctors,
    patients,
    recent_orders,
  } = data;

  const inStockCount = Math.max(
    0,
    counts.total_medicines - counts.low_stock_medicines - counts.out_of_stock_medicines
  );
  const rxOnlyCount = medicines.filter((m) => m.requires_prescription).length;

  const filteredMedicines = medicines.filter((m) => {
    if (stockFilter === 'RX_ONLY') return m.requires_prescription;
    if (stockFilter !== 'ALL') return m.stock_status === stockFilter;
    return true;
  });

  const filteredStaff = staff.filter(
    (s) => staffTypeFilter === 'ALL' || s.user_type === staffTypeFilter
  );

  const selectedMedicine = medicines.find((m) => m.id === selectedMedicineId) ?? null;
  const selectedPatient = patients.find((p) => p.id === selectedPatientId) ?? null;

  const stockHealthData = [
    { name: 'In Stock', value: inStockCount, color: '#10b981' },
    { name: 'Low Stock', value: counts.low_stock_medicines, color: '#f59e0b' },
    { name: 'Out of Stock', value: counts.out_of_stock_medicines, color: '#ef4444' },
  ].filter((d) => d.value > 0);

  const retailVal = Number.parseFloat(counts.current_stock_retail_value || '0');
  const costVal = Number.parseFloat(counts.current_stock_cost_value || '0');
  const estimatedMargin = Math.max(0, retailVal - costVal);

  const totalMedsSafe = Math.max(1, counts.total_medicines);
  const inStockPct = Math.round((inStockCount / totalMedsSafe) * 100);
  const lowStockPct = Math.round((counts.low_stock_medicines / totalMedsSafe) * 100);
  const outStockPct = Math.max(0, 100 - inStockPct - lowStockPct);

  const clinicalOpsChart = [
    { name: 'Branches', value: counts.total_branches, color: '#6366f1' },
    { name: 'Staff', value: counts.total_staff, color: '#0d9488' },
    { name: 'Doctors', value: counts.total_doctors, color: '#06b6d4' },
    { name: 'Appts', value: counts.total_appointments, color: '#3b82f6' },
    { name: 'E-Rx', value: counts.total_erx, color: '#10b981' },
    { name: 'Courses', value: counts.active_courses, color: '#f43f5e' },
  ];

  const totalTeam = counts.total_staff + counts.total_doctors;
  const userRatio = subscription.max_users > 0 ? totalTeam / subscription.max_users : 0;
  const branchRatio =
    subscription.max_branches > 0 ? counts.total_branches / subscription.max_branches : 0;

  const completedApptsTotal = doctors.reduce((s, d) => s + d.completed_appointments_count, 0);
  const statusDot =
    tenant.account_status === 'ACTIVE'
      ? 'bg-emerald-400'
      : tenant.account_status === 'SUSPENDED'
      ? 'bg-rose-400'
      : 'bg-amber-400';

  const medicineColumns: ColumnDef<SuperAdminTenantMedicine, unknown>[] = [
    {
      accessorKey: 'brand_name',
      header: 'Medicine',
      cell: ({ row }) => (
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              {row.original.brand_name}
            </p>
            {row.original.requires_prescription && (
              <Badge variant="warning" className="text-[10px]">
                Rx Required
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {row.original.generic_name || 'Generic N/A'} · {row.original.strength}{' '}
            {row.original.dosage_form}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'category_name',
      header: 'Category & Maker',
      cell: ({ row }) => (
        <div>
          <p className="text-xs font-medium">{row.original.category_name}</p>
          <p className="text-[11px] text-slate-500">{row.original.manufacturer || '—'}</p>
        </div>
      ),
    },
    {
      accessorKey: 'total_available_qty',
      header: 'Stock & Rack',
      cell: ({ row }) => (
        <div>
          <p className="font-bold tabular-nums">
            {row.original.total_available_qty}{' '}
            <span className="text-xs font-normal text-slate-500">units</span>
          </p>
          <p className="text-[11px] text-slate-500">
            {row.original.batches[0] ? `Rack ${row.original.batches[0].rack_label}` : 'No rack'}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'min_selling_price',
      header: 'Selling Price',
      cell: ({ row }) => {
        const min = row.original.min_selling_price;
        const max = row.original.max_selling_price;
        return (
          <span className="text-xs font-semibold tabular-nums">
            {min === max ? formatCurrency(min) : `${formatCurrency(min)} – ${formatCurrency(max)}`}
          </span>
        );
      },
    },
    {
      accessorKey: 'earliest_expiry',
      header: 'Earliest Expiry',
      cell: ({ row }) => (
        <span className="text-xs text-slate-500">{formatDate(row.original.earliest_expiry)}</span>
      ),
    },
    {
      accessorKey: 'stock_status',
      header: 'Status',
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.stock_status === 'IN_STOCK'
              ? 'success'
              : row.original.stock_status === 'LOW_STOCK'
              ? 'warning'
              : 'danger'
          }
        >
          {row.original.stock_status.replaceAll('_', ' ')}
        </Badge>
      ),
    },
    {
      id: 'batches',
      header: 'Inspector',
      cell: ({ row }) => {
        const active = selectedMedicineId === row.original.id;
        return (
          <Button
            type="button"
            size="sm"
            variant={active ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => setSelectedMedicineId(active ? null : row.original.id)}
          >
            <Layers className="h-3 w-3" />
            Batches ({row.original.batch_count})
          </Button>
        );
      },
    },
  ];

  const staffColumns: ColumnDef<SuperAdminTenantStaffMember, unknown>[] = [
    {
      accessorKey: 'full_name',
      header: 'Staff Member',
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
            {getInitials(row.original.full_name)}
          </div>
          <div>
            <p className="font-semibold">{row.original.full_name}</p>
            <p className="text-xs text-slate-500">{row.original.email}</p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'phone',
      header: 'Phone',
      cell: ({ row }) => <span className="text-xs tabular-nums">{row.original.phone || '—'}</span>,
    },
    {
      accessorKey: 'user_type',
      header: 'Account Type',
      cell: ({ row }) => <Badge variant="default">{row.original.user_type}</Badge>,
    },
    {
      accessorKey: 'branch_name',
      header: 'Branch',
      cell: ({ row }) => <span className="text-xs">{row.original.branch_name}</span>,
    },
    {
      accessorKey: 'roles',
      header: 'RBAC Roles',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.length === 0 ? (
            <span className="text-xs text-slate-400">Default</span>
          ) : (
            row.original.roles.map((r) => (
              <Badge key={r} variant="info">
                {r}
              </Badge>
            ))
          )}
        </div>
      ),
    },
    {
      accessorKey: 'is_active',
      header: 'Status & Login',
      cell: ({ row }) => (
        <div>
          <Badge variant={row.original.is_active ? 'success' : 'danger'}>
            {row.original.is_active ? 'Active' : 'Disabled'}
          </Badge>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Last: {formatDate(row.original.last_login_at)}
          </p>
        </div>
      ),
    },
  ];

  const doctorColumns: ColumnDef<SuperAdminTenantDoctor, unknown>[] = [
    {
      accessorKey: 'full_name',
      header: 'Doctor',
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cyan-50 text-xs font-bold text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300">
            {getInitials(row.original.full_name)}
          </div>
          <div>
            <p className="font-semibold">{row.original.full_name}</p>
            <p className="text-xs text-slate-500">{row.original.email}</p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'phone',
      header: 'Phone',
      cell: ({ row }) => <span className="text-xs tabular-nums">{row.original.phone || '—'}</span>,
    },
    {
      accessorKey: 'branch_name',
      header: 'Branch',
      cell: ({ row }) => <span className="text-xs">{row.original.branch_name}</span>,
    },
    {
      accessorKey: 'appointments_count',
      header: 'Consultations',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="info">{row.original.appointments_count} Total</Badge>
          <Badge variant="success">{row.original.completed_appointments_count} Done</Badge>
        </div>
      ),
    },
    {
      accessorKey: 'erx_count',
      header: 'E-Rx Issued',
      cell: ({ row }) => (
        <span className="font-bold tabular-nums text-teal-600">{row.original.erx_count}</span>
      ),
    },
    {
      accessorKey: 'is_active',
      header: 'Status',
      cell: ({ row }) => (
        <div>
          <Badge variant={row.original.is_active ? 'success' : 'danger'}>
            {row.original.is_active ? 'Active' : 'Inactive'}
          </Badge>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Last: {formatDate(row.original.last_login_at)}
          </p>
        </div>
      ),
    },
  ];

  const patientColumns: ColumnDef<SuperAdminTenantPatient, unknown>[] = [
    {
      accessorKey: 'full_name',
      header: 'Patient',
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-rose-50 text-xs font-bold text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            {getInitials(row.original.full_name)}
          </div>
          <div>
            <p className="font-semibold">{row.original.full_name}</p>
            <p className="text-xs tabular-nums text-slate-500">{row.original.phone}</p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'gender',
      header: 'Demographics',
      cell: ({ row }) => (
        <div className="text-xs">
          <p>
            {row.original.gender || '—'} · Blood:{' '}
            <strong className="text-rose-600">{row.original.blood_group || '—'}</strong>
          </p>
          <p className="text-slate-500">DOB: {formatDate(row.original.date_of_birth)}</p>
        </div>
      ),
    },
    {
      accessorKey: 'chronic_conditions',
      header: 'Medical Alerts',
      cell: ({ row }) => (
        <div className="max-w-xs text-xs">
          {row.original.drug_allergies ? (
            <p className="inline-flex items-center gap-1 font-medium text-rose-600">
              <AlertTriangle className="h-3 w-3 shrink-0" />
              <span className="truncate">{row.original.drug_allergies}</span>
            </p>
          ) : (
            <p className="text-slate-400">No allergies recorded</p>
          )}
          <p className="truncate text-slate-500">
            Conditions: {row.original.chronic_conditions || 'None'}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'prescriptions_count',
      header: 'Clinical Activity',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1 text-[11px]">
          <Badge variant="default">{row.original.prescriptions_count} Rx</Badge>
          <Badge variant="info">{row.original.appointments_count} Appts</Badge>
          <Badge variant="success">{row.original.active_courses_count} Courses</Badge>
        </div>
      ),
    },
    {
      accessorKey: 'total_spent',
      header: 'Orders & Spend',
      cell: ({ row }) => (
        <div className="tabular-nums">
          <p className="font-semibold">{formatCurrency(row.original.total_spent)}</p>
          <p className="text-[11px] text-slate-500">{row.original.orders_count} orders</p>
        </div>
      ),
    },
    {
      id: 'profile',
      header: 'Details',
      cell: ({ row }) => {
        const active = selectedPatientId === row.original.id;
        return (
          <Button
            type="button"
            size="sm"
            variant={active ? 'default' : 'outline'}
            className="h-7 px-2.5 text-xs"
            onClick={() => setSelectedPatientId(active ? null : row.original.id)}
          >
            {active ? 'Hide Notes' : 'Medical Notes'}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      {/* Breadcrumb + Sticky Section Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <div className="flex items-center gap-1.5">
          <Link href="/monitoring" className="font-medium hover:text-teal-600">
            Subscribed Pharmacies
          </Link>
          <ChevronRight className="h-3.5 w-3.5" />
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {tenant.pharmacy_name}
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-400">
          {tenant.slug_subdomain}.pharmacy.com
        </span>
      </div>

      <div className="sticky top-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white/90 px-4 py-2.5 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
        <Link href="/monitoring">
          <Button variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Button>
        </Link>

        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { href: '#medicines', label: `Medicines (${counts.total_medicines})` },
            { href: '#staff', label: `Staff (${counts.total_staff})` },
            { href: '#doctors', label: `Doctors (${counts.total_doctors})` },
            { href: '#patients', label: `Patients (${counts.total_patients})` },
            { href: '#branches-orders', label: 'Branches & Orders' },
          ].map((anchor) => (
            <a
              key={anchor.href}
              href={anchor.href}
              className="rounded-lg border border-slate-200/80 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-teal-950/50"
            >
              {anchor.label}
            </a>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => refetch()}
            disabled={isFetching}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <a
            href={getTenantStorefrontUrl(tenant.slug_subdomain)}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Button size="sm" variant="outline">
              Storefront
              <ExternalLink className="h-3.5 w-3.5" />
            </Button>
          </a>
        </div>
      </div>

      {/* Executive Obsidian Pharmacy 360 Header */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl" />

        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-indigo-500 text-xl font-bold text-slate-950 ring-2 ring-white/20">
              {getInitials(tenant.pharmacy_name)}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  {tenant.pharmacy_name}
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-white/15">
                  <span className={`h-2 w-2 rounded-full ${statusDot}`} />
                  {tenant.account_status}
                </span>
                <Badge variant="info">{subscription.plan_name}</Badge>
              </div>
              {tenant.tagline && <p className="text-xs text-teal-300">{tenant.tagline}</p>}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-400" />
                  <strong className="text-white">{tenant.owner_name}</strong>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Mail className="h-3.5 w-3.5 text-slate-400" />
                  {tenant.owner_email}
                </span>
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Phone className="h-3.5 w-3.5 text-slate-400" />
                  {tenant.owner_phone}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  License: {tenant.drug_license_no || 'Pending'}
                </span>
                <span>Joined {formatDate(tenant.created_at)}</span>
              </div>
            </div>
          </div>

          {/* Frosted Glass Subscription & Quotas Panel */}
          <div className="grid gap-4 rounded-2xl bg-white/[0.05] p-4 text-xs ring-1 ring-white/10 backdrop-blur-sm sm:grid-cols-3 lg:min-w-[460px]">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Contract</p>
              <p className="mt-1 text-sm font-bold">
                {subscription.billing_cycle} · {subscription.status}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-300">
                Ends {formatDate(subscription.end_date)}
              </p>
            </div>
            <div className="tabular-nums">
              <p className="text-[11px] uppercase tracking-wider text-slate-400">Billing</p>
              <p className="mt-1 text-sm font-bold text-emerald-400">
                {formatCurrency(subscription.total_paid)}
              </p>
              <p className="mt-0.5 text-[11px] text-amber-300">
                Due: {formatCurrency(subscription.pending_amount)}
              </p>
            </div>
            <div className="space-y-2.5 tabular-nums">
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300">Team Quota</span>
                  <strong>
                    {totalTeam}/{subscription.max_users || '∞'}
                  </strong>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15">
                  <div
                    className={`h-full rounded-full ${getQuotaBarColor(userRatio)}`}
                    style={{ width: `${Math.min(100, Math.round(userRatio * 100))}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300">Branches</span>
                  <strong>
                    {counts.total_branches}/{subscription.max_branches || '∞'}
                  </strong>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/15">
                  <div
                    className={`h-full rounded-full ${getQuotaBarColor(branchRatio)}`}
                    style={{ width: `${Math.min(100, Math.round(branchRatio * 100))}%` }}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 4 High-Contrast Executive KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <a href="#medicines" className="block">
          <Card className="h-full rounded-2xl border-t-2 border-t-teal-500 transition-all hover:-translate-y-0.5 hover:shadow-md">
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
                {counts.total_medicines}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-slate-500">
              <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div className="bg-emerald-500" style={{ width: `${inStockPct}%` }} />
                <div className="bg-amber-500" style={{ width: `${lowStockPct}%` }} />
                <div className="bg-rose-500" style={{ width: `${outStockPct}%` }} />
              </div>
              <p className="tabular-nums">
                {counts.total_stock_units} units · Retail{' '}
                <strong className="text-teal-600 dark:text-teal-400">
                  {formatCurrency(counts.current_stock_retail_value)}
                </strong>
              </p>
            </CardContent>
          </Card>
        </a>

        <a href="#staff" className="block">
          <Card className="h-full rounded-2xl border-t-2 border-t-indigo-500 transition-all hover:-translate-y-0.5 hover:shadow-md">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Staff
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                  <UserCog className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums">
                {counts.total_staff}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500">
              <p>Owners, managers, pharmacists &amp; cashiers</p>
              <p className="font-semibold text-indigo-600 dark:text-indigo-400">
                Active across {counts.total_branches} branches
              </p>
            </CardContent>
          </Card>
        </a>

        <a href="#doctors" className="block">
          <Card className="h-full rounded-2xl border-t-2 border-t-cyan-500 transition-all hover:-translate-y-0.5 hover:shadow-md">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Doctors
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400">
                  <Stethoscope className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums">
                {counts.total_doctors}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500 tabular-nums">
              <p>
                {counts.total_appointments} consultations ({completedApptsTotal} completed)
              </p>
              <p className="font-semibold text-cyan-600 dark:text-cyan-400">
                {counts.total_erx} digital E-Prescriptions issued
              </p>
            </CardContent>
          </Card>
        </a>

        <a href="#patients" className="block">
          <Card className="h-full rounded-2xl border-t-2 border-t-rose-500 transition-all hover:-translate-y-0.5 hover:shadow-md">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardDescription className="text-xs font-semibold uppercase tracking-wide">
                  Total Patients
                </CardDescription>
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <Users className="h-4 w-4" />
                </div>
              </div>
              <CardTitle className="text-3xl font-bold tabular-nums">
                {counts.total_patients}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-xs text-slate-500 tabular-nums">
              <p>{counts.active_courses} active medication courses</p>
              <p className="font-semibold text-emerald-600">
                {counts.total_orders} orders · {formatCurrency(counts.total_sales_revenue)}
              </p>
            </CardContent>
          </Card>
        </a>
      </div>

      {/* Analytics Bento Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base">Inventory Stock Health &amp; Valuation</CardTitle>
            <CardDescription>
              Real-time stock availability distribution and inventory capital breakdown
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col items-center gap-4 sm:flex-row">
              <div className="relative h-48 w-full sm:w-52">
                {stockHealthData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-slate-500">
                    No medicines stocked yet
                  </div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={stockHealthData}
                          dataKey="value"
                          nameKey="name"
                          innerRadius={54}
                          outerRadius={78}
                          paddingAngle={3}
                        >
                          {stockHealthData.map((entry) => (
                            <Cell key={entry.name} fill={entry.color} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold tabular-nums">
                        {counts.total_medicines}
                      </span>
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                        SKUs
                      </span>
                    </div>
                  </>
                )}
              </div>

              <div className="grid w-full flex-1 gap-2 sm:grid-cols-2">
                {[
                  { label: 'Healthy Stock', count: inStockCount, dot: 'bg-emerald-500' },
                  {
                    label: 'Low Stock',
                    count: counts.low_stock_medicines,
                    dot: 'bg-amber-500',
                  },
                  {
                    label: 'Out of Stock',
                    count: counts.out_of_stock_medicines,
                    dot: 'bg-rose-500',
                  },
                  {
                    label: 'Expiring <= 60d',
                    count: counts.near_expiry_batches,
                    dot: 'bg-indigo-500',
                  },
                ].map((item) => (
                  <div
                    key={item.label}
                    className="flex flex-col justify-between rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <span className="flex items-center gap-1.5 text-slate-500">
                      <span className={`h-2 w-2 rounded-full ${item.dot}`} />
                      {item.label}
                    </span>
                    <span className="mt-1 text-lg font-bold tabular-nums">{item.count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs tabular-nums dark:border-slate-800 dark:bg-slate-900/50">
              <div>
                <p className="text-[11px] text-slate-500">Stock Cost</p>
                <p className="font-bold">{formatCurrency(counts.current_stock_cost_value)}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Retail Value</p>
                <p className="font-bold text-teal-600 dark:text-teal-400">
                  {formatCurrency(counts.current_stock_retail_value)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Est. Margin</p>
                <p className="font-bold text-emerald-600">{formatCurrency(estimatedMargin)}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="text-base">Clinical &amp; Commercial Snapshot</CardTitle>
            <CardDescription>
              Realized POS revenue, consultation workload, and operational headcount
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50/70 p-3 text-xs tabular-nums dark:border-slate-800 dark:bg-slate-900/50">
              <div>
                <p className="text-[11px] text-slate-500">POS Sales</p>
                <p className="font-bold text-emerald-600">
                  {formatCurrency(counts.total_sales_revenue)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Total Orders</p>
                <p className="font-bold">{counts.total_orders}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Consultations</p>
                <p className="font-bold text-cyan-600">{counts.total_appointments}</p>
              </div>
            </div>

            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={clinicalOpsChart}>
                  <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.2} />
                  <XAxis dataKey="name" fontSize={12} />
                  <YAxis allowDecimals={false} fontSize={12} />
                  <Tooltip />
                  <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                    {clinicalOpsChart.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Section 1: Medicines + Interactive Batch Inspector */}
      <Card id="medicines" className="rounded-2xl">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
              <Package className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">
                Medicines &amp; Batch Inventory ({filteredMedicines.length})
              </CardTitle>
              <CardDescription>
                Filter by stock status or click <strong>Batches</strong> to inspect rack locations, suppliers, and expiry.
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', `All (${medicines.length})`],
                ['IN_STOCK', `In Stock (${inStockCount})`],
                ['LOW_STOCK', `Low (${counts.low_stock_medicines})`],
                ['OUT_OF_STOCK', `Out (${counts.out_of_stock_medicines})`],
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
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {selectedMedicine && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-4 dark:border-teal-900/60 dark:bg-teal-950/30">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold">
                    Batch &amp; Rack Breakdown: {selectedMedicine.brand_name}{' '}
                    <span className="font-normal text-slate-500">
                      ({selectedMedicine.generic_name})
                    </span>
                  </p>
                  <p className="text-xs text-slate-500">
                    Reorder Threshold: {selectedMedicine.reorder_threshold} units · Available:{' '}
                    {selectedMedicine.total_available_qty} units
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setSelectedMedicineId(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              {selectedMedicine.batches.length === 0 ? (
                <p className="text-xs text-slate-500">No batches received for this medicine.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-teal-200/60 bg-white dark:border-slate-800 dark:bg-slate-900">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 dark:bg-slate-800/60">
                      <tr>
                        <th className="px-3 py-2">Batch #</th>
                        <th className="px-3 py-2">Branch</th>
                        <th className="px-3 py-2">Rack / Bin</th>
                        <th className="px-3 py-2">Supplier</th>
                        <th className="px-3 py-2 text-right">Qty</th>
                        <th className="px-3 py-2 text-right">Purchase</th>
                        <th className="px-3 py-2 text-right">Selling</th>
                        <th className="px-3 py-2 text-right">Margin/Unit</th>
                        <th className="px-3 py-2 text-right">Expiry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                      {selectedMedicine.batches.map((b) => {
                        const unitMargin = Math.max(
                          0,
                          Number.parseFloat(b.selling_price || '0') -
                            Number.parseFloat(b.purchase_price || '0')
                        );
                        return (
                          <tr key={b.id}>
                            <td className="px-3 py-2 font-mono font-semibold">{b.batch_number}</td>
                            <td className="px-3 py-2">{b.branch_name}</td>
                            <td className="px-3 py-2">
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] dark:bg-slate-800">
                                {b.rack_label}
                              </span>
                            </td>
                            <td className="px-3 py-2">{b.supplier_name}</td>
                            <td className="px-3 py-2 text-right font-bold">{b.available_qty}</td>
                            <td className="px-3 py-2 text-right">
                              {formatCurrency(b.purchase_price)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-teal-600">
                              {formatCurrency(b.selling_price)}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold text-emerald-600">
                              +{formatCurrency(unitMargin)}
                            </td>
                            <td className="px-3 py-2 text-right">{formatDate(b.expiry_date)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <DataTable
            columns={medicineColumns}
            data={filteredMedicines}
            searchPlaceholder="Search brand, generic, category, or manufacturer..."
            exportFilename={`${tenant.slug_subdomain}-medicines`}
          />
        </CardContent>
      </Card>

      {/* Section 2: Staff */}
      <Card id="staff" className="rounded-2xl">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <UserCog className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">
                Pharmacy Staff Directory ({filteredStaff.length})
              </CardTitle>
              <CardDescription>
                Owners, managers, pharmacists, and cashiers assigned across branches
              </CardDescription>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {['ALL', 'OWNER', 'MANAGER', 'PHARMACIST', 'CASHIER', 'STAFF'].map((ut) => {
              const utCount =
                ut === 'ALL'
                  ? staff.length
                  : staff.filter((s) => s.user_type === ut).length;
              return (
                <button
                  key={ut}
                  type="button"
                  onClick={() => setStaffTypeFilter(ut)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    staffTypeFilter === ut
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {ut} ({utCount})
                </button>
              );
            })}
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <DataTable
            columns={staffColumns}
            data={filteredStaff}
            searchPlaceholder="Search staff name, email, role, or branch..."
            exportFilename={`${tenant.slug_subdomain}-staff`}
          />
        </CardContent>
      </Card>

      {/* Section 3: Doctors */}
      <Card id="doctors" className="rounded-2xl">
        <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-50 text-cyan-600 dark:bg-cyan-950/60 dark:text-cyan-400">
              <Stethoscope className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">
                Doctors &amp; Telemedicine Activity ({doctors.length})
              </CardTitle>
              <CardDescription>
                Registered doctors with consultation completion metrics and E-Rx volume
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-5">
          <DataTable
            columns={doctorColumns}
            data={doctors}
            searchPlaceholder="Search doctor name, email, or branch..."
            exportFilename={`${tenant.slug_subdomain}-doctors`}
          />
        </CardContent>
      </Card>

      {/* Section 4: Patients + Interactive Medical Profile Panel */}
      <Card id="patients" className="rounded-2xl">
        <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
              <HeartPulse className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">
                Patients &amp; Health Profiles ({patients.length})
              </CardTitle>
              <CardDescription>
                Registered patients, allergies, chronic conditions, prescriptions, courses, and POS spending
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-5">
          {selectedPatient && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 dark:border-rose-900/50 dark:bg-rose-950/20">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold">{selectedPatient.full_name}</p>
                  <Badge variant="danger">{selectedPatient.blood_group || 'Blood N/A'}</Badge>
                  <span className="text-xs text-slate-500">{selectedPatient.phone}</span>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => setSelectedPatientId(null)}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>
              <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-rose-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <p className="font-semibold text-rose-600">Drug Allergies</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">
                    {selectedPatient.drug_allergies || 'None recorded'}
                  </p>
                </div>
                <div className="rounded-lg border border-amber-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <p className="font-semibold text-amber-600">Chronic Conditions</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">
                    {selectedPatient.chronic_conditions || 'None recorded'}
                  </p>
                </div>
                <div className="rounded-lg border border-teal-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <p className="font-semibold text-teal-600">Current Medications</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">
                    {selectedPatient.current_medications || 'None recorded'}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-100 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Address</p>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">
                    {selectedPatient.address || 'Not provided'}
                  </p>
                </div>
              </div>
            </div>
          )}

          <DataTable
            columns={patientColumns}
            data={patients}
            searchPlaceholder="Search patient name, phone, allergies, or blood group..."
            exportFilename={`${tenant.slug_subdomain}-patients`}
          />
        </CardContent>
      </Card>

      {/* Section 5: Branches & Recent POS Orders */}
      <div id="branches-orders" className="grid gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <GitBranch className="h-4 w-4 text-teal-600" />
              Branches ({branches.length})
            </CardTitle>
            <CardDescription>Physical pharmacy locations under this tenant</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {branches.length === 0 ? (
              <p className="text-sm text-slate-500">No branches configured.</p>
            ) : (
              branches.map((b) => (
                <div
                  key={b.id}
                  className={`flex items-center justify-between rounded-xl border p-3.5 text-sm ${
                    b.is_main_branch
                      ? 'border-teal-200 bg-teal-50/40 dark:border-teal-900/50 dark:bg-teal-950/20'
                      : 'border-slate-100 dark:border-slate-800'
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <Building2 className="h-4 w-4 text-teal-600" />
                      <p className="font-semibold">{b.branch_name}</p>
                      {b.is_main_branch && <Badge variant="info">Main HQ</Badge>}
                    </div>
                    <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                      <MapPin className="h-3 w-3" />
                      {b.address || 'No address'} · {b.phone || '—'}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-xs text-slate-500">{b.branch_code}</span>
                    <div className="mt-1">
                      <Badge variant={b.is_active ? 'success' : 'warning'}>
                        {b.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="rounded-2xl">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShoppingBag className="h-4 w-4 text-emerald-600" />
              Recent POS Orders ({recent_orders.length})
            </CardTitle>
            <CardDescription>
              Latest invoices · Cost Value: {formatCurrency(counts.current_stock_cost_value)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {recent_orders.length === 0 ? (
              <p className="text-sm text-slate-500">No POS orders recorded yet.</p>
            ) : (
              recent_orders.map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 p-3 text-sm transition-colors hover:bg-slate-50/70 dark:border-slate-800 dark:hover:bg-slate-800/40"
                >
                  <div>
                    <p className="font-semibold">
                      <Receipt className="mr-1.5 inline h-3.5 w-3.5 text-teal-600" />
                      <span className="font-mono text-xs">{order.invoice_no}</span> ·{' '}
                      {order.patient_name}
                    </p>
                    <p className="text-xs text-slate-500">
                      {order.branch_name} · {formatDate(order.created_at, 'dd MMM yyyy, HH:mm')}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className="font-bold">{formatCurrency(order.net_total)}</p>
                    <div className="mt-0.5 flex items-center justify-end gap-1.5">
                      <CreditCard className="h-3 w-3 text-slate-400" />
                      <span className="text-[11px] text-slate-500">{order.payment_method}</span>
                      <Badge
                        variant={order.payment_status === 'PAID' ? 'success' : 'warning'}
                        className="text-[10px]"
                      >
                        {order.payment_status}
                      </Badge>
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
