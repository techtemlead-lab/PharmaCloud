'use client';

import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  BellRing,
  Calendar,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  FlaskConical,
  HeartPulse,
  MapPin,
  Phone,
  Pill,
  ShieldAlert,
  Stethoscope,
  UserRound,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { toast } from 'sonner';

import { DoctorConfirmModal } from '@/components/telemedicine/DoctorConfirmModal';
import { PrescriptionPadModal } from '@/components/telemedicine/PrescriptionPadModal';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetAppointmentsQuery,
  useGetEPrescriptionsQuery,
  useGetMedicationCoursesQuery,
  useGetMedicinesQuery,
  useGetPatientsQuery,
  useGetSmartNotificationsQuery,
  useGetTenantsQuery,
  useGetUsersQuery,
  useMarkStaffNotificationReadMutation,
  useUpdateAppointmentStatusMutation,
} from '@/store/api/pharmacyApi';
import type { MedicationCourse, TelemedicineAppointment } from '@/types/schema';

function getInitials(name: string): string {
  const parts = name
    .trim()
    .replace(/^dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'DR';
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
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsed.getDate())) {
    age -= 1;
  }
  return age >= 0 ? `${age} yrs` : '—';
}

function getAdherencePct(course: MedicationCourse): number | null {
  if (typeof course.adherence_pct === 'number') return course.adherence_pct;
  const total = course.taken_count + course.missed_count;
  if (total <= 0) return null;
  return Math.round((course.taken_count / total) * 100);
}

function formatHourRange(startHour?: number, endHour?: number): string {
  const s = startHour ?? 10;
  const e = endHour ?? 20;
  const fmt = (h: number) => {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hr = h % 12 === 0 ? 12 : h % 12;
    return `${hr}:00 ${suffix}`;
  };
  return `${fmt(s)} – ${fmt(e)}`;
}

