'use client';

import {
  Calendar,
  Clock,
  FileText,
  HeartPulse,
  MapPin,
  Pencil,
  Phone,
  Pill,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import { useEffect } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/utils';
import type {
  EPrescription,
  MedicationCourse,
  Patient,
  TelemedicineAppointment,
} from '@/types/schema';

interface PatientHistoryModalProps {
  appointment: TelemedicineAppointment | null;
  patient: Patient | null;
  courses: MedicationCourse[];
  prescriptions: EPrescription[];
  onClose: () => void;
  onWriteErx?: () => void;
  onEditErx?: (erx: EPrescription) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function calculateAge(dob: string | null | undefined): string {
  if (!dob) return '—';
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return '—';
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) {
    age -= 1;
  }
  return age >= 0 ? `${age} yrs` : '—';
}

export function PatientHistoryModal({
  appointment,
  patient,
  courses,
  prescriptions,
  onClose,
  onWriteErx,
  onEditErx,
}: PatientHistoryModalProps) {
  useEffect(() => {
    if (!appointment) return;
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
  }, [appointment, onClose]);

  if (!appointment) return null;

  const displayName = patient?.full_name || appointment.patient_name;
  const activeCourses = courses.filter((c) => c.status === 'ACTIVE');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Clinical History for ${displayName}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-4 w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start gap-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-purple-100 font-display text-sm font-bold text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
              {getInitials(displayName)}
            </div>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  {displayName}
                </h2>
                {patient?.blood_group && (
                  <Badge variant="danger">{patient.blood_group}</Badge>
                )}
                {patient?.gender && <Badge variant="info">{patient.gender}</Badge>}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                {patient?.phone && (
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="h-3 w-3 text-purple-500" />
                    {patient.phone}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  <UserRound className="h-3 w-3 text-indigo-500" />
                  Age: {calculateAge(patient?.date_of_birth)}
                  {patient?.date_of_birth ? ` (${formatDate(patient.date_of_birth)})` : ''}
                </span>
                {patient?.address && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-rose-500" />
                    {patient.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close clinical history modal"
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-6 text-xs">
          {/* Visit Context */}
          <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-100">
                <Calendar className="h-3.5 w-3.5 text-purple-500" />
                {formatDate(appointment.scheduled_at, 'dd MMM yyyy, hh:mm a')}
              </span>
              <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                {appointment.consultation_mode} ({appointment.duration_minutes}m)
              </span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">
                {formatCurrency(appointment.consultation_fee)}
              </span>
            </div>
            {appointment.patient_note && (
              <p className="rounded-lg bg-white px-3 py-2 text-slate-700 dark:bg-slate-900 dark:text-slate-200">
                <strong className="text-slate-900 dark:text-white">Patient Reason:</strong>{' '}
                {appointment.patient_note}
              </p>
            )}
            {appointment.doctor_note && (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200">
                <strong>Doctor Note:</strong> {appointment.doctor_note}
              </p>
            )}
          </div>

          {/* Drug Allergies Banner */}
          <div className="rounded-2xl border border-rose-200 bg-rose-50/90 p-3.5 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-100">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              Drug Allergies
            </p>
            <p className="mt-1 text-sm font-semibold">
              {patient?.medical_profile?.drug_allergies || 'None reported'}
            </p>
          </div>

          {/* Medical Background Grid */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Chronic Conditions
              </p>
              <p className="mt-1 text-slate-900 dark:text-slate-100">
                {patient?.medical_profile?.chronic_conditions || '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Current Medications
              </p>
              <p className="mt-1 text-slate-900 dark:text-slate-100">
                {patient?.medical_profile?.current_medications || '—'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200/70 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/30">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Emergency Notes
              </p>
              <p className="mt-1 text-slate-900 dark:text-slate-100">
                {patient?.medical_profile?.emergency_notes || '—'}
              </p>
            </div>
          </div>

          {/* Active Medication Courses */}
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              <HeartPulse className="h-3.5 w-3.5" />
              Active Medication Courses ({activeCourses.length})
            </p>
            {activeCourses.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500 dark:border-slate-800">
                No active medication courses right now.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeCourses.map((course) => (
                  <div
                    key={course.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200/70 bg-emerald-50/40 px-3 py-2 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">
                        {course.medicine_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500 dark:text-slate-300">
                        {course.dosage_schedule}
                      </p>
                    </div>
                    <Badge variant="success" className="shrink-0">
                      {course.remaining_days}d left
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Prior E-Prescriptions */}
          <div className="space-y-2">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-400">
              <Pill className="h-3.5 w-3.5" />
              Prior E-Prescriptions ({prescriptions.length})
            </p>
            {prescriptions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 p-3 text-slate-500 dark:border-slate-800">
                No prior E-Prescriptions recorded for this patient.
              </p>
            ) : (
              <div className="space-y-2">
                {prescriptions.map((erx) => {
                  const refCode =
                    erx.notepad_meta?.reference_no?.trim() ||
                    erx.reference_code?.trim() ||
                    erx.id.slice(0, 8).toUpperCase();
                  return (
                    <div
                      key={erx.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-900/70"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {erx.diagnosis}
                          </span>
                          <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {refCode}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {formatDate(erx.issued_at, 'dd MMM yyyy')} · {erx.doctor_name} ·{' '}
                          {erx.items.length} medicine(s)
                        </p>
                      </div>
                      {onEditErx && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onEditErx(erx)}
                        >
                          <Pencil className="h-3 w-3 text-purple-600" />
                          Edit on Pad
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-6 py-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <Button type="button" size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
          {onWriteErx && (
            <Button
              type="button"
              size="sm"
              onClick={onWriteErx}
              className="bg-purple-600 text-white hover:bg-purple-500"
            >
              <FileText className="h-3.5 w-3.5" />
              Write E-Rx
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
