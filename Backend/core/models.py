import threading
import uuid

from django.contrib.auth.hashers import check_password, make_password
from django.db import models

_PASSWORD_VERIFY_SEM = threading.BoundedSemaphore(8)


class UUIDModel(models.Model):
    """Abstract base model providing a non-editable UUID primary key."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class PasswordAuthMixin(models.Model):
    """Abstract mixin providing password hashing and verification for standalone auth tables."""

    password_hash = models.CharField(max_length=255)

    class Meta:
        abstract = True

    def set_password(self, raw_password: str) -> None:
        self.password_hash = make_password(raw_password)

    def check_password(self, raw_password: str) -> bool:
        def _upgrade(raw_pwd: str) -> None:
            self.set_password(raw_pwd)
            if self.pk:
                type(self).objects.filter(pk=self.pk).update(password_hash=self.password_hash)

        with _PASSWORD_VERIFY_SEM:
            return check_password(raw_password, self.password_hash, setter=_upgrade)

    @property
    def is_authenticated(self) -> bool:
        return True


class RevokedToken(UUIDModel):
    """Stores revoked JWT token JTIs for immediate logout invalidation."""

    jti = models.CharField(max_length=64, unique=True)
    actor_type = models.CharField(max_length=20)
    actor_id = models.UUIDField()
    revoked_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField()

    class Meta:
        db_table = 'revoked_tokens'
        ordering = ['-revoked_at']
        indexes = [
            models.Index(fields=['jti'], name='idx_revoked_token_jti'),
        ]

    def __str__(self) -> str:
        return f'{self.actor_type}:{self.jti}'
