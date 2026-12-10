'use client';

import Cookies from 'js-cookie';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  Boxes,
  Building2,
  CalendarCheck2,
  CalendarClock,
  ChevronDown,
  CreditCard,
  ExternalLink,
  FileText,
  FolderTree,
  GitBranch,
  Globe,
  HeartPulse,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  MessageSquare,
  Moon,
  Package,
  PackageMinus,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Pill,
  Receipt,
  ScrollText,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Stethoscope,
  Sun,
  TrendingUp,
  Truck,
  UserCog,
  Users,
  Video,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { classifyNotification } from '@/lib/notifications';
import {
  canAccessRoute,
  getExpectedPortalForRoute,
  getVerifiedPortalRole,
  isKnownDashboardRoute,
  isPublicRoute,
  ROLE_META,
  type EffectivePortalRole,
} from '@/lib/rbac';
import { getTenantDisplayHost, getTenantStorefrontUrl } from '@/lib/subdomain';
import { cn } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import {
  pharmacyApi,
  useGetBranchesQuery,
  useGetPatientPortalOverviewQuery,
  useGetSmartNotificationsQuery,
  useGetTenantsQuery,
  useLogoutMutation,
  useMarkStaffNotificationReadMutation,
  usePatientMarkNotificationReadMutation,
} from '@/store/api/pharmacyApi';
import { clearCredentials } from '@/store/slices/authSlice';
import {
  setActiveBranch,
  setActiveTenant,
  toggleSidebar,
} from '@/store/slices/workspaceSlice';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
  feature?: string;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

