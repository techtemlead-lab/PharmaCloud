'use client';

import {
  Activity,
  ArrowRight,
  BellRing,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  FileCheck2,
  Globe,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Minus,
  Moon,
  PackageCheck,
  PackagePlus,
  Pause,
  Pill,
  Play,
  Plus,
  Receipt,
  RotateCcw,
  ScanBarcode,
  Search,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Stethoscope,
  Sun,
  TrendingUp,
  Truck,
  Users,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTheme } from 'next-themes';
import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { FlutedGlassBackground } from '@/components/home/FlutedGlassBackground';
import {
  AceternityBentoCell,
  AceternityEyebrow,
  AceternityHoverGrid,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { resolveMediaUrl } from '@/lib/api';
import { getEffectivePortalRole } from '@/lib/rbac';
import { getTenantStorefrontUrl } from '@/lib/subdomain';
import { formatCurrency } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  pharmacyApi,
  useGetSubscriptionPlansQuery,
  useLogoutMutation,
} from '@/store/api/pharmacyApi';
import { clearCredentials } from '@/store/slices/authSlice';
import type { BillingCycle } from '@/types/schema';

type ActivityFilter = 'POS' | 'STOCK' | 'ONLINE' | 'RBAC';
type TourStepIndex = 0 | 1 | 2 | 3;

const ACTIVITY_DATA: Record<
  ActivityFilter,
  {
    figure: string;
    label: string;
    delta: string;
    bars: number[];
    ops: { title: string; status: string; active: boolean }[];
  }
> = {
  POS: {
    figure: 'BDT 43,250',
    label: 'Counter POS Today',
    delta: '+18.4%',
    bars: [42, 68, 54, 88, 62, 95, 74, 84],
    ops: [
      { title: 'Counter POS Billing', status: 'Live · QR Ready', active: true },
      { title: 'FEFO Batch Lock', status: 'Auto-Deducting', active: true },
      { title: 'E-Rx Sync Queue', status: '3 Pending', active: false },
    ],
  },
  STOCK: {
    figure: '1,480 Units',
    label: 'Mapped Across 12 Racks',
    delta: '99.4% Synced',
    bars: [58, 74, 82, 64, 92, 78, 86, 69],
    ops: [
      { title: 'Rack R1 / S2 / B1', status: 'Azithromycin · 18 left', active: true },
      { title: 'Expiry Radar <=30d', status: '2 Batches Flagged', active: true },
      { title: 'Supplier Purchase In', status: '+150 Added Today', active: false },
    ],
  },
  ONLINE: {
    figure: '19 Web Orders',
    label: 'Patient Portal Queue',
    delta: '4 Pending',
    bars: [38, 52, 70, 64, 88, 96, 80, 90],
    ops: [
      { title: 'WEB-2026-8F4A', status: 'Awaiting Confirmation', active: true },
      { title: 'SmartNotification', status: 'In-App Sent', active: true },
      { title: 'Cancel Auto-Restock', status: 'Atomic Guard On', active: false },
    ],
  },
  RBAC: {
    figure: '6 Active Roles',
    label: 'Scoped Permissions',
    delta: 'Zero Drift',
    bars: [76, 84, 92, 88, 95, 90, 96, 92],
    ops: [
      { title: 'Pharmacist Role', status: 'pos.create_sale + rx', active: true },
      { title: 'Cashier Role', status: 'Counter & Orders', active: true },
      { title: 'Tenant Audit Log', status: 'All Actions Signed', active: false },
    ],
  },
};

const TOUR_STEPS: {
  id: TourStepIndex;
  stepNo: string;
  title: string;
  takeaway: string;
  route: string;
  cta: string;
  icon: typeof Boxes;
}[] = [
  {
    id: 0,
    stepNo: '01',
    title: 'Stock-In',
    takeaway: 'Supplier shipments update shelf bins and POS stock instantly.',
    route: '/pos/purchases',
    cta: 'Open Stock-In',
    icon: Boxes,
  },
  {
    id: 1,
    stepNo: '02',
    title: 'POS Billing',
    takeaway: 'Barcode scans pick earliest-expiry stock and print a verified QR receipt.',
    route: '/pos',
    cta: 'Open POS Terminal',
    icon: ScanBarcode,
  },
  {
    id: 2,
    stepNo: '03',
    title: 'Web Orders',
    takeaway: 'Confirm patient orders to notify them, or cancel to restock automatically.',
    route: '/pos/orders',
    cta: 'Open Orders Ledger',
    icon: Globe,
  },
  {
    id: 3,
    stepNo: '04',
    title: 'Roles & Profit',
    takeaway: 'Control staff permissions while tracking branch margin and E-Rx sync.',
    route: '/dashboard',
    cta: 'Open Dashboard',
    icon: ShieldCheck,
  },
];

const DOT_MATRIX_PATTERN = [
  1, 1, 1, 1, 1, 1, 0, 0, 0, 0,
  1, 1, 1, 1, 1, 1, 1, 1, 0, 0,
  1, 1, 1, 1, 1, 1, 1, 0, 0, 0,
];

const WEEKLY_INCOME_COLUMNS = [2, 3, 4, 3, 5, 6, 7];

const BENTO_RACK_BINS = [
  { id: 'B1', med: 'Napa Extra 500mg', stock: '85 boxes', shelf: 'Shelf S1' },
  { id: 'B2', med: 'Seclo 20mg Capsule', stock: '60 boxes', shelf: 'Shelf S1' },
  { id: 'B3', med: 'Cardivas 3.125mg', stock: '50 boxes', shelf: 'Shelf S2' },
  { id: 'B4', med: 'Azithrocin 500mg', stock: '42 boxes', shelf: 'Shelf S2' },
];

function getPlanTagline(planCode: string): string {
  switch (planCode) {
    case 'basic':
      return 'For independent neighborhood pharmacies starting digital POS.';
    case 'standard':
      return 'For growing pharmacies adding web orders & telemedicine.';
    case 'pro':
      return 'Full clinical OS with unlimited scale for pharmacy chains.';
    default:
      return 'Flexible cloud pharmacy workspace tailored to your team.';
  }
}

function formatFeatureQuota(featureKey: string, limit: number | null): string {
  if (limit === null) return 'Unlimited';
  if (featureKey === 'custom_subdomain' && limit === 1) return 'Included';
  if (featureKey === 'multi_branch') {
    return `${limit} ${limit === 1 ? 'branch' : 'branches'}`;
  }
  if (featureKey === 'rack_map') {
    return `${limit.toLocaleString()} racks`;
  }
  return `${limit.toLocaleString()}/mo`;
}

