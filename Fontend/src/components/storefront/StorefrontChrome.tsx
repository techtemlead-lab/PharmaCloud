'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  ChevronDown,
  CreditCard,
  FileText,
  Globe,
  LayoutDashboard,
  LogIn,
  LogOut,
  MapPin,
  Menu,
  Minus,
  Moon,
  PackageSearch,
  Phone,
  Pill,
  Plus,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  Stethoscope,
  Sun,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';

import { resolveMediaUrl } from '@/lib/api';
import { useStorefrontCart } from '@/lib/storefrontCart';
import { getPlatformUrl, getTenantDisplayHost } from '@/lib/subdomain';
import { formatCurrency } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import { pharmacyApi, useLogoutMutation } from '@/store/api/pharmacyApi';
import { clearCredentials } from '@/store/slices/authSlice';
import type { ResolvedTenantWorkspace } from '@/types/schema';

export const PACKSHOT_IMAGES = [
  '/images/storefront/packshot-1.jpg',
  '/images/storefront/packshot-2.jpg',
  '/images/storefront/packshot-3.jpg',
  '/images/storefront/packshot-4.jpg',
];

export const CATEGORY_MEDALLION_PALETTE = [
  { bg: 'bg-[#FFF5D6] dark:bg-amber-950/50', ring: 'ring-amber-200/80 dark:ring-amber-800/60', accent: 'text-amber-700 dark:text-amber-300' },
  { bg: 'bg-[#FCECE8] dark:bg-rose-950/50', ring: 'ring-rose-200/80 dark:ring-rose-800/60', accent: 'text-rose-700 dark:text-rose-300' },
  { bg: 'bg-[#EEF4FA] dark:bg-sky-950/50', ring: 'ring-sky-200/80 dark:ring-sky-800/60', accent: 'text-sky-700 dark:text-sky-300' },
  { bg: 'bg-[#F5EEF8] dark:bg-purple-950/50', ring: 'ring-purple-200/80 dark:ring-purple-800/60', accent: 'text-purple-700 dark:text-purple-300' },
  { bg: 'bg-[#E2F6FF] dark:bg-cyan-950/50', ring: 'ring-cyan-200/80 dark:ring-cyan-800/60', accent: 'text-cyan-700 dark:text-cyan-300' },
  { bg: 'bg-[#EAF8EE] dark:bg-emerald-950/50', ring: 'ring-emerald-200/80 dark:ring-emerald-800/60', accent: 'text-emerald-700 dark:text-emerald-300' },
];

export type StorefrontBatchItem = ResolvedTenantWorkspace['featured_batches'][number];

export interface GroupedMedicine {
  medicineId: string;
  brandName: string;
  genericName: string;
  strength: string;
  dosageForm: string;
  manufacturer: string;
  categoryId: string | null;
  categoryName: string;
  requiresPrescription: boolean;
  minPrice: number;
  maxPrice: number;
  totalAvailableQty: number;
  nearestExpiry: string | null;
  branches: string[];
  batches: StorefrontBatchItem[];
  packshot: string;
}

export function getPackshotForKey(key: string): string {
  let hash = 0;
  for (let i = 0; i < key.length; i++) {
    hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  }
  return PACKSHOT_IMAGES[hash % PACKSHOT_IMAGES.length];
}

export function getInitials(name: string): string {
  return name
    .replace(/^Dr\.?\s+/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0] || '')
    .join('')
    .toUpperCase();
}

export function formatHourLabel(hour?: number): string {
  if (typeof hour !== 'number' || Number.isNaN(hour)) return '9:00 AM';
  const normalized = ((hour % 24) + 24) % 24;
  const suffix = normalized >= 12 ? 'PM' : 'AM';
  const h12 = normalized % 12 === 0 ? 12 : normalized % 12;
  return `${h12}:00 ${suffix}`;
}

