from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncJsonWebsocketConsumer
from django.db.models import Q
from django.utils import timezone

from core.realtime import (
    chat_room_group,
    patient_account_group,
    patient_profile_group,
    push_chat_read_receipt,
    serialize_chat_message,
    super_admin_group,
    tenant_staff_group,
    user_group,
)
from patients.models import ChatMessage, Patient, SmartNotification
from tenants.models import User


@database_sync_to_async
def _get_notification_groups_and_unread(actor) -> tuple[list[str], int]:
    actor_type = getattr(actor, 'actor_type', None)
    groups: list[str] = []
    unread = 0

    if actor_type == 'PATIENT':
        groups.append(patient_account_group(actor.id))
        patient_ids = list(
            Patient.objects.filter(patient_account=actor).values_list('id', flat=True)
        )
        for pid in patient_ids:
            groups.append(patient_profile_group(pid))
        unread = SmartNotification.objects.filter(
            patient_id__in=patient_ids,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            is_read=False,
        ).count()
    elif actor_type == 'STAFF':
        groups.append(user_group(actor.id))
        if getattr(actor, 'user_type', '') == User.UserType.DOCTOR:
            unread = SmartNotification.objects.filter(
                tenant_id=actor.tenant_id,
                target_audience=SmartNotification.TargetAudience.DOCTOR,
                is_read=False,
            ).filter(Q(recipient_user=actor) | Q(recipient_user__isnull=True)).count()
        else:
            groups.append(tenant_staff_group(actor.tenant_id))
            unread = (
                SmartNotification.objects.filter(
                    tenant_id=actor.tenant_id,
                    is_read=False,
                )
                .exclude(target_audience=SmartNotification.TargetAudience.SUPER_ADMIN)
                .count()
            )
    elif actor_type == 'SUPER_ADMIN':
        groups.append(super_admin_group())
        unread = SmartNotification.objects.filter(
            target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
            is_read=False,
        ).count()

    return groups, unread


@database_sync_to_async
def _mark_notification_read(actor, notification_id: str) -> int | None:
    if not notification_id:
        return None
    actor_type = getattr(actor, 'actor_type', None)
    qs = SmartNotification.objects.filter(id=notification_id)
    if actor_type == 'PATIENT':
        qs = qs.filter(patient__patient_account=actor)
    elif actor_type == 'STAFF':
        qs = qs.filter(tenant_id=actor.tenant_id).exclude(
            target_audience=SmartNotification.TargetAudience.SUPER_ADMIN
        )
    elif actor_type == 'SUPER_ADMIN':
        qs = qs.filter(target_audience=SmartNotification.TargetAudience.SUPER_ADMIN)
    else:
        return None

    updated = qs.update(is_read=True)
    if not updated:
        return None

    if actor_type == 'PATIENT':
        return SmartNotification.objects.filter(
            patient__patient_account=actor,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            is_read=False,
        ).count()
    if actor_type == 'STAFF':
        if getattr(actor, 'user_type', '') == User.UserType.DOCTOR:
            return SmartNotification.objects.filter(
                tenant_id=actor.tenant_id,
                target_audience=SmartNotification.TargetAudience.DOCTOR,
                is_read=False,
            ).filter(Q(recipient_user=actor) | Q(recipient_user__isnull=True)).count()
        return (
            SmartNotification.objects.filter(
                tenant_id=actor.tenant_id,
                is_read=False,
            )
            .exclude(target_audience=SmartNotification.TargetAudience.SUPER_ADMIN)
            .count()
        )
    return SmartNotification.objects.filter(
        target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
        is_read=False,
    ).count()


