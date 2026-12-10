'use client';

import {
  Activity,
  ArrowRight,
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getEffectivePortalRole } from '@/lib/rbac';
import { exportToCsv, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useAssignUserRoleMutation,
  useCreateRoleMutation,
  useDeleteRoleMutation,
  useGetAuditLogsQuery,
  useGetPermissionsQuery,
  useGetRolesQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
  useRemoveUserRoleMutation,
  useUpdateRoleMutation,
} from '@/store/api/pharmacyApi';
import type { Permission, Role } from '@/types/schema';

const ROLE_PRESETS: Record<string, string[]> = {
  Manager: [
    'pos.create_sale',
    'pos.apply_discount',
    'inventory.manage_stock',
    'inventory.edit_rack',
    'patients.manage',
    'prescriptions.verify',
  ],
  Pharmacist: [
    'inventory.manage_stock',
    'inventory.edit_rack',
    'patients.manage',
    'prescriptions.verify',
    'pos.create_sale',
  ],
  Cashier: ['pos.create_sale', 'pos.apply_discount', 'patients.manage'],
  Inventory: ['inventory.manage_stock', 'inventory.edit_rack'],
};

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getApiErrMsg(err: unknown, fallback: string): string {
  const msg = (err as { message?: string })?.message;
  return msg && msg.trim() ? msg : fallback;
}

