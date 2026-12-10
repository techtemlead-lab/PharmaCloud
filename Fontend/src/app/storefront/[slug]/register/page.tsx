'use client';

import { useParams } from 'next/navigation';
import { Suspense } from 'react';

import { PatientRegisterForm } from '@/components/auth/PatientRegisterForm';

function StorefrontRegisterInner() {
  const params = useParams<{ slug: string }>();
  const slug = (params?.slug || '').toLowerCase();
  return <PatientRegisterForm slug={slug} />;
}

export default function StorefrontRegisterPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-white dark:bg-slate-950">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#0E483A] border-t-transparent" />
        </div>
      }
    >
      <StorefrontRegisterInner />
    </Suspense>
  );
}
