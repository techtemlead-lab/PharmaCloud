'use client';

import {
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Settings2,
  Video,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import { DoctorConfirmModal } from '@/components/telemedicine/DoctorConfirmModal';
import { AceternityObsidianBanner, AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetAppointmentsQuery,
  useGetUsersQuery,
  useUpdateAppointmentStatusMutation,
} from '@/store/api/pharmacyApi';
import type { TelemedicineAppointment } from '@/types/schema';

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

const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export default function DoctorSchedulePage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);
  const [confirmingAppt, setConfirmingAppt] = useState<TelemedicineAppointment | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'PENDING' | 'CONFIRMED' | 'COMPLETED'
  >('ALL');

  const { data: appointments = [], isLoading } = useGetAppointmentsQuery(activeTenantId);
  const { data: users = [] } = useGetUsersQuery(activeTenantId);
  const [updateAppointmentStatus] = useUpdateAppointmentStatusMutation();

  const authUserId = String(auth.user?.id || '');
  const doctorProfile =
    users.find((u) => u.id === authUserId && u.user_type === 'DOCTOR') ??
    users.find((u) => u.user_type === 'DOCTOR');

  const weeklyGrid = useMemo(() => {
    const allowed = new Set(
      (doctorProfile?.available_days || 'Sun,Mon,Tue,Wed,Thu')
        .split(',')
        .map((d) => d.trim().toLowerCase().slice(0, 3))
        .filter(Boolean)
    );
    return WEEK_DAYS.map((day) => {
      const count = appointments.filter((a) => {
        const dt = new Date(a.scheduled_at);
        if (Number.isNaN(dt.getTime())) return false;
        const wk = dt.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
        return wk.toLowerCase() === day.toLowerCase();
      }).length;
      return {
        day,
        open: allowed.has(day.toLowerCase()),
        count,
      };
    });
  }, [appointments, doctorProfile?.available_days]);

  const matchesSelectedDay = (scheduledAt: string) => {
    if (!selectedDay) return true;
    const dt = new Date(scheduledAt);
    if (Number.isNaN(dt.getTime())) return false;
    const wk = dt.toLocaleDateString('en-US', { weekday: 'short' }).slice(0, 3);
    return wk.toLowerCase() === selectedDay.toLowerCase();
  };

  const pendingAppts = appointments.filter(
    (a) =>
      (a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED') &&
      matchesSelectedDay(a.scheduled_at)
  );
  const confirmedAppts = appointments.filter(
    (a) =>
      (a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS') &&
      matchesSelectedDay(a.scheduled_at)
  );
  const completedAppts = appointments.filter(
    (a) => a.booking_status === 'COMPLETED' && matchesSelectedDay(a.scheduled_at)
  );
  const dayScopedAppts = appointments.filter((a) => matchesSelectedDay(a.scheduled_at));
  const filteredAppts = dayScopedAppts.filter((a) => {
    if (statusFilter === 'PENDING') {
      return a.booking_status === 'PENDING' || a.booking_status === 'SCHEDULED';
    }
    if (statusFilter === 'CONFIRMED') {
      return a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS';
    }
    if (statusFilter === 'COMPLETED') {
      return a.booking_status === 'COMPLETED';
    }
    return true;
  });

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
      <AceternityObsidianBanner tone="indigo">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-indigo-200 backdrop-blur-md">
              <CalendarClock className="h-3.5 w-3.5 text-indigo-300" />
              Weekly Clinic Schedule
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Schedule &amp; Consultation Calendar
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Active clinic days ({doctorProfile?.available_days || 'Sun–Thu'}) ·{' '}
              {formatHourRange(doctorProfile?.slot_start_hour, doctorProfile?.slot_end_hour)} ·{' '}
              Standard Fee {formatCurrency(doctorProfile?.consultation_fee || '500.00')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="grid grid-cols-3 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {pendingAppts.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Confirmed</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {confirmedAppts.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Completed</p>
                <p className="font-display mt-0.5 text-sm font-bold text-indigo-200">
                  {completedAppts.length}
                </p>
              </div>
            </div>

            <Link href="/doctor/profile">
              <Button size="sm" className="bg-white font-semibold text-slate-950 hover:bg-slate-100">
                <Settings2 className="h-4 w-4" />
                Edit Clinic Hours
              </Button>
            </Link>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* 7-Day Weekly Clinic Grid */}
      <AceternitySpotlightCard>
        <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4 text-purple-600 dark:text-purple-400" />
              7-Day Clinic Availability Matrix
            </CardTitle>
            <CardDescription>
              Patients can book free 30-minute slots on your Open days during{' '}
              {formatHourRange(doctorProfile?.slot_start_hour, doctorProfile?.slot_end_hour)} · Click a day to filter visits
            </CardDescription>
          </div>
          {selectedDay && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setSelectedDay(null)}
            >
              All Days
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {weeklyGrid.map((item) => {
              const isSelected = selectedDay === item.day;
              return (
                <button
                  key={item.day}
                  type="button"
                  onClick={() => setSelectedDay((prev) => (prev === item.day ? null : item.day))}
                  className={`cursor-pointer rounded-2xl border p-3.5 text-left text-xs transition ${
                    item.open
                      ? 'border-emerald-200 bg-emerald-50/70 hover:border-emerald-300 dark:border-emerald-900/60 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-slate-50/70 opacity-85 hover:opacity-100 dark:border-slate-800 dark:bg-slate-900/40'
                  } ${
                    isSelected
                      ? 'ring-2 ring-indigo-600 ring-offset-2 dark:ring-offset-slate-950'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                      {item.day}
                    </span>
                    <Badge variant={item.open ? 'success' : 'outline'}>
                      {item.open ? 'Open' : 'Off'}
                    </Badge>
                  </div>
                  <p className="mt-2 flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                    <Clock className="h-3 w-3 shrink-0" />
                    {item.open
                      ? formatHourRange(doctorProfile?.slot_start_hour, doctorProfile?.slot_end_hour)
                      : 'No clinic'}
                  </p>
                  <p className="mt-1.5 text-[11px] font-semibold text-purple-700 dark:text-purple-300">
                    {item.count} visit(s) logged
                  </p>
                </button>
              );
            })}
          </div>
        </CardContent>
      </AceternitySpotlightCard>

      {/* Scheduled Consultations Full-Width Row View */}
      <div className="space-y-3">
        <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Scheduled Consultations ({filteredAppts.length})
            </h2>
            {selectedDay && (
              <Badge variant="info">{selectedDay} only</Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { key: 'ALL' as const, label: `All (${dayScopedAppts.length})` },
              { key: 'PENDING' as const, label: `Pending (${pendingAppts.length})` },
              { key: 'CONFIRMED' as const, label: `Confirmed (${confirmedAppts.length})` },
              { key: 'COMPLETED' as const, label: `Completed (${completedAppts.length})` },
            ].map((pill) => (
              <button
                key={pill.key}
                type="button"
                onClick={() => setStatusFilter(pill.key)}
                className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === pill.key
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {filteredAppts.length === 0 ? (
          <div className="flex flex-col items-center gap-2.5 rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              No scheduled consultations match this filter.
            </p>
            {(selectedDay || statusFilter !== 'ALL') && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSelectedDay(null);
                  setStatusFilter('ALL');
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
              <div className="col-span-2">Patient</div>
              <div className="col-span-3">Schedule &amp; Mode</div>
              <div className="col-span-2">Patient Note</div>
              <div className="col-span-2">Fee &amp; Status</div>
              <div className="col-span-3 text-right">Actions</div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredAppts.map((appt) => {
                const isConfirmed =
                  appt.booking_status === 'CONFIRMED' || appt.booking_status === 'IN_PROGRESS';
                const isPending =
                  appt.booking_status === 'PENDING' || appt.booking_status === 'SCHEDULED';
                const isCompleted = appt.booking_status === 'COMPLETED';
                const isCancelled =
                  appt.booking_status === 'CANCELLED' || appt.booking_status === 'NO_SHOW';
                const borderLeft = isConfirmed
                  ? 'border-l-emerald-500'
                  : isCompleted
                    ? 'border-l-indigo-500'
                    : isCancelled
                      ? 'border-l-rose-500'
                      : 'border-l-amber-500';
                const canManage = !isCompleted && !isCancelled;

                return (
                  <div
                    key={appt.id}
                    className={`border-l-4 transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/20 ${borderLeft}`}
                  >
                    <div className="grid grid-cols-1 items-center gap-3 px-4 py-3 text-xs lg:grid-cols-12">
                      {/* Patient */}
                      <div className="min-w-0 lg:col-span-2">
                        <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                          {appt.patient_name}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {appt.doctor_name}
                        </p>
                      </div>

                      {/* Schedule & Mode */}
                      <div className="space-y-0.5 lg:col-span-3">
                        <p className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                          <Calendar className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                          <span className="truncate">
                            {formatDate(appt.scheduled_at, 'dd MMM yyyy, hh:mm a')}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {appt.consultation_mode} ({appt.duration_minutes}m)
                        </p>
                      </div>

                      {/* Patient Note */}
                      <div className="min-w-0 lg:col-span-2">
                        {appt.patient_note ? (
                          <p className="truncate text-slate-700 dark:text-slate-200">
                            {appt.patient_note}
                          </p>
                        ) : (
                          <p className="text-slate-400">—</p>
                        )}
                      </div>

                      {/* Fee & Status */}
                      <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2 lg:flex-col lg:items-start lg:gap-1">
                        <span className="font-mono font-bold text-slate-900 tabular-nums dark:text-white">
                          {formatCurrency(appt.consultation_fee)}
                        </span>
                        <Badge
                          variant={
                            isConfirmed
                              ? 'success'
                              : isPending
                                ? 'warning'
                                : isCompleted
                                  ? 'info'
                                  : 'danger'
                          }
                        >
                          {isPending ? 'Pending Confirm' : appt.booking_status}
                        </Badge>
                      </div>

                      {/* Actions */}
                      <div className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-3 lg:flex-nowrap lg:justify-end">
                        {canManage && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmingAppt(appt)}
                            className="px-2.5"
                          >
                            <Video className="h-3.5 w-3.5 text-purple-600" />
                            {isConfirmed ? 'Edit Meet' : 'Confirm'}
                          </Button>
                        )}
                        {appt.meeting_room_url && (
                          <a
                            href={appt.meeting_room_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-purple-50 px-2.5 font-semibold text-purple-700 hover:bg-purple-100 dark:bg-purple-950/60 dark:text-purple-300"
                          >
                            Meet <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                        {canManage && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              await updateAppointmentStatus({
                                id: appt.id,
                                booking_status: 'COMPLETED',
                              }).unwrap();
                              toast.success(
                                `Marked ${appt.patient_name} consultation completed.`
                              );
                            }}
                            className="px-2.5"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                            Complete
                          </Button>
                        )}
                        <Link href="/doctor/erx">
                          <Button type="button" size="sm" variant="outline" className="px-2.5">
                            <FileText className="h-3.5 w-3.5 text-purple-600" />
                            E-Rx
                          </Button>
                        </Link>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <DoctorConfirmModal
        appointment={confirmingAppt}
        onClose={() => setConfirmingAppt(null)}
      />
    </div>
  );
}
