'use client';

import {
  AlarmClock,
  Bell,
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  Coffee,
  Moon,
  Pill,
  Settings2,
  ShoppingBag,
  Sun,
  Utensils,
  X,
  XCircle,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  buildTodayDoseCards,
  DEFAULT_DOSE_SCHEDULE_PREFS,
  resolveDoseSchedulePrefs,
  type TodayDoseCardItem,
} from '@/lib/doseSchedule';
import { formatDate, getDefaultDoseSlot } from '@/lib/utils';
import {
  useGetPatientPortalOverviewQuery,
  usePatientEvaluateDoseScheduleMutation,
  usePatientLogDoseMutation,
  usePatientMarkNotificationReadMutation,
  usePatientUpdateDoseScheduleMutation,
} from '@/store/api/pharmacyApi';
import type { DoseSchedulePrefs, DoseSlot, MedicationCourse } from '@/types/schema';

type ValidDoseSlot = 'MORNING' | 'AFTERNOON' | 'NIGHT';

function normalizeValidSlot(slot: DoseSlot): ValidDoseSlot {
  if (slot === 'AFTERNOON') return 'AFTERNOON';
  if (slot === 'NIGHT' || slot === 'EVENING') return 'NIGHT';
  return 'MORNING';
}

function getAdherencePct(course: MedicationCourse): number | null {
  if (typeof course.adherence_pct === 'number') return course.adherence_pct;
  const total = course.taken_count + course.missed_count;
  if (total <= 0) return null;
  return Math.round((course.taken_count / total) * 100);
}

