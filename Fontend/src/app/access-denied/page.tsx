'use client';

import { ArrowLeft, LogIn, ShieldAlert } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { getRequiredRoleLabelForRoute, getVerifiedPortalRole, ROLE_META } from '@/lib/rbac';
import { useAppDispatch, useAppSelector } from '@/store';
import { pharmacyApi, useLogoutMutation } from '@/store/api/pharmacyApi';
import { clearCredentials } from '@/store/slices/authSlice';

function AccessDeniedContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const dispatch = useAppDispatch();
  const auth = useAppSelector((state) => state.auth);
  const [logoutMutation] = useLogoutMutation();
  const [isSwitching, setIsSwitching] = useState(false);

  const requestedPath = searchParams.get('from') || '/patient-portal/orders';
  const requiredPortalParam = searchParams.get('required') || 'PATIENT';
  const currentParam = searchParams.get('current') || '';

  const liveRole = getVerifiedPortalRole(auth);
  const effectiveCurrentLabel = liveRole
    ? ROLE_META[liveRole].label
    : currentParam && currentParam in ROLE_META
      ? ROLE_META[currentParam as keyof typeof ROLE_META].label
      : currentParam || 'Unauthenticated';

  const requiredLabel = getRequiredRoleLabelForRoute(requestedPath);

  const handleSwitchAccount = async () => {
    setIsSwitching(true);
    try {
      await logoutMutation().unwrap();
    } catch {
      // Clear local session regardless of server logout response
    } finally {
      dispatch(clearCredentials());
      dispatch(pharmacyApi.util.resetApiState());
      toast.info(`Please sign in with a ${requiredLabel} account.`);
      const loginUrl = `/login?portal=${encodeURIComponent(requiredPortalParam)}&next=${encodeURIComponent(requestedPath)}`;
      router.replace(loginUrl);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-5 py-12 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="w-full max-w-lg rounded-3xl border border-rose-200/80 bg-white p-8 shadow-sm dark:border-rose-900/50 dark:bg-slate-900">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
          <ShieldAlert className="h-7 w-7" />
        </div>

        <div className="mt-5 text-center">
          <span className="inline-block rounded-full bg-rose-100 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
            403 · Access Token Permission Denied
          </span>
          <h1 className="font-display mt-3 text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
            Permission Required for This Portal
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Your verified access token belongs to <strong>{effectiveCurrentLabel}</strong>, which does not have permission to access{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {requestedPath}
            </code>
            .
          </p>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200/80 bg-slate-50/80 p-4 text-xs dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-500">Current Access Token Role</span>
            <span className="font-bold text-slate-900 dark:text-white">{effectiveCurrentLabel}</span>
          </div>
          <div className="mt-1 flex items-center justify-between border-t border-slate-200/70 pt-2 dark:border-slate-800">
            <span className="text-slate-500">Required Portal Permission</span>
            <span className="font-bold text-purple-700 dark:text-purple-400">{requiredLabel}</span>
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row">
          <Button
            type="button"
            onClick={() => void handleSwitchAccount()}
            disabled={isSwitching}
            className="flex-1 gap-2 rounded-xl"
          >
            <LogIn className="h-4 w-4" />
            <span>
              {isSwitching ? 'Signing Out...' : `Sign Out & Sign In as ${requiredLabel}`}
            </span>
          </Button>

          {auth.isAuthenticated ? (
            <Link href="/dashboard" className="sm:w-auto">
              <Button type="button" variant="outline" className="w-full gap-2 rounded-xl">
                <ArrowLeft className="h-4 w-4" />
                <span>My Dashboard</span>
              </Button>
            </Link>
          ) : (
            <Link href="/" className="sm:w-auto">
              <Button type="button" variant="outline" className="w-full gap-2 rounded-xl">
                <ArrowLeft className="h-4 w-4" />
                <span>Home</span>
              </Button>
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AccessDeniedPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-purple-600 border-t-transparent" />
        </div>
      }
    >
      <AccessDeniedContent />
    </Suspense>
  );
}