export default function RbacMatrixPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);
  const currentUserId = typeof auth.user?.id === 'string' ? auth.user.id : '';

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const effectiveTenantId = isSuperAdmin
    ? selectedTenantId || tenants[0]?.id || ''
    : activeTenantId;

  const {
    data: roles = [],
    isLoading: rolesLoading,
    isFetching: rolesFetching,
    refetch: refetchRoles,
  } = useGetRolesQuery(effectiveTenantId, { skip: !effectiveTenantId });
  const {
    data: permissions = [],
    isLoading: permsLoading,
    refetch: refetchPerms,
  } = useGetPermissionsQuery();
  const { data: staffUsers = [] } = useGetUsersQuery(effectiveTenantId, {
    skip: !effectiveTenantId,
  });
  const { data: auditLogs = [] } = useGetAuditLogsQuery(effectiveTenantId, {
    skip: !effectiveTenantId,
  });

  const [createRole, { isLoading: creating }] = useCreateRoleMutation();
  const [updateRole, { isLoading: updating }] = useUpdateRoleMutation();
  const [deleteRole, { isLoading: deleting }] = useDeleteRoleMutation();
  const [assignUserRole, { isLoading: assigning }] = useAssignUserRoleMutation();
  const [removeUserRole, { isLoading: revoking }] = useRemoveUserRoleMutation();

  // Matrix filter state
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [savingCellKey, setSavingCellKey] = useState<string | null>(null);
  const [assignChoiceByRole, setAssignChoiceByRole] = useState<Record<string, string>>({});

  // Staff Effective Access Inspector state
  const [inspectedUserId, setInspectedUserId] = useState<string>('');
  const [inspectorAssignRoleId, setInspectorAssignRoleId] = useState<string>('');

  // Create / Edit Role Modal state
  const [showRoleModal, setShowRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<Role | null>(null);
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [modalPermIds, setModalPermIds] = useState<string[]>([]);

  useEffect(() => {
    if (!showRoleModal) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowRoleModal(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [showRoleModal]);

  const groupedAllPermissions = useMemo(() => {
    const groups = new Map<string, Permission[]>();
    permissions.forEach((p) => {
      const list = groups.get(p.module_name) ?? [];
      list.push(p);
      groups.set(p.module_name, list);
    });
    return Array.from(groups.entries());
  }, [permissions]);

  const moduleNames = useMemo(
    () => Array.from(new Set(permissions.map((p) => p.module_name))),
    [permissions]
  );

  const filteredPermissions = useMemo(() => {
    const q = search.trim().toLowerCase();
    return permissions.filter((p) => {
      const matchesModule = moduleFilter === 'ALL' || p.module_name === moduleFilter;
      const matchesQuery =
        !q ||
        p.permission_key.toLowerCase().includes(q) ||
        p.module_name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q);
      return matchesModule && matchesQuery;
    });
  }, [permissions, moduleFilter, search]);

  const groupedFilteredPermissions = useMemo(() => {
    const groups = new Map<string, Permission[]>();
    filteredPermissions.forEach((p) => {
      const list = groups.get(p.module_name) ?? [];
      list.push(p);
      groups.set(p.module_name, list);
    });
    return Array.from(groups.entries());
  }, [filteredPermissions]);

  const rbacManagePermId = useMemo(
    () => permissions.find((p) => p.permission_key === 'rbac.manage_roles')?.id ?? null,
    [permissions]
  );

  const isOwnerProtectedCell = (targetRole: Role, permId: string) =>
    targetRole.is_system_default &&
    targetRole.name.toLowerCase() === 'owner' &&
    rbacManagePermId === permId;

  const openCreateModal = () => {
    setEditingRole(null);
    setRoleName('');
    setRoleDesc('');
    setModalPermIds([]);
    setShowRoleModal(true);
  };

  const openEditModal = (targetRole: Role) => {
    setEditingRole(targetRole);
    setRoleName(targetRole.name);
    setRoleDesc(targetRole.description || '');
    setModalPermIds((targetRole.permissions ?? []).map((p) => p.id));
    setShowRoleModal(true);
  };

  const openCloneModal = (sourceRole: Role) => {
    setEditingRole(null);
    setRoleName(`${sourceRole.name} Copy`);
    setRoleDesc(sourceRole.description || `Cloned from ${sourceRole.name}`);
    setModalPermIds((sourceRole.permissions ?? []).map((p) => p.id));
    setShowRoleModal(true);
  };

  const applyPresetToModal = (presetName: string) => {
    if (presetName === 'ALL') {
      setModalPermIds(permissions.map((p) => p.id));
      return;
    }
    if (presetName === 'CLEAR') {
      setModalPermIds(
        editingRole && editingRole.name.toLowerCase() === 'owner' && rbacManagePermId
          ? [rbacManagePermId]
          : []
      );
      return;
    }
    const keys = ROLE_PRESETS[presetName] ?? [];
    setModalPermIds(permissions.filter((p) => keys.includes(p.permission_key)).map((p) => p.id));
  };

  const handleSaveRoleModal = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId || !roleName.trim()) {
      toast.error('Role name is required.');
      return;
    }
    try {
      if (editingRole) {
        const finalPermIds =
          editingRole.is_system_default &&
          editingRole.name.toLowerCase() === 'owner' &&
          rbacManagePermId &&
          !modalPermIds.includes(rbacManagePermId)
            ? [...modalPermIds, rbacManagePermId]
            : modalPermIds;

        await updateRole({
          id: editingRole.id,
          name: roleName.trim(),
          description: roleDesc.trim(),
          permission_ids: finalPermIds,
        }).unwrap();
        toast.success(`Updated role "${roleName.trim()}".`);
      } else {
        await createRole({
          tenant: effectiveTenantId,
          name: roleName.trim(),
          description: roleDesc.trim(),
          permission_ids: modalPermIds,
        }).unwrap();
        toast.success(`Role "${roleName.trim()}" created with ${modalPermIds.length} permissions.`);
      }
      setShowRoleModal(false);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Could not save RBAC role.'));
    }
  };

  const handleDeleteRole = async (targetRole: Role) => {
    if (targetRole.is_system_default) {
      toast.error('System default roles cannot be deleted.');
      return;
    }
    try {
      await deleteRole(targetRole.id).unwrap();
      toast.success(`Deleted role "${targetRole.name}".`);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to delete role.'));
    }
  };

  const handleTogglePermission = async (
    targetRole: Role,
    currentPermissionIds: string[],
    perm: Permission
  ) => {
    if (isOwnerProtectedCell(targetRole, perm.id)) {
      toast.error('Owner role must retain rbac.manage_roles to prevent self-lockout.');
      return;
    }
    const exists = currentPermissionIds.includes(perm.id);
    const nextIds = exists
      ? currentPermissionIds.filter((id) => id !== perm.id)
      : [...currentPermissionIds, perm.id];
    const cellKey = `${targetRole.id}:${perm.id}`;
    setSavingCellKey(cellKey);
    try {
      await updateRole({ id: targetRole.id, permission_ids: nextIds }).unwrap();
      toast.success(
        `${exists ? 'Revoked' : 'Granted'} ${perm.permission_key} for ${targetRole.name}.`
      );
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to update role permission.'));
    } finally {
      setSavingCellKey(null);
    }
  };

  const handleToggleModuleForRole = async (
    targetRole: Role,
    modName: string,
    modPerms: Permission[]
  ) => {
    const currentIds = (targetRole.permissions ?? []).map((p) => p.id);
    const modIds = modPerms.map((p) => p.id);
    const allGranted = modIds.every((id) => currentIds.includes(id));

    let nextIds: string[];
    if (allGranted) {
      nextIds = currentIds.filter(
        (id) => !modIds.includes(id) || isOwnerProtectedCell(targetRole, id)
      );
    } else {
      nextIds = Array.from(new Set([...currentIds, ...modIds]));
    }

    const cellKey = `mod:${targetRole.id}:${modName}`;
    setSavingCellKey(cellKey);
    try {
      await updateRole({ id: targetRole.id, permission_ids: nextIds }).unwrap();
      toast.success(
        `${allGranted ? 'Revoked' : 'Granted'} ${modName} permissions for ${targetRole.name}.`
      );
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to bulk update module permissions.'));
    } finally {
      setSavingCellKey(null);
    }
  };

  const handleBulkRolePermissions = async (targetRole: Role, grantAll: boolean) => {
    const nextIds = grantAll
      ? permissions.map((p) => p.id)
      : targetRole.is_system_default &&
        targetRole.name.toLowerCase() === 'owner' &&
        rbacManagePermId
      ? [rbacManagePermId]
      : [];
    try {
      await updateRole({ id: targetRole.id, permission_ids: nextIds }).unwrap();
      toast.success(
        grantAll
          ? `Granted all ${permissions.length} permissions to ${targetRole.name}.`
          : `Cleared optional permissions for ${targetRole.name}.`
      );
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to update role permissions.'));
    }
  };

  const handleQuickAssignStaff = async (targetRole: Role) => {
    const availableUsers = staffUsers.filter(
      (u) => !u.roles.some((ur) => ur.id === targetRole.id)
    );
    const userId = assignChoiceByRole[targetRole.id] || availableUsers[0]?.id;
    if (!userId) {
      toast.error('All active team members already hold this role.');
      return;
    }
    try {
      await assignUserRole({ user: userId, role: targetRole.id }).unwrap();
      const userObj = staffUsers.find((u) => u.id === userId);
      toast.success(`Assigned ${targetRole.name} role to ${userObj?.full_name || 'staff member'}.`);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to assign role to staff member.'));
    }
  };

  const handleRevokeUserRole = async (
    userId: string,
    userName: string,
    roleEntry: { id: string; name: string; user_role_id?: string }
  ) => {
    if (
      userId === currentUserId &&
      roleEntry.name.toLowerCase() === 'owner'
    ) {
      toast.error('You cannot revoke your own Owner role.');
      return;
    }
    if (!roleEntry.user_role_id) {
      toast.error('Role assignment ID is unavailable. Refresh and try again.');
      return;
    }
    try {
      await removeUserRole({
        userRoleId: roleEntry.user_role_id,
        userId,
        roleId: roleEntry.id,
      }).unwrap();
      toast.success(`Revoked ${roleEntry.name} from ${userName}.`);
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to revoke role.'));
    }
  };

  const handleExportMatrix = () => {
    if (permissions.length === 0 || roles.length === 0) {
      toast.error('Matrix has no data to export yet.');
      return;
    }
    const rows = permissions.map((perm) => {
      const row: Record<string, string> = {
        module: perm.module_name,
        permission_key: perm.permission_key,
        description: perm.description,
      };
      roles.forEach((r) => {
        const granted = (r.permissions ?? []).some((p) => p.id === perm.id);
        row[r.name] = granted ? 'ALLOWED' : 'DENIED';
      });
      return row;
    });
    exportToCsv('pharmacy-rbac-matrix', rows);
    toast.success('Exported RBAC permission matrix CSV.');
  };

  const inspectedUser = useMemo(
    () => staffUsers.find((u) => u.id === inspectedUserId) ?? staffUsers[0] ?? null,
    [staffUsers, inspectedUserId]
  );

  const inspectedAvailableRoles = useMemo(() => {
    if (!inspectedUser) return [];
    const heldIds = new Set(inspectedUser.roles.map((r) => r.id));
    return roles.filter((r) => !heldIds.has(r.id));
  }, [inspectedUser, roles]);

  const inspectedEffectivePermKeys = useMemo(() => {
    if (!inspectedUser) return new Set<string>();
    if (inspectedUser.user_type === 'OWNER') {
      return new Set(permissions.map((p) => p.permission_key));
    }
    const keys = new Set<string>();
    inspectedUser.roles.forEach((ur) => {
      const roleObj = roles.find((r) => r.id === ur.id);
      roleObj?.permissions?.forEach((p) => keys.add(p.permission_key));
    });
    return keys;
  }, [inspectedUser, roles, permissions]);

  const handleInspectorAssign = async () => {
    if (!inspectedUser) return;
    const roleId = inspectorAssignRoleId || inspectedAvailableRoles[0]?.id;
    if (!roleId) {
      toast.error('Select a role to assign.');
      return;
    }
    try {
      await assignUserRole({ user: inspectedUser.id, role: roleId }).unwrap();
      toast.success(`Assigned role to ${inspectedUser.full_name}.`);
      setInspectorAssignRoleId('');
    } catch (err) {
      toast.error(getApiErrMsg(err, 'Failed to assign role.'));
    }
  };

  const rbacAuditLogs = useMemo(
    () =>
      auditLogs
        .filter((log) => log.entity_name === 'Role' || log.entity_name === 'UserRole')
        .slice(0, 8),
    [auditLogs]
  );

  const assignedStaffCount = staffUsers.filter((u) => u.roles.length > 0).length;

  return (
    <div className="space-y-6">
      {/* Executive Obsidian Hero Header */}
      <div className="relative overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 p-6 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-teal-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-64 w-64 rounded-full bg-indigo-500/15 blur-3xl" />

        <div className="relative flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-400 to-indigo-500 text-slate-950 ring-2 ring-white/20">
              <ShieldCheck className="h-7 w-7" />
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-teal-200 ring-1 ring-white/15">
                  <Sparkles className="h-3 w-3 text-teal-300" />
                  Fine-Grained Access Control · Pharmacy RBAC
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-medium text-slate-200">
                  {moduleNames.length} Security Modules
                </span>
              </div>
              <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Roles &amp; Permissions Matrix
              </h1>
              <p className="max-w-2xl text-xs text-slate-300 sm:text-sm">
                Create, clone, and customize pharmacy roles, toggle permissions by capability or module, inspect any user&apos;s effective access, and track RBAC audit events.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-3 lg:items-end">
            <div className="flex items-center gap-5 rounded-2xl bg-white/[0.05] px-4 py-2.5 text-xs tabular-nums ring-1 ring-white/10 backdrop-blur-sm">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Roles</p>
                <p className="text-base font-bold">{roles.length}</p>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Permissions</p>
                <p className="text-base font-bold text-teal-400">{permissions.length}</p>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Assigned Team</p>
                <p className="text-base font-bold text-indigo-300">
                  {assignedStaffCount}/{staffUsers.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSuperAdmin && tenants.length > 0 && (
                <select
                  value={effectiveTenantId}
                  onChange={(e) => setSelectedTenantId(e.target.value)}
                  className="h-9 rounded-lg border border-white/20 bg-white/10 px-3 text-xs font-medium text-white"
                >
                  {tenants.map((t) => (
                    <option key={t.id} value={t.id} className="text-slate-900">
                      {t.pharmacy_name}
                    </option>
                  ))}
                </select>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportMatrix}
                className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              >
                <Download className="h-3.5 w-3.5" />
                Export CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  refetchRoles();
                  refetchPerms();
                }}
                disabled={rolesFetching}
                className="border-white/20 bg-white/10 text-white hover:bg-white/20"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rolesFetching ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={openCreateModal}
                className="bg-teal-500 font-semibold text-slate-950 hover:bg-teal-400"
              >
                <Plus className="h-4 w-4" />
                Create Role
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Role Overview & Assignment Cards */}
      {rolesLoading || permsLoading ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-56 animate-pulse rounded-2xl bg-slate-200/80 dark:bg-slate-800/70"
            />
          ))}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {roles.map((r) => {
            const grantedCount = (r.permissions ?? []).length;
            const totalPerms = Math.max(1, permissions.length);
            const coveragePct = Math.round((grantedCount / totalPerms) * 100);
            const members = staffUsers.filter((u) => u.roles.some((ur) => ur.id === r.id));
            const unassignedUsers = staffUsers.filter(
              (u) => !u.roles.some((ur) => ur.id === r.id)
            );
            const selectedAssignId = assignChoiceByRole[r.id] || unassignedUsers[0]?.id || '';

            return (
              <Card
                key={r.id}
                className={`flex flex-col justify-between rounded-2xl border-t-2 ${
                  r.is_system_default ? 'border-t-indigo-500' : 'border-t-teal-500'
                }`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                          r.is_system_default
                            ? 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400'
                            : 'bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400'
                        }`}
                      >
                        <Shield className="h-4 w-4" />
                      </div>
                      <div>
                        <CardTitle className="text-sm font-bold">{r.name}</CardTitle>
                        <Badge
                          variant={r.is_system_default ? 'info' : 'success'}
                          className="mt-0.5 text-[10px]"
                        >
                          {r.is_system_default ? 'System Default' : 'Custom Role'}
                        </Badge>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5">
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Clone role into a new custom role"
                        onClick={() => openCloneModal(r)}
                        className="h-7 w-7"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Edit role & permissions"
                        onClick={() => openEditModal(r)}
                        className="h-7 w-7"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                      </Button>
                      {!r.is_system_default && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          title="Delete custom role"
                          disabled={deleting}
                          onClick={() => handleDeleteRole(r)}
                          className="h-7 w-7 text-rose-500 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </div>
                  <CardDescription className="line-clamp-2 pt-1 text-xs">
                    {r.description || 'Custom pharmacy access role'}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-3 pt-0">
                  {/* Coverage Bar */}
                  <div className="space-y-1 rounded-xl bg-slate-50 p-2.5 dark:bg-slate-900/60">
                    <div className="flex items-center justify-between text-[11px] tabular-nums">
                      <span className="font-medium text-slate-500">Permission Coverage</span>
                      <span className="font-bold">
                        {grantedCount}/{permissions.length} ({coveragePct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          r.is_system_default ? 'bg-indigo-500' : 'bg-teal-500'
                        }`}
                        style={{ width: `${coveragePct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleBulkRolePermissions(r, true)}
                        className="text-[11px] font-semibold text-teal-600 hover:underline disabled:opacity-50"
                      >
                        Grant All
                      </button>
                      <button
                        type="button"
                        disabled={updating}
                        onClick={() => handleBulkRolePermissions(r, false)}
                        className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 hover:underline disabled:opacity-50"
                      >
                        Clear
                      </button>
                    </div>
                  </div>

                  {/* Assigned Members with Revoke */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Users className="h-3 w-3" />
                        Assigned Staff
                      </span>
                      <span className="font-bold tabular-nums">{members.length}</span>
                    </div>
                    {members.length === 0 ? (
                      <p className="text-[11px] text-slate-400">No staff assigned yet</p>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {members.map((m) => {
                          const ur = m.roles.find((entry) => entry.id === r.id);
                          const isSelfOwner =
                            m.id === currentUserId && r.name.toLowerCase() === 'owner';
                          return (
                            <span
                              key={m.id}
                              className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium dark:bg-slate-800"
                            >
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-teal-600 text-[9px] font-bold text-white">
                                {getInitials(m.full_name)}
                              </span>
                              {m.full_name.split(' ')[0]}
                              {ur?.user_role_id && !isSelfOwner && (
                                <button
                                  type="button"
                                  disabled={revoking}
                                  title={`Revoke ${r.name} from ${m.full_name}`}
                                  onClick={() => handleRevokeUserRole(m.id, m.full_name, ur)}
                                  className="ml-0.5 rounded text-slate-400 hover:text-rose-600"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Quick Staff Assign */}
                  {unassignedUsers.length > 0 && (
                    <div className="flex items-center gap-1.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      <select
                        value={selectedAssignId}
                        onChange={(e) =>
                          setAssignChoiceByRole((prev) => ({
                            ...prev,
                            [r.id]: e.target.value,
                          }))
                        }
                        className="h-8 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        {unassignedUsers.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.full_name} ({u.user_type})
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={assigning}
                        onClick={() => handleQuickAssignStaff(r)}
                        className="h-8 shrink-0 px-2.5 text-xs"
                      >
                        <UserPlus className="h-3 w-3" />
                        Assign
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Staff Effective Access Inspector */}
      {staffUsers.length > 0 && (
        <Card className="rounded-2xl border-indigo-200/80 dark:border-indigo-900/50">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Eye className="h-4 w-4" />
              </div>
              <div>
                <CardTitle className="text-base">Staff Effective Access Inspector</CardTitle>
                <CardDescription>
                  Select any staff member or doctor to verify their combined permissions, assign roles, or revoke access
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={inspectedUser?.id ?? ''}
                onChange={(e) => setInspectedUserId(e.target.value)}
                className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold dark:border-slate-800 dark:bg-slate-900"
              >
                {staffUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.full_name} · {u.user_type}
                  </option>
                ))}
              </select>
            </div>
          </CardHeader>

          {inspectedUser && (
            <CardContent className="space-y-4 pt-5">
              <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/50 lg:flex-row lg:items-center">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-indigo-600 text-sm font-bold text-white">
                    {getInitials(inspectedUser.full_name)}
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-bold">{inspectedUser.full_name}</p>
                      <Badge variant="default">{inspectedUser.user_type}</Badge>
                      {inspectedUser.user_type === 'OWNER' ? (
                        <Badge variant="success">Full Owner Access (*)</Badge>
                      ) : (
                        <Badge variant="info">
                          {inspectedEffectivePermKeys.size}/{permissions.length} Capabilities Active
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">
                      {inspectedUser.email} · Branch: {inspectedUser.branch_name || 'All Branches'}
                    </p>
                  </div>
                </div>

                {/* User Role Chips + Add Role Control */}
                <div className="flex flex-wrap items-center gap-2">
                  {inspectedUser.roles.map((ur) => {
                    const isSelfOwner =
                      inspectedUser.id === currentUserId && ur.name.toLowerCase() === 'owner';
                    return (
                      <Badge key={ur.id} variant="success" className="gap-1.5 py-1">
                        {ur.name}
                        {ur.user_role_id && !isSelfOwner && (
                          <button
                            type="button"
                            disabled={revoking}
                            title={`Revoke ${ur.name}`}
                            onClick={() =>
                              handleRevokeUserRole(inspectedUser.id, inspectedUser.full_name, ur)
                            }
                            className="rounded hover:text-rose-700"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </Badge>
                    );
                  })}

                  {inspectedAvailableRoles.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      <select
                        value={inspectorAssignRoleId || inspectedAvailableRoles[0]?.id || ''}
                        onChange={(e) => setInspectorAssignRoleId(e.target.value)}
                        className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
                      >
                        {inspectedAvailableRoles.map((r) => (
                          <option key={r.id} value={r.id}>
                            + {r.name}
                          </option>
                        ))}
                      </select>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={assigning}
                        onClick={handleInspectorAssign}
                        className="h-8 text-xs"
                      >
                        Assign
                      </Button>
                    </div>
                  )}
                </div>
              </div>

              {/* Effective Capability Grid */}
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {permissions.map((perm) => {
                  const hasAccess = inspectedEffectivePermKeys.has(perm.permission_key);
                  return (
                    <div
                      key={perm.id}
                      className={`flex items-start justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                        hasAccess
                          ? 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/25'
                          : 'border-slate-200/80 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-mono font-semibold text-slate-800 dark:text-slate-100">
                          {perm.permission_key}
                        </p>
                        <p className="truncate text-[11px] text-slate-500">{perm.module_name}</p>
                      </div>
                      <Badge
                        variant={hasAccess ? 'success' : 'outline'}
                        className="shrink-0 text-[10px]"
                      >
                        {hasAccess ? 'Allowed' : 'No'}
                      </Badge>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          )}
        </Card>
      )}

      {/* Module-Grouped Interactive Permission Matrix */}
      <Card className="rounded-2xl">
        <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 dark:border-slate-800 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <CardTitle className="text-base">
              Module Permission Matrix ({filteredPermissions.length} of {permissions.length}{' '}
              permissions)
            </CardTitle>
            <CardDescription>
              Toggle single cells or click a module header pill (`All / Partial / None`) to bulk-update an entire module per role.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search permission..."
                className="h-8 pl-8 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setModuleFilter('ALL')}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                  moduleFilter === 'ALL'
                    ? 'bg-teal-600 text-white'
                    : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                ALL
              </button>
              {moduleNames.map((mod) => (
                <button
                  key={mod}
                  type="button"
                  onClick={() => setModuleFilter(mod)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                    moduleFilter === mod
                      ? 'bg-teal-600 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {mod}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="pt-5">
          {rolesLoading || permsLoading ? (
            <div className="space-y-2.5">
              {[1, 2, 3, 4, 5].map((i) => (
                <div
                  key={i}
                  className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70"
                />
              ))}
            </div>
          ) : roles.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
              No roles configured for this pharmacy yet. Click <strong>Create Role</strong> to begin.
            </div>
          ) : groupedFilteredPermissions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-sm text-slate-500 dark:border-slate-800">
              No permissions matched your filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 font-semibold uppercase text-slate-500 dark:bg-slate-800/70">
                  <tr>
                    <th className="min-w-[240px] px-4 py-3">Capability / Permission Key</th>
                    {roles.map((r) => (
                      <th key={r.id} className="min-w-[125px] px-3 py-3 text-center">
                        <span className="block text-slate-900 dark:text-slate-100">{r.name}</span>
                        <span className="text-[10px] font-normal text-slate-400">
                          {(r.permissions ?? []).length}/{permissions.length} active
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {groupedFilteredPermissions.map(([moduleName, modPerms]) => (
                    <FragmentGroup
                      key={moduleName}
                      moduleName={moduleName}
                      modPerms={modPerms}
                      roles={roles}
                      savingCellKey={savingCellKey}
                      isOwnerProtectedCell={isOwnerProtectedCell}
                      onToggle={handleTogglePermission}
                      onToggleModule={handleToggleModuleForRole}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent RBAC Security Activity Feed */}
      <Card className="rounded-2xl">
        <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/60">
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <CardTitle className="text-base">Recent RBAC Security Activity</CardTitle>
              <CardDescription>
                Live audit trail of role creations, permission edits, assignments, and revocations
              </CardDescription>
            </div>
          </div>
          <Link href="/audit-logs">
            <Button variant="ghost" size="sm">
              Full Audit Logs
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </Link>
        </CardHeader>
        <CardContent className="pt-4">
          {rbacAuditLogs.length === 0 ? (
            <p className="text-xs text-slate-500">
              No recent role or permission changes recorded yet.
            </p>
          ) : (
            <div className="grid gap-2.5 md:grid-cols-2">
              {rbacAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 p-3 text-xs dark:border-slate-800"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant={
                          log.action_type === 'DELETE'
                            ? 'danger'
                            : log.action_type === 'CREATE'
                            ? 'success'
                            : 'info'
                        }
                        className="text-[10px]"
                      >
                        {log.action_type}
                      </Badge>
                      <span className="font-semibold">{log.entity_name}</span>
                      <span className="truncate text-slate-500">
                        · {log.user_name || 'System'}
                      </span>
                    </div>
                    <p className="truncate font-mono text-[11px] text-slate-500">
                      {JSON.stringify(log.change_details || {})}
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400">
                    {formatDate(log.created_at, 'dd MMM, HH:mm')}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Accessible Create / Edit / Clone Role Modal Dialog */}
      {showRoleModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="rbac-role-modal-title"
          onClick={() => setShowRoleModal(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
          >
            {/* Sticky Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="rbac-role-modal-title"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    {editingRole ? `Edit Role: ${editingRole.name}` : 'Create Custom Pharmacy Role'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Define role identity and select module capabilities
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close modal"
                onClick={() => setShowRoleModal(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Scrollable Modal Body */}
            <form
              id="rbac-role-form"
              onSubmit={handleSaveRoleModal}
              className="flex-1 space-y-5 overflow-y-auto p-6"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="role-name">Role Name *</Label>
                  <Input
                    id="role-name"
                    value={roleName}
                    onChange={(e) => setRoleName(e.target.value)}
                    placeholder="e.g. Shift Manager"
                    required
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="role-desc">Description</Label>
                  <Input
                    id="role-desc"
                    value={roleDesc}
                    onChange={(e) => setRoleDesc(e.target.value)}
                    placeholder="POS overrides, stock receiving & verification"
                  />
                </div>
              </div>

              {/* Quick Presets */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Quick Capability Presets ({modalPermIds.length}/{permissions.length} selected)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {['Manager', 'Pharmacist', 'Cashier', 'Inventory', 'ALL', 'CLEAR'].map(
                      (preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => applyPresetToModal(preset)}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-teal-500 hover:bg-teal-50 hover:text-teal-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                        >
                          {preset}
                        </button>
                      )
                    )}
                  </div>
                </div>

                {/* Module Grouped Permission Checkboxes */}
                <div className="grid gap-3 sm:grid-cols-2">
                  {groupedAllPermissions.map(([modName, modPerms]) => (
                    <div
                      key={modName}
                      className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/40 p-3 dark:border-slate-800 dark:bg-slate-900/40"
                    >
                      <p className="text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
                        {modName}
                      </p>
                      <div className="space-y-1.5">
                        {modPerms.map((p) => {
                          const checked = modalPermIds.includes(p.id);
                          const lockedOwnerPerm = editingRole
                            ? isOwnerProtectedCell(editingRole, p.id)
                            : false;
                          return (
                            <label
                              key={p.id}
                              className={`flex cursor-pointer items-start justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs transition-colors ${
                                checked
                                  ? 'border-teal-500/60 bg-teal-50/70 dark:bg-teal-950/30'
                                  : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950'
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="font-mono font-semibold">{p.permission_key}</p>
                                <p className="text-[11px] text-slate-500">{p.description}</p>
                              </div>
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={lockedOwnerPerm}
                                onChange={(e) =>
                                  setModalPermIds((prev) =>
                                    e.target.checked
                                      ? [...prev, p.id]
                                      : prev.filter((id) => id !== p.id)
                                  )
                                }
                                className="mt-0.5 h-4 w-4 shrink-0 accent-teal-600"
                              />
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </form>

            {/* Sticky Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
              <Button type="button" variant="outline" onClick={() => setShowRoleModal(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="rbac-role-form"
                disabled={creating || updating}
                className="bg-teal-600 text-white hover:bg-teal-500"
              >
                {creating || updating
                  ? 'Saving Role...'
                  : editingRole
                  ? 'Save Changes'
                  : 'Create Role'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function FragmentGroup({
  moduleName,
  modPerms,
  roles,
  savingCellKey,
  isOwnerProtectedCell,
  onToggle,
  onToggleModule,
}: {
  moduleName: string;
  modPerms: Permission[];
  roles: Role[];
  savingCellKey: string | null;
  isOwnerProtectedCell: (role: Role, permId: string) => boolean;
  onToggle: (role: Role, currentIds: string[], perm: Permission) => void;
  onToggleModule: (role: Role, modName: string, modPerms: Permission[]) => void;
}) {
  return (
    <>
      <tr className="bg-slate-50/90 dark:bg-slate-900/80">
        <td className="px-4 py-2 text-[11px] font-bold uppercase tracking-wider text-teal-700 dark:text-teal-300">
          {moduleName} Module ({modPerms.length})
        </td>
        {roles.map((r) => {
          const currentIds = (r.permissions ?? []).map((p) => p.id);
          const countInMod = modPerms.filter((p) => currentIds.includes(p.id)).length;
          const allInMod = countInMod === modPerms.length;
          const isSavingMod = savingCellKey === `mod:${r.id}:${moduleName}`;
          return (
            <td key={r.id} className="px-3 py-2 text-center">
              <button
                type="button"
                disabled={Boolean(savingCellKey)}
                onClick={() => onToggleModule(r, moduleName, modPerms)}
                title={`Toggle all ${moduleName} permissions for ${r.name}`}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                  allInMod
                    ? 'bg-teal-600 text-white hover:bg-teal-500'
                    : countInMod > 0
                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-slate-200/80 text-slate-600 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {isSavingMod ? (
                  <RefreshCw className="h-2.5 w-2.5 animate-spin" />
                ) : allInMod ? (
                  `All (${countInMod}/${modPerms.length})`
                ) : countInMod > 0 ? (
                  `Partial (${countInMod}/${modPerms.length})`
                ) : (
                  `None (0/${modPerms.length})`
                )}
              </button>
            </td>
          );
        })}
      </tr>
      {modPerms.map((perm) => (
        <tr key={perm.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
          <td className="px-4 py-3">
            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {perm.permission_key}
            </p>
            <p className="text-[11px] text-slate-500">{perm.description}</p>
          </td>
          {roles.map((r) => {
            const rolePermIds = (r.permissions ?? []).map((p) => p.id);
            const checked = rolePermIds.includes(perm.id);
            const isSaving = savingCellKey === `${r.id}:${perm.id}`;
            const protectedCell = isOwnerProtectedCell(r, perm.id);

            return (
              <td key={r.id} className="px-3 py-2.5 text-center">
                <button
                  type="button"
                  disabled={Boolean(savingCellKey) || protectedCell}
                  onClick={() => onToggle(r, rolePermIds, perm)}
                  title={
                    protectedCell
                      ? 'Owner must retain rbac.manage_roles'
                      : `${checked ? 'Revoke' : 'Grant'} ${perm.permission_key} for ${r.name}`
                  }
                  aria-label={`${perm.permission_key} for ${r.name}`}
                  className={`inline-flex h-8 min-w-[82px] items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-semibold transition-all ${
                    protectedCell
                      ? 'cursor-not-allowed bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-900'
                      : checked
                      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900'
                      : 'border border-slate-200 bg-white text-slate-400 hover:border-slate-300 hover:text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:hover:text-slate-200'
                  }`}
                >
                  {isSaving ? (
                    <RefreshCw className="h-3 w-3 animate-spin" />
                  ) : protectedCell ? (
                    <>
                      <Lock className="h-3 w-3" />
                      Locked
                    </>
                  ) : checked ? (
                    <>
                      <Check className="h-3.5 w-3.5" />
                      Allowed
                    </>
                  ) : (
                    'Denied'
                  )}
                </button>
              </td>
            );
          })}
        </tr>
      ))}
    </>
  );
}
