'use client';

import {
  CheckCircle2,
  ExternalLink,
  FileText,
  Printer,
  ShoppingBag,
  Stethoscope,
  Upload,
  Video,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import type { LabReportTarget } from '@/components/patient/LabReportUploadModal';
import { Button } from '@/components/ui/button';
import { resolveMediaUrl } from '@/lib/api';
import { formatDate } from '@/lib/utils';
import type {
  EPrescription,
  Patient,
  TelemedicineAppointment,
} from '@/types/schema';

export interface DoctorSummary {
  id: string;
  full_name: string;
  specialty?: string;
  qualification?: string;
  bio?: string;
}

export function findPrescriptionForAppointment(
  appt: TelemedicineAppointment,
  ePrescriptions: EPrescription[]
): EPrescription | null {
  const direct = ePrescriptions.find((e) => e.appointment === appt.id);
  if (direct) return direct;
  return (
    ePrescriptions.find(
      (e) =>
        !e.appointment &&
        e.doctor_user === appt.doctor_user &&
        e.patient === appt.patient
    ) ?? null
  );
}

function computeAgeLabel(dob: string | null | undefined): string {
  if (!dob) return '';
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return '';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return '';
  return months > 0 ? `${years}y ${months}m` : `${years}y`;
}

function formatGenderLabel(g?: string | null): string {
  if (!g) return '—';
  const upper = g.trim().toUpperCase();
  if (upper === 'MALE') return 'Male';
  if (upper === 'FEMALE') return 'Female';
  if (upper === 'OTHER') return 'Other';
  return g;
}

function resolveDoctorHeaderLines(
  prescription: EPrescription | null,
  appointment: TelemedicineAppointment | null | undefined,
  doctor: DoctorSummary | null | undefined
): string[] {
  const metaLines = prescription?.notepad_meta?.doctor_header_lines?.trim();
  if (metaLines) {
    return metaLines
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }
  if (prescription?.doctor_header_note?.trim()) {
    return prescription.doctor_header_note
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
  }

  const parts = [
    prescription?.doctor_qualification || doctor?.qualification || 'MBBS, BCS',
    prescription?.doctor_specialty ||
      appointment?.doctor_specialty ||
      doctor?.specialty ||
      'General Physician',
    doctor?.bio ? doctor.bio.split('\n')[0].trim() : '',
    prescription?.pharmacy_name || 'PharmaCloud Care Clinic',
  ].filter((line): line is string => Boolean(line && line.trim()));

  return Array.from(new Set(parts));
}

interface PatientPrescriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
  prescription: EPrescription | null;
  appointment?: TelemedicineAppointment | null;
  patient?: Patient | null;
  doctor?: DoctorSummary | null;
  onOrderClick?: () => void;
  onUploadLabReport?: (test: LabReportTarget) => void;
}

