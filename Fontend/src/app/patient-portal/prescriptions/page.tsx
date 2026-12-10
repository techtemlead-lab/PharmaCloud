'use client';

import {
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileCheck2,
  FileText,
  FlaskConical,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  LabReportUploadModal,
  type LabReportTarget,
} from '@/components/patient/LabReportUploadModal';
import { PatientERxOrderList } from '@/components/patient/PatientERxOrderList';
import {
  findPrescriptionForAppointment,
  PatientPrescriptionModal,
} from '@/components/patient/PatientPrescriptionModal';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { resolveMediaUrl } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import {
  useGetPatientPortalOverviewQuery,
  usePatientUploadPrescriptionMutation,
} from '@/store/api/pharmacyApi';
import type {
  EPrescription,
  EPrescriptionTest,
  TelemedicineAppointment,
} from '@/types/schema';

type WorkspaceTab = 'erx' | 'labs' | 'uploaded';
type LabFilter = 'all' | 'pending' | 'completed';
type PaperFilter = 'all' | 'VERIFIED' | 'PENDING' | 'REJECTED';

function UploadPaperRxModal({
  open,
  patientId,
  onClose,
  onUploaded,
}: {
  open: boolean;
  patientId?: string;
  onClose: () => void;
  onUploaded: () => void;
}) {
  const [uploadRx, { isLoading: isUploading }] = usePatientUploadPrescriptionMutation();
  const [doctorName, setDoctorName] = useState('');
  const [hospital, setHospital] = useState('');
  const [rxDate, setRxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rxFile, setRxFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!rxFile || !rxFile.type.startsWith('image/')) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(rxFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [rxFile]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!patientId || !rxFile) {
      toast.error('Please choose a prescription image or PDF file.');
      return;
    }
    try {
      await uploadRx({
        patient: patientId,
        doctor_name: doctorName.trim(),
        hospital_or_chamber: hospital.trim(),
        prescription_date: rxDate,
        file: rxFile,
      }).unwrap();
      toast.success('Paper prescription uploaded for pharmacist verification.');
      setDoctorName('');
      setHospital('');
      setRxFile(null);
      onUploaded();
      onClose();
    } catch {
      toast.error('Sign in as a Patient account to upload prescriptions.');
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 backdrop-blur-xs sm:p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Upload Paper Prescription"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                    Upload Paper Prescription
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Submit a photo or PDF scan for pharmacist verification
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={onClose}
                aria-label="Close upload prescription modal"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-5">
              {/* Interactive Dropzone + Preview */}
              <div className="space-y-2">
                <Label htmlFor="modal-rx-file">Prescription Photo / PDF *</Label>
                {rxFile ? (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-purple-200 bg-purple-50/50 p-3 dark:border-purple-800 dark:bg-purple-950/30">
                    <div className="flex min-w-0 items-center gap-3">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt="Prescription preview"
                          className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                        />
                      ) : (
                        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-purple-200 bg-white text-purple-700 dark:border-purple-800 dark:bg-slate-900 dark:text-purple-300">
                          <FileText className="h-6 w-6" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900 dark:text-white">
                          {rxFile.name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {(rxFile.size / 1024).toFixed(0)} KB · Ready to upload
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setRxFile(null)}
                      className="h-8 shrink-0 text-xs text-rose-600 hover:bg-rose-50 hover:text-rose-700"
                    >
                      <X className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  </div>
                ) : (
                  <label
                    htmlFor="modal-rx-file"
                    className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-purple-200 bg-purple-50/30 px-4 py-7 text-center transition hover:border-purple-400 hover:bg-purple-50/70 dark:border-purple-800 dark:bg-purple-950/20"
                  >
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-purple-100 text-purple-600 dark:bg-purple-900/60 dark:text-purple-300">
                      <Upload className="h-5 w-5" />
                    </div>
                    <div className="space-y-0.5">
                      <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        Click to choose prescription image or PDF
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Supports JPG, PNG, WEBP, or PDF files
                      </p>
                    </div>
                    <input
                      id="modal-rx-file"
                      type="file"
                      accept="image/*,.pdf"
                      className="sr-only"
                      onChange={(e) => setRxFile(e.target.files?.[0] ?? null)}
                    />
                  </label>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="modal-rx-doc">Doctor Name</Label>
                  <Input
                    id="modal-rx-doc"
                    value={doctorName}
                    onChange={(e) => setDoctorName(e.target.value)}
                    placeholder="e.g. Dr. Shafiqul Alam"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="modal-rx-hosp">Hospital / Chamber</Label>
                  <Input
                    id="modal-rx-hosp"
                    value={hospital}
                    onChange={(e) => setHospital(e.target.value)}
                    placeholder="e.g. Square Hospital"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="modal-rx-dt">Prescription Date</Label>
                <Input
                  id="modal-rx-dt"
                  type="date"
                  value={rxDate}
                  onChange={(e) => setRxDate(e.target.value)}
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={isUploading || !rxFile}
                  className="bg-purple-600 font-semibold text-white hover:bg-purple-500"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {isUploading ? 'Uploading...' : 'Submit Prescription'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function PatientPrescriptionsPage() {
  const { data: overview, isLoading } = useGetPatientPortalOverviewQuery();

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('erx');
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadingLabTest, setUploadingLabTest] = useState<LabReportTarget | null>(null);
  const [modalState, setModalState] = useState<{
    prescription: EPrescription | null;
    appointment: TelemedicineAppointment | null;
  } | null>(null);

  const [labSearch, setLabSearch] = useState('');
  const [labFilter, setLabFilter] = useState<LabFilter>('all');
  const [paperSearch, setPaperSearch] = useState('');
  const [paperFilter, setPaperFilter] = useState<PaperFilter>('all');

  const doctors = overview?.doctors ?? [];
  const appointments = overview?.appointments ?? [];
  const ePrescriptions = overview?.e_prescriptions ?? [];
  const prescriptions = overview?.prescriptions ?? [];

  const allLabEntries = useMemo(() => {
    const list: { test: EPrescriptionTest; erx: EPrescription }[] = [];
    ePrescriptions.forEach((erx) => {
      (erx.tests ?? []).forEach((test) => {
        list.push({ test, erx });
      });
    });
    return list;
  }, [ePrescriptions]);

  const completedLabsCount = useMemo(
    () => allLabEntries.filter((entry) => entry.test.is_completed).length,
    [allLabEntries]
  );
  const pendingLabsCount = allLabEntries.length - completedLabsCount;

  const filteredLabs = useMemo(() => {
    const q = labSearch.trim().toLowerCase();
    return allLabEntries.filter(({ test, erx }) => {
      if (labFilter === 'pending' && test.is_completed) return false;
      if (labFilter === 'completed' && !test.is_completed) return false;
      if (!q) return true;
      return `${test.test_name} ${test.instructions} ${test.result_notes ?? ''} ${erx.diagnosis} ${erx.doctor_name}`
        .toLowerCase()
        .includes(q);
    });
  }, [allLabEntries, labSearch, labFilter]);

  const paperCounts = useMemo(
    () => ({
      VERIFIED: prescriptions.filter((p) => p.verification_status === 'VERIFIED').length,
      PENDING: prescriptions.filter((p) => p.verification_status === 'PENDING').length,
      REJECTED: prescriptions.filter((p) => p.verification_status === 'REJECTED').length,
    }),
    [prescriptions]
  );

  const filteredPaperRx = useMemo(() => {
    const q = paperSearch.trim().toLowerCase();
    return prescriptions.filter((rx) => {
      if (paperFilter !== 'all' && rx.verification_status !== paperFilter) return false;
      if (!q) return true;
      return `${rx.doctor_name} ${rx.hospital_or_chamber} ${rx.pharmacist_notes}`
        .toLowerCase()
        .includes(q);
    });
  }, [prescriptions, paperSearch, paperFilter]);

  if (isLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-14 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  const primaryProfile = overview.profiles[0];
  const pendingErxCount = ePrescriptions.filter(
    (e) => e.fulfillment_status !== 'FULFILLED' && e.fulfillment_status !== 'CANCELLED'
  ).length;

  const confirmedWithoutErx = appointments.filter(
    (appt) =>
      (appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS') &&
      !findPrescriptionForAppointment(appt, ePrescriptions)
  );

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-purple-300" />
              Prescriptions &amp; Diagnostics Hub
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              My E-Prescriptions, Lab Reports &amp; Scans
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              View &amp; print multi-page digital E-Rx sheets, order medicines with adjusted quantities, upload per-test diagnostic lab reports, or submit paper prescriptions.
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Digital E-Rx</p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">
                  {ePrescriptions.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Ready to Order</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {pendingErxCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Lab Tests</p>
                <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                  {allLabEntries.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Paper Rx</p>
                <p className="font-display mt-0.5 text-sm font-bold text-purple-300">
                  {prescriptions.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {ePrescriptions.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setModalState({
                      prescription: ePrescriptions[0],
                      appointment: null,
                    })
                  }
                  className="bg-white font-semibold text-slate-950 hover:bg-slate-100"
                >
                  <Eye className="h-4 w-4" />
                  View Latest Rx
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => setUploadModalOpen(true)}
                className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
              >
                <Upload className="h-4 w-4" />
                Upload Paper Rx
              </Button>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Confirmed Consultations Awaiting E-Rx Notice */}
      {confirmedWithoutErx.length > 0 && (
        <div className="space-y-2 rounded-2xl border border-indigo-200/80 bg-indigo-50/70 p-4 text-xs dark:border-indigo-900/60 dark:bg-indigo-950/30">
          <p className="flex items-center gap-2 font-display text-sm font-bold text-indigo-950 dark:text-indigo-100">
            <CalendarClock className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            Confirmed Consultation{confirmedWithoutErx.length > 1 ? 's' : ''} — Prescription Pending
          </p>
          <div className="space-y-2">
            {confirmedWithoutErx.map((appt) => (
              <div
                key={appt.id}
                className="flex flex-col justify-between gap-2 rounded-xl border border-indigo-100 bg-white/90 px-3.5 py-2.5 sm:flex-row sm:items-center dark:border-indigo-900/50 dark:bg-slate-900/70"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {appt.doctor_name}
                    {appt.doctor_specialty ? ` · ${appt.doctor_specialty}` : ''}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Confirmed for {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')} · Medicines will sync automatically once signed.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    setModalState({
                      prescription: null,
                      appointment: appt,
                    })
                  }
                  className="shrink-0 border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200"
                >
                  <FileText className="h-3.5 w-3.5" />
                  View Consultation Sheet
                </Button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sleek 3-Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <AceternitySegmentedTabs
          layoutId="pt-rx-tab"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'erx', label: `Digital E-Prescriptions (${ePrescriptions.length})` },
            { value: 'labs', label: `Lab Tests & Reports (${allLabEntries.length})` },
            { value: 'uploaded', label: `Uploaded Paper Rx (${prescriptions.length})` },
          ]}
        />
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {activeTab === 'erx'
            ? 'Click any prescription row to view, print, or adjust & order medicines.'
            : activeTab === 'labs'
              ? 'Upload diagnostic results individually for each prescribed investigation.'
              : 'Uploaded clinic scans are verified directly by your pharmacy team.'}
        </p>
      </div>

      {/* TAB 1: DIGITAL E-PRESCRIPTIONS */}
      {activeTab === 'erx' && (
        <PatientERxOrderList
          ePrescriptions={ePrescriptions}
          availableBatches={overview.available_batches ?? []}
          patientId={primaryProfile?.id}
          patient={primaryProfile}
          doctors={doctors}
          storeGateways={overview.store_payment_gateways ?? []}
        />
      )}

      {/* TAB 2: DEDICATED LAB TESTS & REPORTS ROW WORKSPACE */}
      {activeTab === 'labs' && (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/70">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                value={labSearch}
                onChange={(e) => setLabSearch(e.target.value)}
                placeholder="Search lab test, doctor, diagnosis..."
                className="h-9 pr-8 pl-9 text-xs"
              />
              {labSearch && (
                <button
                  type="button"
                  aria-label="Clear lab search"
                  onClick={() => setLabSearch('')}
                  className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'All Tests', count: allLabEntries.length },
                  { key: 'pending', label: 'Pending', count: pendingLabsCount },
                  { key: 'completed', label: 'Completed', count: completedLabsCount },
                ] as const
              ).map((opt) => {
                const active = labFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setLabFilter(opt.key)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`rounded-full px-1.5 font-mono text-[10px] ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {allLabEntries.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300">
                <FlaskConical className="h-6 w-6" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  No diagnostic lab tests prescribed yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  When a doctor adds investigations (such as CBC, Dengue NS1, or Lipid Profile) to your E-Prescription, each test appears here so you can upload and track your reports.
                </p>
              </div>
            </div>
          ) : filteredLabs.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No lab tests match your current search or filter.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setLabSearch('');
                  setLabFilter('all');
                }}
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredLabs.map(({ test, erx }) => (
                <div
                  key={test.id}
                  className="flex overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-xs shadow-2xs transition hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/75"
                >
                  <div
                    className={`w-1.5 shrink-0 ${
                      test.is_completed ? 'bg-emerald-500' : 'bg-indigo-500'
                    }`}
                  />
                  <div className="flex flex-1 flex-col justify-between gap-4 p-4 lg:flex-row lg:items-center">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ring-1 ${
                          test.is_completed
                            ? 'bg-emerald-50 text-emerald-600 ring-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-900'
                            : 'bg-indigo-50 text-indigo-600 ring-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-900'
                        }`}
                      >
                        <FlaskConical className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                            {test.test_name}
                          </h3>
                          <Badge
                            variant={test.is_completed ? 'success' : 'warning'}
                            className="text-[10px]"
                          >
                            {test.is_completed ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Completed
                              </span>
                            ) : (
                              'Pending Report'
                            )}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                          <button
                            type="button"
                            onClick={() => setModalState({ prescription: erx, appointment: null })}
                            className="cursor-pointer font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                          >
                            Rx: {erx.diagnosis}
                          </button>
                          <span>· Dr. {erx.doctor_name}</span>
                          <span>· {formatDate(erx.issued_at, 'dd MMM yyyy')}</span>
                          {test.instructions && (
                            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                              {test.instructions}
                            </span>
                          )}
                        </div>
                        {test.result_notes && (
                          <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11.5px] text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                            <strong className="text-slate-900 dark:text-white">Result Summary:</strong>{' '}
                            {test.result_notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                      {test.report_url && (
                        <a
                          href={resolveMediaUrl(test.report_url)}
                          target="_blank"
                          rel="noreferrer"
                        >
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 border-indigo-200 bg-indigo-50/70 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300"
                          >
                            View Report <ExternalLink className="h-3.5 w-3.5" />
                          </Button>
                        </a>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setUploadingLabTest(test)}
                        className="h-8 bg-indigo-600 text-xs font-semibold text-white hover:bg-indigo-500"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        {test.report_url ? 'Update Report' : 'Upload Report'}
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UPLOADED PAPER PRESCRIPTIONS ROW WORKSPACE */}
      {activeTab === 'uploaded' && (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-2xs sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/70">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                value={paperSearch}
                onChange={(e) => setPaperSearch(e.target.value)}
                placeholder="Search doctor, hospital, notes..."
                className="h-9 pr-8 pl-9 text-xs"
              />
              {paperSearch && (
                <button
                  type="button"
                  aria-label="Clear paper prescription search"
                  onClick={() => setPaperSearch('')}
                  className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'all', label: 'All', count: prescriptions.length },
                  { key: 'VERIFIED', label: 'Verified', count: paperCounts.VERIFIED },
                  { key: 'PENDING', label: 'Pending', count: paperCounts.PENDING },
                  { key: 'REJECTED', label: 'Rejected', count: paperCounts.REJECTED },
                ] as const
              ).map((opt) => {
                const active = paperFilter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setPaperFilter(opt.key)}
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                      active
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span
                      className={`rounded-full px-1.5 font-mono text-[10px] ${
                        active
                          ? 'bg-white/20 text-white'
                          : 'bg-white text-slate-600 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {opt.count}
                    </span>
                  </button>
                );
              })}

              <Button
                type="button"
                size="sm"
                onClick={() => setUploadModalOpen(true)}
                className="ml-1 h-8 bg-purple-600 text-xs font-semibold text-white hover:bg-purple-500"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload New
              </Button>
            </div>
          </div>

          {prescriptions.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-white/70 px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/40">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
                <Upload className="h-6 w-6" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  No uploaded paper prescriptions yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Have a handwritten clinic prescription? Upload a photo or PDF file here so our pharmacists can verify it for quick medicine dispensing.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={() => setUploadModalOpen(true)}
                className="bg-purple-600 text-white hover:bg-purple-500"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Paper Prescription
              </Button>
            </div>
          ) : filteredPaperRx.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No uploaded prescriptions match your filter.
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setPaperSearch('');
                  setPaperFilter('all');
                }}
              >
                Reset Filters
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredPaperRx.map((rx) => {
                const statusMeta =
                  rx.verification_status === 'VERIFIED'
                    ? {
                        label: 'Verified by Pharmacist',
                        variant: 'success' as const,
                        stripe: 'bg-emerald-500',
                      }
                    : rx.verification_status === 'REJECTED'
                      ? {
                          label: 'Rejected',
                          variant: 'danger' as const,
                          stripe: 'bg-rose-500',
                        }
                      : {
                          label: 'Pending Review',
                          variant: 'warning' as const,
                          stripe: 'bg-amber-400',
                        };

                const resolvedFileUrl = rx.file_url ? resolveMediaUrl(rx.file_url) : '';
                const isPdf = resolvedFileUrl.toLowerCase().endsWith('.pdf');

                return (
                  <div
                    key={rx.id}
                    className="flex overflow-hidden rounded-2xl border border-slate-200/90 bg-white text-xs shadow-2xs transition hover:border-purple-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/75"
                  >
                    <div className={`w-1.5 shrink-0 ${statusMeta.stripe}`} />

                    <div className="flex flex-1 flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
                      <div className="flex min-w-0 items-start gap-3.5">
                        {resolvedFileUrl ? (
                          <a
                            href={resolvedFileUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 transition hover:border-purple-400 dark:border-slate-700 dark:bg-slate-800"
                          >
                            {isPdf ? (
                              <span className="flex flex-col items-center gap-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                                <FileText className="h-5 w-5" />
                                PDF
                              </span>
                            ) : (
                              <img
                                src={resolvedFileUrl}
                                alt={rx.doctor_name || 'Uploaded prescription'}
                                className="h-full w-full object-cover"
                              />
                            )}
                          </a>
                        ) : (
                          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300">
                            <FileCheck2 className="h-6 w-6" />
                          </div>
                        )}

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                              {rx.doctor_name || 'Uploaded Prescription'}
                            </h3>
                            <Badge variant={statusMeta.variant} className="text-[10px]">
                              {statusMeta.label}
                            </Badge>
                          </div>
                          <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
                            {rx.hospital_or_chamber || 'Clinic / Chamber'} ·{' '}
                            {formatDate(rx.prescription_date, 'dd MMM yyyy')}
                          </p>
                          {rx.pharmacist_notes && (
                            <p className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
                              <strong>Pharmacist Note:</strong> {rx.pharmacist_notes}
                            </p>
                          )}
                        </div>
                      </div>

                      {resolvedFileUrl && (
                        <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                          <a href={resolvedFileUrl} target="_blank" rel="noreferrer">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 border-purple-200 bg-purple-50/70 text-xs font-semibold text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-300"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              View Scan
                            </Button>
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <PatientPrescriptionModal
        isOpen={Boolean(modalState)}
        onClose={() => setModalState(null)}
        prescription={modalState?.prescription ?? null}
        appointment={modalState?.appointment ?? null}
        patient={primaryProfile}
        doctor={
          doctors.find(
            (d) =>
              d.id ===
              (modalState?.prescription?.doctor_user || modalState?.appointment?.doctor_user)
          ) ?? null
        }
        onUploadLabReport={(test) => setUploadingLabTest(test)}
      />

      <UploadPaperRxModal
        open={uploadModalOpen}
        patientId={primaryProfile?.id}
        onClose={() => setUploadModalOpen(false)}
        onUploaded={() => setActiveTab('uploaded')}
      />

      <LabReportUploadModal
        test={uploadingLabTest}
        onClose={() => setUploadingLabTest(null)}
      />
    </div>
  );
}
