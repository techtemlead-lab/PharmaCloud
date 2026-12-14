'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowRight,
  ChevronDown,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Stethoscope,
  User,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { canAccessRoute, getEffectivePortalRole } from '@/lib/rbac';
import { extractSubdomainFromHost } from '@/lib/subdomain';
import { cn } from '@/lib/utils';
import { useAppDispatch } from '@/store';
import { pharmacyApi, useLoginMutation } from '@/store/api/pharmacyApi';
import { setCredentials, type AuthActorType } from '@/store/slices/authSlice';
import { setActivePortal, setActiveTenant } from '@/store/slices/workspaceSlice';

const loginSchema = z.object({
  email: z.string().min(3, 'Email or phone is required'),
  password: z.string().min(4, 'Password is required'),
});

type LoginFormValues = z.infer<typeof loginSchema>;

const DEMO_PRESETS_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_DEMO_PRESETS === 'true' ||
  (process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_ENABLE_DEMO_PRESETS !== 'false');

const DEMO_PRESETS: {
  label: string;
  actor: AuthActorType;
  email: string;
  password: string;
  tenant_slug: string;
  badge: string;
}[] = DEMO_PRESETS_ENABLED
  ? [
      {
        label: 'Owner (Tariq)',
        actor: 'STAFF',
        email: 'tariq@dhakacare.test',
        password: 'Staff@1234',
        tenant_slug: 'dhaka-care',
        badge: 'OWNER',
      },
      {
        label: 'Pharmacist (Farhana)',
        actor: 'STAFF',
        email: 'farhana@dhakacare.test',
        password: 'Staff@1234',
        tenant_slug: 'dhaka-care',
        badge: 'PHARMACIST',
      },
      {
        label: 'Cashier (Rafiq)',
        actor: 'STAFF',
        email: 'rafiq@dhakacare.test',
        password: 'Staff@1234',
        tenant_slug: 'dhaka-care',
        badge: 'CASHIER',
      },
      {
        label: 'Doctor (Karim)',
        actor: 'STAFF',
        email: 'dr.karim@dhakacare.test',
        password: 'Staff@1234',
        tenant_slug: 'dhaka-care',
        badge: 'DOCTOR',
      },
      {
        label: 'Super Admin',
        actor: 'SUPER_ADMIN',
        email: 'root@saaspharmacy.test',
        password: 'Admin@1234',
        tenant_slug: '',
        badge: 'SAAS',
      },
      {
        label: 'Patient (Sadia)',
        actor: 'PATIENT',
        email: 'sadia.rahman@patient.test',
        password: 'Patient@1234',
        tenant_slug: '',
        badge: 'PATIENT',
      },
    ]
  : [];

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();

  const portalParam = (searchParams.get('portal') || '').toUpperCase();
  const reasonParam = (searchParams.get('reason') || '').toLowerCase();
  const nextQueryParam = (searchParams.get('next') || '').trim();
  const hasPendingCartReserve = nextQueryParam.includes('add_batch=');

  const [hostSlug, setHostSlug] = useState<string>('');
  const isSubdomain = Boolean(hostSlug);
  const initialActor: AuthActorType =
    portalParam === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'STAFF';

  const [actorType, setActorType] = useState<AuthActorType>(initialActor);
  const [loginError, setLoginError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showDemoPresets, setShowDemoPresets] = useState(false);
  const [login, { isLoading }] = useLoginMutation();

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues:
      !DEMO_PRESETS_ENABLED || portalParam === 'SUPER_ADMIN' || portalParam === 'PATIENT'
        ? { email: '', password: '' }
        : {
            email: 'tariq@dhakacare.test',
            password: 'Staff@1234',
          },
  });

  useEffect(() => {
    const detected =
      typeof window !== 'undefined' ? extractSubdomainFromHost(window.location.host) || '' : '';
    setHostSlug(detected);
    if (detected) {
      const wantsStaff =
        portalParam === 'STAFF' || portalParam === 'OWNER' || portalParam === 'DOCTOR';
      if (!wantsStaff) {
        setActorType('PATIENT');
        setValue('email', '');
        setValue('password', '');
      } else {
        setActorType('STAFF');
      }
    } else if (actorType === 'PATIENT') {
      setActorType('STAFF');
    }
  }, [portalParam, setValue]); // eslint-disable-line react-hooks/exhaustive-deps

  const reasonBanner =
    reasonParam === 'patient_subdomain_required' || (!isSubdomain && portalParam === 'PATIENT')
      ? 'Patient login is only allowed on your registered pharmacy subdomain login page (e.g. http://dhaka-care.localhost:3000/login), not on the main SaaS login page.'
      : reasonParam === 'patient_required'
        ? 'Please sign in with your Patient account to add this reserved medicine to your cart and complete checkout.'
        : reasonParam === 'token_expired'
          ? 'Your session token expired. Please sign in again to continue.'
          : reasonParam === 'session_invalid'
            ? 'Your previous session token was revoked or invalid. Please authenticate again.'
            : reasonParam === 'auth_unavailable'
              ? 'Unable to verify your access token right now. Please ensure the API server is running and sign in.'
              : reasonParam === 'auth_required'
                ? `Authentication is required to access that page${portalParam === 'PATIENT' ? ' (Patient Portal)' : initialActor === 'SUPER_ADMIN' ? ' (SaaS Owner)' : ''}.`
                : '';

  const visibleDemoPresets = DEMO_PRESETS.filter((preset) => {
    if (!isSubdomain) {
      return preset.actor !== 'PATIENT';
    }
    if (preset.actor === 'SUPER_ADMIN') return false;
    if (preset.actor === 'PATIENT') return true;
    return !preset.tenant_slug || preset.tenant_slug === hostSlug;
  });

  const applyPreset = (preset: (typeof DEMO_PRESETS)[number]) => {
    setActorType(preset.actor);
    setLoginError('');
    setValue('email', preset.email);
    setValue('password', preset.password);
  };

  const onSubmit = async (values: LoginFormValues) => {
    setLoginError('');
    try {
      const currentHostSlug =
        hostSlug ||
        (typeof window !== 'undefined' ? extractSubdomainFromHost(window.location.host) || '' : '');

      if (actorType === 'PATIENT' && !currentHostSlug) {
        const msg =
          'Patient login is only permitted on your registered pharmacy subdomain (e.g. http://<slug>.localhost:3000/login).';
        setLoginError(msg);
        toast.error(msg);
        return;
      }

      const resolvedTenantSlug =
        actorType === 'STAFF' || actorType === 'PATIENT'
          ? currentHostSlug || undefined
          : undefined;
      const result = await login({
        actor_type: actorType,
        email: values.email,
        password: values.password,
        tenant_slug: resolvedTenantSlug,
      }).unwrap();

      dispatch(setCredentials(result));
      if (result.tenant) {
        dispatch(
          setActiveTenant({
            tenantId: result.tenant.id,
            defaultBranchId: result.branch?.id ?? '',
          })
        );
      }
      if (actorType === 'SUPER_ADMIN') {
        dispatch(setActivePortal('SUPER_ADMIN'));
      } else if (actorType === 'PATIENT') {
        dispatch(setActivePortal('PATIENT'));
      } else if (String(result.user.user_type || '').toUpperCase() === 'DOCTOR') {
        dispatch(setActivePortal('DOCTOR'));
      } else {
        dispatch(setActivePortal('OWNER'));
      }
      dispatch(pharmacyApi.util.resetApiState());

      const displayName = String(result.user.full_name || result.user.email || 'User');
      toast.success(`Signed in as ${displayName}`);

      const nextRole = getEffectivePortalRole({
        isAuthenticated: true,
        actorType: result.actor_type,
        user: result.user,
      });
      const rawNext = (searchParams.get('next') || '').trim();
      const safeNextPath = rawNext.split('?')[0];
      const canRedirectNext =
        rawNext.startsWith('/') &&
        !rawNext.startsWith('//') &&
        !safeNextPath.startsWith('/login') &&
        !safeNextPath.startsWith('/register') &&
        canAccessRoute(nextRole, safeNextPath, result.permissions);

      const destination = canRedirectNext
        ? rawNext
        : nextRole === 'PATIENT'
          ? '/patient-portal'
          : '/dashboard';

      if (typeof window !== 'undefined') {
        window.location.assign(destination);
      } else {
        router.push(destination);
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Invalid credentials.';
      setLoginError(msg);
      toast.error(msg);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-10 text-slate-950 dark:bg-slate-950 dark:text-slate-50 sm:px-8">
      <div className="mx-auto grid w-full max-w-[1040px] items-center gap-12 lg:grid-cols-2 lg:gap-16">
        {/* Left Column: Clean Aceternity Pro Form Canvas */}
        <div className="mx-auto w-full max-w-[400px]">
          <Link
            href="/"
            className="mb-6 inline-flex items-center gap-2.5 text-slate-950 transition-opacity hover:opacity-80 dark:text-white"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 28 28"
              fill="none"
              className="h-7 w-7"
            >
              <rect x="2" y="2" width="11" height="11" rx="3.2" fill="currentColor" />
              <rect x="13" y="13" width="11" height="11" rx="3.2" fill="currentColor" />
              <circle cx="20.5" cy="7.5" r="3" className="fill-purple-600 dark:fill-purple-400" />
            </svg>
            <span className="font-display text-sm font-semibold tracking-tight">PharmaCloud</span>
          </Link>

          <h1 className="font-display text-[28px] font-bold tracking-tight text-slate-950 dark:text-white">
            Welcome back!
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-slate-500 dark:text-slate-400">
            We empower pharmacies and clinical teams to manage racks, FEFO inventory, and POS billing cleanly.
          </p>

          {reasonBanner && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/90 px-3.5 py-2.5 text-xs font-medium text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
              {reasonBanner}
            </div>
          )}

          {hasPendingCartReserve && (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              Your selected medicine will be added to your cart automatically right after sign in.
            </div>
          )}

          {loginError && (
            <div
              role="alert"
              className="mt-3 rounded-xl border border-rose-200 bg-rose-50/90 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
            >
              {loginError}
            </div>
          )}

          {isSubdomain && (
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-purple-200 bg-purple-50/90 px-3 py-1 text-xs font-semibold text-purple-800 dark:border-purple-900/60 dark:bg-purple-950/50 dark:text-purple-200">
              Pharmacy Subdomain Login · <span className="font-mono">{hostSlug}</span>
            </div>
          )}

          {/* Animated Actor Role Switcher */}
          <div
            role="tablist"
            aria-label="Portal role"
            className="mt-6 grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900"
          >
            {(isSubdomain
              ? ([
                  { id: 'PATIENT', label: 'Patient', icon: User },
                  { id: 'STAFF', label: 'Staff / Doctor', icon: Stethoscope },
                ] as const)
              : ([
                  { id: 'STAFF', label: 'Staff / Doctor', icon: Stethoscope },
                  { id: 'SUPER_ADMIN', label: 'Super Admin', icon: ShieldCheck },
                ] as const)
            ).map((tab) => {
              const Icon = tab.icon;
              const isActive = actorType === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setActorType(tab.id);
                    setLoginError('');
                  }}
                  className={cn(
                    'relative flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors',
                    isActive
                      ? 'text-slate-950 dark:text-white'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  )}
                >
                  {isActive && (
                    <motion.span
                      layoutId="login-actor-pill"
                      transition={{ type: 'spring', bounce: 0.2, duration: 0.38 }}
                      className="absolute inset-0 rounded-lg bg-white shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:ring-purple-500/30"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    <Icon
                      className={cn(
                        'h-3.5 w-3.5',
                        isActive ? 'text-purple-600 dark:text-purple-400' : ''
                      )}
                    />
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="login-email"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                {actorType === 'PATIENT' ? 'Email or Phone' : 'Email'}
              </label>
              <input
                id="login-email"
                type={actorType === 'PATIENT' ? 'text' : 'email'}
                autoComplete="email"
                {...register('email')}
                placeholder="youremail@yourdomain.com"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.email && <p className="text-xs text-rose-500">{errors.email.message}</p>}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="login-pass"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-pass"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  {...register('password')}
                  placeholder="Enter your password"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3 text-slate-400 transition-colors hover:text-slate-600 dark:hover:text-slate-300"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-xs text-rose-500">{errors.password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="mt-1 inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1c1c1e] text-sm font-medium text-white shadow-xs transition-all hover:bg-slate-900 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-purple-600 dark:hover:bg-purple-500"
            >
              {isLoading && <Lock className="h-3.5 w-3.5 animate-pulse" />}
              {isLoading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">or</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          {/* 3 Dark SSO Buttons */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              aria-label="Sign in with Google"
              onClick={() =>
                toast.info(
                  DEMO_PRESETS_ENABLED
                    ? 'SSO sign-in uses workspace OAuth in production. Use email credentials or Quick Demo below.'
                    : 'SSO sign-in uses workspace OAuth in production. Please sign in with your email and password.'
                )
              }
              className="flex h-10 cursor-pointer items-center justify-center rounded-lg bg-[#1c1c1e] transition-colors hover:bg-slate-800 dark:border dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4">
                <path
                  fill="#EA4335"
                  d="M12 5.04c1.64 0 3.11.56 4.27 1.67l3.2-3.2C17.52 1.69 14.99.67 12 .67 7.39.67 3.4 3.31 1.46 7.16l3.73 2.89C6.07 7.13 8.8 5.04 12 5.04z"
                />
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.44a5.5 5.5 0 0 1-2.39 3.61l3.69 2.87c2.16-1.99 3.75-4.92 3.75-8.67z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.19 14.05A7.01 7.01 0 0 1 4.82 12c0-.71.13-1.4.37-2.05L1.46 7.06A11.33 11.33 0 0 0 .25 12c0 1.83.44 3.57 1.21 5.09l3.73-3.04z"
                />
                <path
                  fill="#34A853"
                  d="M12 23.33c3.24 0 5.95-1.07 7.94-2.9l-3.69-2.87c-1.07.72-2.44 1.15-4.25 1.15-3.2 0-5.93-2.09-6.81-5.01l-3.73 3.04c1.94 3.85 5.93 6.59 10.54 6.59z"
                />
              </svg>
            </button>

            <button
              type="button"
              aria-label="Sign in with Facebook"
              onClick={() =>
                toast.info(
                  DEMO_PRESETS_ENABLED
                    ? 'SSO sign-in uses workspace OAuth in production. Use email credentials or Quick Demo below.'
                    : 'SSO sign-in uses workspace OAuth in production. Please sign in with your email and password.'
                )
              }
              className="flex h-10 cursor-pointer items-center justify-center rounded-lg bg-[#1c1c1e] transition-colors hover:bg-slate-800 dark:border dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4.5 w-4.5">
                <circle cx="12" cy="12" r="10" fill="#1877F2" />
                <path
                  fill="#FFFFFF"
                  d="M15.4 12.6l.4-2.6h-2.5V8.3c0-.7.3-1.4 1.4-1.4h1.1V4.7s-1-.2-2-.2c-2 0-3.3 1.2-3.3 3.4V10H8.3v2.6h2.2v6.3c.5.1 1 .1 1.5.1s1 0 1.5-.1v-6.3h1.9z"
                />
              </svg>
            </button>

            <button
              type="button"
              aria-label="Sign in with Apple"
              onClick={() =>
                toast.info(
                  DEMO_PRESETS_ENABLED
                    ? 'SSO sign-in uses workspace OAuth in production. Use email credentials or Quick Demo below.'
                    : 'SSO sign-in uses workspace OAuth in production. Please sign in with your email and password.'
                )
              }
              className="flex h-10 cursor-pointer items-center justify-center rounded-lg bg-[#1c1c1e] transition-colors hover:bg-slate-800 dark:border dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="#FFFFFF" className="h-4.5 w-4.5">
                <path d="M16.36 12.76c-.02-2.08 1.7-3.09 1.78-3.14-.97-1.42-2.48-1.61-3.01-1.63-1.28-.13-2.5.75-3.15.75-.65 0-1.65-.73-2.72-.71-1.4.02-2.69.81-3.41 2.06-1.46 2.53-.37 6.27 1.05 8.32.7 1 1.53 2.13 2.62 2.09 1.05-.04 1.45-.68 2.72-.68 1.27 0 1.63.68 2.74.66 1.13-.02 1.85-1.02 2.54-2.03.8-1.17 1.13-2.3 1.15-2.36-.03-.01-2.29-.88-2.31-3.33zM14.3 6.62c.58-.7.97-1.67.86-2.64-.83.03-1.84.55-2.44 1.25-.53.61-.99 1.6-.87 2.55.93.07 1.87-.47 2.45-1.16z" />
              </svg>
            </button>
          </div>

          <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Don&apos;t have an account?{' '}
            <Link
              href={(() => {
                const p = new URLSearchParams();
                if (portalParam === 'PATIENT' || actorType === 'PATIENT') {
                  p.set('portal', 'PATIENT');
                }
                if (nextQueryParam) {
                  p.set('next', nextQueryParam);
                }
                const qs = p.toString();
                return qs ? `/register?${qs}` : '/register';
              })()}
              className="font-medium text-purple-600 transition-colors hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300"
            >
              Sign up
            </Link>
          </p>

          {/* Discreet Collapsible Quick Demo Accounts (disabled in production builds unless explicitly opted in) */}
          <div className="mt-5 border-t border-slate-100 pt-4 dark:border-slate-800/80">
            {DEMO_PRESETS_ENABLED && visibleDemoPresets.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setShowDemoPresets((prev) => !prev)}
                  aria-expanded={showDemoPresets}
                  className="flex w-full cursor-pointer items-center justify-center gap-1.5 text-xs font-medium text-slate-500 transition-colors hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
                >
                  <KeyRound className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                  <span>Quick Demo Accounts ({visibleDemoPresets.length} roles)</span>
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 transition-transform duration-200',
                      showDemoPresets ? 'rotate-180' : ''
                    )}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {showDemoPresets && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: 'easeOut' }}
                      className="overflow-hidden"
                    >
                      <div className="mt-3 grid grid-cols-2 gap-1.5">
                        {visibleDemoPresets.map((preset) => (
                          <button
                            key={preset.email}
                            type="button"
                            onClick={() => {
                              applyPreset(preset);
                              toast.success(`Filled ${preset.label} credentials`);
                            }}
                            className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-1.5 text-left text-xs transition-colors hover:border-purple-400 hover:bg-purple-50/60 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-500/60 dark:hover:bg-purple-950/30"
                          >
                            <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                              {preset.label}
                            </span>
                            <span className="ml-1 font-mono text-[10px] font-semibold text-purple-600 dark:text-purple-400">
                              {preset.badge}
                            </span>
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </>
            )}

            <div className={DEMO_PRESETS_ENABLED && visibleDemoPresets.length > 0 ? 'mt-3 text-center' : 'text-center'}>
              <Link
                href="/"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300"
              >
                Back to Home <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>

        {/* Right Column: Obsidian Purple Luminous Testimonial Card */}
        <div className="hidden lg:flex lg:justify-end">
          <div className="relative flex h-[610px] w-full max-w-[460px] flex-col justify-end overflow-hidden rounded-[28px] border border-white/10 bg-[#0b0714] p-7 shadow-2xl">
            {/* Layered purple & lavender luminous horizon glow */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_95%_55%_at_55%_70%,rgba(147,51,234,0.62),rgba(124,58,237,0.34)_44%,transparent_76%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_72%_76%,rgba(216,180,254,0.34),rgba(168,85,247,0.16)_38%,transparent_68%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#07040e]/95 via-transparent to-[#07040e]/45"
            />

            {/* 4 beveled diamond glass tiles in upper-right quadrant */}
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -top-14 right-12 h-36 w-36 rotate-45 rounded-[26px] border border-white/10 bg-white/[0.03] shadow-[inset_0_1px_1px_rgba(255,255,255,0.14),0_12px_32px_rgba(0,0,0,0.45)]" />
              <div className="absolute top-12 -right-12 h-40 w-40 rotate-45 rounded-[28px] border border-white/12 bg-white/[0.035] shadow-[inset_0_1px_1px_rgba(255,255,255,0.16),0_12px_32px_rgba(0,0,0,0.45)]" />
              <div className="absolute top-20 right-24 h-40 w-40 rotate-45 rounded-[28px] border border-white/12 bg-white/[0.04] shadow-[inset_0_1px_1px_rgba(255,255,255,0.18),0_16px_36px_rgba(0,0,0,0.5)] backdrop-blur-[2px]" />
              <div className="absolute top-52 -right-4 h-36 w-36 rotate-45 rounded-[26px] border border-white/10 bg-white/[0.03] shadow-[inset_0_1px_1px_rgba(255,255,255,0.12),0_12px_32px_rgba(0,0,0,0.45)]" />
            </div>

            {/* Bottom frosted glass context & quote */}
            <div className="relative z-10 space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                  Pharmacy OS
                </span>
                <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                  Cloud Management
                </span>
              </div>

              <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-5 shadow-lg backdrop-blur-xl">
                <p className="text-[14px] leading-relaxed text-white/95">
                  PharmaCloud has completely transformed how our branches operate. What used to take
                  hours of manual batch reconciliation is now fully automated.
                </p>
                <div className="mt-4">
                  <p className="text-xs font-medium text-white/80">Dr. Tariq Hasan</p>
                  <p className="mt-0.5 text-xs text-white/60">
                    Managing Pharmacist,{' '}
                    <span className="font-semibold text-white/95">Dhaka Care Pharmacy</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white dark:bg-slate-950">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
        </div>
      }
    >
      <LoginContent />
    </Suspense>
  );
}
