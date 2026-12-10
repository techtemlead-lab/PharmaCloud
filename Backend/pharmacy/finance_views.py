from calendar import monthrange
from collections import defaultdict
from datetime import date, datetime, timedelta
from decimal import Decimal
import uuid

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from core.permissions import IsTenantStaff
from core.views import TenantScopedAPIView, parse_uuid
from patients.models import Patient
from subscriptions.models import SubscriptionInvoice, SubscriptionPlan, TenantSubscription
from tenants.models import AuditLog, Branch, Tenant

from .models import (
    CashierShiftClose,
    OperatingExpense,
    PatientDuePayment,
    SaleItem,
    SalesOrder,
    SalesReturn,
    SalesReturnItem,
    StockAdjustment,
    SupplierInvoice,
    SupplierPayment,
)
from .serializers import (
    CashierShiftCloseSerializer,
    OperatingExpenseSerializer,
    PatientDuePaymentSerializer,
    SupplierInvoiceSerializer,
    SupplierPaymentSerializer,
)

TWO_PLACES = Decimal('0.01')


class IsFinanceStaff(IsTenantStaff):
    """Allows SaaS SuperAdmins and Pharmacy Staff (Owners/Managers/Pharmacists/Cashiers), excluding Doctors."""

    message = 'Finance & accounting access is restricted to SaaS Admins, Pharmacy Owners, and Dispensary Staff.'

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        user = getattr(request, 'user', None)
        if getattr(user, 'actor_type', None) == 'SUPER_ADMIN':
            return True
        if getattr(user, 'user_type', None) == 'DOCTOR':
            return False
        return True


def _q2(value) -> Decimal:
    return Decimal(str(value or '0.00')).quantize(TWO_PLACES)


def _parse_iso_date(raw: str | None) -> date | None:
    if not raw:
        return None
    try:
        return datetime.strptime(raw.strip()[:10], '%Y-%m-%d').date()
    except (ValueError, TypeError):
        return None


def _resolve_period_range(
    period: str | None,
    start_str: str | None = None,
    end_str: str | None = None,
    today: date | None = None,
) -> tuple[str, date, date]:
    ref_today = today or timezone.localdate()
    norm = (period or 'month').strip().lower()
    if norm in ('day', 'today'):
        return 'day', ref_today, ref_today
    if norm == 'week':
        start = ref_today - timedelta(days=ref_today.weekday())
        return 'week', start, ref_today
    if norm == 'year':
        start = ref_today.replace(month=1, day=1)
        return 'year', start, ref_today
    if norm == 'custom':
        s_date = _parse_iso_date(start_str)
        e_date = _parse_iso_date(end_str) or ref_today
        if s_date is None:
            s_date = ref_today.replace(day=1)
        if s_date > e_date:
            s_date, e_date = e_date, s_date
        return 'custom', s_date, e_date
    # Default: month
    return 'month', ref_today.replace(day=1), ref_today


def _resolve_scope(request) -> tuple[uuid.UUID | None, uuid.UUID | None, Tenant | None]:
    """Resolve optional tenant_id (None = all tenants for SUPER_ADMIN) and optional branch_id."""
    user = request.user
    branch_id = parse_uuid(request.GET.get('branch'))
    if getattr(user, 'actor_type', None) == 'SUPER_ADMIN':
        tenant_param = request.GET.get('tenant')
        tenant_id = parse_uuid(tenant_param)
        tenant_obj = Tenant.objects.filter(id=tenant_id).first() if tenant_id else None
        return tenant_id, branch_id, tenant_obj

    tenant_id = getattr(user, 'tenant_id', None)
    if not tenant_id:
        raise PermissionDenied('Authenticated staff account does not belong to a pharmacy tenant.')
    tenant_obj = Tenant.objects.filter(id=tenant_id).first()
    return tenant_id, branch_id, tenant_obj


def _compute_window_metrics(
    *,
    start_date: date,
    end_date: date,
    tenant_id: uuid.UUID | None,
    branch_id: uuid.UUID | None,
    include_saas: bool,
) -> dict:
    """Compute core revenue, COGS, expenses, wastage, returns, and net profit/loss for a date window."""
    order_filters = Q(
        created_at__date__gte=start_date,
        created_at__date__lte=end_date,
    ) & ~Q(payment_status__in=[SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED])
    if tenant_id:
        order_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        order_filters &= Q(branch_id=branch_id)

    valid_orders = SalesOrder.objects.filter(order_filters)
    agg = valid_orders.aggregate(
        gross_sales=Sum('subtotal'),
        discounts=Sum('discount_amount'),
        tax=Sum('tax_amount'),
        net_sales=Sum('net_total'),
    )
    gross_sales = _q2(agg['gross_sales'])
    discounts_given = _q2(agg['discounts'])
    tax_collected = _q2(agg['tax'])
    net_sales = _q2(agg['net_sales'])
    orders_count = valid_orders.count()

    # Returns in period
    ret_filters = Q(created_at__date__gte=start_date, created_at__date__lte=end_date)
    if tenant_id:
        ret_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        ret_filters &= Q(branch_id=branch_id)
    returns_total = _q2(SalesReturn.objects.filter(ret_filters).aggregate(total=Sum('total_refund'))['total'])

    # COGS = sold item qty * purchase_price minus restocked return item qty * purchase_price
    item_filters = Q(
        sale_order__created_at__date__gte=start_date,
        sale_order__created_at__date__lte=end_date,
    ) & ~Q(
        sale_order__payment_status__in=[SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED]
    )
    if tenant_id:
        item_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        item_filters &= Q(sale_order__branch_id=branch_id)

    raw_cogs = Decimal('0.00')
    for row in SaleItem.objects.filter(item_filters).select_related('batch').only(
        'quantity', 'batch__purchase_price'
    ):
        raw_cogs += Decimal(row.quantity) * row.batch.purchase_price

    ret_item_filters = Q(
        restocked=True,
        sales_return__created_at__date__gte=start_date,
        sales_return__created_at__date__lte=end_date,
    )
    if tenant_id:
        ret_item_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        ret_item_filters &= Q(sales_return__branch_id=branch_id)

    restocked_cogs = Decimal('0.00')
    for row in SalesReturnItem.objects.filter(ret_item_filters).select_related('batch').only(
        'quantity', 'batch__purchase_price'
    ):
        restocked_cogs += Decimal(row.quantity) * row.batch.purchase_price

    cogs = max(Decimal('0.00'), _q2(raw_cogs - restocked_cogs))

    # Operating expenses
    exp_filters = Q(expense_date__gte=start_date, expense_date__lte=end_date)
    if tenant_id:
        exp_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        exp_filters &= Q(branch_id=branch_id)
    operating_expenses = _q2(
        OperatingExpense.objects.filter(exp_filters).aggregate(total=Sum('amount'))['total']
    )

    # Stock loss / wastage
    adj_filters = Q(
        created_at__date__gte=start_date,
        created_at__date__lte=end_date,
        adjustment_type__in=[
            StockAdjustment.AdjustmentType.DAMAGED,
            StockAdjustment.AdjustmentType.EXPIRED,
            StockAdjustment.AdjustmentType.LOST,
            StockAdjustment.AdjustmentType.RECOUNT_OUT,
        ],
    )
    if tenant_id:
        adj_filters &= Q(tenant_id=tenant_id)
    if branch_id:
        adj_filters &= Q(branch_id=branch_id)
    wastage_loss = _q2(
        StockAdjustment.objects.filter(adj_filters).aggregate(total=Sum('total_loss_value'))['total']
    )

    # SaaS Subscription Revenue (platform level or per-tenant subscription spend)
    saas_revenue = Decimal('0.00')
    if include_saas:
        sub_q = Q(payment_status=SubscriptionInvoice.PaymentStatus.PAID) & (
            Q(paid_at__date__gte=start_date, paid_at__date__lte=end_date)
            | Q(paid_at__isnull=True, created_at__date__gte=start_date, created_at__date__lte=end_date)
        )
        if tenant_id:
            sub_q &= Q(tenant_id=tenant_id)
        saas_revenue = _q2(
            SubscriptionInvoice.objects.filter(sub_q).aggregate(total=Sum('amount'))['total']
        )

    net_revenue = _q2(net_sales - returns_total)
    gross_profit = _q2(net_revenue - cogs)
    net_profit = _q2(gross_profit - operating_expenses - wastage_loss)
    gross_margin_pct = round(float((gross_profit / net_revenue) * 100), 1) if net_revenue > 0 else 0.0
    net_margin_pct = round(float((net_profit / net_revenue) * 100), 1) if net_revenue > 0 else 0.0
    avg_order_value = _q2(net_sales / orders_count) if orders_count > 0 else Decimal('0.00')

    return {
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat(),
        'gross_sales': str(gross_sales),
        'discounts_given': str(discounts_given),
        'tax_collected': str(tax_collected),
        'net_sales': str(net_sales),
        'sales_returns_total': str(returns_total),
        'net_revenue': str(net_revenue),
        'cogs': str(cogs),
        'gross_profit': str(gross_profit),
        'gross_margin_pct': gross_margin_pct,
        'operating_expenses': str(operating_expenses),
        'wastage_loss': str(wastage_loss),
        'total_loss_and_expenses': str(_q2(operating_expenses + wastage_loss + returns_total)),
        'net_profit': str(net_profit),
        'net_margin_pct': net_margin_pct,
        'is_profitable': net_profit >= Decimal('0.00'),
        'orders_count': orders_count,
        'avg_order_value': str(avg_order_value),
        'saas_subscription_revenue': str(saas_revenue),
    }


