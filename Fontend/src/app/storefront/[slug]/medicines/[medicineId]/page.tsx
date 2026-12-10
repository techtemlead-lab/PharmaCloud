'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronRight,
  Copy,
  FileText,
  Layers,
  Minus,
  PackageCheck,
  Pill,
  Plus,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Truck,
} from 'lucide-react';
import { toast } from 'sonner';

import {
  StorefrontFooter,
  StorefrontLoadingSkeleton,
  StorefrontNavbar,
  StorefrontNotFound,
  groupStorefrontMedicines,
} from '@/components/storefront/StorefrontChrome';
import { addPendingCartItem } from '@/lib/storefrontCart';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import { useResolveTenantBySlugQuery } from '@/store/api/pharmacyApi';

export default function StorefrontMedicineDetailPage() {
  const params = useParams<{ slug: string; medicineId: string }>();
  const router = useRouter();
  const auth = useAppSelector((state) => state.auth);
  const slug = (params?.slug || '').toLowerCase();
  const medicineId = params?.medicineId || '';

  const { data, isLoading, isError } = useResolveTenantBySlugQuery(slug, {
    skip: !slug,
  });

  const [qty, setQty] = useState(1);

  const groupedMedicines = useMemo(() => {
    if (!data?.featured_batches) return [];
    return groupStorefrontMedicines(data.featured_batches);
  }, [data?.featured_batches]);

  const medicine = useMemo(() => {
    return (
      groupedMedicines.find((m) => m.medicineId === medicineId) ||
      groupedMedicines.find((m) => m.batches.some((b) => b.id === medicineId)) ||
      null
    );
  }, [groupedMedicines, medicineId]);

  const relatedMedicines = useMemo(() => {
    if (!medicine) return groupedMedicines.slice(0, 4);
    const sameCat = groupedMedicines.filter(
      (m) => m.medicineId !== medicine.medicineId && m.categoryId && m.categoryId === medicine.categoryId
    );
    const others = groupedMedicines.filter(
      (m) => m.medicineId !== medicine.medicineId && m.categoryId !== medicine.categoryId
    );
    return [...sameCat, ...others].slice(0, 4);
  }, [groupedMedicines, medicine]);

  if (isLoading) return <StorefrontLoadingSkeleton />;
  if (isError || !data) return <StorefrontNotFound slug={slug} />;

  const { tenant, branches, active_payment_methods } = data;

  const handleCopyShareLink = () => {
    if (typeof window !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(window.location.href);
      toast.success('Medicine link copied to clipboard');
    }
  };

  const addMedicineToCart = () => {
    if (!medicine) return null;
    const targetBatch =
      medicine.batches.find((b) => Number(b.available_qty || 0) >= qty) ??
      medicine.batches[0];
    if (!targetBatch) {
      toast.error('No active batch is currently available.');
      return null;
    }

    addPendingCartItem({
      batchId: targetBatch.id,
      medicineId: medicine.medicineId,
      medicineName: medicine.brandName,
      quantity: qty,
      slug,
      addedAt: Date.now(),
      unitPrice: Number(targetBatch.selling_price || medicine.minPrice || 0),
      packshot: medicine.packshot,
      maxQty: medicine.totalAvailableQty,
      genericName: medicine.genericName,
      strength: medicine.strength,
      requiresPrescription: medicine.requiresPrescription,
    });
    return targetBatch;
  };

  const handleAddToCartOnly = () => {
    if (!medicine) return;
    const batch = addMedicineToCart();
    if (!batch) return;
    toast.success(`Added ${qty} × ${medicine.brandName} to your cart`);
  };

  const handleRequestReserve = () => {
    if (!medicine) return;
    const targetBatch = addMedicineToCart();
    if (!targetBatch) return;

    const ordersTarget = `/patient-portal/orders?add_batch=${encodeURIComponent(
      targetBatch.id
    )}&add_qty=${qty}&add_name=${encodeURIComponent(medicine.brandName)}`;

    const isVerifiedPatient =
      auth.verified && auth.isAuthenticated && auth.actorType === 'PATIENT';

    if (!isVerifiedPatient) {
      const reason = auth.isAuthenticated ? 'patient_required' : 'auth_required';
      toast.info(`Please sign in as a Patient to complete checkout for ${medicine.brandName}.`);
      router.push(
        `/login?portal=PATIENT&reason=${reason}&next=${encodeURIComponent(ordersTarget)}`
      );
      return;
    }

    toast.success(`Added ${qty} × ${medicine.brandName} to your cart.`);
    router.push(ordersTarget);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <StorefrontNavbar
        tenant={tenant}
        slug={slug}
        activePage="medicines"
        medicines={groupedMedicines}
        branches={branches}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10">
        {!medicine ? (
          <div className="max-w-lg mx-auto my-12 bg-[#F6F8F7] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center space-y-4">
            <div className="size-14 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center mx-auto">
              <Pill className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
              Medicine Not Currently In Featured Stock
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              This medicine item was not found in active batches or may have been dispensed. Explore all available medicines in {tenant.pharmacy_name}.
            </p>
            <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/medicines"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#0E483A] text-white text-sm font-bold"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to All Medicines</span>
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-12">
            {/* Breadcrumb */}
            <nav className="flex items-center flex-wrap gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
              <Link href="/" className="hover:text-[#0E483A] dark:hover:text-emerald-400">
                Home
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <Link href="/medicines" className="hover:text-[#0E483A] dark:hover:text-emerald-400">
                Medicines
              </Link>
              {medicine.categoryId && (
                <>
                  <ChevronRight className="w-3.5 h-3.5" />
                  <Link
                    href={`/medicines?category=${encodeURIComponent(medicine.categoryId)}`}
                    className="hover:text-[#0E483A] dark:hover:text-emerald-400"
                  >
                    {medicine.categoryName}
                  </Link>
                </>
              )}
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="font-bold text-slate-900 dark:text-white truncate">{medicine.brandName}</span>
            </nav>

            {/* Product Hero 2-Column */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
              {/* Left Packshot Visual Stage */}
              <div className="lg:col-span-5 bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-6 sm:p-8 space-y-5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`text-xs font-extrabold uppercase px-3 py-1 rounded-full ${
                      medicine.requiresPrescription
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                        : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    }`}
                  >
                    {medicine.requiresPrescription ? 'Prescription Required (Rx)' : 'Over-the-Counter (OTC)'}
                  </span>

                  <button
                    type="button"
                    onClick={handleCopyShareLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>
                </div>

                <div className="h-72 sm:h-80 rounded-2xl bg-white dark:bg-slate-950/70 flex items-center justify-center p-6">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={medicine.packshot}
                    alt={medicine.brandName}
                    className="h-56 w-56 object-contain"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div className="bg-white dark:bg-slate-950/60 rounded-2xl p-3.5 border border-slate-200/60 dark:border-slate-800 flex items-center gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">DGDA Authentic</p>
                      <p className="text-[11px] text-slate-500">Batch QC checked</p>
                    </div>
                  </div>
                  <div className="bg-white dark:bg-slate-950/60 rounded-2xl p-3.5 border border-slate-200/60 dark:border-slate-800 flex items-center gap-2.5">
                    <Truck className="w-5 h-5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                    <div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white">Express Pickup</p>
                      <p className="text-[11px] text-slate-500">{medicine.branches.length} branch(es)</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Details & Action Card */}
              <div className="lg:col-span-7 space-y-6">
                <div>
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{medicine.categoryName}</span>
                  </span>
                  <h1 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900 dark:text-white mt-1">
                    {medicine.brandName}
                  </h1>
                  <p className="text-base text-slate-600 dark:text-slate-300 mt-1.5">
                    Generic: <span className="font-semibold text-slate-900 dark:text-white">{medicine.genericName}</span>
                  </p>
                </div>

                {/* Spec Pills */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold text-slate-500 block">Strength</span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {medicine.strength || 'Standard'}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold text-slate-500 block">Dosage Form</span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {medicine.dosageForm || 'Unit Pack'}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold text-slate-500 block">Manufacturer</span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white truncate block">
                      {medicine.manufacturer || 'Verified Pharma'}
                    </span>
                  </div>
                  <div className="rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5">
                    <span className="text-[11px] font-semibold text-slate-500 block">Nearest Expiry</span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {medicine.nearestExpiry ? formatDate(medicine.nearestExpiry) : 'Fresh Stock'}
                    </span>
                  </div>
                </div>

                {/* Price & Quantity Card */}
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 shadow-2xs">
                  <div className="flex flex-wrap items-baseline justify-between gap-4">
                    <div>
                      <span className="text-xs font-semibold text-slate-500 block">Unit / Pack Price</span>
                      <div className="flex items-baseline gap-2 mt-0.5">
                        <span className="text-3xl font-black text-[#0E483A] dark:text-emerald-400">
                          {formatCurrency(medicine.minPrice)}
                        </span>
                        {medicine.maxPrice > medicine.minPrice && (
                          <span className="text-sm font-semibold text-slate-500">
                            – {formatCurrency(medicine.maxPrice)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-xs font-extrabold">
                      <PackageCheck className="w-4 h-4" />
                      <span>{medicine.totalAvailableQty} units ready across {medicine.branches.length} branch(es)</span>
                    </div>
                  </div>

                  {/* Stepper & CTAs */}
                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <div className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-1">
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.max(1, q - 1))}
                        aria-label="Decrease quantity"
                        className="size-9 rounded-full hover:bg-white dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <span className="w-10 text-center text-sm font-extrabold">{qty}</span>
                      <button
                        type="button"
                        onClick={() => setQty((q) => Math.min(Math.max(1, medicine.totalAvailableQty), q + 1))}
                        aria-label="Increase quantity"
                        className="size-9 rounded-full hover:bg-white dark:hover:bg-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={handleAddToCartOnly}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full border-2 border-[#0E483A] text-[#0E483A] dark:text-emerald-300 dark:border-emerald-500 hover:bg-[#0E483A]/10 text-sm font-extrabold transition-colors cursor-pointer"
                    >
                      <ShoppingCart className="w-4 h-4" />
                      <span>Add to Cart</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleRequestReserve}
                      className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-sm font-extrabold shadow-md transition-colors cursor-pointer"
                    >
                      <ShoppingBag className="w-4 h-4 text-[#9BF05A]" />
                      <span>
                        Buy Now ({qty} × {formatCurrency(medicine.minPrice * qty)})
                      </span>
                    </button>

                    <Link
                      href="/patient-portal/prescriptions"
                      prefetch={false}
                      className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full border border-slate-200 dark:border-slate-700 hover:border-[#0E483A] text-sm font-bold text-slate-800 dark:text-slate-200 transition-colors"
                    >
                      <FileText className="w-4 h-4 text-[#0E483A] dark:text-emerald-400" />
                      <span>{medicine.requiresPrescription ? 'Upload Rx Required' : 'Attach Prescription'}</span>
                    </Link>
                  </div>
                </div>

                {/* Branch & Batch Availability Table */}
                <div className="rounded-3xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                  <div className="px-6 py-4 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                      <Layers className="w-4 h-4 text-[#0E483A] dark:text-emerald-400" />
                      <span>Active Batch &amp; Branch Availability</span>
                    </h2>
                    <span className="text-xs font-semibold text-slate-500">
                      {medicine.batches.length} verified batch(es)
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-white dark:bg-slate-950 text-slate-500 border-b border-slate-200 dark:border-slate-800">
                        <tr>
                          <th className="py-3 px-4 font-bold">Branch</th>
                          <th className="py-3 px-4 font-bold">Batch #</th>
                          <th className="py-3 px-4 font-bold">Expiry</th>
                          <th className="py-3 px-4 font-bold">Shelf</th>
                          <th className="py-3 px-4 font-bold text-right">Stock</th>
                          <th className="py-3 px-4 font-bold text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {medicine.batches.map((b) => (
                          <tr key={b.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-900/50">
                            <td className="py-3 px-4 font-semibold text-slate-800 dark:text-slate-200">
                              <span className="inline-flex items-center gap-1.5">
                                <Building2 className="w-3.5 h-3.5 text-emerald-600" />
                                {b.branch_name || 'Main Branch'}
                              </span>
                            </td>
                            <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-400">
                              {b.batch_number}
                            </td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                              {formatDate(b.expiry_date)}
                            </td>
                            <td className="py-3 px-4 text-slate-600 dark:text-slate-400">
                              {b.rack_location || 'Dispensing Rack'}
                            </td>
                            <td className="py-3 px-4 text-right font-bold text-emerald-700 dark:text-emerald-400">
                              {b.available_qty}
                            </td>
                            <td className="py-3 px-4 text-right font-extrabold text-slate-900 dark:text-white">
                              {formatCurrency(b.selling_price)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>

            {/* Related Medicines */}
            {relatedMedicines.length > 0 && (
              <section className="pt-6 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between gap-4 mb-6">
                  <h2 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
                    Related Medicines
                  </h2>
                  <Link
                    href="/medicines"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0E483A] dark:text-emerald-400 hover:underline"
                  >
                    <span>Browse All</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {relatedMedicines.map((rel) => (
                    <Link
                      key={rel.medicineId}
                      href={`/medicines/${rel.medicineId}`}
                      className="group bg-[#F6F8F7] dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-4 flex flex-col justify-between hover:border-[#0E483A]/40 hover:shadow-md transition-all"
                    >
                      <div>
                        <div className="h-32 rounded-2xl bg-white dark:bg-slate-950/60 flex items-center justify-center p-3 mb-3">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={rel.packshot}
                            alt={rel.brandName}
                            className="h-24 w-24 object-contain group-hover:scale-105 transition-transform"
                          />
                        </div>
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          {rel.categoryName}
                        </p>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white line-clamp-1">
                          {rel.brandName}
                        </h3>
                        <p className="text-xs text-slate-500 line-clamp-1">{rel.genericName}</p>
                      </div>
                      <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 flex items-center justify-between">
                        <span className="text-sm font-black text-slate-900 dark:text-white">
                          {formatCurrency(rel.minPrice)}
                        </span>
                        <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-[#0E483A]" />
                      </div>
                    </Link>
                  ))}
                </div>
              </section>
            )}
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