export function groupStorefrontMedicines(batches: StorefrontBatchItem[]): GroupedMedicine[] {
  const map = new Map<string, GroupedMedicine>();

  for (const batch of batches) {
    const key = String(batch.medicine_id || batch.medicine || batch.id);
    const priceNum = Number(batch.selling_price || 0);
    const qtyNum = Number(batch.available_qty || 0);
    const branchLabel = batch.branch_name || 'Main Branch';

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        medicineId: key,
        brandName: batch.medicine_name || 'Medicine Item',
        genericName: batch.generic_name || 'Essential Healthcare Formulation',
        strength: batch.strength || '',
        dosageForm: batch.dosage_form || '',
        manufacturer: batch.manufacturer || '',
        categoryId: batch.category_id || null,
        categoryName: batch.category_name || 'General Healthcare',
        requiresPrescription: Boolean(batch.requires_prescription),
        minPrice: Number.isFinite(priceNum) ? priceNum : 0,
        maxPrice: Number.isFinite(priceNum) ? priceNum : 0,
        totalAvailableQty: qtyNum,
        nearestExpiry: batch.expiry_date || null,
        branches: [branchLabel],
        batches: [batch],
        packshot: getPackshotForKey(key),
      });
    } else {
      existing.batches.push(batch);
      existing.totalAvailableQty += qtyNum;
      if (Number.isFinite(priceNum) && priceNum > 0) {
        existing.minPrice = existing.minPrice > 0 ? Math.min(existing.minPrice, priceNum) : priceNum;
        existing.maxPrice = Math.max(existing.maxPrice, priceNum);
      }
      if (batch.expiry_date && (!existing.nearestExpiry || batch.expiry_date < existing.nearestExpiry)) {
        existing.nearestExpiry = batch.expiry_date;
      }
      if (!existing.branches.includes(branchLabel)) {
        existing.branches.push(branchLabel);
      }
      if (!existing.manufacturer && batch.manufacturer) {
        existing.manufacturer = batch.manufacturer;
      }
    }
  }

  return Array.from(map.values());
}

export function StorefrontAddToCartControl({
  medicine,
  slug,
  compact = false,
}: {
  medicine: GroupedMedicine;
  slug: string;
  compact?: boolean;
}) {
  const { items, addItem, updateQty } = useStorefrontCart(slug);
  const primaryBatch = medicine.batches[0];
  if (!primaryBatch) return null;

  const existingInCart = items.find(
    (item) => item.medicineId === medicine.medicineId || item.batchId === primaryBatch.id
  );
  const currentQty = existingInCart?.quantity ?? 0;
  const activeBatchId = existingInCart?.batchId || primaryBatch.id;

  const handleAdd = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    addItem({
      batchId: primaryBatch.id,
      medicineId: medicine.medicineId,
      medicineName: medicine.brandName,
      quantity: 1,
      slug,
      addedAt: Date.now(),
      unitPrice: Number(primaryBatch.selling_price || medicine.minPrice || 0),
      packshot: medicine.packshot,
      maxQty: medicine.totalAvailableQty,
      genericName: medicine.genericName,
      strength: medicine.strength,
      requiresPrescription: medicine.requiresPrescription,
    });
    toast.success(`${medicine.brandName} added to cart`);
  };

  const handleDec = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    updateQty(activeBatchId, currentQty - 1);
  };

  const handleInc = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    updateQty(activeBatchId, currentQty + 1);
  };

  if (currentQty > 0) {
    return (
      <div
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        className="inline-flex items-center rounded-full bg-[#0E483A] text-white p-0.5 shadow-xs"
      >
        <button
          type="button"
          onClick={handleDec}
          aria-label="Decrease quantity"
          className="size-7 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="px-2 text-xs font-extrabold tabular-nums">{currentQty}</span>
        <button
          type="button"
          onClick={handleInc}
          aria-label="Increase quantity"
          className="size-7 rounded-full hover:bg-white/15 flex items-center justify-center cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={handleAdd}
      className={`inline-flex items-center gap-1 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white font-bold shadow-xs transition-colors cursor-pointer ${
        compact ? 'px-2.5 py-1.5 text-[11px]' : 'px-3.5 py-2 text-xs'
      }`}
    >
      <Plus className="w-3.5 h-3.5 text-[#9BF05A]" />
      <span>{compact ? 'Add' : 'Add to Cart'}</span>
    </button>
  );
}

