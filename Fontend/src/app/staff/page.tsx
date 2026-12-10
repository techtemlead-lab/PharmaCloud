'use client';

import type { ColumnDef } from '@tanstack/react-table';
import { Plus, UserCog, X } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { DataTable } from '@/components/ui/data-table';
import { Input } from '@/components/ui/input';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useAssignUserRoleMutation,
  useCreateUserMutation,
  useGetBranchesQuery,
  useGetRolesQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
} from '@/store/api/pharmacyApi';
import type { User, UserType } from '@/types/schema';

export default function StaffPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth);
  const isSuperAdmin = role === 'SUPER_ADMIN';
  const activeTenantId = useAppSelector((state) => state.workspace.activeTenantId);

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: !isSuperAdmin });
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const effectiveTenantId = isSuperAdmin
    ? selectedTenantId || tenants[0]?.id || ''
    : activeTenantId;

  const { data: users = [], isLoading } = useGetUsersQuery(effectiveTenantId, {
    skip: !effectiveTenantId,
  });
  const { data: branches = [] } = useGetBranchesQuery(effectiveTenantId, {
    skip: !effectiveTenantId,
  });
  const { data: roles = [] } = useGetRolesQuery(effectiveTenantId, {
    skip: !effectiveTenantId,
  });
  const [createUser, { isLoading: creating }] = useCreateUserMutation();
  const [assignUserRole, { isLoading: assigning }] = useAssignUserRoleMutation();

  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    if (!showForm) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowForm(false);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showForm]);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('Staff@1234');
  const [userType, setUserType] = useState<UserType>('PHARMACIST');
  const [specialty, setSpecialty] = useState('');
  const [qualification, setQualification] = useState('');
  const [consultationFee, setConsultationFee] = useState('500.00');
  const [availableDays, setAvailableDays] = useState('Sun,Mon,Tue,Wed,Thu');
  const [branchId, setBranchId] = useState('');
  const [initialRoleId, setInitialRoleId] = useState('');
  const [roleChoiceByUser, setRoleChoiceByUser] = useState<Record<string, string>>({});

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!effectiveTenantId) {
      toast.error('Select a pharmacy tenant first.');
      return;
    }
    try {
      const created = await createUser({
        tenant: effectiveTenantId,
        branch: branchId || branches[0]?.id || null,
        full_name: fullName.trim(),
        email: email.trim(),
        phone: phone.trim(),
        password,
        user_type: userType,
        ...(userType === 'DOCTOR'
          ? {
              specialty: specialty.trim(),
              qualification: qualification.trim(),
              consultation_fee: consultationFee.trim() || '500.00',
              available_days: availableDays.trim() || 'Sun,Mon,Tue,Wed,Thu',
            }
          : {}),
      }).unwrap();

      if (initialRoleId) {
        await assignUserRole({ user: created.id, role: initialRoleId }).unwrap();
      }
      toast.success(`Team member "${fullName.trim()}" added.`);
      setFullName('');
      setEmail('');
      setPhone('');
      setShowForm(false);
    } catch (err) {
      const msg = (err as { message?: string })?.message;
      toast.error(
        msg && msg.trim()
          ? msg
          : 'Could not create user. Verify email uniqueness and plan user quota.'
      );
    }
  };

  const handleAssignRole = async (userId: string) => {
    const roleId = roleChoiceByUser[userId] || roles[0]?.id;
    if (!roleId) {
      toast.error('Select a role to assign.');
      return;
    }
    try {
      await assignUserRole({ user: userId, role: roleId }).unwrap();
      toast.success('RBAC role assigned to team member.');
    } catch (err) {
      const msg = (err as { message?: string })?.message;
      toast.error(msg && msg.trim() ? msg : 'Failed to assign role.');
    }
  };

  const columns: ColumnDef<User, unknown>[] = [
    {
      accessorKey: 'full_name',
      header: 'Name',
      cell: ({ row }) => (
        <div>
          <p className="font-semibold">{row.original.full_name}</p>
          <p className="text-xs text-slate-500">{row.original.email}</p>
        </div>
      ),
    },
    {
      accessorKey: 'user_type',
      header: 'Account Type',
      cell: ({ row }) => (
        <Badge variant={row.original.user_type === 'DOCTOR' ? 'info' : 'default'}>
          {row.original.user_type}
        </Badge>
      ),
    },
    {
      accessorKey: 'branch_name',
      header: 'Branch',
      cell: ({ row }) => (
        <span className="text-xs">{row.original.branch_name || 'All Branches'}</span>
      ),
    },
    {
      accessorKey: 'roles',
      header: 'Assigned RBAC Roles',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.roles.length === 0 ? (
            <span className="text-xs text-slate-400">None</span>
          ) : (
            row.original.roles.map((r) => (
              <Badge key={r.id} variant="success">
                {r.name}
              </Badge>
            ))
          )}
        </div>
      ),
    },
    {
      accessorKey: 'last_login_at',
      header: 'Last Login',
      cell: ({ row }) => (
        <span className="text-xs text-slate-500">{formatDate(row.original.last_login_at)}</span>
      ),
    },
    {
      id: 'assign',
      header: 'Assign Role',
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <select
            value={roleChoiceByUser[row.original.id] ?? roles[0]?.id ?? ''}
            onChange={(e) =>
              setRoleChoiceByUser((prev) => ({
                ...prev,
                [row.original.id]: e.target.value,
              }))
            }
            className="h-8 rounded-md border border-slate-200 bg-white px-2 text-xs dark:border-slate-800 dark:bg-slate-900"
          >
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="outline"
            disabled={assigning || roles.length === 0}
            onClick={() => handleAssignRole(row.original.id)}
          >
            Assign
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="info">Team &amp; Clinical Directory</Badge>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">Staff &amp; Doctors</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Create pharmacists, cashiers, managers, and telemedicine doctors and bind RBAC roles.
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
          <Button size="sm" onClick={() => setShowForm(true)}>
            <Plus className="h-4 w-4" />
            Add Staff / Doctor
          </Button>
        </div>
      </div>

      {/* Accessible Modal Dialog: Onboard Staff / Doctor */}
      {showForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-staff-modal-title"
          onClick={() => setShowForm(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-950"
          >
            {/* Sticky Modal Header */}
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
                  <UserCog className="h-5 w-5" />
                </div>
                <div>
                  <h2
                    id="add-staff-modal-title"
                    className="text-base font-bold text-slate-900 dark:text-white"
                  >
                    Onboard Pharmacy Staff or Doctor
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Create a pharmacist, cashier, manager, or doctor account and bind branch &amp; RBAC role
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close modal"
                onClick={() => setShowForm(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Scrollable Modal Body */}
            <form
              id="add-staff-form"
              onSubmit={handleCreateUser}
              className="grid flex-1 gap-4 overflow-y-auto p-6 sm:grid-cols-2"
            >
              <div>
                <label className="mb-1 block text-xs font-medium">Full Name *</label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Farhana Rahman"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Email *</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="staff@pharmacy.com"
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Phone *</label>
                <Input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+8801711..."
                  required
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Role Type</label>
                <select
                  value={userType}
                  onChange={(e) => setUserType(e.target.value as UserType)}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="MANAGER">Manager</option>
                  <option value="PHARMACIST">Pharmacist</option>
                  <option value="CASHIER">Cashier</option>
                  <option value="DOCTOR">Doctor</option>
                  <option value="STAFF">Staff</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Assigned Branch</label>
                <select
                  value={branchId}
                  onChange={(e) => setBranchId(e.target.value)}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="">All / Primary Branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium">Initial RBAC Role</label>
                <select
                  value={initialRoleId}
                  onChange={(e) => setInitialRoleId(e.target.value)}
                  className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <option value="">Optional...</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium">Temporary Password *</label>
                <Input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              {userType === 'DOCTOR' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Medical Specialty</label>
                    <Input
                      value={specialty}
                      onChange={(e) => setSpecialty(e.target.value)}
                      placeholder="e.g. Cardiology & Hypertension"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Qualification / Degree</label>
                    <Input
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      placeholder="e.g. MBBS, FCPS (Medicine)"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Consultation Fee</label>
                    <Input
                      value={consultationFee}
                      onChange={(e) => setConsultationFee(e.target.value)}
                      placeholder="500.00"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium">Available Clinic Days</label>
                    <Input
                      value={availableDays}
                      onChange={(e) => setAvailableDays(e.target.value)}
                      placeholder="Sun,Mon,Tue,Wed,Thu"
                    />
                  </div>
                </>
              )}
            </form>

            {/* Sticky Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 border-t border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-900/80">
              <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                form="add-staff-form"
                disabled={creating}
                className="bg-teal-600 text-white hover:bg-teal-500"
              >
                {creating ? 'Creating...' : 'Create Team Account'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Staff &amp; Doctors ({users.length})</CardTitle>
          <CardDescription>Active personnel across branches</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="text-sm text-slate-500">Loading staff accounts...</p>
          ) : (
            <DataTable
              columns={columns}
              data={users}
              searchPlaceholder="Search staff, email, or user type..."
              exportFilename="staff-directory"
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
