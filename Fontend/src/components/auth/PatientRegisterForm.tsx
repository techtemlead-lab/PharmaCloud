'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowRight,
  Eye,
  EyeOff,
  HeartPulse,
  Lock,
  Pill,
  ShieldCheck,
  ShoppingBag,
  UserPlus,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';

import { resolveMediaUrl } from '@/lib/api';
import { canAccessRoute } from '@/lib/rbac';
import { extractSubdomainFromHost, getTenantDisplayHost } from '@/lib/subdomain';
import { useAppDispatch } from '@/store';
import {
  pharmacyApi,
  useRegisterPatientMutation,
  useResolveTenantBySlugQuery,
} from '@/store/api/pharmacyApi';
import { setCredentials } from '@/store/slices/authSlice';
import { setActivePortal } from '@/store/slices/workspaceSlice';

const patientRegisterSchema = z
  .object({
    full_name: z.string().min(2, 'Full name is required'),
    phone: z.string().min(7, 'Valid phone number is required'),
    email: z.string().email('Enter a valid email').or(z.literal('')),
    gender: z.enum(['', 'MALE', 'FEMALE', 'OTHER']),
    blood_group: z.string(),
    password: z.string().min(6, 'Password must be at least 6 characters'),
    confirm_password: z.string().min(6, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

type PatientRegisterFormValues = z.infer<typeof patientRegisterSchema>;

export function PatientRegisterForm({ slug }: { slug?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();

  const [showPassword, setShowPassword] = useState(false);
  const [registerPatient, { isLoading }] = useRegisterPatientMutation();

  const normalizedSlug = (slug || '').trim().toLowerCase();
  const { data: resolvedWorkspace } = useResolveTenantBySlugQuery(normalizedSlug, {
    skip: !normalizedSlug,
  });

  const tenant = resolvedWorkspace?.tenant;
  const pharmacyName = tenant?.pharmacy_name || (normalizedSlug ? normalizedSlug.replace(/-/g, ' ').toUpperCase() : 'PharmaCloud Pharmacy');
  const logoSrc = tenant?.logo_url ? resolveMediaUrl(tenant.logo_url) : null;
  const rawNext = (searchParams.get('next') || '').trim();
  const safeNextPath = rawNext.split('?')[0];
  const hasPendingCart = rawNext.includes('add_batch=');

  const loginParams = new URLSearchParams();
  loginParams.set('portal', 'PATIENT');
  if (rawNext) {
    loginParams.set('next', rawNext);
  }
  const loginHref = `/login?${loginParams.toString()}`;

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<PatientRegisterFormValues>({
    resolver: zodResolver(patientRegisterSchema),
    defaultValues: {
      full_name: '',
      phone: '',
      email: '',
      gender: '',
      blood_group: '',
      password: '',
      confirm_password: '',
    },
  });

  const onSubmit = async (values: PatientRegisterFormValues) => {
    try {
      const hostSlug =
        typeof window !== 'undefined' ? extractSubdomainFromHost(window.location.host) || '' : '';
      const activeSlug = (normalizedSlug || hostSlug).trim().toLowerCase() || undefined;

      const session = await registerPatient({
        full_name: values.full_name.trim(),
        phone: values.phone.trim(),
        email: values.email.trim() || undefined,
        password: values.password,
        gender: values.gender,
        blood_group: values.blood_group,
        tenant_slug: activeSlug,
      }).unwrap();

      dispatch(setCredentials(session));
      dispatch(setActivePortal('PATIENT'));
      dispatch(pharmacyApi.util.resetApiState());

      toast.success(`Welcome to ${pharmacyName}, ${values.full_name.trim()}!`);

      const canRedirectNext =
        rawNext.startsWith('/') &&
        !rawNext.startsWith('//') &&
        !safeNextPath.startsWith('/login') &&
        !safeNextPath.startsWith('/register') &&
        canAccessRoute('PATIENT', safeNextPath, session.permissions);

      const destination = canRedirectNext ? rawNext : '/patient-portal';
      if (typeof window !== 'undefined') {
        window.location.assign(destination);
      } else {
        router.push(destination);
      }
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Patient registration failed.';
      toast.error(msg);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-5 py-8 text-slate-950 dark:bg-slate-950 dark:text-slate-50 sm:px-8">
      <div className="mx-auto grid w-full max-w-[1060px] items-center gap-10 lg:grid-cols-12 lg:gap-14">
        {/* Left Column: Patient Signup Form */}
        <div className="mx-auto w-full max-w-[440px] lg:col-span-6">
          <div className="mb-5 flex items-center justify-between gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2.5 text-slate-950 transition-opacity hover:opacity-85 dark:text-white"
            >
              <div className="flex size-9 items-center justify-center overflow-hidden rounded-xl bg-[#0E483A] text-white shadow-xs">
                {logoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoSrc} alt={pharmacyName} className="h-full w-full object-cover" />
                ) : (
                  <Pill className="h-4.5 w-4.5 text-[#9BF05A]" />
                )}
              </div>
              <div>
                <p className="font-display text-sm font-bold tracking-tight leading-tight">
                  {pharmacyName}
                </p>
                {normalizedSlug && (
                  <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    {getTenantDisplayHost(normalizedSlug)}
                  </p>
                )}
              </div>
            </Link>

            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300">
              <UserPlus className="h-3 w-3" />
              Patient Account
            </span>
          </div>

          <h1 className="font-display text-[28px] font-bold tracking-tight text-slate-950 dark:text-white">
            Create your Patient account
          </h1>
          <p className="mt-1.5 text-[14px] leading-relaxed text-slate-500 dark:text-slate-400">
            Register once to order genuine medicines from{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">{pharmacyName}</span>,
            upload prescriptions, and track your medication schedule.
          </p>

          {hasPendingCart && (
            <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-2.5 text-xs font-semibold text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              <ShoppingBag className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
              <span>Your reserved medicine will be added to your cart right after signup.</span>
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label
                htmlFor="pt-reg-name"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Full Name *
              </label>
              <input
                id="pt-reg-name"
                type="text"
                {...register('full_name')}
                placeholder="Sadia Rahman"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.full_name && (
                <p className="text-xs text-rose-500">{errors.full_name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-phone"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Mobile Phone *
              </label>
              <input
                id="pt-reg-phone"
                type="tel"
                {...register('phone')}
                placeholder="+8801711000001"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.phone && <p className="text-xs text-rose-500">{errors.phone.message}</p>}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-email"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Email Address
              </label>
              <input
                id="pt-reg-email"
                type="email"
                {...register('email')}
                placeholder="you@example.com"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.email && <p className="text-xs text-rose-500">{errors.email.message}</p>}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-gender"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Gender <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <select
                id="pt-reg-gender"
                {...register('gender')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              >
                <option value="">Select</option>
                <option value="FEMALE">Female</option>
                <option value="MALE">Male</option>
                <option value="OTHER">Other</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-blood"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Blood Group <span className="font-normal text-slate-400">(optional)</span>
              </label>
              <select
                id="pt-reg-blood"
                {...register('blood_group')}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-950 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white"
              >
                <option value="">Select</option>
                <option value="A+">A+</option>
                <option value="A-">A-</option>
                <option value="B+">B+</option>
                <option value="B-">B-</option>
                <option value="AB+">AB+</option>
                <option value="AB-">AB-</option>
                <option value="O+">O+</option>
                <option value="O-">O-</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-pass"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Password *
              </label>
              <div className="relative">
                <input
                  id="pt-reg-pass"
                  type={showPassword ? 'text' : 'password'}
                  {...register('password')}
                  placeholder="••••••••"
                  className="h-10 w-full rounded-lg border border-slate-200 bg-white pr-10 pl-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex cursor-pointer items-center px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {errors.password && <p className="text-xs text-rose-500">{errors.password.message}</p>}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="pt-reg-confirm"
                className="block text-[13px] font-medium text-slate-700 dark:text-slate-300"
              >
                Confirm Password *
              </label>
              <input
                id="pt-reg-confirm"
                type={showPassword ? 'text' : 'password'}
                {...register('confirm_password')}
                placeholder="••••••••"
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3.5 text-sm text-slate-950 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors focus:border-[#0E483A] focus:ring-2 focus:ring-emerald-600/15 focus:outline-none dark:border-slate-800 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500"
              />
              {errors.confirm_password && (
                <p className="text-xs text-rose-500">{errors.confirm_password.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={isLoading}
              className="mt-1 flex h-10 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#0E483A] text-sm font-semibold text-white shadow-xs transition-all hover:bg-[#0B3C2F] active:scale-[0.99] disabled:opacity-60 sm:col-span-2"
            >
              <Lock className="h-3.5 w-3.5 text-[#9BF05A]" />
              <span>{isLoading ? 'Creating Patient Account...' : 'Create Patient Account'}</span>
            </button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500 dark:text-slate-400">
            Already registered as a patient?{' '}
            <Link
              href={loginHref}
              className="font-semibold text-[#0E483A] transition-colors hover:underline dark:text-emerald-400"
            >
              Sign in
            </Link>
          </p>

          <div className="mt-2.5 text-center">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300"
            >
              Back to {pharmacyName} <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {/* Right Column: Pharmacy Patient Care Card */}
        <div className="hidden lg:col-span-6 lg:flex lg:justify-end">
          <div className="relative flex h-[560px] w-full max-w-[460px] flex-col justify-between overflow-hidden rounded-[28px] border border-emerald-900/20 bg-gradient-to-br from-[#0E483A] via-[#124A3B] to-[#0B3C2F] p-8 text-white shadow-2xl">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[#9BF05A]/15 blur-3xl"
            />

            <div className="relative z-10 space-y-3">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#9BF05A] px-3 py-1 text-xs font-extrabold text-[#0B3C2F]">
                <HeartPulse className="h-3.5 w-3.5" />
                Patient Health Portal
              </span>
              <h2 className="font-display text-3xl font-black tracking-tight leading-tight">
                Genuine medicines &amp; continuous care from {pharmacyName}.
              </h2>
              <p className="text-sm leading-relaxed text-emerald-100/85">
                Order verified stock batches online, attach paper or digital prescriptions, book specialist doctor visits, and never miss a dose.
              </p>
            </div>

            <div className="relative z-10 space-y-3">
              <div className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-md">
                <div className="flex items-center gap-2.5 text-sm font-bold text-white">
                  <ShieldCheck className="h-4.5 w-4.5 text-[#9BF05A]" />
                  <span>Batch-Verified Dispensary</span>
                </div>
                <p className="mt-1 text-xs text-emerald-100/80">
                  Every medicine order is checked for expiry, dosage, and authentic rack sourcing before dispatch.
                </p>
              </div>
              {tenant?.drug_license_no && (
                <p className="text-xs font-medium text-emerald-200/80">
                  Licensed Pharmacy • DGDA: {tenant.drug_license_no}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
