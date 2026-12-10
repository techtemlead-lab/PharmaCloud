from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from core.models import UUIDModel


class SubscriptionPlan(UUIDModel):
    """SaaS subscription tier defining pricing and tenant capacity limits."""

    plan_name = models.CharField(max_length=100)
    plan_code = models.SlugField(max_length=50, unique=True)
    monthly_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    yearly_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    max_users = models.PositiveIntegerField(default=5)
    max_branches = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'subscription_plans'
        ordering = ['monthly_price', 'plan_name']

    def __str__(self) -> str:
        return f'{self.plan_name} ({self.plan_code})'


class Feature(UUIDModel):
    """Platform capability key gated by subscription plans."""

    feature_key = models.CharField(max_length=100, unique=True)
    feature_name = models.CharField(max_length=150)
    module_category = models.CharField(max_length=100, db_index=True)

    class Meta:
        db_table = 'features'
        ordering = ['module_category', 'feature_key']

    def __str__(self) -> str:
        return f'{self.feature_name} ({self.feature_key})'


class PlanFeature(UUIDModel):
    """Feature entitlement and optional usage quota for a SubscriptionPlan."""

    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.CASCADE,
        related_name='plan_features',
    )
    feature = models.ForeignKey(
        Feature,
        on_delete=models.CASCADE,
        related_name='plan_features',
    )
    is_enabled = models.BooleanField(default=True)
    usage_limit = models.IntegerField(
        null=True,
        blank=True,
        validators=[MinValueValidator(0)],
    )

    class Meta:
        db_table = 'plan_features'
        constraints = [
            models.UniqueConstraint(
                fields=['plan', 'feature'],
                name='uq_plan_feature',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.plan.plan_code} -> {self.feature.feature_key}'


class TenantSubscription(UUIDModel):
    """Active or historical subscription contract for a tenant."""

    class BillingCycle(models.TextChoices):
        MONTHLY = 'MONTHLY', 'Monthly'
        YEARLY = 'YEARLY', 'Yearly'

    class Status(models.TextChoices):
        TRIAL = 'TRIAL', 'Trial'
        ACTIVE = 'ACTIVE', 'Active'
        PAST_DUE = 'PAST_DUE', 'Past Due'
        EXPIRED = 'EXPIRED', 'Expired'
        CANCELLED = 'CANCELLED', 'Cancelled'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='subscriptions',
    )
    plan = models.ForeignKey(
        SubscriptionPlan,
        on_delete=models.PROTECT,
        related_name='tenant_subscriptions',
    )
    billing_cycle = models.CharField(
        max_length=20,
        choices=BillingCycle.choices,
        default=BillingCycle.MONTHLY,
    )
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.TRIAL,
    )
    start_date = models.DateField()
    end_date = models.DateField()
    auto_renew = models.BooleanField(default=True)

    class Meta:
        db_table = 'tenant_subscriptions'
        ordering = ['-start_date']
        constraints = [
            models.CheckConstraint(
                condition=Q(end_date__gte=F('start_date')),
                name='chk_subscription_end_gte_start',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'status'], name='idx_sub_tenant_status'),
            models.Index(fields=['end_date', 'status'], name='idx_sub_end_status'),
        ]

    @classmethod
    def get_current_for_tenant(cls, tenant_id):
        """Return the highest-priority active or current subscription for a tenant."""
        today = timezone.localdate()
        qs = cls.objects.select_related('plan').filter(tenant_id=tenant_id)
        return (
            qs.filter(status=cls.Status.ACTIVE, end_date__gte=today)
            .order_by('-end_date', '-start_date')
            .first()
            or qs.filter(status=cls.Status.TRIAL, end_date__gte=today)
            .order_by('-end_date', '-start_date')
            .first()
            or qs.filter(status__in=[cls.Status.ACTIVE, cls.Status.TRIAL])
            .order_by('-end_date', '-start_date')
            .first()
            or qs.order_by('-end_date', '-start_date').first()
        )

    def __str__(self) -> str:
        return f'{self.tenant.slug_subdomain} - {self.plan.plan_code} ({self.status})'


