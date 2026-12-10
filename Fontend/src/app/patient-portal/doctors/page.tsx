'use client';

import { CalendarClock, ExternalLink, FileText, Stethoscope, Video } from 'lucide-react';
import { useState } from 'react';

import { DoctorDirectoryBooking } from '@/components/patient/DoctorDirectoryBooking';
import {
  findPrescriptionForAppointment,
  PatientPrescriptionModal,
} from '@/components/patient/PatientPrescriptionModal';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useGetPatientPortalOverviewQuery } from '@/store/api/pharmacyApi';
import type { EPrescription, TelemedicineAppointment } from '@/types/schema';

export default function PatientDoctorsPage() {
  const { data: overview, isLoading } = useGetPatientPortalOverviewQuery();
  const [activeTab, setActiveTab] = useState<'directory' | 'appointments'>('directory');
  const [apptFilter, setApptFilter] = useState<'ALL' | 'CONFIRMED' | 'PENDING' | 'COMPLETED'>('ALL');
  const [modalState, setModalState] = useState<{
    prescription: EPrescription | null;
    appointment: TelemedicineAppointment | null;
  } | null>(null);

  if (isLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  const primaryProfile = overview.profiles[0];
  const doctors = overview.doctors ?? [];
  const appointments = overview.appointments ?? [];
  const ePrescriptions = overview.e_prescriptions ?? [];
  const pendingCount = appointments.filter(
    (a) => a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED'
  ).length;
  const confirmedCount = appointments.filter(
    (a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS'
  ).length;
  const completedCount = appointments.filter((a) => a.booking_status === 'COMPLETED').length;
  const filteredAppointments = appointments.filter((appt) => {
    if (apptFilter === 'CONFIRMED') {
      return appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS';
    }
    if (apptFilter === 'PENDING') {
      return appt.booking_status === 'PENDING' || appt.booking_status === 'SCHEDULED';
    }
    if (apptFilter === 'COMPLETED') return appt.booking_status === 'COMPLETED';
    return true;
  });

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="indigo">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
              <Stethoscope className="h-3.5 w-3.5 text-indigo-300" />
              Telemedicine &amp; Specialists
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Doctors &amp; My Consultations
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Browse verified specialist doctors, check free 30-minute calendar slots, and join confirmed Google Meet consultations.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Specialists</p>
              <p className="font-display mt-0.5 text-sm font-bold text-white">{doctors.length}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending</p>
              <p className="font-display mt-0.5 text-sm font-bold text-amber-300">{pendingCount}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Confirmed</p>
              <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                {confirmedCount}
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Completed</p>
              <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                {completedCount}
              </p>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <AceternitySegmentedTabs
          layoutId="pt-doctors-tab"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'directory', label: `Specialist Doctors (${doctors.length})` },
            { value: 'appointments', label: `My Appointments (${appointments.length})` },
          ]}
        />
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {activeTab === 'directory'
            ? 'Open any doctor card to view full bio, fee, and live free calendar slots.'
            : 'Pending bookings await doctor confirmation & a Google Meet link.'}
        </p>
      </div>

      {activeTab === 'directory' ? (
        <DoctorDirectoryBooking
          doctors={doctors}
          patientId={primaryProfile?.id}
          storeGateways={overview.store_payment_gateways ?? []}
          onBooked={() => setActiveTab('appointments')}
        />
      ) : (
        <div className="space-y-4">
          {appointments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL' as const, label: `All (${appointments.length})` },
                { key: 'CONFIRMED' as const, label: `Confirmed (${confirmedCount})` },
                { key: 'PENDING' as const, label: `Pending (${pendingCount})` },
                { key: 'COMPLETED' as const, label: `Completed (${completedCount})` },
              ].map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setApptFilter(opt.key)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    apptFilter === opt.key
                      ? 'bg-indigo-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {appointments.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                <p>No consultations booked yet. Switch to Specialist Doctors to reserve a free time slot.</p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setActiveTab('directory')}
                  className="bg-indigo-600 text-white hover:bg-indigo-500"
                >
                  <Stethoscope className="h-3.5 w-3.5" />
                  Browse Specialist Doctors
                </Button>
              </CardContent>
            </AceternitySpotlightCard>
          ) : filteredAppointments.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="flex flex-col items-center gap-2 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                <p>No {apptFilter.toLowerCase()} appointments found.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setApptFilter('ALL')}
                >
                  Show All Appointments
                </Button>
              </CardContent>
            </AceternitySpotlightCard>
          ) : (
            <div className="grid items-start gap-4 md:grid-cols-2">
              {filteredAppointments.map((appt) => {
                const isConfirmed =
                  appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS';
                const isPending =
                  appt.booking_status === 'PENDING' || appt.booking_status === 'SCHEDULED';
                const linkedErx = findPrescriptionForAppointment(appt, ePrescriptions);
                const canViewPrescription =
                  Boolean(linkedErx) || isConfirmed || appt.booking_status === 'COMPLETED';
                return (
                  <AceternitySpotlightCard key={appt.id}>
                    <CardContent className="space-y-3 pt-5 text-xs">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-base font-bold text-slate-900 dark:text-white">
                            {appt.doctor_name}
                          </p>
                          {appt.doctor_specialty && (
                            <p className="text-xs font-medium text-purple-600 dark:text-purple-400">
                              {appt.doctor_specialty}
                            </p>
                          )}
                        </div>
                        <Badge
                          variant={
                            isConfirmed
                              ? 'success'
                              : isPending
                                ? 'warning'
                                : appt.booking_status === 'COMPLETED'
                                  ? 'info'
                                  : 'danger'
                          }
                        >
                          {isPending ? 'Pending Confirmation' : appt.booking_status}
                        </Badge>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50/80 px-3 py-2 dark:bg-slate-800/40">
                        <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                          <CalendarClock className="h-3.5 w-3.5 text-indigo-500" />
                          {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {appt.consultation_mode} ({appt.duration_minutes}m)
                        </span>
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {formatCurrency(appt.consultation_fee)}
                        </span>
                        <Badge variant={appt.payment_status === 'PAID' ? 'success' : 'warning'}>
                          {appt.payment_status === 'PAID'
                            ? `Paid (${appt.payment_gateway || 'Online'})`
                            : 'Unpaid'}
                        </Badge>
                      </div>

                      {appt.patient_note && (
                        <p className="rounded-lg bg-slate-50 px-3 py-2 text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
                          <strong className="text-slate-800 dark:text-slate-100">Your Note:</strong>{' '}
                          {appt.patient_note}
                        </p>
                      )}

                      {isPending && (
                        <p className="rounded-lg border border-amber-200/80 bg-amber-50 px-3 py-2 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                          Waiting for doctor to confirm slot timing and attach your Google Meet link.
                        </p>
                      )}

                      {appt.doctor_note && (
                        <div className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                          <strong>Doctor&apos;s Note:</strong> {appt.doctor_note}
                        </div>
                      )}

                      {(isConfirmed && appt.meeting_room_url) || canViewPrescription ? (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {isConfirmed && appt.meeting_room_url && (
                            <a
                              href={appt.meeting_room_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3.5 py-2 font-semibold text-white shadow-xs transition-colors hover:bg-purple-500"
                            >
                              <Video className="h-3.5 w-3.5" />
                              Join Google Meet
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          {canViewPrescription && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                setModalState({
                                  prescription: linkedErx,
                                  appointment: appt,
                                })
                              }
                              className="border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              View Prescription
                              {linkedErx && linkedErx.items.length > 0 && (
                                <span className="ml-1 rounded-full bg-indigo-600 px-1.5 py-0.2 text-[10px] font-bold text-white">
                                  {linkedErx.items.length}
                                </span>
                              )}
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </CardContent>
                  </AceternitySpotlightCard>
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
      />
    </div>
  );
}
