from django.contrib import admin

from .models import (
    Feature,
    PlanFeature,
    SubscriptionInvoice,
    SubscriptionPlan,
    TenantSubscription,
)


@admin.register(SubscriptionPlan)
class SubscriptionPlanAdmin(admin.ModelAdmin):
    list_display = (
        'plan_name',
        'plan_code',
        'monthly_price',
        'yearly_price',
        'max_users',
        'max_branches',
        'is_active',
    )
    search_fields = ('plan_name', 'plan_code')
    list_filter = ('is_active',)


@admin.register(Feature)
class FeatureAdmin(admin.ModelAdmin):
    list_display = ('feature_key', 'feature_name', 'module_category')
    search_fields = ('feature_key', 'feature_name', 'module_category')
    list_filter = ('module_category',)


@admin.register(PlanFeature)
class PlanFeatureAdmin(admin.ModelAdmin):
    list_display = ('plan', 'feature', 'is_enabled', 'usage_limit')
    search_fields = ('plan__plan_code', 'feature__feature_key')
    list_filter = ('is_enabled',)


@admin.register(TenantSubscription)
class TenantSubscriptionAdmin(admin.ModelAdmin):
    list_display = ('tenant', 'plan', 'billing_cycle', 'status', 'start_date', 'end_date', 'auto_renew')
    search_fields = ('tenant__pharmacy_name', 'plan__plan_code')
    list_filter = ('billing_cycle', 'status', 'auto_renew')


@admin.register(SubscriptionInvoice)
class SubscriptionInvoiceAdmin(admin.ModelAdmin):
    list_display = (
        'invoice_number',
        'tenant',
        'subscription',
        'amount',
        'payment_gateway',
        'payment_status',
        'paid_at',
    )
    search_fields = ('invoice_number', 'transaction_ref', 'tenant__pharmacy_name')
    list_filter = ('payment_gateway', 'payment_status')
