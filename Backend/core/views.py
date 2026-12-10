import uuid

from rest_framework import serializers, status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from tenants.models import AuditLog, Tenant


def parse_uuid(value) -> str | None:
    """Return canonical UUID string if valid, otherwise None."""
    if not value:
        return None
    try:
        return str(uuid.UUID(str(value).strip()))
    except (ValueError, TypeError, AttributeError):
        return None


class TenantScopedAPIView(APIView):
    """Base APIView with strict multi-tenant filtering, injection, and audit logging."""

    def get_actor_type(self, request) -> str | None:
        return getattr(request.user, 'actor_type', None)

    def resolve_tenant_id(self, request, fallback_body_tenant=None):
        actor_type = self.get_actor_type(request)
        if actor_type == 'STAFF':
            return str(request.user.tenant_id)
        if actor_type == 'SUPER_ADMIN':
            raw = (
                request.GET.get('tenant')
                or getattr(request, 'tenant_id', None)
                or fallback_body_tenant
            )
            if not raw:
                return None
            valid = parse_uuid(raw)
            if valid:
                return valid
            slug_match = (
                Tenant.objects.filter(slug_subdomain=str(raw).strip().lower())
                .values_list('id', flat=True)
                .first()
            )
            return str(slug_match) if slug_match else None
        return parse_uuid(getattr(request, 'tenant_id', None))

    def filter_by_tenant(self, queryset, request):
        tenant_id = self.resolve_tenant_id(request)
        if tenant_id:
            return queryset.filter(tenant_id=tenant_id)
        if self.get_actor_type(request) == 'SUPER_ADMIN':
            return queryset
        return queryset.none()

    def get_tenant_object(self, model_cls, pk, request, select_related=()):
        qs = model_cls.objects.all()
        if select_related:
            qs = qs.select_related(*select_related)
        obj = qs.filter(pk=pk).first()
        if obj is None:
            raise NotFound('Requested resource was not found.')
        if self.get_actor_type(request) == 'STAFF' and str(obj.tenant_id) != str(
            request.user.tenant_id
        ):
            raise PermissionDenied('You cannot access records belonging to another tenant.')
        return obj

    def prepare_tenant_data(self, request) -> dict:
        data = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        if self.get_actor_type(request) == 'STAFF':
            data['tenant'] = str(request.user.tenant_id)
        elif 'tenant' not in data and getattr(request, 'tenant_id', None):
            data['tenant'] = str(request.tenant_id)
        return data

    def paginate_and_respond(self, queryset, serializer_cls, request):
        paginator = self.paginator
        if paginator is not None:
            page = paginator.paginate_queryset(queryset, request, view=self)
            if page is not None:
                serializer = serializer_cls(page, many=True)
                return paginator.get_paginated_response(serializer.data)
        serializer = serializer_cls(queryset, many=True)
        return Response(serializer.data, status=status.HTTP_200_OK)

    @property
    def paginator(self):
        if not hasattr(self, '_paginator'):
            from rest_framework.settings import api_settings

            pagination_class = api_settings.DEFAULT_PAGINATION_CLASS
            self._paginator = pagination_class() if pagination_class else None
        return self._paginator

    def log_audit(
        self,
        request,
        action_type: str,
        entity_name: str,
        entity_id=None,
        change_details: dict | None = None,
        tenant_id=None,
        user=None,
    ) -> None:
        resolved_tenant = tenant_id or self.resolve_tenant_id(request)
        if not resolved_tenant:
            return
        actor_user = user
        if actor_user is None and self.get_actor_type(request) == 'STAFF':
            actor_user = request.user
        AuditLog.objects.create(
            tenant_id=resolved_tenant,
            user=actor_user,
            action_type=action_type,
            entity_name=entity_name,
            entity_id=entity_id,
            change_details=change_details or {},
        )


class HealthCheckSerializer(serializers.Serializer):
    status = serializers.CharField()
    service = serializers.CharField()


class HealthCheckAPIView(APIView):
    """Lightweight unauthenticated container healthcheck endpoint."""

    authentication_classes = []
    permission_classes = [AllowAny]
    serializer_class = HealthCheckSerializer

    def get(self, request):
        return Response(
            {'status': 'ok', 'service': 'pharmacloud-backend'},
            status=status.HTTP_200_OK,
        )