def _compute_open_patient_dues(tenant_id: uuid.UUID | None, branch_id: uuid.UUID | None) -> Decimal:
    qs = SalesOrder.objects.filter(
        patient__isnull=False,
        payment_status__in=[SalesOrder.PaymentStatus.PARTIAL, SalesOrder.PaymentStatus.PENDING],
    ).exclude(payment_status=SalesOrder.PaymentStatus.PENDING, invoice_no__istartswith='WEB-')
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)
    if branch_id:
        qs = qs.filter(branch_id=branch_id)
    total = Decimal('0.00')
    for order in qs:
        total += order.due_amount
    return _q2(total)


def _compute_open_supplier_dues(tenant_id: uuid.UUID | None, branch_id: uuid.UUID | None) -> Decimal:
    qs = SupplierInvoice.objects.exclude(status=SupplierInvoice.Status.PAID)
    if tenant_id:
        qs = qs.filter(tenant_id=tenant_id)
    if branch_id:
        qs = qs.filter(branch_id=branch_id)
    total = Decimal('0.00')
    for inv in qs:
        total += inv.due_amount
    return _q2(total)


def _sub_inv_date(inv: SubscriptionInvoice) -> date:
    dt = inv.paid_at or inv.created_at
    if dt is None:
        return timezone.localdate()
    return timezone.localtime(dt).date()


def _sub_inv_datetime(inv: SubscriptionInvoice) -> datetime:
    return inv.paid_at or inv.created_at or timezone.now()


def _compute_saas_window_metrics(
    start_date: date,
    end_date: date,
    all_invoices: list[SubscriptionInvoice] | None = None,
) -> dict:
    """Compute pure SaaS subscription revenue, refunds, pending, failed, and net subscription profit."""
    if all_invoices is None:
        all_invoices = list(
            SubscriptionInvoice.objects.select_related('tenant', 'subscription', 'subscription__plan').all()
        )

    paid_revenue = Decimal('0.00')
    refunded_loss = Decimal('0.00')
    pending_amount = Decimal('0.00')
    failed_amount = Decimal('0.00')
    paid_count = 0
    pending_count = 0
    refunded_count = 0

    for inv in all_invoices:
        inv_d = _sub_inv_date(inv)
        if not (start_date <= inv_d <= end_date):
            continue
        amt = Decimal(str(inv.amount or 0))
        if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
            paid_revenue += amt
            paid_count += 1
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.REFUNDED:
            refunded_loss += amt
            refunded_count += 1
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
            pending_amount += amt
            pending_count += 1
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.FAILED:
            failed_amount += amt

    new_subs_count = TenantSubscription.objects.filter(
        start_date__gte=start_date,
        start_date__lte=end_date,
    ).count()
    net_profit = _q2(paid_revenue - refunded_loss)

    return {
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat(),
        'paid_revenue': str(_q2(paid_revenue)),
        'refunded_loss': str(_q2(refunded_loss)),
        'pending_amount': str(_q2(pending_amount)),
        'failed_amount': str(_q2(failed_amount)),
        'net_profit': str(net_profit),
        'paid_invoices_count': paid_count,
        'pending_invoices_count': pending_count,
        'refunded_invoices_count': refunded_count,
        'new_subscriptions_count': new_subs_count,
    }


