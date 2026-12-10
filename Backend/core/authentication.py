from datetime import datetime, timedelta, timezone as dt_timezone

import jwt
from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError
from django.utils import timezone
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

from core.models import RevokedToken
from patients.models import Patient, PatientAccount
from subscriptions.models import PlanFeature, TenantSubscription
from tenants.models import RolePermission, SuperAdmin, Tenant, User

ACCESS_TOKEN_LIFETIME = timedelta(minutes=15)
REFRESH_TOKEN_LIFETIME = timedelta(days=7)


def set_refresh_token_cookie(response, refresh_token: str, request=None) -> None:
    """Attach the long-lived JWT refresh token inside an HttpOnly, SameSite cookie."""
    if not refresh_token:
        return
    cookie_name = getattr(settings, 'JWT_REFRESH_COOKIE_NAME', 'pharmacy_refresh_token')
    samesite = getattr(settings, 'JWT_COOKIE_SAMESITE', 'Lax')
    secure = bool(
        getattr(settings, 'JWT_COOKIE_SECURE', False)
        or (request is not None and request.is_secure())
    )
    lifetime = settings.SIMPLE_JWT.get('REFRESH_TOKEN_LIFETIME', REFRESH_TOKEN_LIFETIME)
    response.set_cookie(
        key=cookie_name,
        value=refresh_token,
        max_age=int(lifetime.total_seconds()),
        httponly=True,
        secure=secure,
        samesite=samesite,
        path='/',
    )


def clear_auth_cookies(response) -> None:
    """Expire auth token cookies so browser storage cannot retain revoked sessions."""
    for cookie_name in (
        getattr(settings, 'JWT_REFRESH_COOKIE_NAME', 'pharmacy_refresh_token'),
        getattr(settings, 'JWT_ACCESS_COOKIE_NAME', 'pharmacy_access_token'),
    ):
        response.delete_cookie(cookie_name, path='/')


def get_actor_permissions(actor_type: str, actor_obj) -> list[str]:
    """Return sorted list of RBAC permission keys for the authenticated actor."""
    if actor_type == 'SUPER_ADMIN':
        return ['*']
    if actor_type == 'STAFF':
        if actor_obj.user_type == User.UserType.OWNER:
            return ['*']
        cache_key = f'actor_perms:{actor_obj.id}'
        if not getattr(settings, 'RUNNING_TESTS', False):
            cached = cache.get(cache_key)
            if cached is not None:
                return list(cached)
        keys = set(
            RolePermission.objects.filter(role__user_roles__user=actor_obj)
            .values_list('permission__permission_key', flat=True)
            .distinct()
        )
        if actor_obj.user_type == User.UserType.DOCTOR:
            keys.update({'telemedicine.consult', 'patients.manage'})
        result = sorted(keys)
        if not getattr(settings, 'RUNNING_TESTS', False):
            cache.set(cache_key, result, timeout=30)
        return result
    return []


def get_tenant_enabled_features(tenant_id) -> list[str]:
    """Return enabled subscription feature keys for a tenant's currently active subscription."""
    if not tenant_id:
        return []
    cache_key = f'tenant_feats:{tenant_id}'
    if not getattr(settings, 'RUNNING_TESTS', False):
        cached = cache.get(cache_key)
        if cached is not None:
            return list(cached)
    today = timezone.localdate()
    sub = (
        TenantSubscription.objects.filter(
            tenant_id=tenant_id,
            status__in=[TenantSubscription.Status.ACTIVE, TenantSubscription.Status.TRIAL],
            start_date__lte=today,
            end_date__gte=today,
        )
        .select_related('plan')
        .order_by('-end_date')
        .first()
    )
    if sub is None:
        result: list[str] = []
    else:
        keys = (
            PlanFeature.objects.filter(plan=sub.plan, is_enabled=True)
            .values_list('feature__feature_key', flat=True)
            .distinct()
        )
        result = sorted(keys)
    if not getattr(settings, 'RUNNING_TESTS', False):
        cache.set(cache_key, result, timeout=60)
    return result


def get_effective_role(actor_type: str, actor_obj) -> str:
    """Return authoritative portal role string for the authenticated actor."""
    if actor_type == 'SUPER_ADMIN':
        return 'SUPER_ADMIN'
    if actor_type == 'PATIENT':
        return 'PATIENT'
    if actor_type == 'STAFF':
        user_type = str(getattr(actor_obj, 'user_type', '') or '').upper()
        if user_type == User.UserType.DOCTOR:
            return 'DOCTOR'
        if user_type in (User.UserType.OWNER, User.UserType.MANAGER):
            return 'PHARMACY_OWNER'
        return 'STAFF'
    return ''


