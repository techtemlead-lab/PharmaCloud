'use client';

import { DoctorDashboard } from '@/components/dashboard/DoctorDashboard';
import { PatientDashboard } from '@/components/dashboard/PatientDashboard';
import { PharmacyOwnerDashboard } from '@/components/dashboard/PharmacyOwnerDashboard';
import { SuperAdminDashboard } from '@/components/dashboard/SuperAdminDashboard';
import { getVerifiedPortalRole } from '@/lib/rbac';
import { useAppSelector } from '@/store';

export default function DashboardPage() {
  const auth = useAppSelector((state) => state.auth);
  const role = getVerifiedPortalRole(auth);

  if (!auth.hydrated || !auth.verified || !auth.isAuthenticated || !role) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  if (role === 'SUPER_ADMIN') {
    return <SuperAdminDashboard />;
  }
  if (role === 'DOCTOR') {
    return <DoctorDashboard />;
  }
  if (role === 'PATIENT') {
    return <PatientDashboard />;
  }
  return <PharmacyOwnerDashboard />;
}