class SubscriptionInvoice(UUIDModel):
    """Payment invoice generated for a tenant subscription cycle."""

    class PaymentGateway(models.TextChoices):
        SSLCOMMERZ = 'SSLCOMMERZ', 'SSLCommerz'
        EPS = 'EPS', 'EPS Payment'
        BKASH = 'BKASH', 'bKash'
        NAGAD = 'NAGAD', 'Nagad'
        AAMARPAY = 'AAMARPAY', 'aamarPay'
        SHURJOPAY = 'SHURJOPAY', 'ShurjoPay'
        UDDOKTAPAY = 'UDDOKTAPAY', 'UddoktaPay'
        STRIPE = 'STRIPE', 'Stripe'
        BANK_TRANSFER = 'BANK_TRANSFER', 'Bank Transfer'
        MANUAL = 'MANUAL', 'Manual'

    class PaymentStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        PAID = 'PAID', 'Paid'
        FAILED = 'FAILED', 'Failed'
        REFUNDED = 'REFUNDED', 'Refunded'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='subscription_invoices',
    )
    subscription = models.ForeignKey(
        TenantSubscription,
        on_delete=models.CASCADE,
        related_name='invoices',
    )
    invoice_number = models.CharField(max_length=100, unique=True)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    payment_gateway = models.CharField(
        max_length=30,
        choices=PaymentGateway.choices,
        default=PaymentGateway.MANUAL,
    )
    transaction_ref = models.CharField(max_length=150, blank=True, default='')
    gateway_session_id = models.CharField(max_length=255, blank=True, default='', db_index=True)
    payment_status = models.CharField(
        max_length=20,
        choices=PaymentStatus.choices,
        default=PaymentStatus.PENDING,
    )
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, null=True, blank=True)

    class Meta:
        db_table = 'subscription_invoices'
        ordering = ['-created_at', '-paid_at', '-invoice_number']
        indexes = [
            models.Index(fields=['tenant', 'payment_status'], name='idx_sub_inv_tenant_status'),
            models.Index(fields=['subscription', 'paid_at'], name='idx_sub_inv_sub_paid'),
        ]

    def __str__(self) -> str:
        return f'{self.invoice_number} ({self.payment_status})'


class PaymentGatewayConfig(UUIDModel):
    """Stores SaaS Platform and Pharmacy Store payment gateway configurations with server-side credentials."""

    class Scope(models.TextChoices):
        PLATFORM = 'PLATFORM', 'Platform Billing'
        STORE = 'STORE', 'Pharmacy Store Checkout'

    class Mode(models.TextChoices):
        SANDBOX = 'sandbox', 'Sandbox / Test'
        LIVE = 'live', 'Live Production'

    scope = models.CharField(
        max_length=20,
        choices=Scope.choices,
        default=Scope.STORE,
    )
    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='payment_gateways',
    )
    provider = models.CharField(max_length=40)
    display_name = models.CharField(max_length=120, blank=True, default='')
    mode = models.CharField(
        max_length=15,
        choices=Mode.choices,
        default=Mode.SANDBOX,
    )
    is_active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)
    supported_currencies = models.JSONField(default=list, blank=True)
    notes = models.TextField(blank=True, default='')
    credentials = models.JSONField(default=dict, blank=True)
    last_tested_at = models.DateTimeField(null=True, blank=True)
    last_test_status = models.CharField(max_length=20, blank=True, default='')
    last_test_message = models.CharField(max_length=255, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'payment_gateway_configs'
        ordering = ['-is_default', '-is_active', 'provider']
        constraints = [
            models.UniqueConstraint(
                fields=['scope', 'provider'],
                condition=Q(tenant__isnull=True),
                name='uq_platform_payment_gateway_provider',
            ),
            models.UniqueConstraint(
                fields=['tenant', 'provider'],
                condition=Q(tenant__isnull=False),
                name='uq_tenant_payment_gateway_provider',
            ),
        ]
        indexes = [
            models.Index(fields=['scope', 'is_active'], name='idx_pg_scope_active'),
            models.Index(fields=['tenant', 'is_active'], name='idx_pg_tenant_active'),
        ]

    def __str__(self) -> str:
        target = 'PLATFORM' if self.tenant_id is None else self.tenant.slug_subdomain
        return f'{target}:{self.provider} ({self.mode})'
