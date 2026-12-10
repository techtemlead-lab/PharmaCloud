from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta

from django.utils import timezone

from .models import MedicationCourse, MedicationDoseLog, SmartNotification

DEFAULT_DOSE_SCHEDULE_PREFS = {
    'breakfast_time': '08:00',
    'lunch_time': '13:30',
    'dinner_time': '20:30',
    'before_meal_offset_mins': 20,
    'after_meal_offset_mins': 20,
    'grace_window_mins': 45,
    'auto_miss_enabled': True,
    'auto_notify_enabled': True,
}

TIME_RE = re.compile(r'^([01]\d|2[0-3]):([0-5]\d)$')

SLOT_MEAL_MAP = {
    MedicationDoseLog.DoseSlot.MORNING: ('breakfast_time', 'Breakfast'),
    MedicationDoseLog.DoseSlot.AFTERNOON: ('lunch_time', 'Lunch'),
    MedicationDoseLog.DoseSlot.NIGHT: ('dinner_time', 'Dinner'),
}


def _clamp_int(value, default: int, min_val: int, max_val: int) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(min_val, min(max_val, parsed))


def _valid_hhmm(value, default: str) -> str:
    if isinstance(value, str):
        candidate = value.strip()
        if TIME_RE.match(candidate):
            return candidate
    return default


def resolve_dose_schedule_prefs(raw: dict | None) -> dict:
    """Normalize and clamp a patient account's meal & auto-miss schedule preferences."""
    data = raw if isinstance(raw, dict) else {}
    return {
        'breakfast_time': _valid_hhmm(
            data.get('breakfast_time'), DEFAULT_DOSE_SCHEDULE_PREFS['breakfast_time']
        ),
        'lunch_time': _valid_hhmm(
            data.get('lunch_time'), DEFAULT_DOSE_SCHEDULE_PREFS['lunch_time']
        ),
        'dinner_time': _valid_hhmm(
            data.get('dinner_time'), DEFAULT_DOSE_SCHEDULE_PREFS['dinner_time']
        ),
        'before_meal_offset_mins': _clamp_int(
            data.get('before_meal_offset_mins'),
            DEFAULT_DOSE_SCHEDULE_PREFS['before_meal_offset_mins'],
            5,
            90,
        ),
        'after_meal_offset_mins': _clamp_int(
            data.get('after_meal_offset_mins'),
            DEFAULT_DOSE_SCHEDULE_PREFS['after_meal_offset_mins'],
            5,
            90,
        ),
        'grace_window_mins': _clamp_int(
            data.get('grace_window_mins'),
            DEFAULT_DOSE_SCHEDULE_PREFS['grace_window_mins'],
            10,
            180,
        ),
        'auto_miss_enabled': bool(
            data['auto_miss_enabled']
            if 'auto_miss_enabled' in data
            else DEFAULT_DOSE_SCHEDULE_PREFS['auto_miss_enabled']
        ),
        'auto_notify_enabled': bool(
            data['auto_notify_enabled']
            if 'auto_notify_enabled' in data
            else DEFAULT_DOSE_SCHEDULE_PREFS['auto_notify_enabled']
        ),
    }


def _part_gt_zero(part: str) -> bool:
    part = part.strip()
    if not part:
        return False
    try:
        return float(part) > 0
    except ValueError:
        return any(ch in part for ch in ('1', '2', '3', '4', '5'))


