'use client';

import { ArrowLeft, Home, LayoutDashboard, LogIn, SearchX } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';
import { useAppSelector } from '@/store';

export default function NotFoundPage() {
  const router = useRouter();
  const auth = useAppSelector((state) => state.auth);
  const isLoggedIn = Boolean(auth.hydrated && auth.isAuthenticated);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-slate-50 px-5 py-12 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[720px] -translate-x-1/2 rounded-full bg-gradient-to-tr from-purple-500/15 via-indigo-500/10 to-transparent blur-3xl"
      />

      <div className="relative z-10 w-full max-w-lg rounded-3xl border border-slate-200/80 bg-white/95 p-8 text-center shadow-xl shadow-slate-200/40 backdrop-blur-sm sm:p-10 dark:border-slate-800 dark:bg-slate-900/90 dark:shadow-none">
        <Link
          href="/"
          className="mb-6 inline-flex items-center gap-2.5 text-slate-950 transition-opacity hover:opacity-80 dark:text-white"
        >
          <svg aria-hidden="true" viewBox="0 0 28 28" fill="none" className="h-7 w-7">
            <rect x="2" y="2" width="11" height="11" rx="3.2" fill="currentColor" />
            <rect x="13" y="13" width="11" height="11" rx="3.2" fill="currentColor" />
            <circle cx="20.5" cy="7.5" r="3" className="fill-purple-600 dark:fill-purple-400" />
          </svg>
          <span className="font-display text-sm font-bold tracking-tight">PharmaCloud</span>
        </Link>

        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-purple-200/80 bg-purple-50 text-purple-600 dark:border-purple-800/60 dark:bg-purple-950/60 dark:text-purple-300">
          <SearchX className="h-8 w-8" />
        </div>

        <p className="font-mono text-xs font-bold uppercase tracking-[0.22em] text-purple-600 dark:text-purple-400">
          Error 404
        </p>
        <h1 className="font-display mt-2 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl dark:text-white">
          Page Not Found
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-slate-500 dark:text-slate-400">
          The page you are looking for does not exist, was moved, or the URL may have a typo.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
          <Link href="/">
            <Button className="gap-2 bg-slate-950 text-white hover:bg-purple-600 dark:bg-white dark:text-slate-950 dark:hover:bg-purple-400 dark:hover:text-white">
              <Home className="h-4 w-4" />
              Back to Home
            </Button>
          </Link>

          {isLoggedIn ? (
            <Link href="/dashboard">
              <Button variant="outline" className="gap-2">
                <LayoutDashboard className="h-4 w-4" />
                Go to Dashboard
              </Button>
            </Link>
          ) : (
            <Link href="/login">
              <Button variant="outline" className="gap-2">
                <LogIn className="h-4 w-4" />
                Sign In
              </Button>
            </Link>
          )}

          <Button type="button" variant="ghost" onClick={() => router.back()} className="gap-1.5">
            <ArrowLeft className="h-4 w-4" />
            Go Back
          </Button>
        </div>
      </div>
    </div>
  );
}
