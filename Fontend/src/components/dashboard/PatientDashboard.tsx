'use client';

import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  HeartPulse,
  Pill,
  Receipt,
  ShieldAlert,
  ShoppingBag,
  Stethoscope,
  Truck,
  Video,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import {
  PatientPrescriptionModal,
  findPrescriptionForAppointment,
} from '@/components/patient/PatientPrescriptionModal';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency, formatDate, getDefaultDoseSlot } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  usePatientLogDoseMutation,
  usePatientMarkNotificationReadMutation,
} from '@/store/api/pharmacyApi';
import type {
  DoseSlot,
  EPrescription,
  OrderFulfillmentStatus,
  SalesOrder,
  TelemedicineAppointment,
} from '@/types/schema';

const ORDER_PROGRESS_STEPS: Array<{ key: OrderFulfillmentStatus; label: string }> = [
  { key: 'PENDING', label: 'Placed' },
  { key: 'CONFIRMED', label: 'Confirmed' },
  { key: 'PACKING', label: 'Packing' },
  { key: 'OUT_FOR_DELIVERY', label: 'On Way' },
  { key: 'DELIVERED', label: 'Delivered' },
];

function getDashboardOrderFulfillment(order: SalesOrder): {
  status: OrderFulfillmentStatus;
  label: string;
  variant: 'warning' | 'info' | 'default' | 'success' | 'danger';
  stageIndex: number;
} {
  let status: OrderFulfillmentStatus = order.fulfillment_status || 'PENDING';
  if (order.payment_status === 'CANCELLED' || order.payment_status === 'REFUNDED') {
    status = 'CANCELLED';
  } else if (!order.fulfillment_status && order.payment_status === 'PAID') {
    status = 'CONFIRMED';
  }

  const labelMap: Record<
    OrderFulfillmentStatus,
    { label: string; variant: 'warning' | 'info' | 'default' | 'success' | 'danger' }
  > = {
    PENDING: { label: 'Order Placed', variant: 'warning' },
    CONFIRMED: { label: 'Confirmed', variant: 'info' },
    PACKING: { label: 'Packing & QC', variant: 'info' },
    OUT_FOR_DELIVERY: { label: 'Out for Delivery', variant: 'default' },
    DELIVERED: { label: 'Delivered', variant: 'success' },
    CANCELLED: { label: 'Cancelled', variant: 'danger' },
  };
  const meta = labelMap[status] ?? labelMap.PENDING;
  const stageIndex = ORDER_PROGRESS_STEPS.findIndex((s) => s.key === status);
  return { status, ...meta, stageIndex };
}

