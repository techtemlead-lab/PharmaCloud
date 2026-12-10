'use client';

import React, { Suspense, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  ChevronRight,
  Filter,
  Heart,
  PackageCheck,
  Pill,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';

import {
  StorefrontAddToCartControl,
  StorefrontFooter,
  StorefrontLoadingSkeleton,
  StorefrontNavbar,
  StorefrontNotFound,
  groupStorefrontMedicines,
} from '@/components/storefront/StorefrontChrome';
import { formatCurrency } from '@/lib/utils';
import { useResolveTenantBySlugQuery } from '@/store/api/pharmacyApi';

type SortOption = 'featured' | 'price-asc' | 'price-desc' | 'name-asc' | 'stock-desc';
type RxFilter = 'all' | 'otc' | 'rx';

function StorefrontMedicinesCatalogInner() {
  const params = useParams<{ slug: string }>();
  const searchParams = useSearchParams();
  const slug = (params?.slug || '').toLowerCase();

  const initialCategory = searchParams.get('category') || 'all';
  const initialQuery = searchParams.get('q') || '';

  const { data, isLoading, isError } = useResolveTenantBySlugQuery(slug, {
    skip: !slug,
  });

  const [search, setSearch] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [selectedForm, setSelectedForm] = useState('all');
  const [rxFilter, setRxFilter] = useState<RxFilter>('all');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [wishlistIds, setWishlistIds] = useState<Record<string, boolean>>({});

  const groupedMedicines = useMemo(() => {
    if (!data?.featured_batches) return [];
    return groupStorefrontMedicines(data.featured_batches);
  }, [data?.featured_batches]);

  const dosageForms = useMemo(() => {
    const forms = new Set<string>();
    groupedMedicines.forEach((m) => {
      if (m.dosageForm.trim()) forms.add(m.dosageForm.trim());
    });
    return Array.from(forms).sort((a, b) => a.localeCompare(b));
  }, [groupedMedicines]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    groupedMedicines.forEach((m) => {
      if (m.categoryId) {
        counts.set(m.categoryId, (counts.get(m.categoryId) || 0) + 1);
      }
    });
    return counts;
  }, [groupedMedicines]);

  const filteredMedicines = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minP = minPrice ? Number(minPrice) : null;
    const maxP = maxPrice ? Number(maxPrice) : null;

    const list = groupedMedicines.filter((med) => {
      if (selectedCategory !== 'all' && med.categoryId !== selectedCategory) {
        return false;
      }
      if (selectedForm !== 'all' && med.dosageForm.toLowerCase() !== selectedForm.toLowerCase()) {
        return false;
      }
      if (rxFilter === 'otc' && med.requiresPrescription) return false;
      if (rxFilter === 'rx' && !med.requiresPrescription) return false;

      if (minP !== null && Number.isFinite(minP) && med.minPrice < minP) return false;
      if (maxP !== null && Number.isFinite(maxP) && med.minPrice > maxP) return false;

      if (q) {
        const haystack = [
          med.brandName,
          med.genericName,
          med.strength,
          med.dosageForm,
          med.manufacturer,
          med.categoryName,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (sortBy === 'price-asc') {
      sorted.sort((a, b) => a.minPrice - b.minPrice);
    } else if (sortBy === 'price-desc') {
      sorted.sort((a, b) => b.minPrice - a.minPrice);
    } else if (sortBy === 'name-asc') {
      sorted.sort((a, b) => a.brandName.localeCompare(b.brandName));
    } else if (sortBy === 'stock-desc') {
      sorted.sort((a, b) => b.totalAvailableQty - a.totalAvailableQty);
    }
    return sorted;
  }, [groupedMedicines, search, selectedCategory, selectedForm, rxFilter, minPrice, maxPrice, sortBy]);

  if (isLoading) return <StorefrontLoadingSkeleton />;
  if (isError || !data) return <StorefrontNotFound slug={slug} />;

  const { tenant, branches, categories, active_payment_methods } = data;

  const hasActiveFilters =
    Boolean(search.trim()) ||
    selectedCategory !== 'all' ||
    selectedForm !== 'all' ||
    rxFilter !== 'all' ||
    Boolean(minPrice) ||
    Boolean(maxPrice);

  const resetAllFilters = () => {
    setSearch('');
    setSelectedCategory('all');
    setSelectedForm('all');
    setRxFilter('all');
    setMinPrice('');
    setMaxPrice('');
    setSortBy('featured');
  };

  const toggleWishlist = (id: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setWishlistIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const filterSidebarContent = (
    <div className="space-y-6">
      {/* Categories */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Categories
        </h3>
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
              selectedCategory === 'all'
                ? 'bg-[#0E483A] text-white'
                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <span>All Categories</span>
            <span className="text-[11px] opacity-80">{groupedMedicines.length}</span>
          </button>

          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setSelectedCategory(cat.id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                selectedCategory === cat.id
                  ? 'bg-[#0E483A] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <span className="truncate">{cat.name}</span>
              <span className="text-[11px] opacity-80">{categoryCounts.get(cat.id) || 0}</span>
            </button>
          ))}
        </div>
      </div>

      {/* OTC vs Prescription */}
      <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Prescription Type
        </h3>
        <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-[11px] font-bold">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'otc', label: 'OTC' },
              { id: 'rx', label: 'Rx Only' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRxFilter(opt.id)}
              className={`py-1.5 rounded-lg transition-colors cursor-pointer ${
                rxFilter === opt.id
                  ? 'bg-white dark:bg-slate-900 text-[#0E483A] dark:text-emerald-400 shadow-2xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Dosage Form */}
      {dosageForms.length > 0 && (
        <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Dosage Form
          </h3>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedForm('all')}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                selectedForm === 'all'
                  ? 'bg-[#0E483A] text-white border-[#0E483A]'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              All
            </button>
            {dosageForms.map((form) => (
              <button
                key={form}
                type="button"
                onClick={() => setSelectedForm(form)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                  selectedForm.toLowerCase() === form.toLowerCase()
                    ? 'bg-[#0E483A] text-white border-[#0E483A]'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                }`}
              >
                {form}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Price Range */}
      <div className="space-y-2.5 pt-4 border-t border-slate-200 dark:border-slate-800">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
          Price Range (BDT)
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <input
            type="number"
            min="0"
            value={minPrice}
            onChange={(e) => setMinPrice(e.target.value)}
            placeholder="Min ৳"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-[#0E483A]"
          />
          <input
            type="number"
            min="0"
            value={maxPrice}
            onChange={(e) => setMaxPrice(e.target.value)}
            placeholder="Max ৳"
            className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-[#0E483A]"
          />
        </div>
      </div>

      {hasActiveFilters && (
        <button
          type="button"
          onClick={resetAllFilters}
          className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset All Filters</span>
        </button>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <StorefrontNavbar
        tenant={tenant}
        slug={slug}
        activePage="medicines"
        medicines={groupedMedicines}
        branches={branches}
      />

      {/* Page Header Banner */}
      <section className="bg-gradient-to-r from-[#0E483A] to-[#0B3C2F] text-white py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-emerald-200/85 mb-2">
              <Link href="/" className="hover:text-white">
                Home
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#9BF05A] font-semibold">All Medicines</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-black tracking-tight">
              Medicine &amp; Healthcare Catalog
            </h1>
            <p className="text-sm text-emerald-100/85 mt-1.5">
              Browse {groupedMedicines.length} active batch-verified medicines stocked at {tenant.pharmacy_name}
            </p>
          </div>

          <div className="w-full md:w-96 relative">
            <Search className="w-4 h-4 text-emerald-200 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search brand, generic, strength, or lab..."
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

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block w-72 shrink-0">
            <div className="sticky top-24 bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6">
              <div className="flex items-center justify-between mb-5">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#0E483A] dark:text-emerald-400" />
                  <span>Filter Medicines</span>
                </h2>
              </div>
              {filterSidebarContent}
            </div>
          </aside>

          {/* Main Catalog Area */}
          <div className="flex-1 min-w-0">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-6 pb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen(true)}
                  className="lg:hidden inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  <Filter className="w-3.5 h-3.5" />
                  <span>Filters</span>
                </button>
                <p className="text-sm font-semibold text-slate-600 dark:text-slate-400">
                  Showing <span className="font-extrabold text-slate-900 dark:text-white">{filteredMedicines.length}</span> of{' '}
                  {groupedMedicines.length} products
                </p>
              </div>

              <div className="flex items-center gap-2">
                <label htmlFor="sort-select" className="text-xs font-semibold text-slate-500">
                  Sort by:
                </label>
                <select
                  id="sort-select"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as SortOption)}
                  className="px-3.5 py-2 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-200 focus:outline-none focus:border-[#0E483A]"
                >
                  <option value="featured">Featured Stock</option>
                  <option value="price-asc">Price: Low to High</option>
                  <option value="price-desc">Price: High to Low</option>
                  <option value="name-asc">Name: A to Z</option>
                  <option value="stock-desc">Highest Stock</option>
                </select>
              </div>
            </div>

            {filteredMedicines.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-800 p-12 text-center space-y-3">
                <Pill className="w-10 h-10 text-slate-400 mx-auto" />
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  No Medicines Matched Your Filters
                </h3>
                <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  Try clearing one or more filters or searching by generic molecule name.
                </p>
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0E483A] text-white text-xs font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Clear Filters</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-6">
                {filteredMedicines.map((med) => {
                  const isWished = Boolean(wishlistIds[med.medicineId]);
                  return (
                    <Link
                      key={med.medicineId}
                      href={`/medicines/${med.medicineId}`}
                      className="group bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-5 flex flex-col justify-between hover:border-[#0E483A]/45 hover:shadow-lg transition-all"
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
                            {med.requiresPrescription ? 'Rx Required' : 'OTC'}
                          </span>

                          <button
                            type="button"
                            onClick={(e) => toggleWishlist(med.medicineId, e)}
                            aria-label="Wishlist"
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

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 truncate">
                            {med.categoryName}
                          </span>
                          {med.dosageForm && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                              {med.dosageForm}
                            </span>
                          )}
                        </div>

                        <h3 className="text-base font-extrabold text-slate-900 dark:text-white mt-1 line-clamp-1 group-hover:text-[#0E483A] dark:group-hover:text-emerald-300 transition-colors">
                          {med.brandName}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                          {med.genericName}
                          {med.strength ? ` • ${med.strength}` : ''}
                        </p>
                        {med.manufacturer && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 truncate mt-1">
                            Mfg: {med.manufacturer}
                          </p>
                        )}
                      </div>

                      <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                        <div>
                          <p className="text-lg font-black text-slate-900 dark:text-white">
                            {formatCurrency(med.minPrice)}
                          </p>
                          <p className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>{med.totalAvailableQty} in stock</span>
                          </p>
                        </div>

                        <StorefrontAddToCartControl medicine={med} slug={slug} />
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Mobile Filters Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex justify-end lg:hidden">
          <div className="w-full max-w-xs bg-white dark:bg-slate-950 h-full overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-center justify-between pb-4 mb-5 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Filter Medicines
              </h2>
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {filterSidebarContent}
          </div>
        </div>
      )}

      <StorefrontFooter
        tenant={tenant}
        slug={slug}
        branches={branches}
        activePaymentMethods={active_payment_methods}
      />
    </div>
  );
}

export default function StorefrontMedicinesPage() {
  return (
    <Suspense fallback={<StorefrontLoadingSkeleton />}>
      <StorefrontMedicinesCatalogInner />
    </Suspense>
  );
}
