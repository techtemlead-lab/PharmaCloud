import type { ActivePortal } from '@/store/slices/workspaceSlice';
import type { AuthActorType } from '@/store/slices/authSlice';

export type EffectivePortalRole =
  | 'SUPER_ADMIN'
  | 'PHARMACY_OWNER'
  | 'STAFF'
  | 'DOCTOR'
  | 'PATIENT';

interface AuthSliceLike {
  isAuthenticated: boolean;
  actorType: AuthActorType | null;
  user: Record<string, unknown> | null;
}

/**
 * Derive authoritative role ONLY from a verified authenticated session.
 * Never falls back to preview/mock workspace roles.
 */
export function getVerifiedPortalRole(
  auth: AuthSliceLike & { accessToken?: string | null; verified?: boolean }
): EffectivePortalRole | null {
  if (!auth.isAuthenticated || !auth.actorType) {
    return null;
  }
  if (auth.actorType === 'SUPER_ADMIN') return 'SUPER_ADMIN';
  if (auth.actorType === 'PATIENT') return 'PATIENT';
  if (auth.actorType === 'STAFF') {
    const userType = String(auth.user?.user_type || '').toUpperCase();
    if (userType === 'DOCTOR') return 'DOCTOR';
    if (userType === 'OWNER' || userType === 'MANAGER') return 'PHARMACY_OWNER';
    return 'STAFF';
  }
  return null;
}

/**
 * Returns authenticated role when signed in, or a non-privileged fallback for safe display.
 * Never elevates an unauthenticated caller to SUPER_ADMIN or PHARMACY_OWNER.
 */
export function getEffectivePortalRole(
  auth: AuthSliceLike,
  fallbackPortal?: ActivePortal
): EffectivePortalRole {
  const verified = getVerifiedPortalRole(auth);
  if (verified) return verified;

  if (fallbackPortal === 'DOCTOR') return 'DOCTOR';
  if (fallbackPortal === 'PATIENT') return 'PATIENT';
  return 'PATIENT';
}

export function normalizePathname(pathname: string): string {
  const clean = (pathname || '/').split('?')[0].trim();
  if (clean.length > 1 && clean.endsWith('/')) {
    return clean.slice(0, -1);
  }
  return clean || '/';
}

const PUBLIC_EXACT_ROUTES = new Set([
  '/',
  '/login',
  '/register',
  '/signup',
  '/access-denied',
  '/billing/payment-result',
  '/project/dev',
]);

export function isPublicRoute(pathname: string): boolean {
  const p = normalizePathname(pathname);
  if (PUBLIC_EXACT_ROUTES.has(p)) return true;
  if (
    p === '/medicines' ||
    p.startsWith('/medicines/') ||
    p === '/doctors' ||
    p.startsWith('/doctors/') ||
    p === '/track-order' ||
    p.startsWith('/track-order/') ||
    p.startsWith('/t/') ||
    p.startsWith('/storefront/') ||
    p.startsWith('/billing/payment-result/')
  ) {
    return true;
  }
  return false;
}

const KNOWN_DASHBOARD_EXACT_ROUTES = new Set([
  '/dashboard',
  '/notifications',
  '/monitoring',
  '/system-health',
  '/subscriptions',
  '/subscribers',
  '/billing',
  '/payment-gateways',
  '/tenants',
  '/branding',
  '/branches',
  '/staff',
  '/rbac',
  '/audit-logs',
  '/pos',
  '/pos/orders',
  '/pos/purchases',
  '/finance',
  '/finance/expenses',
  '/finance/supplier-ledger',
  '/finance/patient-dues',
  '/finance/shift-closing',
  '/inventory',
  '/inventory/adjustments',
  '/inventory/transfers',
  '/inventory/medicines',
  '/inventory/categories',
  '/inventory/racks',
  '/inventory/suppliers',
  '/patients',
  '/telemedicine',
  '/telemedicine/erx',
  '/chat',
  '/doctor/schedule',
  '/doctor/erx',
  '/doctor/earnings',
  '/doctor/profile',
  '/patient-portal',
  '/patient-portal/doctors',
  '/patient-portal/prescriptions',
  '/patient-portal/courses',
  '/patient-portal/orders',
  '/patient-portal/my-orders',
]);

export function isKnownDashboardRoute(pathname: string): boolean {
  const p = normalizePathname(pathname);
  if (KNOWN_DASHBOARD_EXACT_ROUTES.has(p)) return true;
  if (/^\/monitoring\/[^/]+$/.test(p)) return true;
  return false;
}

export function getExpectedPortalForRoute(pathname: string): AuthActorType {
  const p = normalizePathname(pathname);
  if (p === '/patient-portal' || p.startsWith('/patient-portal/')) {
    return 'PATIENT';
  }
  if (
    p === '/monitoring' ||
    p.startsWith('/monitoring/') ||
    p === '/system-health' ||
    p === '/subscribers' ||
    p === '/tenants'
  ) {
    return 'SUPER_ADMIN';
  }
  return 'STAFF';
}