def parse_required_slots(dosage_schedule: str | None) -> list[str]:
    """Map dosage notation (e.g. '1+0+1', '1+1+1', 'SOS') to valid MedicationDoseLog.DoseSlot values."""
    raw = (dosage_schedule or '').strip().lower()
    if not raw or any(tok in raw for tok in ('sos', 'prn', 'needed', 'stat')):
        return []

    if '+' in raw:
        parts = [p.strip() for p in raw.split('+')]
        slots: list[str] = []
        if len(parts) >= 1 and _part_gt_zero(parts[0]):
            slots.append(MedicationDoseLog.DoseSlot.MORNING)
        if len(parts) == 3:
            if _part_gt_zero(parts[1]):
                slots.append(MedicationDoseLog.DoseSlot.AFTERNOON)
            if _part_gt_zero(parts[2]):
                slots.append(MedicationDoseLog.DoseSlot.NIGHT)
        elif len(parts) >= 4:
            if _part_gt_zero(parts[1]) or _part_gt_zero(parts[2]):
                slots.append(MedicationDoseLog.DoseSlot.AFTERNOON)
            if _part_gt_zero(parts[3]):
                slots.append(MedicationDoseLog.DoseSlot.NIGHT)
        elif len(parts) == 2 and _part_gt_zero(parts[1]):
            slots.append(MedicationDoseLog.DoseSlot.NIGHT)
        return slots

    if any(tok in raw for tok in ('hs', 'bedtime', 'night', 'od', 'once')):
        return [MedicationDoseLog.DoseSlot.NIGHT]
    if any(tok in raw for tok in ('bd', 'twice')):
        return [MedicationDoseLog.DoseSlot.MORNING, MedicationDoseLog.DoseSlot.NIGHT]
    if any(tok in raw for tok in ('tds', 'tid', 'thrice')):
        return [
            MedicationDoseLog.DoseSlot.MORNING,
            MedicationDoseLog.DoseSlot.AFTERNOON,
            MedicationDoseLog.DoseSlot.NIGHT,
        ]
    return [MedicationDoseLog.DoseSlot.MORNING]


def detect_meal_relation(meal_instruction: str | None) -> str:
    """Classify English/Bengali meal instructions into BEFORE_MEAL, AFTER_MEAL, BEDTIME, or ANYTIME."""
    text = (meal_instruction or '').strip().lower()
    if not text:
        return 'ANYTIME'
    if any(tok in text for tok in ('before', 'empty stomach', 'আগে', 'খালি পেটে', 'পূর্বে')):
        if any(tok in text for tok in ('bed', 'sleep', 'শোয়ার', 'ঘুমানোর')):
            return 'BEDTIME'
        return 'BEFORE_MEAL'
    if any(tok in text for tok in ('after', 'with meal', 'full stomach', 'পরে', 'ভরা পেটে')):
        return 'AFTER_MEAL'
    if any(tok in text for tok in ('bedtime', 'hs', 'শোয়ার', 'ঘুমানোর')):
        return 'BEDTIME'
    return 'ANYTIME'


def compute_slot_schedule(
    slot: str,
    meal_relation: str,
    prefs: dict,
    target_date: date,
    tz,
) -> dict:
    """Compute timezone-aware meal_dt, due_dt, deadline_dt, and human-friendly meal label."""
    time_key, meal_name = SLOT_MEAL_MAP.get(slot, ('breakfast_time', 'Breakfast'))
    hh, mm = [int(x) for x in prefs[time_key].split(':')]
    meal_dt = timezone.make_aware(datetime.combine(target_date, time(hh, mm)), tz)

    if meal_relation == 'BEFORE_MEAL':
        due_dt = meal_dt - timedelta(minutes=prefs['before_meal_offset_mins'])
        meal_label = f'Before {meal_name}'
    elif meal_relation == 'AFTER_MEAL':
        due_dt = meal_dt + timedelta(minutes=prefs['after_meal_offset_mins'])
        meal_label = f'After {meal_name}'
    elif meal_relation == 'BEDTIME':
        due_dt = meal_dt + timedelta(minutes=max(30, prefs['after_meal_offset_mins']))
        meal_label = f'Bedtime ({meal_name})'
    else:
        due_dt = meal_dt
        meal_label = f'{meal_name} Slot'

    deadline_dt = due_dt + timedelta(minutes=prefs['grace_window_mins'])
    return {
        'meal_dt': meal_dt,
        'due_dt': due_dt,
        'deadline_dt': deadline_dt,
        'meal_label': meal_label,
    }


