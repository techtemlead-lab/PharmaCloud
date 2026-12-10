from datetime import date, timedelta

from celery import shared_task
from django.utils import timezone

from patients.models import (
    MedicationCourse,
    MedicationDoseLog,
    RefillReminder,
    SmartNotification,
    TelemedicineAppointment,
)
from patients.notifications import evaluate_course_notifications

VALID_DOSE_SLOTS = {'MORNING', 'AFTERNOON', 'NIGHT'}


def parse_dosage_slots(dosage_schedule: str) -> set[str]:
    """Parse schedules like '1+0+1', '1+1+1', or 'morning/night' into active dose slots."""
    raw = (dosage_schedule or '').strip().lower()
    if '+' in raw:
        parts = [p.strip() for p in raw.split('+')]
        slots: set[str] = set()
        if len(parts) >= 1 and _is_positive_dose(parts[0]):
            slots.add('MORNING')
        if len(parts) >= 2 and _is_positive_dose(parts[1]):
            slots.add('AFTERNOON')
        if len(parts) >= 3 and _is_positive_dose(parts[2]):
            slots.add('NIGHT')
        if slots:
            return slots

    slots = set()
    if any(word in raw for word in ('morning', 'am', 'breakfast')):
        slots.add('MORNING')
    if any(word in raw for word in ('afternoon', 'noon', 'lunch')):
        slots.add('AFTERNOON')
    if any(word in raw for word in ('night', 'evening', 'pm', 'bedtime', 'dinner')):
        slots.add('NIGHT')
    return slots or {'MORNING', 'NIGHT'}


def _is_positive_dose(token: str) -> bool:
    if not token or token == '0' or token == '0.0':
        return False
    try:
        return float(token) > 0
    except ValueError:
        return token not in ('no', 'none', 'nil', '-')


def _resolve_target_date(as_of_date) -> date:
    if isinstance(as_of_date, date):
        return as_of_date
    if isinstance(as_of_date, str) and as_of_date.strip():
        return date.fromisoformat(as_of_date.strip())
    return timezone.localdate()


def _infer_current_slot() -> str:
    hour = timezone.localtime().hour
    if hour < 12:
        return 'MORNING'
    if hour < 18:
        return 'AFTERNOON'
    return 'NIGHT'


@shared_task(name='patients.tasks.send_scheduled_dose_reminders')
def send_scheduled_dose_reminders(
    slot: str | None = None,
    tenant_id: str | None = None,
    as_of_date: str | None = None,
) -> dict:
    """Create idempotent DOSE_REMINDER alerts for active courses due at the given dose slot."""
    today = _resolve_target_date(as_of_date)
    resolved_slot = (slot or _infer_current_slot()).upper()
    if resolved_slot not in VALID_DOSE_SLOTS:
        resolved_slot = _infer_current_slot()

    slot_labels = {
        'MORNING': 'Morning',
        'AFTERNOON': 'Afternoon',
        'NIGHT': 'Night',
    }

    qs = MedicationCourse.objects.select_related('patient', 'tenant').filter(
        status=MedicationCourse.Status.ACTIVE,
        start_date__lte=today,
    )
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)

    checked_courses = 0
    created_count = 0
    skipped_taken = 0

    for course in qs:
        course_end = course.start_date + timedelta(days=max(course.prescribed_days, 1))
        if today >= course_end:
            continue
        checked_courses += 1

        due_slots = parse_dosage_slots(course.dosage_schedule)
        if resolved_slot not in due_slots:
            continue

        already_taken = MedicationDoseLog.objects.filter(
            course=course,
            dose_date=today,
            dose_slot=resolved_slot,
            status=MedicationDoseLog.DoseStatus.TAKEN,
        ).exists()
        if already_taken:
            skipped_taken += 1
            continue

        slot_label = slot_labels[resolved_slot]
        title = f'{slot_label} Dose Reminder: {course.medicine_name}'
        message = (
            f'Time for your {slot_label.lower()} dose of {course.medicine_name} '
            f'(schedule {course.dosage_schedule}). Log it in Daily Dose Tracker once taken.'
        )
        _, created = SmartNotification.objects.get_or_create(
            tenant=course.tenant,
            patient=course.patient,
            course=course,
            notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            scheduled_for=today,
            title=title,
            defaults={
                'message': message,
                'channel': SmartNotification.Channel.IN_APP,
                'sent_at': timezone.now(),
            },
        )
        if created:
            created_count += 1

    return {
        'slot': resolved_slot,
        'date': str(today),
        'checked_courses': checked_courses,
        'skipped_taken': skipped_taken,
        'created_count': created_count,
    }