@database_sync_to_async
def _check_chat_room_access(actor, patient_id: str, doctor_id: str):
    patient = Patient.objects.select_related('tenant', 'patient_account').filter(id=patient_id).first()
    doctor = User.objects.select_related('tenant').filter(id=doctor_id).first()
    if patient is None or doctor is None or patient.tenant_id != doctor.tenant_id:
        return None

    actor_type = getattr(actor, 'actor_type', None)
    if actor_type == 'PATIENT':
        if patient.patient_account_id != actor.id:
            return None
        return {
            'patient': patient,
            'doctor': doctor,
            'sender_type': ChatMessage.SenderType.PATIENT,
            'sender_name': patient.full_name,
        }

    if actor_type == 'STAFF':
        if actor.tenant_id != patient.tenant_id:
            return None
        is_target_doctor = str(actor.id) == str(doctor.id)
        is_pharmacy_lead = getattr(actor, 'user_type', '') in (
            User.UserType.OWNER,
            User.UserType.MANAGER,
            User.UserType.PHARMACIST,
        )
        if not (is_target_doctor or is_pharmacy_lead):
            return None
        sender_type = (
            ChatMessage.SenderType.DOCTOR
            if getattr(actor, 'user_type', '') == User.UserType.DOCTOR
            else ChatMessage.SenderType.STAFF
        )
        return {
            'patient': patient,
            'doctor': doctor,
            'sender_type': sender_type,
            'sender_name': actor.full_name,
        }

    if actor_type == 'SUPER_ADMIN':
        return {
            'patient': patient,
            'doctor': doctor,
            'sender_type': ChatMessage.SenderType.STAFF,
            'sender_name': getattr(actor, 'full_name', 'Platform Support'),
        }

    return None


@database_sync_to_async
def _create_chat_message(ctx: dict, actor, body: str, appointment_id: str | None = None):
    patient = ctx['patient']
    doctor = ctx['doctor']
    sender_type = ctx['sender_type']
    actor_type = getattr(actor, 'actor_type', None)

    msg = ChatMessage.objects.create(
        tenant=patient.tenant,
        patient=patient,
        doctor_user=doctor,
        appointment_id=appointment_id or None,
        sender_type=sender_type,
        sender_user=actor if actor_type == 'STAFF' else None,
        sender_patient_account=actor if actor_type == 'PATIENT' else None,
        sender_name=ctx['sender_name'],
        body=body,
    )
    return msg, serialize_chat_message(msg)


@database_sync_to_async
def _mark_chat_messages_read(ctx: dict) -> list[str]:
    patient = ctx['patient']
    doctor = ctx['doctor']
    reader_type = ctx['sender_type']
    now = timezone.now()

    if reader_type == ChatMessage.SenderType.PATIENT:
        qs = ChatMessage.objects.filter(
            patient=patient,
            doctor_user=doctor,
            is_read=False,
        ).exclude(sender_type=ChatMessage.SenderType.PATIENT)
    else:
        qs = ChatMessage.objects.filter(
            patient=patient,
            doctor_user=doctor,
            sender_type=ChatMessage.SenderType.PATIENT,
            is_read=False,
        )
    read_ids = [str(pk) for pk in qs.values_list('id', flat=True)]
    if read_ids:
        qs.update(is_read=True, read_at=now)
    return read_ids


class NotificationConsumer(AsyncJsonWebsocketConsumer):
    """Per-actor WebSocket stream delivering real-time SmartNotifications and chat alerts."""

    groups_joined: list[str]

    async def connect(self):
        user = self.scope.get('user')
        if user is None:
            await self.close(code=4001)
            return

        groups, unread_count = await _get_notification_groups_and_unread(user)
        self.groups_joined = groups
        for group_name in self.groups_joined:
            await self.channel_layer.group_add(group_name, self.channel_name)

        await self.accept()
        await self.send_json(
            {
                'type': 'connected',
                'actor_type': getattr(user, 'actor_type', None),
                'unread_count': unread_count,
            }
        )

    async def disconnect(self, close_code):
        for group_name in getattr(self, 'groups_joined', []):
            await self.channel_layer.group_discard(group_name, self.channel_name)

    async def receive_json(self, content, **kwargs):
        action = content.get('action')
        if action == 'ping':
            await self.send_json({'type': 'pong'})
            return

        if action == 'mark_read':
            unread = await _mark_notification_read(
                self.scope.get('user'),
                str(content.get('notification_id') or ''),
            )
            if unread is not None:
                await self.send_json({'type': 'unread_count', 'unread_count': unread})

    async def notification_event(self, event):
        await self.send_json(
            {
                'type': 'notification',
                'notification': event.get('payload'),
            }
        )

    async def chat_alert(self, event):
        await self.send_json(
            {
                'type': 'chat_alert',
                'message': event.get('payload'),
            }
        )


