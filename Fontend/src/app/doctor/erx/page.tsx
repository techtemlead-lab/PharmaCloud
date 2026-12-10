'use client';

import {
  ExternalLink,
  Eye,
  FileText,
  FlaskConical,
  Pencil,
  Pill,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  LabReportUploadModal,
  type LabReportTarget,
} from '@/components/patient/LabReportUploadModal';
import { PatientPrescriptionModal } from '@/components/patient/PatientPrescriptionModal';
import { PrescriptionPadModal } from '@/components/telemedicine/PrescriptionPadModal';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { resolveMediaUrl } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useDeleteEPrescriptionMutation,
  useGetAppointmentsQuery,
  useGetEPrescriptionsQuery,
  useGetMedicinesQuery,
  useGetPatientsQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
} from '@/store/api/pharmacyApi';
import type { EPrescription } from '@/types/schema';

export default function DoctorERxDirectoryPage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);

  const { data: ePrescriptions = [], isLoading } = useGetEPrescriptionsQuery(activeTenantId);
  const { data: patients = [] } = useGetPatientsQuery(activeTenantId);
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const { data: medicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: appointments = [] } = useGetAppointmentsQuery(activeTenantId);
  const { data: tenants = [] } = useGetTenantsQuery();
  const [deleteEPrescription] = useDeleteEPrescriptionMutation();

  const [activeTab, setActiveTab] = useState<'erx' | 'labs'>('erx');
  const [isPadModalOpen, setIsPadModalOpen] = useState(false);
  const [editingErx, setEditingErx] = useState<EPrescription | null>(null);
  const [viewingErx, setViewingErx] = useState<EPrescription | null>(null);
  const [uploadingLabTest, setUploadingLabTest] = useState<LabReportTarget | null>(null);
  const [erxStatusFilter, setErxStatusFilter] = useState<'ALL' | 'PENDING' | 'FULFILLED'>('ALL');
  const [labFilter, setLabFilter] = useState<'ALL' | 'PENDING' | 'DONE'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const doctors = useMemo(() => {
    const docs = users.filter((u) => u.user_type === 'DOCTOR');
    return docs.length > 0 ? docs : users;
  }, [users]);

  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];
  const currentDoctorId =
    auth.user && typeof auth.user.id === 'string' && doctors.some((d) => d.id === auth.user?.id)
      ? String(auth.user.id)
      : doctors[0]?.id;

  const fulfilledCount = ePrescriptions.filter((e) => e.fulfillment_status === 'FULFILLED').length;
  const pendingCount = ePrescriptions.filter((e) => e.fulfillment_status !== 'FULFILLED').length;

  const allLabOrders = useMemo(
    () =>
      ePrescriptions.flatMap((erx) =>
        (erx.tests ?? []).map((test) => ({
          ...test,
          erxId: erx.id,
          patientName: erx.patient_name,
          diagnosis: erx.diagnosis,
          issuedAt: erx.issued_at,
        }))
      ),
    [ePrescriptions]
  );

  const filteredErx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ePrescriptions.filter((e) => {
      if (erxStatusFilter === 'FULFILLED' && e.fulfillment_status !== 'FULFILLED') return false;
      if (
        erxStatusFilter === 'PENDING' &&
        (e.fulfillment_status === 'FULFILLED' || e.fulfillment_status === 'CANCELLED')
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.patient_name.toLowerCase().includes(q) ||
        e.diagnosis.toLowerCase().includes(q) ||
        (e.reference_code ?? '').toLowerCase().includes(q) ||
        (e.notepad_meta?.reference_no ?? '').toLowerCase().includes(q) ||
        e.items.some((i) => i.medicine_name_text.toLowerCase().includes(q))
      );
    });
  }, [ePrescriptions, erxStatusFilter, searchQuery]);

  const filteredLabs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allLabOrders.filter((lab) => {
      if (labFilter === 'PENDING' && lab.is_completed) return false;
      if (labFilter === 'DONE' && !lab.is_completed) return false;
      if (!q) return true;
      return (
        lab.test_name.toLowerCase().includes(q) ||
        lab.patientName.toLowerCase().includes(q) ||
        lab.diagnosis.toLowerCase().includes(q)
      );
    });
  }, [allLabOrders, labFilter, searchQuery]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="print:hidden space-y-6">
        <AceternityObsidianBanner tone="purple">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
                <FileText className="h-3.5 w-3.5 text-purple-300" />
                Clinical Prescription Notepad &amp; Diagnostics
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Prescription Notepad &amp; E-Rx Manager
              </h1>
              <p className="max-w-2xl text-sm text-slate-300">
                Write, update, print, or delete clinical prescriptions directly on a clean notepad sheet synced to patient dose trackers and pharmacy dispensing.
              </p>
            </div>

            <div className="flex flex-col gap-3 xl:items-end">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total E-Rx</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-white">
                    {ePrescriptions.length}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Fulfilled</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                    {fulfilledCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                    {pendingCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Lab Orders</p>
                  <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                    {allLabOrders.length}
                  </p>
                </div>
              </div>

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
                Write New Prescription
              </Button>
            </div>
          </div>
        </AceternityObsidianBanner>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <AceternitySegmentedTabs
            layoutId="doc-erx-workspace-tab"
            value={activeTab}
            onChange={setActiveTab}
            options={[
              { value: 'erx', label: `Issued E-Rx (${ePrescriptions.length})` },
              { value: 'labs', label: `Diagnostic Lab Orders (${allLabOrders.length})` },
            ]}
          />

          <div className="flex flex-wrap items-center gap-2.5">
            {activeTab === 'erx' ? (
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'ALL' as const, label: `All (${ePrescriptions.length})` },
                  { key: 'PENDING' as const, label: `Ready for POS (${pendingCount})` },
                  { key: 'FULFILLED' as const, label: `Fulfilled (${fulfilledCount})` },
                ].map((pill) => (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setErxStatusFilter(pill.key)}
                    className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      erxStatusFilter === pill.key
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>
            ) : (
              <AceternitySegmentedTabs
                layoutId="doc-lab-status-tab"
                value={labFilter}
                onChange={setLabFilter}
                options={[
                  { value: 'ALL', label: 'All' },
                  { value: 'PENDING', label: 'Pending' },
                  { value: 'DONE', label: 'Done' },
                ]}
              />
            )}
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patient, diagnosis, ref..."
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
          </div>
        </div>

      {activeTab === 'erx' ? (
        filteredErx.length === 0 ? (
          <AceternitySpotlightCard>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No digital E-Prescriptions match your current filter or search.
              </p>
              <div className="flex flex-wrap gap-2">
                {(searchQuery || erxStatusFilter !== 'ALL') && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSearchQuery('');
                      setErxStatusFilter('ALL');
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
                  Write New Prescription
                </Button>
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        ) : (
          <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
            {/* Desktop Column Header Row */}
            <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
              <div className="col-span-2">Ref &amp; Date</div>
              <div className="col-span-2">Patient &amp; Doctor</div>
              <div className="col-span-2">Diagnosis</div>
              <div className="col-span-2">Medicines &amp; Labs</div>
              <div className="col-span-1">Status</div>
              <div className="col-span-3 text-right">Actions</div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredErx.map((erx) => {
                const isFulfilled = erx.fulfillment_status === 'FULFILLED';
                const refCode =
                  erx.notepad_meta?.reference_no?.trim() ||
                  erx.reference_code?.trim() ||
                  erx.id.slice(0, 8).toUpperCase();
                const firstMedName = erx.items[0]?.medicine_name_text ?? '';

                return (
                  <div
                    key={erx.id}
                    className={`border-l-4 transition-colors ${
                      isFulfilled ? 'border-l-emerald-500' : 'border-l-indigo-500'
                    } hover:bg-slate-50/70 dark:hover:bg-slate-800/20`}
                  >
                    {/* Main Horizontal Row */}
                    <div
                      onClick={() => setViewingErx(erx)}
                      className="grid cursor-pointer grid-cols-1 items-center gap-3 px-4 py-3 text-xs lg:grid-cols-12"
                    >
                      {/* Ref & Date */}
                      <div className="flex flex-wrap items-center gap-2 lg:col-span-2 lg:flex-col lg:items-start lg:gap-1">
                        <span className="rounded-md border border-indigo-200/70 bg-indigo-50 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                          {refCode}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDate(erx.issued_at, 'dd MMM yyyy')}
                        </span>
                      </div>

                      {/* Patient & Doctor */}
                      <div className="min-w-0 lg:col-span-2">
                        <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                          {erx.patient_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {erx.doctor_name}
                        </p>
                      </div>

                      {/* Diagnosis */}
                      <div className="min-w-0 lg:col-span-2">
                        <p className="truncate font-semibold text-slate-800 dark:text-slate-100">
                          {erx.diagnosis}
                        </p>
                        {erx.chief_complaints && (
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {erx.chief_complaints}
                          </p>
                        )}
                      </div>

                      {/* Medicines & Labs */}
                      <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-purple-50 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700 dark:bg-purple-950/50 dark:text-purple-300">
                          <Pill className="h-3 w-3" />
                          {erx.items.length} Med{erx.items.length === 1 ? '' : 's'}
                        </span>
                        {erx.tests && erx.tests.length > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
                            <FlaskConical className="h-3 w-3" />
                            {erx.tests.length} Lab{erx.tests.length === 1 ? '' : 's'}
                          </span>
                        )}
                        {firstMedName && (
                          <span className="max-w-[140px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {firstMedName}
                          </span>
                        )}
                      </div>

                      {/* Status */}
                      <div className="lg:col-span-1">
                        <Badge variant={isFulfilled ? 'success' : 'warning'}>
                          {isFulfilled ? 'Fulfilled' : 'Pending'}
                        </Badge>
                      </div>

                      {/* Actions */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-3 lg:flex-nowrap lg:justify-end"
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setViewingErx(erx)}
                          className="border-indigo-200 bg-indigo-50/70 px-2.5 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setEditingErx(erx);
                            setIsPadModalOpen(true);
                          }}
                          className="px-2.5"
                        >
                          <Pencil className="h-3.5 w-3.5 text-purple-600" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Delete prescription ${refCode}`}
                          onClick={async () => {
                            try {
                              await deleteEPrescription(erx.id).unwrap();
                              toast.success('E-Prescription deleted.');
                            } catch {
                              toast.error('Failed to delete E-Prescription.');
                            }
                          }}
                          className="border-rose-200 px-2 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : filteredLabs.length === 0 ? (
        <AceternitySpotlightCard>
          <CardContent className="py-12 text-center text-xs text-slate-500">
            No diagnostic lab orders match this filter.
          </CardContent>
        </AceternitySpotlightCard>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filteredLabs.map((lab) => (
            <AceternitySpotlightCard key={lab.id}>
              <CardContent className="flex items-start justify-between gap-3 pt-5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <FlaskConical className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                    <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {lab.test_name}
                    </p>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    Patient: <strong>{lab.patientName}</strong> · Diagnosis: {lab.diagnosis}
                  </p>
                  {lab.instructions && (
                    <p className="text-slate-500 dark:text-slate-400">
                      Instructions: {lab.instructions}
                    </p>
                  )}
                  {lab.result_notes && (
                    <p className="text-slate-700 dark:text-slate-200">
                      Notes: {lab.result_notes}
                    </p>
                  )}
                  <p className="text-[11px] text-slate-400">Ordered {formatDate(lab.issuedAt)}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {lab.report_url && (
                      <a
                        href={resolveMediaUrl(lab.report_url)}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]">
                          <ExternalLink className="h-3 w-3" />
                          View Report
                        </Button>
                      </a>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setUploadingLabTest(lab)}
                      className="h-7 px-2 text-[11px]"
                    >
                      <Upload className="h-3 w-3 text-indigo-600" />
                      {lab.report_url ? 'Update Report' : 'Upload Report'}
                    </Button>
                  </div>
                </div>
                <Badge variant={lab.is_completed ? 'success' : 'warning'}>
                  {lab.is_completed ? 'Done' : 'Pending'}
                </Badge>
              </CardContent>
            </AceternitySpotlightCard>
          ))}
        </div>
      )}
      </div>

      <PrescriptionPadModal
        open={isPadModalOpen}
        onClose={() => {
          setIsPadModalOpen(false);
          setEditingErx(null);
        }}
        tenantId={activeTenantId}
        pharmacyName={activeTenant?.pharmacy_name || auth.tenant?.pharmacy_name}
        patients={patients}
        doctors={doctors}
        medicines={medicines}
        appointments={appointments}
        initialDoctorId={currentDoctorId}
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

      <PatientPrescriptionModal
        isOpen={Boolean(viewingErx)}
        onClose={() => setViewingErx(null)}
        prescription={viewingErx}
        patient={
          viewingErx ? patients.find((p) => p.id === viewingErx.patient) ?? null : null
        }
        doctor={
          viewingErx ? doctors.find((d) => d.id === viewingErx.doctor_user) ?? null : null
        }
        onUploadLabReport={(test) => setUploadingLabTest(test)}
      />

      <LabReportUploadModal
        test={uploadingLabTest}
        onClose={() => setUploadingLabTest(null)}
      />
    </div>
  );
}
