'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Building2,
  Calendar,
  ChevronRight,
  Clock,
  GraduationCap,
  Phone,
  Search,
  Stethoscope,
  X,
} from 'lucide-react';
import { useParams } from 'next/navigation';

import {
  StorefrontFooter,
  StorefrontLoadingSkeleton,
  StorefrontNavbar,
  StorefrontNotFound,
  formatHourLabel,
  getInitials,
  groupStorefrontMedicines,
} from '@/components/storefront/StorefrontChrome';
import { formatCurrency } from '@/lib/utils';
import { useResolveTenantBySlugQuery } from '@/store/api/pharmacyApi';

type DoctorSort = 'name' | 'exp-desc' | 'fee-asc';

export default function StorefrontDoctorsPage() {
  const params = useParams<{ slug: string }>();
  const slug = (params?.slug || '').toLowerCase();

  const { data, isLoading, isError } = useResolveTenantBySlugQuery(slug, {
    skip: !slug,
  });

  const [search, setSearch] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState('all');
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [sortBy, setSortBy] = useState<DoctorSort>('name');

  const specialties = useMemo(() => {
    const set = new Set<string>();
    (data?.doctors || []).forEach((d) => {
      const sp = (d.specialty || 'General Physician').trim();
      if (sp) set.add(sp);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [data?.doctors]);

  const filteredDoctors = useMemo(() => {
    const doctors = data?.doctors || [];
    const q = search.trim().toLowerCase();

    const list = doctors.filter((d) => {
      const sp = (d.specialty || 'General Physician').trim();
      if (selectedSpecialty !== 'all' && sp !== selectedSpecialty) return false;
      if (selectedBranch !== 'all' && d.branch !== selectedBranch) return false;

      if (q) {
        const hay = [d.full_name, sp, d.qualification || '', d.bio || '', d.branch_name || '']
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'exp-desc') {
      sorted.sort((a, b) => (b.experience_years || 0) - (a.experience_years || 0));
    } else if (sortBy === 'fee-asc') {
      sorted.sort((a, b) => Number(a.consultation_fee || 0) - Number(b.consultation_fee || 0));
    } else {
      sorted.sort((a, b) => a.full_name.localeCompare(b.full_name));
    }
    return sorted;
  }, [data?.doctors, search, selectedSpecialty, selectedBranch, sortBy]);

  const groupedMedicines = useMemo(() => {
    if (!data?.featured_batches) return [];
    return groupStorefrontMedicines(data.featured_batches);
  }, [data?.featured_batches]);

  if (isLoading) return <StorefrontLoadingSkeleton />;
  if (isError || !data) return <StorefrontNotFound slug={slug} />;

  const { tenant, branches, active_payment_methods } = data;

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <StorefrontNavbar
        tenant={tenant}
        slug={slug}
        activePage="doctors"
        medicines={groupedMedicines}
        branches={branches}
      />

      {/* Header Banner */}
      <section className="bg-gradient-to-r from-[#0E483A] to-[#0B3C2F] text-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-emerald-200/85 mb-2">
              <Link href="/" className="hover:text-white">
                Home
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#9BF05A] font-semibold">Specialist Doctors</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
              Specialist Doctors &amp; Chamber Schedule
            </h1>
            <p className="text-sm text-emerald-100/85 mt-1.5">
              Book verified consultations across {branches.length || 1} branch(es) of {tenant.pharmacy_name}
            </p>
          </div>

          <div className="w-full md:w-96 relative">
            <Search className="w-4 h-4 text-emerald-200 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search doctor name, degree, or specialty..."
              className="w-full pl-11 pr-10 py-3 rounded-full bg-white/10 border border-white/25 text-sm text-white placeholder:text-emerald-100/65 focus:outline-none focus:bg-white/15 focus:border-[#9BF05A]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-emerald-200 hover:text-white cursor-pointer"
                aria-label="Clear search"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        {/* Filter Bar */}
        <div className="bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Specialty Pills */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setSelectedSpecialty('all')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                selectedSpecialty === 'all'
                  ? 'bg-[#0E483A] text-white'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
              }`}
            >
              All Specialties ({data.doctors.length})
            </button>
            {specialties.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSelectedSpecialty(sp)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  selectedSpecialty === sp
                    ? 'bg-[#0E483A] text-white'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                }`}
              >
                {sp}
              </button>
            ))}
          </div>

          {/* Branch & Sort Controls */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {branches.length > 0 && (
              <select
                value={selectedBranch}
                onChange={(e) => setSelectedBranch(e.target.value)}
                aria-label="Filter by branch"
                className="px-3.5 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0E483A]"
              >
                <option value="all">All Branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.branch_name}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as DoctorSort)}
              aria-label="Sort doctors"
              className="px-3.5 py-2 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0E483A]"
            >
              <option value="name">Name (A–Z)</option>
              <option value="exp-desc">Most Experienced</option>
              <option value="fee-asc">Fee: Low to High</option>
            </select>
          </div>
        </div>

        {/* Doctor Grid */}
        {filteredDoctors.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 p-12 text-center space-y-3">
            <Stethoscope className="w-10 h-10 text-slate-400 mx-auto" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              No Doctors Found
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Try selecting a different specialty or clearing your search query.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setSelectedSpecialty('all');
                setSelectedBranch('all');
              }}
              className="px-5 py-2 rounded-full bg-[#0E483A] text-white text-xs font-bold cursor-pointer"
            >
              Show All Doctors
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredDoctors.map((doc) => {
              const daysList = (doc.available_days || '')
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);

              return (
                <div
                  key={doc.id}
                  className="bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between hover:border-[#0E483A]/40 hover:shadow-lg transition-all"
                >
                  <div className="space-y-4">
                    <div className="flex items-start gap-4">
                      <div className="size-16 rounded-2xl bg-[#0E483A] text-[#9BF05A] font-black text-lg flex items-center justify-center shrink-0 shadow-xs">
                        {getInitials(doc.full_name)}
                      </div>
                      <div className="min-w-0">
                        <span className="inline-block text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 mb-1">
                          {doc.specialty || 'General Physician'}
                        </span>
                        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white truncate">
                          {doc.full_name}
                        </h2>
                        {doc.qualification && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                            <GraduationCap className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                            <span className="truncate">{doc.qualification}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    {doc.bio && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3 bg-white dark:bg-slate-950/60 rounded-2xl p-3.5 border border-slate-200/60 dark:border-slate-800">
                        {doc.bio}
                      </p>
                    )}

                    <div className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <Award className="w-3.5 h-3.5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                        <span>{doc.experience_years || 0}+ Years Clinical Practice</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                        <span>
                          {formatHourLabel(doc.slot_start_hour)} – {formatHourLabel(doc.slot_end_hour)}
                        </span>
                      </div>
                      {doc.branch_name && (
                        <div className="flex items-center gap-2">
                          <Building2 className="w-3.5 h-3.5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                          <span>{doc.branch_name}</span>
                        </div>
                      )}
                    </div>

                    {daysList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {daysList.map((day) => (
                          <span
                            key={day}
                            className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300"
                          >
                            {day}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="mt-6 pt-4 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[11px] text-slate-500 block">Consultation Fee</span>
                      <span className="text-lg font-black text-[#0E483A] dark:text-emerald-400">
                        {formatCurrency(doc.consultation_fee || 0)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {tenant.owner_phone && (
                        <a
                          href={`tel:${tenant.owner_phone}`}
                          aria-label="Call pharmacy for booking"
                          className="size-9 rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-300 hover:border-[#0E483A]"
                        >
                          <Phone className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <Link
                        href="/patient-portal/doctors"
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-xs font-extrabold shadow-xs transition-colors"
                      >
                        <Calendar className="w-3.5 h-3.5 text-[#9BF05A]" />
                        <span>Book Appointment</span>
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      <StorefrontFooter
        tenant={tenant}
        slug={slug}
        branches={branches}
        activePaymentMethods={active_payment_methods}
      />
    </div>
  );
}