export function PatientPrescriptionModal({
  isOpen,
  onClose,
  prescription,
  appointment = null,
  patient = null,
  doctor = null,
  onOrderClick,
  onUploadLabReport,
}: PatientPrescriptionModalProps) {
  const [mounted, setMounted] = useState(false);
  const [viewPageIdx, setViewPageIdx] = useState(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setViewPageIdx(0);
  }, [prescription?.id, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('prescription-modal-open');
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove('prescription-modal-open');
    };
  }, [isOpen, onClose]);

  if (!mounted || !isOpen || (!prescription && !appointment)) return null;

  const meta = prescription?.notepad_meta || {};

  const doctorName =
    meta.doctor_name?.trim() ||
    prescription?.doctor_name ||
    appointment?.doctor_name ||
    doctor?.full_name ||
    'Attending Physician';

  const doctorLines = resolveDoctorHeaderLines(prescription, appointment, doctor);

  const dateText =
    meta.date_text?.trim() ||
    (prescription?.issued_at
      ? formatDate(prescription.issued_at, 'dd MMMM, yyyy')
      : appointment?.scheduled_at
        ? formatDate(appointment.scheduled_at, 'dd MMMM, yyyy')
        : formatDate(new Date().toISOString(), 'dd MMMM, yyyy'));

  const referenceNo =
    meta.reference_no?.trim() ||
    prescription?.reference_code?.trim() ||
    (prescription
      ? prescription.id.replace(/-/g, '').slice(0, 10).toUpperCase()
      : appointment
        ? `APT-${appointment.id.replace(/-/g, '').slice(0, 7).toUpperCase()}`
        : 'ERX-DRAFT');

  const patientName =
    meta.patient_name?.trim() ||
    prescription?.patient_name ||
    appointment?.patient_name ||
    patient?.full_name ||
    'Patient';

  const patientGender = formatGenderLabel(
    meta.patient_gender || prescription?.patient_gender || patient?.gender
  );

  const patientAge =
    meta.patient_age?.trim() ||
    prescription?.patient_age?.trim() ||
    computeAgeLabel(prescription?.patient_dob || patient?.date_of_birth) ||
    '—';

  const patientWeight =
    meta.patient_weight?.trim() || prescription?.patient_weight?.trim() || '—';

  const patientBlood = meta.patient_blood?.trim() || patient?.blood_group || '—';

  const vitalsList = [
    meta.vitals_bp?.trim() ? { label: 'BP', val: meta.vitals_bp.trim() } : null,
    meta.vitals_pulse?.trim() ? { label: 'Pulse', val: meta.vitals_pulse.trim() } : null,
    meta.vitals_temp?.trim() ? { label: 'Temp', val: meta.vitals_temp.trim() } : null,
    meta.vitals_spo2?.trim() ? { label: 'SpO₂', val: meta.vitals_spo2.trim() } : null,
  ].filter((v): v is { label: string; val: string } => Boolean(v));

  const rawComplaints =
    prescription?.chief_complaints?.trim() || appointment?.patient_note?.trim() || '';
  const allComplaints = rawComplaints
    .split(/\r?\n|,/)
    .map((s) => s.trim())
    .filter(Boolean);

  const allTests = prescription?.tests ?? [];

  const allDiagnosisText =
    prescription?.diagnosis?.trim() ||
    (appointment
      ? appointment.booking_status === 'CONFIRMED'
        ? 'Confirmed Telemedicine Consultation'
        : `${appointment.consultation_mode} Consultation`
      : '');

  const allAdviceText =
    prescription?.general_advice?.trim() || appointment?.doctor_note?.trim() || '';

  const allItems = prescription?.items ?? [];

  const savedPages =
    Array.isArray(meta.pages) && meta.pages.length > 0 ? meta.pages : null;
  const isMultiPage = Boolean(savedPages && savedPages.length > 1);
  const safePageIdx = savedPages ? Math.min(viewPageIdx, savedPages.length - 1) : 0;
  const activeSavedPage = isMultiPage && savedPages ? savedPages[safePageIdx] : null;

  const activeVitalsList = activeSavedPage
    ? [
        activeSavedPage.vitals_bp?.trim()
          ? { label: 'BP', val: activeSavedPage.vitals_bp.trim() }
          : null,
        activeSavedPage.vitals_pulse?.trim()
          ? { label: 'Pulse', val: activeSavedPage.vitals_pulse.trim() }
          : null,
        activeSavedPage.vitals_temp?.trim()
          ? { label: 'Temp', val: activeSavedPage.vitals_temp.trim() }
          : null,
        activeSavedPage.vitals_spo2?.trim()
          ? { label: 'SpO₂', val: activeSavedPage.vitals_spo2.trim() }
          : null,
      ].filter((v): v is { label: string; val: string } => Boolean(v))
    : vitalsList;

  const complaints = activeSavedPage
    ? (activeSavedPage.complaints ?? []).map((s) => s.trim()).filter(Boolean)
    : allComplaints;

  const tests = activeSavedPage
    ? (activeSavedPage.investigations ?? []).map((t, idx) => {
        const matched = allTests.find(
          (full) => full.test_name.toLowerCase() === t.test_name.trim().toLowerCase()
        );
        return (
          matched ?? {
            id: `pg-test-${safePageIdx}-${idx}`,
            test_name: t.test_name,
            instructions: t.instructions,
            is_completed: Boolean(t.is_completed),
          }
        );
      })
    : allTests;

  const diagnosisText = activeSavedPage ? activeSavedPage.diagnosis?.trim() || '' : allDiagnosisText;
  const adviceText = activeSavedPage ? activeSavedPage.general_advice?.trim() || '' : allAdviceText;
  const items = activeSavedPage
    ? (activeSavedPage.items ?? []).map((it, idx) => ({
        id: `pg-item-${safePageIdx}-${idx}`,
        medicine: it.medicine,
        medicine_name_text: it.medicine_name_text,
        dosage_schedule: it.dosage_schedule,
        meal_instruction: it.meal_instruction,
        duration_days: Number.parseInt(it.duration_text, 10) || 7,
        total_quantity: it.total_quantity || 1,
      }))
    : allItems;
  const pageMedOffset =
    isMultiPage && savedPages
      ? savedPages
          .slice(0, safePageIdx)
          .reduce((sum, pg) => sum + (pg.items?.length ?? 0), 0)
      : 0;

  const followUpText =
    meta.follow_up_text?.trim() ||
    prescription?.follow_up_note?.trim() ||
    (prescription?.next_visit_date
      ? formatDate(prescription.next_visit_date, 'dd MMM yyyy')
      : 'As advised');

  const footerText =
    meta.footer_text?.trim() ||
    `Powered by ${prescription?.pharmacy_name || 'PharmaCloud SaaS'}`;

  return createPortal(
    <div
      className="patient-prescription-print-root fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6 print:static print:block print:overflow-visible print:bg-white print:p-0 print:backdrop-blur-none"
      role="dialog"
      aria-modal="true"
      aria-label="Digital Prescription Sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-2 w-[95vw] max-w-[1160px] overflow-hidden rounded-3xl border border-slate-200/80 bg-slate-200/80 shadow-2xl dark:border-slate-800 dark:bg-slate-900 print:my-0 print:block print:w-full print:max-w-full print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none">
        {/* Sticky Modal Toolbar (Hidden when printing) */}
        <div className="print:hidden sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-5 py-3 backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
              <FileText className="h-4 w-4" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {prescription ? 'Digital E-Prescription' : 'Confirmed Consultation Prescription'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Ref: <span className="font-mono font-semibold text-indigo-600 dark:text-indigo-400">{referenceNo}</span> · Ready for printing &amp; pharmacy fulfillment
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isMultiPage && savedPages && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/70">
                {savedPages.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setViewPageIdx(idx)}
                    className={`cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      idx === safePageIdx
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300'
                    }`}
                  >
                    Page {idx + 1}
                  </button>
                ))}
              </div>
            )}
            {onOrderClick && prescription && prescription.fulfillment_status !== 'FULFILLED' && (
              <Button
                type="button"
                size="sm"
                onClick={onOrderClick}
                className="bg-purple-600 text-white hover:bg-purple-500"
              >
                <ShoppingBag className="h-3.5 w-3.5" />
                Order Medicines
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => window.print()}
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save PDF {isMultiPage && savedPages ? `(${savedPages.length}p)` : ''}
            </Button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close prescription modal"
              className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Modal Body Wrapper */}
        <div className="p-3 sm:p-6 print:p-0">
          {/* ============================================================
              AUTHENTIC WHITE A4 PAPER PRESCRIPTION SHEET (READ-ONLY)
             ============================================================ */}
          <div
            className={`prescription-pad-sheet mx-auto w-full max-w-[1100px] overflow-hidden rounded-2xl border border-slate-300/90 bg-white text-slate-900 shadow-[0_20px_50px_-16px_rgba(15,23,42,0.22)] print:rounded-none print:border-0 print:shadow-none ${
              isMultiPage ? 'print:hidden' : ''
            }`}
          >
            {/* Double Authentic Clinical Header Rule */}
            <div className="h-2 w-full bg-gradient-to-r from-indigo-900 via-purple-700 to-teal-500" />
            <div className="h-0.5 w-full bg-teal-400/70" />

            <div className="px-6 py-7 sm:px-10 sm:py-8 print:px-0 print:py-2">
              {/* TOP HEADER: Doctor Credentials (Left) + Compact Metadata Box (Right) */}
              <div className="rx-print-header flex flex-col justify-between gap-4 pb-5 sm:flex-row sm:items-start print:flex-row print:items-start">
                <div className="flex flex-1 items-start gap-3">
                  <div className="mt-0.5 hidden h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 ring-1 ring-purple-100 sm:flex print:flex">
                    <Stethoscope className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <h1 className="font-display text-xl font-bold tracking-tight text-slate-950">
                      {doctorName}
                    </h1>
                    <div className="space-y-0.5 text-[12.5px] leading-[1.45] text-slate-600">
                      {doctorLines.map((line, i) => (
                        <p key={`${i}-${line}`}>{line}</p>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-[12.5px] text-slate-700 sm:min-w-[215px]">
                  <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
                    <span className="font-semibold text-slate-500">Date:</span>
                    <span className="text-right font-medium text-slate-900">{dateText}</span>
                    <span className="font-semibold text-slate-500">Ref:</span>
                    <span className="text-right font-mono text-[12px] font-semibold text-indigo-700">
                      {referenceNo}
                    </span>
                  </div>
                </div>
              </div>

              {/* STRUCTURED PATIENT DEMOGRAPHICS STRIP */}
              <div className="rx-print-patient-bar grid grid-cols-2 gap-3 rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-3 sm:grid-cols-12 print:grid-cols-12">
                <div className="rx-print-patient-name col-span-2 sm:col-span-4 print:col-span-4">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    Patient Name
                  </span>
                  <p className="mt-0.5 text-[13.5px] font-semibold text-slate-950">{patientName}</p>
                </div>
                <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    Sex
                  </span>
                  <p className="mt-0.5 text-[13px] font-medium text-slate-800">{patientGender}</p>
                </div>
                <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    Age
                  </span>
                  <p className="mt-0.5 text-[13px] font-medium text-slate-800">{patientAge}</p>
                </div>
                <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    Weight
                  </span>
                  <p className="mt-0.5 text-[13px] font-medium text-slate-800">{patientWeight}</p>
                </div>
                <div className="rx-print-patient-col col-span-2 sm:col-span-2 print:col-span-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                    Blood
                  </span>
                  <p className="mt-0.5 text-[13px] font-semibold text-rose-700">{patientBlood}</p>
                </div>
              </div>

              {/* MAIN TWO-COLUMN CLINICAL BODY */}
              <div className="rx-print-body mt-6 grid gap-7 md:grid-cols-12 print:flex print:flex-row">
                {/* LEFT COLUMN: C/C, O/E Vitals, Investigation, Diagnosis & Advice */}
                <div className="rx-print-left space-y-5 md:col-span-4 md:border-r md:border-slate-300/90 md:pr-6 print:w-[34%] print:shrink-0 print:border-r print:border-slate-300 print:pr-6">
                  {/* Chief Complaints */}
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 font-display text-[13.5px] font-bold text-slate-950">
                      <span className="h-2 w-2 rounded-full bg-purple-500 print:hidden" />
                      C/C (Chief Complaints):
                    </h3>
                    {complaints.length > 0 ? (
                      <ul className="space-y-1.5 text-[12.5px] text-slate-800">
                        {complaints.map((line, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <span className="mt-0.5 text-sm leading-none text-slate-500">•</span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[12px] text-slate-400">No complaints recorded.</p>
                    )}
                  </div>

                  {activeVitalsList.length > 0 && (
                    <>
                      <div className="border-t border-slate-200/80" />
                      <div>
                        <h3 className="mb-2 flex items-center gap-1.5 font-display text-[13.5px] font-bold text-slate-950">
                          <span className="h-2 w-2 rounded-full bg-emerald-500 print:hidden" />
                          O/E (On Examination):
                        </h3>
                        <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                          {activeVitalsList.map((v) => (
                            <div key={v.label} className="rounded bg-slate-50 px-2 py-1">
                              <span className="font-semibold text-slate-500">{v.label}: </span>
                              <span className="font-mono font-semibold text-slate-900">{v.val}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="border-t border-slate-200/80" />

                  {/* Investigation */}
                  <div>
                    <h3 className="mb-2 flex items-center gap-1.5 font-display text-[13.5px] font-bold text-slate-950">
                      <span className="h-2 w-2 rounded-full bg-indigo-500 print:hidden" />
                      Investigation:
                    </h3>
                    {tests.length > 0 ? (
                      <ul className="space-y-1.5 text-[12.5px] text-slate-800">
                        {tests.map((inv) => (
                          <li key={inv.id} className="flex items-start gap-2">
                            <span className="mt-0.5 text-sm leading-none text-slate-500">•</span>
                            <div>
                              <p>{inv.test_name}</p>
                              {inv.instructions && (
                                <p className="text-[11px] text-slate-500">{inv.instructions}</p>
                              )}
                              {inv.result_notes && (
                                <p className="text-[11px] text-slate-600">{inv.result_notes}</p>
                              )}
                              {(inv.report_url || onUploadLabReport) && (
                                <div className="mt-1 flex flex-wrap items-center gap-2 print:hidden">
                                  {inv.report_url && (
                                    <a
                                      href={resolveMediaUrl(inv.report_url)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline"
                                    >
                                      View Report <ExternalLink className="h-3 w-3" />
                                    </a>
                                  )}
                                  {onUploadLabReport && (
                                    <button
                                      type="button"
                                      onClick={() => onUploadLabReport(inv)}
                                      className="inline-flex cursor-pointer items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-indigo-700 hover:bg-indigo-100"
                                    >
                                      <Upload className="h-2.5 w-2.5" />
                                      {inv.report_url ? 'Update Report' : 'Upload Report'}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-[12px] text-slate-400">None advised.</p>
                    )}
                  </div>

                  {/* Diagnosis & Clinical Advice Card */}
                  {(diagnosisText || adviceText) && (
                    <div className="space-y-3 rounded-xl border border-slate-200/70 bg-slate-50/60 p-3 print:border-0 print:bg-transparent print:p-0">
                      {diagnosisText && (
                        <div>
                          <h4 className="flex items-center gap-1.5 font-display text-[12.5px] font-bold text-slate-900">
                            <span className="h-2 w-2 rounded-full bg-teal-500 print:hidden" />
                            Diagnosis:
                          </h4>
                          <p className="mt-1 text-[12.5px] font-medium text-slate-900">
                            {diagnosisText}
                          </p>
                        </div>
                      )}
                      {adviceText && (
                        <div>
                          <h4 className="font-display text-[12.5px] font-bold text-slate-900">
                            Advice:
                          </h4>
                          <p className="mt-1 whitespace-pre-line text-[12px] leading-relaxed text-slate-700">
                            {adviceText}
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* RIGHT COLUMN: Classic Rx Symbol + Numbered Medicines + Follow-Up & Signature */}
                <div className="rx-print-right flex flex-col justify-between space-y-6 md:col-span-8 print:flex-1 print:min-w-0">
                  <div className="space-y-4">
                    {/* Classic Rx Symbol Header */}
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                      <div className="flex items-center gap-3">
                        <svg
                          aria-label="Rx"
                          viewBox="0 0 44 44"
                          fill="none"
                          className="h-9 w-9 text-slate-950"
                        >
                          <path
                            d="M9 32V9h10.2c4.4 0 7.3 2.5 7.3 6.3 0 3.3-2.1 5.6-5.6 6.2L35 37M18.2 21.5L35 37M20.5 37L34.5 22.5"
                            stroke="currentColor"
                            strokeWidth="3"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        {items.length > 0 && (
                          <span className="print:hidden rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            {items.length} item(s)
                          </span>
                        )}
                      </div>
                      {prescription && (
                        <span
                          className={`print:hidden inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            prescription.fulfillment_status === 'FULFILLED'
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-amber-50 text-amber-700 ring-1 ring-amber-200'
                          }`}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          {prescription.fulfillment_status === 'FULFILLED'
                            ? 'Ordered / Fulfilled'
                            : 'Ready to Order'}
                        </span>
                      )}
                    </div>

                    {/* Numbered Medicine Cards or Confirmed Appointment Status */}
                    {items.length > 0 ? (
                      <div className="space-y-2.5">
                        {items.map((item, idx) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-slate-200/75 bg-white px-3.5 py-3 print:rounded-none print:border-0 print:border-b print:border-dashed print:border-slate-200 print:px-0 print:py-2.5"
                          >
                            <div className="flex items-start gap-2.5">
                              <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[12px] font-bold text-slate-800 print:h-auto print:w-5 print:justify-start print:bg-transparent print:text-[14px]">
                                {pageMedOffset + idx + 1}.
                              </span>
                              <div className="min-w-0 flex-1 space-y-2">
                                <p className="text-[14.5px] font-bold text-slate-950">
                                  {item.medicine_name_text}
                                </p>

                                <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-700">
                                  <span className="rounded-md bg-slate-50 px-2.5 py-0.5 font-mono text-[12px] font-semibold text-slate-900 print:bg-transparent print:px-0 print:font-sans print:font-normal">
                                    {item.dosage_schedule || '1+0+1'}
                                  </span>
                                  {item.meal_instruction && (
                                    <span className="min-w-[140px] flex-1 rounded-md bg-slate-50 px-2.5 py-0.5 text-[12.5px] text-slate-700 print:min-w-0 print:bg-transparent print:px-0">
                                      {item.meal_instruction}
                                    </span>
                                  )}
                                  <span className="rounded-md bg-slate-50 px-2.5 py-0.5 text-[12px] font-medium text-slate-800 print:bg-transparent print:px-0">
                                    {item.duration_days} days
                                  </span>
                                  <span className="print:hidden inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                    Qty {item.total_quantity}
                                  </span>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-xl border border-indigo-200/80 bg-indigo-50/50 p-4 text-xs text-indigo-950">
                        <p className="font-display text-sm font-bold text-indigo-900">
                          Consultation Confirmed — Awaiting Medicine Sheet
                        </p>
                        <p className="leading-relaxed text-slate-700">
                          Your doctor has confirmed this consultation
                          {appointment?.scheduled_at
                            ? ` for ${formatDate(appointment.scheduled_at, 'dd MMM yyyy, hh:mm a')}`
                            : ''}
                          . Any prescribed medicines will appear automatically in this prescription sheet as soon as the doctor signs and saves your E-Rx.
                        </p>
                        {appointment?.meeting_room_url && (
                          <a
                            href={appointment.meeting_room_url}
                            target="_blank"
                            rel="noreferrer"
                            className="print:hidden inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 font-semibold text-white hover:bg-purple-500"
                          >
                            <Video className="h-3.5 w-3.5" />
                            Join Google Meet
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Follow-up & Verified Doctor Signature + QR Row */}
                  <div className="rx-print-sign-row flex flex-col justify-between gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-end print:flex-row print:items-end">
                    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3.5 py-2.5 print:border-0 print:bg-transparent print:p-0">
                      <div className="flex items-center gap-2 text-[13.5px]">
                        <span className="font-display font-bold text-slate-950">
                          Follow-up within:
                        </span>
                        <span className="text-[13.5px] font-semibold text-indigo-800 print:text-slate-900">
                          {followUpText}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 self-end">
                      <div className="text-right">
                        <div className="mb-1 ml-auto w-32 border-b border-slate-300" />
                        <p className="font-display text-xs font-bold text-slate-900">
                          {doctorName}
                        </p>
                        <p className="text-[10px] text-slate-500">Verified Digital E-Rx</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-1">
                        <QRCodeSVG value={`ERX:${referenceNo}`} size={44} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* BOTTOM FOOTER BAR */}
            <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50/75 px-6 py-3 text-xs text-slate-600 sm:px-10 print:px-0">
              <span className="font-bold text-slate-900">{footerText}</span>
              <span className="font-medium text-slate-500">
                Page {isMultiPage && savedPages ? `${safePageIdx + 1} of ${savedPages.length}` : '1 of 1'}
              </span>
            </div>
          </div>

          {isMultiPage && savedPages && (
            <div className="hidden print:block">
              {savedPages.map((pg, pageIdx) => {
                const pgComplaints = (pg.complaints ?? []).map((c) => c.trim()).filter(Boolean);
                const pgVitals = [
                  pg.vitals_bp?.trim() ? { label: 'BP', val: pg.vitals_bp.trim() } : null,
                  pg.vitals_pulse?.trim() ? { label: 'Pulse', val: pg.vitals_pulse.trim() } : null,
                  pg.vitals_temp?.trim() ? { label: 'Temp', val: pg.vitals_temp.trim() } : null,
                  pg.vitals_spo2?.trim() ? { label: 'SpO₂', val: pg.vitals_spo2.trim() } : null,
                ].filter((v): v is { label: string; val: string } => Boolean(v));
                const pgTests = (pg.investigations ?? []).filter(
                  (t) => t.test_name.trim().length > 0
                );
                const pgItems = (pg.items ?? []).filter(
                  (m) => m.medicine_name_text.trim().length > 0
                );
                const pgMedStart = savedPages
                  .slice(0, pageIdx)
                  .reduce(
                    (sum, prevPg) =>
                      sum +
                      (prevPg.items ?? []).filter((m) => m.medicine_name_text.trim().length > 0)
                        .length,
                    0
                  );
                const hasLeftContent =
                  pgComplaints.length > 0 ||
                  pgVitals.length > 0 ||
                  Boolean(pg.diagnosis?.trim()) ||
                  pgTests.length > 0 ||
                  Boolean(pg.general_advice?.trim());

                return (
                  <div key={pageIdx} className="rx-print-page bg-white text-slate-900">
                    <div>
                      <div className="h-2 w-full bg-gradient-to-r from-indigo-900 via-purple-700 to-teal-500" />
                      <div className="h-0.5 w-full bg-teal-400/70" />

                      <div className="pt-2.5 pb-2">
                        <div className="rx-print-header pb-4">
                          <div className="flex flex-1 items-start gap-3">
                            <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-50 text-purple-600 ring-1 ring-purple-100">
                              <Stethoscope className="h-5 w-5" />
                            </div>
                            <div className="min-w-0 flex-1 space-y-1">
                              <h1 className="font-display text-xl font-bold tracking-tight text-slate-950">
                                {doctorName}
                              </h1>
                              <div className="space-y-0.5 text-[12.5px] leading-[1.45] text-slate-600">
                                {doctorLines.map((line, i) => (
                                  <p key={`${i}-${line}`}>{line}</p>
                                ))}
                              </div>
                            </div>
                          </div>

                          <div className="w-full shrink-0 rounded-xl border border-slate-200/80 bg-slate-50/80 px-3.5 py-2.5 text-[12.5px] text-slate-700 sm:w-auto sm:min-w-[215px]">
                            <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1">
                              <span className="font-semibold text-slate-500">Date:</span>
                              <span className="text-right font-medium text-slate-900">
                                {dateText}
                              </span>
                              <span className="font-semibold text-slate-500">Ref:</span>
                              <span className="text-right font-mono text-[12px] font-semibold text-indigo-700">
                                {referenceNo}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="rx-print-patient-bar gap-3 rounded-xl border border-slate-200/90 bg-slate-50/80 px-4 py-2.5">
                          <div className="rx-print-patient-name">
                            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              Patient Name
                            </span>
                            <p className="mt-0.5 text-[13.5px] font-semibold text-slate-950">
                              {patientName}
                            </p>
                          </div>
                          <div className="rx-print-patient-col">
                            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              Sex
                            </span>
                            <p className="mt-0.5 text-[13px] font-medium text-slate-800">
                              {patientGender}
                            </p>
                          </div>
                          <div className="rx-print-patient-col">
                            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              Age
                            </span>
                            <p className="mt-0.5 text-[13px] font-medium text-slate-800">
                              {patientAge}
                            </p>
                          </div>
                          <div className="rx-print-patient-col">
                            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              Weight
                            </span>
                            <p className="mt-0.5 text-[13px] font-medium text-slate-800">
                              {patientWeight}
                            </p>
                          </div>
                          <div className="rx-print-patient-col">
                            <span className="block text-[9.5px] font-bold uppercase tracking-wider text-slate-400">
                              Blood
                            </span>
                            <p className="mt-0.5 text-[13px] font-semibold text-rose-700">
                              {patientBlood}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="rx-print-body py-3">
                      <div className="rx-print-left">
                        {pgComplaints.length > 0 && (
                          <div>
                            <h3 className="mb-1.5 font-display text-[13px] font-bold text-slate-950">
                              C/C (Chief Complaints):
                            </h3>
                            <ul className="space-y-1 text-[12.5px] text-slate-800">
                              {pgComplaints.map((line, i) => (
                                <li key={i} className="flex items-start gap-2">
                                  <span className="mt-0.5 text-sm leading-none text-slate-500">
                                    •
                                  </span>
                                  <span>{line}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {pgVitals.length > 0 && (
                          <div className="border-t border-slate-200/80 pt-2">
                            <h3 className="mb-1.5 font-display text-[13px] font-bold text-slate-950">
                              O/E (On Examination):
                            </h3>
                            <div className="grid grid-cols-2 gap-1.5 text-[12px]">
                              {pgVitals.map((v) => (
                                <div key={v.label} className="px-1 py-0.5">
                                  <span className="font-semibold text-slate-500">{v.label}: </span>
                                  <span className="font-mono font-semibold text-slate-900">
                                    {v.val}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {pg.diagnosis?.trim() && (
                          <div className="border-t border-slate-200/80 pt-2">
                            <h4 className="font-display text-[12.5px] font-bold text-slate-900">
                              Diagnosis:
                            </h4>
                            <p className="mt-0.5 text-[12.5px] font-medium text-slate-900">
                              {pg.diagnosis}
                            </p>
                          </div>
                        )}

                        {pgTests.length > 0 && (
                          <div className="border-t border-slate-200/80 pt-2">
                            <h3 className="mb-1.5 font-display text-[13px] font-bold text-slate-950">
                              Investigation:
                            </h3>
                            <ul className="space-y-1 text-[12.5px] text-slate-800">
                              {pgTests.map((inv, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <span className="mt-0.5 text-sm leading-none text-slate-500">
                                    •
                                  </span>
                                  <div>
                                    <p>{inv.test_name}</p>
                                    {inv.instructions && (
                                      <p className="text-[11px] text-slate-500">
                                        {inv.instructions}
                                      </p>
                                    )}
                                  </div>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {pg.general_advice?.trim() && (
                          <div className="border-t border-slate-200/80 pt-2">
                            <h4 className="font-display text-[12.5px] font-bold text-slate-900">
                              Advice:
                            </h4>
                            <p className="mt-0.5 whitespace-pre-line text-[12px] leading-relaxed text-slate-700">
                              {pg.general_advice}
                            </p>
                          </div>
                        )}

                        {!hasLeftContent && pageIdx > 0 && (
                          <p className="text-xs italic text-slate-400">
                            Continuation Sheet — Page {pageIdx + 1}
                          </p>
                        )}
                      </div>

                      <div className="rx-print-right">
                        <div>
                          <div className="border-b border-slate-200 pb-2">
                            <svg
                              aria-label="Rx"
                              viewBox="0 0 44 44"
                              fill="none"
                              className="h-8 w-8 text-slate-950"
                            >
                              <path
                                d="M9 32V9h10.2c4.4 0 7.3 2.5 7.3 6.3 0 3.3-2.1 5.6-5.6 6.2L35 37M18.2 21.5L35 37M20.5 37L34.5 22.5"
                                stroke="currentColor"
                                strokeWidth="3"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </div>

                          {pgItems.length > 0 ? (
                            <div className="divide-y divide-dashed divide-slate-200">
                              {pgItems.map((item, idx) => (
                                <div key={idx} className="py-2.5">
                                  <div className="flex items-start gap-2.5">
                                    <span className="mt-0.5 w-5 shrink-0 text-[14px] font-bold text-slate-900">
                                      {pgMedStart + idx + 1}.
                                    </span>
                                    <div className="min-w-0 flex-1 space-y-1">
                                      <p className="text-[14.5px] font-bold text-slate-950">
                                        {item.medicine_name_text}
                                      </p>
                                      <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-700">
                                        <span>{item.dosage_schedule || '1+0+1'}</span>
                                        {item.meal_instruction?.trim() && (
                                          <>
                                            <span className="text-slate-300">—</span>
                                            <span>{item.meal_instruction}</span>
                                          </>
                                        )}
                                        {item.duration_text?.trim() && (
                                          <>
                                            <span className="text-slate-300">—</span>
                                            <span>{item.duration_text}</span>
                                          </>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="py-3 text-xs italic text-slate-400">
                              Continued clinical instructions — Page {pageIdx + 1}
                            </p>
                          )}
                        </div>

                        <div className="rx-print-sign-row border-t border-slate-200 pt-3">
                          <div className="flex items-center gap-2 text-[13px]">
                            <span className="font-display font-bold text-slate-950">
                              Follow-up within:
                            </span>
                            <span className="font-semibold text-slate-900">{followUpText}</span>
                          </div>

                          <div className="flex items-center gap-3 self-end">
                            <div className="text-right">
                              <div className="mb-1 ml-auto w-32 border-b border-slate-300" />
                              <p className="font-display text-xs font-bold text-slate-900">
                                {doctorName}
                              </p>
                              <p className="text-[10px] text-slate-500">Verified Digital E-Rx</p>
                            </div>
                            <div className="rounded-lg border border-slate-200 bg-white p-1">
                              <QRCodeSVG value={`ERX:${referenceNo}`} size={44} />
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-200/80 bg-slate-50/75 py-2.5 text-xs text-slate-600">
                      <span className="font-bold text-slate-900">{footerText}</span>
                      <span className="font-medium text-slate-500">
                        Page {pageIdx + 1} of {savedPages.length}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
