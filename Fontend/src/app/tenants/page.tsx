'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { ColumnDef } from '@tanstack/react-table';
import { Building2, ExternalLink, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { getTenantDisplayHost, getTenantStorefrontUrl } from '@/lib/subdomain';
import { formatDate } from '@/lib/utils';
import { tenantFormSchema, type TenantFormValues } from '@/lib/validations';
import {
  useCreateTenantMutation,
  useGetTenantsQuery,
  useUpdateTenantMutation,
} from '@/store/api/pharmacyApi';
import type { Tenant, TenantAccountStatus } from '@/types/schema';

export default function TenantsPage() {
  const [showCreate, setShowCreate] = useState(false);

  const { data: tenants = [], isLoading } = useGetTenantsQuery();
  const [createTenant, { isLoading: creating }] = useCreateTenantMutation();
  const [updateTenant, { isLoading: updating }] = useUpdateTenantMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<TenantFormValues>({
    resolver: zodResolver(tenantFormSchema),
    defaultValues: {
      pharmacy_name: '',
      slug_subdomain: '',
      owner_name: '',
      owner_email: '',
      owner_phone: '',
      drug_license_no: '',
      account_status: 'ACTIVE',
    },
  });

  const onCreateSubmit = async (values: TenantFormValues) => {
    try {
      await createTenant(values).unwrap();
      toast.success(`Tenant "${values.pharmacy_name}" onboarded.`);
      reset();
      setShowCreate(false);
    } catch {
      toast.error('Could not create pharmacy tenant. Check subdomain uniqueness.');
    }
  };

  const handleStatusChange = async (tenant: Tenant, nextStatus: TenantAccountStatus) => {
    try {
      await updateTenant({ id: tenant.id, account_status: nextStatus }).unwrap();
      toast.success(`${tenant.pharmacy_name} marked ${nextStatus}.`);
    } catch {
      toast.error('Failed to update tenant status.');
    }
  };

  const columns: ColumnDef<Tenant, unknown>[] = [
    {
      accessorKey: 'pharmacy_name',
      header: 'Pharmacy',
      cell: ({ row }) => (
        <div>
          <p className="font-semibold">{row.original.pharmacy_name}</p>
          <p className="text-xs text-slate-500">{row.original.drug_license_no || 'No license no.'}</p>
        </div>
      ),
    },
    {
      accessorKey: 'slug_subdomain',
      header: 'Subdomain',
      cell: ({ row }) => (
        <a
          href={getTenantStorefrontUrl(row.original.slug_subdomain)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-mono text-xs text-teal-600 hover:underline dark:text-teal-400"
        >
          {getTenantDisplayHost(row.original.slug_subdomain)}
          <ExternalLink className="h-3 w-3" />
        </a>
      ),
    },
    {
      accessorKey: 'owner_name',
      header: 'Owner',
      cell: ({ row }) => (
        <div>
          <p className="text-sm font-medium">{row.original.owner_name}</p>
          <p className="text-xs text-slate-500">{row.original.owner_email}</p>
        </div>
      ),
    },
    {
      accessorKey: 'account_status',
      header: 'Status',
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.account_status === 'ACTIVE'
              ? 'success'
              : row.original.account_status === 'SUSPENDED'
              ? 'danger'
              : 'warning'
          }
        >
          {row.original.account_status}
        </Badge>
      ),
    },
    {
      accessorKey: 'created_at',
      header: 'Created',
      cell: ({ row }) => (
        <span className="text-xs text-slate-500">{formatDate(row.original.created_at)}</span>
      ),
    },
    {
      id: 'actions',
      header: 'Quick Action',
      cell: ({ row }) => {
        const isSuspended = row.original.account_status === 'SUSPENDED';
        return (
          <Button
            size="sm"
            variant={isSuspended ? 'default' : 'outline'}
            disabled={updating}
            onClick={() =>
              handleStatusChange(row.original, isSuspended ? 'ACTIVE' : 'SUSPENDED')
            }
          >
            {isSuspended ? 'Activate' : 'Suspend'}
          </Button>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Super Admin · Pharmacy Onboarding</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Tenants Registry</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Provision new pharmacy workspaces, inspect subdomains, and manage account status.
          </p>
        </div>
        <Button size="sm" onClick={() => setShowCreate((v) => !v)}>
          {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          {showCreate ? 'Close Form' : 'Onboard Pharmacy'}
        </Button>
      </div>

      {showCreate && (
        <Card className="border-teal-200 dark:border-teal-900/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-teal-600" />
              New Pharmacy Tenant
            </CardTitle>
            <CardDescription>
              Creates an isolated tenant workspace with its own custom subdomain URL.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit(onCreateSubmit)} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="mb-1 block text-xs font-medium">Pharmacy Name</label>
                <Input {...register('pharmacy_name')} placeholder="Dhaka Care Pharmacy" />
                {errors.pharmacy_name && (
                  <p className="mt-1 text-xs text-rose-600">{errors.pharmacy_name.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Subdomain Slug</label>
                <Input {...register('slug_subdomain')} placeholder="dhaka-care" />
                {errors.slug_subdomain && (
                  <p className="mt-1 text-xs text-rose-600">{errors.slug_subdomain.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Owner Name</label>
                <Input {...register('owner_name')} placeholder="Dr. Tariq Hasan" />
                {errors.owner_name && (
                  <p className="mt-1 text-xs text-rose-600">{errors.owner_name.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Owner Email</label>
                <Input {...register('owner_email')} type="email" placeholder="owner@pharmacy.com" />
                {errors.owner_email && (
                  <p className="mt-1 text-xs text-rose-600">{errors.owner_email.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Owner Phone</label>
                <Input {...register('owner_phone')} placeholder="+8801711000000" />
                {errors.owner_phone && (
                  <p className="mt-1 text-xs text-rose-600">{errors.owner_phone.message}</p>
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Drug License No.</label>
                <Input {...register('drug_license_no')} placeholder="DGDA-DHK-2026-01" />
              </div>

              <div className="flex items-end justify-end gap-2 sm:col-span-2 lg:col-span-3">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? 'Onboarding...' : 'Create Tenant'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Registered Pharmacy Tenants ({tenants.length})</CardTitle>
          <CardDescription>Search, inspect subdomains, or suspend/activate tenants.</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading registered tenants...</p>
          ) : (
            <DataTable
              columns={columns}
              data={tenants}
              searchPlaceholder="Search pharmacy, owner, or subdomain..."
              exportFilename="tenants-registry"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
