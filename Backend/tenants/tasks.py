import uuid

from celery import shared_task
from django.utils import timezone

from .models import AuditLog


@shared_task(ignore_result=True)
def record_login_audit(tenant_id: str, user_id: str, email: str, user_type: str) -> None:
    """Persist staff login audit log asynchronously so login HTTP threads never block on audit inserts."""
    try:
        t_uuid = uuid.UUID(str(tenant_id))
        u_uuid = uuid.UUID(str(user_id))
    except (ValueError, TypeError):
        return

    AuditLog.objects.create(
        tenant_id=t_uuid,
        user_id=u_uuid,
        action_type=AuditLog.ActionType.LOGIN,
        entity_name='User',
        entity_id=u_uuid,
        change_details={
            'email': email,
            'user_type': user_type,
            'recorded_at': timezone.now().isoformat(),
        },
    )
