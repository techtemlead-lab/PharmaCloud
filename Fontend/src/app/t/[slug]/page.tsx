'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowRight,
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Clock,
  FileText,
  Heart,
  MapPin,
  Package,
  PackageSearch,
  Phone,
  Pill,
  Search,
  ShieldCheck,
  Stethoscope,
  Truck,
} from 'lucide-react';
import { useRouter } from 'next/navigation';

import {
  CATEGORY_MEDALLION_PALETTE,
  StorefrontAddToCartControl,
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

export default function TenantPublicStorefrontPage() {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const slug = (params?.slug || '').toLowerCase();

  const { data, isLoading, isError } = useResolveTenantBySlugQuery(slug, {
    skip: !slug,
  });

  const [heroSearch, setHeroSearch] = useState('');
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<string>('all');
  const [wishlistIds, setWishlistIds] = useState<Record<string, boolean>>({});

  const groupedMedicines = useMemo(() => {
    if (!data?.featured_batches) return [];
    return groupStorefrontMedicines(data.featured_batches);
  }, [data?.featured_batches]);

  const featuredDeals = useMemo(() => {
    const filtered =
      selectedCategoryTab === 'all'
        ? groupedMedicines
        : groupedMedicines.filter((m) => m.categoryId === selectedCategoryTab);
    return filtered.slice(0, 8);
  }, [groupedMedicines, selectedCategoryTab]);
  const spotlightProduct = groupedMedicines[0] || null;

  if (isLoading) {
    return <StorefrontLoadingSkeleton />;
  }

  if (isError || !data) {
    return <StorefrontNotFound slug={slug} />;
  }

  const { tenant, branches, doctors, categories, total_medicines, active_payment_methods } = data;

  const toggleWishlist = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setWishlistIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleHeroSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = heroSearch.trim();
    router.push(q ? `/medicines?q=${encodeURIComponent(q)}` : '/medicines');
  };

  const visibleCategories =
    categories.length > 0
      ? categories.slice(0, 6)
      : [
          { id: 'otc', name: 'Pain & Fever Relief' },
          { id: 'vitamins', name: 'Vitamins & Immunity' },
          { id: 'chronic', name: 'Diabetes & Heart Care' },
          { id: 'digestive', name: 'Digestive Health' },
          { id: 'skin', name: 'Skin & Personal Care' },
          { id: 'first-aid', name: 'First Aid & Surgical' },
        ];

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <StorefrontNavbar
        tenant={tenant}
        slug={slug}
        activePage="home"
        medicines={groupedMedicines}
        branches={branches}
      />

      <main className="flex-1">
        {/* FULL-WIDTH HERO SECTION */}
        <section className="relative w-full overflow-hidden bg-gradient-to-br from-[#0E483A] via-[#124A3B] to-[#0B3C2F] text-white">
          {/* Subtle decorative radial glow */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[900px] h-[420px] rounded-full bg-[#9BF05A]/10 blur-3xl"
          />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 sm:pt-10 pb-0">
            {/* Giant Background Headline */}
            <div className="text-center select-none pointer-events-none">
              <p className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold uppercase tracking-[0.22em] text-emerald-200/80 mb-2">
                <ShieldCheck className="w-4 h-4 text-[#9BF05A]" />
                <span>{tenant.pharmacy_name} • Licensed Digital Dispensary</span>
              </p>
              <h1 className="font-black tracking-tight leading-[0.88] text-[15vw] sm:text-[132px] lg:text-[168px] text-[#9BF05A]">
                Pharmacy
              </h1>
            </div>

            {/* 3-Column Overlap Layout matching MediCore */}
            <div className="relative z-10 grid grid-cols-1 lg:grid-cols-12 items-end gap-6 lg:gap-4 -mt-4 sm:-mt-10 lg:-mt-16">
              {/* Left Copy + Search + CTA */}
              <div className="lg:col-span-4 pb-8 lg:pb-12 space-y-5 order-2 lg:order-1">
                <p className="text-sm sm:text-base text-emerald-50/90 leading-relaxed max-w-sm">
                  {tenant.tagline ||
                    'Genuine batch-verified medicines, instant prescription care, and trusted pharmacist guidance delivered from our licensed branches.'}
                </p>

                <form onSubmit={handleHeroSearchSubmit} className="relative max-w-sm">
                  <Search className="w-4 h-4 text-emerald-200 absolute left-4 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={heroSearch}
                    onChange={(e) => setHeroSearch(e.target.value)}
                    placeholder="Search medicine or generic..."
                    className="w-full pl-10 pr-24 py-3 rounded-full bg-white/10 border border-white/20 text-sm text-white placeholder:text-emerald-100/65 focus:outline-none focus:bg-white/15 focus:border-[#9BF05A]"
                  />
                  <button
                    type="submit"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 px-4 py-1.5 rounded-full bg-[#9BF05A] hover:bg-[#8be348] text-[#0B3C2F] text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    Search
                  </button>
                </form>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <Link
                    href="/medicines"
                    className="inline-flex items-center gap-2.5 px-6 py-3 rounded-full bg-white hover:bg-[#9BF05A] text-[#0E483A] font-bold text-sm shadow-lg transition-colors"
                  >
                    <span>Shop Now</span>
                    <ChevronRight className="w-4 h-4" />
                  </Link>

                  <Link
                    href="/doctors"
                    className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-sm transition-colors"
                  >
                    <Stethoscope className="w-4 h-4 text-[#9BF05A]" />
                    <span>Consult Doctor</span>
                  </Link>
                </div>
              </div>

              {/* Center Transparent Cutout Pharmacist */}
              <div className="lg:col-span-5 flex justify-center items-end order-1 lg:order-2">
                <div className="relative w-full max-w-[360px] sm:max-w-[430px] lg:max-w-[470px] flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/storefront/hero-pharmacist.png"
                    alt={`${tenant.pharmacy_name} Lead Pharmacist`}
                    className="w-full h-auto max-h-[380px] sm:max-h-[450px] lg:max-h-[490px] object-contain object-bottom drop-shadow-[0_24px_45px_rgba(0,0,0,0.35)] select-none"
                  />
                </div>
              </div>

              {/* Right Featured Deal Card */}
              <div className="lg:col-span-3 pb-8 lg:pb-12 flex lg:justify-end order-3">
                <Link
                  href={spotlightProduct ? `/medicines/${spotlightProduct.medicineId}` : '/medicines'}
                  className="group w-full max-w-[290px] bg-[#FFCA7B] hover:bg-[#ffd28f] text-slate-900 rounded-3xl p-4 sm:p-5 shadow-xl transition-all hover:-translate-y-1 flex flex-col justify-between relative overflow-hidden"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full bg-[#0E483A] text-[#9BF05A]">
                      Featured Stock
                    </span>
                    <span className="size-8 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xs group-hover:translate-x-0.5 transition-transform">
                      <ArrowRight className="w-4 h-4" />
                    </span>
                  </div>

                  <div className="my-3 h-36 rounded-2xl bg-white/75 flex items-center justify-center p-3 overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={spotlightProduct?.packshot || '/images/storefront/packshot-1.jpg'}
                      alt={spotlightProduct?.brandName || 'Featured Medicine'}
                      className="h-28 w-28 object-contain mix-blend-multiply group-hover:scale-105 transition-transform"
                    />
                  </div>

                  <div>
                    <p className="text-sm font-extrabold text-slate-900 truncate">
                      {spotlightProduct?.brandName || 'Verified Essentials'}
                    </p>
                    <p className="text-xs text-slate-700 truncate">
                      {spotlightProduct
                        ? `${spotlightProduct.genericName}${spotlightProduct.strength ? ` • ${spotlightProduct.strength}` : ''}`
                        : `${total_medicines}+ stocked healthcare items`}
                    </p>
                    <div className="mt-2 flex items-center justify-between">
                      <span className="text-base font-black text-[#0E483A]">
                        {spotlightProduct ? formatCurrency(spotlightProduct.minPrice) : 'Explore'}
                      </span>
                      <span className="text-[11px] font-bold text-slate-800 underline underline-offset-2">
                        View Details
                      </span>
                    </div>
                  </div>
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* TRUST STATS STRIP */}
        <section className="border-b border-slate-100 dark:border-slate-900 bg-slate-50/70 dark:bg-slate-900/40">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Package className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {total_medicines || groupedMedicines.length}+ Products
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Batch & expiry verified</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {doctors.length} Specialist{doctors.length === 1 ? '' : 's'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">In-chamber & telemedicine</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Building2 className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {branches.length || 1} Active Branch{branches.length === 1 ? '' : 'es'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Same-day local pickup</p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Truck className="w-5 h-5" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">100% Authentic</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">Direct manufacturer cold-chain</p>
              </div>
            </div>
          </div>
        </section>

        {/* AROGGYA-STYLE QUICK SERVICE ACTION CARDS */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-10 pb-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Link
              href="/patient-portal/prescriptions"
              prefetch={false}
              className="group rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50 to-white dark:from-emerald-950/40 dark:to-slate-900 p-4 flex items-center gap-3.5 hover:shadow-md hover:border-[#0E483A]/50 transition-all"
            >
              <div className="size-12 rounded-2xl bg-[#0E483A] text-[#9BF05A] flex items-center justify-center shrink-0">
                <FileText className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white group-hover:text-[#0E483A] dark:group-hover:text-emerald-300">
                  Upload Prescription
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Photo or PDF • Fast pharmacist review
                </p>
              </div>
            </Link>

            <a
              href={tenant.owner_phone ? `tel:${tenant.owner_phone}` : '#branches'}
              className="group rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-gradient-to-br from-amber-50 to-white dark:from-amber-950/30 dark:to-slate-900 p-4 flex items-center gap-3.5 hover:shadow-md hover:border-amber-400/60 transition-all"
            >
              <div className="size-12 rounded-2xl bg-amber-500 text-white flex items-center justify-center shrink-0">
                <Phone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Order via Phone Call
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  {tenant.owner_phone || 'Instant branch hotline'}
                </p>
              </div>
            </a>

            <Link
              href="/track-order"
              className="group rounded-2xl border border-sky-200/80 dark:border-sky-900/50 bg-gradient-to-br from-sky-50 to-white dark:from-sky-950/30 dark:to-slate-900 p-4 flex items-center gap-3.5 hover:shadow-md hover:border-sky-400/60 transition-all"
            >
              <div className="size-12 rounded-2xl bg-sky-600 text-white flex items-center justify-center shrink-0">
                <PackageSearch className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Track Your Order
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live invoice &amp; verification status
                </p>
              </div>
            </Link>

            <Link
              href="/doctors"
              className="group rounded-2xl border border-purple-200/80 dark:border-purple-900/50 bg-gradient-to-br from-purple-50 to-white dark:from-purple-950/30 dark:to-slate-900 p-4 flex items-center gap-3.5 hover:shadow-md hover:border-purple-400/60 transition-all"
            >
              <div className="size-12 rounded-2xl bg-purple-600 text-white flex items-center justify-center shrink-0">
                <Stethoscope className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Consult a Doctor
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {doctors.length} specialist{doctors.length === 1 ? '' : 's'} available
                </p>
              </div>
            </Link>
          </div>
        </section>

        {/* POPULAR CATEGORIES */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-16">
          <div className="text-center max-w-xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Popular Categories
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Browse licensed therapeutic categories and daily healthcare essentials
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-5 sm:gap-6">
            {visibleCategories.map((cat, idx) => {
              const palette = CATEGORY_MEDALLION_PALETTE[idx % CATEGORY_MEDALLION_PALETTE.length];
              const isDbCategory = categories.length > 0;
              const href = isDbCategory
                ? `/medicines?category=${encodeURIComponent(cat.id)}`
                : `/medicines?q=${encodeURIComponent(cat.name.split(' ')[0])}`;
              return (
                <Link
                  key={cat.id}
                  href={href}
                  className="group flex flex-col items-center text-center"
                >
                  <div
                    className={`size-28 sm:size-32 rounded-full ${palette.bg} ring-1 ${palette.ring} flex items-center justify-center shadow-xs group-hover:scale-105 group-hover:shadow-md transition-all`}
                  >
                    <Pill className={`w-10 h-10 ${palette.accent} transition-transform group-hover:rotate-12`} />
                  </div>
                  <span className="mt-3 text-sm font-bold text-slate-800 dark:text-slate-200 group-hover:text-[#0E483A] dark:group-hover:text-emerald-400 transition-colors">
                    {cat.name}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>

        {/* TODAYS BEST DEALS */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Fresh Stock Inventory
              </span>
              <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-1">
                Todays Best Deals For You!
              </h2>
            </div>

            <Link
              href="/medicines"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#0E483A] hover:text-[#0E483A] dark:hover:border-emerald-400 text-sm font-semibold text-slate-800 dark:text-slate-200 shadow-2xs transition-colors self-start sm:self-auto"
            >
              <span>See all product</span>
              <ChevronRight className="w-4 h-4" />
            </Link>
          </div>

          {categories.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap mb-7">
              <button
                type="button"
                onClick={() => setSelectedCategoryTab('all')}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  selectedCategoryTab === 'all'
                    ? 'bg-[#0E483A] text-white'
                    : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                }`}
              >
                All Deals
              </button>
              {categories.slice(0, 8).map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryTab(cat.id)}
                  className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                    selectedCategoryTab === cat.id
                      ? 'bg-[#0E483A] text-white'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}

          {featuredDeals.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 p-12 text-center space-y-3">
              <Pill className="w-10 h-10 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">
                Catalog Being Stocked
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                Live stock batches are being updated by {tenant.pharmacy_name}. You can upload your prescription directly for pharmacist fulfillment.
              </p>
              <Link
                href="/patient-portal/prescriptions"
                prefetch={false}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0E483A] text-white text-sm font-semibold"
              >
                <FileText className="w-4 h-4" />
                <span>Upload Prescription</span>
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              {featuredDeals.map((med) => {
                const isWished = Boolean(wishlistIds[med.medicineId]);
                return (
                  <Link
                    key={med.medicineId}
                    href={`/medicines/${med.medicineId}`}
                    className="group bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/70 dark:border-slate-800 p-5 flex flex-col justify-between hover:border-[#0E483A]/40 hover:shadow-lg transition-all"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <span
                          className={`text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-full ${
                            med.requiresPrescription
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                              : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          }`}
                        >
                          {med.requiresPrescription ? 'Rx Required' : 'OTC Available'}
                        </span>

                        <button
                          type="button"
                          onClick={(e) => toggleWishlist(med.medicineId, e)}
                          aria-label="Save medicine"
                          className={`size-8 rounded-full bg-white dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 flex items-center justify-center transition-colors cursor-pointer ${
                            isWished ? 'text-rose-500' : 'text-slate-400 hover:text-rose-500'
                          }`}
                        >
                          <Heart className={`w-4 h-4 ${isWished ? 'fill-rose-500' : ''}`} />
                        </button>
                      </div>

                      <div className="h-44 rounded-2xl bg-white dark:bg-slate-950/60 flex items-center justify-center p-4 overflow-hidden mb-4">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={med.packshot}
                          alt={med.brandName}
                          className="h-32 w-32 object-contain group-hover:scale-105 transition-transform duration-300"
                        />
                      </div>

                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {med.categoryName}
                      </span>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5 line-clamp-1 group-hover:text-[#0E483A] dark:group-hover:text-emerald-300 transition-colors">
                        {med.brandName}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                        {med.genericName}
                        {med.strength ? ` • ${med.strength}` : ''}
                      </p>
                    </div>

                    <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                      <div>
                        <p className="text-lg font-black text-slate-900 dark:text-white">
                          {formatCurrency(med.minPrice)}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {med.totalAvailableQty} units in stock
                        </p>
                      </div>

                      <StorefrontAddToCartControl medicine={med} slug={slug} />
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </section>

        {/* SPECIALIST DOCTORS & CONSULTATION */}
        <section className="bg-slate-50 dark:bg-slate-900/50 border-y border-slate-200/70 dark:border-slate-800/80 py-14 sm:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
              <div>
                <span className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Chamber & Telemedicine
                </span>
                <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white mt-1">
                  Consult Our Specialist Doctors
                </h2>
              </div>

              <Link
                href="/doctors"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-sm font-semibold shadow-xs transition-colors self-start sm:self-auto"
              >
                <span>View Doctor Schedule</span>
                <ChevronRight className="w-4 h-4 text-[#9BF05A]" />
              </Link>
            </div>

            {doctors.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Doctor consultation schedule will be published shortly. Contact {tenant.owner_phone || tenant.pharmacy_name} for immediate pharmacist support.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {doctors.slice(0, 6).map((doc) => (
                  <div
                    key={doc.id}
                    className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between shadow-2xs hover:shadow-md transition-shadow"
                  >
                    <div>
                      <div className="flex items-start gap-4">
                        <div className="size-14 rounded-2xl bg-[#0E483A] text-[#9BF05A] font-black text-base flex items-center justify-center shrink-0">
                          {getInitials(doc.full_name)}
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
                            {doc.full_name}
                          </h3>
                          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                            {doc.specialty || 'General Physician'}
                          </p>
                          {doc.qualification && (
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {doc.qualification}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
                        <div className="flex items-center gap-2">
                          <Award className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>{doc.experience_years || 0}+ Years Clinical Experience</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span>
                            {formatHourLabel(doc.slot_start_hour)} – {formatHourLabel(doc.slot_end_hour)}
                            {doc.available_days ? ` • ${doc.available_days}` : ''}
                          </span>
                        </div>
                        {doc.branch_name && (
                          <div className="flex items-center gap-2">
                            <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                            <span>{doc.branch_name}</span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                      <div>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                          Consultation Fee
                        </span>
                        <span className="text-base font-black text-slate-900 dark:text-white">
                          {formatCurrency(doc.consultation_fee || 0)}
                        </span>
                      </div>

                      <Link
                        href="/patient-portal/doctors"
                        prefetch={false}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-emerald-50 hover:bg-[#0E483A] text-[#0E483A] hover:text-white dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-600 dark:hover:text-white text-xs font-bold transition-colors"
                      >
                        <Calendar className="w-3.5 h-3.5" />
                        <span>Book Visit</span>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* BRANCHES & UPLOAD RX BANNER */}
        <section id="branches" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 sm:pt-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Upload Rx Banner */}
            <div className="lg:col-span-5 bg-gradient-to-br from-[#0E483A] to-[#0B3C2F] text-white rounded-3xl p-7 sm:p-8 flex flex-col justify-between">
              <div className="space-y-3">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider px-3 py-1 rounded-full bg-[#9BF05A] text-[#0B3C2F]">
                  <CheckCircle2 className="w-3.5 h-3.5" /> Fast Verification
                </span>
                <h3 className="text-2xl font-extrabold tracking-tight">
                  Have a Paper Prescription?
                </h3>
                <p className="text-sm text-emerald-100/85 leading-relaxed">
                  Upload a photo or PDF of your doctor&apos;s prescription. Our licensed pharmacist reviews dosages, checks batch availability, and prepares your order.
                </p>
              </div>

              <div className="pt-6 flex flex-wrap gap-3">
                <Link
                  href="/patient-portal/prescriptions"
                  prefetch={false}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-full bg-white hover:bg-[#9BF05A] text-[#0E483A] text-sm font-extrabold transition-colors"
                >
                  <FileText className="w-4 h-4" />
                  <span>Upload Rx Now</span>
                </Link>
              </div>
            </div>

            {/* Branch Cards */}
            <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {branches.map((branch) => (
                <div
                  key={branch.id}
                  className="bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300">
                        {branch.branch_code}
                      </span>
                      <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Open Today
                      </span>
                    </div>
                    <h4 className="text-base font-extrabold text-slate-900 dark:text-white">
                      {branch.branch_name}
                    </h4>
                    <p className="text-xs text-slate-600 dark:text-slate-400 flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{branch.address || 'Main Pharmacy Road'}</span>
                    </p>
                  </div>

                  {branch.phone && (
                    <a
                      href={`tel:${branch.phone}`}
                      className="mt-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 inline-flex items-center gap-1.5 text-xs font-bold text-[#0E483A] dark:text-emerald-400 hover:underline"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>{branch.phone}</span>
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        </section>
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
