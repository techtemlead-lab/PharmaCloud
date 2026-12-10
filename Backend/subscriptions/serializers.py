from django.utils import timezone
from rest_framework import serializers

from core.serializers import TenantConsistencyMixin

from .gateways import (
    extract_public_credentials,
    get_configured_fields,
    is_gateway_configured,
)
from .models import (
    Feature,
    PaymentGatewayConfig,
    PlanFeature,
    SubscriptionInvoice,
    SubscriptionPlan,
    TenantSubscription,
)


class FeatureSerializer(serializers.ModelSerializer):
    """Serializer for SaaS feature catalog items."""

    class Meta:
        model = Feature
        fields = ['id', 'feature_key', 'feature_name', 'module_category']
        read_only_fields = ['id']


class PlanFeatureSerializer(serializers.ModelSerializer):
    """Serializer for plan-feature entitlements with read-only feature details."""

    feature_key = serializers.CharField(source='feature.feature_key', read_only=True)
    feature_name = serializers.CharField(source='feature.feature_name', read_only=True)
    module_category = serializers.CharField(source='feature.module_category', read_only=True)

    class Meta:
        model = PlanFeature
        fields = [
            'id',
            'plan',
            'feature',
            'feature_key',
            'feature_name',
            'module_category',
            'is_enabled',
            'usage_limit',
        ]
        read_only_fields = ['id', 'feature_key', 'feature_name', 'module_category']


class SubscriptionPlanSerializer(serializers.ModelSerializer):
    """Serializer for subscription plans including nested read-only feature entitlements."""

    plan_features = PlanFeatureSerializer(many=True, read_only=True)

    class Meta:
        model = SubscriptionPlan
        fields = [
            'id',
            'plan_name',
            'plan_code',
            'monthly_price',
            'yearly_price',
            'max_users',
            'max_branches',
            'is_active',
            'plan_features',
        ]
        read_only_fields = ['id', 'plan_features']


class TenantSubscriptionSerializer(serializers.ModelSerializer):
    """Serializer for tenant subscriptions validating date bounds and active status."""

    tenant_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True)
    plan_name = serializers.CharField(source='plan.plan_name', read_only=True)
    plan_code = serializers.CharField(source='plan.plan_code', read_only=True)
    is_currently_active = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = TenantSubscription
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'plan',
            'plan_name',
            'plan_code',
            'billing_cycle',
            'status',
            'start_date',
            'end_date',
            'auto_renew',
            'is_currently_active',
        ]
        read_only_fields = ['id', 'tenant_name', 'plan_name', 'plan_code', 'is_currently_active']

    def get_is_currently_active(self, obj) -> bool:
        today = timezone.localdate()
        return (
            obj.status in (TenantSubscription.Status.TRIAL, TenantSubscription.Status.ACTIVE)
            and obj.start_date <= today <= obj.end_date
        )

    def validate(self, attrs):
        attrs = super().validate(attrs)
        start_date = (
            attrs.get('start_date')
            if 'start_date' in attrs
            else getattr(self.instance, 'start_date', None)
        )
        end_date = (
            attrs.get('end_date')
            if 'end_date' in attrs
            else getattr(self.instance, 'end_date', None)
        )
        if start_date is not None and end_date is not None and end_date < start_date:
            raise serializers.ValidationError(
                {'end_date': 'Subscription end date must be on or after the start date.'}
            )
        return attrs


class SubscriptionInvoiceSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for subscription invoices with tenant validation and paid_at auto-fill."""

    tenant_scoped_fields = ('subscription',)
    tenant_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True)
    tenant_slug = serializers.CharField(source='tenant.slug_subdomain', read_only=True)
    plan_name = serializers.CharField(source='subscription.plan.plan_name', read_only=True)
    plan_code = serializers.CharField(source='subscription.plan.plan_code', read_only=True)
    billing_cycle = serializers.CharField(source='subscription.billing_cycle', read_only=True)
    subscription_status = serializers.CharField(source='subscription.status', read_only=True)

    class Meta:
        model = SubscriptionInvoice
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'tenant_slug',
            'subscription',
            'plan_name',
            'plan_code',
            'billing_cycle',
            'subscription_status',
            'invoice_number',
            'amount',
            'payment_gateway',
            'transaction_ref',
            'gateway_session_id',
            'payment_status',
            'paid_at',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'tenant_name',
            'tenant_slug',
            'plan_name',
            'plan_code',
            'billing_cycle',
            'subscription_status',
            'gateway_session_id',
            'created_at',
        ]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        payment_status = (
            attrs.get('payment_status')
            if 'payment_status' in attrs
            else getattr(self.instance, 'payment_status', None)
        )
        paid_at = (
            attrs.get('paid_at')
            if 'paid_at' in attrs
            else getattr(self.instance, 'paid_at', None)
        )
        if payment_status == SubscriptionInvoice.PaymentStatus.PAID and paid_at is None:
            attrs['paid_at'] = timezone.now()
        return attrs


class PaymentGatewayConfigSerializer(serializers.ModelSerializer):
    """Admin/Owner serializer for gateway configuration with server-side secret masking."""

    public_credentials = serializers.SerializerMethodField(read_only=True)
    configured_fields = serializers.SerializerMethodField(read_only=True)
    is_configured = serializers.SerializerMethodField(read_only=True)
    webhook_url = serializers.SerializerMethodField(read_only=True)
    ipn_url = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = PaymentGatewayConfig
        fields = [
            'id',
            'scope',
            'tenant',
            'provider',
            'display_name',
            'mode',
            'is_active',
            'is_default',
            'supported_currencies',
            'notes',
            'last_tested_at',
            'last_test_status',
            'last_test_message',
            'public_credentials',
            'configured_fields',
            'is_configured',
            'webhook_url',
            'ipn_url',
        ]
        read_only_fields = [
            'id',
            'last_tested_at',
            'last_test_status',
            'last_test_message',
            'public_credentials',
            'configured_fields',
            'is_configured',
            'webhook_url',
            'ipn_url',
        ]

    def get_public_credentials(self, obj) -> dict:
        return extract_public_credentials(obj.provider, obj.credentials)

    def get_configured_fields(self, obj) -> list[str]:
        return get_configured_fields(obj.credentials)

    def get_is_configured(self, obj) -> bool:
        return is_gateway_configured(obj.provider, obj.credentials)

    def _build_url(self, suffix: str) -> str:
        request = self.context.get('request')
        if request is not None:
            return request.build_absolute_uri(suffix)
        return suffix

    def get_webhook_url(self, obj) -> str:
        if obj.scope == PaymentGatewayConfig.Scope.PLATFORM:
            return self._build_url(f'/api/billing/webhooks/{obj.provider}/')
        slug = obj.tenant.slug_subdomain if obj.tenant_id and obj.tenant else 'store'
        return self._build_url(f'/api/payments/webhooks/{slug}/{obj.provider}/')

    def get_ipn_url(self, obj) -> str:
        if obj.scope == PaymentGatewayConfig.Scope.PLATFORM:
            return self._build_url(f'/api/billing/ipn/{obj.provider}/')
        slug = obj.tenant.slug_subdomain if obj.tenant_id and obj.tenant else 'store'
        return self._build_url(f'/api/payments/ipn/{slug}/{obj.provider}/')


class PublicPaymentGatewaySerializer(serializers.ModelSerializer):
    """Safe checkout serializer exposing ONLY enabled provider metadata — zero secret keys."""

    manual_instructions = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = PaymentGatewayConfig
        fields = [
            'id',
            'provider',
            'display_name',
            'mode',
            'is_default',
            'supported_currencies',
            'manual_instructions',
        ]

    def get_manual_instructions(self, obj) -> str:
        if obj.provider == 'manual' and isinstance(obj.credentials, dict):
            title = str(obj.credentials.get('account_title') or '').strip()
            inst = str(obj.credentials.get('instructions') or '').strip()
            return f'{title} — {inst}'.strip(' —')
        return ''
