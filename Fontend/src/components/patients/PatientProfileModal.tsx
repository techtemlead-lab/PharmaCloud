'use client';

import {
  AlertCircle,
  CheckCircle2,
  FileCheck2,
  FileText,
  HeartPulse,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  Stethoscope,
  Upload,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  calculateAge,
  detectAllergyConflicts,
  getAdherencePct,
  getInitials,
  hasReportedAllergies,
} from '@/components/patients/patientHelpers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/utils';
import type {
  EPrescription,
  MedicationCourse,
  Patient,
  Prescription,
  RefillReminder,
  SalesOrder,
  TelemedicineAppointment,
} from '@/types/schema';

interface PatientProfileModalProps {
  patient: Patient | null;
  courses: MedicationCourse[];
  orders: SalesOrder[];
  prescriptions: Prescription[];
  ePrescriptions: EPrescription[];
  refills: RefillReminder[];
  appointments: TelemedicineAppointment[];
  onClose: () => void;
  onOpenPos: (patient: Patient) => void;
  onNewCourse: (patientId: string) => void;
  onUploadRx: (patientId: string) => void;
  onRefillCourse: (course: MedicationCourse) => Promise<void>;
}

export function PatientProfileModal({
  patient,
  courses,
  orders,
  prescriptions,
  ePrescriptions,
  refills,
  appointments,
  onClose,
  onOpenPos,
  onNewCourse,
  onUploadRx,
  onRefillCourse,
}: PatientProfileModalProps) {
  const [refillingId, setRefillingId] = useState<string | null>(null);

  useEffect(() => {
    if (!patient) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [patient, onClose]);

  if (!patient) return null;

  const activeCourses = courses.filter((c) => c.status === 'ACTIVE');
  const totalSpend = orders.reduce((sum, o) => sum + Number(o.net_total || 0), 0);
  const latestRxDate = ePrescriptions[0]?.issued_at || prescriptions[0]?.prescription_date || null;
  const pendingRefills = refills.filter(
    (r) => r.reminder_status === 'SCHEDULED' || r.reminder_status === 'SENT'
  );
  const upcomingVisits = appointments.filter(
    (a) =>
      a.booking_status === 'SCHEDULED' ||
      a.booking_status === 'CONFIRMED' ||
      a.booking_status === 'IN_PROGRESS'
  );

  const allergyText = patient.medical_profile?.drug_allergies;
  const hasAllergies = hasReportedAllergies(allergyText);
  const allergyConflicts = detectAllergyConflicts(allergyText, [
    ...courses.map((c) => c.medicine_name),
    patient.medical_profile?.current_medications ?? '',
  ]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Clinical Profile for ${patient.full_name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-4 w-full max-w-3xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 sm:flex-row sm:items-start dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-violet-600 font-display text-sm font-bold text-white shadow-xs">
              {getInitials(patient.full_name)}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {patient.full_name}
                </h2>
                <Badge variant={patient.patient_account ? 'success' : 'outline'}>
                  {patient.patient_account ? 'Portal Connected' : 'Counter Profile'}
                </Badge>
                {patient.blood_group && <Badge variant="danger">{patient.blood_group}</Badge>}
                {patient.gender && <Badge variant="info">{patient.gender}</Badge>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 font-mono text-slate-700 dark:text-slate-200">
                  <Phone className="h-3 w-3 text-purple-500" />
                  {patient.phone}
                </span>
                <span>
                  Age: <strong>{calculateAge(patient.date_of_birth)}</strong>
                  {patient.date_of_birth ? ` (${formatDate(patient.date_of_birth)})` : ''}
                </span>
                <span>Registered {formatDate(patient.registered_at)}</span>
              </div>
              {patient.address && (
                <p className="flex items-center gap-1 text-xs text-slate-500 dark:text-slate-400">
                  <MapPin className="h-3 w-3 shrink-0 text-purple-500" />
                  <span>{patient.address}</span>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            aria-label="Close patient profile"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center self-end rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 sm:self-start dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Action Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-6 py-2.5 dark:border-slate-800 dark:bg-slate-900">
          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
            Quick clinical &amp; billing actions for this patient
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => onOpenPos(patient)}>
              <ShoppingCart className="h-3.5 w-3.5" />
              Open in POS
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onNewCourse(patient.id)}
            >
              <Plus className="h-3.5 w-3.5 text-emerald-600" />
              New Course
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onUploadRx(patient.id)}
            >
              <Upload className="h-3.5 w-3.5 text-purple-600" />
              Upload Rx
            </Button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="max-h-[72vh] space-y-5 overflow-y-auto p-6">
          {/* 4 KPI Stat Tiles */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <ShoppingBag className="h-3 w-3 text-purple-500" />
                Orders
              </p>
              <p className="mt-1 font-display text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {orders.length}
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {formatCurrency(totalSpend)}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <HeartPulse className="h-3 w-3 text-emerald-500" />
                Courses
              </p>
              <p className="mt-1 font-display text-base font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {activeCourses.length} Active
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {courses.length} total logged
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <FileCheck2 className="h-3 w-3 text-blue-500" />
                Prescriptions
              </p>
              <p className="mt-1 font-display text-base font-bold text-slate-900 tabular-nums dark:text-white">
                {prescriptions.length + ePrescriptions.length} Total
              </p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                {latestRxDate ? `Latest ${formatDate(latestRxDate)}` : 'None yet'}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <Stethoscope className="h-3 w-3 text-amber-500" />
                Refills &amp; Visits
              </p>
              <p className="mt-1 font-display text-base font-bold text-amber-600 tabular-nums dark:text-amber-400">
                {pendingRefills.length + upcomingVisits.length} Due
              </p>
              <p className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                {pendingRefills.length} refill · {upcomingVisits.length} visit
              </p>
            </div>
          </div>

          {/* Allergy Conflict Alert */}
          {allergyConflicts.length > 0 && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-rose-300 bg-rose-100/90 p-3.5 text-rose-950 dark:border-rose-800 dark:bg-rose-950/70 dark:text-rose-100">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
              <div className="space-y-0.5 text-xs">
                <p className="font-bold uppercase tracking-wide text-rose-800 dark:text-rose-300">
                  Allergy Conflict Detected
                </p>
                <p className="leading-relaxed">
                  Reported allergy matches active/current regimen:{' '}
                  <span className="font-semibold">{allergyConflicts.join(', ')}</span>. Verify
                  with prescriber before dispensing.
                </p>
              </div>
            </div>
          )}

          {/* Medical Safety Profile */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Medical Safety Profile
            </h3>
            {patient.medical_profile ? (
              <div className="space-y-3">
                <div
                  className={
                    hasAllergies
                      ? 'rounded-2xl border border-rose-200 bg-rose-50/90 p-3.5 dark:border-rose-900/70 dark:bg-rose-950/40'
                      : 'rounded-2xl border border-emerald-200/80 bg-emerald-50/70 p-3.5 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                  }
                >
                  <p
                    className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${
                      hasAllergies
                        ? 'text-rose-700 dark:text-rose-300'
                        : 'text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    {hasAllergies ? (
                      <ShieldAlert className="h-3.5 w-3.5" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Drug Allergies
                  </p>
                  <p
                    className={`mt-1 text-sm leading-relaxed font-semibold ${
                      hasAllergies
                        ? 'text-rose-950 dark:text-rose-100'
                        : 'text-emerald-900 dark:text-emerald-100'
                    }`}
                  >
                    {hasAllergies
                      ? allergyText
                      : 'No known drug allergies reported'}
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-slate-200/75 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Chronic Conditions
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                      {patient.medical_profile.chronic_conditions || '—'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-slate-200/75 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Current Medications
                    </p>
                    <p className="mt-1 text-sm leading-relaxed text-slate-900 dark:text-slate-100">
                      {patient.medical_profile.current_medications || '—'}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-slate-200/75 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <AlertCircle className="h-3.5 w-3.5 text-purple-500" />
                    Emergency &amp; Clinical Notes
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                    {patient.medical_profile.emergency_notes || 'No special emergency notes.'}
                  </p>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-xs text-slate-500 dark:border-slate-800">
                No medical safety profile recorded for this patient yet.
              </div>
            )}
          </div>

          {/* Active & Logged Medication Courses */}
          <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <HeartPulse className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                Medication Courses ({courses.length})
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onNewCourse(patient.id)}
              >
                <Plus className="h-3 w-3" />
                Add Course
              </Button>
            </div>

            {courses.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No medication courses recorded for this patient yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {courses.map((course) => {
                  const fillPct =
                    course.prescribed_days > 0
                      ? Math.min(
                          100,
                          Math.round((course.dispensed_days / course.prescribed_days) * 100)
                        )
                      : 0;
                  const adherencePct = getAdherencePct(course);
                  return (
                    <div
                      key={course.id}
                      className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {course.medicine_name}
                          </span>
                          <Badge variant="outline" className="font-mono">
                            {course.dosage_schedule}
                          </Badge>
                          <Badge
                            variant={
                              course.status === 'COMPLETED'
                                ? 'success'
                                : course.status === 'STOPPED'
                                  ? 'danger'
                                  : 'info'
                            }
                          >
                            {course.status}
                          </Badge>
                          {adherencePct !== null && (
                            <Badge
                              variant={
                                adherencePct >= 80
                                  ? 'success'
                                  : adherencePct >= 50
                                    ? 'warning'
                                    : 'danger'
                              }
                            >
                              {adherencePct}% Adherence
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-2">
                          <Badge variant={course.remaining_days > 0 ? 'warning' : 'success'}>
                            {course.remaining_days}d left
                          </Badge>
                          {course.remaining_days > 0 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={refillingId === course.id}
                              onClick={async () => {
                                setRefillingId(course.id);
                                try {
                                  await onRefillCourse(course);
                                } finally {
                                  setRefillingId(null);
                                }
                              }}
                            >
                              <RefreshCw className="h-3 w-3 text-purple-600" />
                              Refill +{Math.min(10, course.remaining_days)}d
                            </Button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full bg-purple-600 dark:bg-purple-500"
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-medium text-slate-500 tabular-nums dark:text-slate-400">
                          {course.dispensed_days}/{course.prescribed_days}d dispensed ·{' '}
                          {course.taken_count} taken / {course.missed_count} missed
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Digital E-Prescriptions Preview */}
          <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
            <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              <FileText className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" />
              Recent Digital E-Prescriptions ({ePrescriptions.length})
            </h3>
            {ePrescriptions.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No digital E-Prescriptions issued for this patient yet.
              </p>
            ) : (
              <div className="space-y-2">
                {ePrescriptions.slice(0, 3).map((erx) => (
                  <div
                    key={erx.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">
                        {erx.diagnosis}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {erx.doctor_name} · {formatDate(erx.issued_at)} · {erx.items.length} Med
                        {erx.items.length === 1 ? '' : 's'}
                      </p>
                    </div>
                    <Badge
                      variant={
                        erx.fulfillment_status === 'FULFILLED'
                          ? 'success'
                          : erx.fulfillment_status === 'CANCELLED'
                            ? 'danger'
                            : 'warning'
                      }
                    >
                      {erx.fulfillment_status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