def _build_saas_analytics_payload(
    *,
    period_key: str,
    start_date: date,
    end_date: date,
    today: date,
) -> dict:
    """Build SaaS-owner-only subscription profit, MRR/ARR, plan revenue & subscriber billing analytics."""
    all_invoices = list(
        SubscriptionInvoice.objects.select_related('tenant', 'subscription', 'subscription__plan').all()
    )

    _, d_start, d_end = _resolve_period_range('day', today=today)
    _, w_start, w_end = _resolve_period_range('week', today=today)
    _, m_start, m_end = _resolve_period_range('month', today=today)
    _, y_start, y_end = _resolve_period_range('year', today=today)

    benchmarks = {
        'day': {'label': 'Today', **_compute_saas_window_metrics(d_start, d_end, all_invoices)},
        'week': {'label': 'This Week', **_compute_saas_window_metrics(w_start, w_end, all_invoices)},
        'month': {'label': 'This Month', **_compute_saas_window_metrics(m_start, m_end, all_invoices)},
        'year': {'label': 'This Year', **_compute_saas_window_metrics(y_start, y_end, all_invoices)},
    }

    period_base = _compute_saas_window_metrics(start_date, end_date, all_invoices)

    all_tenants = list(Tenant.objects.all().order_by('pharmacy_name'))
    active_subs_count = 0
    trial_subs_count = 0
    suspended_count = 0
    mrr_estimate = Decimal('0.00')
    tenant_current_sub: dict[str, TenantSubscription | None] = {}

    for t in all_tenants:
        if t.account_status in (Tenant.AccountStatus.SUSPENDED, Tenant.AccountStatus.CANCELLED):
            suspended_count += 1
        sub = TenantSubscription.get_current_for_tenant(t.id)
        tenant_current_sub[str(t.id)] = sub
        if sub is None:
            continue
        if sub.status == TenantSubscription.Status.ACTIVE:
            active_subs_count += 1
            if sub.billing_cycle == TenantSubscription.BillingCycle.YEARLY:
                mrr_estimate += Decimal(str(sub.plan.yearly_price or 0)) / Decimal('12')
            else:
                mrr_estimate += Decimal(str(sub.plan.monthly_price or 0))
        elif sub.status == TenantSubscription.Status.TRIAL:
            trial_subs_count += 1

    paid_dec = Decimal(period_base['paid_revenue'])
    pending_dec = Decimal(period_base['pending_amount'])
    denom = paid_dec + pending_dec
    collection_rate_pct = round(float((paid_dec / denom) * 100), 1) if denom > 0 else 100.0

    period_summary = {
        **period_base,
        'active_subscribers_count': active_subs_count,
        'trial_subscribers_count': trial_subs_count,
        'suspended_tenants_count': suspended_count,
        'total_tenants_count': len(all_tenants),
        'mrr_estimate': str(_q2(mrr_estimate)),
        'arr_estimate': str(_q2(mrr_estimate * Decimal('12'))),
        'collection_rate_pct': collection_rate_pct,
    }

    period_invoices = [inv for inv in all_invoices if start_date <= _sub_inv_date(inv) <= end_date]

    # Time series matching active filter granularity
    total_days = (end_date - start_date).days + 1
    use_monthly = period_key == 'year' or total_days > 62
    series = []

    if period_key == 'day' and start_date == end_date:
        slot_specs = [
            ('00:00–04:00', 0, 3),
            ('04:00–08:00', 4, 7),
            ('08:00–12:00', 8, 11),
            ('12:00–16:00', 12, 15),
            ('16:00–20:00', 16, 19),
            ('20:00–24:00', 20, 23),
        ]
        for label, h_start, h_end in slot_specs:
            s_paid = Decimal('0.00')
            s_pending = Decimal('0.00')
            s_ref = Decimal('0.00')
            s_cnt = 0
            for inv in period_invoices:
                local_dt = timezone.localtime(_sub_inv_datetime(inv))
                if h_start <= local_dt.hour <= h_end:
                    amt = Decimal(str(inv.amount or 0))
                    if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
                        s_paid += amt
                        s_cnt += 1
                    elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
                        s_pending += amt
                    elif inv.payment_status == SubscriptionInvoice.PaymentStatus.REFUNDED:
                        s_ref += amt
            series.append(
                {
                    'label': label,
                    'date': start_date.isoformat(),
                    'paid_revenue': float(_q2(s_paid)),
                    'pending_amount': float(_q2(s_pending)),
                    'refunded_loss': float(_q2(s_ref)),
                    'net_profit': float(_q2(s_paid - s_ref)),
                    'invoices_count': s_cnt,
                }
            )
    elif use_monthly:
        cur_y, cur_m = start_date.year, start_date.month
        while (cur_y, cur_m) <= (end_date.year, end_date.month):
            ym = f'{cur_y:04d}-{cur_m:02d}'
            label = date(cur_y, cur_m, 1).strftime('%b %Y')
            s_paid = Decimal('0.00')
            s_pending = Decimal('0.00')
            s_ref = Decimal('0.00')
            s_cnt = 0
            for inv in period_invoices:
                if _sub_inv_date(inv).strftime('%Y-%m') == ym:
                    amt = Decimal(str(inv.amount or 0))
                    if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
                        s_paid += amt
                        s_cnt += 1
                    elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
                        s_pending += amt
                    elif inv.payment_status == SubscriptionInvoice.PaymentStatus.REFUNDED:
                        s_ref += amt
            series.append(
                {
                    'label': label,
                    'date': f'{ym}-01',
                    'paid_revenue': float(_q2(s_paid)),
                    'pending_amount': float(_q2(s_pending)),
                    'refunded_loss': float(_q2(s_ref)),
                    'net_profit': float(_q2(s_paid - s_ref)),
                    'invoices_count': s_cnt,
                }
            )
            if cur_m == 12:
                cur_y += 1
                cur_m = 1
            else:
                cur_m += 1
    else:
        day_paid = defaultdict(Decimal)
        day_pending = defaultdict(Decimal)
        day_ref = defaultdict(Decimal)
        day_cnt = defaultdict(int)
        for inv in period_invoices:
            d_iso = _sub_inv_date(inv).isoformat()
            amt = Decimal(str(inv.amount or 0))
            if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
                day_paid[d_iso] += amt
                day_cnt[d_iso] += 1
            elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
                day_pending[d_iso] += amt
            elif inv.payment_status == SubscriptionInvoice.PaymentStatus.REFUNDED:
                day_ref[d_iso] += amt

        cursor_date = start_date
        while cursor_date <= end_date:
            d_iso = cursor_date.isoformat()
            p_val = day_paid[d_iso]
            r_val = day_ref[d_iso]
            series.append(
                {
                    'label': cursor_date.strftime('%a %d') if total_days <= 10 else cursor_date.strftime('%d %b'),
                    'date': d_iso,
                    'paid_revenue': float(_q2(p_val)),
                    'pending_amount': float(_q2(day_pending[d_iso])),
                    'refunded_loss': float(_q2(r_val)),
                    'net_profit': float(_q2(p_val - r_val)),
                    'invoices_count': day_cnt[d_iso],
                }
            )
            cursor_date += timedelta(days=1)

    # Revenue by Subscription Plan
    plans = list(SubscriptionPlan.objects.all().order_by('monthly_price'))
    plan_active_counts = defaultdict(int)
    for sub in tenant_current_sub.values():
        if sub is not None and sub.status in (
            TenantSubscription.Status.ACTIVE,
            TenantSubscription.Status.TRIAL,
        ):
            plan_active_counts[str(sub.plan_id)] += 1

    plan_agg: dict[str, dict] = {
        str(p.id): {
            'plan_id': str(p.id),
            'plan_name': p.plan_name,
            'plan_code': p.plan_code,
            'active_count': plan_active_counts[str(p.id)],
            'paid_revenue': Decimal('0.00'),
            'pending_amount': Decimal('0.00'),
            'invoices_count': 0,
        }
        for p in plans
    }
    for inv in period_invoices:
        plan = inv.subscription.plan if inv.subscription else None
        if not plan:
            continue
        p_key = str(plan.id)
        if p_key not in plan_agg:
            plan_agg[p_key] = {
                'plan_id': p_key,
                'plan_name': plan.plan_name,
                'plan_code': plan.plan_code,
                'active_count': plan_active_counts[p_key],
                'paid_revenue': Decimal('0.00'),
                'pending_amount': Decimal('0.00'),
                'invoices_count': 0,
            }
        amt = Decimal(str(inv.amount or 0))
        if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
            plan_agg[p_key]['paid_revenue'] += amt
            plan_agg[p_key]['invoices_count'] += 1
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
            plan_agg[p_key]['pending_amount'] += amt

    revenue_by_plan = [
        {
            'plan_id': row['plan_id'],
            'plan_name': row['plan_name'],
            'plan_code': row['plan_code'],
            'active_count': row['active_count'],
            'paid_revenue': float(_q2(row['paid_revenue'])),
            'pending_amount': float(_q2(row['pending_amount'])),
            'invoices_count': row['invoices_count'],
        }
        for row in sorted(
            plan_agg.values(),
            key=lambda r: (r['paid_revenue'], r['active_count']),
            reverse=True,
        )
    ]

    # Revenue by Payment Gateway
    gw_map = defaultdict(lambda: {'paid_revenue': Decimal('0.00'), 'count': 0})
    for inv in period_invoices:
        if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
            gw = inv.payment_gateway or 'MANUAL'
            gw_map[gw]['paid_revenue'] += Decimal(str(inv.amount or 0))
            gw_map[gw]['count'] += 1

    revenue_by_gateway = [
        {
            'gateway': gw,
            'paid_revenue': str(_q2(vals['paid_revenue'])),
            'count': vals['count'],
        }
        for gw, vals in sorted(gw_map.items(), key=lambda x: x[1]['paid_revenue'], reverse=True)
    ]

    # Subscriber Billing Contribution Breakdown
    sub_paid_map = defaultdict(Decimal)
    sub_pending_map = defaultdict(Decimal)
    sub_ref_map = defaultdict(Decimal)
    sub_cnt_map = defaultdict(int)
    for inv in period_invoices:
        t_key = str(inv.tenant_id)
        amt = Decimal(str(inv.amount or 0))
        if inv.payment_status == SubscriptionInvoice.PaymentStatus.PAID:
            sub_paid_map[t_key] += amt
            sub_cnt_map[t_key] += 1
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.PENDING:
            sub_pending_map[t_key] += amt
        elif inv.payment_status == SubscriptionInvoice.PaymentStatus.REFUNDED:
            sub_ref_map[t_key] += amt

    subscriber_breakdown = []
    for t in all_tenants:
        t_key = str(t.id)
        cur_sub = tenant_current_sub.get(t_key)
        p_rev = sub_paid_map[t_key]
        r_loss = sub_ref_map[t_key]
        subscriber_breakdown.append(
            {
                'tenant_id': t_key,
                'pharmacy_name': t.pharmacy_name,
                'slug_subdomain': t.slug_subdomain,
                'plan_name': cur_sub.plan.plan_name if cur_sub else 'No Plan',
                'billing_cycle': cur_sub.billing_cycle if cur_sub else 'MONTHLY',
                'subscription_status': cur_sub.status if cur_sub else 'INACTIVE',
                'paid_revenue': str(_q2(p_rev)),
                'pending_amount': str(_q2(sub_pending_map[t_key])),
                'refunded_loss': str(_q2(r_loss)),
                'net_profit': str(_q2(p_rev - r_loss)),
                'invoices_count': sub_cnt_map[t_key],
            }
        )
    subscriber_breakdown.sort(key=lambda r: Decimal(r['paid_revenue']), reverse=True)

    return {
        'period': period_key,
        'start_date': start_date.isoformat(),
        'end_date': end_date.isoformat(),
        'benchmarks': benchmarks,
        'period_summary': period_summary,
        'series': series,
        'revenue_by_plan': revenue_by_plan,
        'revenue_by_gateway': revenue_by_gateway,
        'subscriber_breakdown': subscriber_breakdown,
    }