export default function LandingPage() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('POS');
  const [activeTourStep, setActiveTourStep] = useState<TourStepIndex>(0);
  const [autoPlayTour, setAutoPlayTour] = useState(true);
  const [simStockQty, setSimStockQty] = useState(150);
  const [simPosQty, setSimPosQty] = useState(4);
  const [simWebStatus, setSimWebStatus] = useState<'PENDING' | 'PAID' | 'CANCELLED'>('PENDING');
  const [simRbacPerms, setSimRbacPerms] = useState({
    discount: true,
    stockIn: true,
    refund: false,
  });
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('MONTHLY');
  const [setupStep, setSetupStep] = useState<0 | 1 | 2 | 3>(0);
  const [setupAutoPlay, setSetupAutoPlay] = useState(true);
  const [setupName, setSetupName] = useState('Dhaka Care');
  const [setupPlan, setSetupPlan] = useState<'Starter' | 'Pro'>('Pro');
  const [setupTarget, setSetupTarget] = useState<'DASHBOARD' | 'WEBSITE'>('DASHBOARD');
  const [featureTick, setFeatureTick] = useState(0);
  const [selectedBinIdx, setSelectedBinIdx] = useState<number | null>(null);

  const { data: plans = [] } = useGetSubscriptionPlansQuery();
  const auth = useAppSelector((state) => state.auth);
  const dispatch = useAppDispatch();
  const [logoutMutation, { isLoading: isLoggingOut }] = useLogoutMutation();
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const avatarMenuRef = useRef<HTMLDivElement>(null);

  const isLoggedIn = mounted && auth.hydrated && auth.isAuthenticated;
  const effectiveRole = getEffectivePortalRole(auth);
  const displayName = String(
    auth.user?.full_name || auth.user?.email || auth.user?.phone || 'User'
  );
  const rawAvatar =
    auth.user?.avatar_url || auth.user?.profile_image || auth.user?.avatar || '';
  const avatarUrl = typeof rawAvatar === 'string' && rawAvatar.trim() ? resolveMediaUrl(rawAvatar.trim()) : '';
  const avatarInitial = displayName.trim().charAt(0).toUpperCase() || 'U';

  const canManageSubscriptions =
    auth.hydrated &&
    auth.isAuthenticated &&
    (effectiveRole === 'PHARMACY_OWNER' || effectiveRole === 'SUPER_ADMIN');
  const workspaceHref = effectiveRole === 'PATIENT' ? '/patient-portal' : '/dashboard';
  const workspaceLabel =
    effectiveRole === 'DOCTOR'
      ? 'Doctor Dashboard'
      : effectiveRole === 'PATIENT'
        ? 'Patient Portal'
        : effectiveRole === 'SUPER_ADMIN'
          ? 'SaaS Dashboard'
          : 'Go to Dashboard';

  const secondaryHref =
    effectiveRole === 'DOCTOR'
      ? '/doctor/erx'
      : effectiveRole === 'PATIENT'
        ? '/patient-portal/prescriptions'
        : effectiveRole === 'SUPER_ADMIN'
          ? '/subscribers'
          : '/pos';
  const secondaryLabel =
    effectiveRole === 'DOCTOR'
      ? 'Write E-Rx'
      : effectiveRole === 'PATIENT'
        ? 'My Prescriptions'
        : effectiveRole === 'SUPER_ADMIN'
          ? 'Manage Subscribers'
          : 'Open POS Terminal';

  const handleLogout = async () => {
    try {
      await logoutMutation().unwrap();
    } catch {
      // Ignore network errors on logout and always clear client session
    } finally {
      dispatch(clearCredentials());
      dispatch(pharmacyApi.util.resetApiState());
      toast.success('Signed out successfully.');
    }
  };

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!avatarMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (avatarMenuRef.current && !avatarMenuRef.current.contains(e.target as Node)) {
        setAvatarMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAvatarMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [avatarMenuOpen]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setFeatureTick((prev) => (prev + 1) % 12);
    }, 2400);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!autoPlayTour) return;
    const timer = window.setInterval(() => {
      setActiveTourStep((prev) => ((prev + 1) % 4) as TourStepIndex);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoPlayTour]);

  useEffect(() => {
    if (!setupAutoPlay) return;
    const timer = window.setInterval(() => {
      setSetupStep((prev) => ((prev + 1) % 4) as 0 | 1 | 2 | 3);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [setupAutoPlay]);

  const setupDisplayName = setupName.trim() || 'Dhaka Care';
  const activeBinIdx = selectedBinIdx ?? featureTick % 4;
  const activeBin = BENTO_RACK_BINS[activeBinIdx];
  const setupSlug =
    setupDisplayName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'dhaka-care';
  const setupCaption =
    setupStep === 0
      ? 'Patients & staff will see this name. Pick a subdomain for your pharmacy — you can connect a custom domain later in settings.'
      : setupStep === 1
        ? 'Starter runs single-branch POS & racks. Pro unlocks online patient orders, telemedicine E-Rx & multi-branch analytics.'
        : setupStep === 2
          ? 'Choose whether to open the full Operations Dashboard or preview your branded Pharmacy Website — both stay synced in real time.'
          : `${setupDisplayName} is live on ${setupSlug}.pharmacloud.io — your website storefront and operations dashboard are ready.`;

  const currentActivity = ACTIVITY_DATA[activityFilter];
  const currentTour = TOUR_STEPS[activeTourStep];
  const simPosSubtotal = simPosQty * 35;
  const simPosDiscount = Number((simPosSubtotal * 0.05).toFixed(2));
  const simPosNet = Number((simPosSubtotal - simPosDiscount).toFixed(2));
  const simPosRemaining = Math.max(0, 18 - simPosQty);

  return (
    <div className="min-h-screen bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Hero Wrapper with StoreOS-Inspired Purple Diagonal Fluted Prismatic Glass Background */}
      <div className="relative isolate overflow-hidden bg-[#f3edff] pb-16 pt-5 sm:pb-24 dark:bg-[#0b071a]">
        <FlutedGlassBackground isDark={mounted && resolvedTheme === 'dark'} />

        {/* Floating Pill Header Navbar */}
        <header className="relative z-40 mx-auto max-w-5xl px-4">
          <div className="flex items-center justify-between gap-3 rounded-full border border-slate-200/80 bg-white/90 px-3 py-2 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90">
            <Link href="/" className="flex items-center gap-2.5 pl-1">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-white shadow-xs">
                <Pill className="h-4 w-4" />
              </div>
              <span className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                PharmaCloud
              </span>
            </Link>

            <nav className="hidden items-center gap-1 rounded-full bg-slate-50/80 p-1 text-xs font-medium text-slate-600 md:flex dark:bg-slate-800/60 dark:text-slate-300">
              <a
                href="#top"
                className="rounded-full bg-indigo-50 px-3.5 py-1.5 font-semibold text-indigo-600 dark:bg-indigo-950/80 dark:text-indigo-300"
              >
                Home
              </a>
              <a
                href="#how-it-works"
                className="rounded-full px-3.5 py-1.5 transition hover:text-indigo-600 dark:hover:text-indigo-300"
              >
                Dashboard Tour
              </a>
              <a
                href="#features"
                className="rounded-full px-3.5 py-1.5 transition hover:text-indigo-600 dark:hover:text-indigo-300"
              >
                Features
              </a>
              <a
                href="#pricing"
                className="rounded-full px-3.5 py-1.5 transition hover:text-indigo-600 dark:hover:text-indigo-300"
              >
                Pricing
              </a>
            </nav>

            <div className="flex items-center gap-1.5">
              {mounted && (
                <button
                  type="button"
                  onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
                  aria-label="Toggle theme"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  {resolvedTheme === 'dark' ? (
                    <Sun className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Moon className="h-4 w-4" />
                  )}
                </button>
              )}
              {isLoggedIn ? (
                <div ref={avatarMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setAvatarMenuOpen((prev) => !prev)}
                    aria-haspopup="menu"
                    aria-expanded={avatarMenuOpen}
                    aria-label="Account menu"
                    title={displayName}
                    className="flex h-9 w-9 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-indigo-600 to-violet-600 text-sm font-bold text-white shadow-sm ring-2 ring-white transition hover:scale-105 hover:ring-indigo-200 dark:ring-slate-900 dark:hover:ring-indigo-800"
                  >
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={displayName}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span>{avatarInitial}</span>
                    )}
                  </button>

                  {avatarMenuOpen && (
                    <div
                      role="menu"
                      className="absolute top-full right-0 z-50 mt-2 w-44 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-800 dark:bg-slate-900"
                    >
                      <Link
                        href={workspaceHref}
                        role="menuitem"
                        onClick={() => setAvatarMenuOpen(false)}
                        className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 transition hover:bg-indigo-50 hover:text-indigo-700 dark:text-slate-100 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-300"
                      >
                        <LayoutDashboard className="h-3.5 w-3.5" />
                        <span>Dashboard</span>
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isLoggingOut}
                        onClick={() => {
                          setAvatarMenuOpen(false);
                          void handleLogout();
                        }}
                        className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-600 transition hover:bg-rose-50 disabled:opacity-60 dark:text-rose-400 dark:hover:bg-rose-950/40"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>Sign Out</span>
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  <Link
                    href="/login"
                    className="hidden rounded-full px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:text-slate-900 sm:inline-flex dark:text-slate-300 dark:hover:text-white"
                  >
                    Sign In
                  </Link>
                  <Link
                    href="/register"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-slate-950 px-4 text-xs font-semibold text-white shadow-sm transition hover:bg-slate-800 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
                  >
                    Free Trial
                  </Link>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Hero Copy */}
        <section id="top" className="relative z-10 mx-auto max-w-4xl px-4 pt-12 text-center sm:pt-16">
          <div className="animate-fade-slide-up inline-flex items-center gap-2 rounded-full border border-indigo-200/80 bg-white/85 px-3.5 py-1 text-xs font-semibold text-indigo-700 shadow-2xs backdrop-blur-xs dark:border-indigo-800 dark:bg-slate-900/80 dark:text-indigo-300">
            <Sparkles className="h-3.5 w-3.5 text-violet-600 dark:text-violet-400" />
            Animated Multi-Tenant Pharmacy OS &middot; POS + Racks + E-Rx + RBAC
          </div>

          <h1 className="animate-fade-slide-up mt-5 text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08] dark:text-white">
            Improve Your Pharmacy <br className="hidden sm:block" />
            Operations with{' '}
            <span className="bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-500 bg-clip-text text-transparent dark:from-indigo-400 dark:via-violet-400 dark:to-sky-400">
              PharmaCloud
            </span>
          </h1>

          <p className="animate-fade-slide-up mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
            Simplify counter POS billing, barcode scanning, FEFO rack mapping, patient web orders,
            and clinical e-prescriptions with an interactive cloud dashboard built for modern
            pharmacies.
          </p>

          <div className="animate-fade-slide-up mt-7 flex flex-wrap items-center justify-center gap-3">
            {isLoggedIn ? (
              <>
                <Link
                  href={workspaceHref}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-7 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:-translate-y-0.5 hover:from-indigo-500 hover:to-violet-500"
                >
                  {workspaceLabel}
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href={secondaryHref}
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-slate-200/90 bg-white/90 px-6 text-sm font-semibold text-slate-800 shadow-xs backdrop-blur-xs transition hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100"
                >
                  {secondaryLabel}
                </Link>
              </>
            ) : (
              <>
                <Link
                  href="/register"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 px-7 text-sm font-semibold text-white shadow-md shadow-indigo-500/25 transition hover:-translate-y-0.5 hover:from-indigo-500 hover:to-violet-500"
                >
                  Get Started
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/dashboard"
                  className="inline-flex h-11 items-center gap-2 rounded-full border border-slate-200/90 bg-white/90 px-6 text-sm font-semibold text-slate-800 shadow-xs backdrop-blur-xs transition hover:-translate-y-0.5 hover:border-indigo-300 hover:bg-white dark:border-slate-700 dark:bg-slate-900/90 dark:text-slate-100"
                >
                  Open Live Dashboard
                </Link>
              </>
            )}
          </div>
        </section>

        {/* Floating 5-Card Animated Dashboard Mosaic (Orbix Style) */}
        <section className="relative z-10 mx-auto mt-12 max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 items-end gap-4 lg:grid-cols-12">
            {/* LEFT STACK */}
            <div className="space-y-4 lg:col-span-3">
              <div className="grid grid-cols-2 gap-3">
                {/* Mini Card 1: FEFO Dot Matrix */}
                <div className="animate-float-slow rounded-2xl border border-slate-200/80 bg-white/95 p-3.5 shadow-lg shadow-indigo-500/5 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
                  <div className="flex items-center justify-between text-slate-400">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                      <Activity className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                      FEFO
                    </span>
                  </div>
                  <p className="mt-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                    14 Days
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    28 batches active
                  </p>
                  <div className="mt-2.5 grid grid-cols-10 gap-1">
                    {DOT_MATRIX_PATTERN.map((active, idx) => (
                      <span
                        key={idx}
                        className={`h-1.5 w-1.5 rounded-full transition-colors ${
                          active
                            ? 'bg-indigo-500 dark:bg-indigo-400'
                            : 'bg-slate-200 dark:bg-slate-700'
                        }`}
                      />
                    ))}
                  </div>
                </div>

                {/* Mini Card 2: Branch Sync Timeline */}
                <div className="animate-float-reverse rounded-2xl border border-slate-200/80 bg-white/95 p-3.5 shadow-lg shadow-indigo-500/5 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300">
                      <Building2 className="h-3.5 w-3.5" />
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400">Branches</span>
                  </div>
                  <div className="mt-4 flex items-end justify-around gap-2 px-1 pt-2">
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                        Main
                      </span>
                      <div className="h-12 w-0.5 bg-slate-200 dark:bg-slate-700" />
                    </div>
                    <div className="flex flex-col items-center gap-1.5">
                      <span className="rounded-full bg-indigo-600 px-2 py-0.5 text-[10px] font-semibold text-white shadow-xs">
                        Gulshan
                      </span>
                      <div className="h-16 w-0.5 bg-indigo-500" />
                    </div>
                  </div>
                </div>
              </div>

              {/* Bottom Left Wide Card: Stock Sparkline */}
              <div className="animate-float-medium rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-xl shadow-indigo-500/8 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <TrendingUp className="h-3.5 w-3.5" />
                  </span>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                    BDT 1,68,450
                  </span>
                </div>

                <svg viewBox="0 0 240 60" className="mt-3 h-14 w-full overflow-visible">
                  <path
                    d="M0,42 C25,42 35,16 60,24 C85,32 95,48 120,26 C145,4 165,30 190,22 C210,16 225,28 240,12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    className="text-indigo-500/35 dark:text-indigo-400/30"
                  />
                  <path
                    d="M0,42 C25,42 35,16 60,24 C85,32 95,48 120,26 C145,4 165,30 190,22 C210,16 225,28 240,12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    className="animate-dash-flow text-indigo-600 dark:text-indigo-400"
                  />
                </svg>

                <div className="mt-2 flex items-end justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      Main Inventory
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Real-time Batch Valuation
                    </p>
                  </div>
                  <Badge variant="info" className="font-mono text-[10px]">
                    +14.2%
                  </Badge>
                </div>
              </div>
            </div>

            {/* CENTER HERO CARD: Interactive Pharmacy Activity Manager */}
            <div className="lg:col-span-6">
              <div className="rounded-3xl border border-slate-200/90 bg-white/95 p-5 shadow-2xl shadow-indigo-500/10 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-indigo-600" />
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      Pharmacy Activity Manager
                    </span>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    Interactive Preview
                  </span>
                </div>

                {/* Search + Filter Chips Row */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/80 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/60">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <Search className="h-3.5 w-3.5" />
                    <span>Search invoices, racks, patients...</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(['POS', 'STOCK', 'ONLINE', 'RBAC'] as ActivityFilter[]).map((key) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setActivityFilter(key)}
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                          activityFilter === key
                            ? 'bg-indigo-600 text-white shadow-2xs'
                            : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:text-indigo-600 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700'
                        }`}
                      >
                        {key}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Inner 3 Animated Dashboard Widgets */}
                <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {/* Inner Card A: Live Animated Bars */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-950/60">
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                          {currentActivity.label}
                        </span>
                        <span className="font-mono text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                          {currentActivity.delta}
                        </span>
                      </div>
                      <p className="mt-1 font-mono text-base font-extrabold text-slate-900 tabular-nums dark:text-white">
                        {currentActivity.figure}
                      </p>
                    </div>

                    <div className="mt-5 flex h-20 items-end justify-between gap-1.5 px-1">
                      {currentActivity.bars.map((heightPct, idx) => (
                        <div
                          key={idx}
                          style={{
                            height: `${heightPct}%`,
                            animationDelay: `${idx * 180}ms`,
                          }}
                          className={`animate-bar-wave w-2 rounded-full ${
                            idx % 2 === 0
                              ? 'bg-gradient-to-t from-indigo-600 to-violet-400'
                              : 'bg-slate-200 dark:bg-slate-700'
                          }`}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Inner Card B: Workflow Steps Checklist */}
                  <div className="flex flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-950/60">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        Live Operations
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                        {activityFilter}
                      </span>
                    </div>

                    <div className="mt-3 space-y-2.5">
                      {currentActivity.ops.map((op) => (
                        <div key={op.title} className="flex items-start gap-2">
                          <span
                            className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${
                              op.active
                                ? 'bg-indigo-600 ring-4 ring-indigo-100 dark:ring-indigo-950'
                                : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                          />
                          <div className="min-w-0">
                            <p className="truncate text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                              {op.title}
                            </p>
                            <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
                              {op.status}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Inner Card C: Atomic Verification & Launch */}
                  <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200/80 bg-gradient-to-b from-indigo-50/50 to-white p-3.5 text-center shadow-2xs dark:border-slate-800 dark:from-indigo-950/30 dark:to-slate-950/60">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100/80 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                      <Sparkles className="animate-spin-slow h-6 w-6" />
                    </div>
                    <div className="my-2">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">
                        Atomic Stock Lock
                      </p>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                        Prevents overselling across counter POS &amp; online portal.
                      </p>
                    </div>
                    <Link
                      href="/dashboard"
                      className="inline-flex h-8 w-full items-center justify-center rounded-full bg-slate-950 text-[11px] font-semibold text-white transition hover:bg-slate-800 dark:bg-white dark:text-slate-950"
                    >
                      Open Live
                    </Link>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT STACK */}
            <div className="space-y-4 lg:col-span-3">
              {/* Top Right Card: Online Orders Sparkline */}
              <div className="animate-float-slow rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-lg shadow-indigo-500/8 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-violet-50 text-violet-600 dark:bg-violet-950 dark:text-violet-300">
                    <Globe className="h-3.5 w-3.5" />
                  </span>
                  <span className="font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                    BDT 42,890
                  </span>
                </div>

                <svg viewBox="0 0 220 46" className="mt-2 h-11 w-full overflow-visible">
                  <path
                    d="M0,30 C30,10 50,38 80,22 C110,6 135,34 165,18 C185,8 205,20 220,8"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    className="animate-dash-flow text-violet-600 dark:text-violet-400"
                  />
                </svg>

                <div className="mt-1 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-bold text-slate-900 dark:text-white">
                      Online Web Orders
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Patient Self-Checkout
                    </p>
                  </div>
                  <Badge variant="success" className="font-mono text-[10px]">
                    +18.4%
                  </Badge>
                </div>
              </div>

              {/* Bottom Right Card: Weekly Income Dot Matrix */}
              <div className="animate-float-reverse rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-xl shadow-indigo-500/8 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/95">
                <div className="flex items-center justify-between">
                  <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-300">
                    <Receipt className="h-3.5 w-3.5" />
                  </span>
                  <span className="rounded-full border border-slate-200 px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300">
                    Weekly
                  </span>
                </div>

                {/* 7-column animated dot bar chart */}
                <div className="mt-3.5 grid grid-cols-7 gap-1.5">
                  {WEEKLY_INCOME_COLUMNS.map((filledCount, colIdx) => (
                    <div key={colIdx} className="flex flex-col-reverse items-center gap-1">
                      {Array.from({ length: 7 }).map((_, rowIdx) => {
                        const isFilled = rowIdx < filledCount;
                        return (
                          <span
                            key={rowIdx}
                            className={`h-2 w-2 rounded-xs transition-all ${
                              isFilled
                                ? colIdx >= 5
                                  ? 'bg-indigo-600 dark:bg-indigo-400'
                                  : 'bg-indigo-400/75 dark:bg-indigo-500/60'
                                : 'bg-slate-100 dark:bg-slate-800'
                            }`}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>

                <div className="mt-3.5 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Weekly Total Revenue
                  </p>
                  <p className="font-mono text-xl font-extrabold text-slate-900 tabular-nums dark:text-white">
                    BDT 2,31,948.80
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* SECTION 2: Aceternity Vertical Tracing-Beam Split Showcase ("How the Pharmacy Dashboard Works") */}
      <section
        id="how-it-works"
        className="bg-white py-16 sm:py-24 dark:bg-slate-950"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Centered Minimal Header */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto flex max-w-3xl flex-col items-center text-center"
          >
            <AceternityEyebrow>Live Interactive Walkthrough</AceternityEyebrow>
            <h2 className="font-display mt-4 text-balance text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.65rem] dark:text-white">
              How the{' '}
              <span className="bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-500 bg-clip-text text-transparent dark:from-purple-400 dark:via-violet-400 dark:to-fuchsia-400">
                Pharmacy Dashboard
              </span>{' '}
              Works
            </h2>
            <p className="mt-3 max-w-xl text-pretty text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
              Select any workflow step on the left to test the live pharmacy dashboard on the
              right.
            </p>
          </motion.div>

          {/* Unified Architectural Split Frame (Matches Section 3 Bento Craft) */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="mt-12 grid grid-cols-1 overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm lg:grid-cols-12 dark:border-slate-800 dark:bg-slate-950"
          >
            {/* LEFT: Aceternity Vertical Tracing-Beam Stepper */}
            <div className="flex flex-col justify-between divide-y divide-slate-200/80 lg:col-span-5 dark:divide-slate-800">
              {/* Top Stepper Header Bar */}
              <div className="flex items-center justify-between px-6 py-4">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  4-Step Live Workflow
                </span>
                <button
                  type="button"
                  onClick={() => setAutoPlayTour((prev) => !prev)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-slate-200/90 bg-slate-50 px-3 text-[11px] font-semibold text-slate-700 transition hover:border-purple-300 hover:text-purple-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-purple-700"
                >
                  {autoPlayTour ? (
                    <>
                      <Pause className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                      <span>Auto-Play</span>
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                      <span>Paused</span>
                    </>
                  )}
                </button>
              </div>

              {/* 4 Expandable Vertical Step Rows */}
              <div className="flex flex-1 flex-col divide-y divide-slate-200/80 dark:divide-slate-800">
                {[
                  {
                    id: 0 as TourStepIndex,
                    stepNo: '01',
                    heading: 'Receive Stock & Map Racks',
                    tagline: 'Supplier intake, margin & shelf bins',
                    detail:
                      'Log supplier purchase batches with buy cost vs. MRP checks and assign every box to a Rack / Shelf / Bin.',
                    cta: 'Open Stock-In Ledger',
                    route: '/pos/purchases',
                    icon: Boxes,
                  },
                  {
                    id: 1 as TourStepIndex,
                    stepNo: '02',
                    heading: 'Scan Barcodes & Print QR',
                    tagline: 'F2 scan, FEFO batch pick & receipt',
                    detail:
                      'Scan barcodes at counter speed, auto-pick earliest-expiring FEFO stock, and print QR tax invoices.',
                    cta: 'Open POS Counter',
                    route: '/pos',
                    icon: ScanBarcode,
                  },
                  {
                    id: 2 as TourStepIndex,
                    stepNo: '03',
                    heading: 'Fulfill Orders & Auto-Restock',
                    tagline: 'Online portal queue & batch restore',
                    detail:
                      'Pick online patient orders using rack chips, confirm to notify patients, or cancel with atomic batch restock.',
                    cta: 'Open Orders Queue',
                    route: '/pos/orders',
                    icon: Globe,
                  },
                  {
                    id: 3 as TourStepIndex,
                    stepNo: '04',
                    heading: 'Control Roles & Branch Profit',
                    tagline: 'Live RBAC switches, E-Rx & margins',
                    detail:
                      'Enforce branch-scoped staff permissions with AuditLogs, load doctor E-Rx in 1 click, and compare margins.',
                    cta: 'Open Live Dashboard',
                    route: '/dashboard',
                    icon: ShieldCheck,
                  },
                ].map((item) => {
                  const isActive = activeTourStep === item.id;
                  const StepIcon = item.icon;
                  return (
                    <div
                      key={item.id}
                      onClick={() => {
                        setActiveTourStep(item.id);
                        setAutoPlayTour(false);
                      }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setActiveTourStep(item.id);
                          setAutoPlayTour(false);
                        }
                      }}
                      className={`group relative cursor-pointer px-6 py-5 transition-colors focus:outline-none ${
                        isActive
                          ? 'bg-purple-50/45 dark:bg-purple-950/25'
                          : 'hover:bg-slate-50/75 dark:hover:bg-slate-900/40'
                      }`}
                    >
                      {/* Aceternity Vertical Tracing Beam on Active Step */}
                      {isActive && (
                        <motion.span
                          layoutId="walkthrough-beam"
                          transition={{ type: 'spring', bounce: 0.18, duration: 0.5 }}
                          className="absolute inset-y-0 left-0 w-1 bg-gradient-to-b from-purple-600 via-violet-500 to-fuchsia-500"
                        />
                      )}

                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3.5">
                          <span
                            className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                              isActive
                                ? 'bg-purple-600 text-white shadow-sm shadow-purple-500/25'
                                : 'border border-slate-200/80 bg-white text-slate-500 group-hover:border-purple-300 group-hover:text-purple-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400'
                            }`}
                          >
                            <StepIcon className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={`font-mono text-[10px] font-bold uppercase tracking-wider ${
                                  isActive
                                    ? 'text-purple-600 dark:text-purple-400'
                                    : 'text-slate-400 dark:text-slate-500'
                                }`}
                              >
                                {item.stepNo}
                              </span>
                              <h3
                                className={`font-display text-sm font-bold sm:text-base ${
                                  isActive
                                    ? 'text-slate-900 dark:text-white'
                                    : 'text-slate-700 group-hover:text-slate-900 dark:text-slate-300 dark:group-hover:text-white'
                                }`}
                              >
                                {item.heading}
                              </h3>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                              {item.tagline}
                            </p>
                          </div>
                        </div>

                        <ChevronRight
                          className={`mt-2 h-4 w-4 shrink-0 transition-transform ${
                            isActive
                              ? 'rotate-90 text-purple-600 dark:text-purple-400'
                              : 'text-slate-400 group-hover:translate-x-0.5'
                          }`}
                        />
                      </div>

                      <AnimatePresence initial={false}>
                        {isActive && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden pl-12"
                          >
                            <p className="mt-3 text-xs leading-relaxed text-slate-600 sm:text-sm dark:text-slate-300">
                              {item.detail}
                            </p>
                            <div className="mt-3.5 flex items-center gap-3">
                              <Link
                                href={item.route}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1.5 rounded-full bg-purple-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-purple-500"
                              >
                                <span>{item.cta}</span>
                                <ArrowRight className="h-3.5 w-3.5" />
                              </Link>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {/* Smooth 2px Auto-Play Progress Track along Active Row */}
                      {isActive && autoPlayTour && (
                        <div className="absolute inset-x-0 bottom-0 h-0.5 bg-purple-100 dark:bg-purple-950/60">
                          <motion.div
                            key={`progress-${activeTourStep}`}
                            initial={{ scaleX: 0 }}
                            animate={{ scaleX: 1 }}
                            transition={{ duration: 5, ease: 'linear' }}
                            style={{ transformOrigin: 'left' }}
                            className="h-full w-full bg-gradient-to-r from-purple-600 to-fuchsia-500"
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RIGHT: Full-Bleed Elevated Live Interactive Stage */}
            <div className="flex flex-col justify-between border-t border-slate-200/80 bg-gradient-to-br from-[#faf7ff] via-white to-[#f4eeff] p-6 sm:p-8 lg:col-span-7 lg:border-t-0 lg:border-l dark:border-slate-800 dark:from-[#120b24] dark:via-slate-950 dark:to-[#160d2c]">
              {/* Top Stage Breadcrumb Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-5">
                <div className="inline-flex items-center gap-2 rounded-full border border-purple-200/80 bg-white/90 px-3 py-1 text-xs font-medium text-slate-700 shadow-2xs dark:border-purple-800/70 dark:bg-slate-900/90 dark:text-slate-200">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-purple-600 dark:bg-purple-400" />
                  <span className="font-mono text-[11px]">
                    PharmaCloud / {TOUR_STEPS[activeTourStep].title}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTourStep(((activeTourStep + 1) % 4) as TourStepIndex);
                    setAutoPlayTour(false);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/90 px-3 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-purple-300 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
                >
                  <span>Next Step</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Active Interactive Dashboard Canvas */}
              <div className="flex flex-1 flex-col justify-center">
                <AnimatePresence mode="wait">
                  {activeTourStep === 0 && (
                    <motion.div
                      key="stage-0"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/70 dark:text-purple-300">
                            <Truck className="h-5 w-5" />
                          </span>
                          <div>
                            <p className="text-sm font-bold text-slate-900 dark:text-white">
                              Azithrocin 500mg &bull; Supplier Intake
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              Batch #AZ-2603 &bull; Auto-Assigned to Zone A
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => setSimStockQty((q) => q + 50)}
                            className="h-9 rounded-full bg-purple-600 px-4 text-xs text-white shadow-sm hover:bg-purple-500 dark:bg-purple-600 dark:hover:bg-purple-500"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            +50 Units
                          </Button>
                          {simStockQty > 150 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setSimStockQty(150)}
                              className="h-9 rounded-full px-3 text-xs"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Buy Cost
                          </p>
                          <p className="mt-1 font-mono text-lg font-bold text-slate-900 dark:text-white">
                            BDT 22.00
                          </p>
                        </div>
                        <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            Selling MRP
                          </p>
                          <p className="mt-1 font-mono text-lg font-bold text-purple-600 dark:text-purple-400">
                            BDT 35.00{' '}
                            <span className="text-xs font-semibold text-slate-500">(+37%)</span>
                          </p>
                        </div>
                        <div className="rounded-2xl border border-purple-200 bg-purple-50/85 p-4 shadow-2xs dark:border-purple-900 dark:bg-purple-950/45">
                          <p className="text-[11px] font-medium text-purple-700 dark:text-purple-300">
                            Live Batch Value
                          </p>
                          <motion.p
                            key={simStockQty}
                            initial={{ scale: 1.07 }}
                            animate={{ scale: 1 }}
                            className="mt-1 font-mono text-lg font-bold text-purple-700 tabular-nums dark:text-purple-200"
                          >
                            BDT {(simStockQty * 22).toLocaleString()}
                          </motion.p>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center justify-between text-xs">
                          <span className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100">
                            <MapPin className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                            Physical Warehouse Rack Map (Zone A)
                          </span>
                          <span className="font-mono text-xs font-bold text-purple-600 dark:text-purple-400">
                            {simStockQty} Units Ready
                          </span>
                        </div>
                        <div className="mt-3 grid grid-cols-3 gap-2.5 font-mono text-xs">
                          {[
                            { code: 'R1/S1/B1', qty: '42', active: false },
                            { code: 'R1/S1/B2', qty: '18', active: false },
                            { code: 'R1/S1/B3', qty: '64', active: false },
                            { code: 'R1/S2/B1', qty: `${simStockQty}`, active: true },
                            { code: 'R1/S2/B2', qty: '25', active: false },
                            { code: 'R1/S2/B3', qty: '90', active: false },
                          ].map((bin) => (
                            <motion.div
                              key={bin.active ? `${bin.code}-${simStockQty}` : bin.code}
                              initial={bin.active ? { scale: 0.94 } : false}
                              animate={{ scale: 1 }}
                              transition={{ type: 'spring', stiffness: 320, damping: 20 }}
                              className={`rounded-xl border p-3 text-center transition ${
                                bin.active
                                  ? 'border-purple-500 bg-purple-600 text-white shadow-md shadow-purple-500/20'
                                  : 'border-slate-200/80 bg-slate-50/75 text-slate-600 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400'
                              }`}
                            >
                              <p className="text-[10px] opacity-80">{bin.code}</p>
                              <p className="mt-0.5 text-sm font-bold tabular-nums">{bin.qty} u</p>
                            </motion.div>
                          ))}
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {activeTourStep === 1 && (
                    <motion.div
                      key="stage-1"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-4"
                    >
                      <div className="relative flex items-center justify-between overflow-hidden rounded-2xl border border-purple-200/90 bg-white px-4 py-3.5 shadow-xs dark:border-purple-900 dark:bg-slate-900">
                        <div className="flex items-center gap-3">
                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/70 dark:text-purple-300">
                            <ScanBarcode className="h-5 w-5" />
                          </span>
                          <div>
                            <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              BARCODE 890123450091
                            </p>
                            <p className="text-[11px] font-medium text-purple-600 dark:text-purple-400">
                              FEFO Auto-Picked &bull; Rack R1/S2/B1
                            </p>
                          </div>
                        </div>
                        <div className="flex h-7 items-stretch gap-0.5 opacity-80">
                          {[2, 1, 3, 1, 2, 2, 1, 3, 1, 2].map((w, i) => (
                            <span
                              key={i}
                              style={{ width: `${w * 2}px` }}
                              className="bg-slate-800 dark:bg-slate-200"
                            />
                          ))}
                        </div>
                        <span
                          aria-hidden="true"
                          className="animate-scan-laser pointer-events-none absolute left-0 right-0 h-0.5 bg-gradient-to-r from-transparent via-rose-500 to-transparent shadow-[0_0_8px_rgba(244,63,94,0.9)]"
                        />
                      </div>

                      <div className="grid gap-4 sm:grid-cols-12">
                        <div className="flex flex-col justify-between space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:col-span-7 dark:border-slate-800 dark:bg-slate-900">
                          <div className="flex items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900 dark:text-white">
                                Azithrocin 500mg
                              </p>
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                                BDT 35 each &bull;{' '}
                                <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                                  {simPosRemaining} left on shelf
                                </span>
                              </p>
                            </div>
                            <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-slate-700 dark:bg-slate-950">
                              <button
                                type="button"
                                aria-label="Decrease simulated qty"
                                onClick={() => setSimPosQty((q) => Math.max(1, q - 1))}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-slate-800"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="w-8 text-center font-mono text-sm font-bold tabular-nums">
                                {simPosQty}
                              </span>
                              <button
                                type="button"
                                aria-label="Increase simulated qty"
                                onClick={() => setSimPosQty((q) => Math.min(10, q + 1))}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg hover:bg-white dark:hover:bg-slate-800"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 text-center font-mono text-xs">
                            <div className="rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/70 dark:bg-slate-950 dark:ring-slate-800">
                              <p className="text-[10px] text-slate-400">Subtotal</p>
                              <p className="mt-0.5 font-bold text-slate-900 dark:text-white">
                                {simPosSubtotal.toFixed(0)}
                              </p>
                            </div>
                            <div className="rounded-xl bg-slate-50 p-2.5 ring-1 ring-slate-200/70 dark:bg-slate-950 dark:ring-slate-800">
                              <p className="text-[10px] text-slate-400">5% Disc</p>
                              <p className="mt-0.5 font-bold text-amber-600">
                                -{simPosDiscount.toFixed(2)}
                              </p>
                            </div>
                            <div className="rounded-xl bg-purple-600 p-2.5 text-white">
                              <p className="text-[10px] text-purple-100">Net Paid</p>
                              <p className="mt-0.5 font-bold">{simPosNet.toFixed(2)}</p>
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-4 text-center shadow-xs sm:col-span-5 dark:border-slate-800 dark:bg-slate-900">
                          <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2.5 py-0.5 text-[10px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Verified QR Receipt
                          </span>
                          <div className="my-2 rounded-xl border border-slate-200 bg-white p-2">
                            <QRCodeSVG
                              value={JSON.stringify({
                                invoice: 'INV-POS-904218',
                                qty: simPosQty,
                                net: simPosNet,
                              })}
                              size={96}
                            />
                          </div>
                          <div>
                            <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              INV-POS-904218
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Live Thermal Print Ready
                            </p>
                          </div>
                        </div>
                      </div>
                    </motion.div>
                  )}

                  {activeTourStep === 2 && (
                    <motion.div
                      key="stage-2"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="space-y-4"
                    >
                      <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
                              WEB-2026-8F4A
                            </span>
                            <Badge
                              variant={
                                simWebStatus === 'PAID'
                                  ? 'info'
                                  : simWebStatus === 'CANCELLED'
                                    ? 'danger'
                                    : 'warning'
                              }
                            >
                              {simWebStatus}
                            </Badge>
                          </div>
                          <span className="rounded-full bg-purple-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                            ONLINE PORTAL
                          </span>
                        </div>

                        <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">
                          <strong>Sadia Rahman</strong> &bull; Cardivas 3.125mg (&times;2 strips)
                        </p>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                          <span className="inline-flex items-center gap-1.5 rounded-xl bg-purple-50 px-3 py-1.5 text-xs font-semibold text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                            <MapPin className="h-3.5 w-3.5" />
                            Pick from Rack R2 / S1 / B3
                          </span>

                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => setSimWebStatus('PAID')}
                              className="h-9 rounded-full bg-purple-600 px-4 text-xs text-white hover:bg-purple-500 dark:bg-purple-600 dark:hover:bg-purple-500"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Confirm Paid
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setSimWebStatus('CANCELLED')}
                              className="h-9 rounded-full border-rose-300 px-4 text-xs text-rose-600 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              Cancel &amp; Restock
                            </Button>
                          </div>
                        </div>
                      </div>

                      <div
                        className={`rounded-2xl border p-5 transition ${
                          simWebStatus === 'PAID'
                            ? 'border-purple-300 bg-purple-50/75 dark:border-purple-800 dark:bg-purple-950/35'
                            : simWebStatus === 'CANCELLED'
                              ? 'border-rose-300 bg-rose-50/75 dark:border-rose-800 dark:bg-rose-950/35'
                              : 'border-slate-200/90 bg-white dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                            <BellRing className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                            Live System Outcome
                          </span>
                          {simWebStatus !== 'PENDING' && (
                            <button
                              type="button"
                              onClick={() => setSimWebStatus('PENDING')}
                              className="text-xs font-semibold text-purple-600 hover:underline dark:text-purple-400"
                            >
                              Reset
                            </button>
                          )}
                        </div>

                        <AnimatePresence mode="wait">
                          {simWebStatus === 'PAID' && (
                            <motion.div
                              key="paid"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ duration: 0.2 }}
                              className="mt-3 space-y-2 text-xs"
                            >
                              <p className="font-semibold text-purple-700 dark:text-purple-300">
                                SmartNotification Dispatched to Patient:
                              </p>
                              <p className="rounded-xl bg-white p-3.5 text-slate-700 ring-1 ring-purple-200 dark:bg-slate-950 dark:text-slate-200 dark:ring-purple-800">
                                &ldquo;Your order WEB-2026-8F4A is confirmed and packed for
                                pickup.&rdquo;
                              </p>
                            </motion.div>
                          )}

                          {simWebStatus === 'CANCELLED' && (
                            <motion.div
                              key="cancelled"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ duration: 0.2 }}
                              className="mt-3 space-y-2 text-xs"
                            >
                              <p className="font-semibold text-rose-700 dark:text-rose-300">
                                Atomic Batch Stock Restored:
                              </p>
                              <div className="flex items-center justify-between rounded-xl bg-white p-3.5 font-mono ring-1 ring-rose-200 dark:bg-slate-950 dark:ring-rose-800">
                                <span>Batch CV-2601</span>
                                <span className="font-bold text-purple-600 dark:text-purple-400">
                                  48 &rarr; 50 (+2 units)
                                </span>
                              </div>
                            </motion.div>
                          )}

                          {simWebStatus === 'PENDING' && (
                            <motion.p
                              key="pending"
                              initial={{ opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -6 }}
                              transition={{ duration: 0.2 }}
                              className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300"
                            >
                              Click <strong>Confirm Paid</strong> above to notify the patient, or{' '}
                              <strong>Cancel &amp; Restock</strong> to return quantities safely to
                              shelf batch stock.
                            </motion.p>
                          )}
                        </AnimatePresence>
                      </div>
                    </motion.div>
                  )}

                  {activeTourStep === 3 && (
                    <motion.div
                      key="stage-3"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -12 }}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className="grid gap-4 sm:grid-cols-2"
                    >
                      <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                            <SlidersHorizontal className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                            Cashier RBAC Switches
                          </span>
                          <span className="rounded-full bg-purple-50 px-2 py-0.5 font-mono text-[10px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                            AuditLog
                          </span>
                        </div>
                        <div className="mt-3.5 space-y-2.5">
                          {[
                            { key: 'discount' as const, label: 'Apply POS Discount (15%)' },
                            { key: 'stockIn' as const, label: 'Record Purchase Stock-In' },
                            { key: 'refund' as const, label: 'Refund & Restock Orders' },
                          ].map((perm) => {
                            const enabled = simRbacPerms[perm.key];
                            return (
                              <button
                                key={perm.key}
                                type="button"
                                onClick={() =>
                                  setSimRbacPerms((prev) => ({
                                    ...prev,
                                    [perm.key]: !prev[perm.key],
                                  }))
                                }
                                className="flex w-full items-center justify-between rounded-xl border border-slate-200/80 bg-slate-50/75 px-3 py-2.5 text-left text-xs transition hover:border-purple-400 dark:border-slate-800 dark:bg-slate-950/60"
                              >
                                <span className="font-medium text-slate-700 dark:text-slate-200">
                                  {perm.label}
                                </span>
                                <span
                                  className={`inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                                    enabled
                                      ? 'justify-end bg-purple-600'
                                      : 'justify-start bg-slate-300 dark:bg-slate-700'
                                  }`}
                                >
                                  <motion.span
                                    layout
                                    transition={{ type: 'spring', stiffness: 500, damping: 30 }}
                                    className="h-4 w-4 rounded-full bg-white shadow-2xs"
                                  />
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
                        <div>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-slate-900 dark:text-white">
                              Owner Branch Margin
                            </span>
                            <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                              +28.4%
                            </span>
                          </div>
                          <div className="mt-3.5 space-y-3 text-xs">
                            <div>
                              <div className="flex justify-between">
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  Main Branch (68%)
                                </span>
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  BDT 1,58,200
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: '68%' }}
                                  transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                                  className="h-full rounded-full bg-purple-600"
                                />
                              </div>
                            </div>
                            <div>
                              <div className="flex justify-between">
                                <span className="font-medium text-slate-700 dark:text-slate-300">
                                  Gulshan Branch (32%)
                                </span>
                                <span className="font-mono font-bold text-slate-900 dark:text-white">
                                  BDT 73,748
                                </span>
                              </div>
                              <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                <motion.div
                                  initial={{ width: 0 }}
                                  animate={{ width: '32%' }}
                                  transition={{
                                    duration: 0.7,
                                    delay: 0.1,
                                    ease: [0.22, 1, 0.36, 1],
                                  }}
                                  className="h-full rounded-full bg-violet-400"
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-purple-200 bg-purple-50/85 px-3 py-2.5 text-xs dark:border-purple-900 dark:bg-purple-950/40">
                          <span className="flex items-center gap-1.5 font-semibold text-purple-800 dark:text-purple-300">
                            <Stethoscope className="h-3.5 w-3.5 shrink-0" />
                            <span>Doctor E-Rx Synced</span>
                          </span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] font-bold text-purple-700 ring-1 ring-purple-200 dark:bg-slate-900 dark:text-purple-300 dark:ring-purple-800">
                            1-Click POS
                          </span>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* SECTION 3: Pattern-Free Aceternity Architectural 2x2 Bento + Card Hover Strip */}
      <section
        id="features"
        className="border-t border-slate-200/70 bg-white py-16 sm:py-24 dark:border-slate-800/70 dark:bg-slate-950"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Centered Minimal Header */}
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.25 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="mx-auto flex max-w-3xl flex-col items-center text-center"
          >
            <AceternityEyebrow>Built For Real Pharmacies</AceternityEyebrow>
            <h2 className="font-display mt-4 text-balance text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-[2.65rem] dark:text-white">
              Every batch, rack, prescription &amp; branch &mdash;{' '}
              <span className="bg-gradient-to-r from-purple-600 via-violet-600 to-fuchsia-500 bg-clip-text text-transparent dark:from-purple-400 dark:via-violet-400 dark:to-fuchsia-400">
                in one system
              </span>
            </h2>
            <p className="mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
              Everything counter staff, pharmacists, and multi-branch owners need &mdash; cleanly
              connected on one fast ledger.
            </p>
          </motion.div>

          {/* Part A: Aceternity Unified 2x2 Architectural Bento Showcase */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="mt-12 grid grid-cols-1 overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm lg:grid-cols-2 dark:border-slate-800 dark:bg-slate-950"
          >
            {/* Cell 1 (Top-Left): FEFO Expiry & Batch Radar */}
            <AceternityBentoCell className="border-b border-slate-200/80 lg:border-r dark:border-slate-800">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    <PackageCheck className="h-4 w-4" />
                    FEFO Expiry Guard
                  </span>
                  <Link
                    href="/inventory"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition hover:text-purple-600 dark:text-slate-400 dark:hover:text-purple-300"
                  >
                    Inspect Batches
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <h3 className="font-display mt-3 text-xl font-bold text-slate-900 dark:text-white">
                  Zero Expiry Losses at Checkout
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Picks earliest-expiring stock automatically and alerts your team before dead stock
                  eats into profit.
                </p>
              </div>

              <div className="mt-6 space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                {[
                  {
                    med: 'Augmentin 625mg',
                    meta: 'Batch #B2409 • Exp in 14d',
                    status: 'FEFO 1st',
                    boxClass:
                      'border-amber-200/80 bg-amber-50/75 dark:border-amber-900/60 dark:bg-amber-950/30',
                    badge: 'warning' as const,
                  },
                  {
                    med: 'Napa Extend 665mg',
                    meta: '8 strips left • Min 20',
                    status: 'Reorder',
                    boxClass:
                      'border-rose-200/80 bg-rose-50/75 dark:border-rose-900/60 dark:bg-rose-950/30',
                    badge: 'danger' as const,
                  },
                  {
                    med: 'Omeprazole 20mg',
                    meta: '142 strips • Rack R2/S1',
                    status: 'Safe',
                    boxClass:
                      'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-950/70',
                    badge: 'info' as const,
                  },
                ].map((item, idx) => {
                  const spotlight = featureTick % 3 === idx;
                  return (
                    <div
                      key={item.med}
                      className={`relative flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs ${item.boxClass}`}
                    >
                      {spotlight && (
                        <motion.span
                          layoutId="bento-fefo-spot"
                          transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }}
                          className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-purple-500/40 shadow-2xs"
                        />
                      )}
                      <div className="relative z-10 min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">
                          {item.med}
                        </p>
                        <p className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {item.meta}
                        </p>
                      </div>
                      {item.badge === 'info' ? (
                        <span className="relative z-10 shrink-0 rounded-full bg-purple-100 px-2.5 py-0.5 text-[10px] font-semibold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                          {item.status}
                        </span>
                      ) : (
                        <Badge variant={item.badge} className="relative z-10 shrink-0 text-[10px]">
                          {item.status}
                        </Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            </AceternityBentoCell>

            {/* Cell 2 (Top-Right): 2-Second Physical Rack & Bin Locator */}
            <AceternityBentoCell className="border-b border-slate-200/80 dark:border-slate-800">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    <MapPin className="h-4 w-4" />
                    2-Second Rack Locator
                  </span>
                  <Link
                    href="/inventory/racks"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition hover:text-purple-600 dark:text-slate-400 dark:hover:text-purple-300"
                  >
                    Open Rack Map
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <h3 className="font-display mt-3 text-xl font-bold text-slate-900 dark:text-white">
                  Instant Shelf &amp; Bin Coordinates
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Every lot maps cleanly to a Rack, Shelf, and Bin so any staff member finds items
                  instantly.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <AnimatePresence mode="wait">
                  <motion.div
                    key={activeBin.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -4 }}
                    transition={{ duration: 0.2 }}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate font-semibold text-slate-900 dark:text-white">
                        {activeBin.med}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-purple-600 dark:text-purple-400">
                        {activeBin.stock}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                      <span className="rounded-lg bg-white px-2.5 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-950 dark:text-slate-200 dark:ring-slate-700">
                        Rack R1
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-purple-400" />
                      <span className="rounded-lg bg-white px-2.5 py-1.5 font-semibold text-slate-700 ring-1 ring-slate-200/80 dark:bg-slate-950 dark:text-slate-200 dark:ring-slate-700">
                        {activeBin.shelf}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 text-purple-400" />
                      <span className="rounded-lg bg-purple-600 px-2.5 py-1.5 font-bold text-white shadow-2xs">
                        Bin {activeBin.id}
                      </span>
                    </div>
                  </motion.div>
                </AnimatePresence>

                <div className="mt-4 grid grid-cols-4 gap-2 font-mono text-[11px]">
                  {BENTO_RACK_BINS.map((bin, idx) => {
                    const isActive = activeBinIdx === idx;
                    return (
                      <button
                        key={bin.id}
                        type="button"
                        onClick={() => setSelectedBinIdx(idx)}
                        className={`relative rounded-xl py-2.5 text-center font-bold transition-colors ${
                          isActive
                            ? 'text-white'
                            : 'border border-slate-200/80 bg-white text-slate-500 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="bento-bin-pill"
                            transition={{ type: 'spring', bounce: 0.25, duration: 0.45 }}
                            className="absolute inset-0 rounded-xl bg-purple-600 shadow-sm"
                          />
                        )}
                        <span className="relative z-10">{bin.id}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </AceternityBentoCell>

            {/* Cell 3 (Bottom-Left): Connected POS, Web Orders & Doctor E-Rx */}
            <AceternityBentoCell className="border-b border-slate-200/80 lg:border-b-0 lg:border-r dark:border-slate-800">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    <Lock className="h-4 w-4" />
                    Atomic Stock Ledger
                  </span>
                  <span className="rounded-full bg-purple-50 px-2.5 py-0.5 font-mono text-[10px] font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                    0ms SYNC
                  </span>
                </div>
                <h3 className="font-display mt-3 text-xl font-bold text-slate-900 dark:text-white">
                  POS, Web Orders &amp; E-Rx Connected
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Counter checkout, online patient carts, purchases, and prescriptions share one
                  locked batch balance.
                </p>
              </div>

              <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {[
                    { title: 'Counter POS', sub: 'F2 Scan', icon: ShoppingCart },
                    { title: 'Web Orders', sub: 'Auto-Restock', icon: Receipt },
                    { title: 'Stock-In', sub: 'Batch Lock', icon: PackagePlus },
                    { title: 'Doctor E-Rx', sub: '1-Click Load', icon: Stethoscope },
                  ].map((node, idx) => {
                    const Icon = node.icon;
                    const active = featureTick % 4 === idx;
                    return (
                      <div
                        key={node.title}
                        className="relative flex flex-col items-center rounded-xl border border-slate-200/80 bg-white p-3 text-center dark:border-slate-800 dark:bg-slate-950/70"
                      >
                        {active && (
                          <motion.span
                            layoutId="bento-module-glow"
                            transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }}
                            className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-purple-500/40"
                          />
                        )}
                        <span
                          className={`relative z-10 inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors ${
                            active
                              ? 'bg-purple-600 text-white shadow-sm'
                              : 'bg-purple-50 text-purple-600 dark:bg-purple-950 dark:text-purple-300'
                          }`}
                        >
                          <Icon className="h-4 w-4" />
                        </span>
                        <p className="relative z-10 mt-2 text-[11px] font-bold text-slate-900 dark:text-white">
                          {node.title}
                        </p>
                        <p className="relative z-10 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {node.sub}
                        </p>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-3 flex items-center justify-between rounded-xl border border-purple-200/80 bg-purple-50/70 px-3 py-2 text-[11px] dark:border-purple-900/60 dark:bg-purple-950/35">
                  <span className="flex items-center gap-2 font-semibold text-purple-800 dark:text-purple-200">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-purple-600" />
                    No double-selling across counter or online portal
                  </span>
                  <span className="font-mono font-bold text-purple-700 dark:text-purple-300">
                    Active
                  </span>
                </div>
              </div>
            </AceternityBentoCell>

            {/* Cell 4 (Bottom-Right): Automated Refills & Multi-Branch Profit */}
            <AceternityBentoCell>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-purple-600 dark:text-purple-400">
                    <TrendingUp className="h-4 w-4" />
                    Refills &amp; Multi-Branch Analytics
                  </span>
                  <Link
                    href="/patients"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 transition hover:text-purple-600 dark:text-slate-400 dark:hover:text-purple-300"
                  >
                    Explore Retention
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
                <h3 className="font-display mt-3 text-xl font-bold text-slate-900 dark:text-white">
                  Branch Margins &amp; Chronic Refill Alerts
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                  Compare counter vs. web profit across branches while triggering automated 9-day and
                  chronic reminders.
                </p>
              </div>

              <div className="mt-6 grid gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-2 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-950/70">
                  <p className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Branch Channel Margin
                  </p>
                  {[
                    { branch: 'Main', pct: 64, margin: '+29%' },
                    { branch: 'Gulshan', pct: 52, margin: '+26%' },
                    { branch: 'Dhanmondi', pct: 71, margin: '+31%' },
                  ].map((row, idx) => (
                    <div key={row.branch} className="space-y-1 text-[11px]">
                      <div className="flex justify-between">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {row.branch}
                        </span>
                        <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                          {row.margin}
                        </span>
                      </div>
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <motion.div
                          initial={{ width: 0 }}
                          whileInView={{ width: `${row.pct}%` }}
                          viewport={{ once: true, amount: 0.4 }}
                          transition={{
                            duration: 0.8,
                            delay: idx * 0.08,
                            ease: [0.22, 1, 0.36, 1],
                          }}
                          className="h-full bg-purple-600"
                        />
                        <div className="h-full flex-1 bg-violet-200 dark:bg-violet-500/40" />
                      </div>
                    </div>
                  ))}
                </div>

                <div className="flex flex-col justify-between space-y-2.5 rounded-xl border border-slate-200/80 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950/70">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Metformin 500mg
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-purple-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                      <span className="h-1.5 w-1.5 animate-ping rounded-full bg-white" />
                      Sent
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    WhatsApp refill alert sent &bull; +34% repeat orders
                  </p>
                  <div className="rounded-lg bg-slate-50 p-2 dark:bg-slate-900">
                    <div className="flex justify-between text-[10px]">
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        Course Tracker
                      </span>
                      <span className="font-mono font-bold text-purple-600 dark:text-purple-400">
                        Day 7 / 9
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <motion.div
                        initial={{ width: 0 }}
                        whileInView={{ width: '78%' }}
                        viewport={{ once: true, amount: 0.5 }}
                        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }}
                        className="h-full rounded-full bg-gradient-to-r from-purple-600 to-violet-500"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </AceternityBentoCell>
          </motion.div>

          {/* Part B: Aceternity Card Hover Effect 4-Column Quick-Access Strip */}
          <AceternityHoverGrid
            className="mt-6"
            items={[
              {
                title: 'POS Terminal',
                description: 'Lightning barcode billing with FEFO batch auto-pick & QR invoices.',
                href: '/pos',
                badge: 'COUNTER',
                icon: <ShoppingCart className="h-4 w-4" />,
              },
              {
                title: 'Web & Counter Orders',
                description: 'Confirm patient orders or cancel with automatic stock restoration.',
                href: '/pos/orders',
                badge: 'OMNICHANNEL',
                icon: <Receipt className="h-4 w-4" />,
              },
              {
                title: 'Purchase Stock-In',
                description: 'Log supplier invoices, buy cost margins & rack bin locations.',
                href: '/pos/purchases',
                badge: 'LEDGER',
                icon: <PackagePlus className="h-4 w-4" />,
              },
              {
                title: 'Staff RBAC Matrix',
                description: 'Control role permissions across branches with signed AuditLogs.',
                href: '/rbac',
                badge: 'SECURITY',
                icon: <ShieldCheck className="h-4 w-4" />,
              },
            ]}
          />
        </div>
      </section>

      {/* SECTION 3B: StoreOS-Style "Up and running in 3 steps" Interactive Pharmacy Setup */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8">
        <div className="text-center">
          <div className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">
            <span className="h-2 w-2 rounded-full bg-purple-600 dark:bg-purple-400" />
            Getting Started
          </div>
          <h2 className="mt-3 text-balance text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
            Up and running in 3 steps
          </h2>
          <p className="mx-auto mt-3 max-w-2xl text-pretty text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
            Name your pharmacy, pick a plan, and choose your Pharmacy Website or Operations
            Dashboard &mdash; ready to run live in seconds.
          </p>
        </div>

        {/* Soft Lavender-Purple Ambient Stage Container */}
        <div className="relative mt-10 overflow-hidden rounded-[2rem] border border-purple-900/10 bg-gradient-to-b from-[#faf8ff] via-[#f4f0ff] to-[#ece6ff] px-4 py-10 shadow-xs sm:px-8 sm:py-12 dark:border-purple-900/40 dark:from-slate-900 dark:via-purple-950/30 dark:to-slate-900">
          {/* Ambient Corner Glows */}
          <div
            aria-hidden="true"
            className="animate-pulse-aura pointer-events-none absolute -left-20 -bottom-20 h-72 w-72 rounded-full bg-purple-300/40 blur-3xl dark:bg-purple-700/20"
          />
          <div
            aria-hidden="true"
            className="animate-pulse-aura pointer-events-none absolute -right-20 -bottom-16 h-72 w-72 rounded-full bg-violet-300/40 blur-3xl dark:bg-violet-700/20"
            style={{ animationDelay: '2s' }}
          />

          {/* Top Horizontal 3-Step Tablist */}
          <div
            role="tablist"
            aria-label="Pharmacy setup steps"
            className="relative z-10 mx-auto mb-8 flex max-w-3xl flex-wrap items-center justify-center gap-2 sm:flex-nowrap sm:gap-0"
          >
            {[
              { id: 0 as const, num: '1', label: 'Name your pharmacy' },
              { id: 1 as const, num: '2', label: 'Pick your plan' },
              { id: 2 as const, num: '3', label: 'Website or Dashboard' },
            ].map((tab, idx) => {
              const isActive = setupStep === tab.id;
              const isCompleted = setupStep > tab.id;
              return (
                <div key={tab.id} className="flex items-center sm:flex-1 sm:last:flex-none">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => {
                      setSetupStep(tab.id);
                      setSetupAutoPlay(false);
                    }}
                    className={`inline-flex h-11 items-center gap-2.5 rounded-full px-3.5 py-2 text-sm transition-all duration-150 ${
                      isActive
                        ? 'bg-white/95 font-medium text-slate-900 shadow-sm ring-1 ring-purple-200/80 dark:bg-slate-800/90 dark:text-white dark:ring-purple-700/60'
                        : 'text-slate-600 hover:bg-white/55 dark:text-slate-400 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <span
                      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold transition-colors ${
                        isActive || isCompleted
                          ? 'bg-purple-600 text-white'
                          : 'border border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {isCompleted ? <Check className="h-3.5 w-3.5" /> : tab.num}
                    </span>
                    <span className="whitespace-nowrap">{tab.label}</span>
                  </button>

                  {idx < 2 && (
                    <span
                      aria-hidden="true"
                      className={`mx-3 hidden h-px flex-1 transition-colors duration-300 sm:block ${
                        setupStep > tab.id
                          ? 'bg-purple-500/60'
                          : 'bg-slate-900/12 dark:bg-slate-700'
                      }`}
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Centered Floating Pure-White Wizard Mockup Card */}
          <div className="relative z-10 mx-auto w-full max-w-[520px] rounded-2xl border border-purple-950/10 bg-white p-6 shadow-xl shadow-purple-950/10 dark:border-slate-800 dark:bg-slate-950">
            {/* Persistent Brand Chrome & 3-Segment Progress Bar */}
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold tracking-[0.16em] text-slate-900 dark:text-white">
                PHARMACLOUD
              </span>
              <span className="text-xs text-slate-400 dark:text-slate-500">Pharmacy setup</span>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1.5">
              {[0, 1, 2].map((seg) => (
                <div
                  key={seg}
                  className={`h-1 rounded-full transition-colors duration-300 ${
                    setupStep >= seg ? 'bg-purple-600' : 'bg-slate-200/80 dark:bg-slate-800'
                  }`}
                />
              ))}
            </div>

            {/* Step Stage Content */}
            <div key={setupStep} className="animate-fade-slide-up mt-6 min-h-[290px]">
              {setupStep === 0 && (
                <div className="flex min-h-[290px] flex-col justify-between">
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.16em] text-slate-400 uppercase">
                      Step 1 of 3
                    </p>
                    <h3 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                      Name your pharmacy
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Patients will see this name. Pick a subdomain for your storefront.
                    </p>

                    <div className="mt-5 space-y-3.5">
                      <div>
                        <label
                          htmlFor="setup-pharmacy-name"
                          className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Pharmacy name
                        </label>
                        <input
                          id="setup-pharmacy-name"
                          type="text"
                          value={setupName}
                          onFocus={() => setSetupAutoPlay(false)}
                          onChange={(e) => {
                            setSetupAutoPlay(false);
                            setSetupName(e.target.value);
                          }}
                          className="flex h-10 w-full rounded-[10px] border border-slate-200 bg-white px-3 text-sm text-slate-900 transition focus:border-purple-500 focus:outline-none focus:ring-2 focus:ring-purple-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                        />
                      </div>

                      <div>
                        <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          Pharmacy subdomain
                        </span>
                        <div className="flex h-10 items-center overflow-hidden rounded-[10px] border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
                          <span className="flex-1 truncate px-3 text-sm text-slate-900 dark:text-white">
                            {setupSlug}
                          </span>
                          <span className="flex h-full items-center gap-1.5 border-l border-slate-200 bg-[#f6f4ff] px-3 font-mono text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                            .pharmacloud.io
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSetupAutoPlay(false);
                      setSetupStep(1);
                    }}
                    className="mt-6 flex h-10 w-full items-center justify-center rounded-[10px] bg-gradient-to-r from-purple-600 to-violet-600 text-sm font-semibold text-white shadow-sm transition hover:from-purple-500 hover:to-violet-500"
                  >
                    Continue
                  </button>
                </div>
              )}

              {setupStep === 1 && (
                <div className="flex min-h-[290px] flex-col justify-between">
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.16em] text-slate-400 uppercase">
                      Step 2 of 3
                    </p>
                    <h3 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                      Pick your plan
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Starter runs counter POS &amp; racks. Pro adds online orders, E-Rx &amp;
                      multi-branch sync.
                    </p>
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* Starter Tile */}
                    <div className="flex flex-col justify-between rounded-[14px] border border-slate-200/80 bg-[#f6f4ff] p-4 transition hover:bg-[#eeebff] dark:border-slate-800 dark:bg-slate-900">
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          Starter
                        </p>
                        <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                          $29
                          <span className="text-xs font-normal text-slate-500"> /mo</span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                          POS billing, rack map &amp; stock alerts
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSetupAutoPlay(false);
                          setSetupPlan('Starter');
                          setSetupStep(2);
                        }}
                        className="mt-4 h-9 w-full rounded-[10px] border border-slate-200 bg-white text-xs font-semibold text-slate-800 transition hover:border-purple-400 hover:text-purple-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                      >
                        Choose Starter
                      </button>
                    </div>

                    {/* Pro Featured Tile */}
                    <div className="relative flex flex-col justify-between rounded-[14px] bg-purple-500/10 p-4 ring-1 ring-purple-500/25 dark:bg-purple-950/35 dark:ring-purple-500/40">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            Pro
                          </p>
                          <span className="rounded-full bg-purple-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                            Popular
                          </span>
                        </div>
                        <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-white">
                          $79
                          <span className="text-xs font-normal text-slate-500"> /mo</span>
                        </p>
                        <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                          Web orders, E-Rx &amp; custom RBAC matrix
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSetupAutoPlay(false);
                          setSetupPlan('Pro');
                          setSetupStep(2);
                        }}
                        className="mt-4 h-9 w-full rounded-[10px] bg-purple-600 text-xs font-semibold text-white shadow-xs transition hover:bg-purple-500"
                      >
                        Choose Pro
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {setupStep === 2 && (
                <div className="flex min-h-[290px] flex-col justify-between">
                  <div>
                    <p className="font-mono text-[11px] tracking-[0.16em] text-slate-400 uppercase">
                      Step 3 of 3
                    </p>
                    <h3 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                      Open Website or Dashboard
                    </h3>
                    <p className="mt-1 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">
                      Launch your branded pharmacy storefront or enter the live operations
                      dashboard.
                    </p>

                    <div className="mt-5 space-y-3">
                      <button
                        type="button"
                        onClick={() => {
                          setSetupAutoPlay(false);
                          setSetupTarget('DASHBOARD');
                        }}
                        className={`flex w-full items-center justify-between rounded-[14px] border p-3.5 text-left transition ${
                          setupTarget === 'DASHBOARD'
                            ? 'border-purple-500/45 bg-purple-500/8 ring-1 ring-purple-500/20 dark:border-purple-500/50 dark:bg-purple-950/35'
                            : 'border-slate-200 bg-[#f6f4ff] hover:bg-[#eeebff] dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-purple-600 dark:border-slate-700 dark:bg-slate-950 dark:text-purple-400">
                            <LayoutDashboard className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              Operations Dashboard
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              POS counter, rack map, orders &amp; RBAC
                            </p>
                          </div>
                        </div>
                        {setupTarget === 'DASHBOARD' && (
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSetupAutoPlay(false);
                          setSetupTarget('WEBSITE');
                        }}
                        className={`flex w-full items-center justify-between rounded-[14px] border p-3.5 text-left transition ${
                          setupTarget === 'WEBSITE'
                            ? 'border-purple-500/45 bg-purple-500/8 ring-1 ring-purple-500/20 dark:border-purple-500/50 dark:bg-purple-950/35'
                            : 'border-slate-200 bg-[#f6f4ff] hover:bg-[#eeebff] dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-slate-200/80 bg-white text-violet-600 dark:border-slate-700 dark:bg-slate-950 dark:text-violet-400">
                            <Globe className="h-4 w-4" />
                          </span>
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-white">
                              Pharmacy Website
                            </p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              Public storefront &amp; patient online portal
                            </p>
                          </div>
                        </div>
                        {setupTarget === 'WEBSITE' && (
                          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-purple-600 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </button>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSetupAutoPlay(false);
                      setSetupStep(3);
                    }}
                    className="mt-5 flex h-10 w-full items-center justify-center rounded-[10px] bg-gradient-to-r from-purple-600 to-violet-600 text-sm font-semibold text-white shadow-sm transition hover:from-purple-500 hover:to-violet-500"
                  >
                    Continue
                  </button>
                </div>
              )}

              {setupStep === 3 && (
                <div className="flex min-h-[290px] flex-col items-center justify-center text-center">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-purple-600 text-white shadow-md shadow-purple-500/30">
                    <Check className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
                    {setupDisplayName} is live
                  </h3>
                  <span className="mt-2 rounded-full bg-[#f6f4ff] px-3.5 py-1 font-mono text-xs text-purple-700 dark:bg-slate-900 dark:text-purple-300">
                    {setupSlug}.pharmacloud.io
                  </span>

                  <div className="mt-5 space-y-2 text-left text-xs text-slate-600 dark:text-slate-300">
                    <p className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                      {setupTarget === 'DASHBOARD'
                        ? 'Operations dashboard & rack POS live'
                        : 'Public pharmacy website & portal live'}
                    </p>
                    <p className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                      {setupPlan} plan &amp; RBAC roles configured
                    </p>
                    <p className="flex items-center gap-2">
                      <Check className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                      POS billing &amp; QR checkout ready
                    </p>
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                    {setupTarget === 'DASHBOARD' ? (
                      <Link
                        href="/dashboard"
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-purple-600 to-violet-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:from-purple-500 hover:to-violet-500"
                      >
                        Open Dashboard
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    ) : (
                      <a
                        href={getTenantStorefrontUrl('dhaka-care')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-purple-600 to-violet-600 px-4 text-xs font-semibold text-white shadow-sm transition hover:from-purple-500 hover:to-violet-500"
                      >
                        Open Website
                        <ArrowRight className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {!isLoggedIn && (
                      <Link
                        href="/register"
                        className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-purple-200 bg-purple-50/70 px-3 text-xs font-semibold text-purple-700 transition hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-300"
                      >
                        Register
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => setSetupStep(0)}
                      className="inline-flex h-9 items-center gap-1 rounded-[10px] border border-slate-200 px-3 text-xs font-medium text-slate-600 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Replay
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Dynamic Centered Step Caption */}
          <p className="relative z-10 mx-auto mt-6 min-h-[4.25rem] max-w-lg text-center text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            {setupCaption}
          </p>
        </div>
      </section>

      {/* SECTION 4: Live SaaS Plans & Pricing */}
      <section
        id="pricing"
        className="relative overflow-hidden bg-gradient-to-b from-white via-[#faf8ff] to-white py-20 sm:py-28 dark:from-slate-950 dark:via-purple-950/15 dark:to-slate-950"
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          {/* Centered Structured Pricing Header */}
          <div className="mx-auto max-w-2xl text-center">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-purple-50 px-3.5 py-1 text-xs font-semibold text-purple-700 ring-1 ring-purple-200/80 dark:bg-purple-950/70 dark:text-purple-300 dark:ring-purple-800">
              <Sparkles className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              Feature-Gated SaaS Plans
            </span>
            <h2 className="mt-3 text-balance text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">
              Transparent plans for single shops &amp; chains
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
              Every tier includes multi-tenant data isolation, atomic batch stock deduction, and QR
              tax invoice printing.
            </p>

            {/* Segmented Monthly / Yearly Toggle */}
            <div className="mt-7 inline-flex items-center rounded-full border border-slate-200/90 bg-slate-100/90 p-1 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setBillingCycle('MONTHLY')}
                className={`rounded-full px-5 py-2 text-xs font-semibold transition ${
                  billingCycle === 'MONTHLY'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Monthly
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('YEARLY')}
                className={`inline-flex items-center gap-2 rounded-full px-5 py-2 text-xs font-semibold transition ${
                  billingCycle === 'YEARLY'
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-800 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                Yearly
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold transition ${
                    billingCycle === 'YEARLY'
                      ? 'bg-purple-600 text-white'
                      : 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                  }`}
                >
                  Save 17%
                </span>
              </button>
            </div>
          </div>

          {/* 3-Column Elevated Tier Grid */}
          <div className="mt-14 grid items-stretch gap-7 lg:grid-cols-3">
            {plans.map((plan) => {
              const isPro = plan.plan_code === 'pro';
              const price = billingCycle === 'MONTHLY' ? plan.monthly_price : plan.yearly_price;
              const branchLabel = plan.max_branches === 1 ? 'Branch' : 'Branches';

              return (
                <div
                  key={plan.id}
                  className={`relative flex flex-col justify-between rounded-3xl p-7 transition-all duration-200 ${
                    isPro
                      ? 'border-2 border-purple-500 bg-gradient-to-b from-[#faf8ff] via-white to-white shadow-2xl shadow-purple-500/15 ring-4 ring-purple-500/10 lg:-translate-y-2 dark:from-purple-950/40 dark:via-slate-900 dark:to-slate-900'
                      : 'border border-slate-200/90 bg-white shadow-sm hover:-translate-y-1 hover:border-purple-300 hover:shadow-xl dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700'
                  }`}
                >
                  {isPro && (
                    <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-purple-600 to-violet-600 px-4 py-1 text-[11px] font-bold tracking-wider text-white uppercase shadow-md shadow-purple-500/30">
                      Most Popular
                    </span>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                        {plan.plan_name}
                      </h3>
                      {isPro && (
                        <span className="rounded-full bg-purple-100 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                          Best Value
                        </span>
                      )}
                    </div>
                    <p className="mt-1.5 min-h-[2.5rem] text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                      {getPlanTagline(plan.plan_code)}
                    </p>

                    <div className="mt-4 flex items-baseline gap-1.5">
                      <span className="font-mono text-4xl font-extrabold tracking-tight text-slate-900 tabular-nums dark:text-white">
                        {formatCurrency(price, 'USD')}
                      </span>
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        / {billingCycle === 'MONTHLY' ? 'month' : 'year'}
                      </span>
                    </div>

                    {/* Capacity Pills */}
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                        <Users className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                        Up to {plan.max_users} Users
                      </span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-slate-50/90 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200">
                        <Building2 className="h-3 w-3 text-purple-600 dark:text-purple-400" />
                        {plan.max_branches} {branchLabel}
                      </span>
                    </div>

                    {/* Refined Feature Checklist */}
                    <div className="mt-6 space-y-3 border-t border-slate-100 pt-5 dark:border-slate-800">
                      {plan.plan_features.map((pf) => {
                        const quotaText = formatFeatureQuota(pf.feature_key, pf.usage_limit);
                        const isUnlimited = pf.usage_limit === null;
                        return (
                          <div
                            key={pf.id}
                            className={`flex items-center justify-between gap-3 text-xs ${
                              pf.is_enabled ? '' : 'opacity-55'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2.5">
                              {pf.is_enabled ? (
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-purple-100 text-purple-600 dark:bg-purple-950/80 dark:text-purple-300">
                                  <Check className="h-3 w-3" />
                                </span>
                              ) : (
                                <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500">
                                  <Lock className="h-3 w-3" />
                                </span>
                              )}
                              <span
                                className={`truncate ${
                                  pf.is_enabled
                                    ? 'font-medium text-slate-800 dark:text-slate-200'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {pf.feature_name}
                              </span>
                            </span>

                            {pf.is_enabled && (
                              <span
                                className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                  isUnlimited
                                    ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                                }`}
                              >
                                {quotaText}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-7 pt-2">
                    <Link
                      href={
                        canManageSubscriptions
                          ? `/subscriptions?plan=${encodeURIComponent(plan.plan_code)}`
                          : `/register?plan=${encodeURIComponent(plan.plan_code)}`
                      }
                      className={`inline-flex h-11 w-full items-center justify-center gap-2 rounded-full text-xs font-semibold transition ${
                        isPro
                          ? 'bg-gradient-to-r from-purple-600 to-violet-600 text-white shadow-md shadow-purple-500/25 hover:from-purple-500 hover:to-violet-500'
                          : 'bg-slate-950 text-white shadow-xs hover:bg-purple-600 dark:bg-white dark:text-slate-950 dark:hover:bg-purple-400 dark:hover:text-white'
                      }`}
                    >
                      {canManageSubscriptions
                        ? `Manage ${plan.plan_name} Plan`
                        : `Start with ${plan.plan_name}`}
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Subtle Trust Reassurance Strip */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              No hidden setup fees
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              Switch or upgrade plans anytime
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              Instant subdomain provisioning
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
              Strict multi-tenant RBAC security
            </span>
          </div>
        </div>
      </section>

      {/* Bottom Executive CTA Banner */}
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6 lg:px-8">
        <div className="overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 p-8 text-white shadow-2xl sm:p-12">
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-center">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Ready to inspect the live pharmacy dashboard?
              </h2>
              <p className="text-sm text-slate-300 sm:text-base">
                Jump straight into POS counter billing, rack inventory mapping, online patient
                orders, and RBAC permission management.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                href="/dashboard"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-purple-600 px-6 text-sm font-semibold text-white shadow-md shadow-purple-500/25 transition hover:bg-purple-500"
              >
                Launch Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/pos"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-white/15 bg-white/5 px-6 text-sm font-semibold text-white transition hover:bg-white/10"
              >
                <ShoppingCart className="h-4 w-4" />
                Open POS Terminal
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* StoreOS-Style Editorial Dark Footer with Cropped Giant Wordmark */}
      <footer className="relative overflow-hidden border-t border-white/10 bg-[#0b091c] text-[#f5f3ff]">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-1/2 h-64 w-[54rem] -translate-x-1/2 rounded-full bg-purple-600/15 blur-3xl"
        />

        <div className="relative z-10 mx-auto max-w-7xl px-6 pt-20 pb-10 lg:px-8">
          <div className="flex flex-col justify-between gap-14 lg:flex-row">
            {/* Left Brand & Action Column */}
            <div className="max-w-xs shrink-0">
              <div className="mb-5 flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-purple-500 to-violet-600 text-white shadow-xs">
                  <Pill className="h-3.5 w-3.5" />
                </span>
                <span className="font-mono text-xs font-semibold tracking-[0.18em] text-purple-200 uppercase">
                  PharmaCloud
                </span>
              </div>

              <h3 className="text-4xl leading-[1.08] font-bold tracking-[-0.03em] text-white">
                Launch your <br />
                pharmacy
              </h3>

              <Link
                href="/register"
                className="group mt-8 flex items-center justify-between border-b border-white/25 pb-2.5 text-base font-medium text-white transition-all hover:border-purple-400 hover:text-purple-200"
              >
                <span>Create a free pharmacy</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>

              <p className="mt-3.5 text-xs font-medium leading-[18px] text-white/60">
                Get the console for POS billing, FEFO rack mapping, e-prescriptions, and online
                patient orders.
              </p>

              {/* Social Links */}
              <div className="mt-6 flex items-center gap-5">
                <a
                  href="#top"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-white/60 uppercase transition hover:text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                    <path d="M13.5 9H16V6h-2.5C11.57 6 10 7.57 10 9.5V11H8v3h2v7h3v-7h2.3l.7-3H13v-1.5c0-.28.22-.5.5-.5z" />
                  </svg>
                  Facebook
                </a>
                <a
                  href="#top"
                  className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-white/60 uppercase transition hover:text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current" aria-hidden="true">
                    <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                  </svg>
                  LinkedIn
                </a>
              </div>

              {/* Compact Trust Pills */}
              <div className="mt-6 flex flex-wrap gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-medium text-purple-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-400" />
                  99.9% Multi-Tenant SLA
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[10px] font-medium text-white/75">
                  FEFO &amp; RBAC Ready
                </span>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3 text-xs text-white/45">
                <span>&copy; 2026 PharmaCloud. All rights reserved.</span>
                <span className="font-mono text-[11px] text-purple-300/75">V2.4.0</span>
              </div>
            </div>

            {/* Right 4 Navigation Columns */}
            <div className="grid flex-1 grid-cols-2 gap-8 sm:grid-cols-4 lg:pl-12">
              <div>
                <h4 className="text-[11px] font-medium tracking-[0.2em] text-white uppercase">
                  Product
                </h4>
                <ul className="mt-4 space-y-2.5 text-sm">
                  <li>
                    <Link
                      href="/dashboard"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Dashboard
                    </Link>
                  </li>
                  <li>
                    <Link href="/pos" className="text-white/65 transition-colors hover:text-white">
                      POS Terminal
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/pos/orders"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Online Orders
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/pos/purchases"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Purchase &amp; Stock-In
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-[11px] font-medium tracking-[0.2em] text-white uppercase">
                  Operations
                </h4>
                <ul className="mt-4 space-y-2.5 text-sm">
                  <li>
                    <Link
                      href="/inventory/racks"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Physical Racks
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/inventory/medicines"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Medicines Catalog
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/patients"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Patients &amp; Courses
                    </Link>
                  </li>
                  <li>
                    <Link
                      href="/telemedicine"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Telemedicine E-Rx
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-[11px] font-medium tracking-[0.2em] text-white uppercase">
                  Platform
                </h4>
                <ul className="mt-4 space-y-2.5 text-sm">
                  <li>
                    <a
                      href="#how-it-works"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Dashboard Tour
                    </a>
                  </li>
                  <li>
                    <a
                      href="#features"
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Features
                    </a>
                  </li>
                  <li>
                    <a href="#pricing" className="text-white/65 transition-colors hover:text-white">
                      Plans &amp; Pricing
                    </a>
                  </li>
                  <li>
                    <Link href="/rbac" className="text-white/65 transition-colors hover:text-white">
                      RBAC Matrix
                    </Link>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-[11px] font-medium tracking-[0.2em] text-white uppercase">
                  Account
                </h4>
                <ul className="mt-4 space-y-2.5 text-sm">
                  {isLoggedIn ? (
                    <>
                      <li>
                        <Link
                          href={workspaceHref}
                          className="text-white/65 transition-colors hover:text-white"
                        >
                          {workspaceLabel}
                        </Link>
                      </li>
                      <li>
                        <button
                          type="button"
                          disabled={isLoggingOut}
                          onClick={handleLogout}
                          className="cursor-pointer text-white/65 transition-colors hover:text-white disabled:opacity-60"
                        >
                          Sign Out
                        </button>
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <Link
                          href="/register"
                          className="text-white/65 transition-colors hover:text-white"
                        >
                          Start Free Trial
                        </Link>
                      </li>
                      <li>
                        <Link href="/login" className="text-white/65 transition-colors hover:text-white">
                          Staff Sign In
                        </Link>
                      </li>
                    </>
                  )}
                  <li>
                    <Link
                      href={
                        auth.hydrated && auth.isAuthenticated
                          ? '/patient-portal'
                          : '/login?next=%2Fpatient-portal'
                      }
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Patient Portal
                    </Link>
                  </li>
                  <li>
                    <Link
                      href={canManageSubscriptions ? '/subscriptions' : '/#pricing'}
                      className="text-white/65 transition-colors hover:text-white"
                    >
                      Subscriptions
                    </Link>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </div>

        {/* Signature Oversized Cropped Bottom Gradient Wordmark */}
        <div aria-hidden="true" className="pointer-events-none select-none overflow-hidden pt-4">
          <p className="-mb-[1.3vw] text-center text-[12.2vw] leading-[0.76] font-black tracking-[-0.04em] whitespace-nowrap uppercase bg-gradient-to-b from-purple-300/65 via-purple-600/30 to-transparent bg-clip-text text-transparent">
            PHARMACLOUD
          </p>
        </div>
      </footer>
    </div>
  );
}