function formatCountdown(mins: number): string {
  if (mins <= 0) return 'now';
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function MealSettingsModal({
  open,
  initialPrefs,
  onClose,
  onSave,
  isSaving,
}: {
  open: boolean;
  initialPrefs: DoseSchedulePrefs;
  onClose: () => void;
  onSave: (prefs: DoseSchedulePrefs) => Promise<void>;
  isSaving: boolean;
}) {
  const [form, setForm] = useState<DoseSchedulePrefs>(initialPrefs);

  useEffect(() => {
    if (open) {
      setForm(initialPrefs);
    }
  }, [open, initialPrefs]);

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

  const handleTestAlert = async () => {
    toast.info('Meal Dose Reminder Test: Time for your After-Lunch medicine (Confirm within window).');
    if (typeof window !== 'undefined' && 'Notification' in window) {
      let perm = Notification.permission;
      if (perm === 'default') {
        perm = await Notification.requestPermission();
      }
      if (perm === 'granted') {
        new Notification('PharmaCloud Meal Dose Reminder', {
          body: 'Sample reminder: Please confirm your scheduled meal-time medicine.',
        });
      }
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
            aria-label="Meal Times and Auto-Notification Settings"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                  <Settings2 className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                    Meal Times &amp; Auto-Miss Rules
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Sync Before/After Meal reminders and automatic missed-dose cutoff
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={onClose}
                aria-label="Close meal settings modal"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await onSave(form);
                onClose();
              }}
              className="space-y-4 p-5 text-xs"
            >
              {/* Daily Meal Times */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Daily Meal Times
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="meal-breakfast">Breakfast</Label>
                    <Input
                      id="meal-breakfast"
                      type="time"
                      value={form.breakfast_time}
                      onChange={(e) => setForm((f) => ({ ...f, breakfast_time: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="meal-lunch">Lunch</Label>
                    <Input
                      id="meal-lunch"
                      type="time"
                      value={form.lunch_time}
                      onChange={(e) => setForm((f) => ({ ...f, lunch_time: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="meal-dinner">Dinner</Label>
                    <Input
                      id="meal-dinner"
                      type="time"
                      value={form.dinner_time}
                      onChange={(e) => setForm((f) => ({ ...f, dinner_time: e.target.value }))}
                    />
                  </div>
                </div>
              </div>

              {/* Meal Offsets & Auto-Miss Cutoff Window */}
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Before/After Meal Offsets &amp; Cutoff Window
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="offset-before">Before Meal (min)</Label>
                    <Input
                      id="offset-before"
                      type="number"
                      min={5}
                      max={90}
                      value={form.before_meal_offset_mins}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          before_meal_offset_mins: Math.max(5, Math.min(90, Number(e.target.value) || 20)),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="offset-after">After Meal (min)</Label>
                    <Input
                      id="offset-after"
                      type="number"
                      min={5}
                      max={90}
                      value={form.after_meal_offset_mins}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          after_meal_offset_mins: Math.max(5, Math.min(90, Number(e.target.value) || 20)),
                        }))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="grace-window">Auto-Miss After (min)</Label>
                    <Input
                      id="grace-window"
                      type="number"
                      min={10}
                      max={180}
                      value={form.grace_window_mins}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          grace_window_mins: Math.max(10, Math.min(180, Number(e.target.value) || 45)),
                        }))
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Automation Toggles */}
              <div className="space-y-2.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Auto-Mark Missed After Deadline
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Automatically logs MISSED if Before/After Meal confirmation is skipped past the cutoff window.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.auto_miss_enabled}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, auto_miss_enabled: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-purple-600"
                  />
                </label>

                <div className="border-t border-slate-200/70 dark:border-slate-700/70" />

                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900 dark:text-white">
                      Auto Meal &amp; Dose Notifications
                    </p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Send automatic in-app &amp; browser alerts when meal doses become due or auto-missed.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={form.auto_notify_enabled}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, auto_notify_enabled: e.target.checked }))
                    }
                    className="h-4 w-4 rounded accent-purple-600"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <Button type="button" size="sm" variant="outline" onClick={handleTestAlert}>
                  <BellRing className="h-3.5 w-3.5" />
                  Send Test Alert
                </Button>
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline" onClick={onClose}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSaving}
                    className="bg-purple-600 font-semibold text-white hover:bg-purple-500"
                  >
                    {isSaving ? 'Saving...' : 'Save Schedule Rules'}
                  </Button>
                </div>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export default function PatientCoursesPage() {
  const { data: overview, isLoading } = useGetPatientPortalOverviewQuery();
  const [logDose, { isLoading: isLoggingDose }] = usePatientLogDoseMutation();
  const [updateDoseSchedule, { isLoading: isSavingPrefs }] =
    usePatientUpdateDoseScheduleMutation();
  const [evaluateDoseSchedule] = usePatientEvaluateDoseScheduleMutation();
  const [markNotificationRead] = usePatientMarkNotificationReadMutation();

  const [doseSlot, setDoseSlot] = useState<ValidDoseSlot>('MORNING');
  const [courseFilter, setCourseFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED'>('ALL');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [now, setNow] = useState<Date>(() => new Date());
  const [notifPerm, setNotifPerm] = useState<string>('default');

  const notifiedKeysRef = useRef<Set<string>>(new Set());
  const evaluatedMissKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setDoseSlot(normalizeValidSlot(getDefaultDoseSlot()));
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setNotifPerm(Notification.permission);
    }
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const prefs = useMemo(
    () =>
      resolveDoseSchedulePrefs(
        overview?.account?.dose_schedule_prefs ?? DEFAULT_DOSE_SCHEDULE_PREFS
      ),
    [overview?.account?.dose_schedule_prefs]
  );

  const courses = overview?.courses ?? [];

  const todayDoseCards = useMemo(
    () => buildTodayDoseCards(courses, prefs, now),
    [courses, prefs, now]
  );

  // Live Auto-Notification & Auto-Miss Engine Loop
  useEffect(() => {
    if (!overview || todayDoseCards.length === 0) return;

    const overdueUnlogged: TodayDoseCardItem[] = [];

    todayDoseCards.forEach((card) => {
      // 1) Fire auto-notification when inside due / grace window & unconfirmed
      if (
        prefs.auto_notify_enabled &&
        !card.log &&
        (card.state === 'DUE_NOW' || card.state === 'GRACE_WINDOW') &&
        !notifiedKeysRef.current.has(card.key)
      ) {
        notifiedKeysRef.current.add(card.key);
        const bodyMsg = `${card.course.medicine_name} (${card.mealLabel} · ${card.dueTimeStr}). Confirm before ${card.deadlineTimeStr} to avoid auto-miss.`;
        toast.info(bodyMsg);
        if (
          typeof window !== 'undefined' &&
          'Notification' in window &&
          Notification.permission === 'granted'
        ) {
          new Notification(`Meal Dose Due: ${card.course.medicine_name}`, {
            body: bodyMsg,
          });
        }
      }

      // 2) Detect unconfirmed doses that crossed the deadline for server-side auto-miss
      if (
        prefs.auto_miss_enabled &&
        !card.log &&
        now.getTime() > card.deadlineDateObj.getTime() &&
        !evaluatedMissKeysRef.current.has(card.key)
      ) {
        overdueUnlogged.push(card);
      }
    });

    if (overdueUnlogged.length > 0) {
      overdueUnlogged.forEach((c) => evaluatedMissKeysRef.current.add(c.key));
      evaluateDoseSchedule()
        .unwrap()
        .then((res) => {
          if (res.auto_missed_count > 0) {
            toast.warning(
              `${res.auto_missed_count} unconfirmed meal dose(s) automatically marked Missed.`
            );
          }
        })
        .catch(() => {
          // Silently ignore if demo/offline mode
        });
    }
  }, [overview, todayDoseCards, prefs.auto_notify_enabled, prefs.auto_miss_enabled, now, evaluateDoseSchedule]);

  if (isLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  const refillReminders = overview.refill_reminders ?? [];
  const smartNotifications = (overview.notifications ?? []).filter(
    (n) => n.notification_type === 'COURSE_REFILL' || n.notification_type === 'DOSE_REMINDER'
  );

  const activeCoursesCount = courses.filter((c) => c.status === 'ACTIVE').length;
  const completedCoursesCount = courses.filter((c) => c.status === 'COMPLETED').length;
  const filteredCourses = courses.filter((c) => {
    if (courseFilter === 'ACTIVE') return c.status === 'ACTIVE';
    if (courseFilter === 'COMPLETED') return c.status === 'COMPLETED';
    return true;
  });
  const totalTaken = courses.reduce((sum, c) => sum + c.taken_count, 0);
  const totalMissed = courses.reduce((sum, c) => sum + c.missed_count, 0);
  const overallAdherence =
    totalTaken + totalMissed > 0
      ? `${Math.round((totalTaken / (totalTaken + totalMissed)) * 100)}%`
      : '—';

  const handleLogDose = async (
    courseId: string,
    slotToLog: ValidDoseSlot,
    status: 'TAKEN' | 'MISSED',
    noteText = ''
  ) => {
    try {
      await logDose({
        course: courseId,
        dose_slot: slotToLog,
        status,
        notes: noteText,
      }).unwrap();
      toast.success(`Logged ${slotToLog.toLowerCase()} dose as ${status}.`);
    } catch {
      toast.error('Please sign in as a Patient account to save dose tracking.');
    }
  };

  const handleEnableBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      toast.error('This browser does not support desktop notifications.');
      return;
    }
    const res = await Notification.requestPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      toast.success('Browser meal dose notifications enabled!');
      new Notification('PharmaCloud Dose Alerts Active', {
        body: `Breakfast ${prefs.breakfast_time}, Lunch ${prefs.lunch_time}, Dinner ${prefs.dinner_time}`,
      });
    } else {
      toast.error('Browser notification permission was not granted.');
    }
  };

  const groupedMeals: Array<{
    key: 'Breakfast' | 'Lunch' | 'Dinner';
    title: string;
    mealTime: string;
    icon: typeof Coffee;
    items: TodayDoseCardItem[];
  }> = [
    {
      key: 'Breakfast',
      title: 'Breakfast (Morning)',
      mealTime: prefs.breakfast_time,
      icon: Coffee,
      items: todayDoseCards.filter((c) => c.mealGroupLabel === 'Breakfast'),
    },
    {
      key: 'Lunch',
      title: 'Lunch (Afternoon)',
      mealTime: prefs.lunch_time,
      icon: Sun,
      items: todayDoseCards.filter((c) => c.mealGroupLabel === 'Lunch'),
    },
    {
      key: 'Dinner',
      title: 'Dinner (Night)',
      mealTime: prefs.dinner_time,
      icon: Moon,
      items: todayDoseCards.filter((c) => c.mealGroupLabel === 'Dinner'),
    },
  ];

  const todayPendingCount = todayDoseCards.filter(
    (c) => c.state === 'DUE_NOW' || c.state === 'GRACE_WINDOW' || c.state === 'UPCOMING'
  ).length;

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <CalendarCheck2 className="h-3.5 w-3.5 text-emerald-300" />
              Meal-Synced Adherence &amp; Auto-Miss Engine
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Daily Dose Tracker &amp; Meal Alerts
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Confirm Before/After Meal medicines on time. Unconfirmed doses past your meal cutoff window are automatically marked Missed and logged in your alerts.
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Active Courses
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">
                  {activeCoursesCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Adherence</p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {overallAdherence}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Doses Taken</p>
                <p className="font-display mt-0.5 text-sm font-bold text-purple-300">{totalTaken}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Missed</p>
                <p className="font-display mt-0.5 text-sm font-bold text-rose-300">{totalMissed}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {notifPerm !== 'granted' && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleEnableBrowserAlerts}
                  className="bg-white/15 font-semibold text-white ring-1 ring-white/25 backdrop-blur-md hover:bg-white/25"
                >
                  <Bell className="h-3.5 w-3.5" />
                  Enable Browser Alerts
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                onClick={() => setSettingsOpen(true)}
                className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
              >
                <Settings2 className="h-3.5 w-3.5" />
                Meal &amp; Alert Settings
              </Button>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* TODAY'S MEAL-SYNCED DOSE SCHEDULE & AUTO-MISS TRACKER */}
      <AceternitySpotlightCard>
        <CardHeader className="flex flex-col justify-between gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center dark:border-slate-800">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Utensils className="h-4 w-4 text-purple-600" />
              Today&apos;s Meal-Synced Check-In Schedule ({todayDoseCards.length})
            </CardTitle>
            <CardDescription>
              Breakfast {prefs.breakfast_time} · Lunch {prefs.lunch_time} · Dinner{' '}
              {prefs.dinner_time} · Auto-miss after {prefs.grace_window_mins}m grace window
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Badge variant={prefs.auto_miss_enabled ? 'info' : 'outline'}>
              Auto-Miss: {prefs.auto_miss_enabled ? 'ON' : 'OFF'}
            </Badge>
            <Badge variant={prefs.auto_notify_enabled ? 'success' : 'outline'}>
              Auto-Notify: {prefs.auto_notify_enabled ? 'ON' : 'OFF'}
            </Badge>
            {todayPendingCount > 0 && (
              <Badge variant="warning">{todayPendingCount} Remaining Today</Badge>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-4">
          {todayDoseCards.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
              No scheduled daily meal doses active for today (or only as-needed SOS medicines).
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              {groupedMeals.map((group) => {
                const MealIcon = group.icon;
                return (
                  <div
                    key={group.key}
                    className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-900/50"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200/70 pb-2 dark:border-slate-800">
                      <div className="flex items-center gap-2">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">
                          <MealIcon className="h-3.5 w-3.5" />
                        </span>
                        <div>
                          <p className="font-display text-xs font-bold text-slate-900 dark:text-white">
                            {group.title}
                          </p>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                            Meal Time: {group.mealTime}
                          </p>
                        </div>
                      </div>
                      <Badge variant="outline" className="text-[10px]">
                        {group.items.length} dose{group.items.length === 1 ? '' : 's'}
                      </Badge>
                    </div>

                    {group.items.length === 0 ? (
                      <p className="py-4 text-center text-[11px] text-slate-400">
                        No doses scheduled for {group.key.toLowerCase()}.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {group.items.map((item) => {
                          const isTaken = item.state === 'TAKEN';
                          const isMissed = item.state === 'MISSED';
                          const isWindowActive =
                            item.state === 'DUE_NOW' || item.state === 'GRACE_WINDOW';

                          return (
                            <div
                              key={item.key}
                              className={`space-y-2 rounded-xl border p-3 text-xs transition ${
                                isTaken
                                  ? 'border-emerald-200/90 bg-emerald-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/25'
                                  : isMissed
                                    ? 'border-rose-200/90 bg-rose-50/60 dark:border-rose-900/50 dark:bg-rose-950/25'
                                    : isWindowActive
                                      ? 'border-amber-300 bg-amber-50/70 shadow-2xs dark:border-amber-800 dark:bg-amber-950/30'
                                      : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-slate-900'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="truncate font-bold text-slate-900 dark:text-white">
                                    {item.course.medicine_name}
                                  </p>
                                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                    <span className="rounded bg-purple-100 px-1.5 py-0.5 font-semibold text-purple-800 dark:bg-purple-950/60 dark:text-purple-200">
                                      {item.mealLabel}
                                    </span>
                                    <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                                      <Clock className="h-3 w-3" />
                                      Due {item.dueTimeStr}
                                    </span>
                                  </div>
                                </div>

                                {isTaken ? (
                                  <Badge variant="success" className="shrink-0 text-[10px]">
                                    Confirmed Taken
                                  </Badge>
                                ) : isMissed ? (
                                  <Badge variant="danger" className="shrink-0 text-[10px]">
                                    {item.log?.notes?.includes('Auto-marked')
                                      ? 'Auto-Missed'
                                      : 'Missed'}
                                  </Badge>
                                ) : isWindowActive ? (
                                  <Badge variant="warning" className="shrink-0 text-[10px]">
                                    <AlarmClock className="mr-1 h-3 w-3" />
                                    {item.minutesUntilMiss > 0
                                      ? `Auto-miss in ${formatCountdown(item.minutesUntilMiss)}`
                                      : 'Closing now'}
                                  </Badge>
                                ) : (
                                  <Badge variant="outline" className="shrink-0 text-[10px]">
                                    In {formatCountdown(item.minutesUntilDue)}
                                  </Badge>
                                )}
                              </div>

                              <div className="flex items-center justify-between gap-2 pt-0.5">
                                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                  Cutoff: {item.deadlineTimeStr}
                                </span>
                                <div className="flex items-center gap-1.5">
                                  {!isTaken && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={isLoggingDose}
                                      onClick={() =>
                                        handleLogDose(
                                          item.course.id,
                                          item.slot,
                                          'TAKEN',
                                          `Confirmed ${item.mealLabel}`
                                        )
                                      }
                                      className="h-7 bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-500"
                                    >
                                      <CheckCircle2 className="h-3 w-3" />
                                      Confirm Taken
                                    </Button>
                                  )}
                                  {!isMissed && !isTaken && (
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      disabled={isLoggingDose}
                                      onClick={() =>
                                        handleLogDose(
                                          item.course.id,
                                          item.slot,
                                          'MISSED',
                                          `Marked missed (${item.mealLabel})`
                                        )
                                      }
                                      className="h-7 border-rose-200 px-2 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                                    >
                                      <XCircle className="h-3 w-3" />
                                      Missed
                                    </Button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </AceternitySpotlightCard>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Medication Courses & Manual Slot Logger */}
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Pill className="h-4 w-4 text-emerald-600" />
                Medication Courses ({courses.length})
              </CardTitle>
              <CardDescription>
                Pick a time slot and log or adjust today&apos;s dose in one click
              </CardDescription>
            </div>
            <AceternitySegmentedTabs
              layoutId="courses-dose-slot"
              value={doseSlot}
              onChange={(val) => setDoseSlot(normalizeValidSlot(val))}
              options={[
                { value: 'MORNING', label: 'Breakfast / Morning' },
                { value: 'AFTERNOON', label: 'Lunch / Afternoon' },
                { value: 'NIGHT', label: 'Dinner / Night' },
              ]}
            />
          </CardHeader>

          <CardContent className="space-y-4 pt-4">
            {courses.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { key: 'ALL' as const, label: `All (${courses.length})` },
                  { key: 'ACTIVE' as const, label: `Active (${activeCoursesCount})` },
                  { key: 'COMPLETED' as const, label: `Completed (${completedCoursesCount})` },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setCourseFilter(opt.key)}
                    className={`cursor-pointer rounded-xl px-3 py-1 text-xs font-semibold transition ${
                      courseFilter === opt.key
                        ? 'bg-indigo-600 text-white shadow-2xs'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200/80 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
            {courses.length === 0 ? (
              <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500 dark:border-slate-800">
                <p>
                  No active medication courses assigned yet. Prescribed medicines from your E-Rx appear here automatically.
                </p>
                <Link href="/patient-portal/prescriptions">
                  <Button size="sm" variant="outline">
                    View My Prescriptions
                  </Button>
                </Link>
              </div>
            ) : filteredCourses.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
                <p>No {courseFilter.toLowerCase()} courses right now.</p>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setCourseFilter('ALL')}
                >
                  Show All Courses
                </Button>
              </div>
            ) : (
              filteredCourses.map((course) => {
                const fillPct =
                  course.prescribed_days > 0
                    ? Math.min(100, Math.round((course.dispensed_days / course.prescribed_days) * 100))
                    : 0;
                const adherence = getAdherencePct(course);
                const adherenceVariant =
                  adherence === null
                    ? 'outline'
                    : adherence >= 80
                      ? 'success'
                      : adherence >= 50
                        ? 'warning'
                        : 'danger';

                return (
                  <div
                    key={course.id}
                    className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 text-xs dark:border-slate-800 dark:bg-slate-800/30"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-display text-sm font-bold text-slate-900 dark:text-white">
                            {course.medicine_name}
                          </p>
                          <Badge variant={course.status === 'COMPLETED' ? 'success' : 'info'}>
                            {course.status}
                          </Badge>
                          {course.meal_instruction && (
                            <Badge variant="outline">{course.meal_instruction}</Badge>
                          )}
                          <Badge variant={adherenceVariant}>
                            {adherence !== null ? `${adherence}% Adherence` : 'No logs yet'}
                          </Badge>
                        </div>
                        <p className="text-slate-500 dark:text-slate-400">
                          Schedule: <strong className="font-mono">{course.dosage_schedule}</strong> ·
                          Filled: <strong>{course.dispensed_days}/{course.prescribed_days} days</strong>{' '}
                          · Remaining: <strong className="text-purple-600 dark:text-purple-400">{course.remaining_days} days</strong>
                          {course.remaining_days > 0
                            ? ` · Next Alert: Day ${course.notify_on_day} (${formatDate(course.next_notification_date)})`
                            : ''}
                        </p>
                      </div>

                      <div className="flex gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoggingDose}
                          onClick={() => handleLogDose(course.id, doseSlot, 'TAKEN')}
                          className="gap-1 border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:bg-slate-900 dark:text-emerald-300"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Taken ({doseSlot})
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={isLoggingDose}
                          onClick={() => handleLogDose(course.id, doseSlot, 'MISSED')}
                          className="gap-1 border-rose-200 bg-white text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Missed
                        </Button>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className="h-full rounded-full bg-emerald-500"
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                      <div className="flex gap-2 tabular-nums">
                        <Badge variant="success">{course.taken_count} Taken</Badge>
                        <Badge variant={course.missed_count > 0 ? 'danger' : 'outline'}>
                          {course.missed_count} Missed
                        </Badge>
                      </div>
                    </div>

                    {course.dose_logs && course.dose_logs.length > 0 && (
                      <div className="border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Recent Daily Dose Log
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {course.dose_logs.slice(0, 6).map((log) => (
                            <span
                              key={log.id}
                              title={log.notes || undefined}
                              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums ${
                                log.status === 'TAKEN'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                                  : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                              }`}
                            >
                              {log.status === 'TAKEN' ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <XCircle className="h-3 w-3" />
                              )}
                              {formatDate(log.dose_date)} · {log.dose_slot}
                              {log.notes?.includes('Auto-marked') ? ' (Auto)' : ''}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </AceternitySpotlightCard>

        {/* Right: Smart Dose Reminders & Refill Alerts */}
        <AceternitySpotlightCard className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BellRing className="h-4 w-4 text-amber-500" />
              Dose Notifications &amp; Refill Alerts
            </CardTitle>
            <CardDescription>
              Automatic meal-time reminders, auto-missed alerts, and Day-9 refills
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {smartNotifications.map((notif) => {
              const isDoseReminder = notif.notification_type === 'DOSE_REMINDER';
              return (
                <div
                  key={notif.id}
                  className={`space-y-2 rounded-xl border p-3.5 ${
                    isDoseReminder
                      ? 'border-purple-200 bg-purple-50/80 dark:border-purple-900/60 dark:bg-purple-950/30'
                      : 'border-amber-200 bg-amber-50/90 dark:border-amber-900/60 dark:bg-amber-950/35'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p
                      className={`font-bold ${
                        isDoseReminder
                          ? 'text-purple-950 dark:text-purple-200'
                          : 'text-amber-950 dark:text-amber-200'
                      }`}
                    >
                      {notif.title}
                    </p>
                    <Badge variant={notif.is_read ? 'outline' : 'warning'}>
                      {notif.is_read ? 'Read' : 'New Alert'}
                    </Badge>
                  </div>
                  <p
                    className={`leading-relaxed ${
                      isDoseReminder
                        ? 'text-purple-900 dark:text-purple-100'
                        : 'text-amber-900 dark:text-amber-100'
                    }`}
                  >
                    {notif.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    {!isDoseReminder && (
                      <Link href="/patient-portal/orders">
                        <Button size="sm">
                          <ShoppingBag className="h-3.5 w-3.5" />
                          Order Refill Online
                        </Button>
                      </Link>
                    )}
                    {!notif.is_read && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          await markNotificationRead(notif.id).unwrap();
                          toast.success('Notification marked as read.');
                        }}
                      >
                        Mark Read
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}

            {refillReminders.map((rem) => (
              <div
                key={rem.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"
              >
                <div>
                  <p className="font-semibold text-slate-900 dark:text-white">
                    {rem.medicine_name}
                  </p>
                  <p className="text-slate-500 dark:text-slate-400">
                    Next Refill: {formatDate(rem.next_refill_date)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline">{rem.channel}</Badge>
                  <Badge variant={rem.reminder_status === 'COMPLETED' ? 'success' : 'warning'}>
                    {rem.reminder_status}
                  </Badge>
                </div>
              </div>
            ))}

            {smartNotifications.length === 0 && refillReminders.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800">
                No dose or refill alerts right now. Configure your meal times above to enable reminders.
              </p>
            )}
          </CardContent>
        </AceternitySpotlightCard>
      </div>

      <MealSettingsModal
        open={settingsOpen}
        initialPrefs={prefs}
        isSaving={isSavingPrefs}
        onClose={() => setSettingsOpen(false)}
        onSave={async (nextPrefs) => {
          try {
            const res = await updateDoseSchedule(nextPrefs).unwrap();
            toast.success(
              res.evaluation.auto_missed_count > 0
                ? `Saved meal schedule (${res.evaluation.auto_missed_count} overdue dose auto-marked missed).`
                : 'Meal times & auto-miss settings saved.'
            );
          } catch {
            toast.error('Please sign in as a Patient account to save meal settings.');
          }
        }}
      />
    </div>
  );
}