export function DoctorDashboard() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);

  const [apptFilter, setApptFilter] = useState<'ALL' | 'PENDING' | 'CONFIRMED' | 'COMPLETED'>('ALL');
  const [selectedPatientId, setSelectedPatientId] = useState<string>('');
  const [confirmingAppt, setConfirmingAppt] = useState<TelemedicineAppointment | null>(null);
  const [erxModalState, setErxModalState] = useState<{
    open: boolean;
    patientId?: string;
    doctorId?: string;
    appointmentId?: string;
  }>({ open: false });

  const { data: appointments = [], isLoading } = useGetAppointmentsQuery(activeTenantId);
  const { data: ePrescriptions = [] } = useGetEPrescriptionsQuery(activeTenantId);
  const { data: patients = [] } = useGetPatientsQuery(activeTenantId);
  const { data: courses = [] } = useGetMedicationCoursesQuery({ tenantId: activeTenantId });
  const { data: notifications = [] } = useGetSmartNotificationsQuery(activeTenantId);
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const { data: medicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: tenants = [] } = useGetTenantsQuery();
  const [markNotifRead] = useMarkStaffNotificationReadMutation();
  const [updateAppointmentStatus] = useUpdateAppointmentStatusMutation();

  const tenantDoctors = useMemo(() => {
    const docs = users.filter((u) => u.user_type === 'DOCTOR');
    return docs.length > 0 ? docs : users;
  }, [users]);
  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const authUserId = String(auth.user?.id || '');
  const doctorProfile =
    users.find((u) => u.id === authUserId && u.user_type === 'DOCTOR') ??
    users.find((u) => u.user_type === 'DOCTOR');

  const doctorName = String(
    auth.user?.full_name || doctorProfile?.full_name || 'Dr. Mahmudul Karim'
  );
  const doctorSpecialty = doctorProfile?.specialty || 'Telemedicine & Clinical Care';
  const doctorQualification = doctorProfile?.qualification || 'MBBS · Specialist Consultant';

  const bookingAlerts = notifications.filter(
    (n) => !n.is_read && n.notification_type === 'APPOINTMENT_BOOKED'
  );

  const pendingCount = appointments.filter(
    (a) => a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED'
  ).length;
  const confirmedCount = appointments.filter(
    (a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS'
  ).length;
  const completedCount = appointments.filter((a) => a.booking_status === 'COMPLETED').length;
  const upcomingCount = pendingCount + confirmedCount;

  const consultRevenue = appointments
    .filter((a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'COMPLETED')
    .reduce((sum, a) => sum + Number(a.consultation_fee || 0), 0);

  const modeChartData = useMemo(() => {
    const modes: TelemedicineAppointment['consultation_mode'][] = [
      'VIDEO',
      'AUDIO',
      'CHAT',
      'IN_PERSON',
    ];
    return modes.map((mode) => {
      const matching = appointments.filter((a) => a.consultation_mode === mode);
      const earned = matching
        .filter((a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'COMPLETED')
        .reduce((s, a) => s + Number(a.consultation_fee || 0), 0);
      return {
        mode: mode === 'IN_PERSON' ? 'IN PERSON' : mode,
        consults: matching.length,
        revenue: earned,
      };
    });
  }, [appointments]);

  const weeklyDayStatuses = useMemo(() => {
    const allDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const allowed = new Set(
      (doctorProfile?.available_days || 'Sun,Mon,Tue,Wed,Thu')
        .split(',')
        .map((d) => d.trim().toLowerCase().slice(0, 3))
        .filter(Boolean)
    );
    return allDays.map((day) => ({
      day,
      open: allowed.has(day.toLowerCase()),
    }));
  }, [doctorProfile?.available_days]);

  const totalLabTests = ePrescriptions.reduce((acc, erx) => acc + (erx.tests?.length ?? 0), 0);
  const fulfilledErxCount = ePrescriptions.filter((e) => e.fulfillment_status === 'FULFILLED').length;

  const totalTaken = courses.reduce((s, c) => s + c.taken_count, 0);
  const totalMissed = courses.reduce((s, c) => s + c.missed_count, 0);
  const overallAdherence =
    totalTaken + totalMissed > 0 ? Math.round((totalTaken / (totalTaken + totalMissed)) * 100) : null;

  const filteredAppointments = useMemo(() => {
    return appointments.filter((a) => {
      if (apptFilter === 'PENDING') {
        return a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED';
      }
      if (apptFilter === 'CONFIRMED') {
        return a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS';
      }
      if (apptFilter === 'COMPLETED') {
        return a.booking_status === 'COMPLETED';
      }
      return true;
    });
  }, [appointments, apptFilter]);

  const activePatient =
    patients.find((p) => p.id === selectedPatientId) ??
    patients.find((p) => p.id === appointments[0]?.patient) ??
    patients[0] ??
    null;

  const activePatientCourses = activePatient
    ? courses.filter((c) => c.patient === activePatient.id)
    : [];
  const activePatientErxCount = activePatient
    ? ePrescriptions.filter((e) => e.patient === activePatient.id).length
    : 0;

  const handleCompleteConsult = async (id: string, patientName: string) => {
    try {
      await updateAppointmentStatus({ id, booking_status: 'COMPLETED' }).unwrap();
      toast.success(`Marked consultation with ${patientName} as COMPLETED.`);
    } catch {
      toast.error('Failed to update appointment status.');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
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

  return (
    <div className="space-y-6">
      <div className={erxModalState.open ? 'space-y-6 print:hidden' : 'space-y-6'}>
      {/* Doctor Obsidian Clinical Command Banner */}
      <AceternityObsidianBanner tone="indigo">
        <div className="flex flex-col justify-between gap-6 xl:flex-row xl:items-center">
          <div className="flex items-start gap-4">
            <div className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10 font-display text-lg font-bold text-white backdrop-blur-md sm:flex">
              {getInitials(doctorName)}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-100 backdrop-blur-md">
                  <Stethoscope className="h-3.5 w-3.5 text-indigo-300" />
                  Doctor Clinical Command Center
                </span>
                <span className="inline-flex items-center rounded-full border border-purple-300/30 bg-purple-500/20 px-2.5 py-0.5 text-xs font-medium text-purple-100">
                  {doctorSpecialty}
                </span>
                <span className="inline-flex items-center rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 text-xs text-slate-200">
                  {doctorQualification}
                </span>
              </div>

              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Welcome, {doctorName}
              </h1>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-indigo-300" />
                  {doctorProfile?.available_days || 'Sun,Mon,Tue,Wed,Thu'}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 text-emerald-300" />
                  {formatHourRange(doctorProfile?.slot_start_hour, doctorProfile?.slot_end_hour)}
                </span>
                <span className="inline-flex items-center gap-1.5 font-mono text-white">
                  Fee: {formatCurrency(doctorProfile?.consultation_fee || '500.00')}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {pendingCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Confirmed</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {confirmedCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Consult Earnings
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">
                  {formatCurrency(consultRevenue)}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Patients</p>
                <p className="font-display mt-0.5 text-sm font-bold text-indigo-200">
                  {patients.length}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2.5">
              <Link href="/telemedicine">
                <Button size="sm" className="bg-white font-semibold text-slate-950 hover:bg-slate-100">
                  <FileText className="h-4 w-4" />
                  Write E-Prescription
                </Button>
              </Link>
              <Link href="/patients">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
                >
                  <Users className="h-4 w-4" />
                  Patients &amp; Courses
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Pending Booking Alerts Banner */}
      {bookingAlerts.length > 0 && (
        <div className="space-y-2.5">
          {bookingAlerts.slice(0, 3).map((alert) => {
            const matchingPending = appointments.find(
              (a) =>
                a.patient === alert.patient &&
                (a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED')
            );
            return (
              <div
                key={alert.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 p-4 text-xs shadow-xs sm:flex-row sm:items-center dark:border-amber-900/70 dark:bg-amber-950/40"
              >
                <div className="space-y-0.5">
                  <p className="flex items-center gap-2 text-sm font-bold text-amber-950 dark:text-amber-200">
                    <BellRing className="h-4 w-4 shrink-0 text-amber-600" />
                    {alert.title}
                  </p>
                  <p className="leading-relaxed text-amber-900 dark:text-amber-100">
                    {alert.message}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {matchingPending ? (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => setConfirmingAppt(matchingPending)}
                      className="bg-emerald-600 text-white hover:bg-emerald-500"
                    >
                      <Video className="h-3.5 w-3.5" />
                      Confirm &amp; Share Meet
                    </Button>
                  ) : (
                    <Link href="/telemedicine">
                      <Button size="sm">Review Queue</Button>
                    </Link>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => markNotifRead(alert.id)}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* 4 Clickable Clinical Spotlight KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/telemedicine" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(14, 165, 233, 0.085)"
            className="h-full border-t-2 border-t-sky-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Consultation Pipeline
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {upcomingCount} Active
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {pendingCount} pending · {completedCount} completed
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                <CalendarClock className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/doctor/earnings" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(16, 185, 129, 0.085)"
            className="h-full border-t-2 border-t-emerald-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Consultation Revenue
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {formatCurrency(consultRevenue)}
                </p>
                <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  {confirmedCount + completedCount} confirmed/done visits
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <Wallet className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/doctor/erx" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard className="h-full border-t-2 border-t-purple-500">
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Digital E-Prescriptions
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {ePrescriptions.length} Issued
                </p>
                <p className="mt-1 text-xs text-purple-600 dark:text-purple-400">
                  {fulfilledErxCount} fulfilled · {totalLabTests} lab tests
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                <FileText className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/patients" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(99, 102, 241, 0.085)"
            className="h-full border-t-2 border-t-indigo-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Patient Adherence
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {overallAdherence !== null ? `${overallAdherence}%` : `${courses.length} Active`}
                </p>
                <p className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">
                  {totalTaken} taken · {totalMissed} missed
                </p>
              </div>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <CalendarCheck2 className="h-6 w-6" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>
      </div>

      {/* 4-Tile Quick Clinical Launch Dock */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          href="/telemedicine"
          className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs shadow-xs transition-all hover:border-purple-300 hover:bg-purple-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
              <Video className="h-4 w-4" />
            </span>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">Telemedicine Room</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {pendingCount} pending confirm
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/doctor/schedule"
          className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs shadow-xs transition-all hover:border-indigo-300 hover:bg-indigo-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-indigo-700"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
              <CalendarClock className="h-4 w-4" />
            </span>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">Schedule &amp; Calendar</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {weeklyDayStatuses.filter((d) => d.open).length} clinic days/wk
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/doctor/erx"
          className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs shadow-xs transition-all hover:border-emerald-300 hover:bg-emerald-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-emerald-700"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
              <FlaskConical className="h-4 w-4" />
            </span>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">E-Rx &amp; Lab Orders</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {totalLabTests} diagnostic tests
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>

        <Link
          href="/doctor/profile"
          className="flex items-center justify-between rounded-2xl border border-slate-200/80 bg-white px-4 py-3 text-xs shadow-xs transition-all hover:border-purple-300 hover:bg-purple-50/30 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-purple-700"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
              <Stethoscope className="h-4 w-4" />
            </span>
            <div>
              <p className="font-semibold text-slate-900 dark:text-white">My Clinical Profile</p>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Fee {formatCurrency(doctorProfile?.consultation_fee || '500.00')}
              </p>
            </div>
          </div>
          <ArrowRight className="h-4 w-4 text-slate-400" />
        </Link>
      </div>

      {/* Clinical Analytics & Weekly Availability Strip */}
      <div className="grid gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart3 className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                Consultations &amp; Fee Breakdown by Mode
              </CardTitle>
              <CardDescription>
                Live appointment count across Video, Audio, Chat &amp; In-Person sessions
              </CardDescription>
            </div>
            <Link href="/doctor/earnings">
              <Button variant="ghost" size="sm">
                Full Analytics <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="pt-2">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={modeChartData} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="mode"
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#64748b', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      borderRadius: '12px',
                      border: '1px solid #e2e8f0',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="consults" name="Consultations" radius={[8, 8, 0, 0]} maxBarSize={44}>
                    {modeChartData.map((_, idx) => (
                      <Cell
                        key={idx}
                        fill={['#7c3aed', '#0ea5e9', '#10b981', '#f59e0b'][idx % 4]}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Calendar className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
                Weekly Clinic Availability
              </CardTitle>
              <CardDescription>
                Active slot hours shown to patients on booking calendar
              </CardDescription>
            </div>
            <Link href="/doctor/profile">
              <Button variant="outline" size="sm">
                Edit Hours
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid grid-cols-7 gap-1.5">
              {weeklyDayStatuses.map((item) => (
                <div
                  key={item.day}
                  className={`flex flex-col items-center rounded-xl border py-2.5 text-center ${
                    item.open
                      ? 'border-emerald-200 bg-emerald-50/80 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300'
                      : 'border-slate-200 bg-slate-50/70 text-slate-400 dark:border-slate-800 dark:bg-slate-900/40 dark:text-slate-500'
                  }`}
                >
                  <span className="font-bold">{item.day}</span>
                  <span className="mt-1 text-[10px] font-medium">
                    {item.open ? 'Open' : 'Off'}
                  </span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Slot Hours
                </p>
                <p className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                  {formatHourRange(doctorProfile?.slot_start_hour, doctorProfile?.slot_end_hour)}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Clinic Branch
                </p>
                <p className="mt-0.5 truncate font-semibold text-slate-900 dark:text-white">
                  {doctorProfile?.branch_name || 'Main Clinic'}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Overall Patient Adherence
                </span>
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {overallAdherence !== null ? `${overallAdherence}%` : 'No logs yet'}
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${overallAdherence ?? 0}%` }}
                />
              </div>
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Main Clinical Split: Interactive Consultation Queue + Live Patient Dossier */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="space-y-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Video className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                  Consultation Queue ({filteredAppointments.length})
                </CardTitle>
                <CardDescription>
                  Inspect patient history, confirm Google Meet slots, or mark complete
                </CardDescription>
              </div>
              <AceternitySegmentedTabs
                layoutId="doc-dash-appt-filter"
                value={apptFilter}
                onChange={setApptFilter}
                className="shrink-0 whitespace-nowrap"
                options={[
                  { value: 'ALL', label: `All (${appointments.length})` },
                  { value: 'PENDING', label: `Pending (${pendingCount})` },
                  { value: 'CONFIRMED', label: `Confirmed (${confirmedCount})` },
                  { value: 'COMPLETED', label: `Done (${completedCount})` },
                ]}
              />
            </div>
          </CardHeader>

          <CardContent className="space-y-3 pt-4">
            {filteredAppointments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
                No consultations match this filter.
              </div>
            ) : (
              filteredAppointments.map((appt) => {
                const isSelected = activePatient?.id === appt.patient;
                const isPending =
                  appt.booking_status === 'PENDING' || appt.booking_status === 'SCHEDULED';
                const isConfirmed =
                  appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS';
                return (
                  <div
                    key={appt.id}
                    className={`space-y-2.5 rounded-2xl border p-3.5 text-xs transition-colors ${
                      isSelected
                        ? 'border-purple-300 bg-purple-50/40 dark:border-purple-800 dark:bg-purple-950/20'
                        : 'border-slate-200/80 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-100 font-display text-xs font-bold text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                          {getInitials(appt.patient_name)}
                        </div>
                        <div>
                          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {appt.patient_name}
                          </p>
                          <p className="text-slate-500 dark:text-slate-400">
                            {appt.consultation_mode} ({appt.duration_minutes}m) ·{' '}
                            {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')} ·{' '}
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {formatCurrency(appt.consultation_fee)}
                            </span>
                          </p>
                        </div>
                      </div>

                      <Badge
                        variant={
                          isConfirmed || appt.booking_status === 'COMPLETED'
                            ? 'success'
                            : isPending
                              ? 'warning'
                              : appt.booking_status === 'CANCELLED'
                                ? 'danger'
                                : 'info'
                        }
                      >
                        {appt.booking_status === 'PENDING'
                          ? 'PENDING CONFIRM'
                          : appt.booking_status}
                      </Badge>
                    </div>

                    {appt.patient_note && (
                      <p className="rounded-lg bg-white px-2.5 py-1.5 text-[11px] text-slate-700 ring-1 ring-slate-200/60 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800">
                        <span className="font-semibold">Patient Note:</span> {appt.patient_note}
                      </p>
                    )}

                    {appt.doctor_note && (
                      <p className="rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                        <span className="font-semibold">Doctor Note:</span> {appt.doctor_note}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setSelectedPatientId(appt.patient)}
                        >
                          <UserRound className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                          {isSelected ? 'Inspecting Patient' : 'Inspect Patient'}
                        </Button>
                        {appt.meeting_room_url && (
                          <a
                            href={appt.meeting_room_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-2.5 py-1.5 font-semibold text-purple-700 transition-colors hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300"
                          >
                            <Video className="h-3.5 w-3.5" />
                            Meet
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() =>
                            setErxModalState({
                              open: true,
                              patientId: appt.patient,
                              doctorId: appt.doctor_user,
                              appointmentId: appt.id,
                            })
                          }
                          className="bg-purple-600 text-white hover:bg-purple-500"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Write E-Rx
                        </Button>
                        {appt.booking_status !== 'COMPLETED' &&
                          appt.booking_status !== 'CANCELLED' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmingAppt(appt)}
                            >
                              <Video className="h-3.5 w-3.5 text-purple-600" />
                              {appt.booking_status === 'CONFIRMED' ? 'Edit Meet' : 'Confirm & Meet'}
                            </Button>
                          )}
                        {appt.booking_status !== 'COMPLETED' &&
                          appt.booking_status !== 'CANCELLED' && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handleCompleteConsult(appt.id, appt.patient_name)}
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Complete
                            </Button>
                          )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </AceternitySpotlightCard>

        {/* Right: Live Patient Clinical Dossier */}
        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-purple-600 font-display text-sm font-bold text-white shadow-xs">
                  {activePatient ? getInitials(activePatient.full_name) : 'P'}
                </div>
                <div>
                  <CardTitle className="text-base">
                    {activePatient ? activePatient.full_name : 'No patient selected'}
                  </CardTitle>
                  <CardDescription className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="h-3 w-3 text-purple-500" />
                      {activePatient?.phone || '—'}
                    </span>
                    {activePatient && (
                      <span>
                        · Age: {calculateAge(activePatient.date_of_birth)} · {activePatientErxCount}{' '}
                        E-Rx
                      </span>
                    )}
                  </CardDescription>
                  {activePatient?.address && (
                    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                      <MapPin className="h-3 w-3 shrink-0 text-purple-500" />
                      {activePatient.address}
                    </p>
                  )}
                </div>
              </div>
              {activePatient && (
                <div className="flex shrink-0 items-center gap-1.5">
                  {activePatient.blood_group && (
                    <Badge variant="danger">{activePatient.blood_group}</Badge>
                  )}
                  <Badge variant="info">{activePatient.gender || 'N/A'}</Badge>
                </div>
              )}
            </div>
          </CardHeader>

          <CardContent className="space-y-3.5 pt-4 text-xs">
            {activePatient?.medical_profile ? (
              <>
                <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-3 dark:border-rose-900/70 dark:bg-rose-950/40">
                  <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Drug Allergies
                  </p>
                  <p className="mt-1 text-sm font-semibold text-rose-950 dark:text-rose-100">
                    {activePatient.medical_profile.drug_allergies || 'None reported'}
                  </p>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Chronic Conditions
                    </p>
                    <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                      {activePatient.medical_profile.chronic_conditions || '—'}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Current Medications
                    </p>
                    <p className="mt-1 font-medium text-slate-900 dark:text-slate-100">
                      {activePatient.medical_profile.current_medications || '—'}
                    </p>
                  </div>
                </div>

                {activePatient.medical_profile.emergency_notes && (
                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      <AlertCircle className="h-3.5 w-3.5 text-purple-500" />
                      Emergency Clinical Notes
                    </p>
                    <p className="mt-1 text-slate-800 dark:text-slate-200">
                      {activePatient.medical_profile.emergency_notes}
                    </p>
                  </div>
                )}
              </>
            ) : (
              <p className="text-slate-500">No medical profile recorded for this patient yet.</p>
            )}

            <div className="border-t border-slate-100 pt-3 dark:border-slate-800">
              <div className="mb-2 flex items-center justify-between">
                <p className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                  <HeartPulse className="h-3.5 w-3.5 text-emerald-600" />
                  Patient Medication Courses ({activePatientCourses.length})
                </p>
                <Link
                  href="/patients"
                  className="font-semibold text-purple-600 hover:underline dark:text-purple-400"
                >
                  Full Record →
                </Link>
              </div>
              {activePatientCourses.length === 0 ? (
                <p className="text-slate-500">No active medication courses.</p>
              ) : (
                <div className="space-y-2">
                  {activePatientCourses.slice(0, 3).map((course) => {
                    const adherence = getAdherencePct(course);
                    return (
                      <div
                        key={course.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 dark:border-slate-800"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-slate-900 dark:text-white">
                            {course.medicine_name}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {course.dosage_schedule} · {course.dispensed_days}/
                            {course.prescribed_days}d · {course.remaining_days}d left
                          </p>
                        </div>
                        <Badge
                          variant={
                            adherence === null
                              ? 'outline'
                              : adherence >= 80
                                ? 'success'
                                : adherence >= 50
                                  ? 'warning'
                                  : 'danger'
                          }
                        >
                          {adherence !== null ? `${adherence}%` : 'Active'}
                        </Badge>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      {/* Bottom Insights Row: Course Adherence & Recent E-Rx + Lab Tests */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        <AceternitySpotlightCard className="lg:col-span-6">
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Pill className="h-4 w-4 text-emerald-600" />
                Patient Medication Course Adherence
              </CardTitle>
              <CardDescription>
                Live Taken vs. Missed tracking &amp; Day-9 refill triggers across patients
              </CardDescription>
            </div>
            <Link href="/patients">
              <Button variant="ghost" size="sm">
                Manage All <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-4 text-xs">
            {courses.length === 0 ? (
              <p className="text-slate-500">No medication courses recorded yet.</p>
            ) : (
              courses.slice(0, 4).map((course) => {
                const fillPct =
                  course.prescribed_days > 0
                    ? Math.min(100, Math.round((course.dispensed_days / course.prescribed_days) * 100))
                    : 0;
                const adherence = getAdherencePct(course);
                return (
                  <div
                    key={course.id}
                    className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/30"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {course.patient_name} — {course.medicine_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {course.dosage_schedule} · Filled {course.dispensed_days}/
                          {course.prescribed_days}d · Alert Day {course.notify_on_day}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            adherence === null
                              ? 'outline'
                              : adherence >= 80
                                ? 'success'
                                : adherence >= 50
                                  ? 'warning'
                                  : 'danger'
                          }
                        >
                          {adherence !== null ? `${adherence}% Adherence` : 'No logs yet'}
                        </Badge>
                        <Badge variant="success">{course.taken_count} Taken</Badge>
                        <Badge variant={course.missed_count > 0 ? 'danger' : 'outline'}>
                          {course.missed_count} Missed
                        </Badge>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                      <div
                        className="h-full rounded-full bg-emerald-500"
                        style={{ width: `${fillPct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </CardContent>
        </AceternitySpotlightCard>

        <AceternitySpotlightCard className="lg:col-span-6">
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <FlaskConical className="h-4 w-4 text-indigo-600" />
                Recent E-Prescriptions &amp; Diagnostic Tests
              </CardTitle>
              <CardDescription>Issued digital prescriptions synced to patients &amp; POS</CardDescription>
            </div>
            <Link href="/telemedicine">
              <Button variant="ghost" size="sm">
                Open E-Rx <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          </CardHeader>
          <CardContent className="space-y-3 pt-4 text-xs">
            {ePrescriptions.length === 0 ? (
              <p className="text-slate-500">No digital E-Prescriptions issued yet.</p>
            ) : (
              ePrescriptions.slice(0, 3).map((erx) => (
                <div
                  key={erx.id}
                  className="space-y-2 rounded-xl border border-slate-100 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {erx.patient_name} — {erx.diagnosis}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Issued {formatDate(erx.issued_at)} · {erx.items.length} medicine(s)
                      </p>
                    </div>
                    <Badge variant={erx.fulfillment_status === 'FULFILLED' ? 'success' : 'warning'}>
                      {erx.fulfillment_status}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {erx.items.map((it) => (
                      <Badge key={it.id} variant="outline" className="text-[11px]">
                        {it.medicine_name_text} · {it.dosage_schedule} ({it.duration_days}d)
                      </Badge>
                    ))}
                  </div>

                  {erx.tests && erx.tests.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-indigo-100 bg-indigo-50/60 px-2.5 py-1.5 dark:border-indigo-900/50 dark:bg-indigo-950/30">
                      <span className="font-semibold text-indigo-800 dark:text-indigo-200">
                        Lab Tests:
                      </span>
                      {erx.tests.map((t) => (
                        <Badge key={t.id} variant={t.is_completed ? 'success' : 'warning'}>
                          {t.test_name} ({t.is_completed ? 'Done' : 'Pending'})
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </CardContent>
        </AceternitySpotlightCard>
      </div>
      </div>

      <PrescriptionPadModal
        open={erxModalState.open}
        onClose={() => setErxModalState({ open: false })}
        tenantId={activeTenantId}
        pharmacyName={activeTenant?.pharmacy_name || auth.tenant?.pharmacy_name}
        patients={patients}
        doctors={tenantDoctors}
        medicines={medicines}
        appointments={appointments}
        initialPatientId={erxModalState.patientId}
        initialDoctorId={erxModalState.doctorId}
        initialAppointmentId={erxModalState.appointmentId}
      />

      <DoctorConfirmModal
        appointment={confirmingAppt}
        onClose={() => setConfirmingAppt(null)}
      />
    </div>
  );
}