export function PatientDashboard() {
  const auth = useAppSelector((state) => state.auth);
  const { data: overview, isLoading } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !auth.verified || !auth.isAuthenticated || auth.actorType !== 'PATIENT',
  });
  const [logDose, { isLoading: isLoggingDose }] = usePatientLogDoseMutation();
  const [markRead] = usePatientMarkNotificationReadMutation();
  const [doseSlot, setDoseSlot] = useState<DoseSlot>('MORNING');
  const [modalState, setModalState] = useState<{
    prescription: EPrescription | null;
    appointment: TelemedicineAppointment | null;
  } | null>(null);

  useEffect(() => {
    setDoseSlot(getDefaultDoseSlot());
  }, []);

  if (isLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-40 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50"
            />
          ))}
        </div>
      </div>
    );
  }

  const profile = overview.profiles[0];
  const courses = overview.courses ?? [];
  const appointments = overview.appointments ?? [];
  const ePrescriptions = overview.e_prescriptions ?? [];
  const salesOrders = overview.sales_orders ?? [];
  const doctors = overview.doctors ?? [];
  const notifications = overview.notifications ?? [];
  const unreadNotifs = notifications.filter((n) => !n.is_read);

  const totalTaken = courses.reduce((s, c) => s + c.taken_count, 0);
  const totalMissed = courses.reduce((s, c) => s + c.missed_count, 0);
  const adherenceRate =
    totalTaken + totalMissed > 0
      ? `${Math.round((totalTaken / (totalTaken + totalMissed)) * 100)}%`
      : 'No logs yet';

  const pendingAppts = appointments.filter(
    (a) => a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED'
  ).length;
  const confirmedAppts = appointments.filter(
    (a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS'
  ).length;

  const handleLogDose = async (courseId: string, status: 'TAKEN' | 'MISSED') => {
    try {
      await logDose({ course: courseId, dose_slot: doseSlot, status }).unwrap();
      toast.success(`Logged ${doseSlot.toLowerCase()} dose as ${status}.`);
    } catch {
      toast.error('Please sign in as Patient to save your dose schedule.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Patient Obsidian Hero Banner */}
      <AceternityObsidianBanner tone="rose">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-md">
                <HeartPulse className="h-3.5 w-3.5 text-rose-300" />
                Patient Health Overview
              </span>
              {profile?.blood_group && (
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-xs font-medium text-white backdrop-blur-md">
                  Blood: {profile.blood_group}
                </span>
              )}
              {profile?.medical_profile?.drug_allergies && (
                <span className="inline-flex items-center rounded-full border border-rose-300/30 bg-rose-500/20 px-2.5 py-0.5 text-xs font-medium text-rose-100">
                  Allergies: {profile.medical_profile.drug_allergies}
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Hello, {profile?.full_name ?? overview.account.email ?? overview.account.phone}
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Check today&apos;s doses, book specialist doctors, view issued E-Prescriptions, and order refill medicines — organized cleanly across dedicated pages.
            </p>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <Link href="/patient-portal/doctors">
              <Button size="sm" className="bg-white font-semibold text-slate-950 hover:bg-slate-100">
                <Stethoscope className="h-4 w-4" />
                Book Doctor
              </Button>
            </Link>
            <Link href="/patient-portal/orders">
              <Button
                size="sm"
                variant="outline"
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                <ShoppingBag className="h-4 w-4" />
                Order Medicines
              </Button>
            </Link>
            <Link href="/patient-portal/courses">
              <Button
                size="sm"
                variant="outline"
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                <Pill className="h-4 w-4" />
                Dose Tracker
              </Button>
            </Link>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Unread Alerts Strip */}
      {unreadNotifs.length > 0 && (
        <div className="space-y-2.5">
          {unreadNotifs.slice(0, 3).map((notif) => {
            const isConfirm = notif.notification_type === 'APPOINTMENT_CONFIRMED';
            const isErx = notif.notification_type === 'ERX_ISSUED';
            const isOrder = notif.notification_type === 'ORDER_UPDATE';
            const toneClass =
              isConfirm || isOrder
                ? 'border-emerald-300 bg-emerald-50/90 dark:border-emerald-900 dark:bg-emerald-950/40'
                : isErx
                  ? 'border-purple-300 bg-purple-50/90 dark:border-purple-900 dark:bg-purple-950/40'
                  : 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40';
            const actionHref = isConfirm
              ? '/patient-portal/doctors'
              : isErx
                ? '/patient-portal/prescriptions'
                : isOrder
                  ? '/patient-portal/orders'
                  : '/patient-portal/courses';
            return (
              <div
                key={notif.id}
                className={`flex flex-col justify-between gap-3 rounded-2xl border p-4 shadow-xs sm:flex-row sm:items-center ${toneClass}`}
              >
                <div className="space-y-0.5 text-xs">
                  <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <BellRing className="h-4 w-4 shrink-0 text-amber-600" />
                    {notif.title}
                  </p>
                  <p className="leading-relaxed text-slate-700 dark:text-slate-200">
                    {notif.message}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {isErx && ePrescriptions[0] && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        setModalState({
                          prescription: ePrescriptions[0],
                          appointment: null,
                        })
                      }
                      className="bg-purple-600 text-white hover:bg-purple-500"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      View Prescription
                    </Button>
                  )}
                  {isConfirm &&
                    (() => {
                      const confirmedAppt =
                        appointments.find(
                          (a) =>
                            a.booking_status === 'CONFIRMED' ||
                            a.booking_status === 'IN_PROGRESS'
                        ) ?? null;
                      if (!confirmedAppt) return null;
                      const linked = findPrescriptionForAppointment(
                        confirmedAppt,
                        ePrescriptions
                      );
                      return (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            setModalState({
                              prescription: linked,
                              appointment: confirmedAppt,
                            })
                          }
                          className="bg-indigo-600 text-white hover:bg-indigo-500"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          View Prescription
                        </Button>
                      );
                    })()}
                  <Link href={actionHref}>
                    <Button size="sm" variant="outline">
                      Open
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => markRead(notif.id)}
                  >
                    Mark Read
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 4 Clickable Spotlight KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/patient-portal/courses" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(16, 185, 129, 0.085)"
            className="h-full border-t-2 border-t-emerald-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Active Med Courses
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">{courses.length}</p>
                <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  Adherence: {adherenceRate}
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Pill className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/patient-portal/doctors" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(99, 102, 241, 0.085)"
            className="h-full border-t-2 border-t-indigo-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Doctors &amp; Visits
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {doctors.length} Docs
                </p>
                <p className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">
                  {confirmedAppts} confirmed · {pendingAppts} pending
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Stethoscope className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link
          href="/patient-portal/prescriptions"
          className="block transition-transform hover:-translate-y-0.5"
        >
          <AceternitySpotlightCard className="h-full border-t-2 border-t-purple-500">
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  E-Prescriptions
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {ePrescriptions.length}
                </p>
                <p className="mt-1 text-xs text-purple-600 dark:text-purple-400">
                  {overview.prescriptions.length} uploaded Rx
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                <FileText className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/patient-portal/orders" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(245, 158, 11, 0.085)"
            className="h-full border-t-2 border-t-amber-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Pharmacy Orders
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {salesOrders.length}
                </p>
                <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                  {(overview.available_batches ?? []).length} medicines in stock
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                <ShoppingBag className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>
      </div>

      {/* Balanced 2-Column Executive Summary */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Today's Dose Check-In + Recent Consultations */}
        <div className="space-y-6 lg:col-span-7">
          <AceternitySpotlightCard>
            <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Pill className="h-4 w-4 text-emerald-600" />
                  Today&apos;s Dose Check-In
                </CardTitle>
                <CardDescription>Quick 1-tap dose check-in · full logs on Dose Tracker</CardDescription>
              </div>
              <AceternitySegmentedTabs
                layoutId="patient-dash-dose-slot"
                value={doseSlot}
                onChange={setDoseSlot}
                options={[
                  { value: 'MORNING', label: 'Morning' },
                  { value: 'AFTERNOON', label: 'Afternoon' },
                  { value: 'EVENING', label: 'Evening' },
                  { value: 'NIGHT', label: 'Night' },
                ]}
              />
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {courses.length === 0 ? (
                <p className="text-xs text-slate-500">No active medication courses right now.</p>
              ) : (
                courses.slice(0, 2).map((course) => {
                  const progressPct = Math.round(
                    (course.dispensed_days / Math.max(1, course.prescribed_days)) * 100
                  );
                  return (
                    <div
                      key={course.id}
                      className="space-y-2.5 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            {course.medicine_name}
                          </p>
                          <p className="text-slate-500">
                            {course.dosage_schedule} · Filled {course.dispensed_days}/
                            {course.prescribed_days}d ·{' '}
                            <strong>{course.remaining_days}d remaining</strong>
                          </p>
                        </div>
                        <Badge variant="info">{course.status}</Badge>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${Math.min(100, progressPct)}%` }}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex gap-3">
                          <span className="font-semibold text-emerald-600">
                            Taken: {course.taken_count}
                          </span>
                          <span className="font-semibold text-rose-600">
                            Missed: {course.missed_count}
                          </span>
                        </div>
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isLoggingDose}
                            onClick={() => handleLogDose(course.id, 'TAKEN')}
                            className="gap-1 border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Taken
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isLoggingDose}
                            onClick={() => handleLogDose(course.id, 'MISSED')}
                            className="gap-1 border-rose-200 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Missed
                          </Button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div className="flex justify-end pt-1">
                <Link
                  href="/patient-portal/courses"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-purple-600 hover:underline dark:text-purple-400"
                >
                  Open Full Dose Tracker <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </CardContent>
          </AceternitySpotlightCard>

          <AceternitySpotlightCard>
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarClock className="h-4 w-4 text-indigo-500" />
                  Consultations &amp; Video Links
                </CardTitle>
                <CardDescription>Book specialists &amp; view confirmed Google Meet calls</CardDescription>
              </div>
              <Link href="/patient-portal/doctors">
                <Button size="sm" variant="outline">
                  Browse Doctors <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {appointments.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-5 text-center text-slate-500 dark:border-slate-800">
                  No consultations yet. Browse {doctors.length} specialists on the Doctors page to book a free slot.
                </p>
              ) : (
                appointments.slice(0, 2).map((appt) => {
                  const isConfirmed =
                    appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS';
                  const isPending =
                    appt.booking_status === 'PENDING' || appt.booking_status === 'SCHEDULED';
                  const linkedErx = findPrescriptionForAppointment(appt, ePrescriptions);
                  const canViewPrescription =
                    Boolean(linkedErx) || isConfirmed || appt.booking_status === 'COMPLETED';
                  return (
                    <div
                      key={appt.id}
                      className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/40"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {appt.doctor_name}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">
                            {appt.consultation_mode} · {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')}
                          </p>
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
                      {appt.doctor_note && (
                        <p className="rounded-lg bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200">
                          <strong>Doctor Note:</strong> {appt.doctor_note}
                        </p>
                      )}
                      {(isConfirmed && appt.meeting_room_url) || canViewPrescription ? (
                        <div className="flex flex-wrap items-center gap-2 pt-0.5">
                          {isConfirmed && appt.meeting_room_url && (
                            <a
                              href={appt.meeting_room_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-1.5 font-semibold text-white hover:bg-purple-500"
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
                            </Button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </CardContent>
          </AceternitySpotlightCard>
        </div>

        {/* Right Column: Health Profile Snapshot + E-Rx & Orders Snapshot */}
        <div className="space-y-6 lg:col-span-5">
          <AceternitySpotlightCard>
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <CardTitle className="flex items-center gap-2 text-base">
                <HeartPulse className="h-4 w-4 text-rose-500" />
                Health &amp; Allergy Snapshot
              </CardTitle>
              <Link href="/patient-portal">
                <Button variant="ghost" size="sm">
                  Full Profile
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-2.5 pt-4 text-xs">
              <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-3 dark:border-rose-900/60 dark:bg-rose-950/40">
                <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Drug Allergies
                </p>
                <p className="mt-1 font-semibold text-rose-950 dark:text-rose-100">
                  {profile?.medical_profile?.drug_allergies || 'None reported'}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Conditions</p>
                  <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                    {profile?.medical_profile?.chronic_conditions || '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-[10px] font-semibold uppercase text-slate-400">Current Meds</p>
                  <p className="mt-0.5 font-medium text-slate-900 dark:text-slate-100">
                    {profile?.medical_profile?.current_medications || '—'}
                  </p>
                </div>
              </div>
            </CardContent>
          </AceternitySpotlightCard>

          <AceternitySpotlightCard>
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                Latest E-Rx &amp; Orders
              </CardTitle>
              <Link href="/patient-portal/prescriptions">
                <Button variant="ghost" size="sm">
                  View E-Rx
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {ePrescriptions.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                  No digital E-Prescriptions issued yet.
                </p>
              ) : (
                ePrescriptions.slice(0, 3).map((erx) => (
                  <div
                    key={erx.id}
                    onClick={() =>
                      setModalState({
                        prescription: erx,
                        appointment: null,
                      })
                    }
                    className="cursor-pointer space-y-2 rounded-xl border border-purple-200/70 bg-purple-50/40 p-3 transition hover:border-purple-400 hover:bg-purple-50/80 dark:border-purple-900/50 dark:bg-purple-950/20 dark:hover:border-purple-700"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">
                          {erx.diagnosis}
                        </p>
                        {(erx.notepad_meta?.reference_no || erx.reference_code) && (
                          <span className="shrink-0 rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
                            {erx.notepad_meta?.reference_no || erx.reference_code}
                          </span>
                        )}
                      </div>
                      <Badge variant={erx.fulfillment_status === 'FULFILLED' ? 'success' : 'warning'}>
                        {erx.fulfillment_status}
                      </Badge>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400">
                      {erx.doctor_name} · {erx.items.length} medicine(s) · {formatDate(erx.issued_at)}
                    </p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          setModalState({
                            prescription: erx,
                            appointment: null,
                          });
                        }}
                        className="h-7 border-indigo-200 bg-white px-2.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:bg-slate-900 dark:text-indigo-300"
                      >
                        <FileText className="h-3 w-3" />
                        View Prescription
                      </Button>
                      <Link
                        href="/patient-portal/prescriptions"
                        onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1 font-semibold text-purple-600 hover:underline dark:text-purple-400"
                      >
                        {erx.fulfillment_status === 'FULFILLED'
                          ? 'View Lab Tests'
                          : 'Order Medicines'}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                ))
              )}

              <div className="space-y-2.5 border-t border-slate-100 pt-3 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                    <Receipt className="h-3.5 w-3.5 text-purple-500" />
                    Recent Pharmacy Orders ({salesOrders.length})
                  </span>
                  <div className="flex items-center gap-3">
                    <Link
                      href="/patient-portal/my-orders"
                      className="inline-flex items-center gap-1 font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                    >
                      <Truck className="h-3 w-3" />
                      Track All Orders →
                    </Link>
                    <Link
                      href="/patient-portal/orders"
                      className="font-semibold text-purple-600 hover:underline dark:text-purple-400"
                    >
                      Order Store →
                    </Link>
                  </div>
                </div>
                {salesOrders.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                    <p>No pharmacy orders placed yet.</p>
                    <Link
                      href="/patient-portal/orders"
                      className="mt-1 inline-flex items-center gap-1 font-semibold text-purple-600 hover:underline dark:text-purple-400"
                    >
                      Browse Store &amp; Place Order →
                    </Link>
                  </div>
                ) : (
                  salesOrders.slice(0, 3).map((order) => {
                    const ful = getDashboardOrderFulfillment(order);
                    const isOnline =
                      order.order_source === 'ONLINE' ||
                      order.invoice_no.toUpperCase().startsWith('WEB-');
                    return (
                      <Link
                        key={order.id}
                        href={`/patient-portal/my-orders?order=${encodeURIComponent(order.id)}`}
                        className="block space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/40 px-3 py-2.5 transition hover:border-purple-300 hover:bg-purple-50/40 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-purple-700"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">
                              {order.invoice_no}
                            </span>
                            <Badge variant={isOnline ? 'info' : 'outline'} className="gap-1 text-[10px]">
                              <Globe className="h-2.5 w-2.5" />
                              {isOnline ? 'ONLINE' : 'COUNTER'}
                            </Badge>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {order.line_items?.length || 0} item(s) · {formatDate(order.created_at)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                              {formatCurrency(order.net_total)}
                            </span>
                            <Badge variant={ful.variant} className="text-[10px]">
                              {ful.label}
                            </Badge>
                            <Badge
                              variant={
                                order.payment_status === 'PAID'
                                  ? 'success'
                                  : order.payment_status === 'CANCELLED' ||
                                      order.payment_status === 'REFUNDED'
                                    ? 'danger'
                                    : 'warning'
                              }
                              className="text-[10px]"
                            >
                              {order.payment_status}
                            </Badge>
                          </div>
                        </div>

                        {ful.status !== 'CANCELLED' && (
                          <div className="grid grid-cols-5 gap-1">
                            {ORDER_PROGRESS_STEPS.map((step, idx) => {
                              const done =
                                ful.stageIndex === ORDER_PROGRESS_STEPS.length - 1 ||
                                idx <= ful.stageIndex;
                              const isCurrent = idx === ful.stageIndex;
                              return (
                                <div key={step.key} className="space-y-0.5 text-center">
                                  <div
                                    className={`h-1 w-full rounded-full ${
                                      done
                                        ? isCurrent &&
                                          ful.stageIndex < ORDER_PROGRESS_STEPS.length - 1
                                          ? 'bg-purple-600'
                                          : 'bg-emerald-500'
                                        : 'bg-slate-200 dark:bg-slate-800'
                                    }`}
                                  />
                                </div>
                              );
                            })}
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate text-slate-500 dark:text-slate-400">
                            {order.delivery_note
                              ? `Update: ${order.delivery_note}`
                              : order.branch_name || 'Main Pharmacy'}
                          </span>
                          <span className="shrink-0 font-semibold text-purple-600 dark:text-purple-400">
                            View Status &amp; Details →
                          </span>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </div>
      </div>

      <PatientPrescriptionModal
        isOpen={Boolean(modalState)}
        onClose={() => setModalState(null)}
        prescription={modalState?.prescription ?? null}
        appointment={modalState?.appointment ?? null}
        patient={profile}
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