export function getRequiredRoleLabelForRoute(pathname: string): string {
  const p = normalizePathname(pathname);
  if (p === '/patient-portal' || p.startsWith('/patient-portal/')) {
    return 'Patient Account';
  }
  if (
    p === '/monitoring' ||
    p.startsWith('/monitoring/') ||
    p === '/system-health' ||
    p === '/subscribers' ||
    p === '/tenants'
  ) {
    return 'SaaS Owner (Super Admin)';
  }
  if (p === '/doctor' || p.startsWith('/doctor/')) {
    return 'Doctor';
  }
  if (
    p === '/branding' ||
    p === '/branches' ||
    p === '/staff' ||
    p === '/rbac' ||
    p === '/audit-logs' ||
    p === '/subscriptions' ||
    p === '/billing' ||
    p === '/payment-gateways'
  ) {
    return 'Pharmacy Owner / SaaS Owner';
  }
  return 'Authorized Pharmacy Staff';
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function hasAnyPermission(permissions: string[], requiredKeys: string[]): boolean {
  if (permissions.includes('*')) return true;
  return requiredKeys.some((key) => permissions.includes(key));
}

export function canAccessRoute(
  role: EffectivePortalRole | null | undefined,
  pathname: string,
  permissions?: string[]
): boolean {
  const p = normalizePathname(pathname);
  if (isPublicRoute(p)) {
    return true;
  }
  if (!role) {
    return false;
  }

  const isCommonAuthedRoute =
    p === '/dashboard' || matchesPrefix(p, '/notifications') || matchesPrefix(p, '/chat');

  if (isCommonAuthedRoute) {
    return true;
  }

  switch (role) {
    case 'PATIENT':
      return matchesPrefix(p, '/patient-portal');

    case 'DOCTOR':
      return (
        matchesPrefix(p, '/doctor') ||
        matchesPrefix(p, '/telemedicine') ||
        matchesPrefix(p, '/patients')
      );

    case 'SUPER_ADMIN':
      if (matchesPrefix(p, '/patient-portal') || matchesPrefix(p, '/doctor')) {
        return false;
      }
      return (
        matchesPrefix(p, '/monitoring') ||
        matchesPrefix(p, '/system-health') ||
        matchesPrefix(p, '/subscriptions') ||
        matchesPrefix(p, '/subscribers') ||
        matchesPrefix(p, '/billing') ||
        matchesPrefix(p, '/payment-gateways') ||
        matchesPrefix(p, '/tenants') ||
        matchesPrefix(p, '/branding') ||
        matchesPrefix(p, '/branches') ||
        matchesPrefix(p, '/staff') ||
        matchesPrefix(p, '/rbac') ||
        matchesPrefix(p, '/audit-logs') ||
        matchesPrefix(p, '/inventory') ||
        matchesPrefix(p, '/patients') ||
        matchesPrefix(p, '/telemedicine') ||
        matchesPrefix(p, '/pos') ||
        matchesPrefix(p, '/finance')
      );

    case 'PHARMACY_OWNER':
      if (
        matchesPrefix(p, '/patient-portal') ||
        matchesPrefix(p, '/doctor') ||
        matchesPrefix(p, '/subscribers') ||
        matchesPrefix(p, '/monitoring') ||
        matchesPrefix(p, '/system-health') ||
        matchesPrefix(p, '/tenants')
      ) {
        return false;
      }
      return (
        matchesPrefix(p, '/pos') ||
        matchesPrefix(p, '/inventory') ||
        matchesPrefix(p, '/patients') ||
        matchesPrefix(p, '/telemedicine') ||
        matchesPrefix(p, '/branding') ||
        matchesPrefix(p, '/branches') ||
        matchesPrefix(p, '/staff') ||
        matchesPrefix(p, '/rbac') ||
        matchesPrefix(p, '/audit-logs') ||
        matchesPrefix(p, '/subscriptions') ||
        matchesPrefix(p, '/billing') ||
        matchesPrefix(p, '/payment-gateways') ||
        matchesPrefix(p, '/finance')
      );

    case 'STAFF': {
      if (
        matchesPrefix(p, '/patient-portal') ||
        matchesPrefix(p, '/doctor') ||
        matchesPrefix(p, '/subscribers') ||
        matchesPrefix(p, '/monitoring') ||
        matchesPrefix(p, '/system-health') ||
        matchesPrefix(p, '/tenants')
      ) {
        return false;
      }
      if (!permissions) {
        return (
          matchesPrefix(p, '/pos') ||
          matchesPrefix(p, '/finance') ||
          matchesPrefix(p, '/inventory') ||
          matchesPrefix(p, '/patients') ||
          matchesPrefix(p, '/telemedicine')
        );
      }
      if (matchesPrefix(p, '/pos')) {
        return hasAnyPermission(permissions, ['pos.create_sale']);
      }
      if (matchesPrefix(p, '/finance')) {
        return hasAnyPermission(permissions, ['pos.create_sale', 'inventory.manage_stock']);
      }
      if (matchesPrefix(p, '/inventory')) {
        return hasAnyPermission(permissions, ['inventory.manage_stock', 'inventory.edit_rack']);
      }
      if (matchesPrefix(p, '/patients')) {
        return hasAnyPermission(permissions, ['patients.manage']);
      }
      if (matchesPrefix(p, '/telemedicine')) {
        return hasAnyPermission(permissions, [
          'telemedicine.consult',
          'prescriptions.verify',
          'patients.manage',
        ]);
      }
      return false;
    }

    default:
      return false;
  }
}

export const ROLE_META: Record<
  EffectivePortalRole,
  { label: string; subtitle: string; badgeVariant: 'info' | 'success' | 'warning' | 'outline' }
> = {
  SUPER_ADMIN: {
    label: 'SaaS Owner',
    subtitle: 'Platform Control',
    badgeVariant: 'info',
  },
  PHARMACY_OWNER: {
    label: 'Pharmacy Owner',
    subtitle: 'Store Operations',
    badgeVariant: 'success',
  },
  STAFF: {
    label: 'Pharmacy Staff',
    subtitle: 'POS & Dispensing',
    badgeVariant: 'outline',
  },
  DOCTOR: {
    label: 'Doctor',
    subtitle: 'Telemedicine & E-Rx',
    badgeVariant: 'info',
  },
  PATIENT: {
    label: 'Patient',
    subtitle: 'My Health Portal',
    badgeVariant: 'warning',
  },
};