interface StorefrontNavbarProps {
  tenant: ResolvedTenantWorkspace['tenant'];
  slug: string;
  activePage?: 'home' | 'medicines' | 'doctors' | 'track';
  medicines?: GroupedMedicine[];
  branches?: ResolvedTenantWorkspace['branches'];
}

export function StorefrontNavbar({
  tenant,
  slug,
  activePage = 'home',
  medicines = [],
  branches = [],
}: StorefrontNavbarProps) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { theme, setTheme } = useTheme();
  const auth = useAppSelector((state) => state.auth);
  const [logoutMutation] = useLogoutMutation();
  const { items: cartItems, totalItems, subtotal, addItem, updateQty, removeItem } =
    useStorefrontCart(slug);

  const [mobileOpen, setMobileOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState(branches[0]?.id || '');

  const searchRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);

  const isPatientSignedIn =
    auth.verified && auth.isAuthenticated && auth.actorType === 'PATIENT';
  const patientName = String(
    auth.user?.full_name || auth.user?.email || auth.user?.phone || 'Patient'
  );
  const patientFirst = patientName.trim().split(/\s+/)[0] || 'Account';

  const logoSrc = tenant.logo_url ? resolveMediaUrl(tenant.logo_url) : null;
  const pharmacyName = tenant.pharmacy_name;
  const hostDisplay = getTenantDisplayHost(slug);

  const searchSuggestions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || medicines.length === 0) return [];
    return medicines
      .filter((m) =>
        `${m.brandName} ${m.genericName} ${m.strength} ${m.categoryName} ${m.manufacturer}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 6);
  }, [medicines, searchQuery]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setSearchFocused(false);
      }
      if (accountRef.current && !accountRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSearchFocused(false);
        setAccountMenuOpen(false);
        setCartOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchFocused(false);
    const q = searchQuery.trim();
    router.push(q ? `/medicines?q=${encodeURIComponent(q)}` : '/medicines');
  };

  const handleProceedCheckout = () => {
    setCartOpen(false);
    const ordersTarget = '/patient-portal/orders';
    if (!isPatientSignedIn) {
      const reason = auth.isAuthenticated ? 'patient_required' : 'auth_required';
      toast.info('Please sign in with your Patient account to complete checkout.');
      router.push(
        `/login?portal=PATIENT&reason=${reason}&next=${encodeURIComponent(ordersTarget)}`
      );
      return;
    }
    router.push(ordersTarget);
  };

  const handlePatientSignOut = async () => {
    setAccountMenuOpen(false);
    try {
      await logoutMutation().unwrap();
    } catch {
      // Clear local session regardless
    } finally {
      dispatch(clearCredentials());
      dispatch(pharmacyApi.util.resetApiState());
      toast.success('Signed out successfully.');
      router.refresh();
    }
  };

  const navItems = [
    { id: 'home' as const, label: 'Home', href: '/', prefetch: undefined },
    { id: 'medicines' as const, label: 'All Medicines', href: '/medicines', prefetch: undefined },
    { id: 'doctors' as const, label: 'Doctors', href: '/doctors', prefetch: undefined },
    { id: 'track' as const, label: 'Order Tracking', href: '/track-order', prefetch: undefined },
    { id: 'rx' as const, label: 'Upload Rx', href: '/patient-portal/prescriptions', prefetch: false as const },
    { id: 'branches' as const, label: 'Branches', href: '/#branches', prefetch: undefined },
  ];

  return (
    <>
      <header className="sticky top-0 z-40 w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md">
        {/* Top Row: Arogga-style Brand + Branch Selector + Instant Search + Track Order + Cart + Login */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-[70px] flex items-center justify-between gap-3">
          {/* Brand & Branch */}
          <div className="flex items-center gap-3 min-w-0 shrink-0">
            <Link href="/" className="flex items-center gap-2.5 min-w-0 group">
              <div className="size-10 rounded-xl bg-[#0E483A] text-white flex items-center justify-center shadow-xs overflow-hidden shrink-0 group-hover:bg-[#135c4a] transition-colors">
                {logoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoSrc} alt={pharmacyName} className="w-full h-full object-cover" />
                ) : (
                  <Pill className="w-5 h-5 text-[#9BF05A]" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white truncate max-w-[140px] sm:max-w-[180px] leading-tight">
                  {pharmacyName}
                </p>
                <p className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 truncate max-w-[140px] sm:max-w-[180px]">
                  {hostDisplay}
                </p>
              </div>
            </Link>

            {branches.length > 0 && (
              <div className="hidden xl:flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs">
                <MapPin className="w-3.5 h-3.5 text-[#0E483A] dark:text-emerald-400 shrink-0" />
                <select
                  aria-label="Select delivery branch"
                  value={selectedBranchId || branches[0]?.id || ''}
                  onChange={(e) => setSelectedBranchId(e.target.value)}
                  className="bg-transparent font-semibold text-slate-700 dark:text-slate-200 focus:outline-none max-w-[140px] truncate cursor-pointer"
                >
                  {branches.map((b) => (
                    <option key={b.id} value={b.id} className="dark:bg-slate-900">
                      {b.branch_name}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Instant Search Bar (Arogga-style) */}
          <div ref={searchRef} className="relative hidden md:block flex-1 max-w-md lg:max-w-lg">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={() => setSearchFocused(true)}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setSearchFocused(true);
                }}
                placeholder="Search for medicines, generics, wellness..."
                className="w-full h-10 pl-10 pr-20 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-950 focus:border-[#0E483A]"
              />
              <button
                type="submit"
                className="absolute right-1 top-1/2 -translate-y-1/2 h-8 px-3.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Search
              </button>
            </form>

            {searchFocused && searchQuery.trim().length > 0 && (
              <div className="absolute left-0 right-0 top-12 z-50 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                {searchSuggestions.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    No instant matches for &quot;{searchQuery.trim()}&quot;. Press Search to browse all medicines.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
                    {searchSuggestions.map((med) => (
                      <div
                        key={med.medicineId}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60"
                      >
                        <Link
                          href={`/medicines/${med.medicineId}`}
                          onClick={() => setSearchFocused(false)}
                          className="flex items-center gap-3 min-w-0 flex-1"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={med.packshot}
                            alt={med.brandName}
                            className="size-10 rounded-lg object-contain bg-white border border-slate-100 p-1 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {med.brandName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {med.genericName}
                              {med.strength ? ` • ${med.strength}` : ''}
                            </p>
                          </div>
                        </Link>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-extrabold text-[#0E483A] dark:text-emerald-400">
                            {formatCurrency(med.minPrice)}
                          </span>
                          <StorefrontAddToCartControl medicine={med} slug={slug} compact />
                        </div>
                      </div>
                    ))}
                    <Link
                      href={`/medicines?q=${encodeURIComponent(searchQuery.trim())}`}
                      onClick={() => setSearchFocused(false)}
                      className="block py-2.5 px-4 text-center text-xs font-bold text-[#0E483A] dark:text-emerald-400 bg-slate-50 dark:bg-slate-950/60 hover:underline"
                    >
                      View all search results →
                    </Link>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Track Order + Cart Icon + Login/Account + Theme */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <Link
              href="/track-order"
              className={`hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-full border text-xs font-semibold transition-colors ${
                activePage === 'track'
                  ? 'border-[#0E483A] bg-emerald-50 text-[#0E483A] dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-[#0E483A] hover:text-[#0E483A]'
              }`}
              title="Track Order"
            >
              <PackageSearch className="w-3.5 h-3.5 text-[#0E483A] dark:text-emerald-400" />
              <span className="hidden lg:inline">Track Order</span>
            </Link>

            {/* Cart Icon with Live Count Badge */}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label="Open shopping cart"
              className="relative size-9 sm:w-auto sm:px-3 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-[#0E483A] flex items-center justify-center gap-1.5 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
            >
              <ShoppingCart className="w-4 h-4 text-[#0E483A] dark:text-emerald-400" />
              <span className="hidden lg:inline text-xs font-bold">Cart</span>
              {totalItems > 0 && (
                <span className="inline-flex min-w-5 h-5 px-1 items-center justify-center rounded-full bg-[#0E483A] text-[#9BF05A] text-[10px] font-black tabular-nums">
                  {totalItems > 99 ? '99+' : totalItems}
                </span>
              )}
            </button>

            {/* Login / Account Button */}
            {isPatientSignedIn ? (
              <div ref={accountRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                >
                  <span className="size-6 rounded-full bg-[#9BF05A] text-[#0B3C2F] font-black text-[11px] flex items-center justify-center">
                    {patientFirst.charAt(0).toUpperCase()}
                  </span>
                  <span className="hidden sm:inline max-w-[90px] truncate">{patientFirst}</span>
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 top-11 z-50 w-56 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1.5 shadow-2xl">
                    <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {patientName}
                      </p>
                      <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Verified Patient
                      </p>
                    </div>
                    <Link
                      href="/patient-portal"
                      prefetch={false}
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 mt-1"
                    >
                      <LayoutDashboard className="w-3.5 h-3.5" />
                      <span>Patient Dashboard</span>
                    </Link>
                    <Link
                      href="/patient-portal/orders"
                      prefetch={false}
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" />
                      <span>My Orders &amp; Invoices</span>
                    </Link>
                    <Link
                      href="/track-order"
                      onClick={() => setAccountMenuOpen(false)}
                      className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <PackageSearch className="w-3.5 h-3.5" />
                      <span>Order Tracking</span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => void handlePatientSignOut()}
                      className="w-full flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer mt-1 border-t border-slate-100 dark:border-slate-800 pt-2"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <Link
                href="/login?portal=PATIENT"
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-xs sm:text-sm font-bold shadow-xs transition-colors"
              >
                <LogIn className="w-3.5 h-3.5 text-[#9BF05A]" />
                <span>Login</span>
              </Link>
            )}

            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle color mode"
              className="size-9 rounded-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Sun className="w-4 h-4 hidden dark:block" />
              <Moon className="w-4 h-4 block dark:hidden" />
            </button>

            <button
              type="button"
              onClick={() => setMobileOpen((prev) => !prev)}
              aria-label="Toggle menu"
              className="md:hidden size-9 rounded-full border border-slate-200 dark:border-slate-800 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
            >
              {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Secondary Arogga Category/Quick Navigation Strip */}
        <div className="hidden md:block border-t border-slate-100 dark:border-slate-900 bg-slate-50/75 dark:bg-slate-900/50">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-10 flex items-center justify-between text-xs font-semibold">
            <nav className="flex items-center gap-1">
              {navItems.map((item) => {
                const isActive = activePage === item.id;
                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    prefetch={item.prefetch}
                    className={`px-3 py-1 rounded-full transition-colors ${
                      isActive
                        ? 'bg-[#0E483A] text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-[#0E483A] dark:hover:text-emerald-300 hover:bg-white dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
              {tenant.owner_phone && (
                <a href={`tel:${tenant.owner_phone}`} className="inline-flex items-center gap-1 hover:text-[#0E483A]">
                  <Phone className="w-3 h-3 text-emerald-600" />
                  <span>Order Hotline: {tenant.owner_phone}</span>
                </a>
              )}
              {!isPatientSignedIn && (
                <Link href="/register" className="font-bold text-[#0E483A] dark:text-emerald-400 hover:underline">
                  Create Patient Account
                </Link>
              )}
            </div>
          </div>
        </div>

        {/* Mobile Dropdown */}
        {mobileOpen && (
          <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-3 space-y-2">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search medicines..."
                className="w-full h-9 pl-9 pr-16 rounded-full border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs"
              />
              <button
                type="submit"
                className="absolute right-1 top-1/2 -translate-y-1/2 px-3 py-1 rounded-full bg-[#0E483A] text-white text-[11px] font-bold"
              >
                Go
              </button>
            </form>
            {navItems.map((item) => (
              <Link
                key={item.id}
                href={item.href}
                prefetch={item.prefetch}
                onClick={() => setMobileOpen(false)}
                className={`block px-3.5 py-2 rounded-xl text-sm font-semibold ${
                  activePage === item.id
                    ? 'bg-[#0E483A] text-white'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-900'
                }`}
              >
                {item.label}
              </Link>
            ))}
            {!isPatientSignedIn && (
              <Link
                href="/register"
                onClick={() => setMobileOpen(false)}
                className="block px-3.5 py-2 rounded-xl text-sm font-bold text-[#0E483A] dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40"
              >
                Create Patient Account
              </Link>
            )}
          </div>
        )}
      </header>

      {/* Slide-Over Arogga Cart Drawer */}
      {cartOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white dark:bg-slate-950 h-full flex flex-col shadow-2xl border-l border-slate-200 dark:border-slate-800">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="size-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center">
                  <ShoppingCart className="w-4.5 h-4.5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Pharmacy Shopping Cart
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    {totalItems} item{totalItems === 1 ? '' : 's'} at {pharmacyName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                aria-label="Close cart"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {cartItems.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center py-12 space-y-3">
                  <div className="size-14 rounded-2xl bg-slate-100 dark:bg-slate-900 text-slate-400 flex items-center justify-center">
                    <ShoppingBag className="w-7 h-7" />
                  </div>
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    Your cart is empty
                  </p>
                  <p className="text-xs text-slate-500 max-w-xs">
                    Browse medicines or search above to add genuine products to your cart.
                  </p>
                  <Link
                    href="/medicines"
                    onClick={() => setCartOpen(false)}
                    className="px-5 py-2.5 rounded-full bg-[#0E483A] text-white text-xs font-bold"
                  >
                    Browse Medicines
                  </Link>
                </div>
              ) : (
                cartItems.map((item) => (
                  <div
                    key={item.batchId}
                    className="flex items-center gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 p-3"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={item.packshot || getPackshotForKey(item.medicineId || item.batchId)}
                      alt={item.medicineName}
                      className="size-14 rounded-xl bg-white object-contain p-1.5 border border-slate-100 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <Link
                        href={`/medicines/${item.medicineId || item.batchId}`}
                        onClick={() => setCartOpen(false)}
                        className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1 hover:text-[#0E483A]"
                      >
                        {item.medicineName}
                      </Link>
                      {item.strength && (
                        <p className="text-[11px] text-slate-500 truncate">{item.strength}</p>
                      )}
                      <p className="text-xs font-extrabold text-[#0E483A] dark:text-emerald-400 mt-1">
                        {formatCurrency(Number(item.unitPrice || 0) * item.quantity)}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => removeItem(item.batchId)}
                        aria-label="Remove item"
                        className="text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <div className="inline-flex items-center rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-0.5">
                        <button
                          type="button"
                          onClick={() => updateQty(item.batchId, item.quantity - 1)}
                          className="size-6 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span className="w-6 text-center text-xs font-bold tabular-nums">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQty(item.batchId, item.quantity + 1)}
                          className="size-6 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {cartItems.length > 0 && (
              <div className="p-5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 space-y-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-semibold text-slate-600 dark:text-slate-400">
                    Estimated Subtotal
                  </span>
                  <span className="text-lg font-black text-slate-900 dark:text-white">
                    {formatCurrency(subtotal)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleProceedCheckout}
                  className="w-full py-3.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-md transition-colors cursor-pointer"
                >
                  <span>Proceed to Checkout</span>
                  <ArrowRight className="w-4 h-4 text-[#9BF05A]" />
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Floating Bottom-Right Cart Pill (Arogga-style) */}
      {!cartOpen && totalItems > 0 && (
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-3 rounded-2xl bg-[#0E483A] hover:bg-[#0B3C2F] text-white px-4 py-3 shadow-2xl border border-emerald-700/60 transition-transform hover:scale-[1.02] cursor-pointer"
        >
          <div className="size-9 rounded-xl bg-[#9BF05A] text-[#0B3C2F] flex items-center justify-center">
            <ShoppingBag className="w-4.5 h-4.5" />
          </div>
          <div className="text-left">
            <p className="text-[11px] font-bold text-[#9BF05A] leading-tight">
              {totalItems} Item{totalItems === 1 ? '' : 's'}
            </p>
            <p className="text-sm font-black leading-tight">{formatCurrency(subtotal)}</p>
          </div>
        </button>
      )}
    </>
  );
}

interface StorefrontFooterProps {
  tenant: ResolvedTenantWorkspace['tenant'];
  slug: string;
  branches: ResolvedTenantWorkspace['branches'];
  activePaymentMethods?: ResolvedTenantWorkspace['active_payment_methods'];
}

export function StorefrontFooter({
  tenant,
  slug,
  branches,
  activePaymentMethods = [],
}: StorefrontFooterProps) {
  const logoSrc = tenant.logo_url ? resolveMediaUrl(tenant.logo_url) : null;
  const pharmacyName = tenant.pharmacy_name;
  const hostDisplay = getTenantDisplayHost(slug);

  return (
    <footer className="bg-[#0B3C2F] text-emerald-50 border-t border-emerald-900/60 mt-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-12 gap-10">
          {/* Brand Column */}
          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-3">
              <div className="size-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center overflow-hidden shrink-0">
                {logoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={logoSrc} alt={pharmacyName} className="w-full h-full object-cover" />
                ) : (
                  <Pill className="w-5 h-5 text-[#9BF05A]" />
                )}
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-white tracking-tight">{pharmacyName}</h3>
                <p className="text-xs text-[#9BF05A] font-medium flex items-center gap-1">
                  <Globe className="w-3 h-3" /> {hostDisplay}
                </p>
              </div>
            </div>

            <p className="text-sm text-emerald-100/80 leading-relaxed max-w-sm">
              {tenant.tagline ||
                'Licensed digital pharmacy offering genuine batch-verified medicines, pharmacist guidance, and specialist doctor consultations.'}
            </p>

            <div className="flex flex-wrap gap-2 pt-1">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-white/10 text-emerald-50 border border-white/15">
                <ShieldCheck className="w-3.5 h-3.5 text-[#9BF05A]" />
                {tenant.drug_license_no ? `DGDA: ${tenant.drug_license_no}` : 'Verified Pharmacy'}
              </span>
              {tenant.owner_phone && (
                <a
                  href={`tel:${tenant.owner_phone}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full bg-white/10 hover:bg-white/15 text-emerald-50 border border-white/15 transition-colors"
                >
                  <Phone className="w-3.5 h-3.5 text-[#9BF05A]" />
                  <span>{tenant.owner_phone}</span>
                </a>
              )}
            </div>
          </div>

          {/* Explore Links */}
          <div className="lg:col-span-2 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#9BF05A]">Storefront</h4>
            <ul className="space-y-2.5 text-sm text-emerald-100/80">
              <li>
                <Link href="/" className="hover:text-white transition-colors">
                  Pharmacy Home
                </Link>
              </li>
              <li>
                <Link href="/medicines" className="hover:text-white transition-colors">
                  All Medicines Catalog
                </Link>
              </li>
              <li>
                <Link href="/doctors" className="hover:text-white transition-colors">
                  Specialist Doctors
                </Link>
              </li>
              <li>
                <Link href="/track-order" className="hover:text-white transition-colors">
                  Order Tracking
                </Link>
              </li>
              <li>
                <Link href="/#branches" className="hover:text-white transition-colors">
                  Branch Locations
                </Link>
              </li>
            </ul>
          </div>

          {/* Patient Portal Links */}
          <div className="lg:col-span-3 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[#9BF05A]">Patient Care</h4>
            <ul className="space-y-2.5 text-sm text-emerald-100/80">
              <li>
                <Link
                  href="/patient-portal/prescriptions"
                  prefetch={false}
                  className="hover:text-white transition-colors inline-flex items-center gap-1.5"
                >
                  <FileText className="w-3.5 h-3.5 text-[#9BF05A]" />
                  <span>Upload Paper Prescription</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/patient-portal/courses"
                  prefetch={false}
                  className="hover:text-white transition-colors inline-flex items-center gap-1.5"
                >
                  <UserCheck className="w-3.5 h-3.5 text-[#9BF05A]" />
                  <span>Medicine Dose Tracker</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/patient-portal/doctors"
                  prefetch={false}
                  className="hover:text-white transition-colors inline-flex items-center gap-1.5"
                >
                  <Stethoscope className="w-3.5 h-3.5 text-[#9BF05A]" />
                  <span>Book Consultation</span>
                </Link>
              </li>
              <li>
                <Link
                  href="/login?portal=PATIENT"
                  className="hover:text-white transition-colors inline-flex items-center gap-1.5"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#9BF05A]" />
                  <span>Patient Login &amp; Sign Up</span>
                </Link>
              </li>
            </ul>
          </div>

          {/* Branches & Payments */}
          <div className="lg:col-span-3 space-y-4">
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-[#9BF05A]">
                Active Branches ({branches.length})
              </h4>
              <div className="space-y-2">
                {branches.slice(0, 3).map((b) => (
                  <div key={b.id} className="text-xs text-emerald-100/80 bg-white/5 rounded-xl p-2.5 border border-white/10">
                    <p className="font-bold text-white flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-[#9BF05A]" />
                      <span>{b.branch_name}</span>
                    </p>
                    {b.address && <p className="mt-0.5 text-emerald-100/70 line-clamp-1">{b.address}</p>}
                  </div>
                ))}
                {branches.length === 0 && (
                  <p className="text-xs text-emerald-100/60">Central Pharmacy Dispensary</p>
                )}
              </div>
            </div>

            {activePaymentMethods.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#9BF05A] flex items-center gap-1.5">
                  <CreditCard className="w-3.5 h-3.5" /> Accepted Payments
                </h4>
                <div className="flex flex-wrap gap-1.5">
                  {activePaymentMethods.map((m) => (
                    <span
                      key={m.provider}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-white/10 text-white border border-white/15"
                    >
                      {m.display_name || m.provider.toUpperCase()}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-12 pt-6 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-emerald-100/70">
          <p>
            © {new Date().getFullYear()} {pharmacyName}. Licensed pharmacy portal powered by PharmaCloud SaaS.
          </p>
          <div className="flex items-center gap-4">
            <Link href="/medicines" className="hover:text-white transition-colors">
              Catalog
            </Link>
            <Link href="/track-order" className="hover:text-white transition-colors">
              Track Order
            </Link>
            <Link href="/doctors" className="hover:text-white transition-colors">
              Doctors
            </Link>
            <a href={getPlatformUrl('/')} className="hover:text-[#9BF05A] transition-colors font-semibold">
              PharmaCloud Platform →
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}

export function StorefrontLoadingSkeleton() {
  return (
    <div className="min-h-screen bg-white dark:bg-slate-950 animate-pulse">
      <div className="h-[110px] border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950" />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
        <div className="h-[420px] rounded-3xl bg-emerald-950/15 dark:bg-emerald-950/40" />
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-5">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-32 rounded-2xl bg-slate-100 dark:bg-slate-900" />
          ))}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="h-72 rounded-2xl bg-slate-100 dark:bg-slate-900" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function StorefrontNotFound({ slug }: { slug: string }) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-8 text-center shadow-sm space-y-4">
        <div className="size-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-[#0E483A] dark:text-emerald-400 flex items-center justify-center mx-auto">
          <Pill className="w-7 h-7" />
        </div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
          Pharmacy Storefront Not Found
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          No active pharmacy workspace was found for{' '}
          <span className="font-mono font-bold text-slate-900 dark:text-white">{slug}</span>.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-2.5">
          <a
            href={getPlatformUrl('/')}
            className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-full bg-[#0E483A] hover:bg-[#0B3C2F] text-white text-sm font-semibold transition-colors"
          >
            <span>Go to PharmaCloud</span>
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>
      </div>
    </div>
  );
}
