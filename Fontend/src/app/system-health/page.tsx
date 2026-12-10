'use client';

import {
  Activity,
  Database,
  KeyRound,
  RefreshCw,
  ScrollText,
  Search,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatDate } from '@/lib/utils';
import { useGetSuperAdminOverviewQuery } from '@/store/api/pharmacyApi';

export default function SystemHealthPage() {
  const [search, setSearch] = useState('');
  const { data: overview, isLoading, refetch, isFetching } = useGetSuperAdminOverviewQuery();

  const health = overview?.system_health;
  const auditLogs = (overview?.recent_audit_logs ?? []).filter((log) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      log.tenant_name.toLowerCase().includes(q) ||
      log.user_name.toLowerCase().includes(q) ||
      log.action_type.toLowerCase().includes(q) ||
      log.entity_name.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Super Admin · Platform Observability</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">
            System Health &amp; Global Audit Logs
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Real-time database connectivity, SimpleJWT authentication telemetry, and security audit trail.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
          <RefreshCw className={`h-4 w-4 ${isFetching ? 'animate-spin' : ''}`} />
          Refresh Telemetry
        </Button>
      </div>

      {/* Telemetry Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Database Engine
              <Database className="h-4 w-4 text-emerald-600" />
            </CardDescription>
            <CardTitle className="flex items-center gap-2 text-xl">
              <Badge variant={health?.database_status === 'HEALTHY' ? 'success' : 'warning'}>
                {health?.database_status || 'CHECKING'}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {health?.total_models ?? 0} active Django domain models
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Auth Engine
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
            </CardDescription>
            <CardTitle className="text-base font-bold">
              {health?.auth_engine || 'SimpleJWT'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Multi-actor RBAC claims verification
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Token Revocation List
              <KeyRound className="h-4 w-4 text-amber-600" />
            </CardDescription>
            <CardTitle className="text-2xl">{health?.revoked_tokens_count ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            Blacklisted / rotated JWT JTI entries
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between text-xs">
              Platform Accounts
              <Users className="h-4 w-4 text-teal-600" />
            </CardDescription>
            <CardTitle className="text-2xl">{health?.total_users ?? 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-slate-500">
            {health?.total_super_admins ?? 0} Super Admin operators · Server{' '}
            {health?.server_time ? formatDate(health.server_time, 'HH:mm:ss') : '—'}
          </CardContent>
        </Card>
      </div>

      {/* Global Audit Log Feed */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <ScrollText className="h-4 w-4 text-indigo-600" />
              Platform-Wide Audit Logs ({auditLogs.length})
            </CardTitle>
            <CardDescription>
              Security and governance events recorded across every pharmacy tenant
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search action, entity, tenant..."
              className="pl-9"
            />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading platform audit logs...</p>
          ) : auditLogs.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-dashed border-slate-200 p-6 text-sm text-slate-500 dark:border-slate-800">
              <Activity className="h-4 w-4" />
              No audit log entries matched your filter.
            </div>
          ) : (
            <div className="space-y-2.5">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col justify-between gap-2 rounded-xl border border-slate-200/80 p-3.5 text-sm dark:border-slate-800 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="info">{log.action_type}</Badge>
                      <span className="font-semibold">{log.entity_name}</span>
                      <span className="text-xs text-slate-500">· {log.tenant_name}</span>
                    </div>
                    <p className="text-xs text-slate-500">
                      Actor: <strong>{log.user_name || 'System'}</strong>
                      {Object.keys(log.change_details || {}).length > 0 && (
                        <>
                          {' '}
                          ·{' '}
                          <span className="font-mono">
                            {JSON.stringify(log.change_details).slice(0, 120)}
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-slate-500">
                    {formatDate(log.created_at, 'dd MMM yyyy, HH:mm')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
