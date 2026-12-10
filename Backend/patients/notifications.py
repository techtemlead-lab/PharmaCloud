from datetime import timedelta

from django.utils import timezone

from patients.models import MedicationCourse, SmartNotification


def evaluate_course_notifications(tenant_id=None, as_of_date=None) -> list[SmartNotification]:
    """
    Evaluate active MedicationCourses and create idempotent refill notifications
    one day before the dispensed supply ends (e.g. Day 9 when 10 days dispensed out of 30).
    """
    today = as_of_date or timezone.localdate()
    qs = MedicationCourse.objects.select_related('patient', 'tenant').filter(
        status=MedicationCourse.Status.ACTIVE
    )
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)

    created_notifications: list[SmartNotification] = []
    for course in qs:
        remaining = course.remaining_days
        if remaining <= 0:
            continue

        trigger_date = course.start_date + timedelta(days=max(0, course.dispensed_days - 1))
        if today < trigger_date:
            continue

        title = f'{course.medicine_name} — কোর্স রিফিল রিমাইন্ডার ({remaining} দিন বাকি)'
        message = (
            f'কাল আপনার {course.medicine_name} ওষুধ শেষ; আরও {remaining} দিনের ওষুধ বাকি আছে, '
            f'এসে ওষুধ নিয়ে যান। (মোট কোর্স: {course.prescribed_days} দিন, নেওয়া হয়েছে: {course.dispensed_days} দিন)'
        )

        notif, created = SmartNotification.objects.get_or_create(
            tenant=course.tenant,
            patient=course.patient,
            course=course,
            notification_type=SmartNotification.NotificationType.COURSE_REFILL,
            scheduled_for=trigger_date,
            defaults={
                'title': title,
                'message': message,
                'channel': SmartNotification.Channel.IN_APP,
                'sent_at': timezone.now(),
            },
        )
        if created:
            created_notifications.append(notif)

    return created_notifications


def notify_subscription_payment_received(invoice) -> list[SmartNotification]:
    """Create idempotent SuperAdmin and Pharmacy Admin notifications for settled subscription payments."""
    if invoice is None or str(getattr(invoice, 'payment_status', '')) != 'PAID':
        return []

    today = timezone.localdate()
    now = timezone.now()
    tenant = getattr(invoice, 'tenant', None)
    tenant_name = tenant.pharmacy_name if tenant else 'Pharmacy'
    sub = getattr(invoice, 'subscription', None)
    plan_name = sub.plan.plan_name if (sub and getattr(sub, 'plan', None)) else 'Subscription'
    cycle = getattr(sub, 'billing_cycle', 'MONTHLY') if sub else 'MONTHLY'
    ref_part = f' | Ref: {invoice.transaction_ref}' if invoice.transaction_ref else ''
    inv_no = invoice.invoice_number

    created: list[SmartNotification] = []

    if not SmartNotification.objects.filter(
        target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
        notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
        message__contains=inv_no,
    ).exists():
        created.append(
            SmartNotification.objects.create(
                tenant_id=invoice.tenant_id,
                patient=None,
                target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
                notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
                title=f'SaaS Payment Received: {tenant_name} (৳{invoice.amount})',
                message=(
                    f'{tenant_name} paid ৳{invoice.amount} via {invoice.payment_gateway} '
                    f'for {plan_name} ({cycle}) — Invoice {inv_no}{ref_part}.'
                ),
                scheduled_for=today,
                channel=SmartNotification.Channel.IN_APP,
                sent_at=now,
            )
        )

    if invoice.tenant_id and not SmartNotification.objects.filter(
        tenant_id=invoice.tenant_id,
        target_audience=SmartNotification.TargetAudience.STAFF,
        notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
        message__contains=inv_no,
    ).exists():
        created.append(
            SmartNotification.objects.create(
                tenant_id=invoice.tenant_id,
                patient=None,
                target_audience=SmartNotification.TargetAudience.STAFF,
                notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
                title=f'Subscription Paid: {plan_name} ({cycle})',
                message=(
                    f'Payment of ৳{invoice.amount} via {invoice.payment_gateway} succeeded '
                    f'for Invoice {inv_no}{ref_part}. Your {plan_name} plan is now ACTIVE.'
                ),
                scheduled_for=today,
                channel=SmartNotification.Channel.IN_APP,
                sent_at=now,
            )
        )

    return created