function getNavGroupsForRole(role: EffectivePortalRole): NavGroup[] {
  if (role === 'SUPER_ADMIN') {
    return [
      {
        label: 'Platform Control',
        items: [
          { href: '/dashboard', label: 'SaaS Dashboard', icon: LayoutDashboard },
          { href: '/notifications', label: 'Notifications', icon: Bell },
          { href: '/monitoring', label: 'Global Monitoring', icon: Sparkles },
          { href: '/system-health', label: 'System Health & Logs', icon: Activity },
        ],
      },
      {
        label: 'Monetization & Plans',
        items: [
          { href: '/subscriptions', label: 'Subscription Plans', icon: CreditCard },
          { href: '/subscribers', label: 'Subscribers', icon: Users },
          { href: '/billing', label: 'Billing & Invoices', icon: ScrollText },
          { href: '/finance', label: 'SaaS Profit & Revenue', icon: TrendingUp },
          { href: '/payment-gateways', label: 'Payment Gateways', icon: Wallet },
        ],
      },
      {
        label: 'Tenants & Governance',
        items: [
          { href: '/tenants', label: 'Tenants', icon: Building2 },
          { href: '/branding', label: 'Subdomain & Branding', icon: Globe },
          { href: '/branches', label: 'Branches', icon: GitBranch },
          { href: '/staff', label: 'Staff & Doctors', icon: UserCog },
          { href: '/rbac', label: 'RBAC Matrix', icon: ShieldCheck },
          { href: '/audit-logs', label: 'Audit Logs', icon: FileText },
        ],
      },
    ];
  }

  if (role === 'DOCTOR') {
    return [
      {
        label: 'Overview',
        items: [
          { href: '/dashboard', label: 'Doctor Dashboard', icon: LayoutDashboard },
          { href: '/notifications', label: 'Notifications', icon: Bell },
        ],
      },
      {
        label: 'Consultations',
        items: [
          { href: '/telemedicine', label: 'Appointments & Queue', icon: Video },
          { href: '/doctor/schedule', label: 'Schedule & Calendar', icon: CalendarClock },
          { href: '/chat', label: 'Live Patient Chat', icon: MessageSquare },
        ],
      },
      {
        label: 'Clinical Care',
        items: [
          { href: '/doctor/erx', label: 'E-Rx & Lab Orders', icon: FileText },
          { href: '/patients', label: 'Patients & Courses', icon: Users },
        ],
      },
      {
        label: 'Practice & Profile',
        items: [
          { href: '/doctor/earnings', label: 'Earnings & Analytics', icon: Wallet },
          { href: '/doctor/profile', label: 'My Clinical Profile', icon: Stethoscope },
        ],
      },
    ];
  }

  if (role === 'PATIENT') {
    return [
      {
        label: 'Overview',
        items: [
          { href: '/dashboard', label: 'Patient Dashboard', icon: LayoutDashboard },
          { href: '/notifications', label: 'Notifications', icon: Bell },
          { href: '/patient-portal', label: 'Health Profile & Alerts', icon: HeartPulse },
        ],
      },
      {
        label: 'Care & Prescriptions',
        items: [
          { href: '/patient-portal/doctors', label: 'Doctors & Appointments', icon: Stethoscope },
          { href: '/patient-portal/prescriptions', label: 'E-Rx & Prescriptions', icon: FileText },
          { href: '/patient-portal/courses', label: 'Daily Dose Tracker', icon: CalendarCheck2 },
          { href: '/chat', label: 'Doctor Live Chat', icon: MessageSquare },
        ],
      },
      {
        label: 'Pharmacy Store',
        items: [
          { href: '/patient-portal/orders', label: 'Order Medicines Store', icon: ShoppingBag },
          { href: '/patient-portal/my-orders', label: 'My Orders & Tracking', icon: Truck },
        ],
      },
    ];
  }

  if (role === 'STAFF') {
    return [
      {
        label: 'Overview',
        items: [
          { href: '/dashboard', label: 'Staff Dashboard', icon: LayoutDashboard },
          { href: '/notifications', label: 'Notifications', icon: Bell },
        ],
      },
      {
        label: 'Counter & Inventory',
        items: [
          { href: '/pos', label: 'POS Billing & Rack', icon: ShoppingCart },
          { href: '/pos/orders', label: 'Online & Counter Orders', icon: Receipt },
          { href: '/pos/purchases', label: 'Purchase & Stock-In', icon: PackagePlus },
          { href: '/inventory', label: 'Inventory & Rack Map', icon: Package },
          { href: '/inventory/adjustments', label: 'Stock Adjustments', icon: PackageMinus },
          { href: '/inventory/transfers', label: 'Branch Transfers', icon: ArrowLeftRight },
        ],
      },
      {
        label: 'Finance & Accounting',
        items: [
          { href: '/finance', label: 'P&L & Reports', icon: Sparkles },
          { href: '/finance/expenses', label: 'Expenses', icon: Receipt },
          { href: '/finance/supplier-ledger', label: 'Supplier Ledger', icon: Truck },
          { href: '/finance/patient-dues', label: 'Patient Baki Due', icon: Users },
          { href: '/finance/shift-closing', label: 'Shift Closing', icon: Wallet },
        ],
      },
      {
        label: 'Patients & Clinical',
        items: [
          { href: '/patients', label: 'Patients, Courses & Rx', icon: Users },
          { href: '/telemedicine', label: 'Appointments & Queue', icon: Video, feature: 'telemedicine' },
          { href: '/telemedicine/erx', label: 'Issued E-Prescriptions', icon: FileText, feature: 'telemedicine' },
          { href: '/chat', label: 'Live Chat', icon: MessageSquare },
        ],
      },
    ];
  }

  // PHARMACY_OWNER
  return [
    {
      label: 'Overview',
      items: [
        { href: '/dashboard', label: 'Pharmacy Dashboard', icon: LayoutDashboard },
        { href: '/notifications', label: 'Notifications', icon: Bell },
      ],
    },
    {
      label: 'Counter & Inventory',
      items: [
        { href: '/pos', label: 'POS Billing & Rack', icon: ShoppingCart },
        { href: '/pos/orders', label: 'Online & Counter Orders', icon: Receipt },
        { href: '/pos/purchases', label: 'Purchase & Stock-In', icon: PackagePlus },
        { href: '/inventory', label: 'Stock Batches & Rack Map', icon: Package },
        { href: '/inventory/adjustments', label: 'Stock Adjustments', icon: PackageMinus },
        { href: '/inventory/transfers', label: 'Branch Transfers', icon: ArrowLeftRight },
        { href: '/inventory/medicines', label: 'Medicines Catalog', icon: Pill },
        { href: '/inventory/categories', label: 'Categories', icon: FolderTree },
        { href: '/inventory/racks', label: 'Physical Racks', icon: Boxes },
        { href: '/inventory/suppliers', label: 'Suppliers', icon: Truck },
      ],
    },
    {
      label: 'Finance & Accounting',
      items: [
        { href: '/finance', label: 'P&L & Financial Reports', icon: Sparkles },
        { href: '/finance/expenses', label: 'Operating Expenses', icon: Receipt },
        { href: '/finance/supplier-ledger', label: 'Supplier Ledger & Due', icon: Truck },
        { href: '/finance/patient-dues', label: 'Patient Baki Ledger', icon: Users },
        { href: '/finance/shift-closing', label: 'Cashier Shift Closing', icon: Wallet },
      ],
    },
    {
      label: 'Patients & Clinical',
      items: [
        { href: '/patients', label: 'Patients, Courses & Rx', icon: Users },
        { href: '/telemedicine', label: 'Appointments & Queue', icon: Video, feature: 'telemedicine' },
        { href: '/telemedicine/erx', label: 'Issued E-Prescriptions', icon: FileText, feature: 'telemedicine' },
        { href: '/chat', label: 'Live Chat', icon: MessageSquare },
      ],
    },
    {
      label: 'Pharmacy Settings',
      items: [
        { href: '/branding', label: 'Subdomain & Branding', icon: Globe },
        { href: '/branches', label: 'Branches', icon: GitBranch },
        { href: '/staff', label: 'Staff & Doctors', icon: UserCog },
        { href: '/rbac', label: 'RBAC Matrix', icon: ShieldCheck },
        { href: '/audit-logs', label: 'Audit Logs', icon: ScrollText },
        { href: '/subscriptions', label: 'Subscription Plans', icon: CreditCard },
        { href: '/billing', label: 'Billing & Invoices', icon: FileText },
        { href: '/payment-gateways', label: 'Payment Gateways', icon: Wallet },
      ],
    },
  ];
}

