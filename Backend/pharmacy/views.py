from datetime import date, timedelta
from decimal import Decimal
import uuid

from django.db import transaction
from django.db.models import Count, F, Q, Sum
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response

from core.permissions import HasActivePlanFeature, HasRBACPermission, IsTenantStaff
from core.views import TenantScopedAPIView, parse_uuid
from tenants.models import AuditLog, Branch, Tenant, User

from .models import (
    Medicine,
    MedicineCategory,
    Rack,
    SaleItem,
    SalesOrder,
    SalesReturn,
    StockAdjustment,
    StockBatch,
    StockTransfer,
    Supplier,
)
from .serializers import (
    MedicineCategorySerializer,
    MedicineSerializer,
    RackSerializer,
    SaleItemSerializer,
    SalesOrderSerializer,
    SalesReturnSerializer,
    StockAdjustmentSerializer,
    StockBatchSerializer,
    StockTransferSerializer,
    SupplierSerializer,
)


class RackListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'rack_map'
    permission_map = {'POST': 'inventory.edit_rack'}

    def get(self, request):
        qs = self.filter_by_tenant(Rack.objects.select_related('branch'), request)
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        return self.paginate_and_respond(qs, RackSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = RackSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        rack = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Rack',
            entity_id=rack.id,
            change_details={'location': rack.location_label},
            tenant_id=rack.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RackDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'rack_map'
    permission_map = {
        'PATCH': 'inventory.edit_rack',
        'PUT': 'inventory.edit_rack',
        'DELETE': 'inventory.edit_rack',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Rack, pk, request, select_related=('branch',))
        return Response(RackSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Rack, pk, request)
        serializer = RackSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.log_audit(request, AuditLog.ActionType.UPDATE, 'Rack', entity_id=obj.id)
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Rack, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class SupplierListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(Supplier.objects.all(), request)
        return self.paginate_and_respond(qs, SupplierSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = SupplierSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        sup = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Supplier',
            entity_id=sup.id,
            tenant_id=sup.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class SupplierDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'inventory.manage_stock',
        'PUT': 'inventory.manage_stock',
        'DELETE': 'inventory.manage_stock',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Supplier, pk, request)
        return Response(SupplierSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Supplier, pk, request)
        serializer = SupplierSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Supplier, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MedicineCategoryListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(MedicineCategory.objects.all(), request)
        return self.paginate_and_respond(qs, MedicineCategorySerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = MedicineCategorySerializer(data=data)
        serializer.is_valid(raise_exception=True)
        cat = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'MedicineCategory',
            entity_id=cat.id,
            change_details={'name': cat.name},
            tenant_id=cat.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class MedicineCategoryDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'inventory.manage_stock',
        'PUT': 'inventory.manage_stock',
        'DELETE': 'inventory.manage_stock',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(MedicineCategory, pk, request)
        return Response(MedicineCategorySerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(MedicineCategory, pk, request)
        serializer = MedicineCategorySerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(MedicineCategory, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class MedicineListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(
            Medicine.objects.select_related('category').prefetch_related('stock_batches'), request
        )
        q = (request.GET.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(brand_name__icontains=q)
                | Q(generic_name__icontains=q)
                | Q(barcode__icontains=q)
            )
        return self.paginate_and_respond(qs, MedicineSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        raw_qty = request.data.get('initial_stock_qty')
        try:
            initial_stock_qty = int(raw_qty) if raw_qty not in (None, '') else 0
        except (TypeError, ValueError):
            raise ValidationError({'initial_stock_qty': 'Opening stock quantity must be an integer.'})
        if initial_stock_qty < 0:
            raise ValidationError({'initial_stock_qty': 'Opening stock quantity cannot be negative.'})

        serializer = MedicineSerializer(data=data)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            med = serializer.save()
            created_batch_no = None

            if initial_stock_qty > 0:
                branch_id = parse_uuid(request.data.get('branch'))
                branch = None
                if branch_id:
                    branch = Branch.objects.filter(pk=branch_id, tenant=med.tenant).first()
                    if branch is None:
                        raise ValidationError({'branch': 'Selected branch does not belong to this pharmacy.'})
                elif (
                    self.get_actor_type(request) == 'STAFF'
                    and getattr(request.user, 'branch_id', None)
                    and str(request.user.tenant_id) == str(med.tenant_id)
                ):
                    branch = request.user.branch
                if branch is None:
                    branch = (
                        Branch.objects.filter(tenant=med.tenant, is_main_branch=True).first()
                        or Branch.objects.filter(tenant=med.tenant).first()
                    )

                if branch is not None:
                    rack_id = parse_uuid(request.data.get('rack'))
                    rack = Rack.objects.filter(pk=rack_id, tenant=med.tenant).first() if rack_id else None
                    supplier_id = parse_uuid(request.data.get('supplier'))
                    supplier = (
                        Supplier.objects.filter(pk=supplier_id, tenant=med.tenant).first()
                        if supplier_id
                        else None
                    )

                    expiry_raw = (request.data.get('expiry_date') or '').strip()
                    if expiry_raw:
                        try:
                            expiry_date = date.fromisoformat(expiry_raw)
                        except ValueError:
                            raise ValidationError({'expiry_date': 'Use YYYY-MM-DD format for expiry_date.'})
                    else:
                        expiry_date = timezone.localdate() + timedelta(days=365)

                    batch_number = (request.data.get('batch_number') or '').strip() or (
                        f'INIT-{timezone.localdate().strftime("%Y%m%d")}-{uuid.uuid4().hex[:4].upper()}'
                    )
                    try:
                        purchase_price = Decimal(str(request.data.get('purchase_price') or '0.00'))
                        selling_price = Decimal(str(request.data.get('selling_price') or '0.00'))
                    except Exception:
                        raise ValidationError({'purchase_price': 'Purchase and selling prices must be valid numbers.'})

                    StockBatch.objects.create(
                        tenant=med.tenant,
                        branch=branch,
                        medicine=med,
                        rack=rack,
                        supplier=supplier,
                        batch_number=batch_number,
                        initial_qty=initial_stock_qty,
                        available_qty=initial_stock_qty,
                        purchase_price=max(Decimal('0.00'), purchase_price),
                        selling_price=max(Decimal('0.00'), selling_price),
                        expiry_date=expiry_date,
                    )
                    created_batch_no = batch_number

        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Medicine',
            entity_id=med.id,
            change_details={
                'brand_name': med.brand_name,
                'initial_stock_qty': initial_stock_qty,
                'batch_number': created_batch_no,
            },
            tenant_id=med.tenant_id,
        )
        return Response(MedicineSerializer(med).data, status=status.HTTP_201_CREATED)


class MedicineDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'inventory.manage_stock',
        'PUT': 'inventory.manage_stock',
        'DELETE': 'inventory.manage_stock',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Medicine, pk, request)
        return Response(MedicineSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Medicine, pk, request)
        serializer = MedicineSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Medicine, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class StockBatchListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(
            StockBatch.objects.select_related('medicine', 'rack', 'supplier', 'branch'),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        if request.GET.get('low_stock') == 'true':
            qs = qs.filter(available_qty__lte=F('medicine__reorder_threshold'))
        expiring_days = request.GET.get('expiring_days')
        if expiring_days and expiring_days.isdigit():
            cutoff = timezone.localdate() + timedelta(days=int(expiring_days))
            qs = qs.filter(expiry_date__lte=cutoff)
        return self.paginate_and_respond(qs, StockBatchSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = StockBatchSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        batch = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'StockBatch',
            entity_id=batch.id,
            change_details={'batch_number': batch.batch_number, 'qty': batch.initial_qty},
            tenant_id=batch.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class StockBatchDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'inventory.manage_stock',
        'PUT': 'inventory.manage_stock',
        'DELETE': 'inventory.manage_stock',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            StockBatch, pk, request, select_related=('medicine', 'rack', 'supplier')
        )
        return Response(StockBatchSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(StockBatch, pk, request)
        serializer = StockBatchSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        self.log_audit(request, AuditLog.ActionType.UPDATE, 'StockBatch', entity_id=obj.id)
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(StockBatch, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class InventoryAlertsAPIView(TenantScopedAPIView):
    """Returns 30-day, 60-day, expired, and low-stock inventory alerts with rack locations."""

    permission_classes = [IsTenantStaff]

    def get(self, request):
        today = timezone.localdate()
        base_qs = self.filter_by_tenant(
            StockBatch.objects.select_related('medicine', 'rack', 'supplier').filter(
                available_qty__gt=0
            ),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            base_qs = base_qs.filter(branch_id=branch_id)

        expired = base_qs.filter(expiry_date__lt=today)
        expiring_30 = base_qs.filter(
            expiry_date__gte=today, expiry_date__lte=today + timedelta(days=30)
        )
        expiring_60 = base_qs.filter(
            expiry_date__gt=today + timedelta(days=30),
            expiry_date__lte=today + timedelta(days=60),
        )
        low_stock = base_qs.filter(available_qty__lte=F('medicine__reorder_threshold'))

        return Response(
            {
                'expired': StockBatchSerializer(expired, many=True).data,
                'expiring_30_days': StockBatchSerializer(expiring_30, many=True).data,
                'expiring_60_days': StockBatchSerializer(expiring_60, many=True).data,
                'low_stock': StockBatchSerializer(low_stock, many=True).data,
            }
        )


class SalesOrderListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'pos_billing'
    permission_map = {'POST': 'pos.create_sale'}

    def get(self, request):
        qs = self.filter_by_tenant(
            SalesOrder.objects.select_related('patient', 'branch', 'cashier_user').prefetch_related(
                'items__batch__medicine',
                'items__batch__rack',
                'items__return_items',
                'returns',
            ),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        payment_status = (request.GET.get('payment_status') or '').strip().upper()
        if payment_status in SalesOrder.PaymentStatus.values:
            qs = qs.filter(payment_status=payment_status)
        source = (request.GET.get('source') or '').strip().upper()
        if source == 'ONLINE':
            qs = qs.filter(invoice_no__istartswith='WEB-')
        elif source == 'COUNTER':
            qs = qs.exclude(invoice_no__istartswith='WEB-')
        return self.paginate_and_respond(qs, SalesOrderSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if self.get_actor_type(request) == 'STAFF':
            if not data.get('cashier_user'):
                data['cashier_user'] = str(request.user.id)
            if not data.get('branch') and request.user.branch_id:
                data['branch'] = str(request.user.branch_id)
            discount = Decimal(str(data.get('discount_amount') or '0'))
            if discount > 0:
                perms = getattr(request.user, 'permission_keys', set())
                if '*' not in perms and 'pos.apply_discount' not in perms:
                    raise PermissionDenied('You do not have permission to apply POS discounts.')

        serializer = SalesOrderSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.DISPENSE,
            'SalesOrder',
            entity_id=order.id,
            change_details={'invoice_no': order.invoice_no, 'net_total': str(order.net_total)},
            tenant_id=order.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class SalesOrderDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'pos_billing'
    permission_map = {
        'PATCH': ('pos.create_sale', 'inventory.manage_stock', 'prescriptions.verify'),
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            SalesOrder,
            pk,
            request,
            select_related=('patient', 'branch', 'cashier_user'),
        )
        return Response(SalesOrderSerializer(obj).data)

    def patch(self, request, pk):
        order = self.get_tenant_object(
            SalesOrder,
            pk,
            request,
            select_related=('patient', 'branch', 'cashier_user'),
        )
        new_status = request.data.get('payment_status')
        new_method = request.data.get('payment_method')
        new_fulfillment = request.data.get('fulfillment_status')
        has_note = 'delivery_note' in request.data
        new_note = str(request.data.get('delivery_note') or '').strip()[:255] if has_note else None

        if new_status is not None and new_status not in SalesOrder.PaymentStatus.values:
            raise ValidationError({'payment_status': 'Invalid payment status value.'})
        if new_method is not None and new_method not in SalesOrder.PaymentMethod.values:
            raise ValidationError({'payment_method': 'Invalid payment method value.'})
        if new_fulfillment is not None and new_fulfillment not in SalesOrder.FulfillmentStatus.values:
            raise ValidationError({'fulfillment_status': 'Invalid fulfillment status value.'})

        cancelled_statuses = (
            SalesOrder.PaymentStatus.CANCELLED,
            SalesOrder.PaymentStatus.REFUNDED,
        )
        restocked_units = 0

        with transaction.atomic():
            locked_order = SalesOrder.objects.select_for_update().get(pk=order.pk)
            previous_status = locked_order.payment_status
            previous_fulfillment = locked_order.fulfillment_status

            if previous_status in cancelled_statuses and new_status and new_status != previous_status:
                raise ValidationError(
                    {'payment_status': 'Cancelled or refunded orders cannot be reopened.'}
                )
            if (
                (previous_status in cancelled_statuses or previous_fulfillment == SalesOrder.FulfillmentStatus.CANCELLED)
                and new_fulfillment
                and new_fulfillment != SalesOrder.FulfillmentStatus.CANCELLED
            ):
                raise ValidationError(
                    {'fulfillment_status': 'Cancelled or refunded orders cannot be reopened.'}
                )

            update_fields: list[str] = []
            if new_status and new_status != previous_status:
                locked_order.payment_status = new_status
                update_fields.append('payment_status')
            if new_method and new_method != locked_order.payment_method:
                locked_order.payment_method = new_method
                update_fields.append('payment_method')

            resolved_fulfillment = new_fulfillment
            if (
                resolved_fulfillment == SalesOrder.FulfillmentStatus.CANCELLED
                and locked_order.payment_status not in cancelled_statuses
            ):
                locked_order.payment_status = SalesOrder.PaymentStatus.CANCELLED
                if 'payment_status' not in update_fields:
                    update_fields.append('payment_status')
            elif (
                locked_order.payment_status in cancelled_statuses
                and locked_order.fulfillment_status != SalesOrder.FulfillmentStatus.CANCELLED
            ):
                resolved_fulfillment = SalesOrder.FulfillmentStatus.CANCELLED
            elif (
                locked_order.payment_status == SalesOrder.PaymentStatus.PAID
                and resolved_fulfillment is None
                and locked_order.fulfillment_status == SalesOrder.FulfillmentStatus.PENDING
            ):
                resolved_fulfillment = SalesOrder.FulfillmentStatus.CONFIRMED

            if resolved_fulfillment and resolved_fulfillment != previous_fulfillment:
                locked_order.fulfillment_status = resolved_fulfillment
                update_fields.append('fulfillment_status')

            if has_note and new_note != locked_order.delivery_note:
                locked_order.delivery_note = new_note or ''
                update_fields.append('delivery_note')

            if any(
                f in update_fields
                for f in ('payment_status', 'fulfillment_status', 'delivery_note')
            ):
                locked_order.status_updated_at = timezone.now()
                update_fields.append('status_updated_at')

            if not locked_order.cashier_user_id and self.get_actor_type(request) == 'STAFF':
                locked_order.cashier_user = request.user
                update_fields.append('cashier_user')

            if (
                previous_status not in cancelled_statuses
                and locked_order.payment_status in cancelled_statuses
            ):
                items = list(locked_order.items.select_related('batch').all())
                batch_ids = [item.batch_id for item in items]
                batch_map = StockBatch.objects.select_for_update().in_bulk(batch_ids)
                for item in items:
                    batch = batch_map.get(item.batch_id)
                    if not batch:
                        continue
                    next_qty = min(batch.initial_qty, batch.available_qty + item.quantity)
                    restocked_units += max(0, next_qty - batch.available_qty)
                    batch.available_qty = next_qty
                    batch.save(update_fields=['available_qty'])

            if update_fields:
                locked_order.save(update_fields=update_fields)

            fulfillment_changed = (
                locked_order.fulfillment_status != previous_fulfillment
            )
            payment_confirmed_web = (
                previous_status != SalesOrder.PaymentStatus.PAID
                and locked_order.payment_status == SalesOrder.PaymentStatus.PAID
                and (locked_order.invoice_no or '').upper().startswith('WEB-')
            )
            if locked_order.patient_id and (fulfillment_changed or payment_confirmed_web):
                from patients.models import SmartNotification

                stage_label = locked_order.get_fulfillment_status_display()
                note_suffix = (
                    f' Note: {locked_order.delivery_note}'
                    if locked_order.delivery_note
                    else ''
                )
                SmartNotification.objects.create(
                    tenant_id=locked_order.tenant_id,
                    patient_id=locked_order.patient_id,
                    target_audience=SmartNotification.TargetAudience.PATIENT,
                    notification_type=SmartNotification.NotificationType.ORDER_UPDATE,
                    title=f'Order {locked_order.invoice_no}: {stage_label}',
                    message=(
                        f'Your pharmacy order {locked_order.invoice_no} (BDT {locked_order.net_total}) '
                        f'status updated to "{stage_label}".{note_suffix}'
                    ),
                    scheduled_for=timezone.localdate(),
                    channel=SmartNotification.Channel.IN_APP,
                    sent_at=timezone.now(),
                )

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'SalesOrder',
            entity_id=locked_order.id,
            change_details={
                'invoice_no': locked_order.invoice_no,
                'previous_status': previous_status,
                'new_status': locked_order.payment_status,
                'previous_fulfillment': previous_fulfillment,
                'new_fulfillment': locked_order.fulfillment_status,
                'restocked_units': restocked_units,
            },
            tenant_id=locked_order.tenant_id,
        )
        refreshed = SalesOrder.objects.select_related(
            'patient', 'branch', 'cashier_user'
        ).prefetch_related(
            'items__batch__medicine',
            'items__batch__rack',
            'items__return_items',
            'returns',
        ).get(pk=locked_order.pk)
        return Response(SalesOrderSerializer(refreshed).data, status=status.HTTP_200_OK)


class SaleItemListAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff]

    def get(self, request):
        qs = self.filter_by_tenant(
            SaleItem.objects.select_related('sale_order', 'batch__medicine', 'batch__rack'),
            request,
        )
        return self.paginate_and_respond(qs, SaleItemSerializer, request)


class SalesReturnListCreateAPIView(TenantScopedAPIView):
    """List or atomically create customer SalesReturns / credit notes."""

    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'pos_billing'
    permission_map = {'POST': 'pos.create_sale'}

    def get(self, request):
        qs = self.filter_by_tenant(
            SalesReturn.objects.select_related('branch', 'sale_order__patient', 'processed_by')
            .prefetch_related('items__batch__medicine', 'items__batch__rack'),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        order_id = parse_uuid(request.GET.get('sale_order'))
        if order_id:
            qs = qs.filter(sale_order_id=order_id)
        return self.paginate_and_respond(qs, SalesReturnSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if self.get_actor_type(request) == 'STAFF' and not data.get('processed_by'):
            data['processed_by'] = str(request.user.id)

        serializer = SalesReturnSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        sales_return = serializer.save()

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'SalesReturn',
            entity_id=sales_return.id,
            change_details={
                'credit_note_no': sales_return.credit_note_no,
                'sale_order': str(sales_return.sale_order_id),
                'total_refund': str(sales_return.total_refund),
                'restock_items': sales_return.restock_items,
            },
            tenant_id=sales_return.tenant_id,
        )
        return Response(SalesReturnSerializer(sales_return).data, status=status.HTTP_201_CREATED)


class StockAdjustmentListCreateAPIView(TenantScopedAPIView):
    """List or record stock wastage, expiry write-offs, recounts, and supplier debit notes."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(
            StockAdjustment.objects.select_related(
                'branch', 'batch__medicine', 'supplier', 'adjusted_by'
            ),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(branch_id=branch_id)
        adj_type = (request.GET.get('adjustment_type') or '').strip().upper()
        if adj_type in StockAdjustment.AdjustmentType.values:
            qs = qs.filter(adjustment_type=adj_type)
        return self.paginate_and_respond(qs, StockAdjustmentSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if self.get_actor_type(request) == 'STAFF' and not data.get('adjusted_by'):
            data['adjusted_by'] = str(request.user.id)

        serializer = StockAdjustmentSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        adj = serializer.save()

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'StockAdjustment',
            entity_id=adj.id,
            change_details={
                'adjustment_type': adj.adjustment_type,
                'batch_number': adj.batch.batch_number,
                'quantity': adj.quantity,
                'debit_note_no': adj.debit_note_no,
            },
            tenant_id=adj.tenant_id,
        )
        return Response(StockAdjustmentSerializer(adj).data, status=status.HTTP_201_CREATED)


class StockTransferListCreateAPIView(TenantScopedAPIView):
    """List or request inter-branch stock transfers."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'inventory.manage_stock'}

    def get(self, request):
        qs = self.filter_by_tenant(
            StockTransfer.objects.select_related(
                'source_branch',
                'destination_branch',
                'source_batch',
                'destination_batch',
                'medicine',
            ),
            request,
        )
        branch_id = parse_uuid(request.GET.get('branch'))
        if branch_id:
            qs = qs.filter(Q(source_branch_id=branch_id) | Q(destination_branch_id=branch_id))
        transfer_status = (request.GET.get('status') or '').strip().upper()
        if transfer_status in StockTransfer.TransferStatus.values:
            qs = qs.filter(status=transfer_status)
        return self.paginate_and_respond(qs, StockTransferSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = StockTransferSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        requested_by = request.user if self.get_actor_type(request) == 'STAFF' else None
        transfer = serializer.save(
            status=StockTransfer.TransferStatus.REQUESTED,
            requested_by=requested_by,
        )

        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'StockTransfer',
            entity_id=transfer.id,
            change_details={
                'transfer_no': transfer.transfer_no,
                'from': transfer.source_branch.branch_name,
                'to': transfer.destination_branch.branch_name,
                'quantity': transfer.quantity,
            },
            tenant_id=transfer.tenant_id,
        )
        return Response(StockTransferSerializer(transfer).data, status=status.HTTP_201_CREATED)


class StockTransferDetailAPIView(TenantScopedAPIView):
    """Transition inter-branch transfers: REQUESTED -> DISPATCHED -> RECEIVED / CANCELLED."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'PATCH': 'inventory.manage_stock', 'PUT': 'inventory.manage_stock'}

    def get(self, request, pk):
        obj = self.get_tenant_object(
            StockTransfer,
            pk,
            request,
            select_related=('source_branch', 'destination_branch', 'source_batch', 'medicine'),
        )
        return Response(StockTransferSerializer(obj).data)

    def patch(self, request, pk):
        transfer = self.get_tenant_object(StockTransfer, pk, request)
        target_status = (request.data.get('status') or '').strip().upper()
        if target_status not in StockTransfer.TransferStatus.values:
            raise ValidationError({'status': 'Invalid stock transfer status.'})

        dest_rack_id = parse_uuid(request.data.get('destination_rack'))
        staff_user = request.user if self.get_actor_type(request) == 'STAFF' else None

        with transaction.atomic():
            locked = (
                StockTransfer.objects.select_for_update(of=('self',))
                .select_related('source_batch', 'destination_branch', 'source_branch', 'medicine')
                .get(pk=transfer.pk)
            )
            prev_status = locked.status
            if prev_status in (
                StockTransfer.TransferStatus.RECEIVED,
                StockTransfer.TransferStatus.CANCELLED,
            ):
                raise ValidationError({'status': f'Transfer is already {prev_status.lower()}.'})

            if target_status == StockTransfer.TransferStatus.DISPATCHED:
                if prev_status != StockTransfer.TransferStatus.REQUESTED:
                    raise ValidationError({'status': 'Only REQUESTED transfers can be dispatched.'})
                src_batch = StockBatch.objects.select_for_update().get(pk=locked.source_batch_id)
                if src_batch.available_qty < locked.quantity:
                    raise ValidationError(
                        {
                            'quantity': (
                                f'Source batch {src_batch.batch_number} only has '
                                f'{src_batch.available_qty} unit(s) available.'
                            )
                        }
                    )
                src_batch.available_qty -= locked.quantity
                src_batch.save(update_fields=['available_qty'])
                locked.status = StockTransfer.TransferStatus.DISPATCHED
                locked.dispatched_by = staff_user
                locked.dispatched_at = timezone.now()
                locked.save(update_fields=['status', 'dispatched_by', 'dispatched_at'])

            elif target_status == StockTransfer.TransferStatus.RECEIVED:
                if prev_status != StockTransfer.TransferStatus.DISPATCHED:
                    raise ValidationError({'status': 'Only DISPATCHED transfers can be received.'})
                src_batch = StockBatch.objects.select_for_update().get(pk=locked.source_batch_id)

                dest_rack = None
                if dest_rack_id:
                    dest_rack = Rack.objects.filter(
                        pk=dest_rack_id,
                        tenant_id=locked.tenant_id,
                        branch_id=locked.destination_branch_id,
                    ).first()

                dest_batch = (
                    StockBatch.objects.select_for_update()
                    .filter(
                        branch_id=locked.destination_branch_id,
                        medicine_id=locked.medicine_id,
                        batch_number=src_batch.batch_number,
                    )
                    .first()
                )
                if dest_batch is not None:
                    dest_batch.initial_qty += locked.quantity
                    dest_batch.available_qty += locked.quantity
                    update_fields = ['initial_qty', 'available_qty']
                    if dest_rack is not None:
                        dest_batch.rack = dest_rack
                        update_fields.append('rack')
                    dest_batch.save(update_fields=update_fields)
                else:
                    dest_batch = StockBatch.objects.create(
                        tenant_id=locked.tenant_id,
                        branch_id=locked.destination_branch_id,
                        medicine_id=locked.medicine_id,
                        rack=dest_rack,
                        supplier=src_batch.supplier,
                        batch_number=src_batch.batch_number,
                        initial_qty=locked.quantity,
                        available_qty=locked.quantity,
                        purchase_price=src_batch.purchase_price,
                        selling_price=src_batch.selling_price,
                        mfg_date=src_batch.mfg_date,
                        expiry_date=src_batch.expiry_date,
                    )

                locked.status = StockTransfer.TransferStatus.RECEIVED
                locked.destination_batch = dest_batch
                locked.received_by = staff_user
                locked.received_at = timezone.now()
                locked.save(
                    update_fields=['status', 'destination_batch', 'received_by', 'received_at']
                )

            elif target_status == StockTransfer.TransferStatus.CANCELLED:
                if prev_status == StockTransfer.TransferStatus.DISPATCHED:
                    src_batch = StockBatch.objects.select_for_update().get(pk=locked.source_batch_id)
                    src_batch.available_qty = min(
                        src_batch.initial_qty, src_batch.available_qty + locked.quantity
                    )
                    src_batch.save(update_fields=['available_qty'])
                locked.status = StockTransfer.TransferStatus.CANCELLED
                locked.save(update_fields=['status'])

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'StockTransfer',
            entity_id=locked.id,
            change_details={'transfer_no': locked.transfer_no, 'status': locked.status},
            tenant_id=locked.tenant_id,
        )
        return Response(StockTransferSerializer(locked).data, status=status.HTTP_200_OK)


class DashboardSummaryAPIView(TenantScopedAPIView):
    """Single aggregated endpoint powering the live Pharmacy Operations Command Center."""

    permission_classes = [IsTenantStaff]

    def get(self, request):
        from patients.models import (
            EPrescription,
            MedicationCourse,
            Patient,
            Prescription,
            SmartNotification,
            TelemedicineAppointment,
        )
        from patients.serializers import (
            MedicationCourseSerializer,
            SmartNotificationSerializer,
            TelemedicineAppointmentSerializer,
        )
        from subscriptions.models import TenantSubscription

        actor_type = self.get_actor_type(request)
        tenant_id = self.resolve_tenant_id(request)
        if actor_type == 'SUPER_ADMIN':
            tenant = (
                Tenant.objects.filter(pk=tenant_id).first()
                if tenant_id
                else Tenant.objects.order_by('created_at').first()
            )
        else:
            tenant = Tenant.objects.filter(pk=tenant_id).first()

        if tenant is None:
            return Response({'detail': 'Tenant workspace not found.'}, status=status.HTTP_404_NOT_FOUND)

        today = timezone.localdate()
        branch_id = parse_uuid(request.GET.get('branch'))

        sub = TenantSubscription.get_current_for_tenant(tenant.id)

        orders_qs = SalesOrder.objects.select_related('patient').filter(tenant=tenant)
        batches_qs = StockBatch.objects.select_related('medicine', 'rack', 'supplier').filter(
            tenant=tenant
        )
        if branch_id:
            orders_qs = orders_qs.filter(branch_id=branch_id)
            batches_qs = batches_qs.filter(branch_id=branch_id)

        valid_orders_qs = orders_qs.exclude(
            payment_status__in=[
                SalesOrder.PaymentStatus.CANCELLED,
                SalesOrder.PaymentStatus.REFUNDED,
            ]
        )
        refunded_orders_qs = orders_qs.filter(
            payment_status__in=[
                SalesOrder.PaymentStatus.CANCELLED,
                SalesOrder.PaymentStatus.REFUNDED,
            ]
        )
        pending_orders_qs = valid_orders_qs.filter(
            payment_status__in=[
                SalesOrder.PaymentStatus.PENDING,
                SalesOrder.PaymentStatus.PARTIAL,
            ]
        )

        gross_sales = valid_orders_qs.aggregate(total=Sum('subtotal'))['total'] or Decimal('0.00')
        net_sales = valid_orders_qs.aggregate(total=Sum('net_total'))['total'] or Decimal('0.00')
        today_sales = valid_orders_qs.filter(created_at__date=today).aggregate(
            total=Sum('net_total')
        )['total'] or Decimal('0.00')
        total_discounts = valid_orders_qs.aggregate(total=Sum('discount_amount'))['total'] or Decimal('0.00')
        total_tax = valid_orders_qs.aggregate(total=Sum('tax_amount'))['total'] or Decimal('0.00')
        refunded_loss = refunded_orders_qs.aggregate(total=Sum('net_total'))['total'] or Decimal('0.00')
        refunded_orders_count = refunded_orders_qs.count()
        unpaid_due_amount = pending_orders_qs.aggregate(total=Sum('net_total'))['total'] or Decimal('0.00')
        pending_orders_count = pending_orders_qs.count()

        total_pos_revenue = net_sales
        today_pos_revenue = today_sales

        total_cogs = Decimal('0.00')
        today_cogs = Decimal('0.00')
        day_cost_map = {}
        med_perf = {}
        valid_sale_items = SaleItem.objects.select_related('batch__medicine', 'sale_order').filter(
            sale_order__in=valid_orders_qs
        )
        for item in valid_sale_items:
            unit_cost = Decimal(item.quantity) * item.batch.purchase_price
            item_rev = Decimal(item.line_total)
            total_cogs += unit_cost
            item_date = timezone.localtime(item.sale_order.created_at).date()
            if item_date == today:
                today_cogs += unit_cost
            day_key = item_date.isoformat()
            day_cost_map[day_key] = day_cost_map.get(day_key, Decimal('0.00')) + unit_cost

            med = item.batch.medicine
            med_key = str(med.id)
            if med_key not in med_perf:
                med_perf[med_key] = {
                    'medicine_id': med_key,
                    'medicine_name': f'{med.brand_name} {med.strength}'.strip(),
                    'units_sold': 0,
                    'revenue': Decimal('0.00'),
                    'cost': Decimal('0.00'),
                }
            med_perf[med_key]['units_sold'] += int(item.quantity)
            med_perf[med_key]['revenue'] += item_rev
            med_perf[med_key]['cost'] += unit_cost

        top_medicines = []
        for entry in sorted(
            med_perf.values(),
            key=lambda m: (m['revenue'] - m['cost'], m['revenue']),
            reverse=True,
        )[:5]:
            rev_dec = entry['revenue']
            cost_dec = entry['cost']
            profit_dec = rev_dec - cost_dec
            margin = round(float((profit_dec / rev_dec) * 100), 1) if rev_dec > 0 else 0.0
            top_medicines.append(
                {
                    'medicine_id': entry['medicine_id'],
                    'medicine_name': entry['medicine_name'],
                    'units_sold': entry['units_sold'],
                    'revenue': str(rev_dec.quantize(Decimal('0.01'))),
                    'cost': str(cost_dec.quantize(Decimal('0.01'))),
                    'profit': str(profit_dec.quantize(Decimal('0.01'))),
                    'margin_pct': margin,
                }
            )

        total_purchase_investment = Decimal('0.00')
        stock_purchase_value = Decimal('0.00')
        stock_retail_value = Decimal('0.00')
        expired_stock_loss = Decimal('0.00')
        near_expiry_at_risk_value = Decimal('0.00')
        risk_cutoff = today + timedelta(days=45)
        for batch in batches_qs:
            total_purchase_investment += Decimal(batch.initial_qty) * batch.purchase_price
            if batch.available_qty > 0:
                avail_dec = Decimal(batch.available_qty)
                if batch.expiry_date < today:
                    expired_stock_loss += avail_dec * batch.purchase_price
                else:
                    stock_purchase_value += avail_dec * batch.purchase_price
                    stock_retail_value += avail_dec * batch.selling_price
                    if batch.expiry_date <= risk_cutoff:
                        near_expiry_at_risk_value += avail_dec * batch.purchase_price

        potential_stock_profit = stock_retail_value - stock_purchase_value
        gross_profit = net_sales - total_cogs
        today_profit = today_sales - today_cogs
        profit_margin_pct = (
            round(float((gross_profit / net_sales) * 100), 1) if net_sales > 0 else 0.0
        )
        net_profit_after_loss = gross_profit - expired_stock_loss
        valid_orders_count = valid_orders_qs.count()
        avg_order_value = (
            (net_sales / valid_orders_count).quantize(Decimal('0.01'))
            if valid_orders_count > 0
            else Decimal('0.00')
        )

        payment_rows = (
            valid_orders_qs.values('payment_method')
            .annotate(total=Sum('net_total'), count=Count('id'))
            .order_by('-total')
        )
        payment_breakdown = [
            {
                'method': row['payment_method'],
                'total': str((row['total'] or Decimal('0.00')).quantize(Decimal('0.01'))),
                'count': int(row['count'] or 0),
            }
            for row in payment_rows
        ]

        medicines_qs = (
            Medicine.objects.select_related('category')
            .prefetch_related('stock_batches')
            .filter(tenant=tenant)
        )
        medicines_data = MedicineSerializer(medicines_qs, many=True).data
        out_of_stock_meds = [
            m for m in medicines_data if m.get('stock_status') in ('OUT_OF_STOCK', 'LOW_STOCK')
        ][:8]
        out_of_stock_count = sum(
            1 for m in medicines_data if m.get('stock_status') == 'OUT_OF_STOCK'
        )

        active_batches_qs = batches_qs.filter(available_qty__gt=0)
        expired_count = active_batches_qs.filter(expiry_date__lt=today).count()
        near_expiry_qs = active_batches_qs.filter(
            expiry_date__gte=today, expiry_date__lte=today + timedelta(days=45)
        )
        low_stock_qs = active_batches_qs.filter(available_qty__lte=25)
        low_or_expiring_batches = (
            active_batches_qs.filter(
                Q(available_qty__lte=25) | Q(expiry_date__lte=today + timedelta(days=45))
            )
            .order_by('expiry_date', 'available_qty')[:6]
        )

        # 7-day sales, cost, profit & telemedicine revenue series
        revenue_series = []
        for offset in range(6, -1, -1):
            day_date = today - timedelta(days=offset)
            day_orders = valid_orders_qs.filter(created_at__date=day_date)
            pos_val = day_orders.filter(e_prescription__isnull=True).aggregate(
                total=Sum('net_total')
            )['total'] or Decimal('0.00')
            erx_val = day_orders.filter(e_prescription__isnull=False).aggregate(
                total=Sum('net_total')
            )['total'] or Decimal('0.00')
            appt_val = TelemedicineAppointment.objects.filter(
                tenant=tenant, scheduled_at__date=day_date
            ).aggregate(total=Sum('consultation_fee'))['total'] or Decimal('0.00')
            day_cost = day_cost_map.get(day_date.isoformat(), Decimal('0.00'))
            day_sales_total = pos_val + erx_val
            revenue_series.append(
                {
                    'day': day_date.strftime('%a'),
                    'date': day_date.isoformat(),
                    'posSales': float(pos_val),
                    'teleRx': float(erx_val + appt_val),
                    'cost': float(day_cost),
                    'profit': float(day_sales_total - day_cost),
                    'orders': day_orders.count(),
                }
            )

        # Category & Rack Zone distribution
        categories = MedicineCategory.objects.filter(tenant=tenant, is_active=True)
        category_distribution = []
        for cat in categories:
            cat_meds = Medicine.objects.filter(tenant=tenant, category=cat)
            unit_sum = (
                active_batches_qs.filter(
                    medicine__category=cat, expiry_date__gte=today
                ).aggregate(total=Sum('available_qty'))['total']
                or 0
            )
            category_distribution.append(
                {
                    'id': str(cat.id),
                    'name': cat.name,
                    'medicine_count': cat_meds.count(),
                    'available_units': int(unit_sum),
                }
            )

        rack_rows = (
            active_batches_qs.values('rack__zone_label')
            .annotate(units=Sum('available_qty'))
            .order_by('-units')
        )
        rack_zones = [
            {
                'zone': row['rack__zone_label'] or 'Unassigned',
                'units': int(row['units'] or 0),
            }
            for row in rack_rows
        ]

        patients_qs = Patient.objects.filter(tenant=tenant)
        pending_rx_count = Prescription.objects.filter(
            tenant=tenant, verification_status=Prescription.VerificationStatus.PENDING
        ).count()
        appts_qs = TelemedicineAppointment.objects.select_related(
            'patient', 'doctor_user', 'branch'
        ).filter(tenant=tenant)
        upcoming_appts_qs = appts_qs.filter(
            booking_status__in=[
                TelemedicineAppointment.BookingStatus.SCHEDULED,
                TelemedicineAppointment.BookingStatus.CONFIRMED,
                TelemedicineAppointment.BookingStatus.IN_PROGRESS,
            ]
        ).order_by('scheduled_at')

        courses_qs = (
            MedicationCourse.objects.select_related('patient', 'medicine')
            .prefetch_related('dose_logs')
            .filter(tenant=tenant, status=MedicationCourse.Status.ACTIVE)
            .order_by('-created_at')
        )
        notifications_qs = SmartNotification.objects.select_related('patient', 'course').filter(
            tenant=tenant
        ).order_by('-created_at')

        recent_orders = [
            {
                'id': str(o.id),
                'invoice_no': o.invoice_no,
                'patient_name': o.patient.full_name if o.patient else 'Walk-in Customer',
                'net_total': str(o.net_total),
                'payment_method': o.payment_method,
                'payment_status': o.payment_status,
                'created_at': o.created_at.isoformat(),
            }
            for o in orders_qs.order_by('-created_at')[:6]
        ]

        return Response(
            {
                'workspace': {
                    'id': str(tenant.id),
                    'pharmacy_name': tenant.pharmacy_name,
                    'slug_subdomain': tenant.slug_subdomain,
                    'tagline': tenant.tagline,
                    'account_status': tenant.account_status,
                    'plan_name': sub.plan.plan_name if sub else 'No Plan',
                    'subscription_status': sub.status if sub else 'INACTIVE',
                    'subscription_end_date': sub.end_date.isoformat() if sub else None,
                },
                'kpis': {
                    'total_pos_revenue': str(total_pos_revenue),
                    'today_pos_revenue': str(today_pos_revenue),
                    'total_orders': orders_qs.count(),
                    'total_medicines': medicines_qs.count(),
                    'total_categories': categories.count(),
                    'out_of_stock_count': out_of_stock_count,
                    'low_stock_count': low_stock_qs.count(),
                    'near_expiry_count': near_expiry_qs.count(),
                    'expired_count': expired_count,
                    'total_patients': patients_qs.count(),
                    'pending_rx_count': pending_rx_count,
                    'upcoming_appointments_count': upcoming_appts_qs.count(),
                    'total_erx_count': EPrescription.objects.filter(tenant=tenant).count(),
                    'active_courses_count': courses_qs.count(),
                    'unread_smart_notifications_count': notifications_qs.filter(
                        is_read=False
                    ).count(),
                    'total_branches': Branch.objects.filter(tenant=tenant, is_active=True).count(),
                    'active_staff_count': User.objects.filter(
                        tenant=tenant, is_active=True
                    ).count(),
                    'doctors_count': User.objects.filter(
                        tenant=tenant, user_type=User.UserType.DOCTOR, is_active=True
                    ).count(),
                },
                'financials': {
                    'gross_sales': str(gross_sales.quantize(Decimal('0.01'))),
                    'net_sales': str(net_sales.quantize(Decimal('0.01'))),
                    'today_sales': str(today_sales.quantize(Decimal('0.01'))),
                    'total_cogs': str(total_cogs.quantize(Decimal('0.01'))),
                    'today_cogs': str(today_cogs.quantize(Decimal('0.01'))),
                    'gross_profit': str(gross_profit.quantize(Decimal('0.01'))),
                    'today_profit': str(today_profit.quantize(Decimal('0.01'))),
                    'profit_margin_pct': profit_margin_pct,
                    'total_discounts': str(total_discounts.quantize(Decimal('0.01'))),
                    'total_tax': str(total_tax.quantize(Decimal('0.01'))),
                    'refunded_loss': str(refunded_loss.quantize(Decimal('0.01'))),
                    'refunded_orders_count': refunded_orders_count,
                    'expired_stock_loss': str(expired_stock_loss.quantize(Decimal('0.01'))),
                    'near_expiry_at_risk_value': str(near_expiry_at_risk_value.quantize(Decimal('0.01'))),
                    'net_profit_after_loss': str(net_profit_after_loss.quantize(Decimal('0.01'))),
                    'stock_purchase_value': str(stock_purchase_value.quantize(Decimal('0.01'))),
                    'stock_retail_value': str(stock_retail_value.quantize(Decimal('0.01'))),
                    'potential_stock_profit': str(potential_stock_profit.quantize(Decimal('0.01'))),
                    'total_purchase_investment': str(total_purchase_investment.quantize(Decimal('0.01'))),
                    'avg_order_value': str(avg_order_value),
                    'unpaid_due_amount': str(unpaid_due_amount.quantize(Decimal('0.01'))),
                    'pending_orders_count': pending_orders_count,
                },
                'payment_breakdown': payment_breakdown,
                'top_medicines': top_medicines,
                'revenue_series': revenue_series,
                'category_distribution': category_distribution,
                'rack_zones': rack_zones,
                'out_of_stock_medicines': out_of_stock_meds,
                'low_stock_batches': StockBatchSerializer(
                    low_or_expiring_batches, many=True
                ).data,
                'active_courses': MedicationCourseSerializer(courses_qs[:5], many=True).data,
                'smart_notifications': SmartNotificationSerializer(
                    notifications_qs[:6], many=True
                ).data,
                'recent_orders': recent_orders,
                'upcoming_appointments': TelemedicineAppointmentSerializer(
                    appts_qs.order_by('-scheduled_at')[:5], many=True
                ).data,
            },
            status=status.HTTP_200_OK,
        )
