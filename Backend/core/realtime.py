from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer


def patient_account_group(account_id) -> str:
    return f'notif_patient_{account_id}'


def patient_profile_group(patient_id) -> str:
    return f'notif_patient_profile_{patient_id}'


def user_group(user_id) -> str:
    return f'notif_user_{user_id}'


def tenant_staff_group(tenant_id) -> str:
    return f'notif_tenant_staff_{tenant_id}'


def super_admin_group() -> str:
    return 'notif_super_admin'


def chat_room_group(patient_id, doctor_id) -> str:
    return f'chat_{patient_id}_{doctor_id}'


def serialize_notification_payload(notification) -> dict:
    return {
        'id': str(notification.id),
        'tenant': str(notification.tenant_id) if notification.tenant_id else None,
        'tenant_name': notification.tenant.pharmacy_name if notification.tenant_id else 'Platform',
        'patient': str(notification.patient_id) if notification.patient_id else None,
        'patient_name': notification.patient.full_name if notification.patient_id else '',
        'recipient_user': str(notification.recipient_user_id)
        if notification.recipient_user_id
        else None,
        'target_audience': notification.target_audience,
        'course': str(notification.course_id) if notification.course_id else None,
        'notification_type': notification.notification_type,
        'title': notification.title,
        'message': notification.message,
        'scheduled_for': notification.scheduled_for.isoformat()
        if notification.scheduled_for
        else None,
        'channel': notification.channel,
        'is_read': notification.is_read,
        'sent_at': notification.sent_at.isoformat() if notification.sent_at else None,
        'created_at': notification.created_at.isoformat() if notification.created_at else None,
    }


def serialize_chat_message(msg) -> dict:
    return {
        'id': str(msg.id),
        'room_id': f'{msg.patient_id}_{msg.doctor_user_id}',
        'tenant': str(msg.tenant_id),
        'patient': str(msg.patient_id),
        'patient_name': msg.patient.full_name if msg.patient_id else '',
        'doctor_user': str(msg.doctor_user_id),
        'doctor_name': msg.doctor_user.full_name if msg.doctor_user_id else '',
        'appointment': str(msg.appointment_id) if msg.appointment_id else None,
        'sender_type': msg.sender_type,
        'sender_user': str(msg.sender_user_id) if msg.sender_user_id else None,
        'sender_patient_account': str(msg.sender_patient_account_id)
        if msg.sender_patient_account_id
        else None,
        'sender_name': msg.sender_name,
        'body': msg.body,
        'is_read': msg.is_read,
        'read_at': msg.read_at.isoformat() if msg.read_at else None,
        'created_at': msg.created_at.isoformat() if msg.created_at else None,
    }


def _send_group_event(group_name: str, event_type: str, payload: dict) -> None:
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        async_to_sync(channel_layer.group_send)(
            group_name,
            {
                'type': event_type,
                'payload': payload,
            },
        )
    except Exception:
        # Never break database writes/API requests if Redis or channel layer is unavailable.
        return


def push_notification_to_ws(notification) -> None:
    payload = serialize_notification_payload(notification)
    groups: set[str] = set()

    if notification.target_audience == 'PATIENT':
        if notification.patient_id:
            groups.add(patient_profile_group(notification.patient_id))
            if getattr(notification.patient, 'patient_account_id', None):
                groups.add(patient_account_group(notification.patient.patient_account_id))
    elif notification.target_audience == 'SUPER_ADMIN':
        groups.add(super_admin_group())
    elif notification.target_audience == 'DOCTOR':
        if notification.recipient_user_id:
            groups.add(user_group(notification.recipient_user_id))
        elif notification.tenant_id:
            groups.add(tenant_staff_group(notification.tenant_id))
    else:
        if notification.recipient_user_id:
            groups.add(user_group(notification.recipient_user_id))
        elif notification.tenant_id:
            groups.add(tenant_staff_group(notification.tenant_id))

    for group_name in groups:
        _send_group_event(group_name, 'notification.event', payload)


def push_chat_message_to_ws(msg) -> None:
    payload = serialize_chat_message(msg)
    _send_group_event(
        chat_room_group(msg.patient_id, msg.doctor_user_id),
        'chat.message',
        payload,
    )

    alert_groups: set[str] = set()
    if msg.sender_type == 'PATIENT':
        alert_groups.add(user_group(msg.doctor_user_id))
        alert_groups.add(tenant_staff_group(msg.tenant_id))
    else:
        alert_groups.add(patient_profile_group(msg.patient_id))
        if getattr(msg.patient, 'patient_account_id', None):
            alert_groups.add(patient_account_group(msg.patient.patient_account_id))

    for group_name in alert_groups:
        _send_group_event(group_name, 'chat.alert', payload)


def push_chat_read_receipt(patient_id, doctor_id, reader_type: str, read_ids: list[str]) -> None:
    _send_group_event(
        chat_room_group(patient_id, doctor_id),
        'chat.read',
        {
            'room_id': f'{patient_id}_{doctor_id}',
            'patient': str(patient_id),
            'doctor_user': str(doctor_id),
            'reader_type': reader_type,
            'read_ids': read_ids,
        },
    )
