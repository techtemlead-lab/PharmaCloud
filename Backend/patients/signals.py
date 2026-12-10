from django.conf import settings
from django.db import connection, transaction
from django.db.models.signals import post_save
from django.dispatch import receiver

from core.realtime import push_notification_to_ws
from patients.models import SmartNotification


@receiver(post_save, sender=SmartNotification)
def broadcast_created_smart_notification(sender, instance: SmartNotification, created: bool, **kwargs):
    if not created:
        return

    if not getattr(settings, 'RUNNING_TESTS', False) and connection.in_atomic_block:
        transaction.on_commit(lambda: push_notification_to_ws(instance))
    else:
        push_notification_to_ws(instance)
