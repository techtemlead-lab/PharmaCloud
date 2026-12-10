from datetime import timedelta

from django.contrib.auth.hashers import make_password
from django.core.cache import cache
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from core.authentication import (
    clear_auth_cookies,
    consume_refresh_jti,
    decode_jwt_token,
    get_actor_permissions,
    get_effective_role,
    get_tenant_enabled_features,
    issue_token_pair,
    revoke_token,
    set_refresh_token_cookie,
)
from core.permissions import (
    HasRBACPermission,
    IsAuthenticatedActor,
    IsSuperAdmin,
    IsTenantStaff,
)
from core.views import TenantScopedAPIView
from patients.models import Patient, PatientAccount, PatientMedicalProfile
from patients.serializers import PatientAccountSerializer
from subscriptions.models import SubscriptionPlan, TenantSubscription

from .models import (
    AuditLog,
    Branch,
    Permission,
    Role,
    RolePermission,
    SuperAdmin,
    Tenant,
    User,
    UserRole,
)
from .serializers import (
    AuditLogSerializer,
    BranchSerializer,
    PermissionSerializer,
    RolePermissionSerializer,
    RoleSerializer,
    SuperAdminSerializer,
    TenantSerializer,
    TenantSummarySerializer,
    UserRoleSerializer,
    UserSerializer,
)
from .tasks import record_login_audit

import jwt
from django.conf import settings


def _build_auth_payload(actor_type: str, actor_obj, active_tenant=None) -> dict:
    effective_role = get_effective_role(actor_type, actor_obj)
    if actor_type == 'SUPER_ADMIN':
        return {
            'actor_type': 'SUPER_ADMIN',
            'effective_role': effective_role,
            'user': SuperAdminSerializer(actor_obj).data,
            'tenant': None,
            'branch': None,
            'permissions': ['*'],
            'plan_features': [],
        }
    if actor_type == 'STAFF':
        return {
            'actor_type': 'STAFF',
            'effective_role': effective_role,
            'user': UserSerializer(actor_obj).data,
            'tenant': TenantSummarySerializer(actor_obj.tenant).data,
            'branch': BranchSerializer(actor_obj.branch).data if actor_obj.branch else None,
            'permissions': get_actor_permissions('STAFF', actor_obj),
            'plan_features': get_tenant_enabled_features(actor_obj.tenant_id),
        }
    return {
        'actor_type': 'PATIENT',
        'effective_role': effective_role,
        'user': PatientAccountSerializer(actor_obj).data,
        'tenant': TenantSummarySerializer(active_tenant).data if active_tenant is not None else None,
        'branch': None,
        'permissions': [],
        'plan_features': [],
    }


def _check_tenant_quota(tenant_id, quota_field: str, current_count: int, label: str):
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
    if sub is not None:
        limit = getattr(sub.plan, quota_field)
        if current_count >= limit:
            raise ValidationError(
                {
                    'detail': (
                        f'Plan limit reached: {sub.plan.plan_name} allows at most '
                        f'{limit} {label}(s). Upgrade subscription to add more.'
                    )
                }
            )


def _get_client_ip(request) -> str:
    internal_secret = getattr(settings, 'INTERNAL_PROXY_SECRET', '')
    trusted_proxy = bool(getattr(settings, 'TRUST_X_FORWARDED_FOR', False)) or (
        bool(internal_secret)
        and request.META.get('HTTP_X_INTERNAL_PROXY_SECRET') == internal_secret
    )
    if trusted_proxy:
        xff = (request.META.get('HTTP_X_FORWARDED_FOR') or '').strip()
        if xff:
            return xff.split(',')[0].strip() or 'unknown'
    return (request.META.get('REMOTE_ADDR') or 'unknown').strip()


