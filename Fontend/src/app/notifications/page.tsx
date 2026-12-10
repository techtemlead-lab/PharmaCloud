'use client';

import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  FileText,
  Info,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  findPrescriptionForAppointment,
  PatientPrescriptionModal,
} from '@/components/patient/PatientPrescriptionModal';
import { AceternityObsidianBanner, AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';
import {
  classifyNotification,
  getNotificationTargetHref,
  type NotificationSeverity,
} from '@/lib/notifications';
import { getEffectivePortalRole } from '@/lib/rbac';
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  useGetSmartNotificationsQuery,
  useMarkStaffNotificationReadMutation,
  usePatientMarkNotificationReadMutation,
} from '@/store/api/pharmacyApi';
import type { EPrescription, TelemedicineAppointment } from '@/types/schema';

type SeverityFilter = 'ALL' | NotificationSeverity;
type ReadFilter = 'ALL' | 'UNREAD' | 'READ';

export default function NotificationsCenterPage() {
  const { activeTenantId, activePortal } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);
  const role = getEffectivePortalRole(auth, activePortal);
  const isPatient = role === 'PATIENT';

  const { data: patientOverview, isLoading: isLoadingPatient } =
    useGetPatientPortalOverviewQuery(undefined, {
      skip: !isPatient,
    });
  const { data: staffNotifications = [], isLoading: isLoadingStaff } =
    useGetSmartNotificationsQuery(
      role === 'SUPER_ADMIN' ? undefined : activeTenantId,
      {
        skip: isPatient || (role !== 'SUPER_ADMIN' && !activeTenantId),
        refetchOnMountOrArgChange: true,
      }
    );

  const [markStaffRead, { isLoading: isMarkingStaff }] =
    useMarkStaffNotificationReadMutation();
  const [markPatientRead, { isLoading: isMarkingPatient }] =
    usePatientMarkNotificationReadMutation();
  const { wsConnected, markReadViaWs } = useRealtimeNotifications();

  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('ALL');
  const [readFilter, setReadFilter] = useState<ReadFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [modalState, setModalState] = useState<{
    prescription: EPrescription | null;
    appointment: TelemedicineAppointment | null;
  } | null>(null);

  const notifications = useMemo(
    () =>
      isPatient ? (patientOverview?.notifications ?? []) : staffNotifications,
    [isPatient, patientOverview?.notifications, staffNotifications]
  );

  const classified = useMemo(
    () =>
      notifications.map((notif) => ({
        notif,
        meta: classifyNotification(notif),
      })),
    [notifications]
  );

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.is_read).length,
    [notifications]
  );
  const readCount = notifications.length - unreadCount;

  const severityCounts = useMemo(() => {
    let confirmed = 0;
    let warning = 0;
    let danger = 0;
    let info = 0;
    for (const item of classified) {
      if (item.meta.severity === 'CONFIRMED') confirmed += 1;
      else if (item.meta.severity === 'WARNING') warning += 1;
      else if (item.meta.severity === 'DANGER') danger += 1;
      else info += 1;
    }
    return { confirmed, warning, danger, info };
  }, [classified]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return classified.filter(({ notif, meta }) => {
      if (severityFilter !== 'ALL' && meta.severity !== severityFilter) {
        return false;
      }
      if (readFilter === 'UNREAD' && notif.is_read) return false;
      if (readFilter === 'READ' && !notif.is_read) return false;
      if (!q) return true;
      return [
        notif.title,
        notif.message,
        notif.patient_name,
        notif.tenant_name,
        meta.typeLabel,
        meta.label,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [classified, severityFilter, readFilter, searchQuery]);

  const isLoading = isPatient ? isLoadingPatient : isLoadingStaff;
  const isMarking = isMarkingStaff || isMarkingPatient;

  const handleMarkRead = async (id: string) => {
    markReadViaWs(id);
    try {
      if (isPatient) {
        await markPatientRead(id).unwrap();
      } else {
        await markStaffRead(id).unwrap();
      }
      toast.success('Notification marked as read.');
    } catch {
      toast.error('Could not mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.is_read);
    if (unread.length === 0) return;
    try {
      for (const n of unread) {
        markReadViaWs(n.id);
      }
      if (isPatient) {
        await Promise.all(unread.map((n) => markPatientRead(n.id).unwrap()));
      } else {
        await Promise.all(unread.map((n) => markStaffRead(n.id).unwrap()));
      }
      toast.success(`Marked ${unread.length} notification(s) as read.`);
    } catch {
      toast.error('Could not mark all notifications as read.');
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-16 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  const profile = patientOverview?.profiles[0] ?? null;
  const ePrescriptions = patientOverview?.e_prescriptions ?? [];
  const appointments = patientOverview?.appointments ?? [];
  const doctors = patientOverview?.doctors ?? [];

  const severityPills: {
    key: SeverityFilter;
    label: string;
    count: number;
    icon: typeof Bell;
    activeClass: string;
    idleClass: string;
  }[] = [
    {
      key: 'ALL',
      label: 'All',
      count: notifications.length,
      icon: Bell,
      activeClass: 'bg-indigo-600 text-white shadow-xs',
      idleClass:
        'bg-slate-100 text-slate-700 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700',
    },
    {
      key: 'CONFIRMED',
      label: 'Confirmed',
      count: severityCounts.confirmed,
      icon: CheckCircle2,
      activeClass: 'bg-emerald-600 text-white shadow-xs',
      idleClass:
        'border border-emerald-200 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300',
    },
    {
      key: 'WARNING',
      label: 'Warning',
      count: severityCounts.warning,
      icon: AlertTriangle,
      activeClass: 'bg-amber-500 text-white shadow-xs',
      idleClass:
        'border border-amber-200 bg-amber-50/80 text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300',
    },
    {
      key: 'DANGER',
      label: 'Danger',
      count: severityCounts.danger,
      icon: AlertOctagon,
      activeClass: 'bg-rose-600 text-white shadow-xs',
      idleClass:
        'border border-rose-200 bg-rose-50/80 text-rose-800 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300',
    },
    {
      key: 'INFO',
      label: 'Info',
      count: severityCounts.info,
      icon: Info,
      activeClass: 'bg-indigo-600 text-white shadow-xs',
      idleClass:
        'border border-indigo-200 bg-indigo-50/80 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-900/60 dark:bg-indigo-950/30 dark:text-indigo-300',
    },
  ];

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
                <Bell className="h-3.5 w-3.5 text-purple-300" />
                Alerts &amp; Activity Feed
              </span>
              {wsConnected && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-200">
                  <Sparkles className="h-3 w-3" />
                  Live Updates Active
                </span>
              )}
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {role === 'SUPER_ADMIN' ? 'SaaS Notifications Center' : 'Notifications Center'}
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              {role === 'SUPER_ADMIN'
                ? 'Track pharmacy subscription payments, new tenant signups, and platform-level SaaS alerts.'
                : 'Filter every alert by Confirmed, Warning, Danger, or Info status, jump straight to appointments and prescriptions, or clear unread items in one click.'}
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Total</p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">
                  {notifications.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Unread</p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {unreadCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Confirmed</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {severityCounts.confirmed}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Warn &amp; Danger
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-rose-300">
                  {severityCounts.warning + severityCounts.danger}
                </p>
              </div>
            </div>

            {unreadCount > 0 && (
              <Button
                type="button"
                size="sm"
                disabled={isMarking}
                onClick={handleMarkAllRead}
                className="bg-white font-semibold text-slate-950 hover:bg-slate-100"
              >
                <CheckCheck className="h-4 w-4" />
                Mark All Read ({unreadCount})
              </Button>
            )}
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Filter & Search Toolbar */}
      <div className="space-y-3 rounded-2xl border border-slate-200/85 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900/70">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          {/* Severity Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {severityPills.map((pill) => {
              const Icon = pill.icon;
              const isActive = severityFilter === pill.key;
              return (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setSeverityFilter(pill.key)}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    isActive ? pill.activeClass : pill.idleClass
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-white/80 text-slate-700 dark:bg-slate-900/80 dark:text-slate-200'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            {/* Read Status Toggle */}
            <div className="flex shrink-0 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
              {(
                [
                  { key: 'ALL', label: `All (${notifications.length})` },
                  { key: 'UNREAD', label: `Unread (${unreadCount})` },
                  { key: 'READ', label: `Read (${readCount})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setReadFilter(opt.key)}
                  className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold transition ${
                    readFilter === opt.key
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, message, category..."
                className="h-9 pr-8 pl-9 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  aria-label="Clear notification search"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Notifications List */}
      {filteredItems.length === 0 ? (
        <AceternitySpotlightCard>
          <CardContent className="flex flex-col items-center gap-3 py-14 text-center text-xs text-slate-500 dark:text-slate-400">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-300">
              <Bell className="h-6 w-6" />
            </div>
            <div className="space-y-1">
              <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                {notifications.length === 0
                  ? "You're all caught up!"
                  : 'No notifications match your filters'}
              </p>
              <p>
                {notifications.length === 0
                  ? role === 'SUPER_ADMIN'
                    ? 'Subscription payments, new pharmacy registrations, and platform SaaS alerts will appear here in real time.'
                    : 'New appointment confirmations, E-Rx alerts, dose reminders, and pharmacy updates will appear here in real time.'
                  : 'Try clearing the search query or switching severity / read status filters.'}
              </p>
            </div>
            {(severityFilter !== 'ALL' || readFilter !== 'ALL' || searchQuery.trim()) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => {
                  setSeverityFilter('ALL');
                  setReadFilter('ALL');
                  setSearchQuery('');
                }}
              >
                Reset Filters
              </Button>
            )}
          </CardContent>
        </AceternitySpotlightCard>
      ) : (
        <div className="space-y-3">
          {filteredItems.map(({ notif, meta }) => {
            const borderTone =
              meta.severity === 'CONFIRMED'
                ? 'border-l-emerald-500'
                : meta.severity === 'WARNING'
                  ? 'border-l-amber-500'
                  : meta.severity === 'DANGER'
                    ? 'border-l-rose-600'
                    : 'border-l-indigo-500';

            const iconWrap =
              meta.severity === 'CONFIRMED'
                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-300'
                : meta.severity === 'WARNING'
                  ? 'bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-300'
                  : meta.severity === 'DANGER'
                    ? 'bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-300'
                    : 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300';

            const SeverityIcon =
              meta.severity === 'CONFIRMED'
                ? CheckCircle2
                : meta.severity === 'WARNING'
                  ? AlertTriangle
                  : meta.severity === 'DANGER'
                    ? AlertOctagon
                    : Info;

            const targetHref = getNotificationTargetHref(notif, role);
            const confirmedAppt =
              isPatient && notif.notification_type === 'APPOINTMENT_CONFIRMED'
                ? appointments.find(
                    (a) =>
                      a.booking_status === 'CONFIRMED' || a.booking_status === 'IN_PROGRESS'
                  ) ?? null
                : null;

            return (
              <div
                key={notif.id}
                className={`rounded-2xl border border-l-4 p-4 transition-shadow hover:shadow-sm ${borderTone} ${
                  notif.is_read
                    ? 'border-slate-200/80 bg-white/85 dark:border-slate-800 dark:bg-slate-900/60'
                    : 'border-purple-200/90 bg-white shadow-2xs dark:border-purple-900/70 dark:bg-slate-900/90'
                }`}
              >
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <div
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${iconWrap}`}
                    >
                      <SeverityIcon className="h-4.5 w-4.5" />
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant={meta.badgeVariant}>{meta.label}</Badge>
                        <Badge variant="outline">{meta.typeLabel}</Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {notif.channel}
                        </Badge>
                        {!notif.is_read && <Badge variant="warning">New</Badge>}
                        {(role === 'SUPER_ADMIN' || !notif.patient_name) && notif.tenant_name && (
                          <span className="rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                            Pharmacy: {notif.tenant_name}
                          </span>
                        )}
                        {!isPatient && notif.patient_name && (
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            Patient: {notif.patient_name}
                          </span>
                        )}
                        <span className="text-[11px] text-slate-400">
                          · {formatDate(notif.created_at, 'dd MMM yyyy, hh:mm a')}
                        </span>
                      </div>

                      <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {notif.title}
                      </h2>
                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {notif.message}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:pt-1">
                    {isPatient &&
                      notif.notification_type === 'ERX_ISSUED' &&
                      ePrescriptions[0] && (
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
                    {isPatient && confirmedAppt && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() =>
                          setModalState({
                            prescription: findPrescriptionForAppointment(
                              confirmedAppt,
                              ePrescriptions
                            ),
                            appointment: confirmedAppt,
                          })
                        }
                        className="bg-indigo-600 text-white hover:bg-indigo-500"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        View Prescription
                      </Button>
                    )}
                    <Link href={targetHref}>
                      <Button type="button" size="sm" variant="outline">
                        Open Section
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                    {!notif.is_read && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={isMarking}
                        onClick={() => handleMarkRead(notif.id)}
                      >
                        Mark Read
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {isPatient && (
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
      )}
    </div>
  );
}
