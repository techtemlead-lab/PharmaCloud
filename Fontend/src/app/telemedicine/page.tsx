'use client';

import {
  ArrowRight,
  BellRing,
  Calendar,
  CalendarPlus,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  MessageSquare,
  Pencil,
  Search,
  Stethoscope,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { DoctorConfirmModal } from '@/components/telemedicine/DoctorConfirmModal';
import { PatientHistoryModal } from '@/components/telemedicine/PatientHistoryModal';
import { PrescriptionPadModal } from '@/components/telemedicine/PrescriptionPadModal';
import {
  AceternityObsidianBanner,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useCreateAppointmentMutation,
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
import type { EPrescription, TelemedicineAppointment } from '@/types/schema';

type ApptStatusFilter = 'ALL' | 'PENDING' | 'CONFIRMED' | 'COMPLETED';

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getApptStatusMeta(status: TelemedicineAppointment['booking_status']) {
  if (status === 'CONFIRMED') {
    return {
      label: 'Confirmed',
      variant: 'success' as const,
      borderLeft: 'border-l-emerald-500',
    };
  }
  if (status === 'IN_PROGRESS') {
    return {
      label: 'In Progress',
      variant: 'info' as const,
      borderLeft: 'border-l-indigo-500',
    };
  }
  if (status === 'COMPLETED') {
    return {
      label: 'Completed',
      variant: 'info' as const,
      borderLeft: 'border-l-indigo-500',
    };
  }
  if (status === 'CANCELLED' || status === 'NO_SHOW') {
    return {
      label: status === 'CANCELLED' ? 'Cancelled' : 'No Show',
      variant: 'danger' as const,
      borderLeft: 'border-l-rose-500',
    };
  }
  return {
    label: 'Pending Confirm',
    variant: 'warning' as const,
    borderLeft: 'border-l-amber-500',
  };
}

export default function TelemedicinePage() {
  const { activeTenantId, activeBranchId, activePortal } = useAppSelector(
    (state) => state.workspace
  );
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth, activePortal);
  const erxPageHref = role === 'DOCTOR' ? '/doctor/erx' : '/telemedicine/erx';

  const [apptFilter, setApptFilter] = useState<ApptStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [historyAppt, setHistoryAppt] = useState<TelemedicineAppointment | null>(null);
  const [confirmingAppt, setConfirmingAppt] = useState<TelemedicineAppointment | null>(null);
  const [isPadModalOpen, setIsPadModalOpen] = useState(false);
  const [padPatientId, setPadPatientId] = useState<string | undefined>(undefined);
  const [padDoctorId, setPadDoctorId] = useState<string | undefined>(undefined);
  const [padAppointmentId, setPadAppointmentId] = useState<string | null | undefined>(undefined);
  const [editingErx, setEditingErx] = useState<EPrescription | null>(null);
  const [showBookForm, setShowBookForm] = useState(false);
  const [bookPatient, setBookPatient] = useState('');
  const [bookDoctor, setBookDoctor] = useState('');
  const [bookDate, setBookDate] = useState('2026-12-06T15:00');
  const [bookMode, setBookMode] = useState<TelemedicineAppointment['consultation_mode']>('VIDEO');
  const [bookFee, setBookFee] = useState('500.00');

  const { data: tenantAppts = [] } = useGetAppointmentsQuery(activeTenantId);
  const { data: tenantErx = [] } = useGetEPrescriptionsQuery(activeTenantId);
  const { data: tenantPatients = [] } = useGetPatientsQuery(activeTenantId);
  const { data: tenantCourses = [] } = useGetMedicationCoursesQuery({ tenantId: activeTenantId });
  const { data: smartNotifications = [] } = useGetSmartNotificationsQuery(activeTenantId);
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const { data: tenantMedicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: tenants = [] } = useGetTenantsQuery();

  const [createAppointment, { isLoading: isBooking }] = useCreateAppointmentMutation();
  const [updateAppointmentStatus] = useUpdateAppointmentStatusMutation();
  const [markNotifRead] = useMarkStaffNotificationReadMutation();

  const doctorBookingNotifs = smartNotifications.filter(
    (n) => !n.is_read && n.notification_type === 'APPOINTMENT_BOOKED'
  );

  const tenantDoctors = users.filter((u) => u.user_type === 'DOCTOR');
  const fallbackDoctors = tenantDoctors.length > 0 ? tenantDoctors : users;
  const activeTenant = tenants.find((t) => t.id === activeTenantId) ?? tenants[0];

  const isTelemedicineLocked =
    auth.isAuthenticated &&
    auth.actorType === 'STAFF' &&
    !auth.planFeatures.includes('telemedicine');

  const handleBookAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    const patId = bookPatient || tenantPatients[0]?.id;
    const docId = bookDoctor || fallbackDoctors[0]?.id;
    if (!patId || !docId || !bookDate) {
      toast.error('Patient, doctor, and schedule time are required.');
      return;
    }
    try {
      await createAppointment({
        tenant: activeTenantId,
        branch: activeBranchId || null,
        patient: patId,
        doctor_user: docId,
        scheduled_at: new Date(bookDate).toISOString(),
        duration_minutes: 20,
        consultation_mode: bookMode,
        consultation_fee: bookFee,
      }).unwrap();
      toast.success('Telemedicine appointment booked.');
      setShowBookForm(false);
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to book appointment.';
      toast.error(msg);
    }
  };

  const pendingConfirmCount = tenantAppts.filter(
    (a) => a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED'
  ).length;
  const confirmedCount = tenantAppts.filter(
    (a) => a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS'
  ).length;
  const completedCount = tenantAppts.filter((a) => a.booking_status === 'COMPLETED').length;

  const filteredAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantAppts.filter((appt) => {
      if (
        apptFilter === 'PENDING' &&
        appt.booking_status !== 'PENDING' &&
        appt.booking_status !== 'SCHEDULED'
      ) {
        return false;
      }
      if (
        apptFilter === 'CONFIRMED' &&
        appt.booking_status !== 'CONFIRMED' &&
        appt.booking_status !== 'IN_PROGRESS'
      ) {
        return false;
      }
      if (apptFilter === 'COMPLETED' && appt.booking_status !== 'COMPLETED') {
        return false;
      }
      if (!q) return true;
      return [
        appt.patient_name,
        appt.doctor_name,
        appt.doctor_specialty,
        appt.patient_note,
        appt.doctor_note,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tenantAppts, apptFilter, searchQuery]);

  const filterPills: { key: ApptStatusFilter; label: string; count: number }[] = [
    { key: 'ALL', label: 'All', count: tenantAppts.length },
    { key: 'PENDING', label: 'Pending Confirm', count: pendingConfirmCount },
    { key: 'CONFIRMED', label: 'Confirmed', count: confirmedCount },
    { key: 'COMPLETED', label: 'Completed', count: completedCount },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* Obsidian Telemedicine Clinical Header */}
        <AceternityObsidianBanner tone="indigo">
          <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
                <Stethoscope className="h-3.5 w-3.5 text-indigo-300" />
                Appointments &amp; Consultation Queue
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                Appointments &amp; Live Queue
              </h1>
              <p className="max-w-2xl text-sm text-slate-300">
                Confirm patient slots with Google Meet links, inspect full allergy and medical history, and launch the E-Rx notepad directly from any visit.
              </p>
            </div>

            <div className="flex flex-col gap-3 xl:items-end">
              <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Total Visits
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-white">
                    {tenantAppts.length}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Pending Confirm
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                    {pendingConfirmCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Confirmed
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                    {confirmedCount}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                    Completed
                  </p>
                  <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                    {completedCount}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link href={erxPageHref}>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
                  >
                    <FileText className="h-3.5 w-3.5 text-purple-300" />
                    Issued E-Rx ({tenantErx.length})
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditingErx(null);
                    setPadPatientId(undefined);
                    setPadDoctorId(undefined);
                    setPadAppointmentId(undefined);
                    setIsPadModalOpen(true);
                  }}
                  className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
                >
                  <FileText className="h-3.5 w-3.5 text-purple-300" />
                  Write E-Rx
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowBookForm((p) => !p)}
                  className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
                >
                  {showBookForm ? <X className="h-4 w-4" /> : <CalendarPlus className="h-4 w-4" />}
                  {showBookForm ? 'Close Form' : 'Book Appointment'}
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
                  Telemedicine is gated on your current subscription plan. Upgrade to{' '}
                  <strong>Standard</strong> or <strong>Pro</strong> to unlock live backend access.
                </span>
              </div>
              <Link href="/subscriptions">
                <Button size="sm">Upgrade Plan</Button>
              </Link>
            </CardContent>
          </AceternitySpotlightCard>
        )}

        {/* Collapsible Book Appointment Panel */}
        <AnimatePresence initial={false}>
          {showBookForm && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="overflow-hidden"
            >
              <AceternitySpotlightCard className="border-purple-200 dark:border-purple-800/70">
                <CardHeader>
                  <CardTitle>Book Telemedicine Consultation</CardTitle>
                  <CardDescription>
                    Schedule a virtual appointment from the pharmacy counter
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <form
                    onSubmit={handleBookAppointment}
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="bk-pat">Patient</Label>
                      <select
                        id="bk-pat"
                        value={bookPatient || tenantPatients[0]?.id || ''}
                        onChange={(e) => setBookPatient(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      >
                        {tenantPatients.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bk-doc">Doctor</Label>
                      <select
                        id="bk-doc"
                        value={bookDoctor || fallbackDoctors[0]?.id || ''}
                        onChange={(e) => setBookDoctor(e.target.value)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      >
                        {fallbackDoctors.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.full_name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bk-dt">Scheduled At</Label>
                      <Input
                        id="bk-dt"
                        type="datetime-local"
                        value={bookDate}
                        onChange={(e) => setBookDate(e.target.value)}
                        className="focus-visible:border-purple-500"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bk-mode">Mode</Label>
                      <select
                        id="bk-mode"
                        value={bookMode}
                        onChange={(e) =>
                          setBookMode(e.target.value as TelemedicineAppointment['consultation_mode'])
                        }
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="VIDEO">VIDEO</option>
                        <option value="AUDIO">AUDIO</option>
                        <option value="CHAT">CHAT</option>
                        <option value="IN_PERSON">IN_PERSON</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="bk-fee">Fee</Label>
                      <div className="flex gap-2">
                        <Input
                          id="bk-fee"
                          value={bookFee}
                          onChange={(e) => setBookFee(e.target.value)}
                          className="focus-visible:border-purple-500"
                        />
                        <Button type="submit" disabled={isBooking}>
                          {isBooking ? '...' : 'Book'}
                        </Button>
                      </div>
                    </div>
                  </form>
                </CardContent>
              </AceternitySpotlightCard>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Doctor Appointment Booking Alerts Banner */}
        {doctorBookingNotifs.length > 0 && (
          <div className="space-y-2">
            {doctorBookingNotifs.slice(0, 3).map((notif) => (
              <div
                key={notif.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-300 bg-amber-50/90 p-3.5 text-xs shadow-xs sm:flex-row sm:items-center dark:border-amber-900/70 dark:bg-amber-950/40"
              >
                <div className="space-y-0.5">
                  <p className="flex items-center gap-2 font-bold text-amber-950 dark:text-amber-200">
                    <BellRing className="h-4 w-4 text-amber-600" />
                    {notif.title}
                  </p>
                  <p className="text-amber-900 dark:text-amber-100">{notif.message}</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => markNotifRead(notif.id)}
                >
                  Dismiss
                </Button>
              </div>
            ))}
          </div>
        )}

        {/* Search & Status Filter Toolbar */}
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900/60">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search patient, doctor, reason..."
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
              const active = apptFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setApptFilter(pill.key)}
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

        {/* CONSULTATION QUEUE */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Video className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              Consultation Queue ({filteredAppointments.length})
            </h2>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href={erxPageHref}
                className="inline-flex items-center gap-1 text-xs font-semibold text-purple-600 hover:underline dark:text-purple-400"
              >
                Issued E-Prescriptions ({tenantErx.length}) <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <Link
                href="/doctor/schedule"
                className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Weekly Schedule <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>

          {filteredAppointments.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
              <p className="font-semibold text-slate-700 dark:text-slate-200">
                No consultations match your current filter or search.
              </p>
              {(apptFilter !== 'ALL' || searchQuery.trim()) && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setApptFilter('ALL');
                    setSearchQuery('');
                  }}
                >
                  Reset Filters
                </Button>
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
              {/* Desktop Column Header Row */}
              <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <div className="col-span-2">Patient &amp; Doctor</div>
                <div className="col-span-2">Schedule &amp; Mode</div>
                <div className="col-span-2">Reason &amp; Notes</div>
                <div className="col-span-2">Fee &amp; Status</div>
                <div className="col-span-4 text-right">Actions</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAppointments.map((appt) => {
                  const linkedErx = tenantErx.find((e) => e.appointment === appt.id) ?? null;
                  const statusMeta = getApptStatusMeta(appt.booking_status);
                  const canManageVisit =
                    appt.booking_status !== 'COMPLETED' && appt.booking_status !== 'CANCELLED';

                  return (
                    <div
                      key={appt.id}
                      className={`border-l-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/20 ${statusMeta.borderLeft}`}
                    >
                      {/* Main Horizontal Consultation Row */}
                      <div className="grid grid-cols-1 items-center gap-3 px-4 py-3 text-xs lg:grid-cols-12">
                        {/* Patient & Doctor */}
                        <div className="flex min-w-0 items-center gap-2.5 lg:col-span-2">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-purple-50 font-display text-xs font-bold text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                            {getInitials(appt.patient_name)}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                              {appt.patient_name}
                            </p>
                            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                              {appt.doctor_name}
                              {appt.doctor_specialty ? ` · ${appt.doctor_specialty}` : ''}
                            </p>
                          </div>
                        </div>

                        {/* Schedule & Mode */}
                        <div className="space-y-1 lg:col-span-2">
                          <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                            <Calendar className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                            <span className="truncate">
                              {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')}
                            </span>
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3 w-3" />
                              {appt.consultation_mode} ({appt.duration_minutes}m)
                            </span>
                            {appt.meeting_room_url && (
                              <a
                                href={appt.meeting_room_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-1.5 py-0.5 font-semibold text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300"
                              >
                                <Video className="h-3 w-3" />
                                Meet
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            )}
                          </div>
                        </div>

                        {/* Reason & Notes */}
                        <div className="min-w-0 space-y-0.5 lg:col-span-2">
                          {appt.patient_note ? (
                            <p className="truncate text-slate-700 dark:text-slate-200">
                              {appt.patient_note}
                            </p>
                          ) : (
                            <p className="text-slate-400">—</p>
                          )}
                          {appt.doctor_note && (
                            <p className="truncate text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                              Note: {appt.doctor_note}
                            </p>
                          )}
                        </div>

                        {/* Fee & Status */}
                        <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2 lg:flex-col lg:items-start lg:gap-1">
                          <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-white">
                            {formatCurrency(appt.consultation_fee)}
                          </span>
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                            {linkedErx && (
                              <Badge variant="info" className="text-[10px]">
                                E-Rx Issued
                              </Badge>
                            )}
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-4 lg:flex-nowrap lg:justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-label={`Open clinical history for ${appt.patient_name}`}
                            onClick={() => setHistoryAppt(appt)}
                            className="px-2.5"
                          >
                            <UserRound className="h-3.5 w-3.5 text-purple-600 dark:text-purple-400" />
                            History
                          </Button>
                          <Link
                            href={`/chat?patient=${encodeURIComponent(appt.patient)}&doctor=${encodeURIComponent(appt.doctor_user)}`}
                          >
                            <Button type="button" size="sm" variant="outline" className="px-2.5">
                              <MessageSquare className="h-3.5 w-3.5 text-purple-600" />
                              Chat
                            </Button>
                          </Link>
                          {linkedErx ? (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setEditingErx(linkedErx);
                                setIsPadModalOpen(true);
                              }}
                              className="bg-indigo-600 px-2.5 text-white hover:bg-indigo-500"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              Edit E-Rx
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                setEditingErx(null);
                                setPadPatientId(appt.patient);
                                setPadDoctorId(appt.doctor_user);
                                setPadAppointmentId(appt.id);
                                setIsPadModalOpen(true);
                              }}
                              className="bg-purple-600 px-2.5 text-white hover:bg-purple-500 dark:bg-purple-600 dark:hover:bg-purple-500"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              Write E-Rx
                            </Button>
                          )}
                          {canManageVisit && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmingAppt(appt)}
                              className="px-2.5"
                            >
                              <Video className="h-3.5 w-3.5 text-purple-600" />
                              {appt.booking_status === 'CONFIRMED' ? 'Edit Meet' : 'Confirm'}
                            </Button>
                          )}
                          {canManageVisit && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await updateAppointmentStatus({
                                  id: appt.id,
                                  booking_status: 'COMPLETED',
                                }).unwrap();
                                toast.success('Consultation marked completed.');
                              }}
                              className="px-2.5"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Complete
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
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
        initialPatientId={padPatientId}
        initialDoctorId={padDoctorId}
        initialAppointmentId={padAppointmentId}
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

      <DoctorConfirmModal
        appointment={confirmingAppt}
        onClose={() => setConfirmingAppt(null)}
      />

      <PatientHistoryModal
        appointment={historyAppt}
        patient={
          historyAppt ? tenantPatients.find((p) => p.id === historyAppt.patient) ?? null : null
        }
        courses={
          historyAppt ? tenantCourses.filter((c) => c.patient === historyAppt.patient) : []
        }
        prescriptions={
          historyAppt ? tenantErx.filter((e) => e.patient === historyAppt.patient) : []
        }
        onClose={() => setHistoryAppt(null)}
        onWriteErx={
          historyAppt
            ? () => {
                const target = historyAppt;
                setHistoryAppt(null);
                setEditingErx(null);
                setPadPatientId(target.patient);
                setPadDoctorId(target.doctor_user);
                setPadAppointmentId(target.id);
                setIsPadModalOpen(true);
              }
            : undefined
        }
        onEditErx={(erx) => {
          setHistoryAppt(null);
          setEditingErx(erx);
          setIsPadModalOpen(true);
        }}
      />
    </div>
  );
}