def _apply_actor_claims(token, actor_type: str, actor_obj, tenant=None) -> None:
    tenant_id = None
    tenant_slug = None
    branch_id = None
    user_type = actor_type

    if actor_type == 'STAFF':
        tenant_id = str(actor_obj.tenant_id)
        tenant_slug = actor_obj.tenant.slug_subdomain
        branch_id = str(actor_obj.branch_id) if actor_obj.branch_id else None
        user_type = actor_obj.user_type
    elif actor_type == 'SUPER_ADMIN':
        user_type = actor_obj.role_level
    elif actor_type == 'PATIENT' and tenant is not None:
        tenant_id = str(tenant.id)
        tenant_slug = tenant.slug_subdomain

    token['actor_type'] = actor_type
    token['actor_id'] = str(actor_obj.id)
    token['tenant_id'] = tenant_id
    token['tenant_slug'] = tenant_slug
    token['branch_id'] = branch_id
    token['user_type'] = user_type
    token['effective_role'] = get_effective_role(actor_type, actor_obj)
    token['permissions'] = get_actor_permissions(actor_type, actor_obj)


def issue_token_pair(actor_type: str, actor_obj, tenant=None) -> dict:
    """Issue a SimpleJWT access + refresh pair for SuperAdmin, Staff User, or PatientAccount."""
    refresh = RefreshToken()
    _apply_actor_claims(refresh, actor_type, actor_obj, tenant=tenant)
    return {
        'access': str(refresh.access_token),
        'refresh': str(refresh),
    }


def issue_access_token_from_claims(actor_type: str, actor_obj, tenant=None) -> str:
    """Issue a fresh SimpleJWT access token for an active actor during token refresh."""
    access = AccessToken()
    _apply_actor_claims(access, actor_type, actor_obj, tenant=tenant)
    return str(access)


def _revoked_jti_cache_key(jti: str) -> str:
    return f'revoked_jti:{jti}'


def _is_jti_revoked(jti: str | None) -> bool:
    if not jti:
        return True
    cache_key = _revoked_jti_cache_key(jti)
    cached = cache.get(cache_key)
    if cached == '1':
        return True
    if cached == '0' and not getattr(settings, 'RUNNING_TESTS', False):
        return False
    exists = RevokedToken.objects.filter(jti=jti).exists()
    if exists:
        cache.set(cache_key, '1', timeout=int(REFRESH_TOKEN_LIFETIME.total_seconds()))
        return True
    if not getattr(settings, 'RUNNING_TESTS', False):
        cache.set(cache_key, '0', timeout=60)
    return False


def decode_jwt_token(raw_token: str, expected_type: str = 'access') -> dict:
    """Validate SimpleJWT signature, expiry, token_type, and revocation status."""
    try:
        token = (
            RefreshToken(raw_token)
            if expected_type == 'refresh'
            else AccessToken(raw_token)
        )
    except TokenError as exc:
        raise AuthenticationFailed(str(exc) or 'Invalid or expired token.') from exc

    jti = token.get('jti')
    if _is_jti_revoked(jti):
        raise AuthenticationFailed('Token has been revoked.')

    return dict(token.payload)


def consume_refresh_jti(payload: dict) -> bool:
    """Atomically mark a refresh token JTI as consumed; returns False if already rotated/revoked."""
    jti = payload.get('jti')
    actor_type = payload.get('actor_type')
    actor_id = payload.get('actor_id')
    exp_ts = payload.get('exp')
    if not (jti and actor_type and actor_id):
        return False

    expires_at = (
        datetime.fromtimestamp(exp_ts, tz=dt_timezone.utc)
        if exp_ts
        else timezone.now() + REFRESH_TOKEN_LIFETIME
    )
    ttl = max(60, int((expires_at - timezone.now()).total_seconds()))
    try:
        _, created = RevokedToken.objects.get_or_create(
            jti=jti,
            defaults={
                'actor_type': actor_type,
                'actor_id': actor_id,
                'expires_at': expires_at,
            },
        )
    except IntegrityError:
        created = False

    cache.set(_revoked_jti_cache_key(jti), '1', timeout=ttl)
    return created


def revoke_token(raw_token: str) -> None:
    """Blacklist a SimpleJWT access or refresh token JTI so it can no longer be used."""
    if not raw_token:
        return
    try:
        payload = jwt.decode(
            raw_token,
            settings.SECRET_KEY,
            algorithms=['HS256'],
            options={'verify_exp': False},
        )
    except jwt.InvalidTokenError:
        return

    jti = payload.get('jti')
    actor_type = payload.get('actor_type')
    actor_id = payload.get('actor_id')
    exp_ts = payload.get('exp')
    if not (jti and actor_type and actor_id):
        return

    expires_at = (
        datetime.fromtimestamp(exp_ts, tz=dt_timezone.utc)
        if exp_ts
        else timezone.now() + REFRESH_TOKEN_LIFETIME
    )
    ttl = max(60, int((expires_at - timezone.now()).total_seconds()))
    try:
        RevokedToken.objects.get_or_create(
            jti=jti,
            defaults={
                'actor_type': actor_type,
                'actor_id': actor_id,
                'expires_at': expires_at,
            },
        )
    except IntegrityError:
        pass
    cache.set(_revoked_jti_cache_key(jti), '1', timeout=ttl)