def evaluate_patient_dose_schedule(
    patient_account,
    profiles: list,
    courses: list[MedicationCourse],
    now_dt: datetime | None = None,
) -> dict:
    """Auto-mark expired unconfirmed meal doses as MISSED and emit deduplicated DOSE_REMINDER alerts."""
    tz = timezone.get_current_timezone()
    current_dt = timezone.localtime(now_dt or timezone.now(), tz)
    today = current_dt.date()
    prefs = resolve_dose_schedule_prefs(getattr(patient_account, 'dose_schedule_prefs', None))

    auto_missed_count = 0
    reminders_created = 0

    for course in courses:
        if course.status != MedicationCourse.Status.ACTIVE:
            continue
        end_date = course.start_date + timedelta(days=course.prescribed_days)
        if today < course.start_date or today >= end_date:
            continue

        meal_instruction = ''
        if course.e_prescription_item_id and course.e_prescription_item:
            meal_instruction = course.e_prescription_item.meal_instruction or ''
        meal_relation = detect_meal_relation(meal_instruction)
        required_slots = parse_required_slots(course.dosage_schedule)
        if not required_slots:
            continue

        logged_slots = {
            log.dose_slot
            for log in course.dose_logs.all()
            if log.dose_date == today
        }

        for slot in required_slots:
            if slot in logged_slots:
                continue

            sched = compute_slot_schedule(slot, meal_relation, prefs, today, tz)
            due_dt = sched['due_dt']
            deadline_dt = sched['deadline_dt']
            meal_label = sched['meal_label']
            due_str = due_dt.strftime('%I:%M %p')
            deadline_str = deadline_dt.strftime('%I:%M %p')

            # 1) Past grace deadline without patient confirmation -> auto-mark MISSED
            if prefs['auto_miss_enabled'] and current_dt > deadline_dt:
                note_text = f'Auto-marked missed ({meal_label} window ended at {deadline_str})'
                _, created_log = MedicationDoseLog.objects.get_or_create(
                    course=course,
                    dose_date=today,
                    dose_slot=slot,
                    defaults={
                        'tenant': course.tenant,
                        'patient': course.patient,
                        'status': MedicationDoseLog.DoseStatus.MISSED,
                        'notes': note_text[:255],
                    },
                )
                if created_log:
                    auto_missed_count += 1
                    logged_slots.add(slot)
                    if prefs['auto_notify_enabled']:
                        miss_title = f'Missed Dose: {course.medicine_name} ({meal_label})'
                        already_notified = SmartNotification.objects.filter(
                            course=course,
                            scheduled_for=today,
                            notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                            title=miss_title,
                        ).exists()
                        if not already_notified:
                            SmartNotification.objects.create(
                                tenant=course.tenant,
                                patient=course.patient,
                                target_audience=SmartNotification.TargetAudience.PATIENT,
                                course=course,
                                notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                                title=miss_title,
                                message=(
                                    f'You did not confirm {course.medicine_name} ({meal_label} at {due_str}) '
                                    f'before the {deadline_str} cutoff, so it was automatically logged as MISSED.'
                                ),
                                scheduled_for=today,
                                channel=SmartNotification.Channel.IN_APP,
                                sent_at=current_dt,
                            )
                            reminders_created += 1
                continue

            # 2) Inside upcoming/active reminder window -> create in-app meal dose notification
            if prefs['auto_notify_enabled'] and (due_dt - timedelta(minutes=10)) <= current_dt <= deadline_dt:
                due_title = f'Meal Dose Due: {course.medicine_name} ({meal_label})'
                already_notified = SmartNotification.objects.filter(
                    course=course,
                    scheduled_for=today,
                    notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                    title=due_title,
                ).exists()
                if not already_notified:
                    SmartNotification.objects.create(
                        tenant=course.tenant,
                        patient=course.patient,
                        target_audience=SmartNotification.TargetAudience.PATIENT,
                        course=course,
                        notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                        title=due_title,
                        message=(
                            f'Time to take {course.medicine_name} ({meal_label}, scheduled {due_str}). '
                            f'Confirm before {deadline_str} to avoid automatic missed marking.'
                        ),
                        scheduled_for=today,
                        channel=SmartNotification.Channel.IN_APP,
                        sent_at=current_dt,
                    )
                    reminders_created += 1

    return {
        'auto_missed_count': auto_missed_count,
        'reminders_created': reminders_created,
        'evaluated_at': current_dt.isoformat(),
    }