class FinanceSummaryAPIView(TenantScopedAPIView):
    """Comprehensive P&L, Period Sales, Gross Margin, Tax Summary & Multi-Tenant Finance Analytics."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, branch_id, tenant_obj = _resolve_scope(request)
        is_super_admin = getattr(request.user, 'actor_type', None) == 'SUPER_ADMIN'
        today = timezone.localdate()

        period_key, start_date, end_date = _resolve_period_range(
            request.GET.get('period'),
            request.GET.get('start_date'),
            request.GET.get('end_date'),
            today=today,
        )

        cache_key = (
            f"finance_summary:{'sa' if is_super_admin else 'st'}:"
            f"{tenant_id or 'all'}:{branch_id or 'all'}:"
            f"{period_key}:{start_date.isoformat()}:{end_date.isoformat()}"
        )
        if not getattr(settings, 'RUNNING_TESTS', False):
            cached_payload = cache.get(cache_key)
            if cached_payload is not None:
                return Response(cached_payload, status=status.HTTP_200_OK)

        # 1. Always return Today / This Week / This Month / This Year quick benchmarks
        _, d_start, d_end = _resolve_period_range('day', today=today)
        _, w_start, w_end = _resolve_period_range('week', today=today)
        _, m_start, m_end = _resolve_period_range('month', today=today)
        _, y_start, y_end = _resolve_period_range('year', today=today)

        benchmarks = {
            'day': {
                'label': 'Today',
                **_compute_window_metrics(
                    start_date=d_start,
                    end_date=d_end,
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    include_saas=is_super_admin,
                ),
            },
            'week': {
                'label': 'This Week',
                **_compute_window_metrics(
                    start_date=w_start,
                    end_date=w_end,
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    include_saas=is_super_admin,
                ),
            },
            'month': {
                'label': 'This Month',
                **_compute_window_metrics(
                    start_date=m_start,
                    end_date=m_end,
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    include_saas=is_super_admin,
                ),
            },
            'year': {
                'label': 'This Year',
                **_compute_window_metrics(
                    start_date=y_start,
                    end_date=y_end,
                    tenant_id=tenant_id,
                    branch_id=branch_id,
                    include_saas=is_super_admin,
                ),
            },
        }

        # 2. Filtered Period P&L
        period_pnl = _compute_window_metrics(
            start_date=start_date,
            end_date=end_date,
            tenant_id=tenant_id,
            branch_id=branch_id,
            include_saas=is_super_admin,
        )
        period_pnl['supplier_payable_due'] = str(_compute_open_supplier_dues(tenant_id, branch_id))
        period_pnl['patient_baki_due'] = str(_compute_open_patient_dues(tenant_id, branch_id))

        # 3. Filtered Queries for Series, Margins, Tax & Expense Categories
        order_filters = Q(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
        ) & ~Q(payment_status__in=[SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED])
        exp_filters = Q(expense_date__gte=start_date, expense_date__lte=end_date)
        adj_filters = Q(
            created_at__date__gte=start_date,
            created_at__date__lte=end_date,
            adjustment_type__in=[
                StockAdjustment.AdjustmentType.DAMAGED,
                StockAdjustment.AdjustmentType.EXPIRED,
                StockAdjustment.AdjustmentType.LOST,
                StockAdjustment.AdjustmentType.RECOUNT_OUT,
            ],
        )
        ret_filters = Q(created_at__date__gte=start_date, created_at__date__lte=end_date)
        item_filters = Q(
            sale_order__created_at__date__gte=start_date,
            sale_order__created_at__date__lte=end_date,
        ) & ~Q(
            sale_order__payment_status__in=[SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED]
        )

        if tenant_id:
            order_filters &= Q(tenant_id=tenant_id)
            exp_filters &= Q(tenant_id=tenant_id)
            adj_filters &= Q(tenant_id=tenant_id)
            ret_filters &= Q(tenant_id=tenant_id)
            item_filters &= Q(tenant_id=tenant_id)
        if branch_id:
            order_filters &= Q(branch_id=branch_id)
            exp_filters &= Q(branch_id=branch_id)
            adj_filters &= Q(branch_id=branch_id)
            ret_filters &= Q(branch_id=branch_id)
            item_filters &= Q(sale_order__branch_id=branch_id)

        valid_orders = list(
            SalesOrder.objects.filter(order_filters).only(
                'id', 'tenant_id', 'subtotal', 'discount_amount', 'tax_amount', 'net_total', 'payment_method', 'created_at'
            )
        )
        sale_items = list(
            SaleItem.objects.filter(item_filters)
            .select_related('sale_order', 'batch', 'batch__medicine', 'batch__medicine__category')
        )
        expenses_list = list(
            OperatingExpense.objects.filter(exp_filters).only(
                'id', 'tenant_id', 'category', 'amount', 'expense_date'
            )
        )
        wastage_list = list(
            StockAdjustment.objects.filter(adj_filters).only(
                'id', 'tenant_id', 'total_loss_value', 'created_at'
            )
        )
        returns_list = list(
            SalesReturn.objects.filter(ret_filters).only(
                'id', 'tenant_id', 'total_refund', 'created_at'
            )
        )

        # Build Time Series
        total_days = (end_date - start_date).days + 1
        use_monthly_buckets = period_key == 'year' or total_days > 62

        series = []
        if period_key == 'day' and start_date == end_date:
            # 6 x 4-hour blocks for intraday visibility
            slot_specs = [
                ('00:00–04:00', 0, 3),
                ('04:00–08:00', 4, 7),
                ('08:00–12:00', 8, 11),
                ('12:00–16:00', 12, 15),
                ('16:00–20:00', 16, 19),
                ('20:00–24:00', 20, 23),
            ]
            for idx, (label, h_start, h_end) in enumerate(slot_specs):
                b_rev = Decimal('0.00')
                b_orders = 0
                for o in valid_orders:
                    local_dt = timezone.localtime(o.created_at)
                    if h_start <= local_dt.hour <= h_end:
                        b_rev += Decimal(str(o.net_total or 0))
                        b_orders += 1
                b_cogs = Decimal('0.00')
                for it in sale_items:
                    local_dt = timezone.localtime(it.sale_order.created_at)
                    if h_start <= local_dt.hour <= h_end:
                        b_cogs += Decimal(it.quantity) * it.batch.purchase_price
                b_ret = Decimal('0.00')
                for r in returns_list:
                    local_dt = timezone.localtime(r.created_at)
                    if h_start <= local_dt.hour <= h_end:
                        b_ret += Decimal(str(r.total_refund or 0))
                b_wastage = Decimal('0.00')
                for w in wastage_list:
                    local_dt = timezone.localtime(w.created_at)
                    if h_start <= local_dt.hour <= h_end:
                        b_wastage += Decimal(str(w.total_loss_value or 0))
                # Operating expenses are date-granular; attribute to midday/first active slot if single-day
                b_exp = (
                    sum((Decimal(str(e.amount or 0)) for e in expenses_list), Decimal('0.00'))
                    if idx == 2
                    else Decimal('0.00')
                )
                net_rev_slot = b_rev - b_ret
                net_p = net_rev_slot - b_cogs - b_exp - b_wastage
                series.append(
                    {
                        'label': label,
                        'date': start_date.isoformat(),
                        'revenue': float(_q2(net_rev_slot)),
                        'cogs': float(_q2(b_cogs)),
                        'expenses': float(_q2(b_exp)),
                        'wastage': float(_q2(b_wastage)),
                        'profit': float(_q2(net_p)) if net_p >= 0 else 0.0,
                        'loss': float(_q2(abs(net_p))) if net_p < 0 else 0.0,
                        'net_profit': float(_q2(net_p)),
                        'orders': b_orders,
                    }
                )
        elif use_monthly_buckets:
            cur_y, cur_m = start_date.year, start_date.month
            while (cur_y, cur_m) <= (end_date.year, end_date.month):
                key = f'{cur_y:04d}-{cur_m:02d}'
                label = date(cur_y, cur_m, 1).strftime('%b %Y')
                b_rev = sum(
                    (
                        Decimal(str(o.net_total or 0))
                        for o in valid_orders
                        if timezone.localtime(o.created_at).strftime('%Y-%m') == key
                    ),
                    Decimal('0.00'),
                )
                b_orders = sum(
                    1
                    for o in valid_orders
                    if timezone.localtime(o.created_at).strftime('%Y-%m') == key
                )
                b_cogs = sum(
                    (
                        Decimal(it.quantity) * it.batch.purchase_price
                        for it in sale_items
                        if timezone.localtime(it.sale_order.created_at).strftime('%Y-%m') == key
                    ),
                    Decimal('0.00'),
                )
                b_ret = sum(
                    (
                        Decimal(str(r.total_refund or 0))
                        for r in returns_list
                        if timezone.localtime(r.created_at).strftime('%Y-%m') == key
                    ),
                    Decimal('0.00'),
                )
                b_exp = sum(
                    (
                        Decimal(str(e.amount or 0))
                        for e in expenses_list
                        if e.expense_date.strftime('%Y-%m') == key
                    ),
                    Decimal('0.00'),
                )
                b_wastage = sum(
                    (
                        Decimal(str(w.total_loss_value or 0))
                        for w in wastage_list
                        if timezone.localtime(w.created_at).strftime('%Y-%m') == key
                    ),
                    Decimal('0.00'),
                )
                net_rev_m = b_rev - b_ret
                net_p = net_rev_m - b_cogs - b_exp - b_wastage
                series.append(
                    {
                        'label': label,
                        'date': f'{key}-01',
                        'revenue': float(_q2(net_rev_m)),
                        'cogs': float(_q2(b_cogs)),
                        'expenses': float(_q2(b_exp)),
                        'wastage': float(_q2(b_wastage)),
                        'profit': float(_q2(net_p)) if net_p >= 0 else 0.0,
                        'loss': float(_q2(abs(net_p))) if net_p < 0 else 0.0,
                        'net_profit': float(_q2(net_p)),
                        'orders': b_orders,
                    }
                )
                if cur_m == 12:
                    cur_y += 1
                    cur_m = 1
                else:
                    cur_m += 1
        else:
            # Daily buckets
            day_orders_rev = defaultdict(Decimal)
            day_orders_cnt = defaultdict(int)
            for o in valid_orders:
                d_iso = timezone.localtime(o.created_at).date().isoformat()
                day_orders_rev[d_iso] += Decimal(str(o.net_total or 0))
                day_orders_cnt[d_iso] += 1
            day_cogs = defaultdict(Decimal)
            for it in sale_items:
                d_iso = timezone.localtime(it.sale_order.created_at).date().isoformat()
                day_cogs[d_iso] += Decimal(it.quantity) * it.batch.purchase_price
            day_ret = defaultdict(Decimal)
            for r in returns_list:
                d_iso = timezone.localtime(r.created_at).date().isoformat()
                day_ret[d_iso] += Decimal(str(r.total_refund or 0))
            day_exp = defaultdict(Decimal)
            for e in expenses_list:
                day_exp[e.expense_date.isoformat()] += Decimal(str(e.amount or 0))
            day_waste = defaultdict(Decimal)
            for w in wastage_list:
                d_iso = timezone.localtime(w.created_at).date().isoformat()
                day_waste[d_iso] += Decimal(str(w.total_loss_value or 0))

            cursor_date = start_date
            while cursor_date <= end_date:
                d_iso = cursor_date.isoformat()
                net_rev_d = day_orders_rev[d_iso] - day_ret[d_iso]
                c_d = day_cogs[d_iso]
                e_d = day_exp[d_iso]
                w_d = day_waste[d_iso]
                net_p = net_rev_d - c_d - e_d - w_d
                series.append(
                    {
                        'label': cursor_date.strftime('%a %d') if total_days <= 10 else cursor_date.strftime('%d %b'),
                        'date': d_iso,
                        'revenue': float(_q2(net_rev_d)),
                        'cogs': float(_q2(c_d)),
                        'expenses': float(_q2(e_d)),
                        'wastage': float(_q2(w_d)),
                        'profit': float(_q2(net_p)) if net_p >= 0 else 0.0,
                        'loss': float(_q2(abs(net_p))) if net_p < 0 else 0.0,
                        'net_profit': float(_q2(net_p)),
                        'orders': day_orders_cnt[d_iso],
                    }
                )
                cursor_date += timedelta(days=1)

        # 4. Gross Margin by Medicine & Category
        med_agg = {}
        cat_agg = {}
        for it in sale_items:
            med = it.batch.medicine
            cat = med.category
            rev = Decimal(str(it.line_total or 0))
            cost = Decimal(it.quantity) * it.batch.purchase_price

            m_key = str(med.id)
            if m_key not in med_agg:
                med_agg[m_key] = {
                    'medicine_id': m_key,
                    'medicine_name': f'{med.brand_name} {med.strength}'.strip(),
                    'generic_name': med.generic_name,
                    'category_name': cat.name if cat else 'Uncategorized',
                    'units_sold': 0,
                    'revenue': Decimal('0.00'),
                    'cogs': Decimal('0.00'),
                }
            med_agg[m_key]['units_sold'] += int(it.quantity)
            med_agg[m_key]['revenue'] += rev
            med_agg[m_key]['cogs'] += cost

            c_key = str(cat.id) if cat else 'uncategorized'
            if c_key not in cat_agg:
                cat_agg[c_key] = {
                    'category_id': c_key,
                    'category_name': cat.name if cat else 'Uncategorized',
                    'units_sold': 0,
                    'revenue': Decimal('0.00'),
                    'cogs': Decimal('0.00'),
                }
            cat_agg[c_key]['units_sold'] += int(it.quantity)
            cat_agg[c_key]['revenue'] += rev
            cat_agg[c_key]['cogs'] += cost

        margin_by_medicine = []
        for entry in sorted(med_agg.values(), key=lambda x: x['revenue'], reverse=True)[:30]:
            rev_d = _q2(entry['revenue'])
            cost_d = _q2(entry['cogs'])
            prof_d = _q2(rev_d - cost_d)
            margin_by_medicine.append(
                {
                    'medicine_id': entry['medicine_id'],
                    'medicine_name': entry['medicine_name'],
                    'generic_name': entry['generic_name'],
                    'category_name': entry['category_name'],
                    'units_sold': entry['units_sold'],
                    'revenue': str(rev_d),
                    'cogs': str(cost_d),
                    'gross_profit': str(prof_d),
                    'margin_pct': round(float((prof_d / rev_d) * 100), 1) if rev_d > 0 else 0.0,
                }
            )

        margin_by_category = []
        for entry in sorted(cat_agg.values(), key=lambda x: x['revenue'], reverse=True):
            rev_d = _q2(entry['revenue'])
            cost_d = _q2(entry['cogs'])
            prof_d = _q2(rev_d - cost_d)
            margin_by_category.append(
                {
                    'category_id': entry['category_id'],
                    'category_name': entry['category_name'],
                    'units_sold': entry['units_sold'],
                    'revenue': str(rev_d),
                    'cogs': str(cost_d),
                    'gross_profit': str(prof_d),
                    'margin_pct': round(float((prof_d / rev_d) * 100), 1) if rev_d > 0 else 0.0,
                }
            )

        # 5. Tax / VAT & Payment Method Summary
        pm_map = defaultdict(lambda: {'total': Decimal('0.00'), 'tax': Decimal('0.00'), 'count': 0})
        for o in valid_orders:
            pm = o.payment_method or 'CASH'
            pm_map[pm]['total'] += Decimal(str(o.net_total or 0))
            pm_map[pm]['tax'] += Decimal(str(o.tax_amount or 0))
            pm_map[pm]['count'] += 1

        gross_taxable = _q2(Decimal(period_pnl['gross_sales']) - Decimal(period_pnl['discounts_given']))
        tax_amt = Decimal(period_pnl['tax_collected'])
        effective_tax_rate = round(float((tax_amt / gross_taxable) * 100), 2) if gross_taxable > 0 else 0.0
        tax_summary = {
            'orders_count': len(valid_orders),
            'gross_taxable_sales': str(gross_taxable),
            'total_discounts': period_pnl['discounts_given'],
            'total_tax_collected': period_pnl['tax_collected'],
            'effective_tax_rate_pct': effective_tax_rate,
            'net_sales_incl_tax': period_pnl['net_sales'],
            'by_payment_method': [
                {
                    'method': method,
                    'total': str(_q2(vals['total'])),
                    'tax': str(_q2(vals['tax'])),
                    'count': vals['count'],
                }
                for method, vals in sorted(pm_map.items(), key=lambda x: x[1]['total'], reverse=True)
            ],
        }

        # 6. Expense Breakdown by Category
        exp_cat_labels = dict(OperatingExpense.Category.choices)
        exp_cat_agg = defaultdict(lambda: {'total': Decimal('0.00'), 'count': 0})
        for e in expenses_list:
            exp_cat_agg[e.category]['total'] += Decimal(str(e.amount or 0))
            exp_cat_agg[e.category]['count'] += 1
        expense_by_category = [
            {
                'category': cat_key,
                'label': exp_cat_labels.get(cat_key, cat_key),
                'total': str(_q2(vals['total'])),
                'count': vals['count'],
            }
            for cat_key, vals in sorted(exp_cat_agg.items(), key=lambda x: x[1]['total'], reverse=True)
        ]

        # 7. Super Admin Multi-Tenant Leaderboard (for selected period)
        tenant_breakdown = []
        tenants_options = []
        if is_super_admin:
            all_tenants = list(Tenant.objects.all().order_by('pharmacy_name'))
            tenants_options = [
                {'id': str(t.id), 'pharmacy_name': t.pharmacy_name, 'slug_subdomain': t.slug_subdomain}
                for t in all_tenants
            ]
            if tenant_id is None:
                for t in all_tenants:
                    t_metrics = _compute_window_metrics(
                        start_date=start_date,
                        end_date=end_date,
                        tenant_id=t.id,
                        branch_id=None,
                        include_saas=True,
                    )
                    tenant_breakdown.append(
                        {
                            'tenant_id': str(t.id),
                            'pharmacy_name': t.pharmacy_name,
                            'slug_subdomain': t.slug_subdomain,
                            'sales': t_metrics['net_revenue'],
                            'cogs': t_metrics['cogs'],
                            'expenses': t_metrics['operating_expenses'],
                            'wastage': t_metrics['wastage_loss'],
                            'net_profit': t_metrics['net_profit'],
                            'is_profitable': t_metrics['is_profitable'],
                            'orders_count': t_metrics['orders_count'],
                            'saas_paid': t_metrics['saas_subscription_revenue'],
                        }
                    )
                tenant_breakdown.sort(key=lambda r: Decimal(r['sales']), reverse=True)

        branches_qs = Branch.objects.filter(is_active=True)
        if tenant_id:
            branches_qs = branches_qs.filter(tenant_id=tenant_id)
        branches_options = [
            {'id': str(b.id), 'branch_name': b.branch_name, 'branch_code': b.branch_code, 'tenant': str(b.tenant_id)}
            for b in branches_qs.order_by('branch_name')
        ]

        saas_analytics = (
            _build_saas_analytics_payload(
                period_key=period_key,
                start_date=start_date,
                end_date=end_date,
                today=today,
            )
            if is_super_admin
            else None
        )

        payload = {
            'scope': 'platform' if (is_super_admin and tenant_id is None) else 'tenant',
            'pharmacy_name': tenant_obj.pharmacy_name if tenant_obj else 'All Platform Pharmacies',
            'period': period_key,
            'start_date': start_date.isoformat(),
            'end_date': end_date.isoformat(),
            'selected_tenant_id': str(tenant_id) if tenant_id else None,
            'selected_branch_id': str(branch_id) if branch_id else None,
            'benchmarks': benchmarks,
            'period_pnl': period_pnl,
            'series': series,
            'margin_by_medicine': margin_by_medicine,
            'margin_by_category': margin_by_category,
            'tax_summary': tax_summary,
            'expense_by_category': expense_by_category,
            'tenant_breakdown': tenant_breakdown,
            'saas_analytics': saas_analytics,
            'tenants': tenants_options,
            'branches': branches_options,
        }
        if not getattr(settings, 'RUNNING_TESTS', False):
            cache.set(cache_key, payload, timeout=20)
        return Response(payload, status=status.HTTP_200_OK)


class OperatingExpenseListCreateAPIView(TenantScopedAPIView):
    """List, filter, and record pharmacy operating expenses (rent, salaries, utilities, misc)."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, branch_id, _ = _resolve_scope(request)
        qs = OperatingExpense.objects.select_related('tenant', 'branch', 'recorded_by')
        if tenant_id:
            qs = qs.filter(tenant_id=tenant_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        category = (request.GET.get('category') or '').strip().upper()
        if category and category != 'ALL':
            qs = qs.filter(category=category)

        period_param = request.GET.get('period')
        s_date = _parse_iso_date(request.GET.get('start_date'))
        e_date = _parse_iso_date(request.GET.get('end_date'))
        if period_param or s_date or e_date:
            _, p_start, p_end = _resolve_period_range(
                period_param or 'custom',
                request.GET.get('start_date'),
                request.GET.get('end_date'),
            )
            qs = qs.filter(expense_date__gte=p_start, expense_date__lte=p_end)

        records = list(qs.order_by('-expense_date', '-created_at'))
        total_amount = _q2(sum((Decimal(str(r.amount or 0)) for r in records), Decimal('0.00')))
        cat_labels = dict(OperatingExpense.Category.choices)
        cat_totals = defaultdict(Decimal)
        for r in records:
            cat_totals[r.category] += Decimal(str(r.amount or 0))

        return Response(
            {
                'count': len(records),
                'total_amount': str(total_amount),
                'by_category': [
                    {
                        'category': c,
                        'label': cat_labels.get(c, c),
                        'total': str(_q2(v)),
                    }
                    for c, v in sorted(cat_totals.items(), key=lambda x: x[1], reverse=True)
                ],
                'results': OperatingExpenseSerializer(records, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if not data.get('recorded_by') and getattr(request.user, 'actor_type', None) == 'STAFF':
            data['recorded_by'] = str(request.user.id)
        serializer = OperatingExpenseSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        expense = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'OperatingExpense',
            entity_id=expense.id,
            change_details={'title': expense.title, 'amount': str(expense.amount), 'category': expense.category},
            tenant_id=expense.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class OperatingExpenseDetailAPIView(TenantScopedAPIView):
    """Update or delete an OperatingExpense entry."""

    permission_classes = [IsFinanceStaff]

    def patch(self, request, pk):
        obj = self.get_tenant_object(OperatingExpense, pk, request)
        serializer = OperatingExpenseSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        expense = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'OperatingExpense',
            entity_id=expense.id,
            tenant_id=expense.tenant_id,
        )
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(OperatingExpense, pk, request)
        tenant_id = obj.tenant_id
        obj_id = obj.id
        obj.delete()
        self.log_audit(
            request,
            AuditLog.ActionType.DELETE,
            'OperatingExpense',
            entity_id=obj_id,
            tenant_id=tenant_id,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class SupplierInvoiceListCreateAPIView(TenantScopedAPIView):
    """List supplier payable invoices with aging report summary, or create a new supplier payable."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, branch_id, _ = _resolve_scope(request)
        qs = SupplierInvoice.objects.select_related('tenant', 'branch', 'supplier').prefetch_related('payments')
        if tenant_id:
            qs = qs.filter(tenant_id=tenant_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        supplier_id = parse_uuid(request.GET.get('supplier'))
        if supplier_id:
            qs = qs.filter(supplier_id=supplier_id)

        status_filter = (request.GET.get('status') or '').strip().upper()
        if status_filter and status_filter != 'ALL':
            qs = qs.filter(status=status_filter)

        invoices = list(qs.order_by('due_date', '-created_at'))
        today = timezone.localdate()

        b_0_30 = Decimal('0.00')
        b_31_60 = Decimal('0.00')
        b_61_90 = Decimal('0.00')
        b_90_plus = Decimal('0.00')
        total_invoiced = Decimal('0.00')
        total_paid = Decimal('0.00')
        sup_map = {}

        for inv in invoices:
            total_invoiced += Decimal(str(inv.total_amount or 0))
            total_paid += Decimal(str(inv.paid_amount or 0))
            due = inv.due_amount
            if due > Decimal('0.00'):
                overdue_days = max(0, (today - inv.due_date).days)
                if overdue_days <= 30:
                    b_0_30 += due
                elif overdue_days <= 60:
                    b_31_60 += due
                elif overdue_days <= 90:
                    b_61_90 += due
                else:
                    b_90_plus += due

            s_key = str(inv.supplier_id)
            if s_key not in sup_map:
                sup_map[s_key] = {
                    'supplier_id': s_key,
                    'company_name': inv.supplier.company_name,
                    'phone': inv.supplier.phone,
                    'invoice_count': 0,
                    'total_invoiced': Decimal('0.00'),
                    'total_paid': Decimal('0.00'),
                    'total_due': Decimal('0.00'),
                }
            sup_map[s_key]['invoice_count'] += 1
            sup_map[s_key]['total_invoiced'] += Decimal(str(inv.total_amount or 0))
            sup_map[s_key]['total_paid'] += Decimal(str(inv.paid_amount or 0))
            sup_map[s_key]['total_due'] += due

        total_payable = _q2(b_0_30 + b_31_60 + b_61_90 + b_90_plus)
        supplier_summary = [
            {
                'supplier_id': row['supplier_id'],
                'company_name': row['company_name'],
                'phone': row['phone'],
                'invoice_count': row['invoice_count'],
                'total_invoiced': str(_q2(row['total_invoiced'])),
                'total_paid': str(_q2(row['total_paid'])),
                'total_due': str(_q2(row['total_due'])),
            }
            for row in sorted(sup_map.values(), key=lambda x: x['total_due'], reverse=True)
        ]

        return Response(
            {
                'count': len(invoices),
                'aging_summary': {
                    'current_0_30': str(_q2(b_0_30)),
                    'days_31_60': str(_q2(b_31_60)),
                    'days_61_90': str(_q2(b_61_90)),
                    'days_90_plus': str(_q2(b_90_plus)),
                    'total_payable': str(total_payable),
                    'total_invoiced': str(_q2(total_invoiced)),
                    'total_paid': str(_q2(total_paid)),
                },
                'supplier_summary': supplier_summary,
                'results': SupplierInvoiceSerializer(invoices, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if not data.get('created_by') and getattr(request.user, 'actor_type', None) == 'STAFF':
            data['created_by'] = str(request.user.id)
        serializer = SupplierInvoiceSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            invoice = serializer.save()
            if invoice.paid_amount > Decimal('0.00'):
                SupplierPayment.objects.create(
                    tenant=invoice.tenant,
                    supplier=invoice.supplier,
                    supplier_invoice=invoice,
                    amount=invoice.paid_amount,
                    payment_method=SupplierPayment.PaymentMethod.BANK_TRANSFER,
                    payment_date=invoice.invoice_date,
                    notes='Initial down-payment recorded at invoice entry',
                    paid_by=invoice.created_by,
                )
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'SupplierInvoice',
            entity_id=invoice.id,
            change_details={'invoice_no': invoice.invoice_no, 'total_amount': str(invoice.total_amount)},
            tenant_id=invoice.tenant_id,
        )
        return Response(SupplierInvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)


class SupplierInvoiceDetailAPIView(TenantScopedAPIView):
    """Retrieve, update, or delete a SupplierInvoice."""

    permission_classes = [IsFinanceStaff]

    def get(self, request, pk):
        obj = self.get_tenant_object(SupplierInvoice, pk, request, select_related=('supplier', 'branch'))
        return Response(SupplierInvoiceSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(SupplierInvoice, pk, request)
        serializer = SupplierInvoiceSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        inv = serializer.save()
        return Response(SupplierInvoiceSerializer(inv).data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(SupplierInvoice, pk, request)
        if obj.paid_amount > Decimal('0.00'):
            raise ValidationError('Cannot delete a supplier invoice that already has recorded payments.')
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SupplierPaymentListCreateAPIView(TenantScopedAPIView):
    """List supplier disbursements or record a partial/full payment against a SupplierInvoice."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, _, _ = _resolve_scope(request)
        qs = SupplierPayment.objects.select_related('supplier', 'supplier_invoice', 'paid_by')
        if tenant_id:
            qs = qs.filter(tenant_id=tenant_id)
        invoice_id = parse_uuid(request.GET.get('supplier_invoice'))
        if invoice_id:
            qs = qs.filter(supplier_invoice_id=invoice_id)
        return Response(SupplierPaymentSerializer(qs[:50], many=True).data)

    def post(self, request):
        invoice_id = parse_uuid(request.data.get('supplier_invoice'))
        if not invoice_id:
            raise ValidationError({'supplier_invoice': 'A valid supplier_invoice UUID is required.'})

        try:
            pay_amount = _q2(request.data.get('amount'))
        except Exception:
            raise ValidationError({'amount': 'Enter a valid numeric payment amount.'})
        if pay_amount <= Decimal('0.00'):
            raise ValidationError({'amount': 'Payment amount must be greater than zero.'})

        payment_method = (request.data.get('payment_method') or SupplierPayment.PaymentMethod.BANK_TRANSFER).upper()
        payment_date = _parse_iso_date(request.data.get('payment_date')) or timezone.localdate()
        reference_no = str(request.data.get('reference_no') or '')[:100]
        notes = str(request.data.get('notes') or '')

        with transaction.atomic():
            # Lock without nullable outer joins for PostgreSQL compatibility
            invoice = SupplierInvoice.objects.select_for_update(of=('self',)).filter(pk=invoice_id).first()
            if invoice is None:
                raise ValidationError({'supplier_invoice': 'Supplier invoice not found.'})

            if getattr(request.user, 'actor_type', None) != 'SUPER_ADMIN' and invoice.tenant_id != request.user.tenant_id:
                raise PermissionDenied('You cannot record payments for another pharmacy tenant.')

            remaining_due = invoice.due_amount
            if pay_amount > remaining_due:
                raise ValidationError(
                    {'amount': f'Payment ({pay_amount}) exceeds remaining payable balance ({remaining_due}).'}
                )

            paid_by = request.user if getattr(request.user, 'actor_type', None) == 'STAFF' else None
            payment = SupplierPayment.objects.create(
                tenant=invoice.tenant,
                supplier=invoice.supplier,
                supplier_invoice=invoice,
                amount=pay_amount,
                payment_method=payment_method,
                payment_date=payment_date,
                reference_no=reference_no,
                notes=notes,
                paid_by=paid_by,
            )

            invoice.paid_amount = _q2(Decimal(str(invoice.paid_amount or 0)) + pay_amount)
            if invoice.paid_amount >= Decimal(str(invoice.total_amount)):
                invoice.status = SupplierInvoice.Status.PAID
            else:
                invoice.status = SupplierInvoice.Status.PARTIAL
            invoice.save(update_fields=['paid_amount', 'status'])

        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'SupplierPayment',
            entity_id=payment.id,
            change_details={
                'invoice_no': invoice.invoice_no,
                'paid_amount': str(pay_amount),
                'new_status': invoice.status,
            },
            tenant_id=invoice.tenant_id,
        )
        return Response(
            {
                'payment': SupplierPaymentSerializer(payment).data,
                'invoice': SupplierInvoiceSerializer(invoice).data,
            },
            status=status.HTTP_201_CREATED,
        )


class PatientDueLedgerAPIView(TenantScopedAPIView):
    """Patient Baki / Credit Account Ledger showing outstanding dues, partial invoices, and payment history."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, branch_id, _ = _resolve_scope(request)
        orders_qs = (
            SalesOrder.objects.select_related('patient', 'branch')
            .filter(
                patient__isnull=False,
                payment_status__in=[SalesOrder.PaymentStatus.PARTIAL, SalesOrder.PaymentStatus.PENDING],
            )
            .exclude(payment_status=SalesOrder.PaymentStatus.PENDING, invoice_no__istartswith='WEB-')
            .order_by('-created_at')
        )
        if tenant_id:
            orders_qs = orders_qs.filter(tenant_id=tenant_id)
        if branch_id:
            orders_qs = orders_qs.filter(branch_id=branch_id)

        patient_id = parse_uuid(request.GET.get('patient'))
        if patient_id:
            orders_qs = orders_qs.filter(patient_id=patient_id)

        open_invoices = []
        patient_map = {}
        total_due = Decimal('0.00')

        for order in orders_qs:
            due = order.due_amount
            if due <= Decimal('0.00'):
                continue
            paid = order.effective_paid_amount
            total_due += due
            p = order.patient
            p_key = str(p.id)
            if p_key not in patient_map:
                patient_map[p_key] = {
                    'patient_id': p_key,
                    'full_name': p.full_name,
                    'phone': p.phone,
                    'open_invoices_count': 0,
                    'total_billed': Decimal('0.00'),
                    'total_paid': Decimal('0.00'),
                    'total_due': Decimal('0.00'),
                    'oldest_due_date': order.created_at.isoformat(),
                }
            patient_map[p_key]['open_invoices_count'] += 1
            patient_map[p_key]['total_billed'] += Decimal(str(order.net_total or 0))
            patient_map[p_key]['total_paid'] += paid
            patient_map[p_key]['total_due'] += due
            patient_map[p_key]['oldest_due_date'] = order.created_at.isoformat()

            open_invoices.append(
                {
                    'sale_order_id': str(order.id),
                    'invoice_no': order.invoice_no,
                    'patient_id': p_key,
                    'patient_name': p.full_name,
                    'patient_phone': p.phone,
                    'branch_name': order.branch.branch_name if order.branch else '',
                    'net_total': str(_q2(order.net_total)),
                    'paid_amount': str(_q2(paid)),
                    'due_amount': str(_q2(due)),
                    'payment_status': order.payment_status,
                    'created_at': order.created_at.isoformat(),
                }
            )

        patients_summary = [
            {
                'patient_id': row['patient_id'],
                'full_name': row['full_name'],
                'phone': row['phone'],
                'open_invoices_count': row['open_invoices_count'],
                'total_billed': str(_q2(row['total_billed'])),
                'total_paid': str(_q2(row['total_paid'])),
                'total_due': str(_q2(row['total_due'])),
                'oldest_due_date': row['oldest_due_date'],
            }
            for row in sorted(patient_map.values(), key=lambda x: x['total_due'], reverse=True)
        ]

        payments_qs = PatientDuePayment.objects.select_related('patient', 'sale_order', 'received_by')
        if tenant_id:
            payments_qs = payments_qs.filter(tenant_id=tenant_id)
        if branch_id:
            payments_qs = payments_qs.filter(branch_id=branch_id)
        if patient_id:
            payments_qs = payments_qs.filter(patient_id=patient_id)

        return Response(
            {
                'total_due': str(_q2(total_due)),
                'patients_with_due_count': len(patients_summary),
                'open_invoices_count': len(open_invoices),
                'patients': patients_summary,
                'open_invoices': open_invoices,
                'recent_payments': PatientDuePaymentSerializer(payments_qs[:30], many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class PatientDueSettleAPIView(TenantScopedAPIView):
    """Settle partial or full Patient Baki credit balance against a SalesOrder."""

    permission_classes = [IsFinanceStaff]

    def post(self, request):
        sale_order_id = parse_uuid(request.data.get('sale_order'))
        if not sale_order_id:
            raise ValidationError({'sale_order': 'A valid sale_order UUID is required.'})

        try:
            settle_amount = _q2(request.data.get('amount'))
        except Exception:
            raise ValidationError({'amount': 'Enter a valid numeric settlement amount.'})
        if settle_amount <= Decimal('0.00'):
            raise ValidationError({'amount': 'Settlement amount must be greater than zero.'})

        payment_method = (request.data.get('payment_method') or SalesOrder.PaymentMethod.CASH).upper()
        payment_date = _parse_iso_date(request.data.get('payment_date')) or timezone.localdate()
        reference_no = str(request.data.get('reference_no') or '')[:100]
        notes = str(request.data.get('notes') or '')

        with transaction.atomic():
            order = SalesOrder.objects.select_for_update(of=('self',)).filter(pk=sale_order_id).first()
            if order is None:
                raise ValidationError({'sale_order': 'Sales invoice not found.'})

            if getattr(request.user, 'actor_type', None) != 'SUPER_ADMIN' and order.tenant_id != request.user.tenant_id:
                raise PermissionDenied('You cannot settle dues for another pharmacy tenant.')

            if order.patient_id is None:
                raise ValidationError({'sale_order': 'Only invoices linked to a customer/patient can use the Baki ledger.'})

            if order.payment_status in (SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED):
                raise ValidationError({'sale_order': 'Cancelled or refunded invoices cannot be settled.'})

            current_due = order.due_amount
            if current_due <= Decimal('0.00'):
                raise ValidationError({'sale_order': 'This invoice has no remaining due balance.'})
            if settle_amount > current_due:
                raise ValidationError(
                    {'amount': f'Settlement amount ({settle_amount}) exceeds remaining Baki due ({current_due}).'}
                )

            received_by = request.user if getattr(request.user, 'actor_type', None) == 'STAFF' else None
            due_payment = PatientDuePayment.objects.create(
                tenant=order.tenant,
                branch=order.branch,
                patient_id=order.patient_id,
                sale_order=order,
                amount=settle_amount,
                payment_method=payment_method,
                payment_date=payment_date,
                reference_no=reference_no,
                notes=notes,
                received_by=received_by,
            )

            new_paid = _q2(order.effective_paid_amount + settle_amount)
            order.paid_amount = min(new_paid, _q2(order.net_total))
            if order.paid_amount >= _q2(order.net_total):
                order.payment_status = SalesOrder.PaymentStatus.PAID
            else:
                order.payment_status = SalesOrder.PaymentStatus.PARTIAL
            order.save(update_fields=['paid_amount', 'payment_status'])

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'SalesOrder',
            entity_id=order.id,
            change_details={
                'baki_settled': str(settle_amount),
                'new_paid_amount': str(order.paid_amount),
                'payment_status': order.payment_status,
            },
            tenant_id=order.tenant_id,
        )
        return Response(
            {
                'payment': PatientDuePaymentSerializer(due_payment).data,
                'sale_order_id': str(order.id),
                'invoice_no': order.invoice_no,
                'paid_amount': str(order.paid_amount),
                'due_amount': str(order.due_amount),
                'payment_status': order.payment_status,
            },
            status=status.HTTP_201_CREATED,
        )


def _compute_shift_drawer_snapshot(
    *,
    tenant_id: uuid.UUID,
    branch_id: uuid.UUID,
    shift_date: date,
) -> dict:
    """Compute live cash drawer inflows/outflows for a branch on shift_date."""
    orders_qs = (
        SalesOrder.objects.filter(
            tenant_id=tenant_id,
            branch_id=branch_id,
            created_at__date=shift_date,
        )
        .exclude(payment_status__in=[SalesOrder.PaymentStatus.CANCELLED, SalesOrder.PaymentStatus.REFUNDED])
        .prefetch_related('due_payments')
    )

    cash_sales = Decimal('0.00')
    card_sales = Decimal('0.00')
    mobile_sales = Decimal('0.00')
    baki_due_total = Decimal('0.00')

    for o in orders_qs:
        settled_later = sum(
            (Decimal(str(dp.amount or 0)) for dp in o.due_payments.all()),
            Decimal('0.00'),
        )
        collected = max(Decimal('0.00'), o.effective_paid_amount - settled_later)
        baki_due_total += o.due_amount
        if o.payment_method == SalesOrder.PaymentMethod.MIXED and isinstance(o.payment_breakdown, dict):
            breakdown = o.payment_breakdown
            b_cash = Decimal(str(breakdown.get('CASH') or 0))
            b_card = Decimal(str(breakdown.get('CARD') or 0))
            b_mob = Decimal(str(breakdown.get('MOBILE_BANKING') or 0))
            b_sum = b_cash + b_card + b_mob
            if b_sum > 0 and collected < Decimal(str(o.net_total or 0)):
                ratio = collected / Decimal(str(o.net_total or 1))
                cash_sales += b_cash * ratio
                card_sales += b_card * ratio
                mobile_sales += b_mob * ratio
            else:
                cash_sales += b_cash
                card_sales += b_card
                mobile_sales += b_mob
        elif o.payment_method == SalesOrder.PaymentMethod.CASH:
            cash_sales += collected
        elif o.payment_method == SalesOrder.PaymentMethod.CARD:
            card_sales += collected
        elif o.payment_method in (SalesOrder.PaymentMethod.MOBILE_BANKING, SalesOrder.PaymentMethod.BANK_TRANSFER):
            mobile_sales += collected
        else:
            cash_sales += collected

    due_collections = list(
        PatientDuePayment.objects.filter(
            tenant_id=tenant_id,
            branch_id=branch_id,
            payment_date=shift_date,
        )
    )
    baki_collected_cash = _q2(
        sum(
            (Decimal(str(d.amount or 0)) for d in due_collections if d.payment_method == SalesOrder.PaymentMethod.CASH),
            Decimal('0.00'),
        )
    )
    card_sales += sum(
        (Decimal(str(d.amount or 0)) for d in due_collections if d.payment_method == SalesOrder.PaymentMethod.CARD),
        Decimal('0.00'),
    )
    mobile_sales += sum(
        (
            Decimal(str(d.amount or 0))
            for d in due_collections
            if d.payment_method in (SalesOrder.PaymentMethod.MOBILE_BANKING, SalesOrder.PaymentMethod.BANK_TRANSFER)
        ),
        Decimal('0.00'),
    )

    cash_refunds = _q2(
        SalesReturn.objects.filter(
            tenant_id=tenant_id,
            branch_id=branch_id,
            created_at__date=shift_date,
            refund_method=SalesReturn.RefundMethod.CASH,
        ).aggregate(total=Sum('total_refund'))['total']
    )

    cash_expenses = _q2(
        OperatingExpense.objects.filter(
            tenant_id=tenant_id,
            branch_id=branch_id,
            expense_date=shift_date,
            payment_method=OperatingExpense.PaymentMethod.CASH,
        ).aggregate(total=Sum('amount'))['total']
    )

    # Suggest last shift's actual_cash as today's opening_cash
    prev_shift = (
        CashierShiftClose.objects.filter(
            tenant_id=tenant_id,
            branch_id=branch_id,
            shift_date__lt=shift_date,
        )
        .order_by('-shift_date', '-closed_at')
        .first()
    )
    suggested_opening = _q2(prev_shift.actual_cash) if prev_shift else Decimal('0.00')

    return {
        'shift_date': shift_date.isoformat(),
        'orders_count': orders_qs.count(),
        'suggested_opening_cash': str(suggested_opening),
        'cash_sales_total': str(_q2(cash_sales)),
        'card_sales_total': str(_q2(card_sales)),
        'mobile_sales_total': str(_q2(mobile_sales)),
        'baki_due_total': str(_q2(baki_due_total)),
        'baki_collected_cash': str(baki_collected_cash),
        'cash_refunds_total': str(cash_refunds),
        'cash_expenses_total': str(cash_expenses),
    }


class CashierShiftCloseListCreateAPIView(TenantScopedAPIView):
    """Preview live cash drawer totals and close cashier shifts (Z-report reconciliation)."""

    permission_classes = [IsFinanceStaff]

    def get(self, request):
        tenant_id, branch_id, _ = _resolve_scope(request)
        qs = CashierShiftClose.objects.select_related('tenant', 'branch', 'cashier_user', 'closed_by')
        if tenant_id:
            qs = qs.filter(tenant_id=tenant_id)
        if branch_id:
            qs = qs.filter(branch_id=branch_id)

        preview = None
        if request.GET.get('preview') in ('1', 'true', 'yes'):
            target_date = _parse_iso_date(request.GET.get('shift_date')) or timezone.localdate()
            target_tenant_id = tenant_id
            target_branch_id = branch_id
            if target_branch_id and not target_tenant_id:
                b_obj = Branch.objects.filter(pk=target_branch_id).first()
                if b_obj:
                    target_tenant_id = b_obj.tenant_id
            if not target_branch_id and target_tenant_id:
                b_obj = Branch.objects.filter(tenant_id=target_tenant_id, is_active=True).first()
                if b_obj:
                    target_branch_id = b_obj.id
            if target_tenant_id and target_branch_id:
                preview = _compute_shift_drawer_snapshot(
                    tenant_id=target_tenant_id,
                    branch_id=target_branch_id,
                    shift_date=target_date,
                )

        return Response(
            {
                'count': qs.count(),
                'preview': preview,
                'results': CashierShiftCloseSerializer(qs[:40], many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    def post(self, request):
        data = self.prepare_tenant_data(request)
        tenant_id = parse_uuid(data.get('tenant'))
        branch_id = parse_uuid(data.get('branch'))
        if not branch_id and tenant_id:
            first_branch = Branch.objects.filter(tenant_id=tenant_id, is_active=True).first()
            if first_branch:
                branch_id = first_branch.id
                data['branch'] = str(branch_id)
        if not tenant_id or not branch_id:
            raise ValidationError({'branch': 'Valid tenant and branch are required to close a shift.'})

        shift_date = _parse_iso_date(data.get('shift_date')) or timezone.localdate()
        try:
            opening_cash = _q2(data.get('opening_cash') or '0.00')
            actual_cash = _q2(data.get('actual_cash') or '0.00')
        except Exception:
            raise ValidationError({'actual_cash': 'Enter valid numeric opening and counted cash amounts.'})
        if opening_cash < Decimal('0.00') or actual_cash < Decimal('0.00'):
            raise ValidationError({'actual_cash': 'Cash drawer amounts cannot be negative.'})

        if not data.get('closed_by') and getattr(request.user, 'actor_type', None) == 'STAFF':
            data['closed_by'] = str(request.user.id)
        if not data.get('cashier_user') and getattr(request.user, 'actor_type', None) == 'STAFF':
            data['cashier_user'] = str(request.user.id)

        data['shift_date'] = shift_date.isoformat()
        data['opening_cash'] = str(opening_cash)
        data['actual_cash'] = str(actual_cash)

        serializer = CashierShiftCloseSerializer(data=data)
        serializer.is_valid(raise_exception=True)

        snapshot = _compute_shift_drawer_snapshot(
            tenant_id=tenant_id,
            branch_id=branch_id,
            shift_date=shift_date,
        )
        cash_sales = Decimal(snapshot['cash_sales_total'])
        baki_cash = Decimal(snapshot['baki_collected_cash'])
        cash_refunds = Decimal(snapshot['cash_refunds_total'])
        cash_expenses = Decimal(snapshot['cash_expenses_total'])
        expected_cash = _q2(opening_cash + cash_sales + baki_cash - cash_refunds - cash_expenses)
        variance = _q2(actual_cash - expected_cash)

        shift = serializer.save(
            cash_sales_total=cash_sales,
            card_sales_total=Decimal(snapshot['card_sales_total']),
            mobile_sales_total=Decimal(snapshot['mobile_sales_total']),
            baki_due_total=Decimal(snapshot['baki_due_total']),
            baki_collected_cash=baki_cash,
            cash_refunds_total=cash_refunds,
            cash_expenses_total=cash_expenses,
            expected_cash=expected_cash,
            variance=variance,
            orders_count=snapshot['orders_count'],
        )
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'CashierShiftClose',
            entity_id=shift.id,
            change_details={
                'shift_date': shift.shift_date.isoformat(),
                'expected_cash': str(expected_cash),
                'actual_cash': str(actual_cash),
                'variance': str(variance),
            },
            tenant_id=shift.tenant_id,
        )
        return Response(CashierShiftCloseSerializer(shift).data, status=status.HTTP_201_CREATED)