class MultiActorJWTAuthentication(JWTAuthentication):
    """SimpleJWT-backed DRF authentication for SuperAdmin, Tenant Staff User, and PatientAccount."""

    def get_validated_token(self, raw_token: bytes):
        raw_str = raw_token.decode('utf-8') if isinstance(raw_token, bytes) else str(raw_token)
        try:
            token = AccessToken(raw_str)
        except TokenError as exc:
            raise AuthenticationFailed(str(exc) or 'Invalid authentication token.') from exc

        jti = token.get('jti')
        if _is_jti_revoked(jti):
            raise AuthenticationFailed('Token has been revoked.')
        return token

    def get_user(self, validated_token):
        actor_type = validated_token.get('actor_type')
        actor_id = validated_token.get('actor_id')

        if actor_type == 'SUPER_ADMIN':
            actor = SuperAdmin.objects.filter(id=actor_id, is_active=True).first()
            if actor is None:
                raise AuthenticationFailed('Super admin account not found or inactive.')
            actor.actor_type = 'SUPER_ADMIN'
            actor.jwt_claims = dict(validated_token.payload)
            actor.permission_keys = {'*'}
            return actor

        if actor_type == 'STAFF':
            actor = (
                User.objects.select_related('tenant', 'branch')
                .filter(id=actor_id, is_active=True)
                .first()
            )
            if actor is None:
                raise AuthenticationFailed('Staff account not found or inactive.')
            if actor.tenant.account_status in (
                Tenant.AccountStatus.SUSPENDED,
                Tenant.AccountStatus.CANCELLED,
            ):
                raise AuthenticationFailed('Pharmacy tenant account is suspended or cancelled.')
            actor.actor_type = 'STAFF'
            actor.jwt_claims = dict(validated_token.payload)
            actor.permission_keys = set(get_actor_permissions('STAFF', actor))
            return actor

        if actor_type == 'PATIENT':
            actor = PatientAccount.objects.filter(id=actor_id).first()
            if actor is None:
                raise AuthenticationFailed('Patient account not found.')
            actor.actor_type = 'PATIENT'
            actor.jwt_claims = dict(validated_token.payload)
            actor.permission_keys = set()
            return actor

        raise AuthenticationFailed('Unsupported actor type in token.')

    def authenticate(self, request):
        header = self.get_header(request)
        if header is None:
            return None

        raw_token = self.get_raw_token(header)
        if raw_token is None:
            return None

        validated_token = self.get_validated_token(raw_token)
        actor = self.get_user(validated_token)
        raw_str = raw_token.decode('utf-8') if isinstance(raw_token, bytes) else str(raw_token)

        if actor.actor_type == 'SUPER_ADMIN':
            tenant_param = request.GET.get('tenant')
            tenant_slug = request.META.get('HTTP_X_TENANT_SLUG')
            if tenant_param:
                request.tenant_id = tenant_param
            elif tenant_slug:
                tenant = Tenant.objects.filter(slug_subdomain=tenant_slug).first()
                request.tenant_id = str(tenant.id) if tenant else None
            else:
                request.tenant_id = None
        elif actor.actor_type == 'STAFF':
            request.tenant_id = str(actor.tenant_id)
        else:
            tenant_slug = (request.META.get('HTTP_X_TENANT_SLUG') or '').strip().lower()
            token_tenant_id = validated_token.get('tenant_id')
            if tenant_slug:
                tenant = Tenant.objects.filter(slug_subdomain=tenant_slug).first()
                if tenant is None:
                    raise AuthenticationFailed('Pharmacy workspace was not found.')
                if token_tenant_id and str(token_tenant_id) != str(tenant.id):
                    raise AuthenticationFailed(
                        f'Your session belongs to another pharmacy and cannot access {tenant.pharmacy_name}.'
                    )
                if not Patient.objects.filter(patient_account=actor, tenant=tenant).exists():
                    raise AuthenticationFailed(
                        f'This account is not registered with {tenant.pharmacy_name}.'
                    )
                request.tenant_id = str(tenant.id)
            elif token_tenant_id:
                request.tenant_id = str(token_tenant_id)
            else:
                request.tenant_id = None

        return (actor, raw_str)
