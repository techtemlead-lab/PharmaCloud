import json
import urllib.parse
import uuid
from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponseRedirect
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_exempt
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from core.authentication import get_tenant_enabled_features
from core.permissions import HasRBACPermission, IsAuthenticatedActor, IsSuperAdmin, IsTenantStaff
from core.views import TenantScopedAPIView
from patients.models import Patient, TelemedicineAppointment
from patients.notifications import (
    notify_store_payment_received,
    notify_subscription_payment_received,
)
from pharmacy.models import SalesOrder
from tenants.models import AuditLog, Tenant

from .gateway_client import (
    initiate_gateway_checkout,
    test_gateway_connection,
    verify_gateway_payment,
    verify_stripe_webhook_signature,
)
from .gateways import (
    SUPPORTED_PROVIDERS,
    is_gateway_configured,
    merge_credentials,
    normalize_provider,
    validate_gateway_credentials,
)
from .models import (
    Feature,
    PaymentGatewayConfig,
    PlanFeature,
    SubscriptionInvoice,
    SubscriptionPlan,
    TenantSubscription,
)
from .serializers import (
    FeatureSerializer,
    PaymentGatewayConfigSerializer,
    PlanFeatureSerializer,
    PublicPaymentGatewaySerializer,
    SubscriptionInvoiceSerializer,
    SubscriptionPlanSerializer,
    TenantSubscriptionSerializer,
)


class SubscriptionPlanListCreateAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'GET':
            return [AllowAny()]
        return [IsSuperAdmin()]

    def get(self, request):
        qs = SubscriptionPlan.objects.prefetch_related('plan_features__feature')
        if not (
            self.get_actor_type(request) == 'SUPER_ADMIN'
            and request.GET.get('include_inactive') == 'true'
        ):
            qs = qs.filter(is_active=True)
        return self.paginate_and_respond(qs, SubscriptionPlanSerializer, request)

    def post(self, request):
        feature_toggles = request.data.get('feature_toggles')
        serializer = SubscriptionPlanSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            plan = serializer.save()
            all_features = list(Feature.objects.all())
            to_create = []
            for feat in all_features:
                cfg = (
                    feature_toggles.get(feat.feature_key)
                    if isinstance(feature_toggles, dict)
                    else None
                )
                is_enabled = bool(cfg.get('is_enabled', True)) if isinstance(cfg, dict) else True
                usage_limit = cfg.get('usage_limit', None) if isinstance(cfg, dict) else None
                to_create.append(
                    PlanFeature(
                        plan=plan,
                        feature=feat,
                        is_enabled=is_enabled,
                        usage_limit=usage_limit,
                    )
                )
            if to_create:
                PlanFeature.objects.bulk_create(to_create)
        refreshed = SubscriptionPlan.objects.prefetch_related('plan_features__feature').get(pk=plan.pk)
        return Response(SubscriptionPlanSerializer(refreshed).data, status=status.HTTP_201_CREATED)


class SubscriptionPlanDetailAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'GET':
            return [AllowAny()]
        return [IsSuperAdmin()]

    def get(self, request, pk):
        obj = (
            SubscriptionPlan.objects.prefetch_related('plan_features__feature')
            .filter(pk=pk)
            .first()
        )
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(SubscriptionPlanSerializer(obj).data)

    def patch(self, request, pk):
        obj = SubscriptionPlan.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = SubscriptionPlanSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = SubscriptionPlan.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class FeatureListCreateAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsSuperAdmin()]
        return [IsAuthenticatedActor()]

    def get(self, request):
        return self.paginate_and_respond(Feature.objects.all(), FeatureSerializer, request)

    def post(self, request):
        serializer = FeatureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PlanFeatureListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def get(self, request):
        qs = PlanFeature.objects.select_related('plan', 'feature')
        return self.paginate_and_respond(qs, PlanFeatureSerializer, request)

    def post(self, request):
        serializer = PlanFeatureSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PlanFeatureDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def patch(self, request, pk):
        obj = PlanFeature.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        serializer = PlanFeatureSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = PlanFeature.objects.filter(pk=pk).first()
        if obj is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


def _resolve_explicit_tenant_filter(request):
    """Resolve optional ?tenant=<uuid|slug> filter without leaking ambient X-Tenant-Slug for SuperAdmin."""
    raw = (request.GET.get('tenant') or '').strip()
    if not raw:
        return None
    parsed = _parse_optional_uuid(raw)
    if parsed:
        return str(parsed)
    slug_match = (
        Tenant.objects.filter(slug_subdomain=raw.lower()).values_list('id', flat=True).first()
    )
    return str(slug_match) if slug_match else None


class TenantSubscriptionListCreateAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method == 'POST':
            return [IsSuperAdmin()]
        return [IsTenantStaff()]

    def get(self, request):
        base_qs = TenantSubscription.objects.select_related('tenant', 'plan')
        if self.get_actor_type(request) == 'SUPER_ADMIN':
            explicit_tenant = _resolve_explicit_tenant_filter(request)
            qs = base_qs.filter(tenant_id=explicit_tenant) if explicit_tenant else base_qs
        else:
            qs = self.filter_by_tenant(base_qs, request)
        return self.paginate_and_respond(qs, TenantSubscriptionSerializer, request)

    def post(self, request):
        serializer = TenantSubscriptionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TenantSubscriptionDetailAPIView(TenantScopedAPIView):
    def get_permissions(self):
        if self.request.method in ('PATCH', 'PUT', 'DELETE'):
            return [IsSuperAdmin()]
        return [IsTenantStaff()]

    def get(self, request, pk):
        obj = self.get_tenant_object(TenantSubscription, pk, request, select_related=('plan',))
        return Response(TenantSubscriptionSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(TenantSubscription, pk, request)
        serializer = TenantSubscriptionSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


def _activate_subscription_for_invoice(invoice: SubscriptionInvoice) -> None:
    sub = invoice.subscription
    if sub is None:
        return
    TenantSubscription.objects.filter(
        tenant_id=invoice.tenant_id,
        status__in=[TenantSubscription.Status.ACTIVE, TenantSubscription.Status.TRIAL],
    ).exclude(pk=sub.pk).update(status=TenantSubscription.Status.EXPIRED)
    if sub.status != TenantSubscription.Status.ACTIVE:
        update_fields = ['status']
        if sub.status == TenantSubscription.Status.PAST_DUE:
            today = timezone.localdate()
            duration_days = (
                365
                if sub.billing_cycle == TenantSubscription.BillingCycle.YEARLY
                else 30
            )
            sub.start_date = today
            sub.end_date = today + timedelta(days=duration_days)
            update_fields.extend(['start_date', 'end_date'])
        sub.status = TenantSubscription.Status.ACTIVE
        sub.save(update_fields=update_fields)
    Tenant.objects.filter(
        pk=invoice.tenant_id,
        account_status__in=[Tenant.AccountStatus.TRIAL, Tenant.AccountStatus.SUSPENDED],
    ).update(account_status=Tenant.AccountStatus.ACTIVE)


class SubscriptionInvoiceListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def get(self, request):
        base_qs = SubscriptionInvoice.objects.select_related(
            'tenant', 'subscription', 'subscription__plan'
        )
        if self.get_actor_type(request) == 'SUPER_ADMIN':
            explicit_tenant = _resolve_explicit_tenant_filter(request)
            qs = base_qs.filter(tenant_id=explicit_tenant) if explicit_tenant else base_qs
        else:
            qs = self.filter_by_tenant(base_qs, request)
        status_filter = (request.GET.get('payment_status') or '').strip().upper()
        if status_filter:
            qs = qs.filter(payment_status=status_filter)
        return self.paginate_and_respond(qs, SubscriptionInvoiceSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = SubscriptionInvoiceSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        invoice = serializer.save()
        if invoice.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
            _activate_subscription_for_invoice(invoice)
            notify_subscription_payment_received(invoice)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class SubscriptionInvoiceDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'PATCH': 'rbac.manage_roles', 'PUT': 'rbac.manage_roles'}

    def get(self, request, pk):
        obj = self.get_tenant_object(SubscriptionInvoice, pk, request)
        return Response(SubscriptionInvoiceSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(SubscriptionInvoice, pk, request)
        serializer = SubscriptionInvoiceSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            invoice = serializer.save()
            if invoice.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
                _activate_subscription_for_invoice(invoice)
                notify_subscription_payment_received(invoice)
        return Response(serializer.data)


class TenantSubscribeAPIView(TenantScopedAPIView):
    """Allows a pharmacy Owner (or SuperAdmin) to subscribe, renew, or upgrade their plan."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'rbac.manage_roles'}

    def post(self, request):
        actor_type = self.get_actor_type(request)
        if actor_type == 'STAFF':
            perms = getattr(request.user, 'permission_keys', set())
            if '*' not in perms and 'rbac.manage_roles' not in perms:
                raise PermissionDenied('Only pharmacy owners or admins can manage subscriptions.')

        tenant_id = self.resolve_tenant_id(request, request.data.get('tenant'))
        if not tenant_id:
            raise ValidationError({'tenant': 'Target tenant could not be resolved.'})

        plan_id = request.data.get('plan')
        plan_code = (request.data.get('plan_code') or '').strip().lower()
        if plan_id:
            plan = SubscriptionPlan.objects.filter(pk=plan_id, is_active=True).first()
        elif plan_code:
            plan = SubscriptionPlan.objects.filter(plan_code=plan_code, is_active=True).first()
        else:
            raise ValidationError({'plan_code': 'Provide plan or plan_code.'})

        if plan is None:
            raise ValidationError({'plan_code': 'Selected subscription plan was not found.'})

        billing_cycle = str(
            request.data.get('billing_cycle', TenantSubscription.BillingCycle.MONTHLY)
        ).upper()
        if billing_cycle not in (
            TenantSubscription.BillingCycle.MONTHLY,
            TenantSubscription.BillingCycle.YEARLY,
        ):
            raise ValidationError({'billing_cycle': 'Expected MONTHLY or YEARLY.'})

        payment_gateway = str(
            request.data.get('payment_gateway', SubscriptionInvoice.PaymentGateway.BKASH)
        ).upper()
        pay_now = bool(request.data.get('pay_now', True))
        today = timezone.localdate()
        duration_days = 365 if billing_cycle == TenantSubscription.BillingCycle.YEARLY else 30
        amount = (
            plan.yearly_price
            if billing_cycle == TenantSubscription.BillingCycle.YEARLY
            else plan.monthly_price
        )

        with transaction.atomic():
            if pay_now:
                # Expire prior active/trial contract immediately only for immediate-paid flows
                TenantSubscription.objects.filter(
                    tenant_id=tenant_id,
                    status__in=[TenantSubscription.Status.ACTIVE, TenantSubscription.Status.TRIAL],
                ).update(status=TenantSubscription.Status.EXPIRED)

            sub = TenantSubscription.objects.create(
                tenant_id=tenant_id,
                plan=plan,
                billing_cycle=billing_cycle,
                status=(
                    TenantSubscription.Status.ACTIVE
                    if pay_now
                    else TenantSubscription.Status.PAST_DUE
                ),
                start_date=today,
                end_date=today + timedelta(days=duration_days),
                auto_renew=True,
            )

            invoice_no = f'INV-SUB-{today.strftime("%Y%m%d")}-{uuid.uuid4().hex[:6].upper()}'
            tx_ref = (request.data.get('transaction_ref') or '').strip() or (
                f'{payment_gateway}-{uuid.uuid4().hex[:8].upper()}'
            )
            invoice = SubscriptionInvoice.objects.create(
                tenant_id=tenant_id,
                subscription=sub,
                invoice_number=invoice_no,
                amount=amount,
                payment_gateway=payment_gateway,
                transaction_ref=tx_ref,
                payment_status=(
                    SubscriptionInvoice.PaymentStatus.PAID
                    if pay_now
                    else SubscriptionInvoice.PaymentStatus.PENDING
                ),
                paid_at=timezone.now() if pay_now else None,
            )

            if invoice.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
                notify_subscription_payment_received(invoice)

            self.log_audit(
                request,
                AuditLog.ActionType.UPDATE,
                'TenantSubscription',
                entity_id=sub.id,
                change_details={
                    'plan_code': plan.plan_code,
                    'billing_cycle': billing_cycle,
                    'invoice_number': invoice.invoice_number,
                    'payment_status': invoice.payment_status,
                },
                tenant_id=tenant_id,
            )

        return Response(
            {
                'subscription': TenantSubscriptionSerializer(sub).data,
                'invoice': SubscriptionInvoiceSerializer(invoice).data,
                'plan_features': get_tenant_enabled_features(tenant_id),
            },
            status=status.HTTP_201_CREATED,
        )


def _assert_store_gateway_manager(view, request):
    actor_type = view.get_actor_type(request)
    if actor_type == 'SUPER_ADMIN':
        return
    perms = getattr(request.user, 'permission_keys', set())
    if '*' in perms or 'rbac.manage_roles' in perms or 'tenants.manage' in perms:
        return
    raise PermissionDenied('Only pharmacy owners or admins can configure store payment gateways.')


class PlatformPaymentGatewayListCreateAPIView(TenantScopedAPIView):
    """SaaS Owner endpoint to list and upsert Platform billing payment gateways."""

    permission_classes = [IsSuperAdmin]

    def get(self, request):
        qs = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant__isnull=True,
        ).order_by('-is_default', '-is_active', 'provider')
        serializer = PaymentGatewayConfigSerializer(qs, many=True, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request):
        provider = str(request.data.get('provider') or '').strip().lower()
        if provider not in SUPPORTED_PROVIDERS:
            raise ValidationError({'provider': f'Unsupported payment gateway "{provider}".'})

        mode = str(request.data.get('mode') or PaymentGatewayConfig.Mode.SANDBOX).strip().lower()
        if mode not in (PaymentGatewayConfig.Mode.SANDBOX, PaymentGatewayConfig.Mode.LIVE):
            raise ValidationError({'mode': 'Mode must be sandbox or live.'})

        existing = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant__isnull=True,
            provider=provider,
        ).first()

        merged_creds = merge_credentials(
            provider,
            existing.credentials if existing else {},
            request.data.get('credentials') or {},
        )
        is_default = bool(request.data.get('is_default', existing.is_default if existing else False))
        is_active = bool(request.data.get('is_active', existing.is_active if existing else True))

        with transaction.atomic():
            if is_default:
                PaymentGatewayConfig.objects.filter(
                    scope=PaymentGatewayConfig.Scope.PLATFORM,
                    tenant__isnull=True,
                ).exclude(provider=provider).update(is_default=False)

            obj, created = PaymentGatewayConfig.objects.update_or_create(
                scope=PaymentGatewayConfig.Scope.PLATFORM,
                tenant=None,
                provider=provider,
                defaults={
                    'display_name': str(
                        request.data.get('display_name') or (existing.display_name if existing else provider.upper())
                    )[:120],
                    'mode': mode,
                    'is_active': is_active,
                    'is_default': is_default,
                    'supported_currencies': request.data.get('supported_currencies')
                    or (existing.supported_currencies if existing else ['BDT']),
                    'notes': str(request.data.get('notes', existing.notes if existing else '') or ''),
                    'credentials': merged_creds,
                },
            )

        return Response(
            PaymentGatewayConfigSerializer(obj, context={'request': request}).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class PlatformPaymentGatewayDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def _get_obj(self, pk):
        obj = PaymentGatewayConfig.objects.filter(
            pk=pk, scope=PaymentGatewayConfig.Scope.PLATFORM, tenant__isnull=True
        ).first()
        if obj is None:
            raise ValidationError({'detail': 'Platform gateway not found.'})
        return obj

    def patch(self, request, pk):
        obj = self._get_obj(pk)
        if 'mode' in request.data:
            mode = str(request.data.get('mode') or '').strip().lower()
            if mode not in (PaymentGatewayConfig.Mode.SANDBOX, PaymentGatewayConfig.Mode.LIVE):
                raise ValidationError({'mode': 'Mode must be sandbox or live.'})
            obj.mode = mode
        if 'is_active' in request.data:
            obj.is_active = bool(request.data.get('is_active'))
        if 'is_default' in request.data:
            obj.is_default = bool(request.data.get('is_default'))
        if 'display_name' in request.data:
            obj.display_name = str(request.data.get('display_name') or obj.display_name)[:120]
        if 'notes' in request.data:
            obj.notes = str(request.data.get('notes') or '')
        if 'supported_currencies' in request.data and isinstance(
            request.data.get('supported_currencies'), list
        ):
            obj.supported_currencies = request.data.get('supported_currencies')
        if isinstance(request.data.get('credentials'), dict):
            obj.credentials = merge_credentials(
                obj.provider, obj.credentials, request.data.get('credentials')
            )

        with transaction.atomic():
            if obj.is_default:
                PaymentGatewayConfig.objects.filter(
                    scope=PaymentGatewayConfig.Scope.PLATFORM, tenant__isnull=True
                ).exclude(pk=obj.pk).update(is_default=False)
            obj.save()

        return Response(
            PaymentGatewayConfigSerializer(obj, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    def delete(self, request, pk):
        obj = self._get_obj(pk)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PlatformPaymentGatewayTestAPIView(TenantScopedAPIView):
    permission_classes = [IsSuperAdmin]

    def post(self, request, pk):
        obj = PaymentGatewayConfig.objects.filter(
            pk=pk, scope=PaymentGatewayConfig.Scope.PLATFORM, tenant__isnull=True
        ).first()
        if obj is None:
            raise ValidationError({'detail': 'Platform gateway not found.'})

        res = test_gateway_connection(obj.provider, obj.credentials, obj.mode)
        update_fields = ['last_tested_at', 'last_test_status', 'last_test_message']
        if (
            obj.provider == 'sslcommerz'
            and res.get('resolved_store_passwd')
            and res['resolved_store_passwd'] != obj.credentials.get('store_passwd')
        ):
            creds = dict(obj.credentials or {})
            creds['store_passwd'] = res['resolved_store_passwd']
            obj.credentials = creds
            update_fields.append('credentials')

        obj.last_tested_at = timezone.now()
        obj.last_test_status = 'passed' if res['ok'] else 'failed'
        obj.last_test_message = res['message'][:255]
        obj.save(update_fields=update_fields)
        return Response(res, status=status.HTTP_200_OK)


class ActivePlatformGatewaysAPIView(TenantScopedAPIView):
    """Returns active, configured Platform gateways for Pharmacy Owners paying SaaS subscriptions."""

    permission_classes = [IsTenantStaff]

    def get(self, request):
        qs = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant__isnull=True,
            is_active=True,
        ).order_by('-is_default', 'provider')
        configured = [gw for gw in qs if is_gateway_configured(gw.provider, gw.credentials)]
        return Response(PublicPaymentGatewaySerializer(configured, many=True).data)


class StorePaymentGatewayListCreateAPIView(TenantScopedAPIView):
    """Pharmacy Owner endpoint to list and upsert Store checkout payment gateways."""

    permission_classes = [IsTenantStaff]

    def get(self, request):
        _assert_store_gateway_manager(self, request)
        tenant_id = self.resolve_tenant_id(request)
        if not tenant_id:
            return Response([], status=status.HTTP_200_OK)
        qs = (
            PaymentGatewayConfig.objects.filter(
                scope=PaymentGatewayConfig.Scope.STORE,
                tenant_id=tenant_id,
            )
            .select_related('tenant')
            .order_by('-is_default', '-is_active', 'provider')
        )
        return Response(
            PaymentGatewayConfigSerializer(qs, many=True, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        _assert_store_gateway_manager(self, request)
        tenant_id = self.resolve_tenant_id(request, request.data.get('tenant'))
        if not tenant_id:
            raise ValidationError({'tenant': 'Target pharmacy tenant could not be resolved.'})

        provider = str(request.data.get('provider') or '').strip().lower()
        if provider not in SUPPORTED_PROVIDERS:
            raise ValidationError({'provider': f'Unsupported payment gateway "{provider}".'})

        mode = str(request.data.get('mode') or PaymentGatewayConfig.Mode.SANDBOX).strip().lower()
        if mode not in (PaymentGatewayConfig.Mode.SANDBOX, PaymentGatewayConfig.Mode.LIVE):
            raise ValidationError({'mode': 'Mode must be sandbox or live.'})

        existing = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant_id=tenant_id,
            provider=provider,
        ).first()
        merged_creds = merge_credentials(
            provider,
            existing.credentials if existing else {},
            request.data.get('credentials') or {},
        )
        is_default = bool(request.data.get('is_default', existing.is_default if existing else False))
        is_active = bool(request.data.get('is_active', existing.is_active if existing else True))

        with transaction.atomic():
            if is_default:
                PaymentGatewayConfig.objects.filter(
                    scope=PaymentGatewayConfig.Scope.STORE,
                    tenant_id=tenant_id,
                ).exclude(provider=provider).update(is_default=False)

            obj, created = PaymentGatewayConfig.objects.update_or_create(
                scope=PaymentGatewayConfig.Scope.STORE,
                tenant_id=tenant_id,
                provider=provider,
                defaults={
                    'display_name': str(
                        request.data.get('display_name') or (existing.display_name if existing else provider.upper())
                    )[:120],
                    'mode': mode,
                    'is_active': is_active,
                    'is_default': is_default,
                    'supported_currencies': request.data.get('supported_currencies')
                    or (existing.supported_currencies if existing else ['BDT']),
                    'notes': str(request.data.get('notes', existing.notes if existing else '') or ''),
                    'credentials': merged_creds,
                },
            )

            self.log_audit(
                request,
                AuditLog.ActionType.UPDATE,
                'PaymentGatewayConfig',
                entity_id=obj.id,
                change_details={'provider': obj.provider, 'mode': obj.mode, 'is_active': obj.is_active},
                tenant_id=tenant_id,
            )

        return Response(
            PaymentGatewayConfigSerializer(obj, context={'request': request}).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class StorePaymentGatewayDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff]

    def patch(self, request, pk):
        _assert_store_gateway_manager(self, request)
        obj = self.get_tenant_object(PaymentGatewayConfig, pk, request, select_related=('tenant',))
        if obj.scope != PaymentGatewayConfig.Scope.STORE:
            raise PermissionDenied('Cannot modify platform gateway from store endpoint.')

        if 'mode' in request.data:
            mode = str(request.data.get('mode') or '').strip().lower()
            if mode not in (PaymentGatewayConfig.Mode.SANDBOX, PaymentGatewayConfig.Mode.LIVE):
                raise ValidationError({'mode': 'Mode must be sandbox or live.'})
            obj.mode = mode
        if 'is_active' in request.data:
            obj.is_active = bool(request.data.get('is_active'))
        if 'is_default' in request.data:
            obj.is_default = bool(request.data.get('is_default'))
        if 'display_name' in request.data:
            obj.display_name = str(request.data.get('display_name') or obj.display_name)[:120]
        if 'notes' in request.data:
            obj.notes = str(request.data.get('notes') or '')
        if 'supported_currencies' in request.data and isinstance(
            request.data.get('supported_currencies'), list
        ):
            obj.supported_currencies = request.data.get('supported_currencies')
        if isinstance(request.data.get('credentials'), dict):
            obj.credentials = merge_credentials(
                obj.provider, obj.credentials, request.data.get('credentials')
            )

        with transaction.atomic():
            if obj.is_default:
                PaymentGatewayConfig.objects.filter(
                    scope=PaymentGatewayConfig.Scope.STORE, tenant_id=obj.tenant_id
                ).exclude(pk=obj.pk).update(is_default=False)
            obj.save()

        return Response(
            PaymentGatewayConfigSerializer(obj, context={'request': request}).data,
            status=status.HTTP_200_OK,
        )

    def delete(self, request, pk):
        _assert_store_gateway_manager(self, request)
        obj = self.get_tenant_object(PaymentGatewayConfig, pk, request)
        if obj.scope != PaymentGatewayConfig.Scope.STORE:
            raise PermissionDenied('Cannot delete platform gateway from store endpoint.')
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class StorePaymentGatewayTestAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff]

    def post(self, request, pk):
        _assert_store_gateway_manager(self, request)
        obj = self.get_tenant_object(PaymentGatewayConfig, pk, request)
        if obj.scope != PaymentGatewayConfig.Scope.STORE:
            raise PermissionDenied('Cannot test platform gateway from store endpoint.')

        res = test_gateway_connection(obj.provider, obj.credentials, obj.mode)
        update_fields = ['last_tested_at', 'last_test_status', 'last_test_message']
        if (
            obj.provider == 'sslcommerz'
            and res.get('resolved_store_passwd')
            and res['resolved_store_passwd'] != obj.credentials.get('store_passwd')
        ):
            creds = dict(obj.credentials or {})
            creds['store_passwd'] = res['resolved_store_passwd']
            obj.credentials = creds
            update_fields.append('credentials')

        obj.last_tested_at = timezone.now()
        obj.last_test_status = 'passed' if res['ok'] else 'failed'
        obj.last_test_message = res['message'][:255]
        obj.save(update_fields=update_fields)
        return Response(res, status=status.HTTP_200_OK)


def _map_provider_to_invoice_gateway(provider: str) -> str:
    prov = normalize_provider(provider).upper()
    if prov == 'MANUAL':
        return SubscriptionInvoice.PaymentGateway.BANK_TRANSFER
    valid = {c[0] for c in SubscriptionInvoice.PaymentGateway.choices}
    return prov if prov in valid else SubscriptionInvoice.PaymentGateway.BANK_TRANSFER


def _safe_frontend_origin(raw_origin: str | None, request) -> str:
    default_origin = 'http://localhost:3000'
    val = str(raw_origin or '').strip().rstrip('/')
    if not val:
        return default_origin
    parsed = urllib.parse.urlparse(val)
    if parsed.scheme not in ('http', 'https') or not parsed.netloc:
        return default_origin
    req_host = (request.get_host() or '').split(':')[0].lower()
    host = (parsed.hostname or '').lower()
    if host in ('localhost', '127.0.0.1', req_host) or host.endswith('.localhost'):
        return f'{parsed.scheme}://{parsed.netloc}'
    return default_origin


def _parse_optional_uuid(raw_id: str):
    if not raw_id:
        return None
    try:
        return uuid.UUID(str(raw_id).strip())
    except (ValueError, TypeError):
        return None


def _resolve_target_record(
    scope: str,
    target_type: str,
    target_id: str = '',
    tx_id: str = '',
    session_id: str = '',
):
    norm_scope = (scope or 'platform').strip().lower()
    norm_type = (target_type or ('invoice' if norm_scope == 'platform' else 'order')).strip().lower()
    parsed_id = _parse_optional_uuid(target_id)
    rev_meta = None
    for candidate_sess in (session_id, tx_id):
        if candidate_sess:
            cached = cache.get(f'pg_session_rev:{candidate_sess}')
            if isinstance(cached, dict):
                rev_meta = cached
                break
    if parsed_id is None and rev_meta and rev_meta.get('target_id'):
        parsed_id = _parse_optional_uuid(rev_meta.get('target_id'))
    effective_tx = tx_id or (str(rev_meta.get('tx_id') or '').strip() if rev_meta else '')

    if norm_type == 'invoice' or norm_scope == 'platform':
        qs = SubscriptionInvoice.objects.select_related('tenant', 'subscription', 'subscription__plan')
        if parsed_id:
            obj = qs.filter(pk=parsed_id).first()
            if obj is not None:
                return 'invoice', obj
        if effective_tx:
            obj = qs.filter(transaction_ref=effective_tx).first()
            if obj is not None:
                return 'invoice', obj
        if session_id:
            obj = qs.filter(gateway_session_id=session_id).first()
            if obj is not None:
                return 'invoice', obj
        if tx_id and tx_id != session_id:
            obj = qs.filter(gateway_session_id=tx_id).first()
            if obj is not None:
                return 'invoice', obj
        return 'invoice', None

    if norm_type == 'appointment':
        qs = TelemedicineAppointment.objects.select_related(
            'tenant', 'patient', 'patient__patient_account', 'doctor_user'
        )
        if parsed_id:
            obj = qs.filter(pk=parsed_id).first()
            if obj is not None:
                return 'appointment', obj
        if effective_tx:
            obj = qs.filter(transaction_ref=effective_tx).first()
            if obj is not None:
                return 'appointment', obj
        return 'appointment', None

    qs = SalesOrder.objects.select_related('tenant', 'patient', 'patient__patient_account')
    if parsed_id:
        obj = qs.filter(pk=parsed_id).first()
        if obj is not None:
            return 'order', obj
    if effective_tx:
        obj = qs.filter(payment_breakdown__transaction_ref=effective_tx).first()
        if obj is not None:
            return 'order', obj
    if session_id:
        obj = qs.filter(payment_breakdown__gateway_session_id=session_id).first()
        if obj is not None:
            return 'order', obj
    return 'order', None


def _is_target_already_paid(target_type: str, target_obj) -> bool:
    if target_obj is None:
        return False
    if target_type == 'invoice':
        return target_obj.payment_status == SubscriptionInvoice.PaymentStatus.PAID
    if target_type == 'appointment':
        return target_obj.payment_status == TelemedicineAppointment.PaymentStatus.PAID
    return target_obj.payment_status == SalesOrder.PaymentStatus.PAID


def _get_stored_session_id(target_type: str, target_obj, tx_id: str = '') -> str:
    if target_obj is not None:
        if target_type == 'invoice':
            db_sess = str(getattr(target_obj, 'gateway_session_id', '') or '').strip()
            if db_sess:
                return db_sess
        elif target_type == 'order':
            db_sess = str((getattr(target_obj, 'payment_breakdown', None) or {}).get('gateway_session_id') or '').strip()
            if db_sess:
                return db_sess
    if tx_id:
        c = str(cache.get(f'pg_session:{tx_id}') or '').strip()
        if c:
            return c
    if target_obj is not None:
        return str(cache.get(f'pg_session_target:{target_type}:{target_obj.id}') or '').strip()
    return ''


def _assert_target_access(view, request, scope: str, target_obj) -> None:
    actor_type = view.get_actor_type(request)
    if actor_type == 'SUPER_ADMIN':
        return
    if scope == 'platform':
        if actor_type != 'STAFF':
            raise PermissionDenied('Only pharmacy staff can manage subscription payments.')
        tenant_id = view.resolve_tenant_id(request)
        if str(target_obj.tenant_id) != str(tenant_id):
            raise PermissionDenied('Cannot access another pharmacy invoice.')
        return

    if actor_type == 'PATIENT':
        patient = getattr(target_obj, 'patient', None)
        if patient is None or str(patient.patient_account_id) != str(request.user.id):
            raise PermissionDenied('You can only pay for your own orders or appointments.')
        return

    if actor_type == 'STAFF':
        tenant_id = view.resolve_tenant_id(request)
        if str(target_obj.tenant_id) != str(tenant_id):
            raise PermissionDenied('Target does not belong to your pharmacy.')
        return
    raise PermissionDenied('Authentication required.')


def _settle_target_record(target_type: str, target_obj, provider: str, gateway_ref: str) -> None:
    if target_obj is None:
        return
    prov_norm = normalize_provider(provider)
    with transaction.atomic():
        if target_type == 'invoice':
            target_obj.payment_status = SubscriptionInvoice.PaymentStatus.PAID
            target_obj.payment_gateway = _map_provider_to_invoice_gateway(prov_norm)
            if gateway_ref:
                target_obj.transaction_ref = gateway_ref
            if target_obj.paid_at is None:
                target_obj.paid_at = timezone.now()
            target_obj.save(
                update_fields=['payment_status', 'payment_gateway', 'transaction_ref', 'paid_at']
            )
            _activate_subscription_for_invoice(target_obj)
            notify_subscription_payment_received(target_obj)
            return

        if target_type == 'appointment':
            target_obj.payment_status = TelemedicineAppointment.PaymentStatus.PAID
            target_obj.payment_gateway = prov_norm.upper()
            if gateway_ref:
                target_obj.transaction_ref = gateway_ref
            target_obj.save(update_fields=['payment_status', 'payment_gateway', 'transaction_ref'])
            notify_store_payment_received('appointment', target_obj, prov_norm, gateway_ref)
            return

        breakdown = dict(target_obj.payment_breakdown or {})
        breakdown['gateway'] = prov_norm.upper()
        if gateway_ref:
            breakdown['transaction_ref'] = gateway_ref
        breakdown['verified_at'] = timezone.now().isoformat()
        target_obj.payment_status = SalesOrder.PaymentStatus.PAID
        target_obj.payment_breakdown = breakdown
        order_update_fields = ['payment_status', 'payment_breakdown']
        if getattr(target_obj, 'fulfillment_status', SalesOrder.FulfillmentStatus.PENDING) == SalesOrder.FulfillmentStatus.PENDING:
            target_obj.fulfillment_status = SalesOrder.FulfillmentStatus.CONFIRMED
            target_obj.status_updated_at = timezone.now()
            order_update_fields.extend(['fulfillment_status', 'status_updated_at'])
        target_obj.save(update_fields=order_update_fields)
        notify_store_payment_received('order', target_obj, prov_norm, gateway_ref)


def _resolve_gateway_config(scope: str, provider: str, tenant_id=None) -> PaymentGatewayConfig | None:
    prov = normalize_provider(provider)
    if scope == 'platform':
        return PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant__isnull=True,
            provider=prov,
            is_active=True,
        ).first()
    return PaymentGatewayConfig.objects.filter(
        scope=PaymentGatewayConfig.Scope.STORE,
        tenant_id=tenant_id,
        provider=prov,
        is_active=True,
    ).first()


class GatewayCheckoutInitiateAPIView(TenantScopedAPIView):
    """Creates a hosted payment gateway checkout session for subscription invoices, orders, or appointments."""

    permission_classes = [IsAuthenticatedActor]

    def post(self, request):
        scope = str(request.data.get('scope') or 'platform').strip().lower()
        if scope not in ('platform', 'store'):
            raise ValidationError({'scope': 'Scope must be platform or store.'})

        raw_provider = str(request.data.get('provider') or '').strip()
        target_type = str(
            request.data.get('target_type') or ('invoice' if scope == 'platform' else 'order')
        ).strip().lower()
        target_id = str(request.data.get('target_id') or request.data.get('invoice_id') or '').strip()
        resolved_type, target_obj = _resolve_target_record(scope, target_type, target_id=target_id)
        if target_obj is None:
            raise ValidationError({'target_id': 'Target invoice, order, or appointment not found.'})

        _assert_target_access(self, request, scope, target_obj)
        tenant_id = getattr(target_obj, 'tenant_id', None)

        if not raw_provider or raw_provider.lower() == 'auto':
            active_qs = PaymentGatewayConfig.objects.filter(
                scope=(
                    PaymentGatewayConfig.Scope.PLATFORM
                    if scope == 'platform'
                    else PaymentGatewayConfig.Scope.STORE
                ),
                is_active=True,
                **({'tenant__isnull': True} if scope == 'platform' else {'tenant_id': tenant_id}),
            ).order_by('-is_default', 'provider')
            gw = next(
                (item for item in active_qs if is_gateway_configured(item.provider, item.credentials)),
                None,
            )
            if gw is None:
                raise ValidationError(
                    {'provider': f'No active configured payment gateway found for {scope} scope.'}
                )
            provider = gw.provider
        else:
            provider = normalize_provider(raw_provider)
            if provider not in SUPPORTED_PROVIDERS:
                raise ValidationError({'provider': f'Unsupported payment gateway "{provider}".'})
            gw = _resolve_gateway_config(
                scope,
                provider,
                tenant_id=tenant_id,
            )
            if gw is None or not is_gateway_configured(gw.provider, gw.credentials):
                active_qs = PaymentGatewayConfig.objects.filter(
                    scope=(
                        PaymentGatewayConfig.Scope.PLATFORM
                        if scope == 'platform'
                        else PaymentGatewayConfig.Scope.STORE
                    ),
                    is_active=True,
                    **({'tenant__isnull': True} if scope == 'platform' else {'tenant_id': tenant_id}),
                ).order_by('-is_default', 'provider')
                active_names = [
                    item.provider.upper()
                    for item in active_qs
                    if is_gateway_configured(item.provider, item.credentials)
                ]
                hint = (
                    f" Active gateways: {', '.join(active_names)}."
                    if active_names
                    else ' No active gateways configured for this scope yet.'
                )
                raise ValidationError(
                    {
                        'provider': (
                            f'{provider.upper()} gateway is not active or configured for this scope.{hint}'
                        )
                    }
                )

        tx_id = str(request.data.get('tx_id') or '').strip() or f'TX-{uuid.uuid4().hex[:12].upper()}'
        frontend_origin = _safe_frontend_origin(
            request.data.get('frontend_origin') or request.META.get('HTTP_ORIGIN'),
            request,
        )
        backend_base_url = request.build_absolute_uri('/').rstrip('/')

        tenant = target_obj.tenant
        tenant_slug = tenant.slug_subdomain if tenant else 'store'

        if resolved_type == 'invoice':
            amount = Decimal(str(target_obj.amount or '0.00'))
            inv_num = target_obj.invoice_number
            plan_name = (
                target_obj.subscription.plan.plan_name
                if target_obj.subscription_id and target_obj.subscription.plan_id
                else 'SaaS Subscription'
            )
            cust_name = tenant.owner_name if tenant else 'Merchant'
            cust_email = tenant.owner_email if tenant else 'merchant@example.com'
            cust_phone = tenant.owner_phone if tenant else '01700000000'
        elif resolved_type == 'appointment':
            amount = Decimal(str(target_obj.consultation_fee or '0.00'))
            inv_num = f'APPT-{str(target_obj.id)[:8].upper()}'
            plan_name = f'Telemedicine with Dr. {target_obj.doctor_user.full_name}'
            cust_name = target_obj.patient.full_name if target_obj.patient_id else 'Patient'
            acct_email = (
                getattr(getattr(target_obj.patient, 'patient_account', None), 'email', None)
                if target_obj.patient_id
                else None
            )
            cust_email = acct_email or 'patient@example.com'
            cust_phone = target_obj.patient.phone if target_obj.patient_id else '01700000000'
        else:
            amount = Decimal(str(target_obj.net_total or '0.00'))
            inv_num = target_obj.invoice_no
            plan_name = f'Pharmacy Order {target_obj.invoice_no}'
            cust_name = target_obj.patient.full_name if target_obj.patient_id else 'Patient'
            acct_email = (
                getattr(getattr(target_obj.patient, 'patient_account', None), 'email', None)
                if target_obj.patient_id
                else None
            )
            cust_email = acct_email or 'patient@example.com'
            cust_phone = target_obj.patient.phone if target_obj.patient_id else '01700000000'

        if amount <= Decimal('0.00'):
            raise ValidationError({'amount': 'Payable amount must be greater than 0.'})

        cb_base = '/api/billing/callback' if scope == 'platform' else f'/api/payments/callback/{tenant_slug}'
        ipn_base = '/api/billing/ipn' if scope == 'platform' else f'/api/payments/ipn/{tenant_slug}'
        wh_base = '/api/billing/webhooks' if scope == 'platform' else f'/api/payments/webhooks/{tenant_slug}'
        currency = (
            str(request.data.get('currency') or '').strip().upper()
            or (gw.supported_currencies[0] if gw.supported_currencies else 'BDT')
        )

        try:
            checkout = initiate_gateway_checkout(
                provider=gw.provider,
                credentials_raw=gw.credentials,
                mode=gw.mode,
                amount=amount,
                currency=currency,
                tx_id=tx_id,
                invoice_id=str(target_obj.id),
                invoice_number=inv_num,
                plan_name=plan_name,
                customer_name=cust_name,
                customer_email=cust_email,
                customer_phone=cust_phone,
                backend_base_url=backend_base_url,
                frontend_origin=frontend_origin,
                callback_base_path=cb_base,
                ipn_base_path=ipn_base,
                webhook_base_path=wh_base,
                scope=scope,
                target_type=resolved_type,
            )
        except ValueError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        sess = str(checkout.get('gateway_session_id') or '').strip()
        if sess:
            cache.set(f'pg_session:{tx_id}', sess, timeout=86400)
            cache.set(f'pg_session_target:{resolved_type}:{target_obj.id}', sess, timeout=86400)
            cache.set(
                f'pg_session_rev:{sess}',
                {
                    'scope': scope,
                    'target_type': resolved_type,
                    'target_id': str(target_obj.id),
                    'tx_id': tx_id,
                },
                timeout=86400,
            )

        # Record tx_id and session id on target record so callbacks/IPNs always resolve it
        if resolved_type == 'invoice':
            target_obj.transaction_ref = tx_id
            target_obj.payment_gateway = _map_provider_to_invoice_gateway(gw.provider)
            update_fields = ['transaction_ref', 'payment_gateway']
            if sess:
                target_obj.gateway_session_id = sess
                update_fields.append('gateway_session_id')
            target_obj.save(update_fields=update_fields)
        elif resolved_type == 'appointment':
            target_obj.transaction_ref = tx_id
            target_obj.payment_gateway = gw.provider.upper()
            target_obj.save(update_fields=['transaction_ref', 'payment_gateway'])
        else:
            breakdown = dict(target_obj.payment_breakdown or {})
            breakdown['gateway'] = gw.provider.upper()
            breakdown['transaction_ref'] = tx_id
            if checkout.get('gateway_session_id'):
                breakdown['gateway_session_id'] = checkout['gateway_session_id']
            target_obj.payment_breakdown = breakdown
            target_obj.save(update_fields=['payment_breakdown'])

        return Response(
            {
                'payment_url': checkout['payment_url'],
                'gateway_session_id': checkout.get('gateway_session_id', ''),
                'tx_id': tx_id,
                'provider': gw.provider,
                'mode': gw.mode,
                'scope': scope,
                'target_type': resolved_type,
                'target_id': str(target_obj.id),
            },
            status=status.HTTP_200_OK,
        )


def _get_target_tx_ref(target_obj) -> str:
    if target_obj is None:
        return ''
    direct = str(getattr(target_obj, 'transaction_ref', '') or '').strip()
    if direct:
        return direct
    breakdown = getattr(target_obj, 'payment_breakdown', None)
    if isinstance(breakdown, dict):
        return str(breakdown.get('transaction_ref') or '').strip()
    return ''


def _get_target_provider(target_obj) -> str:
    if target_obj is None:
        return ''
    direct = str(getattr(target_obj, 'payment_gateway', '') or '').strip()
    if direct:
        return direct
    breakdown = getattr(target_obj, 'payment_breakdown', None)
    if isinstance(breakdown, dict):
        return str(breakdown.get('gateway') or '').strip()
    return ''


class GatewayPaymentVerifyAPIView(TenantScopedAPIView):
    """Verifies a hosted payment with the gateway API and settles the invoice/order/appointment."""

    permission_classes = [IsAuthenticatedActor]

    def _build_verify_response(self, res: dict, resolved_type: str, target_obj):
        payload = {
            **res,
            'settled': bool(res.get('paid')),
            'target_type': resolved_type,
            'target_id': str(target_obj.id),
        }
        if resolved_type == 'invoice' and target_obj is not None:
            if target_obj.subscription_id:
                sub = TenantSubscription.objects.select_related('tenant', 'plan').filter(
                    pk=target_obj.subscription_id
                ).first()
                if sub is not None:
                    payload['subscription'] = TenantSubscriptionSerializer(sub).data
            payload['plan_features'] = get_tenant_enabled_features(target_obj.tenant_id)
        return Response(payload, status=status.HTTP_200_OK)

    def post(self, request):
        scope = str(request.data.get('scope') or 'platform').strip().lower()
        provider = normalize_provider(str(request.data.get('provider') or ''))
        target_type = str(
            request.data.get('target_type') or ('invoice' if scope == 'platform' else 'order')
        ).strip().lower()
        raw_order_id = str(request.data.get('order_id') or '').strip()
        parsed_order_uuid = _parse_optional_uuid(raw_order_id)
        target_id = str(
            request.data.get('target_id')
            or request.data.get('invoice_id')
            or (raw_order_id if parsed_order_uuid else '')
            or request.data.get('appointment_id')
            or ''
        ).strip()
        tx_id = str(request.data.get('tx_id') or '').strip()
        extra = dict(request.data.get('extra')) if isinstance(request.data.get('extra'), dict) else {}
        if request.data.get('paymentID') and 'paymentID' not in extra:
            extra['paymentID'] = request.data.get('paymentID')
        if raw_order_id and not parsed_order_uuid and 'order_id' not in extra:
            extra['order_id'] = raw_order_id

        sess_id = str(
            request.data.get('session_id')
            or request.data.get('sp_order_id')
            or (raw_order_id if not parsed_order_uuid else '')
            or request.data.get('paymentID')
            or extra.get('order_id')
            or ''
        ).strip()

        resolved_type, target_obj = _resolve_target_record(
            scope, target_type, target_id=target_id, tx_id=tx_id, session_id=sess_id
        )
        if target_obj is not None:
            _assert_target_access(self, request, scope, target_obj)
            if _is_target_already_paid(resolved_type, target_obj):
                if resolved_type == 'invoice':
                    _activate_subscription_for_invoice(target_obj)
                already_res = {
                    'paid': True,
                    'status': 'paid',
                    'message': 'Payment verified and settled.',
                    'gateway_ref': _get_target_tx_ref(target_obj) or tx_id or str(target_obj.id),
                }
                return self._build_verify_response(already_res, resolved_type, target_obj)

        if not provider and target_obj is not None:
            provider = normalize_provider(_get_target_provider(target_obj))

        tenant_id_for_gw = (
            getattr(target_obj, 'tenant_id', None)
            if target_obj is not None
            else (None if scope == 'platform' else self.resolve_tenant_id(request))
        )
        gw = _resolve_gateway_config(scope, provider, tenant_id=tenant_id_for_gw)
        if gw is None:
            raise ValidationError({'provider': f'{(provider or "selected").upper()} gateway config not found.'})

        resolved_tx_id = tx_id or _get_target_tx_ref(target_obj) or (
            str(target_obj.id) if target_obj else ''
        )
        if not sess_id:
            sess_id = _get_stored_session_id(resolved_type, target_obj, resolved_tx_id)

        res = verify_gateway_payment(
            provider=gw.provider,
            credentials_raw=gw.credentials,
            mode=gw.mode,
            tx_id=resolved_tx_id,
            session_id=sess_id,
            val_id=str(request.data.get('val_id') or ''),
            extra=extra,
        )

        if target_obj is None:
            resolved_type, target_obj = _resolve_target_record(
                scope,
                target_type,
                target_id=str(res.get('target_id') or ''),
                tx_id=str(res.get('merchant_tx_id') or '') or tx_id,
                session_id=str(res.get('gateway_session_id') or '') or sess_id,
            )
            if target_obj is None:
                raise ValidationError({'target_id': 'Target record not found for verification.'})
            _assert_target_access(self, request, scope, target_obj)

        if res.get('paid'):
            _settle_target_record(
                resolved_type,
                target_obj,
                gw.provider,
                res.get('gateway_ref') or tx_id or sess_id,
            )

        return self._build_verify_response(res, resolved_type, target_obj)


def _extract_request_params(request) -> dict:
    merged: dict = {}
    for k, v in request.GET.items():
        merged[k] = v
    if hasattr(request, 'data') and isinstance(request.data, dict):
        for k, v in request.data.items():
            merged[k] = v
    else:
        for k, v in request.POST.items():
            merged[k] = v

    # Handle gateways (like ShurjoPay) that append `?order_id=...` even when return_url already has `?`
    extra_parsed: list[tuple[str, str]] = []
    for k, v in list(merged.items()):
        if isinstance(v, str) and '?' in v and '=' in v.split('?', 1)[1]:
            clean_val, glued_qs = v.split('?', 1)
            merged[k] = clean_val
            extra_parsed.extend(urllib.parse.parse_qsl(glued_qs, keep_blank_values=True))
    for ek, ev in extra_parsed:
        if ek and ek not in merged:
            merged[ek] = ev
    return merged


@method_decorator(csrf_exempt, name='dispatch')
class GatewayCallbackAPIView(TenantScopedAPIView):
    """Handles browser return redirects from SSLCommerz, aamarPay, ShurjoPay, EPS, and bKash."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def _handle(self, request, provider: str, outcome: str, tenant_slug: str = ''):
        params = _extract_request_params(request)
        scope = 'store' if tenant_slug else str(params.get('scope') or 'platform').strip().lower()
        target_type = str(
            params.get('target_type')
            or params.get('value_c')
            or params.get('opt_d')
            or ('order' if scope == 'store' else 'invoice')
        ).strip().lower()
        target_id = str(
            params.get('invoice_id')
            or params.get('value_a')
            or params.get('opt_a')
            or ''
        ).strip()
        gateway_order_id = str(params.get('order_id') or params.get('sp_order_id') or '').strip()
        tx_id = str(
            params.get('tx_id')
            or params.get('tran_id')
            or params.get('mer_txnid')
            or params.get('opt_c')
            or ''
        ).strip()
        sess_id = str(
            params.get('sessionkey')
            or params.get('session_id')
            or params.get('paymentID')
            or gateway_order_id
            or ''
        ).strip()
        frontend_origin = _safe_frontend_origin(
            params.get('frontend_origin') or params.get('value_b') or params.get('opt_b'),
            request,
        )

        resolved_type, target_obj = _resolve_target_record(
            scope,
            target_type,
            target_id=target_id,
            tx_id=tx_id or gateway_order_id,
            session_id=sess_id,
        )
        tenant_id = getattr(target_obj, 'tenant_id', None)
        if tenant_id is None and tenant_slug:
            t_obj = Tenant.objects.filter(slug_subdomain=tenant_slug).first()
            tenant_id = t_obj.id if t_obj else None

        final_status = outcome.lower()
        verify_message = ''

        if target_obj is not None and _is_target_already_paid(resolved_type, target_obj):
            if resolved_type == 'invoice':
                _activate_subscription_for_invoice(target_obj)
            final_status = 'paid'
            verify_message = 'Payment verified and settled.'
        elif final_status in ('success', 'return'):
            gw = _resolve_gateway_config(scope, provider, tenant_id=tenant_id)
            if gw is not None:
                val_id = str(params.get('val_id') or '')
                resolved_tx = (
                    tx_id
                    or _get_target_tx_ref(target_obj)
                    or (str(target_obj.id) if target_obj else '')
                    or gateway_order_id
                )
                if not sess_id:
                    sess_id = _get_stored_session_id(resolved_type, target_obj, resolved_tx)
                res = verify_gateway_payment(
                    provider=gw.provider,
                    credentials_raw=gw.credentials,
                    mode=gw.mode,
                    tx_id=resolved_tx,
                    session_id=sess_id,
                    val_id=val_id,
                    extra=params,
                )
                verify_message = str(res.get('message') or '')[:240]
                if target_obj is None:
                    resolved_type, target_obj = _resolve_target_record(
                        scope,
                        target_type,
                        target_id=str(res.get('target_id') or ''),
                        tx_id=str(res.get('merchant_tx_id') or '') or resolved_tx,
                        session_id=str(res.get('gateway_session_id') or '') or sess_id,
                    )
                if res.get('paid') and target_obj is not None:
                    _settle_target_record(
                        resolved_type,
                        target_obj,
                        gw.provider,
                        res.get('gateway_ref') or resolved_tx or sess_id,
                    )
                    if not tx_id:
                        tx_id = _get_target_tx_ref(target_obj) or resolved_tx
                    final_status = 'paid'
                elif res.get('paid'):
                    final_status = 'pending'
                    verify_message = 'Payment verified at gateway; matching invoice record is awaiting reconciliation.'
                else:
                    final_status = res.get('status') or 'failed'

        redirect_params = {
            'provider': normalize_provider(provider),
            'status': final_status,
            'scope': scope,
            'target_type': resolved_type,
            'invoice_id': str(target_obj.id) if target_obj else target_id,
            'tx_id': tx_id or gateway_order_id,
        }
        if sess_id:
            redirect_params['session_id'] = sess_id
        if verify_message:
            redirect_params['message'] = verify_message
        redirect_qs = urllib.parse.urlencode(redirect_params)
        return HttpResponseRedirect(f'{frontend_origin}/billing/payment-result?{redirect_qs}')

    def get(self, request, provider: str, outcome: str, tenant_slug: str = ''):
        return self._handle(request, provider, outcome, tenant_slug=tenant_slug)

    def post(self, request, provider: str, outcome: str, tenant_slug: str = ''):
        return self._handle(request, provider, outcome, tenant_slug=tenant_slug)


@method_decorator(csrf_exempt, name='dispatch')
class GatewayWebhookIPNAPIView(TenantScopedAPIView):
    """Receives server-to-server Webhooks & IPN notifications from payment providers."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def post(self, request, provider: str, tenant_slug: str = ''):
        prov = normalize_provider(provider)
        scope = 'store' if tenant_slug else 'platform'
        tenant_id = None
        if tenant_slug:
            tenant = Tenant.objects.filter(slug_subdomain=tenant_slug).first()
            if tenant is None:
                return Response({'detail': 'Store tenant not found.'}, status=status.HTTP_404_NOT_FOUND)
            tenant_id = tenant.id

        gw = _resolve_gateway_config(scope, prov, tenant_id=tenant_id)
        if gw is None:
            return Response(
                {'detail': f'Active gateway {prov} not configured.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        raw_body = request.body or b''
        payload = _extract_request_params(request)

        if prov == 'stripe':
            webhook_secret = str(gw.credentials.get('webhook_secret') or '').strip()
            sig_header = request.META.get('HTTP_STRIPE_SIGNATURE', '')
            if webhook_secret:
                if not verify_stripe_webhook_signature(raw_body, sig_header, webhook_secret):
                    return Response(
                        {'detail': 'Invalid Stripe webhook signature.'},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
            event_obj = (payload.get('data') or {}).get('object') or {}
            metadata = event_obj.get('metadata') or {}
            target_id = str(metadata.get('target_id') or metadata.get('invoice_id') or '').strip()
            target_type = str(metadata.get('target_type') or ('order' if tenant_slug else 'invoice')).strip()
            tx_id = str(event_obj.get('client_reference_id') or metadata.get('transaction_id') or '').strip()
            session_id = str(event_obj.get('id') or '').strip()
            resolved_type, target_obj = _resolve_target_record(
                scope, target_type, target_id=target_id, tx_id=tx_id
            )
            if target_obj is not None and (
                event_obj.get('payment_status') == 'paid'
                or str(payload.get('type') or '') == 'checkout.session.completed'
            ):
                gateway_ref = str(event_obj.get('payment_intent') or session_id or tx_id)
                _settle_target_record(resolved_type, target_obj, 'stripe', gateway_ref)
            return Response({'received': True, 'provider': 'stripe'}, status=status.HTTP_200_OK)

        if prov == 'uddoktapay':
            hdr_key = request.META.get('HTTP_RT_UDDOKTAPAY_API_KEY', '')
            saved_key = str(gw.credentials.get('api_key') or '').strip()
            if hdr_key and saved_key and hdr_key != saved_key:
                return Response({'detail': 'Invalid UddoktaPay API key.'}, status=status.HTTP_401_UNAUTHORIZED)

        metadata = payload.get('metadata') if isinstance(payload.get('metadata'), dict) else {}
        target_id = str(
            metadata.get('target_id')
            or metadata.get('invoice_id')
            or payload.get('invoice_id')
            or payload.get('value_a')
            or payload.get('opt_a')
            or ''
        ).strip()
        target_type = str(
            metadata.get('target_type')
            or payload.get('target_type')
            or payload.get('value_c')
            or payload.get('opt_d')
            or ('order' if tenant_slug else 'invoice')
        ).strip().lower()
        tx_id = str(
            metadata.get('transaction_id')
            or payload.get('tx_id')
            or payload.get('tran_id')
            or payload.get('order_id')
            or ''
        ).strip()

        sess_id = str(
            payload.get('sessionkey')
            or payload.get('paymentID')
            or payload.get('sp_order_id')
            or payload.get('order_id')
            or ''
        ).strip()
        resolved_type, target_obj = _resolve_target_record(
            scope, target_type, target_id=target_id, tx_id=tx_id, session_id=sess_id
        )
        res = verify_gateway_payment(
            provider=prov,
            credentials_raw=gw.credentials,
            mode=gw.mode,
            tx_id=tx_id or (str(target_obj.id) if target_obj else ''),
            session_id=sess_id or _get_stored_session_id(resolved_type, target_obj, tx_id),
            val_id=str(payload.get('val_id') or ''),
            extra=payload,
        )
        if target_obj is None:
            resolved_type, target_obj = _resolve_target_record(
                scope,
                target_type,
                target_id=str(res.get('target_id') or ''),
                tx_id=str(res.get('merchant_tx_id') or '') or tx_id,
                session_id=str(res.get('gateway_session_id') or '') or sess_id,
            )
        if res.get('paid') and target_obj is not None:
            _settle_target_record(resolved_type, target_obj, prov, res.get('gateway_ref') or tx_id or sess_id)

        return Response(
            {
                'received': True,
                'provider': prov,
                'paid': bool(res.get('paid')),
                'status': res.get('status'),
            },
            status=status.HTTP_200_OK,
        )
