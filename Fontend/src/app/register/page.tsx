'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff, Lock, Sparkles } from 'lucide-react';
import { motion } from 'motion/react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { PatientRegisterForm } from '@/components/auth/PatientRegisterForm';
import { cn } from '@/lib/utils';
import { useAppDispatch } from '@/store';
import { pharmacyApi, useRegisterTenantMutation } from '@/store/api/pharmacyApi';
import { setCredentials } from '@/store/slices/authSlice';
import { setActiveTenant } from '@/store/slices/workspaceSlice';

const registerSchema = z.object({
  pharmacy_name: z.string().min(2, 'Pharmacy name is required'),
  slug_subdomain: z
    .string()
    .min(2, 'Subdomain slug is required')
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers, and hyphens only'),
  owner_name: z.string().min(2, 'Owner name is required'),
  owner_email: z.string().email('Valid email is required'),
  owner_phone: z.string().min(7, 'Phone number is required'),
  drug_license_no: z.string(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  plan_code: z.enum(['basic', 'standard', 'pro']),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

const VALID_PLAN_CODES = new Set(['basic', 'standard', 'pro']);

function RegisterTenantContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const [showPassword, setShowPassword] = useState(false);
  const [registerTenant, { isLoading }] = useRegisterTenantMutation();

  const portalParam = (searchParams.get('portal') || '').toUpperCase();
  const roleParam = (searchParams.get('role') || '').toLowerCase();
  const isPatientMode = portalParam === 'PATIENT' || roleParam === 'patient';

  const rawPlan = (searchParams.get('plan') || '').trim().toLowerCase();
  const initialPlan: 'basic' | 'standard' | 'pro' = VALID_PLAN_CODES.has(rawPlan)
    ? (rawPlan as 'basic' | 'standard' | 'pro')
    : 'standard';

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      pharmacy_name: '',
      slug_subdomain: '',
      owner_name: '',
      owner_email: '',
      owner_phone: '',
      drug_license_no: '',
      password: '',
      plan_code: initialPlan,
    },
  });

  useEffect(() => {
    if (VALID_PLAN_CODES.has(rawPlan)) {
      setValue('plan_code', rawPlan as 'basic' | 'standard' | 'pro');
    }
  }, [rawPlan, setValue]);

  const selectedPlan = watch('plan_code');

  if (isPatientMode) {
    return <PatientRegisterForm />;
  }

  const onSubmit = async (values: RegisterFormValues) => {
    try {
      const session = await registerTenant(values).unwrap();
      dispatch(setCredentials(session));
      if (session.tenant) {
        dispatch(
          setActiveTenant({
            tenantId: session.tenant.id,
            defaultBranchId: session.branch?.id ?? '',
          })
        );
      }
      dispatch(pharmacyApi.util.resetApiState());
      toast.success(`Welcome to PharmaCloud, ${values.pharmacy_name}! 14-day trial activated.`);
      if (typeof window !== 'undefined') {
        window.location.assign('/dashboard');
      } else {
        router.push('/dashboard');
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Registration failed.';
      toast.error(msg);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-8 text-slate-950 dark:bg-slate-950 dark:text-slate-50 sm:px-8">
      <div className="mx-auto grid w-full max-w-[1080px] items-center gap-10 lg:grid-cols-12 lg:gap-14">
        {/* Left Column: Clean Aceternity Pro Signup Form */}
        <div className="mx-auto w-full max-w-[440px] lg:col-span-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-slate-950 transition-opacity hover:opacity-80 dark:text-white"
            >
              <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className="h-7 w-7">
                <rect x="2" y="2" width="11" height="11" rx="3.2" fill="currentColor" />
                <rect x="13" y="13" width="11" height="11" rx="3.2" fill="currentColor" />
                <circle cx="20.5" cy="7.5" r="3" className="fill-purple-600 dark:fill-purple-400" />
              </svg>
              <span className="font-display text-sm font-semibold tracking-tight">PharmaCloud</span>
            </Link>

            <span className="inline-flex items-center gap-1 rounded-full border border-purple-200/80 bg-purple-50 px-2.5 py-0.5 text-[11px] font-medium text-purple-700 dark:border-purple-800/60 dark:bg-purple-950/60 dark:text-purple-300">
              <Sparkles className="h-3 w-3" />
              14-day free trial
            </span>
          </div>

          <h1 className="font-display text-[28px] font-bold tracking-tight text-slate-950 dark:text-white">
            Create your account
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-slate-500 dark:text-slate-400">
            Launch your pharmacy workspace with FEFO inventory, rack mapping, and POS billing in
            under 60 seconds.
          </p>

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="reg-name"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Pharmacy Name
              </label>
              <input
                id="reg-name"
                type="text"
                {...register('pharmacy_name')}
                placeholder="Banani Pharma Care"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.pharmacy_name && (
                <p className="text-xs text-rose-500">{errors.pharmacy_name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-slug"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Workspace Subdomain
              </label>
              <input
                id="reg-slug"
                type="text"
                {...register('slug_subdomain')}
                placeholder="banani-pharma"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.slug_subdomain && (
                <p className="text-xs text-rose-500">{errors.slug_subdomain.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-owner"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Owner Full Name
              </label>
              <input
                id="reg-owner"
                type="text"
                {...register('owner_name')}
                placeholder="Dr. Mahbub Rahman"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.owner_name && (
                <p className="text-xs text-rose-500">{errors.owner_name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-email"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Owner Email
              </label>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                {...register('owner_email')}
                placeholder="owner@bananipharma.com"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.owner_email && (
                <p className="text-xs text-rose-500">{errors.owner_email.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-phone"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Owner Phone
              </label>
              <input
                id="reg-phone"
                type="tel"
                {...register('owner_phone')}
                placeholder="+8801711000000"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.owner_phone && (
                <p className="text-xs text-rose-500">{errors.owner_phone.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="reg-lic"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Drug License No{' '}
                <span className="font-normal text-slate-400 dark:text-slate-500">(optional)</span>
              </label>
              <input
                id="reg-lic"
                type="text"
                {...register('drug_license_no')}
                placeholder="DGDA-DHK-2026-990"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-purple-500 focus:ring-2 focus:ring-purple-500/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="reg-pass"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="reg-pass"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  {...register('password')}
                  placeholder="Create a password (min 8 chars)"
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

            {/* Animated Trial Plan Pill Selector */}
            <div className="space-y-1.5 sm:col-span-2">
              <span className="block text-[13px] font-medium text-slate-700 dark:text-slate-300">
                Trial Plan
              </span>
              <div
                role="radiogroup"
                aria-label="Trial plan"
                className="grid grid-cols-3 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-900"
              >
                {(
                  [
                    { id: 'basic', label: 'Basic', hint: 'Starter' },
                    { id: 'standard', label: 'Standard', hint: 'Popular' },
                    { id: 'pro', label: 'Pro', hint: 'Enterprise' },
                  ] as const
                ).map((plan) => {
                  const isActive = selectedPlan === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      role="radio"
                      aria-checked={isActive}
                      onClick={() => setValue('plan_code', plan.id, { shouldValidate: true })}
                      className={cn(
                        'relative flex cursor-pointer items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-medium transition-colors',
                        isActive
                          ? 'text-slate-950 dark:text-white'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      )}
                    >
                      {isActive && (
                        <motion.span
                          layoutId="register-plan-pill"
                          transition={{ type: 'spring', bounce: 0.2, duration: 0.38 }}
                          className="absolute inset-0 rounded-lg bg-white shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:ring-purple-500/30"
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1">
                        <span>{plan.label}</span>
                        <span
                          className={cn(
                            'text-[10px]',
                            isActive
                              ? 'font-semibold text-purple-600 dark:text-purple-400'
                              : 'text-slate-400 dark:text-slate-500'
                          )}
                        >
                          {plan.hint}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-0.5 sm:col-span-2">
              <button
                type="submit"
                disabled={isLoading}
                className="inline-flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#1c1c1e] text-sm font-medium text-white shadow-xs transition-all hover:bg-slate-900 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-purple-600 dark:hover:bg-purple-500"
              >
                {isLoading && <Lock className="h-3.5 w-3.5 animate-pulse" />}
                {isLoading ? 'Provisioning workspace...' : 'Create workspace'}
              </button>
            </div>
          </form>

          {/* Divider */}
          <div className="my-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">or</span>
            <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          </div>

          {/* 3 Dark SSO Buttons */}
          <div className="grid grid-cols-3 gap-3">
            <button
              type="button"
              aria-label="Sign up with Google"
              onClick={() =>
                toast.info(
                  'SSO workspace signup uses OAuth in production. Complete the pharmacy details above to start your 14-day trial.'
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
              aria-label="Sign up with Facebook"
              onClick={() =>
                toast.info(
                  'SSO workspace signup uses OAuth in production. Complete the pharmacy details above to start your 14-day trial.'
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
              aria-label="Sign up with Apple"
              onClick={() =>
                toast.info(
                  'SSO workspace signup uses OAuth in production. Complete the pharmacy details above to start your 14-day trial.'
                )
              }
              className="flex h-10 cursor-pointer items-center justify-center rounded-lg bg-[#1c1c1e] transition-colors hover:bg-slate-800 dark:border dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800"
            >
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="#FFFFFF" className="h-4.5 w-4.5">
                <path d="M16.36 12.76c-.02-2.08 1.7-3.09 1.78-3.14-.97-1.42-2.48-1.61-3.01-1.63-1.28-.13-2.5.75-3.15.75-.65 0-1.65-.73-2.72-.71-1.4.02-2.69.81-3.41 2.06-1.46 2.53-.37 6.27 1.05 8.32.7 1 1.53 2.13 2.62 2.09 1.05-.04 1.45-.68 2.72-.68 1.27 0 1.63.68 2.74.66 1.13-.02 1.85-1.02 2.54-2.03.8-1.17 1.13-2.3 1.15-2.36-.03-.01-2.29-.88-2.31-3.33zM14.3 6.62c.58-.7.97-1.67.86-2.64-.83.03-1.84.55-2.44 1.25-.53.61-.99 1.6-.87 2.55.93.07 1.87-.47 2.45-1.16z" />
              </svg>
            </button>
          </div>

          <div className="mt-4 text-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Already have an account?{' '}
              <Link
                href="/login"
                className="font-medium text-purple-600 transition-colors hover:text-purple-700 dark:text-purple-400 dark:hover:text-purple-300"
              >
                Sign in
              </Link>
            </p>
            <div className="mt-2.5">
              <Link
                href="/"
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300"
              >
                Back to Home <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>

        {/* Right Column: Obsidian Purple Luminous Showcase Card */}
        <div className="hidden lg:col-span-6 lg:flex lg:justify-end">
          <div className="relative flex h-[640px] w-full max-w-[460px] flex-col justify-end overflow-hidden rounded-[28px] border border-white/10 bg-[#0b0714] p-7 shadow-2xl">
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
                  14-Day Free Trial
                </span>
                <span className="rounded-md border border-white/15 bg-white/10 px-2.5 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
                  Instant Provisioning
                </span>
              </div>

              <div className="rounded-2xl border border-white/15 bg-white/[0.08] p-5 shadow-lg backdrop-blur-xl">
                <p className="text-[14px] leading-relaxed text-white/95">
                  Setting up all three of our branches took less than ten minutes. Rack mapping,
                  FEFO alerts, and staff permissions worked out of the box.
                </p>
                <div className="mt-4">
                  <p className="text-xs font-medium text-white/80">Dr. Mahbub Rahman</p>
                  <p className="mt-0.5 text-xs text-white/60">
                    Founder &amp; Chief Pharmacist,{' '}
                    <span className="font-semibold text-white/95">Banani Pharma Care</span>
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

export default function RegisterTenantPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white dark:bg-slate-950">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
        </div>
      }
    >
      <RegisterTenantContent />
    </Suspense>
  );
}
