from django.utils import timezone
from rest_framework.permissions import BasePermission

from subscriptions.models import PlanFeature, TenantSubscription


class IsAuthenticatedActor(BasePermission):
    """Allows any authenticated SuperAdmin, Tenant Staff User, or PatientAccount."""

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(
            user is not None
            and getattr(user, 'actor_type', None) in ('SUPER_ADMIN', 'STAFF', 'PATIENT')
        )


class IsSuperAdmin(BasePermission):
    """Restricts endpoint access exclusively to SaaS SuperAdmins."""

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(user is not None and getattr(user, 'actor_type', None) == 'SUPER_ADMIN')


class IsPatientAccount(BasePermission):
    """Restricts endpoint access exclusively to authenticated PatientAccount portal users."""

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(user is not None and getattr(user, 'actor_type', None) == 'PATIENT')


class IsTenantStaff(BasePermission):
    """Allows SaaS SuperAdmins or authenticated Pharmacy Staff/Doctor Users."""

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        return bool(
            user is not None
            and getattr(user, 'actor_type', None) in ('SUPER_ADMIN', 'STAFF')
        )


class HasRBACPermission(BasePermission):
    """Checks method-mapped or view-level RBAC permission keys against UserRole assignments."""

    message = 'You do not have the required RBAC permission for this action.'

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        actor_type = getattr(user, 'actor_type', None)
        if actor_type not in ('SUPER_ADMIN', 'STAFF'):
            return False

        if actor_type == 'SUPER_ADMIN':
            return True

        permission_map = getattr(view, 'permission_map', {})
        required_key = permission_map.get(request.method) or getattr(
            view, 'required_permission', None
        )
        if not required_key:
            return True

        user_perms = getattr(user, 'permission_keys', set())
        if '*' in user_perms:
            return True
        if isinstance(required_key, (list, tuple, set)):
            return any(k in user_perms for k in required_key)
        return required_key in user_perms


class IsPharmacyOwnerOrManager(BasePermission):
    """Allows SuperAdmins or Tenant Staff with OWNER/MANAGER role or rbac.manage_roles permission."""

    message = 'Only pharmacy owners or authorized managers can perform this action.'

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        actor_type = getattr(user, 'actor_type', None)
        if actor_type == 'SUPER_ADMIN':
            return True
        if actor_type != 'STAFF':
            return False
        user_perms = getattr(user, 'permission_keys', set())
        return (
            '*' in user_perms
            or 'rbac.manage_roles' in user_perms
            or getattr(user, 'user_type', None) in ('OWNER', 'MANAGER')
        )


class HasActivePlanFeature(BasePermission):
    """Enforces SaaS Subscription feature gating (e.g., rack_map, pos_billing, telemedicine)."""

    message = 'Your active subscription plan does not include this module.'

    def has_permission(self, request, view):
        user = getattr(request, 'user', None)
        actor_type = getattr(user, 'actor_type', None)
        if actor_type == 'SUPER_ADMIN':
            return True
        if actor_type != 'STAFF':
            return False

        feature_key = getattr(view, 'required_feature', None)
        if not feature_key:
            return True

        today = timezone.localdate()
        active_sub = (
            TenantSubscription.objects.filter(
                tenant_id=user.tenant_id,
                status__in=[TenantSubscription.Status.ACTIVE, TenantSubscription.Status.TRIAL],
                start_date__lte=today,
                end_date__gte=today,
            )
            .select_related('plan')
            .order_by('-end_date')
            .first()
        )
        if active_sub is None:
            self.message = 'No active or trial subscription found for this pharmacy tenant.'
            return False

        is_enabled = PlanFeature.objects.filter(
            plan=active_sub.plan,
            feature__feature_key=feature_key,
            is_enabled=True,
        ).exists()
        if not is_enabled:
            self.message = (
                f'Feature "{feature_key}" is locked on the {active_sub.plan.plan_name} plan.'
            )
            return False
        return True