function SidebarNav({
  collapsed,
  pathname,
  role,
  isAuthenticated,
  actorType,
  permissions,
  planFeatures,
  pillLayoutId,
  unreadNotifCount = 0,
  onNavigate,
}: {
  collapsed: boolean;
  pathname: string;
  role: EffectivePortalRole;
  isAuthenticated: boolean;
  actorType: string | null;
  permissions: string[];
  planFeatures: string[];
  pillLayoutId: string;
  unreadNotifCount?: number;
  onNavigate?: () => void;
}) {
  const groups = getNavGroupsForRole(role)
    .map((group) => ({
      ...group,
      items:
        role === 'STAFF'
          ? group.items.filter((item) => canAccessRoute(role, item.href, permissions))
          : group.items,
    }))
    .filter((group) => group.items.length > 0);
  const allHrefs = groups.flatMap((g) => g.items.map((i) => i.href));

  return (
    <nav className="sidebar-scroll flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-3.5">
      {groups.map((group, groupIdx) => (
        <div
          key={group.label}
          className={cn(
            'space-y-1',
            groupIdx > 0 && !collapsed ? 'border-t border-slate-100 pt-3.5 dark:border-slate-800/80' : ''
          )}
        >
          {!collapsed && (
            <p className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400/90 dark:text-slate-500">
              {group.label}
            </p>
          )}
          {group.items.map((item) => {
            const Icon = item.icon;
            const hasMoreSpecificMatch = allHrefs.some(
              (other) =>
                other !== item.href &&
                other.startsWith(`${item.href}/`) &&
                (pathname === other || pathname.startsWith(`${other}/`))
            );
            const isActive =
              !hasMoreSpecificMatch &&
              (pathname === item.href || pathname.startsWith(`${item.href}/`));
            const featureKey = item.feature;
            const isLocked =
              Boolean(featureKey) &&
              isAuthenticated &&
              actorType === 'STAFF' &&
              !planFeatures.includes(featureKey!);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                title={collapsed ? item.label : undefined}
                className={cn(
                  'group relative flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors',
                  collapsed ? 'justify-center px-1.5' : ''
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId={pillLayoutId}
                    transition={{ type: 'spring', bounce: 0.2, duration: 0.36 }}
                    className="absolute inset-0 rounded-xl bg-purple-50/90 ring-1 ring-purple-200/75 dark:bg-purple-950/55 dark:ring-purple-800/60"
                  />
                )}
                <span className="relative z-10 flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all',
                      isActive
                        ? 'bg-purple-600 text-white shadow-xs shadow-purple-600/30 dark:bg-purple-500'
                        : 'bg-slate-100/85 text-slate-500 group-hover:bg-purple-100/80 group-hover:text-purple-700 dark:bg-slate-800/70 dark:text-slate-400 dark:group-hover:bg-purple-950/70 dark:group-hover:text-purple-300'
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.9} />
                    {collapsed && item.href === '/notifications' && unreadNotifCount > 0 && (
                      <span className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-purple-600 ring-2 ring-white dark:ring-slate-950" />
                    )}
                  </span>
                  {!collapsed && (
                    <span
                      className={cn(
                        'truncate text-[13px] tracking-[-0.01em] transition-colors',
                        isActive
                          ? 'font-semibold text-slate-950 dark:text-white'
                          : 'font-medium text-slate-600 group-hover:text-slate-950 dark:text-slate-300 dark:group-hover:text-white'
                      )}
                    >
                      {item.label}
                    </span>
                  )}
                </span>
                {!collapsed && item.href === '/notifications' && unreadNotifCount > 0 && (
                  <span className="relative z-10 inline-flex min-w-5 items-center justify-center rounded-full bg-purple-600 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {unreadNotifCount > 99 ? '99+' : unreadNotifCount}
                  </span>
                )}
                {!collapsed && isLocked && (
                  <Lock className="relative z-10 h-3.5 w-3.5 shrink-0 text-amber-500" />
                )}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

function getUserInitials(label: string): string {
  const parts = label.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<'notifications' | 'profile' | null>(null);
  const navMenuRef = useRef<HTMLDivElement>(null);

  const { activeTenantId, activeBranchId, sidebarCollapsed } = useAppSelector(
    (state) => state.workspace
  );
  const auth = useAppSelector((state) => state.auth);
  const verifiedRole = getVerifiedPortalRole(auth);
  const role: EffectivePortalRole = verifiedRole ?? 'PATIENT';
  const roleMeta = ROLE_META[role];
  const isPublic = isPublicRoute(pathname);
  const isDashboardRoute = isKnownDashboardRoute(pathname);
  const isShellless = isPublic || !isDashboardRoute;
  const routeAllowed = Boolean(
    verifiedRole && canAccessRoute(verifiedRole, pathname, auth.permissions)
  );
  const isReadyVerified =
    mounted &&
    auth.hydrated &&
    auth.verified &&
    auth.isAuthenticated &&
    Boolean(verifiedRole);
  const skipStaffQueries =
    !isReadyVerified || isShellless || !routeAllowed || verifiedRole === 'PATIENT';
  const isTenantScopedRole = role === 'PHARMACY_OWNER' || role === 'STAFF' || role === 'DOCTOR';

  const { data: tenants = [] } = useGetTenantsQuery(undefined, { skip: skipStaffQueries });
  const { data: allBranches = [] } = useGetBranchesQuery(undefined, { skip: skipStaffQueries });
  const { data: staffNotifications = [] } = useGetSmartNotificationsQuery(
    verifiedRole === 'SUPER_ADMIN' ? undefined : activeTenantId,
    {
      skip: skipStaffQueries || (verifiedRole !== 'SUPER_ADMIN' && !activeTenantId),
      refetchOnMountOrArgChange: true,
    }
  );
  const { data: patientOverview } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !isReadyVerified || isShellless || !routeAllowed || verifiedRole !== 'PATIENT',
  });
  const [logoutMutation] = useLogoutMutation();
  const [markStaffNotifRead] = useMarkStaffNotificationReadMutation();
  const [markPatientNotifRead] = usePatientMarkNotificationReadMutation();
  const { wsConnected, markReadViaWs } = useRealtimeNotifications();

  const smartNotifications =
    role === 'PATIENT' ? (patientOverview?.notifications ?? []) : staffNotifications;
  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];
  const tenantBranches = allBranches.filter((b) => b.tenant === activeTenantId);
  const unreadNotifCount = smartNotifications.filter((n) => !n.is_read).length;
  const displayName = auth.isAuthenticated
    ? String(auth.user?.full_name || auth.user?.email || 'Account')
    : roleMeta.label;
  const displayEmail = auth.isAuthenticated
    ? String(auth.user?.email || auth.user?.phone || activeTenant?.pharmacy_name || '')
    : 'Demo Preview Mode';

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setOpenMenu(null);
  }, [pathname]);

  useEffect(() => {
    if (!mounted || !auth.hydrated || auth.verifying || isShellless) return;
    if (isDashboardRoute && !auth.isAuthenticated) {
      const search = typeof window !== 'undefined' ? window.location.search : '';
      const nextPath = `${pathname}${search}`;
      const expectedPortal = getExpectedPortalForRoute(pathname);
      router.replace(
        `/login?next=${encodeURIComponent(nextPath)}&portal=${expectedPortal}&reason=auth_required`
      );
      return;
    }
    if (isDashboardRoute && auth.isAuthenticated && auth.verified && !routeAllowed) {
      const expectedPortal = getExpectedPortalForRoute(pathname);
      router.replace(
        `/access-denied?from=${encodeURIComponent(pathname)}&required=${expectedPortal}&current=${verifiedRole || 'UNKNOWN'}`
      );
    }
  }, [
    mounted,
    auth.hydrated,
    auth.verifying,
    auth.isAuthenticated,
    auth.verified,
    isShellless,
    isDashboardRoute,
    routeAllowed,
    verifiedRole,
    pathname,
    router,
  ]);

  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (navMenuRef.current && !navMenuRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenu(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

  // Keep Redux workspace UUIDs synchronized with live Django tenants when signed in
  useEffect(() => {
    if (tenants.length > 0 && !tenants.some((t) => t.id === activeTenantId)) {
      const preferredTenantId =
        (auth.tenant?.id && tenants.some((t) => t.id === auth.tenant?.id)
          ? auth.tenant.id
          : tenants[0].id);
      const firstBranch =
        allBranches.find((b) => b.tenant === preferredTenantId && b.is_main_branch) ??
        allBranches.find((b) => b.tenant === preferredTenantId);
      dispatch(setActiveTenant({ tenantId: preferredTenantId, defaultBranchId: firstBranch?.id ?? '' }));
    }
  }, [tenants, allBranches, activeTenantId, auth.tenant?.id, dispatch]);

  useEffect(() => {
    if (tenantBranches.length > 0 && activeBranchId && !tenantBranches.some((b) => b.id === activeBranchId)) {
      const fallbackBranch = tenantBranches.find((b) => b.is_main_branch) ?? tenantBranches[0];
      if (fallbackBranch) {
        dispatch(setActiveBranch(fallbackBranch.id));
      }
    }
  }, [tenantBranches, activeBranchId, dispatch]);

  useEffect(() => {
    if (isTenantScopedRole && activeTenant?.slug_subdomain) {
      Cookies.set('pharmacy_tenant_slug', activeTenant.slug_subdomain, { expires: 7 });
    } else {
      Cookies.remove('pharmacy_tenant_slug');
    }
  }, [isTenantScopedRole, activeTenant]);

  const handleTenantChange = (tenantId: string) => {
    const firstBranch =
      allBranches.find((b) => b.tenant === tenantId && b.is_main_branch) ??
      allBranches.find((b) => b.tenant === tenantId);
    dispatch(setActiveTenant({ tenantId, defaultBranchId: firstBranch?.id ?? '' }));
  };

  const handleLogout = async () => {
    try {
      await logoutMutation().unwrap();
    } catch {
      // Ignore network errors on logout and always clear client session
    } finally {
      dispatch(clearCredentials());
      dispatch(pharmacyApi.util.resetApiState());
      toast.success('Signed out successfully.');
      router.push('/login');
    }
  };

  if (isShellless) {
    return <>{children}</>;
  }

  if (!mounted || !auth.hydrated || auth.verifying || !auth.verified || !auth.isAuthenticated || !routeAllowed) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="flex flex-col items-center gap-3 text-center">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {mounted && auth.hydrated && !auth.verifying && !auth.isAuthenticated
              ? 'Redirecting to sign in...'
              : mounted && auth.verified && auth.isAuthenticated && !routeAllowed
                ? 'Checking access token permissions...'
                : 'Verifying access token...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50/70 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden h-screen shrink-0 overflow-hidden border-r border-slate-200/80 bg-white/95 backdrop-blur-sm transition-all duration-200 dark:border-slate-800/90 dark:bg-slate-950/95 lg:flex lg:flex-col',
          sidebarCollapsed ? 'w-[72px]' : 'w-[260px]'
        )}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-3.5 dark:border-slate-800/90">
          <Link href="/" className="flex items-center gap-2.5 overflow-hidden">
            <svg
              aria-hidden="true"
              viewBox="0 0 28 28"
              fill="none"
              className="h-7 w-7 shrink-0 text-slate-950 dark:text-white"
            >
              <rect x="2" y="2" width="11" height="11" rx="3.2" fill="currentColor" />
              <rect x="13" y="13" width="11" height="11" rx="3.2" fill="currentColor" />
              <circle cx="20.5" cy="7.5" r="3" className="fill-purple-600 dark:fill-purple-400" />
            </svg>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="font-display truncate text-sm font-bold tracking-tight">PharmaCloud</p>
                <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {roleMeta.subtitle}
                </p>
              </div>
            )}
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => dispatch(toggleSidebar())}
            aria-label="Toggle sidebar"
            className="h-8 w-8 shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </Button>
        </div>

        <SidebarNav
          collapsed={sidebarCollapsed}
          pathname={pathname}
          role={role}
          isAuthenticated={auth.isAuthenticated}
          actorType={auth.actorType}
          permissions={auth.permissions}
          planFeatures={auth.planFeatures}
          pillLayoutId="sidebar-active-pill"
          unreadNotifCount={unreadNotifCount}
        />

        {!sidebarCollapsed && role === 'SUPER_ADMIN' && (
          <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/90">
            <div className="rounded-xl border border-purple-200/80 bg-purple-50/70 p-3 dark:border-purple-900/60 dark:bg-purple-950/35">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-purple-950 dark:text-purple-100">
                  {String(auth.user?.full_name || 'Platform Root Admin')}
                </span>
                <Badge variant="info" className="text-[10px]">
                  {String(auth.user?.role_level || 'SAAS OWNER')}
                </Badge>
              </div>
              <p className="mt-1 truncate text-[11px] text-purple-700 dark:text-purple-300">
                {String(auth.user?.email || 'root@saaspharmacy.test')}
              </p>
              <p className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-purple-500">
                Global SaaS Control
              </p>
            </div>
          </div>
        )}

        {!sidebarCollapsed && role === 'PATIENT' && (
          <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/90">
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/70 p-3 dark:border-rose-900/60 dark:bg-rose-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-bold text-rose-950 dark:text-rose-100">
                  {String(auth.user?.email || auth.user?.phone || 'Patient Portal')}
                </span>
                <Badge variant="warning" className="text-[10px]">
                  PATIENT
                </Badge>
              </div>
              <p className="mt-1 text-[11px] text-rose-700 dark:text-rose-300">
                Personal Health &amp; Meds Account
              </p>
            </div>
          </div>
        )}

        {!sidebarCollapsed && isTenantScopedRole && activeTenant && (
          <div className="border-t border-slate-200/80 p-3 dark:border-slate-800/90">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-900/70">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold">{activeTenant.pharmacy_name}</span>
                <Badge variant={activeTenant.account_status === 'ACTIVE' ? 'success' : 'warning'}>
                  {activeTenant.account_status}
                </Badge>
              </div>
              <a
                href={getTenantStorefrontUrl(activeTenant.slug_subdomain)}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-1 inline-flex items-center gap-1 truncate font-mono text-[11px] text-purple-600 hover:underline dark:text-purple-400"
              >
                <span className="truncate">{getTenantDisplayHost(activeTenant.slug_subdomain)}</span>
                <ExternalLink className="h-3 w-3 shrink-0" />
              </a>
            </div>
          </div>
        )}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 flex w-72 flex-col bg-white dark:bg-slate-950">
            <div className="flex h-16 items-center justify-between border-b border-slate-200/80 px-4 dark:border-slate-800/90">
              <div className="flex items-center gap-2.5">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 28 28"
                  fill="none"
                  className="h-7 w-7 text-slate-950 dark:text-white"
                >
                  <rect x="2" y="2" width="11" height="11" rx="3.2" fill="currentColor" />
                  <rect x="13" y="13" width="11" height="11" rx="3.2" fill="currentColor" />
                  <circle cx="20.5" cy="7.5" r="3" className="fill-purple-600 dark:fill-purple-400" />
                </svg>
                <span className="font-display text-sm font-bold">PharmaCloud SaaS</span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setMobileOpen(false)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <SidebarNav
              collapsed={false}
              pathname={pathname}
              role={role}
              isAuthenticated={auth.isAuthenticated}
              actorType={auth.actorType}
              permissions={auth.permissions}
              planFeatures={auth.planFeatures}
              pillLayoutId="sidebar-active-pill-mobile"
              unreadNotifCount={unreadNotifCount}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden">
        <header className="z-30 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/80 px-4 backdrop-blur-xl dark:border-slate-800/90 dark:bg-slate-950/80 lg:px-6">
          <div className="flex items-center gap-2.5">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setMobileOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </Button>

            {/* Role-Aware Tenant / Branch / Preview Switchers */}
            {role === 'SUPER_ADMIN' ? (
              <div className="flex items-center gap-2 rounded-lg border border-purple-200 bg-purple-50/70 px-3 py-1.5 text-xs font-semibold text-purple-900 dark:border-purple-900/60 dark:bg-purple-950/40 dark:text-purple-200">
                <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                <span>SaaS Owner Workspace</span>
                <span className="hidden text-purple-500 sm:inline">· All Pharmacies</span>
              </div>
            ) : role === 'PATIENT' ? (
              <Badge variant="warning" className="gap-1.5 px-2.5 py-1 text-xs">
                <HeartPulse className="h-3.5 w-3.5" />
                Patient Health Portal
              </Badge>
            ) : (
              <>
                <div className="flex items-center gap-2">
                  <Building2 className="hidden h-4 w-4 text-purple-600 dark:text-purple-400 sm:block" />
                    <span className="whitespace-nowrap text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {activeTenant?.pharmacy_name ?? auth.tenant?.pharmacy_name ?? 'Pharmacy Workspace'}
                    </span>
                </div>

                {tenantBranches.length > 0 && (
                  <div className="hidden items-center gap-1.5 sm:flex">
                    <MapPin className="h-4 w-4 text-slate-400" />
                    <select
                      aria-label="Select Branch"
                      value={activeBranchId}
                      onChange={(e) => dispatch(setActiveBranch(e.target.value))}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
                    >
                      {tenantBranches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.branch_name} ({b.branch_code})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </>
            )}
          </div>

          <div ref={navMenuRef} className="relative flex shrink-0 items-center gap-2">
            {/* 1. Notifications Icon & Dropdown */}
            <div className="relative">
              <button
                type="button"
                aria-label="Notifications"
                aria-expanded={openMenu === 'notifications'}
                onClick={() =>
                  setOpenMenu((prev) => (prev === 'notifications' ? null : 'notifications'))
                }
                className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 transition-colors hover:border-purple-300 hover:bg-purple-50/50 hover:text-purple-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-purple-700 dark:hover:text-purple-300"
              >
                <Bell className="h-4 w-4" />
                {unreadNotifCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-purple-600 px-1 text-[10px] font-bold text-white ring-2 ring-white dark:ring-slate-950">
                    {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {openMenu === 'notifications' && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                          Notifications
                        </span>
                        {wsConnected && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                            Live WS
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {unreadNotifCount > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const unread = smartNotifications.filter((n) => !n.is_read);
                              for (const n of unread) {
                                markReadViaWs(n.id);
                                if (role === 'PATIENT') {
                                  void markPatientNotifRead(n.id);
                                } else {
                                  void markStaffNotifRead(n.id);
                                }
                              }
                            }}
                            className="cursor-pointer text-[11px] font-semibold text-purple-600 hover:underline dark:text-purple-400"
                          >
                            Mark all read
                          </button>
                        )}
                        <Badge variant={unreadNotifCount > 0 ? 'info' : 'default'}>
                          {unreadNotifCount} unread
                        </Badge>
                      </div>
                    </div>
                    <div className="max-h-72 space-y-2 overflow-y-auto p-3">
                      {smartNotifications.length === 0 ? (
                        <p className="py-5 text-center text-xs text-slate-500 dark:text-slate-400">
                          You&apos;re all caught up! No active alerts right now.
                        </p>
                      ) : (
                        smartNotifications.slice(0, 5).map((notif) => {
                          const cls = classifyNotification(notif);
                          return (
                            <button
                              key={notif.id}
                              type="button"
                              onClick={() => {
                                if (!notif.is_read) {
                                  markReadViaWs(notif.id);
                                  if (role === 'PATIENT') {
                                    void markPatientNotifRead(notif.id);
                                  } else {
                                    void markStaffNotifRead(notif.id);
                                  }
                                }
                              }}
                              className="w-full cursor-pointer rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-left text-xs transition-colors hover:border-purple-200 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-purple-800"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold text-slate-900 dark:text-slate-100">
                                  {notif.title}
                                </span>
                                <div className="flex shrink-0 items-center gap-1">
                                  <Badge variant={cls.badgeVariant} className="text-[10px]">
                                    {cls.label}
                                  </Badge>
                                  {!notif.is_read && (
                                    <span
                                      aria-label="Unread"
                                      className="h-2 w-2 rounded-full bg-purple-600"
                                    />
                                  )}
                                </div>
                              </div>
                              <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                                {notif.message}
                              </p>
                            </button>
                          );
                        })
                      )}
                    </div>
                    <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-900/80">
                      <Link
                        href="/notifications"
                        onClick={() => setOpenMenu(null)}
                        className="block text-center text-xs font-semibold text-purple-600 transition-colors hover:text-purple-700 dark:text-purple-400"
                      >
                        Show all notifications →
                      </Link>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {mounted && (
              <button
                type="button"
                onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                aria-label="Toggle color theme"
                className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-xl border border-slate-200/80 bg-white text-slate-600 transition-colors hover:border-purple-300 hover:bg-purple-50/50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-purple-700"
              >
                {resolvedTheme === 'dark' ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4 text-slate-600" />
                )}
              </button>
            )}

            {/* 2. Profile Button & Dropdown (with Logout) */}
            <div className="relative">
              <button
                type="button"
                aria-label="Account menu"
                aria-expanded={openMenu === 'profile'}
                onClick={() => setOpenMenu((prev) => (prev === 'profile' ? null : 'profile'))}
                className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white py-1 pr-2.5 pl-1.5 text-left transition-colors hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700"
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-purple-600 to-violet-600 text-[11px] font-bold text-white shadow-xs">
                  {getUserInitials(displayName)}
                </span>
                <span className="hidden leading-tight sm:block">
                  <span className="block max-w-[115px] truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {displayName}
                  </span>
                  <span className="block whitespace-nowrap text-[10px] text-slate-500 dark:text-slate-400">
                    {roleMeta.label}
                  </span>
                </span>
                <ChevronDown
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform duration-200',
                    openMenu === 'profile' ? 'rotate-180' : ''
                  )}
                />
              </button>

              <AnimatePresence>
                {openMenu === 'profile' && (
                  <motion.div
                    initial={{ opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.16, ease: 'easeOut' }}
                    className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-2xl border border-slate-200/90 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="rounded-xl bg-slate-50/90 px-3 py-2.5 dark:bg-slate-800/60">
                      <div className="flex items-center gap-2.5">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-violet-600 text-xs font-bold text-white">
                          {getUserInitials(displayName)}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-slate-950 dark:text-white">
                            {displayName}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {displayEmail}
                          </p>
                        </div>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-200/70 pt-2 dark:border-slate-700/70">
                        <Badge variant={roleMeta.badgeVariant}>{roleMeta.label}</Badge>
                        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          <span
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              auth.isAuthenticated ? 'bg-emerald-500' : 'bg-purple-500'
                            )}
                          />
                          {auth.isAuthenticated ? 'Live Session' : 'Demo Mode'}
                        </span>
                      </div>
                    </div>

                    <div className="mt-1 border-t border-slate-100 pt-1 dark:border-slate-800">
                      {auth.isAuthenticated ? (
                        <button
                          type="button"
                          onClick={() => {
                            setOpenMenu(null);
                            void handleLogout();
                          }}
                          className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 transition-colors hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>Logout</span>
                        </button>
                      ) : (
                        <Link
                          href="/login"
                          onClick={() => setOpenMenu(null)}
                          className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-purple-600 transition-colors hover:bg-purple-50 dark:text-purple-400 dark:hover:bg-purple-950/50"
                        >
                          <LogIn className="h-4 w-4" />
                          <span>Sign In</span>
                        </Link>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overscroll-contain">
          <div className="w-full px-3 py-3 lg:px-4 lg:py-3.5">
            {auth.isAuthenticated && !canAccessRoute(role, pathname) ? (
              <div className="mx-auto mt-10 max-w-lg rounded-2xl border border-rose-200 bg-white p-8 text-center shadow-xs dark:border-rose-900/60 dark:bg-slate-900">
                <Lock className="mx-auto h-10 w-10 text-rose-500" />
                <h2 className="mt-3 text-xl font-bold">
                  Access Restricted for {roleMeta.label}
                </h2>
                <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
                  Your account role (<strong>{roleMeta.label}</strong>) cannot open{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs dark:bg-slate-800">
                    {pathname}
                  </code>
                  .
                </p>
                <div className="mt-5 flex justify-center gap-3">
                  <Link href="/dashboard">
                    <Button>Go to My {roleMeta.label} Dashboard</Button>
                  </Link>
                </div>
              </div>
            ) : (
              children
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