class ChatConsumer(AsyncJsonWebsocketConsumer):
    """Real-time consultation chat WebSocket room scoped to (patient_id, doctor_id)."""

    room_group: str | None = None
    room_ctx: dict | None = None

    async def connect(self):
        user = self.scope.get('user')
        if user is None:
            await self.close(code=4001)
            return

        kwargs = self.scope.get('url_route', {}).get('kwargs', {})
        self.patient_id = str(kwargs.get('patient_id', ''))
        self.doctor_id = str(kwargs.get('doctor_id', ''))

        ctx = await _check_chat_room_access(user, self.patient_id, self.doctor_id)
        if ctx is None:
            await self.close(code=4003)
            return

        self.room_ctx = ctx
        self.room_group = chat_room_group(self.patient_id, self.doctor_id)
        await self.channel_layer.group_add(self.room_group, self.channel_name)
        await self.accept()
        await self.send_json(
            {
                'type': 'room_ready',
                'room_id': f'{self.patient_id}_{self.doctor_id}',
                'patient': self.patient_id,
                'doctor_user': self.doctor_id,
            }
        )

    async def disconnect(self, close_code):
        if getattr(self, 'room_group', None):
            await self.channel_layer.group_discard(self.room_group, self.channel_name)

    async def receive_json(self, content, **kwargs):
        if not self.room_ctx or not self.room_group:
            return
        action = content.get('action')

        if action == 'ping':
            await self.send_json({'type': 'pong'})
            return

        if action == 'typing':
            await self.channel_layer.group_send(
                self.room_group,
                {
                    'type': 'chat.typing',
                    'payload': {
                        'room_id': f'{self.patient_id}_{self.doctor_id}',
                        'sender_type': self.room_ctx['sender_type'],
                        'sender_name': self.room_ctx['sender_name'],
                        'is_typing': bool(content.get('is_typing', True)),
                    },
                },
            )
            return

        if action == 'mark_read':
            read_ids = await _mark_chat_messages_read(self.room_ctx)
            if read_ids:
                await database_sync_to_async(push_chat_read_receipt)(
                    self.patient_id,
                    self.doctor_id,
                    self.room_ctx['sender_type'],
                    read_ids,
                )
            return

        if action == 'message':
            body = str(content.get('body') or '').strip()
            if not body:
                return
            appointment_id = content.get('appointment')
            _, payload = await _create_chat_message(
                self.room_ctx,
                self.scope.get('user'),
                body,
                appointment_id=str(appointment_id) if appointment_id else None,
            )
            await self.channel_layer.group_send(
                self.room_group,
                {'type': 'chat.message', 'payload': payload},
            )

            patient = self.room_ctx['patient']
            if self.room_ctx['sender_type'] == ChatMessage.SenderType.PATIENT:
                alert_groups = {
                    user_group(self.doctor_id),
                    tenant_staff_group(patient.tenant_id),
                }
            else:
                alert_groups = {patient_profile_group(patient.id)}
                if patient.patient_account_id:
                    alert_groups.add(patient_account_group(patient.patient_account_id))
            for grp in alert_groups:
                await self.channel_layer.group_send(
                    grp,
                    {'type': 'chat.alert', 'payload': payload},
                )

    async def chat_message(self, event):
        await self.send_json(
            {
                'type': 'message',
                'message': event.get('payload'),
            }
        )

    async def chat_typing(self, event):
        await self.send_json(
            {
                'type': 'typing',
                'typing': event.get('payload'),
            }
        )

    async def chat_read(self, event):
        await self.send_json(
            {
                'type': 'read_receipt',
                'receipt': event.get('payload'),
            }
        )
