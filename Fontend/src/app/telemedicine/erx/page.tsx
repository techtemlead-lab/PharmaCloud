'use client';

import {
  ArrowRight,
  FileText,
  FlaskConical,
  Lock,
  Pencil,
  Pill,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { PrescriptionPadModal } from '@/components/telemedicine/PrescriptionPadModal';
import {
  AceternityObsidianBanner,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatDate } from '@/lib/utils';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  useDeleteEPrescriptionMutation,
  useGetAppointmentsQuery,
  useGetEPrescriptionsQuery,
  useGetMedicinesQuery,
  useGetPatientsQuery,
  useGetStockBatchesQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
} from '@/store/api/pharmacyApi';
import { addToCart, setEPrescription, setPatient } from '@/store/slices/posCartSlice';
import type { EPrescription } from '@/types/schema';

type ERxStatusFilter = 'ALL' | 'READY' | 'DISPENSED' | 'LABS';

export default function TelemedicineERxPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { activeTenantId, activeBranchId, activePortal } = useAppSelector(
    (state) => state.workspace
  );
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth, activePortal);

  const [statusFilter, setStatusFilter] = useState<ERxStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isPadModalOpen, setIsPadModalOpen] = useState(false);
  const [editingErx, setEditingErx] = useState<EPrescription | null>(null);

  const { data: tenantErx = [], isLoading } = useGetEPrescriptionsQuery(activeTenantId);
  const { data: tenantAppts = [] } = useGetAppointmentsQuery(activeTenantId);
  const { data: tenantPatients = [] } = useGetPatientsQuery(activeTenantId);
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const { data: tenantMedicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: tenants = [] } = useGetTenantsQuery();
  const { data: stockBatches = [] } = useGetStockBatchesQuery({
    tenantId: activeTenantId,
    branchId: activeBranchId,
  });

  const [deleteEPrescription] = useDeleteEPrescriptionMutation();

  const tenantDoctors = users.filter((u) => u.user_type === 'DOCTOR');
  const fallbackDoctors = tenantDoctors.length > 0 ? tenantDoctors : users;
  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const isTelemedicineLocked =
    auth.isAuthenticated &&
    auth.actorType === 'STAFF' &&
    !auth.planFeatures.includes('telemedicine');

  const readyCount = useMemo(
    () =>
      tenantErx.filter(
        (e) => e.fulfillment_status !== 'FULFILLED' && e.fulfillment_status !== 'CANCELLED'
      ).length,
    [tenantErx]
  );
  const dispensedCount = useMemo(
    () => tenantErx.filter((e) => e.fulfillment_status === 'FULFILLED').length,
    [tenantErx]
  );
  const withLabsCount = useMemo(
    () => tenantErx.filter((e) => (e.tests?.length ?? 0) > 0).length,
    [tenantErx]
  );
  const totalLabTests = useMemo(
    () => tenantErx.reduce((sum, e) => sum + (e.tests?.length ?? 0), 0),
    [tenantErx]
  );

  const filteredErx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantErx.filter((erx) => {
      if (
        statusFilter === 'READY' &&
        (erx.fulfillment_status === 'FULFILLED' || erx.fulfillment_status === 'CANCELLED')
      ) {
        return false;
      }
      if (statusFilter === 'DISPENSED' && erx.fulfillment_status !== 'FULFILLED') {
        return false;
      }
      if (statusFilter === 'LABS' && (erx.tests?.length ?? 0) === 0) {
        return false;
      }
      if (!q) return true;
      return [
        erx.patient_name,
        erx.doctor_name,
        erx.diagnosis,
        erx.chief_complaints,
        erx.reference_code,
        erx.notepad_meta?.reference_no,
        ...erx.items.map((i) => i.medicine_name_text),
        ...(erx.tests ?? []).map((t) => t.test_name),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tenantErx, statusFilter, searchQuery]);

  const handleSendToPos = (erx: EPrescription) => {
    let addedCount = 0;
    dispatch(setPatient(erx.patient));
    dispatch(setEPrescription(erx.id));

    for (const item of erx.items) {
      if (!item.medicine) continue;
      const batch = stockBatches.find(
        (b) => b.medicine === item.medicine && b.available_qty > 0 && !b.is_expired
      );
      if (batch) {
        dispatch(
          addToCart({
            batchId: batch.id,
            medicineName: batch.medicine_name,
            batchNumber: batch.batch_number,
            rackLocation: batch.rack_location ?? 'Unassigned',
            unitPrice: Number(batch.selling_price),
            maxAvailable: batch.available_qty,
            quantity: item.total_quantity,
          })
        );
        addedCount += 1;
      }
    }

    toast.success(
      addedCount > 0
        ? `Loaded ${addedCount} prescribed medicine(s) into POS Cart.`
        : 'Linked E-Prescription to POS. Select batches manually.'
    );
    router.push('/pos');
  };

  const filterPills: { key: ERxStatusFilter; label: string; count: number }[] = [
    { key: 'ALL', label: 'All', count: tenantErx.length },
    { key: 'READY', label: 'Ready for POS', count: readyCount },
    { key: 'DISPENSED', label: 'Dispensed', count: dispensedCount },
    { key: 'LABS', label: 'With Lab Tests', count: withLabsCount },
  ];

  const canSendToPos = role !== 'DOCTOR';

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-16 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        <AceternityObsidianBanner tone="purple">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
                <FileText className="h-3.5 w-3.5 text-purple-300" />
                Digital E-Rx &amp; POS Dispensing
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Issued Digital E-Prescriptions
              </h1>
              <p className="max-w-2xl text-sm text-slate-300">
                Review clinical prescriptions, edit or print sheets on the doctor pad, and send prescribed medicines directly to POS Billing.
              </p>
            </div>

            <div className="flex flex-col gap-3 xl:items-end">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total E-Rx</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-white">
                    {tenantErx.length}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Ready for POS
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                    {readyCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Dispensed</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                    {dispensedCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Lab Tests</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                    {totalLabTests}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href="/telemedicine">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
                  >
                    <Video className="h-3.5 w-3.5 text-indigo-300" />
                    Appointments Queue
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingErx(null);
                    setIsPadModalOpen(true);
                  }}
                  className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
                >
                  <Plus className="h-4 w-4" />
                  Write E-Rx
                </Button>
              </div>
            </div>
          </div>
        </AceternityObsidianBanner>

        {isTelemedicineLocked && (
          <AceternitySpotlightCard className="border-amber-300 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/30">
            <CardContent className="flex flex-col justify-between gap-3 py-4 sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5 text-sm text-amber-950 dark:text-amber-200">
                <Lock className="h-4 w-4 shrink-0 text-amber-600" />
                <span>
                  Telemedicine &amp; E-Rx is gated on your current subscription plan. Upgrade to{' '}
                  <strong>Standard</strong> or <strong>Pro</strong> to unlock live backend access.
                </span>
              </div>
              <Link href="/subscriptions">
                <Button size="sm">Upgrade Plan</Button>
              </Link>
            </CardContent>
          </AceternitySpotlightCard>
        )}

        {/* Search & Status Filter Toolbar */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/60">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient, doctor, diagnosis, ref..."
              className="h-9 pr-8 pl-9 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {filterPills.map((pill) => {
              const active = statusFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setStatusFilter(pill.key)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* E-Prescriptions Grid */}
        {filteredErx.length === 0 ? (
          <AceternitySpotlightCard>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                {tenantErx.length === 0
                  ? 'No digital E-Prescriptions issued yet.'
                  : 'No E-Prescriptions match your current filter or search.'}
              </p>
              <div className="flex flex-wrap gap-2">
                {(searchQuery.trim() || statusFilter !== 'ALL') && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearchQuery('');
                      setStatusFilter('ALL');
                    }}
                  >
                    Reset Filters
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setEditingErx(null);
                    setIsPadModalOpen(true);
                  }}
                  className="bg-purple-600 text-white hover:bg-purple-500"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Write New E-Prescription
                </Button>
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        ) : (
          <div className="grid gap-5 lg:grid-cols-2">
            {filteredErx.map((erx) => {
              const isFulfilled = erx.fulfillment_status === 'FULFILLED';
              const refCode = erx.notepad_meta?.reference_no?.trim() || erx.reference_code?.trim();
              return (
                <AceternitySpotlightCard key={erx.id} className="overflow-hidden">
                  <div
                    className={`h-1 w-full bg-gradient-to-r ${
                      isFulfilled
                        ? 'from-emerald-500 to-teal-400'
                        : 'from-indigo-500 via-purple-500 to-teal-400'
                    }`}
                  />
                  <CardHeader className="border-b border-slate-100 pb-3.5 dark:border-slate-800">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
                          <FileText className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <CardTitle className="text-base">{erx.patient_name}</CardTitle>
                            {refCode && (
                              <span className="rounded-md border border-indigo-200/70 bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                                {refCode}
                              </span>
                            )}
                          </div>
                          <CardDescription className="mt-0.5">
                            {erx.doctor_name} · {formatDate(erx.issued_at)}
                          </CardDescription>
                        </div>
                      </div>
                      <Badge variant={isFulfilled ? 'success' : 'warning'}>
                        {isFulfilled ? 'Dispensed' : 'Ready for POS'}
                      </Badge>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-3.5 pt-4">
                    <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-slate-900 dark:text-slate-100">
                        <span className="font-semibold text-slate-500">Diagnosis:</span>{' '}
                        <strong className="font-semibold">{erx.diagnosis}</strong>
                      </p>
                      {erx.chief_complaints && (
                        <p className="text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-500">Complaints:</span>{' '}
                          {erx.chief_complaints}
                        </p>
                      )}
                      {erx.general_advice && (
                        <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                          <span className="font-semibold text-slate-500">Advice:</span>{' '}
                          {erx.general_advice}
                        </p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        <Pill className="h-3 w-3 text-purple-500" />
                        Prescribed Medicines ({erx.items.length})
                      </p>
                      {erx.items.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-800/30"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-slate-900 dark:text-slate-100">
                              {idx + 1}. {item.medicine_name_text}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-300">
                              <span className="rounded bg-white px-1.5 py-0.5 font-mono font-semibold text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700">
                                {item.dosage_schedule}
                              </span>
                              <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                                {item.duration_days}d
                              </span>
                              {item.meal_instruction && (
                                <span className="rounded bg-white px-1.5 py-0.5 ring-1 ring-slate-200 dark:bg-slate-900 dark:ring-slate-700">
                                  {item.meal_instruction}
                                </span>
                              )}
                            </div>
                          </div>
                          <Badge variant="outline" className="shrink-0 font-mono">
                            Qty {item.total_quantity}
                          </Badge>
                        </div>
                      ))}
                    </div>

                    {erx.tests && erx.tests.length > 0 && (
                      <div className="space-y-1.5 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 text-xs dark:border-indigo-900/50 dark:bg-indigo-950/25">
                        <p className="flex items-center gap-1.5 font-semibold text-indigo-900 dark:text-indigo-200">
                          <FlaskConical className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
                          Prescribed Lab / Diagnostic Tests
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {erx.tests.map((test) => (
                            <span
                              key={test.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200/70 bg-white px-2 py-1 text-[11px] text-slate-800 dark:border-indigo-800 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <strong>{test.test_name}</strong>
                              {test.instructions ? ` — ${test.instructions}` : ''}
                              <Badge
                                variant={test.is_completed ? 'success' : 'warning'}
                                className="text-[9px]"
                              >
                                {test.is_completed ? 'Done' : 'Pending'}
                              </Badge>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <div className="rounded-lg border border-slate-200 bg-white p-1.5 dark:border-slate-700">
                          <QRCodeSVG
                            value={`ERX:${refCode || erx.id}|PATIENT:${erx.patient_name}`}
                            size={44}
                          />
                        </div>
                        <div className="space-y-1">
                          <span className="block font-mono text-[11px] text-slate-400">
                            Verified E-Rx QR
                          </span>
                          <Badge variant="success" className="text-[10px]">
                            Synced to Patient Portal
                          </Badge>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingErx(erx);
                            setIsPadModalOpen(true);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5 text-purple-600" />
                          Edit Pad
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              await deleteEPrescription(erx.id).unwrap();
                              toast.success('E-Prescription deleted.');
                            } catch {
                              toast.error('Failed to delete E-Prescription.');
                            }
                          }}
                          className="border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                        {canSendToPos && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => handleSendToPos(erx)}
                            className="bg-purple-600 text-white hover:bg-purple-500 dark:bg-purple-600 dark:hover:bg-purple-500"
                          >
                            <ShoppingCart className="h-3.5 w-3.5" />
                            Send to POS Cart
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </AceternitySpotlightCard>
              );
            })}
          </div>
        )}
      </div>

      {/* NOTEPAD-STYLE E-PRESCRIPTION MODAL */}
      <PrescriptionPadModal
        open={isPadModalOpen}
        onClose={() => {
          setIsPadModalOpen(false);
          setEditingErx(null);
        }}
        tenantId={activeTenantId}
        pharmacyName={activeTenant?.pharmacy_name || auth.tenant?.pharmacy_name}
        patients={tenantPatients}
        doctors={fallbackDoctors}
        medicines={tenantMedicines}
        appointments={tenantAppts}
        editingErx={editingErx}
        onSaved={() => {
          setEditingErx(null);
          setIsPadModalOpen(false);
        }}
        onDeleted={() => {
          setEditingErx(null);
          setIsPadModalOpen(false);
        }}
      />
    </div>
  );
}