@shared_task(name='patients.tasks.run_course_refill_scheduler')
def run_course_refill_scheduler(
    tenant_id: str | None = None,
    as_of_date: str | None = None,
) -> dict:
    """Evaluate active MedicationCourses and create Day-N refill notifications."""
    target_date = _resolve_target_date(as_of_date)
    created = evaluate_course_notifications(tenant_id=tenant_id, as_of_date=target_date)
    return {
        'date': str(target_date),
        'created_count': len(created),
    }


@shared_task(name='patients.tasks.dispatch_due_refill_reminders')
def dispatch_due_refill_reminders(
    tenant_id: str | None = None,
    as_of_date: str | None = None,
) -> dict:
    """Dispatch SCHEDULED RefillReminder entries whose next_refill_date is today or earlier."""
    today = _resolve_target_date(as_of_date)
    qs = RefillReminder.objects.select_related('tenant', 'patient', 'medicine').filter(
        reminder_status=RefillReminder.ReminderStatus.SCHEDULED,
        next_refill_date__lte=today,
    )
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)

    dispatched_count = 0
    for reminder in qs:
        med_name = reminder.medicine.brand_name
        title = f'Medicine Refill Due: {med_name}'
        message = (
            f'Your refill for {med_name} is due on {reminder.next_refill_date.isoformat()}. '
            f'Order now or visit {reminder.tenant.pharmacy_name} to avoid missing doses.'
        )
        _, created = SmartNotification.objects.get_or_create(
            tenant=reminder.tenant,
            patient=reminder.patient,
            notification_type=SmartNotification.NotificationType.COURSE_REFILL,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            scheduled_for=today,
            title=title,
            defaults={
                'message': message,
                'channel': SmartNotification.Channel.IN_APP,
                'sent_at': timezone.now(),
            },
        )
        reminder.reminder_status = RefillReminder.ReminderStatus.SENT
        reminder.save(update_fields=['reminder_status'])
        if created:
            dispatched_count += 1

    return {
        'date': str(today),
        'dispatched_count': dispatched_count,
    }


@shared_task(name='patients.tasks.send_upcoming_appointment_reminders')
def send_upcoming_appointment_reminders(
    window_minutes: int = 30,
    tenant_id: str | None = None,
) -> dict:
    """Notify both patient and doctor when a CONFIRMED telemedicine session starts soon."""
    now = timezone.now()
    window_end = now + timedelta(minutes=max(1, int(window_minutes)))
    qs = TelemedicineAppointment.objects.select_related(
        'tenant', 'patient', 'doctor_user'
    ).filter(
        booking_status=TelemedicineAppointment.BookingStatus.CONFIRMED,
        scheduled_at__gte=now,
        scheduled_at__lte=window_end,
    )
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)

    created_count = 0
    for appt in qs:
        local_time = timezone.localtime(appt.scheduled_at).strftime('%I:%M %p')
        meet_hint = f' Meet link: {appt.meeting_room_url}' if appt.meeting_room_url else ''
        appt_date = timezone.localdate(appt.scheduled_at)

        _, pat_created = SmartNotification.objects.get_or_create(
            tenant=appt.tenant,
            patient=appt.patient,
            notification_type=SmartNotification.NotificationType.APPOINTMENT_CONFIRMED,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            scheduled_for=appt_date,
            title=f'Consultation starting at {local_time} with Dr. {appt.doctor_user.full_name}',
            defaults={
                'message': f'Your {appt.consultation_mode} consultation begins at {local_time}.{meet_hint}',
                'channel': SmartNotification.Channel.IN_APP,
                'sent_at': now,
            },
        )
        _, doc_created = SmartNotification.objects.get_or_create(
            tenant=appt.tenant,
            patient=appt.patient,
            recipient_user=appt.doctor_user,
            notification_type=SmartNotification.NotificationType.APPOINTMENT_CONFIRMED,
            target_audience=SmartNotification.TargetAudience.DOCTOR,
            scheduled_for=appt_date,
            title=f'Upcoming consult at {local_time}: {appt.patient.full_name}',
            defaults={
                'message': f'{appt.consultation_mode} consultation with {appt.patient.full_name} starts at {local_time}.{meet_hint}',
                'channel': SmartNotification.Channel.IN_APP,
                'sent_at': now,
            },
        )
        if pat_created:
            created_count += 1
        if doc_created:
            created_count += 1

    return {
        'window_minutes': window_minutes,
        'created_count': created_count,
    }