class LoginAPIView(APIView):
    """Multi-actor JWT login endpoint for Staff/Doctors, SuperAdmins, and Patient Accounts."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'login'

    def _fail_response(self, ip_fail_key: str, acct_fail_key: str, detail: str):
        ip_attempts = int(cache.get(ip_fail_key, 0) or 0) + 1
        cache.set(ip_fail_key, ip_attempts, timeout=60)
        if acct_fail_key:
            acct_attempts = int(cache.get(acct_fail_key, 0) or 0) + 1
            cache.set(acct_fail_key, acct_attempts, timeout=60)
        return Response({'detail': detail}, status=status.HTTP_401_UNAUTHORIZED)

    def _clear_failures(self, ip_fail_key: str, acct_fail_key: str) -> None:
        cache.delete(ip_fail_key)
        if acct_fail_key:
            cache.delete(acct_fail_key)

    def post(self, request):
        actor_type = str(request.data.get('actor_type', 'STAFF')).upper()
        identifier = (
            request.data.get('email')
            or request.data.get('phone')
            or request.data.get('identifier')
            or ''
        ).strip()
        password = request.data.get('password') or ''
        tenant_slug = (
            request.data.get('tenant_slug') or request.META.get('HTTP_X_TENANT_SLUG') or ''
        ).strip().lower()

        ip_fail_key = f'login_fail:{_get_client_ip(request)}'
        acct_fail_key = (
            f'login_fail_acct:{actor_type}:{identifier.lower()}' if identifier else ''
        )
        if int(cache.get(ip_fail_key, 0) or 0) >= 10 or (
            acct_fail_key and int(cache.get(acct_fail_key, 0) or 0) >= 5
        ):
            return Response(
                {'detail': 'Too many failed login attempts. Please try again in 60 seconds.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
                headers={'Retry-After': '60'},
            )

        if not identifier or not password:
            return Response(
                {'detail': 'Email/phone and password are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if actor_type == 'SUPER_ADMIN':
            admin = SuperAdmin.objects.filter(email__iexact=identifier, is_active=True).first()
            if admin is None or not admin.check_password(password):
                return self._fail_response(ip_fail_key, acct_fail_key, 'Invalid super admin credentials.')
            self._clear_failures(ip_fail_key, acct_fail_key)
            tokens = issue_token_pair('SUPER_ADMIN', admin)
            resp = Response({**tokens, **_build_auth_payload('SUPER_ADMIN', admin)})
            set_refresh_token_cookie(resp, tokens['refresh'], request)
            return resp

        if actor_type == 'PATIENT':
            if not tenant_slug:
                return Response(
                    {
                        'detail': (
                            'Patient sign-in is only allowed on your registered pharmacy subdomain '
                            'login page (e.g. http://<pharmacy-slug>.localhost:3000/login), not on '
                            'the main SaaS login page.'
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

            target_tenant = Tenant.objects.filter(slug_subdomain=tenant_slug).first()
            if target_tenant is None:
                return Response(
                    {'detail': f'Pharmacy workspace "{tenant_slug}" was not found.'},
                    status=status.HTTP_404_NOT_FOUND,
                )
            if target_tenant.account_status in (
                Tenant.AccountStatus.SUSPENDED,
                Tenant.AccountStatus.CANCELLED,
            ):
                return Response(
                    {'detail': 'This pharmacy workspace is suspended or cancelled.'},
                    status=status.HTTP_403_FORBIDDEN,
                )

            patient_acc = (
                PatientAccount.objects.filter(email__iexact=identifier).first()
                or PatientAccount.objects.filter(phone=identifier).first()
            )
            if patient_acc is None or not patient_acc.check_password(password):
                return self._fail_response(ip_fail_key, acct_fail_key, 'Invalid patient credentials.')

            if not Patient.objects.filter(patient_account=patient_acc, tenant=target_tenant).exists():
                return Response(
                    {
                        'detail': (
                            f'This account is not registered with {target_tenant.pharmacy_name}. '
                            'You can only sign in at the pharmacy where you registered.'
                        )
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )

            self._clear_failures(ip_fail_key, acct_fail_key)
            tokens = issue_token_pair('PATIENT', patient_acc, tenant=target_tenant)
            resp = Response(
                {**tokens, **_build_auth_payload('PATIENT', patient_acc, active_tenant=target_tenant)}
            )
            set_refresh_token_cookie(resp, tokens['refresh'], request)
            return resp

        if actor_type == 'STAFF':
            qs = User.objects.select_related('tenant', 'branch').filter(
                email__iexact=identifier,
                is_active=True,
            )
            if tenant_slug:
                qs = qs.filter(tenant__slug_subdomain=tenant_slug)
            matches = list(qs[:2])
            if len(matches) > 1:
                return Response(
                    {'detail': 'Multiple pharmacies match this email; please provide tenant_slug.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            staff = matches[0] if matches else None
            if staff is None or not staff.check_password(password):
                return self._fail_response(ip_fail_key, acct_fail_key, 'Invalid staff email or password.')
            if staff.tenant.account_status in (
                Tenant.AccountStatus.SUSPENDED,
                Tenant.AccountStatus.CANCELLED,
            ):
                return Response(
                    {'detail': 'This pharmacy workspace is suspended or cancelled.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
            self._clear_failures(ip_fail_key, acct_fail_key)
            if getattr(settings, 'RUNNING_TESTS', False) or cache.add(
                f'last_login_touch:{staff.id}', 1, timeout=60
            ):
                staff.last_login_at = timezone.now()
                staff.save(update_fields=['last_login_at'])
            if getattr(settings, 'RUNNING_TESTS', False):
                AuditLog.objects.create(
                    tenant=staff.tenant,
                    user=staff,
                    action_type=AuditLog.ActionType.LOGIN,
                    entity_name='User',
                    entity_id=staff.id,
                    change_details={'email': staff.email, 'user_type': staff.user_type},
                )
            else:
                try:
                    record_login_audit.delay(
                        str(staff.tenant_id),
                        str(staff.id),
                        staff.email,
                        staff.user_type,
                    )
                except Exception:
                    AuditLog.objects.create(
                        tenant=staff.tenant,
                        user=staff,
                        action_type=AuditLog.ActionType.LOGIN,
                        entity_name='User',
                        entity_id=staff.id,
                        change_details={'email': staff.email, 'user_type': staff.user_type},
                    )
            tokens = issue_token_pair('STAFF', staff)
            resp = Response({**tokens, **_build_auth_payload('STAFF', staff)})
            set_refresh_token_cookie(resp, tokens['refresh'], request)
            return resp

        return Response(
            {'detail': 'Invalid actor_type. Expected STAFF, SUPER_ADMIN, or PATIENT.'},
            status=status.HTTP_400_BAD_REQUEST,
        )


class LogoutAPIView(TenantScopedAPIView):
    """Revokes current access JWT and refresh JWT (from body or HttpOnly cookie) and clears auth cookies."""

    permission_classes = [AllowAny]

    def post(self, request):
        if isinstance(request.auth, str):
            revoke_token(request.auth)
        refresh_cookie_name = getattr(settings, 'JWT_REFRESH_COOKIE_NAME', 'pharmacy_refresh_token')
        refresh_token = request.data.get('refresh') or request.COOKIES.get(refresh_cookie_name)
        if isinstance(refresh_token, str) and refresh_token.strip():
            revoke_token(refresh_token.strip())

        if getattr(request, 'user', None) and getattr(request.user, 'is_authenticated', False):
            if self.get_actor_type(request) == 'STAFF':
                self.log_audit(
                    request,
                    AuditLog.ActionType.LOGOUT,
                    'User',
                    entity_id=request.user.id,
                    change_details={'email': request.user.email},
                )
        resp = Response({'detail': 'Logged out successfully.'}, status=status.HTTP_200_OK)
        clear_auth_cookies(resp)
        return resp


class RefreshTokenAPIView(APIView):
    """Exchanges a valid non-revoked refresh JWT (from HttpOnly cookie or body) for a fresh access JWT."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        refresh_cookie_name = getattr(settings, 'JWT_REFRESH_COOKIE_NAME', 'pharmacy_refresh_token')
        raw_refresh = (
            request.COOKIES.get(refresh_cookie_name) or request.data.get('refresh') or ''
        ).strip()
        if not raw_refresh:
            return Response(
                {'detail': 'Refresh token is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payload = decode_jwt_token(raw_refresh, expected_type='refresh')
        except AuthenticationFailed as exc:
            return Response(
                {'detail': str(exc)},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        actor_type = payload.get('actor_type')
        actor_id = payload.get('actor_id')

        actor_obj = None
        if actor_type == 'SUPER_ADMIN':
            actor_obj = SuperAdmin.objects.filter(id=actor_id, is_active=True).first()
        elif actor_type == 'STAFF':
            actor_obj = (
                User.objects.select_related('tenant', 'branch')
                .filter(id=actor_id, is_active=True)
                .first()
            )
        elif actor_type == 'PATIENT':
            actor_obj = PatientAccount.objects.filter(id=actor_id).first()

        if actor_obj is None:
            return Response(
                {'detail': 'Account no longer active.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        if actor_type == 'STAFF' and actor_obj.tenant.account_status in (
            Tenant.AccountStatus.SUSPENDED,
            Tenant.AccountStatus.CANCELLED,
        ):
            return Response(
                {'detail': 'Pharmacy tenant account is suspended or cancelled.'},
                status=status.HTTP_403_FORBIDDEN,
            )

        token_tenant = None
        if actor_type == 'PATIENT' and payload.get('tenant_id'):
            token_tenant = Tenant.objects.filter(pk=payload.get('tenant_id')).first()

        if not consume_refresh_jti(payload):
            return Response(
                {'detail': 'Refresh token has already been rotated or revoked.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        tokens = issue_token_pair(actor_type, actor_obj, tenant=token_tenant)
        resp = Response(
            {
                **tokens,
                **_build_auth_payload(actor_type, actor_obj, active_tenant=token_tenant),
            },
            status=status.HTTP_200_OK,
        )
        set_refresh_token_cookie(resp, tokens['refresh'], request)
        return resp


class MeAPIView(APIView):
    """Returns the authenticated actor profile, permissions, and active plan features."""

    permission_classes = [IsAuthenticatedActor]

    def get(self, request):
        actor_type = getattr(request.user, 'actor_type', None)
        tenant_id = getattr(request, 'tenant_id', None)
        cache_key = f"auth_me:{actor_type}:{request.user.id}:{tenant_id or 'none'}"
        if not getattr(settings, 'RUNNING_TESTS', False):
            cached = cache.get(cache_key)
            if cached is not None:
                return Response(cached, status=status.HTTP_200_OK)

        active_tenant = None
        if actor_type == 'PATIENT' and tenant_id:
            active_tenant = Tenant.objects.filter(pk=tenant_id).first()
        payload = _build_auth_payload(actor_type, request.user, active_tenant=active_tenant)
        if not getattr(settings, 'RUNNING_TESTS', False):
            cache.set(cache_key, payload, timeout=15)
        return Response(payload, status=status.HTTP_200_OK)


class RegisterTenantAPIView(APIView):
    """Self-service pharmacy tenant onboarding: provisions tenant, branch, roles, owner & trial."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        pharmacy_name = (request.data.get('pharmacy_name') or '').strip()
        slug_subdomain = (request.data.get('slug_subdomain') or '').strip().lower()
        owner_name = (request.data.get('owner_name') or '').strip()
        owner_email = (request.data.get('owner_email') or '').strip().lower()
        owner_phone = (request.data.get('owner_phone') or '').strip()
        drug_license_no = (request.data.get('drug_license_no') or '').strip()
        password = request.data.get('password') or ''
        plan_code = (request.data.get('plan_code') or 'standard').strip().lower()

        if not all([pharmacy_name, slug_subdomain, owner_name, owner_email, owner_phone, password]):
            return Response(
                {
                    'detail': (
                        'pharmacy_name, slug_subdomain, owner_name, owner_email, '
                        'owner_phone, and password are required.'
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(password) < 8:
            return Response(
                {'password': ['Password must be at least 8 characters.']},
                status=status.HTTP_400_BAD_REQUEST,
            )

        tenant_serializer = TenantSerializer(
            data={
                'pharmacy_name': pharmacy_name,
                'slug_subdomain': slug_subdomain,
                'owner_name': owner_name,
                'owner_email': owner_email,
                'owner_phone': owner_phone,
                'drug_license_no': drug_license_no,
                'account_status': Tenant.AccountStatus.TRIAL,
            }
        )
        tenant_serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            tenant = tenant_serializer.save()
            main_branch = Branch.objects.create(
                tenant=tenant,
                branch_name=f'{pharmacy_name} Main',
                branch_code=f'{slug_subdomain[:6].upper()}-01',
                phone=owner_phone,
                is_main_branch=True,
                is_active=True,
            )

            all_perms = {p.permission_key: p for p in Permission.objects.all()}
            default_roles = {
                'Owner': list(all_perms.keys()),
                'Pharmacist': [
                    'pos.create_sale',
                    'inventory.manage_stock',
                    'inventory.edit_rack',
                    'prescriptions.verify',
                    'patients.manage',
                ],
                'Cashier': ['pos.create_sale', 'pos.apply_discount', 'patients.manage'],
                'Doctor': ['telemedicine.consult', 'patients.manage'],
            }
            owner_role = None
            for role_name, perm_keys in default_roles.items():
                role = Role.objects.create(
                    tenant=tenant,
                    name=role_name,
                    description=f'Default {role_name} role',
                    is_system_default=True,
                )
                if role_name == 'Owner':
                    owner_role = role
                RolePermission.objects.bulk_create(
                    [
                        RolePermission(role=role, permission=all_perms[k])
                        for k in perm_keys
                        if k in all_perms
                    ]
                )

            owner_user = User.objects.create(
                tenant=tenant,
                branch=main_branch,
                full_name=owner_name,
                email=owner_email,
                phone=owner_phone,
                password_hash=make_password(password),
                user_type=User.UserType.OWNER,
                is_active=True,
                last_login_at=timezone.now(),
            )
            if owner_role is not None:
                UserRole.objects.create(
                    user=owner_user,
                    role=owner_role,
                    assigned_by_user=owner_user,
                )

            plan = (
                SubscriptionPlan.objects.filter(plan_code=plan_code, is_active=True).first()
                or SubscriptionPlan.objects.filter(is_active=True).first()
            )
            if plan is not None:
                today = timezone.localdate()
                TenantSubscription.objects.create(
                    tenant=tenant,
                    plan=plan,
                    billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
                    status=TenantSubscription.Status.TRIAL,
                    start_date=today,
                    end_date=today + timedelta(days=14),
                    auto_renew=False,
                )

            AuditLog.objects.create(
                tenant=tenant,
                user=owner_user,
                action_type=AuditLog.ActionType.CREATE,
                entity_name='Tenant',
                entity_id=tenant.id,
                change_details={'slug_subdomain': slug_subdomain, 'plan_code': plan_code},
            )

        from patients.notifications import notify_tenant_registered

        notify_tenant_registered(tenant, plan.plan_name if plan is not None else '')

        tokens = issue_token_pair('STAFF', owner_user)
        resp = Response(
            {**tokens, **_build_auth_payload('STAFF', owner_user)},
            status=status.HTTP_201_CREATED,
        )
        set_refresh_token_cookie(resp, tokens['refresh'], request)
        return resp


class RegisterPatientAPIView(APIView):
    """Self-service patient portal registration, linking patient profile to active storefront pharmacy."""

    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = 'register'

    def post(self, request):
        full_name = (request.data.get('full_name') or '').strip()
        phone = (request.data.get('phone') or '').strip()
        email = (request.data.get('email') or '').strip().lower()
        password = request.data.get('password') or ''
        gender = (request.data.get('gender') or '').strip().upper()
        blood_group = (request.data.get('blood_group') or '').strip()
        address = (request.data.get('address') or '').strip()
        tenant_slug = (
            (request.data.get('tenant_slug') or request.META.get('HTTP_X_TENANT_SLUG') or '')
            .strip()
            .lower()
        )

        if len(full_name) < 2:
            return Response(
                {'detail': 'Full name must be at least 2 characters.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(phone) < 7:
            return Response(
                {'detail': 'A valid phone number is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(password) < 6:
            return Response(
                {'detail': 'Password must be at least 6 characters.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if gender not in ('', 'MALE', 'FEMALE', 'OTHER'):
            gender = ''

        if PatientAccount.objects.filter(phone=phone).exists():
            return Response(
                {'detail': 'A patient account with this phone number already exists. Please sign in.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if email and PatientAccount.objects.filter(email__iexact=email).exists():
            return Response(
                {'detail': 'A patient account with this email already exists. Please sign in.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        with transaction.atomic():
            account = PatientAccount.objects.create(
                phone=phone,
                email=email or None,
                password_hash=make_password(password),
                is_verified=True,
            )

            tenant = None
            if tenant_slug:
                tenant = Tenant.objects.filter(
                    slug_subdomain=tenant_slug,
                    account_status__in=[Tenant.AccountStatus.ACTIVE, Tenant.AccountStatus.TRIAL],
                ).first()
            if tenant is None:
                tenant = Tenant.objects.filter(
                    account_status__in=[Tenant.AccountStatus.ACTIVE, Tenant.AccountStatus.TRIAL]
                ).first()

            if tenant is not None:
                patient = Patient.objects.create(
                    tenant=tenant,
                    patient_account=account,
                    full_name=full_name,
                    phone=phone,
                    gender=gender,
                    blood_group=blood_group,
                    address=address,
                )
                PatientMedicalProfile.objects.get_or_create(
                    patient=patient,
                    defaults={'tenant': tenant},
                )

        tokens = issue_token_pair('PATIENT', account, tenant=tenant)
        resp = Response(
            {**tokens, **_build_auth_payload('PATIENT', account, active_tenant=tenant)},
            status=status.HTTP_201_CREATED,
        )
        set_refresh_token_cookie(resp, tokens['refresh'], request)
        return resp


# ==========================================
# LAYER 1 RESOURCE APIViews
# ==========================================


class SuperAdminListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        return self.paginate_and_respond(SuperAdmin.objects.all(), SuperAdminSerializer, request)

    def post(self, request):
        serializer = SuperAdminSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class SuperAdminDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request, pk):
        obj = SuperAdmin.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(SuperAdminSerializer(obj).data)

    def patch(self, request, pk):
        obj = SuperAdmin.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = SuperAdminSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class TenantListCreateAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsSuperAdmin()]
        return [IsTenantStaff()]

    def get(self, request):
        qs = Tenant.objects.all()
        if self.get_actor_type(request) == 'STAFF':
            qs = qs.filter(id=request.user.tenant_id)
        return self.paginate_and_respond(qs, TenantSerializer, request)

    def post(self, request):
        serializer = TenantSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TenantDetailAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method in ('PATCH', 'PUT', 'DELETE'):
            return [IsSuperAdmin()]
        return [IsTenantStaff()]

    def _get_tenant(self, request, pk):
        obj = Tenant.objects.filter(pk=pk).first()
        if obj is None:
            return None, Response({'detail': 'Tenant not found.'}, status=status.HTTP_404_NOT_FOUND)
        if self.get_actor_type(request) == 'STAFF' and str(obj.id) != str(request.user.tenant_id):
            return None, Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
        return obj, None

    def get(self, request, pk):
        obj, err = self._get_tenant(request, pk)
        if err:
            return err
        return Response(TenantSerializer(obj).data)

    def patch(self, request, pk):
        obj, err = self._get_tenant(request, pk)
        if err:
            return err
        serializer = TenantSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj, err = self._get_tenant(request, pk)
        if err:
            return err
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class BranchListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        qs = self.filter_by_tenant(Branch.objects.select_related('tenant'), request)
        return self.paginate_and_respond(qs, BranchSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        tenant_id = data.get('tenant')
        if tenant_id:
            _check_tenant_quota(
                tenant_id,
                'max_branches',
                Branch.objects.filter(tenant_id=tenant_id).count(),
                'branch',
            )
        serializer = BranchSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        branch = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Branch',
            entity_id=branch.id,
            change_details={'branch_code': branch.branch_code},
            tenant_id=branch.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class BranchDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'rbac.manage_roles',
        'PUT': 'rbac.manage_roles',
        'DELETE': 'rbac.manage_roles',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Branch, pk, request)
        return Response(BranchSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Branch, pk, request)
        serializer = BranchSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.log_audit(request, AuditLog.ActionType.UPDATE, 'Branch', entity_id=obj.id)
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Branch, pk, request)
        obj_id = obj.id
        tenant_id = obj.tenant_id
        obj.delete()
        self.log_audit(
            request, AuditLog.ActionType.DELETE, 'Branch', entity_id=obj_id, tenant_id=tenant_id
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RoleListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        qs = self.filter_by_tenant(
            Role.objects.prefetch_related('role_permissions__permission'), request
        )
        return self.paginate_and_respond(qs, RoleSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = RoleSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        role = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Role',
            entity_id=role.id,
            change_details={'name': role.name},
            tenant_id=role.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RoleDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'rbac.manage_roles',
        'PUT': 'rbac.manage_roles',
        'DELETE': 'rbac.manage_roles',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Role, pk, request)
        return Response(RoleSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Role, pk, request)
        serializer = RoleSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.log_audit(request, AuditLog.ActionType.UPDATE, 'Role', entity_id=obj.id)
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Role, pk, request)
        if obj.is_system_default:
            return Response(
                {'detail': 'System default roles cannot be deleted.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        role_id = obj.id
        role_name = obj.name
        tenant_id = obj.tenant_id
        obj.delete()
        self.log_audit(
            request,
            AuditLog.ActionType.DELETE,
            'Role',
            entity_id=role_id,
            change_details={'name': role_name},
            tenant_id=tenant_id,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class PermissionListCreateAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsSuperAdmin()]
        return [IsTenantStaff()]

    def get(self, request):
        return self.paginate_and_respond(Permission.objects.all(), PermissionSerializer, request)

    def post(self, request):
        serializer = PermissionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RolePermissionListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        qs = RolePermission.objects.select_related('role', 'permission')
        tenant_id = self.resolve_tenant_id(request)
        if tenant_id:
            qs = qs.filter(role__tenant_id=tenant_id)
        return self.paginate_and_respond(qs, RolePermissionSerializer, request)

    def post(self, request):
        serializer = RolePermissionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        role = serializer.validated_data['role']
        if self.get_actor_type(request) == 'STAFF' and str(role.tenant_id) != str(
            request.user.tenant_id
        ):
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RolePermissionDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'DELETE': 'rbac.manage_roles'}

    def delete(self, request, pk):
        obj = RolePermission.objects.select_related('role').filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if self.get_actor_type(request) == 'STAFF' and str(obj.role.tenant_id) != str(
            request.user.tenant_id
        ):
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class UserListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        qs = self.filter_by_tenant(
            User.objects.select_related('branch').prefetch_related('user_roles__role'),
            request,
        )
        return self.paginate_and_respond(qs, UserSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        tenant_id = data.get('tenant')
        if tenant_id:
            _check_tenant_quota(
                tenant_id,
                'max_users',
                User.objects.filter(tenant_id=tenant_id).count(),
                'user',
            )
        serializer = UserSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        user = serializer.save()
        if user.user_type == User.UserType.DOCTOR:
            doctor_role = Role.objects.filter(
                tenant_id=user.tenant_id,
                name__iexact='Doctor',
            ).first()
            if doctor_role is not None:
                UserRole.objects.get_or_create(
                    user=user,
                    role=doctor_role,
                    defaults={
                        'assigned_by': request.user
                        if getattr(request.user, 'actor_type', None) == 'STAFF'
                        else None
                    },
                )
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'User',
            entity_id=user.id,
            change_details={'email': user.email, 'user_type': user.user_type},
            tenant_id=user.tenant_id,
        )
        return Response(UserSerializer(user).data, status=status.HTTP_201_CREATED)


class UserDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'rbac.manage_roles',
        'PUT': 'rbac.manage_roles',
        'DELETE': 'rbac.manage_roles',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(User, pk, request, select_related=('branch',))
        return Response(UserSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(User, pk, request)
        serializer = UserSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.log_audit(request, AuditLog.ActionType.UPDATE, 'User', entity_id=obj.id)
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(User, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MyDoctorProfileAPIView(TenantScopedAPIView):
    """Allows an authenticated doctor/staff member to view and update their own clinical profile & schedule."""

    permission_classes = [IsTenantStaff]
    ALLOWED_FIELDS = (
        'full_name',
        'phone',
        'specialty',
        'qualification',
        'experience_years',
        'consultation_fee',
        'bio',
        'available_days',
        'slot_start_hour',
        'slot_end_hour',
    )

    def get(self, request):
        if self.get_actor_type(request) != 'STAFF':
            raise PermissionDenied('Only pharmacy staff and doctor accounts have a staff clinical profile.')
        return Response(UserSerializer(request.user).data)

    def patch(self, request):
        if self.get_actor_type(request) != 'STAFF':
            raise PermissionDenied('Only pharmacy staff and doctor accounts can update their profile.')
        filtered = {k: request.data[k] for k in self.ALLOWED_FIELDS if k in request.data}
        start_hour = int(
            filtered.get('slot_start_hour', getattr(request.user, 'slot_start_hour', 10))
        )
        end_hour = int(
            filtered.get('slot_end_hour', getattr(request.user, 'slot_end_hour', 20))
        )
        if start_hour < 0 or end_hour > 23 or start_hour >= end_hour:
            raise ValidationError(
                {'slot_end_hour': 'End hour must be later than start hour (0–23).'}
            )
        serializer = UserSerializer(request.user, data=filtered, partial=True)
        serializer.is_valid(raise_exception=True)
        user_obj = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'User',
            entity_id=user_obj.id,
            change_details={'updated_fields': list(filtered.keys())},
            tenant_id=user_obj.tenant_id,
        )
        return Response(serializer.data)


class UserRoleListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        qs = UserRole.objects.select_related('user', 'role')
        tenant_id = self.resolve_tenant_id(request)
        if tenant_id:
            qs = qs.filter(user__tenant_id=tenant_id)
        return self.paginate_and_respond(qs, UserRoleSerializer, request)

    def post(self, request):
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        if self.get_actor_type(request) == 'STAFF' and 'assigned_by_user' not in data:
            data['assigned_by_user'] = str(request.user.id)
        serializer = UserRoleSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        user_obj = serializer.validated_data['user']
        if self.get_actor_type(request) == 'STAFF' and str(user_obj.tenant_id) != str(
            request.user.tenant_id
        ):
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
        ur = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'UserRole',
            entity_id=ur.id,
            change_details={'user': str(ur.user_id), 'role': ur.role.name},
            tenant_id=user_obj.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class UserRoleDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'DELETE': 'rbac.manage_roles'}

    def delete(self, request, pk):
        obj = UserRole.objects.select_related('user', 'role').filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        if self.get_actor_type(request) == 'STAFF' and str(obj.user.tenant_id) != str(
            request.user.tenant_id
        ):
            return Response({'detail': 'Forbidden.'}, status=status.HTTP_403_FORBIDDEN)
        if (
            self.get_actor_type(request) == 'STAFF'
            and str(obj.user_id) == str(request.user.id)
            and obj.role.is_system_default
            and obj.role.name.lower() == 'owner'
        ):
            return Response(
                {'detail': 'You cannot revoke your own Owner role.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        ur_id = obj.id
        user_name = obj.user.full_name
        role_name = obj.role.name
        tenant_id = obj.user.tenant_id
        obj.delete()
        self.log_audit(
            request,
            AuditLog.ActionType.DELETE,
            'UserRole',
            entity_id=ur_id,
            change_details={'user': user_name, 'role': role_name},
            tenant_id=tenant_id,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AuditLogListAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    required_permission = 'rbac.manage_roles'

    def get(self, request):
        qs = self.filter_by_tenant(AuditLog.objects.select_related('user'), request)
        action_type = request.GET.get('action_type')
        entity_name = request.GET.get('entity_name')
        if action_type:
            qs = qs.filter(action_type=action_type)
        if entity_name:
            qs = qs.filter(entity_name__iexact=entity_name)
        return self.paginate_and_respond(qs, AuditLogSerializer, request)


class TenantResolveBySlugAPIView(APIView):
    """Publicly resolves a custom subdomain slug (e.g., rosida.pharmacy.com) to workspace branding & summary."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, slug):
        from pharmacy.models import Medicine, MedicineCategory, StockBatch
        from pharmacy.serializers import MedicineCategorySerializer, StockBatchSerializer
        from subscriptions.gateways import is_gateway_configured
        from subscriptions.models import PaymentGatewayConfig

        slug_norm = slug.strip().lower()
        cache_key = f'public_storefront:{slug_norm}'
        if not getattr(settings, 'RUNNING_TESTS', False):
            cached_storefront = cache.get(cache_key)
            if cached_storefront is not None:
                return Response(cached_storefront, status=status.HTTP_200_OK)

        tenant = Tenant.objects.filter(slug_subdomain=slug_norm).first()
        if tenant is None:
            return Response(
                {'detail': f'Pharmacy workspace "{slug}" was not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        branches = Branch.objects.filter(tenant=tenant, is_active=True)
        doctors = User.objects.select_related('branch').filter(
            tenant=tenant, user_type=User.UserType.DOCTOR, is_active=True
        )
        categories = MedicineCategory.objects.filter(tenant=tenant, is_active=True)
        today = timezone.localdate()
        batches = list(
            StockBatch.objects.select_related('medicine', 'medicine__category', 'rack', 'branch')
            .filter(tenant=tenant, available_qty__gt=0, expiry_date__gte=today)
            .order_by('expiry_date')[:120]
        )

        serialized_batches = StockBatchSerializer(batches, many=True).data
        enriched_batches = []
        for batch_obj, batch_data in zip(batches, serialized_batches):
            med = batch_obj.medicine
            enriched_batches.append(
                {
                    **batch_data,
                    'medicine_id': str(med.id) if med else str(batch_obj.medicine_id),
                    'manufacturer': med.manufacturer if med else '',
                    'category_id': str(med.category_id) if med and med.category_id else None,
                    'category_name': (
                        med.category.name if med and med.category_id else None
                    ),
                    'strength': med.strength if med else '',
                    'dosage_form': med.dosage_form if med else '',
                    'requires_prescription': bool(med.requires_prescription) if med else False,
                    'branch_name': batch_obj.branch.branch_name if batch_obj.branch_id else None,
                }
            )

        store_gateways = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant=tenant,
            is_active=True,
        ).order_by('-is_default', 'provider')
        active_payment_methods = [
            {
                'provider': gw.provider,
                'display_name': gw.display_name or gw.provider.upper(),
            }
            for gw in store_gateways
            if is_gateway_configured(gw.provider, gw.credentials)
        ]

        storefront_payload = {
            'tenant': {
                **TenantSummarySerializer(tenant).data,
                'owner_phone': tenant.owner_phone,
                'drug_license_no': tenant.drug_license_no,
            },
            'branches': BranchSerializer(branches, many=True).data,
            'doctors': [
                {
                    'id': str(d.id),
                    'full_name': d.full_name,
                    'branch': str(d.branch_id) if d.branch_id else None,
                    'branch_name': d.branch.branch_name if d.branch_id else None,
                    'specialty': d.specialty or 'General Physician',
                    'qualification': d.qualification or '',
                    'experience_years': d.experience_years or 0,
                    'consultation_fee': str(d.consultation_fee),
                    'available_days': d.available_days or '',
                    'bio': d.bio or '',
                    'slot_start_hour': d.slot_start_hour,
                    'slot_end_hour': d.slot_end_hour,
                }
                for d in doctors
            ],
            'categories': MedicineCategorySerializer(categories, many=True).data,
            'featured_batches': enriched_batches,
            'total_medicines': Medicine.objects.filter(tenant=tenant).count(),
            'active_payment_methods': active_payment_methods,
        }
        if not getattr(settings, 'RUNNING_TESTS', False):
            cache.set(cache_key, storefront_payload, timeout=20)
        return Response(storefront_payload, status=status.HTTP_200_OK)


class MyWorkspaceSettingsAPIView(TenantScopedAPIView):
    """Allows a Pharmacy Owner to inspect and update their custom subdomain slug & branding."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'PATCH': 'rbac.manage_roles', 'PUT': 'rbac.manage_roles'}

    def get(self, request):
        tenant_id = self.resolve_tenant_id(request)
        tenant = Tenant.objects.filter(pk=tenant_id).first()
        if tenant is None:
            return Response({'detail': 'Tenant not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(TenantSerializer(tenant).data)

    def patch(self, request):
        actor_type = self.get_actor_type(request)
        if actor_type == 'STAFF':
            perms = getattr(request.user, 'permission_keys', set())
            if '*' not in perms and 'rbac.manage_roles' not in perms:
                raise PermissionDenied('Only pharmacy owners or admins can update workspace settings.')

        tenant_id = self.resolve_tenant_id(request)
        tenant = Tenant.objects.filter(pk=tenant_id).first()
        if tenant is None:
            return Response({'detail': 'Tenant not found.'}, status=status.HTTP_404_NOT_FOUND)

        allowed_fields = {
            k: v
            for k, v in request.data.items()
            if k
            in (
                'pharmacy_name',
                'slug_subdomain',
                'owner_phone',
                'drug_license_no',
                'logo_url',
                'tagline',
            )
        }
        if 'slug_subdomain' in allowed_fields and isinstance(allowed_fields['slug_subdomain'], str):
            allowed_fields['slug_subdomain'] = allowed_fields['slug_subdomain'].strip().lower()

        serializer = TenantSerializer(tenant, data=allowed_fields, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'Tenant',
            entity_id=updated.id,
            change_details={'slug_subdomain': updated.slug_subdomain},
            tenant_id=updated.id,
        )
        return Response(serializer.data)


class SuperAdminGlobalOverviewAPIView(APIView):
    """Root-level platform analytics, subscriber lifecycle & system health for Super Admins."""

    permission_classes = [IsSuperAdmin]

    def get(self, request):
        from decimal import Decimal

        from core.models import RevokedToken
        from patients.models import (
            EPrescription,
            MedicationCourse,
            Patient,
            SmartNotification,
            TelemedicineAppointment,
        )
        from pharmacy.models import Medicine, MedicineCategory, SalesOrder, StockBatch
        from subscriptions.models import SubscriptionInvoice, TenantSubscription

        sales_total = SalesOrder.objects.aggregate(total=Sum('net_total'))['total'] or Decimal('0.00')
        sub_paid = (
            SubscriptionInvoice.objects.filter(
                payment_status=SubscriptionInvoice.PaymentStatus.PAID
            ).aggregate(total=Sum('amount'))['total']
            or Decimal('0.00')
        )
        sub_pending = (
            SubscriptionInvoice.objects.filter(
                payment_status=SubscriptionInvoice.PaymentStatus.PENDING
            ).aggregate(total=Sum('amount'))['total']
            or Decimal('0.00')
        )

        # Purchase & inventory valuation across all tenant stock batches
        total_purchase_val = Decimal('0.00')
        stock_cost_val = Decimal('0.00')
        stock_retail_val = Decimal('0.00')
        for init_qty, avail_qty, p_price, s_price in StockBatch.objects.values_list(
            'initial_qty', 'available_qty', 'purchase_price', 'selling_price'
        ):
            p = Decimal(p_price or 0)
            s = Decimal(s_price or 0)
            total_purchase_val += Decimal(init_qty or 0) * p
            stock_cost_val += Decimal(avail_qty or 0) * p
            stock_retail_val += Decimal(avail_qty or 0) * s

        tenants = Tenant.objects.all().order_by('-created_at')
        subscribers = []
        for t in tenants:
            sub = TenantSubscription.get_current_for_tenant(t.id)
            paid_sum = (
                SubscriptionInvoice.objects.filter(
                    tenant=t, payment_status=SubscriptionInvoice.PaymentStatus.PAID
                ).aggregate(total=Sum('amount'))['total']
                or Decimal('0.00')
            )
            pending_sum = (
                SubscriptionInvoice.objects.filter(
                    tenant=t, payment_status=SubscriptionInvoice.PaymentStatus.PENDING
                ).aggregate(total=Sum('amount'))['total']
                or Decimal('0.00')
            )
            subscribers.append(
                {
                    'tenant_id': str(t.id),
                    'pharmacy_name': t.pharmacy_name,
                    'slug_subdomain': t.slug_subdomain,
                    'owner_name': t.owner_name,
                    'owner_email': t.owner_email,
                    'drug_license_no': t.drug_license_no,
                    'account_status': t.account_status,
                    'subscription_id': str(sub.id) if sub else None,
                    'plan_id': str(sub.plan_id) if sub else None,
                    'plan_name': sub.plan.plan_name if sub else 'No Plan',
                    'plan_code': sub.plan.plan_code if sub else '',
                    'billing_cycle': sub.billing_cycle if sub else 'MONTHLY',
                    'subscription_status': sub.status if sub else 'NONE',
                    'start_date': sub.start_date.isoformat() if sub else None,
                    'end_date': sub.end_date.isoformat() if sub else None,
                    'active_users': User.objects.filter(tenant=t, is_active=True).count(),
                    'max_users': sub.plan.max_users if sub else 0,
                    'active_branches': Branch.objects.filter(tenant=t, is_active=True).count(),
                    'max_branches': sub.plan.max_branches if sub else 0,
                    'total_paid': f'{paid_sum:.2f}',
                    'pending_amount': f'{pending_sum:.2f}',
                }
            )

        categories = MedicineCategory.objects.select_related('tenant').all()[:50]
        doctors = User.objects.select_related('tenant', 'branch').filter(
            user_type=User.UserType.DOCTOR
        )[:50]
        recent_orders = SalesOrder.objects.select_related('tenant', 'branch').order_by(
            '-created_at'
        )[:15]
        recent_subscription_invoices = SubscriptionInvoice.objects.select_related(
            'tenant', 'subscription', 'subscription__plan'
        ).order_by('-created_at', '-paid_at', '-invoice_number')[:20]
        recent_audits = AuditLog.objects.select_related('tenant', 'user').order_by(
            '-created_at'
        )[:20]

        return Response(
            {
                'counts': {
                    'tenants': tenants.count(),
                    'active_tenants': tenants.filter(account_status=Tenant.AccountStatus.ACTIVE).count(),
                    'trial_tenants': tenants.filter(account_status=Tenant.AccountStatus.TRIAL).count(),
                    'suspended_tenants': tenants.filter(
                        account_status=Tenant.AccountStatus.SUSPENDED
                    ).count(),
                    'branches': Branch.objects.count(),
                    'doctors': User.objects.filter(user_type=User.UserType.DOCTOR).count(),
                    'categories': MedicineCategory.objects.count(),
                    'medicines': Medicine.objects.count(),
                    'patients': Patient.objects.count(),
                    'total_orders': SalesOrder.objects.count(),
                    'active_courses': MedicationCourse.objects.filter(
                        status=MedicationCourse.Status.ACTIVE
                    ).count(),
                    'smart_notifications': SmartNotification.objects.count(),
                    'audit_logs': AuditLog.objects.count(),
                    'sales_revenue': f'{sales_total:.2f}',
                    'subscription_revenue': f'{sub_paid:.2f}',
                    'pending_subscription_revenue': f'{sub_pending:.2f}',
                },
                'commerce_overview': {
                    'total_purchase_value': f'{total_purchase_val:.2f}',
                    'current_stock_cost_value': f'{stock_cost_val:.2f}',
                    'current_stock_retail_value': f'{stock_retail_val:.2f}',
                    'total_sales_revenue': f'{sales_total:.2f}',
                    'total_orders': SalesOrder.objects.count(),
                    'subscription_paid': f'{sub_paid:.2f}',
                    'subscription_pending': f'{sub_pending:.2f}',
                },
                'subscribers': subscribers,
                'categories': [
                    {
                        'id': str(c.id),
                        'name': c.name,
                        'tenant_name': c.tenant.pharmacy_name,
                        'medicine_count': Medicine.objects.filter(category=c).count(),
                        'is_active': c.is_active,
                    }
                    for c in categories
                ],
                'doctors': [
                    {
                        'id': str(d.id),
                        'full_name': d.full_name,
                        'email': d.email,
                        'phone': d.phone,
                        'tenant_name': d.tenant.pharmacy_name,
                        'branch_name': d.branch.branch_name if d.branch else None,
                        'appointments_count': TelemedicineAppointment.objects.filter(
                            doctor_user=d
                        ).count(),
                        'erx_count': EPrescription.objects.filter(doctor_user=d).count(),
                    }
                    for d in doctors
                ],
                'recent_orders': [
                    {
                        'id': str(o.id),
                        'invoice_no': o.invoice_no,
                        'tenant_name': o.tenant.pharmacy_name,
                        'branch_name': o.branch.branch_name,
                        'net_total': str(o.net_total),
                        'payment_method': o.payment_method,
                        'created_at': o.created_at.isoformat(),
                    }
                    for o in recent_orders
                ],
                'recent_subscription_invoices': [
                    {
                        'id': str(inv.id),
                        'invoice_number': inv.invoice_number,
                        'tenant_id': str(inv.tenant_id),
                        'tenant_name': inv.tenant.pharmacy_name,
                        'plan_name': (
                            inv.subscription.plan.plan_name
                            if inv.subscription_id and inv.subscription.plan_id
                            else 'Subscription'
                        ),
                        'billing_cycle': (
                            inv.subscription.billing_cycle if inv.subscription_id else 'MONTHLY'
                        ),
                        'amount': f'{Decimal(inv.amount):.2f}',
                        'payment_gateway': inv.payment_gateway,
                        'transaction_ref': inv.transaction_ref,
                        'payment_status': inv.payment_status,
                        'paid_at': inv.paid_at.isoformat() if inv.paid_at else None,
                        'created_at': inv.created_at.isoformat() if inv.created_at else None,
                    }
                    for inv in recent_subscription_invoices
                ],
                'recent_audit_logs': [
                    {
                        'id': str(a.id),
                        'tenant_name': a.tenant.pharmacy_name,
                        'user_name': a.user.full_name if a.user else 'System',
                        'action_type': a.action_type,
                        'entity_name': a.entity_name,
                        'change_details': a.change_details,
                        'created_at': a.created_at.isoformat(),
                    }
                    for a in recent_audits
                ],
                'system_health': {
                    'database_status': 'HEALTHY',
                    'auth_engine': 'SimpleJWT (HS256)',
                    'total_models': 33,
                    'revoked_tokens_count': RevokedToken.objects.count(),
                    'total_users': User.objects.count(),
                    'total_super_admins': SuperAdmin.objects.filter(is_active=True).count(),
                    'server_time': timezone.now().isoformat(),
                },
            }
        )


class SuperAdminTenantDetailAPIView(TenantScopedAPIView):
    """Deep per-pharmacy monitoring breakdown (medicines, staff, doctors, patients) for Super Admins."""

    permission_classes = [IsSuperAdmin]

    def get(self, request, pk):
        from datetime import timedelta
        from decimal import Decimal

        from django.db.models import Count

        from patients.models import (
            EPrescription,
            MedicationCourse,
            Patient,
            PatientMedicalProfile,
            Prescription,
            TelemedicineAppointment,
        )
        from pharmacy.models import Medicine, SalesOrder, StockBatch
        from subscriptions.models import SubscriptionInvoice, TenantSubscription

        tenant = Tenant.objects.filter(pk=pk).first()
        if tenant is None:
            return Response({'detail': 'Tenant not found.'}, status=status.HTTP_404_NOT_FOUND)

        today = timezone.localdate()

        sub = TenantSubscription.get_current_for_tenant(tenant.id)
        paid_sum = (
            SubscriptionInvoice.objects.filter(
                tenant=tenant, payment_status=SubscriptionInvoice.PaymentStatus.PAID
            ).aggregate(total=Sum('amount'))['total']
            or Decimal('0.00')
        )
        pending_sum = (
            SubscriptionInvoice.objects.filter(
                tenant=tenant, payment_status=SubscriptionInvoice.PaymentStatus.PENDING
            ).aggregate(total=Sum('amount'))['total']
            or Decimal('0.00')
        )

        branches_qs = Branch.objects.filter(tenant=tenant).order_by('-is_main_branch', 'branch_name')
        branches_data = [
            {
                'id': str(b.id),
                'branch_name': b.branch_name,
                'branch_code': b.branch_code,
                'address': b.address,
                'phone': b.phone,
                'is_main_branch': b.is_main_branch,
                'is_active': b.is_active,
            }
            for b in branches_qs
        ]

        # Medicines & batch-level stock details
        medicines_qs = (
            Medicine.objects.filter(tenant=tenant)
            .select_related('category')
            .prefetch_related('stock_batches__branch', 'stock_batches__rack', 'stock_batches__supplier')
            .order_by('brand_name')
        )
        medicines_data = []
        low_stock_medicines = 0
        out_of_stock_medicines = 0
        for med in medicines_qs:
            batches = list(med.stock_batches.all())
            total_avail = sum(b.available_qty for b in batches)
            active_batches = [b for b in batches if b.available_qty > 0]
            expiry_pool = active_batches or batches
            earliest_expiry = min((b.expiry_date for b in expiry_pool), default=None)
            selling_prices = [Decimal(b.selling_price) for b in expiry_pool]
            min_price = min(selling_prices, default=Decimal('0.00'))
            max_price = max(selling_prices, default=Decimal('0.00'))

            if total_avail == 0:
                stock_status = 'OUT_OF_STOCK'
                out_of_stock_medicines += 1
            elif total_avail <= med.reorder_threshold:
                stock_status = 'LOW_STOCK'
                low_stock_medicines += 1
            else:
                stock_status = 'IN_STOCK'

            medicines_data.append(
                {
                    'id': str(med.id),
                    'brand_name': med.brand_name,
                    'generic_name': med.generic_name,
                    'category_name': med.category.name if med.category else 'Uncategorized',
                    'strength': med.strength,
                    'dosage_form': med.dosage_form,
                    'manufacturer': med.manufacturer,
                    'barcode': med.barcode or '',
                    'reorder_threshold': med.reorder_threshold,
                    'requires_prescription': med.requires_prescription,
                    'total_available_qty': total_avail,
                    'batch_count': len(batches),
                    'earliest_expiry': earliest_expiry.isoformat() if earliest_expiry else None,
                    'min_selling_price': f'{min_price:.2f}',
                    'max_selling_price': f'{max_price:.2f}',
                    'stock_status': stock_status,
                    'batches': [
                        {
                            'id': str(b.id),
                            'batch_number': b.batch_number,
                            'branch_name': b.branch.branch_name if b.branch else '',
                            'rack_label': b.rack.location_label if b.rack else 'Unassigned',
                            'supplier_name': b.supplier.company_name if b.supplier else 'Direct',
                            'available_qty': b.available_qty,
                            'purchase_price': f'{Decimal(b.purchase_price):.2f}',
                            'selling_price': f'{Decimal(b.selling_price):.2f}',
                            'expiry_date': b.expiry_date.isoformat(),
                        }
                        for b in batches
                    ],
                }
            )

        total_stock_units = 0
        stock_cost_val = Decimal('0.00')
        stock_retail_val = Decimal('0.00')
        near_expiry_batches = 0
        expiry_cutoff = today + timedelta(days=60)
        for avail_qty, p_price, s_price, exp_date in StockBatch.objects.filter(
            tenant=tenant
        ).values_list('available_qty', 'purchase_price', 'selling_price', 'expiry_date'):
            qty = avail_qty or 0
            total_stock_units += qty
            stock_cost_val += Decimal(qty) * Decimal(p_price or 0)
            stock_retail_val += Decimal(qty) * Decimal(s_price or 0)
            if qty > 0 and exp_date <= expiry_cutoff:
                near_expiry_batches += 1

        # Staff & Doctors
        all_users = (
            User.objects.filter(tenant=tenant)
            .select_related('branch')
            .prefetch_related('user_roles__role')
            .order_by('full_name')
        )
        appt_stats_by_doc = {
            row['doctor_user']: row
            for row in TelemedicineAppointment.objects.filter(tenant=tenant)
            .values('doctor_user')
            .annotate(total=Count('id'))
        }
        completed_appt_by_doc = {
            row['doctor_user']: row['total']
            for row in TelemedicineAppointment.objects.filter(
                tenant=tenant, booking_status=TelemedicineAppointment.BookingStatus.COMPLETED
            )
            .values('doctor_user')
            .annotate(total=Count('id'))
        }
        erx_by_doc = {
            row['doctor_user']: row['total']
            for row in EPrescription.objects.filter(tenant=tenant)
            .values('doctor_user')
            .annotate(total=Count('id'))
        }

        staff_data = []
        doctors_data = []
        for u in all_users:
            role_names = [ur.role.name for ur in u.user_roles.all()]
            base_user = {
                'id': str(u.id),
                'full_name': u.full_name,
                'email': u.email,
                'phone': u.phone,
                'user_type': u.user_type,
                'branch_name': u.branch.branch_name if u.branch else 'All Branches',
                'is_active': u.is_active,
                'roles': role_names,
                'last_login_at': u.last_login_at.isoformat() if u.last_login_at else None,
            }
            if u.user_type == User.UserType.DOCTOR:
                doctors_data.append(
                    {
                        **base_user,
                        'appointments_count': appt_stats_by_doc.get(u.id, {}).get('total', 0),
                        'completed_appointments_count': completed_appt_by_doc.get(u.id, 0),
                        'erx_count': erx_by_doc.get(u.id, 0),
                    }
                )
            else:
                staff_data.append(base_user)

        # Patients & clinical/spending activity
        rx_by_patient = {
            row['patient']: row['total']
            for row in Prescription.objects.filter(tenant=tenant)
            .values('patient')
            .annotate(total=Count('id'))
        }
        appt_by_patient = {
            row['patient']: row['total']
            for row in TelemedicineAppointment.objects.filter(tenant=tenant)
            .values('patient')
            .annotate(total=Count('id'))
        }
        courses_by_patient = {
            row['patient']: row['total']
            for row in MedicationCourse.objects.filter(
                tenant=tenant, status=MedicationCourse.Status.ACTIVE
            )
            .values('patient')
            .annotate(total=Count('id'))
        }
        orders_by_patient = {
            row['patient']: row
            for row in SalesOrder.objects.filter(tenant=tenant, patient__isnull=False)
            .values('patient')
            .annotate(total_orders=Count('id'), spent=Sum('net_total'))
        }

        patients_qs = (
            Patient.objects.filter(tenant=tenant)
            .select_related('medical_profile')
            .order_by('-registered_at')
        )
        patients_data = []
        for p in patients_qs:
            try:
                profile = p.medical_profile
            except PatientMedicalProfile.DoesNotExist:
                profile = None
            order_agg = orders_by_patient.get(p.id, {})
            spent_val = Decimal(order_agg.get('spent') or 0)
            patients_data.append(
                {
                    'id': str(p.id),
                    'full_name': p.full_name,
                    'phone': p.phone,
                    'gender': p.gender,
                    'date_of_birth': p.date_of_birth.isoformat() if p.date_of_birth else None,
                    'blood_group': p.blood_group,
                    'address': p.address,
                    'registered_at': p.registered_at.isoformat(),
                    'drug_allergies': profile.drug_allergies if profile else '',
                    'chronic_conditions': profile.chronic_conditions if profile else '',
                    'current_medications': profile.current_medications if profile else '',
                    'prescriptions_count': rx_by_patient.get(p.id, 0),
                    'appointments_count': appt_by_patient.get(p.id, 0),
                    'active_courses_count': courses_by_patient.get(p.id, 0),
                    'orders_count': order_agg.get('total_orders', 0),
                    'total_spent': f'{spent_val:.2f}',
                }
            )

        orders_qs = SalesOrder.objects.filter(tenant=tenant).select_related('branch', 'patient')
        total_orders = orders_qs.count()
        total_sales_revenue = orders_qs.aggregate(total=Sum('net_total'))['total'] or Decimal('0.00')
        recent_orders = [
            {
                'id': str(o.id),
                'invoice_no': o.invoice_no,
                'branch_name': o.branch.branch_name if o.branch else '',
                'patient_name': o.patient.full_name if o.patient else 'Walk-in Customer',
                'net_total': f'{Decimal(o.net_total):.2f}',
                'payment_method': o.payment_method,
                'payment_status': o.payment_status,
                'created_at': o.created_at.isoformat(),
            }
            for o in orders_qs.order_by('-created_at')[:15]
        ]

        return Response(
            {
                'tenant': {
                    'id': str(tenant.id),
                    'pharmacy_name': tenant.pharmacy_name,
                    'slug_subdomain': tenant.slug_subdomain,
                    'owner_name': tenant.owner_name,
                    'owner_email': tenant.owner_email,
                    'owner_phone': tenant.owner_phone,
                    'drug_license_no': tenant.drug_license_no,
                    'logo_url': tenant.logo_url,
                    'tagline': tenant.tagline,
                    'account_status': tenant.account_status,
                    'created_at': tenant.created_at.isoformat(),
                },
                'subscription': {
                    'plan_name': sub.plan.plan_name if sub else 'No Plan',
                    'plan_code': sub.plan.plan_code if sub else '',
                    'billing_cycle': sub.billing_cycle if sub else 'MONTHLY',
                    'status': sub.status if sub else 'NONE',
                    'start_date': sub.start_date.isoformat() if sub else None,
                    'end_date': sub.end_date.isoformat() if sub else None,
                    'max_users': sub.plan.max_users if sub else 0,
                    'max_branches': sub.plan.max_branches if sub else 0,
                    'total_paid': f'{paid_sum:.2f}',
                    'pending_amount': f'{pending_sum:.2f}',
                },
                'counts': {
                    'total_branches': len(branches_data),
                    'total_medicines': len(medicines_data),
                    'total_stock_units': total_stock_units,
                    'low_stock_medicines': low_stock_medicines,
                    'out_of_stock_medicines': out_of_stock_medicines,
                    'near_expiry_batches': near_expiry_batches,
                    'current_stock_cost_value': f'{stock_cost_val:.2f}',
                    'current_stock_retail_value': f'{stock_retail_val:.2f}',
                    'total_staff': len(staff_data),
                    'total_doctors': len(doctors_data),
                    'total_patients': len(patients_data),
                    'total_orders': total_orders,
                    'total_sales_revenue': f'{total_sales_revenue:.2f}',
                    'total_appointments': sum(d['appointments_count'] for d in doctors_data),
                    'total_erx': sum(d['erx_count'] for d in doctors_data),
                    'active_courses': sum(p['active_courses_count'] for p in patients_data),
                },
                'branches': branches_data,
                'medicines': medicines_data,
                'staff': staff_data,
                'doctors': doctors_data,
                'patients': patients_data,
                'recent_orders': recent_orders,
            }
        )


class TenantOrderTrackAPIView(APIView):
    """Public tenant-scoped order lookup & status timeline by invoice number and phone."""

    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request, slug):
        from pharmacy.models import SalesOrder, build_order_tracking_timeline

        slug_norm = slug.strip().lower()
        cache_key = f'public_storefront:{slug_norm}'
        if not getattr(settings, 'RUNNING_TESTS', False):
            cached_storefront = cache.get(cache_key)
            if cached_storefront is not None:
                return Response(cached_storefront, status=status.HTTP_200_OK)

        tenant = Tenant.objects.filter(slug_subdomain=slug_norm).first()
        if tenant is None:
            return Response(
                {'detail': f'Pharmacy workspace "{slug}" was not found.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        invoice_no = (request.GET.get('invoice_no') or '').strip()
        phone_input = (request.GET.get('phone') or '').strip()
        if not invoice_no:
            return Response(
                {'detail': 'Invoice number is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order = (
            SalesOrder.objects.select_related('branch', 'patient')
            .prefetch_related('items__batch__medicine')
            .filter(tenant=tenant, invoice_no__iexact=invoice_no)
            .first()
        )
        if order is None:
            return Response(
                {'detail': 'No matching order was found for this invoice number.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        # Require matching last 6 phone digits when order is linked to a patient phone
        if order.patient and (order.patient.phone or '').strip():
            order_digits = ''.join(ch for ch in order.patient.phone if ch.isdigit())
            input_digits = ''.join(ch for ch in phone_input if ch.isdigit())
            if len(order_digits) >= 6:
                if len(input_digits) < 6 or not order_digits.endswith(input_digits[-6:]):
                    return Response(
                        {
                            'detail': (
                                'No matching order was found for this invoice number and phone.'
                            )
                        },
                        status=status.HTTP_404_NOT_FOUND,
                    )

        status_label, timeline = build_order_tracking_timeline(order)

        first_name = (
            order.patient.full_name.strip().split()[0]
            if order.patient and order.patient.full_name.strip()
            else 'Customer'
        )
        items_data = []
        for item in order.items.all():
            med = item.batch.medicine if item.batch_id else None
            items_data.append(
                {
                    'medicine_name': med.brand_name if med else 'Medicine Item',
                    'quantity': item.quantity,
                    'unit_price': str(item.unit_price),
                    'line_total': str(item.line_total),
                }
            )

        return Response(
            {
                'invoice_no': order.invoice_no,
                'created_at': order.created_at.isoformat(),
                'payment_status': order.payment_status,
                'payment_method': order.payment_method,
                'payment_gateway': str((order.payment_breakdown or {}).get('gateway') or ''),
                'fulfillment_status': order.fulfillment_status,
                'delivery_note': order.delivery_note,
                'status_updated_at': order.status_updated_at.isoformat() if order.status_updated_at else None,
                'subtotal': str(order.subtotal),
                'discount_amount': str(order.discount_amount),
                'tax_amount': str(order.tax_amount),
                'net_total': str(order.net_total),
                'branch_name': order.branch.branch_name if order.branch_id else tenant.pharmacy_name,
                'branch_phone': order.branch.phone if order.branch_id else tenant.owner_phone,
                'customer_name': first_name,
                'status_label': status_label,
                'timeline': timeline,
                'items': items_data,
            },
            status=status.HTTP_200_OK,
        )

