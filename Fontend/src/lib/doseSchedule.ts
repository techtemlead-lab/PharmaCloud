import type { DoseSchedulePrefs, DoseSlot, MedicationCourse, MedicationDoseLog } from '@/types/schema';

export const DEFAULT_DOSE_SCHEDULE_PREFS: DoseSchedulePrefs = {
  breakfast_time: '08:00',
  lunch_time: '13:30',
  dinner_time: '20:30',
  before_meal_offset_mins: 20,
  after_meal_offset_mins: 20,
  grace_window_mins: 45,
  auto_miss_enabled: true,
  auto_notify_enabled: true,
};

export type MealRelation = 'BEFORE_MEAL' | 'AFTER_MEAL' | 'BEDTIME' | 'ANYTIME';

export type ScheduledDoseState =
  | 'TAKEN'
  | 'MISSED'
  | 'DUE_NOW'
  | 'GRACE_WINDOW'
  | 'UPCOMING';

export interface TodayDoseCardItem {
  key: string;
  course: MedicationCourse;
  slot: 'MORNING' | 'AFTERNOON' | 'NIGHT';
  mealGroupLabel: 'Breakfast' | 'Lunch' | 'Dinner';
  mealRelation: MealRelation;
  mealLabel: string;
  mealTimeStr: string;
  dueTimeStr: string;
  deadlineTimeStr: string;
  dueDateObj: Date;
  deadlineDateObj: Date;
  minutesUntilDue: number;
  minutesUntilMiss: number;
  state: ScheduledDoseState;
  log: MedicationDoseLog | null;
}

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10);
  if (Number.isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function resolveDoseSchedulePrefs(
  raw?: Partial<DoseSchedulePrefs> | null
): DoseSchedulePrefs {
  const data = raw ?? {};
  return {
    breakfast_time:
      typeof data.breakfast_time === 'string' && TIME_RE.test(data.breakfast_time.trim())
        ? data.breakfast_time.trim()
        : DEFAULT_DOSE_SCHEDULE_PREFS.breakfast_time,
    lunch_time:
      typeof data.lunch_time === 'string' && TIME_RE.test(data.lunch_time.trim())
        ? data.lunch_time.trim()
        : DEFAULT_DOSE_SCHEDULE_PREFS.lunch_time,
    dinner_time:
      typeof data.dinner_time === 'string' && TIME_RE.test(data.dinner_time.trim())
        ? data.dinner_time.trim()
        : DEFAULT_DOSE_SCHEDULE_PREFS.dinner_time,
    before_meal_offset_mins: clampInt(
      data.before_meal_offset_mins,
      DEFAULT_DOSE_SCHEDULE_PREFS.before_meal_offset_mins,
      5,
      90
    ),
    after_meal_offset_mins: clampInt(
      data.after_meal_offset_mins,
      DEFAULT_DOSE_SCHEDULE_PREFS.after_meal_offset_mins,
      5,
      90
    ),
    grace_window_mins: clampInt(
      data.grace_window_mins,
      DEFAULT_DOSE_SCHEDULE_PREFS.grace_window_mins,
      10,
      180
    ),
    auto_miss_enabled:
      typeof data.auto_miss_enabled === 'boolean'
        ? data.auto_miss_enabled
        : DEFAULT_DOSE_SCHEDULE_PREFS.auto_miss_enabled,
    auto_notify_enabled:
      typeof data.auto_notify_enabled === 'boolean'
        ? data.auto_notify_enabled
        : DEFAULT_DOSE_SCHEDULE_PREFS.auto_notify_enabled,
  };
}

function partGtZero(part: string): boolean {
  const trimmed = part.trim();
  if (!trimmed) return false;
  const num = Number.parseFloat(trimmed);
  if (!Number.isNaN(num)) return num > 0;
  return /[1-5]/.test(trimmed);
}

export function parseRequiredSlots(
  dosageSchedule?: string | null
): Array<'MORNING' | 'AFTERNOON' | 'NIGHT'> {
  const raw = (dosageSchedule || '').trim().toLowerCase();
  if (!raw || ['sos', 'prn', 'needed', 'stat'].some((t) => raw.includes(t))) {
    return [];
  }

  if (raw.includes('+')) {
    const parts = raw.split('+').map((p) => p.trim());
    const slots: Array<'MORNING' | 'AFTERNOON' | 'NIGHT'> = [];
    if (parts.length >= 1 && partGtZero(parts[0])) {
      slots.push('MORNING');
    }
    if (parts.length === 3) {
      if (partGtZero(parts[1])) slots.push('AFTERNOON');
      if (partGtZero(parts[2])) slots.push('NIGHT');
    } else if (parts.length >= 4) {
      if (partGtZero(parts[1]) || partGtZero(parts[2])) slots.push('AFTERNOON');
      if (partGtZero(parts[3])) slots.push('NIGHT');
    } else if (parts.length === 2 && partGtZero(parts[1])) {
      slots.push('NIGHT');
    }
    return slots;
  }

  if (['hs', 'bedtime', 'night', 'od', 'once'].some((t) => raw.includes(t))) {
    return ['NIGHT'];
  }
  if (['bd', 'twice'].some((t) => raw.includes(t))) {
    return ['MORNING', 'NIGHT'];
  }
  if (['tds', 'tid', 'thrice'].some((t) => raw.includes(t))) {
    return ['MORNING', 'AFTERNOON', 'NIGHT'];
  }
  return ['MORNING'];
}

export function detectMealRelation(mealInstruction?: string | null): MealRelation {
  const text = (mealInstruction || '').trim().toLowerCase();
  if (!text) return 'ANYTIME';
  if (['before', 'empty stomach', 'আগে', 'খালি পেটে', 'পূর্বে'].some((t) => text.includes(t))) {
    if (['bed', 'sleep', 'শোয়ার', 'ঘুমানোর'].some((t) => text.includes(t))) {
      return 'BEDTIME';
    }
    return 'BEFORE_MEAL';
  }
  if (['after', 'with meal', 'full stomach', 'পরে', 'ভরা পেটে'].some((t) => text.includes(t))) {
    return 'AFTER_MEAL';
  }
  if (['bedtime', 'hs', 'শোয়ার', 'ঘুমানোর'].some((t) => text.includes(t))) {
    return 'BEDTIME';
  }
  return 'ANYTIME';
}

export function formatTime12h(dateObj: Date): string {
  return dateObj.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function toLocalDateIso(dateObj: Date): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getSlotMeta(
  slot: 'MORNING' | 'AFTERNOON' | 'NIGHT',
  prefs: DoseSchedulePrefs
): { timeHHMM: string; mealGroupLabel: 'Breakfast' | 'Lunch' | 'Dinner' } {
  if (slot === 'AFTERNOON') {
    return { timeHHMM: prefs.lunch_time, mealGroupLabel: 'Lunch' };
  }
  if (slot === 'NIGHT') {
    return { timeHHMM: prefs.dinner_time, mealGroupLabel: 'Dinner' };
  }
  return { timeHHMM: prefs.breakfast_time, mealGroupLabel: 'Breakfast' };
}

export function getValidDoseSlot(slot: DoseSlot): 'MORNING' | 'AFTERNOON' | 'NIGHT' {
  if (slot === 'EVENING') return 'NIGHT';
  return slot;
}

export function buildTodayDoseCards(
  courses: MedicationCourse[],
  prefs: DoseSchedulePrefs,
  now: Date
): TodayDoseCardItem[] {
  const todayIso = toLocalDateIso(now);
  const cards: TodayDoseCardItem[] = [];

  courses.forEach((course) => {
    if (course.status !== 'ACTIVE') return;

    const start = new Date(`${course.start_date}T00:00:00`);
    const end = new Date(start);
    end.setDate(end.getDate() + Math.max(1, course.prescribed_days));
    const todayStart = new Date(`${todayIso}T00:00:00`);
    if (todayStart < start || todayStart >= end) return;

    const mealRelation = detectMealRelation(course.meal_instruction);
    const requiredSlots = parseRequiredSlots(course.dosage_schedule);

    requiredSlots.forEach((slot) => {
      const { timeHHMM, mealGroupLabel } = getSlotMeta(slot, prefs);
      const [hh, mm] = timeHHMM.split(':').map((n) => Number.parseInt(n, 10));
      const mealDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate(),
        hh || 8,
        mm || 0,
        0,
        0
      );

      let dueDate = new Date(mealDate);
      let mealLabel = `${mealGroupLabel} Slot`;
      if (mealRelation === 'BEFORE_MEAL') {
        dueDate = new Date(mealDate.getTime() - prefs.before_meal_offset_mins * 60_000);
        mealLabel = `Before ${mealGroupLabel}`;
      } else if (mealRelation === 'AFTER_MEAL') {
        dueDate = new Date(mealDate.getTime() + prefs.after_meal_offset_mins * 60_000);
        mealLabel = `After ${mealGroupLabel}`;
      } else if (mealRelation === 'BEDTIME') {
        dueDate = new Date(mealDate.getTime() + Math.max(30, prefs.after_meal_offset_mins) * 60_000);
        mealLabel = `Bedtime (${mealGroupLabel})`;
      }

      const deadlineDate = new Date(dueDate.getTime() + prefs.grace_window_mins * 60_000);
      const log =
        course.dose_logs?.find((l) => l.dose_date === todayIso && l.dose_slot === slot) ?? null;

      const minutesUntilDue = Math.ceil((dueDate.getTime() - now.getTime()) / 60_000);
      const minutesUntilMiss = Math.ceil((deadlineDate.getTime() - now.getTime()) / 60_000);

      let state: ScheduledDoseState = 'UPCOMING';
      if (log?.status === 'TAKEN') {
        state = 'TAKEN';
      } else if (log?.status === 'MISSED' || log?.status === 'SKIPPED') {
        state = 'MISSED';
      } else if (now.getTime() > deadlineDate.getTime()) {
        state = prefs.auto_miss_enabled ? 'MISSED' : 'GRACE_WINDOW';
      } else if (now.getTime() >= dueDate.getTime()) {
        state = 'GRACE_WINDOW';
      } else if (dueDate.getTime() - now.getTime() <= 15 * 60_000) {
        state = 'DUE_NOW';
      }

      cards.push({
        key: `${course.id}:${slot}:${todayIso}`,
        course,
        slot,
        mealGroupLabel,
        mealRelation,
        mealLabel,
        mealTimeStr: formatTime12h(mealDate),
        dueTimeStr: formatTime12h(dueDate),
        deadlineTimeStr: formatTime12h(deadlineDate),
        dueDateObj: dueDate,
        deadlineDateObj: deadlineDate,
        minutesUntilDue,
        minutesUntilMiss,
        state,
        log,
      });
    });
  });

  return cards.sort((a, b) => a.dueDateObj.getTime() - b.dueDateObj.getTime());
}