def notify_store_payment_received(
    target_type: str, target_obj, provider: str, gateway_ref: str = ''
) -> list[SmartNotification]:
    """Create idempotent Pharmacy Staff (and Doctor for appointments) notifications on store payments."""
    if target_obj is None:
        return []

    today = timezone.localdate()
    now = timezone.now()
    prov_label = (provider or 'GATEWAY').strip().upper()
    patient = getattr(target_obj, 'patient', None)
    patient_name = patient.full_name if patient else 'Walk-in Patient'
    ref_part = f' | Ref: {gateway_ref}' if gateway_ref else ''
    created: list[SmartNotification] = []

    if target_type == 'order':
        inv_no = target_obj.invoice_no
        amount = target_obj.net_total
        if not SmartNotification.objects.filter(
            tenant_id=target_obj.tenant_id,
            target_audience=SmartNotification.TargetAudience.STAFF,
            notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
            message__contains=inv_no,
        ).exists():
            created.append(
                SmartNotification.objects.create(
                    tenant_id=target_obj.tenant_id,
                    patient=patient,
                    target_audience=SmartNotification.TargetAudience.STAFF,
                    notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
                    title=f'Order Payment Received: {inv_no} (৳{amount})',
                    message=(
                        f'{patient_name} paid ৳{amount} via {prov_label} '
                        f'for Pharmacy Order {inv_no}{ref_part}.'
                    ),
                    scheduled_for=today,
                    channel=SmartNotification.Channel.IN_APP,
                    sent_at=now,
                )
            )
        return created

    if target_type == 'appointment':
        appt_tag = f'APPT-{str(target_obj.id)[:8].upper()}'
        fee = target_obj.consultation_fee
        doc_name = target_obj.doctor_user.full_name if getattr(target_obj, 'doctor_user', None) else 'Doctor'
        if not SmartNotification.objects.filter(
            tenant_id=target_obj.tenant_id,
            target_audience=SmartNotification.TargetAudience.STAFF,
            notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
            message__contains=appt_tag,
        ).exists():
            created.append(
                SmartNotification.objects.create(
                    tenant_id=target_obj.tenant_id,
                    patient=patient,
                    target_audience=SmartNotification.TargetAudience.STAFF,
                    notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
                    title=f'Appointment Fee Paid: ৳{fee} ({patient_name})',
                    message=(
                        f'{patient_name} paid ৳{fee} via {prov_label} for consultation with '
                        f'Dr. {doc_name} ({appt_tag}){ref_part}.'
                    ),
                    scheduled_for=today,
                    channel=SmartNotification.Channel.IN_APP,
                    sent_at=now,
                )
            )
        if getattr(target_obj, 'doctor_user_id', None) and not SmartNotification.objects.filter(
            tenant_id=target_obj.tenant_id,
            recipient_user_id=target_obj.doctor_user_id,
            target_audience=SmartNotification.TargetAudience.DOCTOR,
            notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
            message__contains=appt_tag,
        ).exists():
            created.append(
                SmartNotification.objects.create(
                    tenant_id=target_obj.tenant_id,
                    patient=patient,
                    recipient_user_id=target_obj.doctor_user_id,
                    target_audience=SmartNotification.TargetAudience.DOCTOR,
                    notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
                    title=f'Consultation Payment Received: ৳{fee}',
                    message=(
                        f'{patient_name} completed fee payment (৳{fee} via {prov_label}) '
                        f'for {appt_tag}{ref_part}.'
                    ),
                    scheduled_for=today,
                    channel=SmartNotification.Channel.IN_APP,
                    sent_at=now,
                )
            )
    return created


def notify_tenant_registered(tenant, plan_name: str = '') -> SmartNotification | None:
    """Create a SuperAdmin notification when a new pharmacy tenant signs up."""
    if tenant is None:
        return None
    today = timezone.localdate()
    if SmartNotification.objects.filter(
        tenant_id=tenant.id,
        target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
        notification_type=SmartNotification.NotificationType.TENANT_REGISTERED,
    ).exists():
        return None
    plan_txt = f' on {plan_name} trial' if plan_name else ''
    return SmartNotification.objects.create(
        tenant_id=tenant.id,
        patient=None,
        target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
        notification_type=SmartNotification.NotificationType.TENANT_REGISTERED,
        title=f'New Pharmacy Registered: {tenant.pharmacy_name}',
        message=(
            f'{tenant.pharmacy_name} ({tenant.slug_subdomain}) joined{plan_txt}. '
            f'Owner: {tenant.owner_name} ({tenant.owner_email}).'
        ),
        scheduled_for=today,
        channel=SmartNotification.Channel.IN_APP,
        sent_at=timezone.now(),
    )
