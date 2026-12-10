'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { GitBranch, MapPin, Plus, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { getEffectivePortalRole } from '@/lib/rbac';
import { useAppSelector } from '@/store';
import {
  useCreateBranchMutation,
  useGetBranchesQuery,
  useGetTenantsQuery,
} from '@/store/api/pharmacyApi';
import type { Branch } from '@/types/schema';

export default function BranchesPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const { data: tenants = [] } = useGetTenantsQuery();
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const effectiveTenantId = isSuperAdmin
    ? selectedTenantId || tenants[0]?.id || ''
    : activeTenantId;

  const { data: branches = [], isLoading } = useGetBranchesQuery(effectiveTenantId);
  const [createBranch, { isLoading: creating }] = useCreateBranchMutation();

  const [showForm, setShowForm] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [isMainBranch, setIsMainBranch] = useState(false);

  const handleCreateBranch = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId) {
      toast.error('Select a pharmacy tenant first.');
      return;
    }
    try {
      await createBranch({
        tenant: effectiveTenantId,
        branch_name: branchName.trim(),
        branch_code: branchCode.trim().toUpperCase(),
        address: address.trim(),
        phone: phone.trim(),
        is_main_branch: isMainBranch,
      }).unwrap();
      toast.success(`Branch "${branchName.trim()}" created.`);
      setBranchName('');
      setBranchCode('');
      setAddress('');
      setPhone('');
      setIsMainBranch(false);
      setShowForm(false);
    } catch {
      toast.error('Could not create branch. Check branch limit on subscription plan.');
    }
  };

  const columns: ColumnDef<Branch, unknown>[] = [
    {
      accessorKey: 'branch_name',
      header: 'Branch Name',
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className="font-semibold">{row.original.branch_name}</span>
          {row.original.is_main_branch && <Badge variant="info">Main HQ</Badge>}
        </div>
      ),
    },
    {
      accessorKey: 'branch_code',
      header: 'Code',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.branch_code}</span>,
    },
    {
      accessorKey: 'address',
      header: 'Address',
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
          <MapPin className="h-3.5 w-3.5 text-slate-400" />
          {row.original.address || '—'}
        </span>
      ),
    },
    {
      accessorKey: 'phone',
      header: 'Phone',
      cell: ({ row }) => <span className="text-xs">{row.original.phone || '—'}</span>,
    },
    {
      accessorKey: 'is_active',
      header: 'Status',
      cell: ({ row }) => (
        <Badge variant={row.original.is_active ? 'success' : 'warning'}>
          {row.original.is_active ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Multi-Branch Operations</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Branches Registry</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manage store outlets, branch codes, and contact addresses under your pharmacy workspace.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isSuperAdmin && tenants.length > 0 && (
            <select
              value={effectiveTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium dark:border-slate-800 dark:bg-slate-900"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.pharmacy_name}
                </option>
              ))}
            </select>
          )}
          <Button size="sm" onClick={() => setShowForm((v) => !v)}>
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            {showForm ? 'Close Form' : 'Add Branch'}
          </Button>
        </div>
      </div>

      {showForm && (
        <Card className="border-teal-200 dark:border-teal-900/50">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <GitBranch className="h-4 w-4 text-teal-600" />
              Create New Branch Outlet
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateBranch} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium">Branch Name</label>
                <Input
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="Uttara Sector 7 Outlet"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Branch Code</label>
                <Input
                  value={branchCode}
                  onChange={(e) => setBranchCode(e.target.value)}
                  placeholder="UTT-02"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Phone</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+8801711..."
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Address</label>
                <Input
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="House 12, Road 4..."
                  required
                />
              </div>
              <div className="flex items-center justify-between sm:col-span-2 lg:col-span-4">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={isMainBranch}
                    onChange={(e) => setIsMainBranch(e.target.checked)}
                    className="h-4 w-4 accent-teal-600"
                  />
                  Mark as Main HQ Branch
                </label>
                <Button type="submit" size="sm" disabled={creating}>
                  {creating ? 'Saving...' : 'Create Branch'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Active Branches ({branches.length})</CardTitle>
          <CardDescription>Physical pharmacy counters and dispensary locations</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading branches...</p>
          ) : (
            <DataTable
              columns={columns}
              data={branches}
              searchPlaceholder="Search branch name or code..."
              exportFilename="branches"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
