'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { ScrollText } from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import { useGetAuditLogsQuery, useGetTenantsQuery } from '@/store/api/pharmacyApi';
import type { AuditLog } from '@/types/schema';

export default function AuditLogsPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const { data: tenants = [] } = useGetTenantsQuery();
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const effectiveTenantId = isSuperAdmin
    ? selectedTenantId || tenants[0]?.id || ''
    : activeTenantId;

  const { data: logs = [], isLoading } = useGetAuditLogsQuery(effectiveTenantId);

  const columns: ColumnDef<AuditLog, unknown>[] = [
    {
      accessorKey: 'action_type',
      header: 'Action',
      cell: ({ row }) => (
        <Badge
          variant={
            row.original.action_type === 'DELETE'
              ? 'danger'
              : row.original.action_type === 'CREATE'
              ? 'success'
              : 'info'
          }
        >
          {row.original.action_type}
        </Badge>
      ),
    },
    {
      accessorKey: 'entity_name',
      header: 'Entity',
      cell: ({ row }) => <span className="font-semibold">{row.original.entity_name}</span>,
    },
    {
      accessorKey: 'user_name',
      header: 'Actor',
      cell: ({ row }) => (
        <span className="text-xs text-slate-600 dark:text-slate-300">
          {row.original.user_name || 'System / API'}
        </span>
      ),
    },
    {
      accessorKey: 'change_details',
      header: 'Details',
      cell: ({ row }) => (
        <span className="font-mono text-[11px] text-slate-500">
          {JSON.stringify(row.original.change_details || {}).slice(0, 90)}
        </span>
      ),
    },
    {
      accessorKey: 'created_at',
      header: 'Timestamp',
      cell: ({ row }) => (
        <span className="text-xs text-slate-500">
          {formatDate(row.original.created_at, 'dd MMM yyyy, HH:mm')}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Compliance &amp; Traceability</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Audit Logs</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Immutable activity trail of RBAC changes, tenant updates, billing, and clinical actions.
          </p>
        </div>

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
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4 text-teal-600" />
            Activity Events ({logs.length})
          </CardTitle>
          <CardDescription>Searchable tenant security and operations audit ledger</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading audit logs...</p>
          ) : (
            <DataTable
              columns={columns}
              data={logs}
              searchPlaceholder="Search action, entity, or actor..."
              exportFilename="audit-logs"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
