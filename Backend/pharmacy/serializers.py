import uuid
from collections import defaultdict
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework import serializers

from core.sanitizers import sanitize_plain_text
from core.serializers import TenantConsistencyMixin

from .models import (
    CashierShiftClose,
    Medicine,
    MedicineCategory,
    OperatingExpense,
    PatientDuePayment,
    Rack,
    SaleItem,
    SalesOrder,
    SalesReturn,
    SalesReturnItem,
    StockAdjustment,
    StockBatch,
    StockTransfer,
    Supplier,
    SupplierInvoice,
    SupplierPayment,
    build_order_tracking_timeline,
)


class RackSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for physical rack locations within a tenant branch."""

    tenant_scoped_fields = ('branch',)
    location_label = serializers.CharField(read_only=True)

    class Meta:
        model = Rack
        fields = [
            'id',
            'tenant',
            'branch',
            'rack_code',
            'shelf_level',
            'box_bin_code',
            'zone_label',
            'location_label',
        ]
        read_only_fields = ['id', 'location_label']

    def validate(self, attrs):
        attrs = super().validate(attrs)
        branch = attrs.get('branch') if 'branch' in attrs else getattr(self.instance, 'branch', None)
        rack_code = (
            attrs.get('rack_code')
            if 'rack_code' in attrs
            else getattr(self.instance, 'rack_code', None)
        )
        shelf_level = (
            attrs.get('shelf_level')
            if 'shelf_level' in attrs
            else getattr(self.instance, 'shelf_level', None)
        )
        box_bin_code = (
            attrs.get('box_bin_code')
            if 'box_bin_code' in attrs
            else getattr(self.instance, 'box_bin_code', '')
        )

        if branch is not None and rack_code and shelf_level is not None:
            qs = Rack.objects.filter(
                branch=branch,
                rack_code=rack_code,
                shelf_level=shelf_level,
                box_bin_code=box_bin_code,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'box_bin_code': 'This rack/shelf/bin location already exists in this branch.'}
                )
        return attrs



class SupplierSerializer(serializers.ModelSerializer):
    """Serializer for tenant medicine suppliers."""

    class Meta:
        model = Supplier
        fields = ['id', 'tenant', 'company_name', 'contact_person', 'phone', 'address']
        read_only_fields = ['id']

    def validate_company_name(self, value):
        cleaned = sanitize_plain_text(value)
        if not cleaned:
            raise serializers.ValidationError('Company name cannot be blank.')
        return cleaned

    def validate_contact_person(self, value):
        return sanitize_plain_text(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        company_name = (
            attrs.get('company_name')
            if 'company_name' in attrs
            else getattr(self.instance, 'company_name', None)
        )
        if tenant is not None and company_name:
            qs = Supplier.objects.filter(tenant=tenant, company_name=company_name)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'company_name': 'A supplier with this company name already exists for this tenant.'}
                )
        return attrs



class MedicineCategorySerializer(serializers.ModelSerializer):
    """Serializer for tenant-scoped medicine categories."""

    class Meta:
        model = MedicineCategory
        fields = ['id', 'tenant', 'name', 'description', 'is_active']
        read_only_fields = ['id']

    def validate_name(self, value):
        cleaned = sanitize_plain_text(value)
        if not cleaned:
            raise serializers.ValidationError('Category name cannot be blank.')
        return cleaned

    def validate_description(self, value):
        return sanitize_plain_text(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        name = attrs.get('name') if 'name' in attrs else getattr(self.instance, 'name', None)
        if tenant is not None and name:
            qs = MedicineCategory.objects.filter(tenant=tenant, name__iexact=name)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'name': 'A category with this name already exists for this tenant.'}
                )
        return attrs



class MedicineSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for tenant medicines, exposing category and live stock status."""

    tenant_scoped_fields = ('category',)
    category_name = serializers.CharField(source='category.name', read_only=True, default=None)
    total_available_qty = serializers.SerializerMethodField(read_only=True)
    stock_status = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = Medicine
        fields = [
            'id',
            'tenant',
            'category',
            'category_name',
            'brand_name',
            'generic_name',
            'strength',
            'dosage_form',
            'manufacturer',
            'barcode',
            'reorder_threshold',
            'requires_prescription',
            'total_available_qty',
            'stock_status',
        ]
        read_only_fields = ['id', 'category_name', 'total_available_qty', 'stock_status']

    def _compute_total_available_qty(self, obj) -> int:
        cached = getattr(obj, '_cached_total_available_qty', None)
        if cached is not None:
            return cached
        today = timezone.localdate()
        prefetched = getattr(obj, '_prefetched_objects_cache', {})
        if 'stock_batches' in prefetched:
            total = sum(
                int(b.available_qty or 0)
                for b in prefetched['stock_batches']
                if b.expiry_date and b.expiry_date >= today
            )
        else:
            agg = obj.stock_batches.filter(expiry_date__gte=today).aggregate(
                total=Sum('available_qty')
            )
            total = int(agg['total'] or 0)
        obj._cached_total_available_qty = total
        return total

    def get_total_available_qty(self, obj) -> int:
        return self._compute_total_available_qty(obj)

    def get_stock_status(self, obj) -> str:
        total = self._compute_total_available_qty(obj)
        if total <= 0:
            return 'OUT_OF_STOCK'
        if total <= obj.reorder_threshold:
            return 'LOW_STOCK'
        return 'IN_STOCK'

    def validate_brand_name(self, value):
        cleaned = sanitize_plain_text(value)
        if not cleaned:
            raise serializers.ValidationError('Brand name cannot be blank.')
        return cleaned

    def validate_generic_name(self, value):
        return sanitize_plain_text(value)

    def validate_manufacturer(self, value):
        return sanitize_plain_text(value)

    def validate_barcode(self, value):
        if value is not None and value.strip() == '':
            return None
        return value.strip() if isinstance(value, str) else value

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        barcode = attrs.get('barcode') if 'barcode' in attrs else getattr(self.instance, 'barcode', None)
        if tenant is not None and barcode:
            qs = Medicine.objects.filter(tenant=tenant, barcode=barcode)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'barcode': 'A medicine with this barcode already exists for this tenant.'}
                )
        return attrs



class StockBatchSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for branch inventory batches with POS lookup metadata."""

    tenant_scoped_fields = ('branch', 'medicine', 'rack', 'supplier')
    branch_scoped_fields = ('rack',)

    available_qty = serializers.IntegerField(min_value=0, required=False)
    medicine_name = serializers.CharField(source='medicine.brand_name', read_only=True)
    generic_name = serializers.CharField(source='medicine.generic_name', read_only=True)
    rack_location = serializers.CharField(source='rack.location_label', read_only=True, default=None)
    rack_zone = serializers.CharField(source='rack.zone_label', read_only=True, default=None)
    supplier_name = serializers.CharField(source='supplier.company_name', read_only=True, default=None)
    is_expired = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = StockBatch
        fields = [
            'id',
            'tenant',
            'branch',
            'medicine',
            'medicine_name',
            'generic_name',
            'rack',
            'rack_location',
            'rack_zone',
            'supplier',
            'supplier_name',
            'batch_number',
            'initial_qty',
            'available_qty',
            'purchase_price',
            'selling_price',
            'mfg_date',
            'expiry_date',
            'is_expired',
        ]
        read_only_fields = [
            'id',
            'medicine_name',
            'generic_name',
            'rack_location',
            'rack_zone',
            'supplier_name',
            'is_expired',
        ]

    def get_is_expired(self, obj) -> bool:
        return obj.expiry_date < timezone.localdate()

    def validate(self, attrs):
        attrs = super().validate(attrs)
        initial_qty = (
            attrs.get('initial_qty')
            if 'initial_qty' in attrs
            else getattr(self.instance, 'initial_qty', None)
        )
        if self.instance is None and 'available_qty' not in attrs and initial_qty is not None:
            attrs['available_qty'] = initial_qty

        available_qty = (
            attrs.get('available_qty')
            if 'available_qty' in attrs
            else getattr(self.instance, 'available_qty', None)
        )
        if initial_qty is not None and available_qty is not None and available_qty > initial_qty:
            raise serializers.ValidationError(
                {'available_qty': 'Available quantity cannot exceed initial quantity.'}
            )

        mfg_date = (
            attrs.get('mfg_date')
            if 'mfg_date' in attrs
            else getattr(self.instance, 'mfg_date', None)
        )
        expiry_date = (
            attrs.get('expiry_date')
            if 'expiry_date' in attrs
            else getattr(self.instance, 'expiry_date', None)
        )
        if mfg_date is not None and expiry_date is not None and expiry_date <= mfg_date:
            raise serializers.ValidationError(
                {'expiry_date': 'Expiry date must be after the manufacturing date.'}
            )

        branch = attrs.get('branch') if 'branch' in attrs else getattr(self.instance, 'branch', None)
        medicine = (
            attrs.get('medicine')
            if 'medicine' in attrs
            else getattr(self.instance, 'medicine', None)
        )
        batch_number = (
            attrs.get('batch_number')
            if 'batch_number' in attrs
            else getattr(self.instance, 'batch_number', None)
        )
        if branch is not None and medicine is not None and batch_number:
            qs = StockBatch.objects.filter(
                branch=branch,
                medicine=medicine,
                batch_number=batch_number,
            )
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'batch_number': 'This batch number already exists for this medicine in this branch.'}
                )

        return attrs



class SaleItemSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Read/standalone serializer for POS sale line items including rack location."""

    tenant_scoped_fields = ('sale_order', 'batch')
    medicine_name = serializers.CharField(source='batch.medicine.brand_name', read_only=True)
    batch_number = serializers.CharField(source='batch.batch_number', read_only=True)
    rack_location = serializers.CharField(
        source='batch.rack.location_label', read_only=True, default=None
    )

    class Meta:
        model = SaleItem
        fields = [
            'id',
            'tenant',
            'sale_order',
            'batch',
            'medicine_name',
            'batch_number',
            'rack_location',
            'quantity',
            'unit_price',
            'line_total',
        ]
        read_only_fields = ['id', 'medicine_name', 'batch_number', 'rack_location']


class SaleItemWriteSerializer(serializers.Serializer):
    """Write-only input schema for POS sale items inside SalesOrderSerializer."""

    batch = serializers.PrimaryKeyRelatedField(queryset=StockBatch.objects.all())
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal('0.00'),
        required=False,
    )


class SalesOrderSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Atomic POS sales serializer that locks batches, verifies stock/expiry, and deducts inventory."""

    tenant_scoped_fields = ('branch', 'patient', 'prescription', 'e_prescription', 'cashier_user')

    items = SaleItemWriteSerializer(many=True, write_only=True, required=False)
    line_items = SaleItemSerializer(source='items', many=True, read_only=True)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True, default='')
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default='')
    cashier_name = serializers.SerializerMethodField()
    order_source = serializers.SerializerMethodField()
    payment_breakdown = serializers.JSONField(required=False)
    paid_amount = serializers.DecimalField(
        max_digits=12,
        decimal_places=2,
        min_value=Decimal('0.00'),
        required=False,
    )
    due_amount = serializers.SerializerMethodField()
    fulfillment_status_label = serializers.SerializerMethodField()
    tracking_timeline = serializers.SerializerMethodField()
    returned_total = serializers.SerializerMethodField()
    returned_qty_by_item = serializers.SerializerMethodField()

    class Meta:
        model = SalesOrder
        fields = [
            'id',
            'tenant',
            'branch',
            'branch_name',
            'patient',
            'patient_name',
            'prescription',
            'e_prescription',
            'cashier_user',
            'cashier_name',
            'invoice_no',
            'order_source',
            'subtotal',
            'discount_amount',
            'tax_amount',
            'net_total',
            'paid_amount',
            'due_amount',
            'payment_method',
            'payment_status',
            'payment_breakdown',
            'fulfillment_status',
            'fulfillment_status_label',
            'delivery_note',
            'status_updated_at',
            'tracking_timeline',
            'returned_total',
            'returned_qty_by_item',
            'created_at',
            'items',
            'line_items',
        ]
        read_only_fields = [
            'id',
            'subtotal',
            'net_total',
            'due_amount',
            'fulfillment_status_label',
            'status_updated_at',
            'tracking_timeline',
            'returned_total',
            'returned_qty_by_item',
            'created_at',
            'line_items',
        ]

    def get_due_amount(self, obj) -> str:
        return str(obj.due_amount.quantize(Decimal('0.01')))

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['paid_amount'] = str(instance.effective_paid_amount.quantize(Decimal('0.01')))
        return data

    def get_fulfillment_status_label(self, obj) -> str:
        label, _ = build_order_tracking_timeline(obj)
        return label

    def get_tracking_timeline(self, obj) -> list[dict[str, str]]:
        _, timeline = build_order_tracking_timeline(obj)
        return timeline

    def get_returned_total(self, obj) -> str:
        total = sum(
            (Decimal(str(r.total_refund or 0)) for r in obj.returns.all()),
            Decimal('0.00'),
        )
        return str(total.quantize(Decimal('0.01')))

    def get_returned_qty_by_item(self, obj) -> dict:
        counts: dict[str, int] = {}
        for item in obj.items.all():
            qty = sum(int(ri.quantity or 0) for ri in item.return_items.all())
            if qty > 0:
                counts[str(item.id)] = qty
        return counts

    def get_cashier_name(self, obj) -> str:
        user = getattr(obj, 'cashier_user', None)
        if not user:
            return ''
        return getattr(user, 'full_name', '') or getattr(user, 'email', '')

    def get_order_source(self, obj) -> str:
        invoice = (getattr(obj, 'invoice_no', '') or '').upper()
        return 'ONLINE' if invoice.startswith('WEB-') else 'COUNTER'

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is None:
            items = attrs.get('items')
            if not items:
                raise serializers.ValidationError(
                    {'items': 'At least one sale item is required to create a sales order.'}
                )

        patient = attrs.get('patient') if 'patient' in attrs else getattr(self.instance, 'patient', None)
        prescription = (
            attrs.get('prescription')
            if 'prescription' in attrs
            else getattr(self.instance, 'prescription', None)
        )
        e_prescription = (
            attrs.get('e_prescription')
            if 'e_prescription' in attrs
            else getattr(self.instance, 'e_prescription', None)
        )
        if patient is not None and prescription is not None and prescription.patient_id != patient.id:
            raise serializers.ValidationError(
                {'prescription': 'Prescription does not belong to the selected patient.'}
            )
        if patient is not None and e_prescription is not None and e_prescription.patient_id != patient.id:
            raise serializers.ValidationError(
                {'e_prescription': 'E-prescription does not belong to the selected patient.'}
            )

        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        invoice_no = (
            attrs.get('invoice_no')
            if 'invoice_no' in attrs
            else getattr(self.instance, 'invoice_no', None)
        )
        if tenant is not None and invoice_no:
            qs = SalesOrder.objects.filter(tenant=tenant, invoice_no=invoice_no)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'invoice_no': 'An invoice with this number already exists for this tenant.'}
                )

        return attrs


    def create(self, validated_data):
        raw_items = validated_data.pop('items')
        tenant = validated_data['tenant']
        branch = validated_data['branch']
        discount_amount = validated_data.get('discount_amount', Decimal('0.00'))
        tax_amount = validated_data.get('tax_amount', Decimal('0.00'))
        today = timezone.localdate()

        batch_ids = list({item['batch'].id for item in raw_items})

        with transaction.atomic():
            locked_batches = {
                batch.id: batch
                for batch in StockBatch.objects.select_for_update(of=('self',))
                .select_related('medicine')
                .filter(id__in=batch_ids)
            }

            requested_by_batch = defaultdict(int)
            for item in raw_items:
                batch_id = item['batch'].id
                batch = locked_batches.get(batch_id)
                if batch is None:
                    raise serializers.ValidationError({'items': f'Stock batch {batch_id} not found.'})
                if batch.tenant_id != tenant.id or batch.branch_id != branch.id:
                    raise serializers.ValidationError(
                        {'items': f'Batch {batch.batch_number} does not belong to this tenant/branch.'}
                    )
                if batch.expiry_date < today:
                    raise serializers.ValidationError(
                        {'items': f'Batch {batch.batch_number} ({batch.medicine.brand_name}) is expired.'}
                    )
                requested_by_batch[batch_id] += item['quantity']

            for batch_id, total_qty in requested_by_batch.items():
                batch = locked_batches[batch_id]
                if batch.available_qty < total_qty:
                    raise serializers.ValidationError(
                        {
                            'items': (
                                f'Insufficient stock for {batch.medicine.brand_name} '
                                f'(batch {batch.batch_number}): available {batch.available_qty}, '
                                f'requested {total_qty}.'
                            )
                        }
                    )

            subtotal = Decimal('0.00')
            sale_item_specs = []
            for item in raw_items:
                batch = locked_batches[item['batch'].id]
                qty = item['quantity']
                unit_price = (
                    item['unit_price']
                    if item.get('unit_price') is not None
                    else batch.selling_price
                )
                line_total = (unit_price * qty).quantize(Decimal('0.01'))
                subtotal += line_total
                sale_item_specs.append((batch, qty, unit_price, line_total))

            if discount_amount > subtotal:
                raise serializers.ValidationError(
                    {'discount_amount': 'Discount amount cannot exceed subtotal.'}
                )

            net_total = (subtotal - discount_amount + tax_amount).quantize(Decimal('0.01'))
            validated_data['subtotal'] = subtotal
            validated_data['net_total'] = net_total

            pay_st = validated_data.get('payment_status', SalesOrder.PaymentStatus.PAID)
            raw_paid = validated_data.get('paid_amount', None)
            if pay_st == SalesOrder.PaymentStatus.PARTIAL:
                if not validated_data.get('patient'):
                    raise serializers.ValidationError(
                        {'patient': 'Select a customer/patient to record a partial/baki credit sale.'}
                    )
                paid_val = Decimal(
                    str(raw_paid if raw_paid is not None else '0.00')
                ).quantize(Decimal('0.01'))
                if paid_val < Decimal('0.00') or paid_val >= net_total:
                    raise serializers.ValidationError(
                        {
                            'paid_amount': (
                                'Partial payment amount must be between 0.00 and less than net payable.'
                            )
                        }
                    )
                validated_data['paid_amount'] = paid_val
            elif pay_st == SalesOrder.PaymentStatus.PAID:
                if raw_paid is None or Decimal(str(raw_paid)) == Decimal('0.00'):
                    validated_data['paid_amount'] = net_total
                else:
                    validated_data['paid_amount'] = min(
                        Decimal(str(raw_paid)).quantize(Decimal('0.01')),
                        net_total,
                    )
            else:
                validated_data['paid_amount'] = min(
                    Decimal(str(raw_paid if raw_paid is not None else '0.00')).quantize(
                        Decimal('0.01')
                    ),
                    net_total,
                )

            if 'fulfillment_status' not in validated_data or not validated_data.get('fulfillment_status'):
                inv_upper = str(validated_data.get('invoice_no') or '').upper()
                if not inv_upper.startswith('WEB-') and pay_st in (
                    SalesOrder.PaymentStatus.PAID,
                    SalesOrder.PaymentStatus.PARTIAL,
                ):
                    validated_data['fulfillment_status'] = SalesOrder.FulfillmentStatus.DELIVERED
                else:
                    validated_data['fulfillment_status'] = SalesOrder.FulfillmentStatus.PENDING
            validated_data['status_updated_at'] = timezone.now()

            order = SalesOrder.objects.create(**validated_data)

            for batch_id, total_qty in requested_by_batch.items():
                batch = locked_batches[batch_id]
                batch.available_qty -= total_qty
                batch.save(update_fields=['available_qty'])

            SaleItem.objects.bulk_create(
                [
                    SaleItem(
                        tenant=tenant,
                        sale_order=order,
                        batch=batch,
                        quantity=qty,
                        unit_price=unit_price,
                        line_total=line_total,
                    )
                    for batch, qty, unit_price, line_total in sale_item_specs
                ]
            )

        return order


class SalesReturnItemSerializer(serializers.ModelSerializer):
    """Read serializer for returned line items within a credit note."""

    medicine_name = serializers.CharField(source='batch.medicine.brand_name', read_only=True)
    batch_number = serializers.CharField(source='batch.batch_number', read_only=True)
    rack_location = serializers.CharField(
        source='batch.rack.location_label', read_only=True, default=None
    )

    class Meta:
        model = SalesReturnItem
        fields = [
            'id',
            'sale_item',
            'batch',
            'medicine_name',
            'batch_number',
            'rack_location',
            'quantity',
            'unit_price',
            'line_refund',
            'restocked',
        ]
        read_only_fields = fields


class SalesReturnItemWriteSerializer(serializers.Serializer):
    """Write-only input schema for returning units of a SaleItem."""

    sale_item = serializers.PrimaryKeyRelatedField(queryset=SaleItem.objects.all())
    quantity = serializers.IntegerField(min_value=1)


class SalesReturnSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Atomic customer return / credit note serializer that restocks batches and updates invoice status."""

    tenant_scoped_fields = ('branch', 'sale_order', 'processed_by')

    items = SalesReturnItemWriteSerializer(many=True, write_only=True)
    line_items = SalesReturnItemSerializer(source='items', many=True, read_only=True)
    credit_note_no = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=''
    )
    invoice_no = serializers.CharField(source='sale_order.invoice_no', read_only=True)
    patient_name = serializers.CharField(
        source='sale_order.patient.full_name', read_only=True, default=''
    )
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default='')
    processed_by_name = serializers.SerializerMethodField()
    branch = serializers.PrimaryKeyRelatedField(
        queryset=StockBatch._meta.get_field('branch').related_model.objects.all(),
        required=False,
    )

    class Meta:
        model = SalesReturn
        validators = []
        fields = [
            'id',
            'tenant',
            'branch',
            'branch_name',
            'sale_order',
            'invoice_no',
            'patient_name',
            'processed_by',
            'processed_by_name',
            'credit_note_no',
            'reason',
            'refund_method',
            'restock_items',
            'total_refund',
            'created_at',
            'items',
            'line_items',
        ]
        read_only_fields = [
            'id',
            'branch_name',
            'invoice_no',
            'patient_name',
            'processed_by_name',
            'total_refund',
            'created_at',
            'line_items',
        ]

    def get_processed_by_name(self, obj) -> str:
        user = getattr(obj, 'processed_by', None)
        if not user:
            return ''
        return getattr(user, 'full_name', '') or getattr(user, 'email', '')

    def validate(self, attrs):
        sale_order = attrs.get('sale_order')
        if sale_order is not None and not attrs.get('branch'):
            attrs['branch'] = sale_order.branch

        attrs = super().validate(attrs)
        items = attrs.get('items')
        if not items:
            raise serializers.ValidationError({'items': 'Select at least one item to return.'})

        tenant = attrs.get('tenant')
        branch = attrs.get('branch')
        if sale_order is not None:
            if branch is not None and branch.id != sale_order.branch_id:
                raise serializers.ValidationError(
                    {'branch': 'Return branch must match the original sales order branch.'}
                )
            if sale_order.payment_status == SalesOrder.PaymentStatus.CANCELLED:
                raise serializers.ValidationError(
                    {'sale_order': 'Cancelled orders cannot be returned.'}
                )
            for item in items:
                sale_item = item['sale_item']
                if sale_item.sale_order_id != sale_order.id:
                    raise serializers.ValidationError(
                        {'items': 'All return items must belong to the selected sales order.'}
                    )

        credit_note_no = (attrs.get('credit_note_no') or '').strip()
        if not credit_note_no:
            credit_note_no = f'CN-{timezone.localdate().strftime("%Y%m%d")}-{uuid.uuid4().hex[:4].upper()}'
        attrs['credit_note_no'] = credit_note_no

        if tenant is not None and SalesReturn.objects.filter(
            tenant=tenant, credit_note_no=credit_note_no
        ).exists():
            raise serializers.ValidationError(
                {'credit_note_no': 'This credit note number already exists.'}
            )
        return attrs


    def create(self, validated_data):
        raw_items = validated_data.pop('items')
        tenant = validated_data['tenant']
        sale_order = validated_data['sale_order']
        restock_items = validated_data.get('restock_items', True)

        requested_by_item = defaultdict(int)
        for entry in raw_items:
            requested_by_item[entry['sale_item'].id] += int(entry['quantity'])

        with transaction.atomic():
            locked_order = SalesOrder.objects.select_for_update().get(pk=sale_order.pk)
            locked_sale_items = {
                si.id: si
                for si in SaleItem.objects.select_for_update(of=('self',))
                .select_related('batch__medicine')
                .filter(sale_order=locked_order)
            }

            already_returned = defaultdict(int)
            for si_id, qty_sum in (
                SalesReturnItem.objects.filter(sale_item__sale_order=locked_order)
                .values_list('sale_item_id')
                .annotate(total=Sum('quantity'))
            ):
                already_returned[si_id] = int(qty_sum or 0)

            batch_ids = list({locked_sale_items[si_id].batch_id for si_id in requested_by_item if si_id in locked_sale_items})
            locked_batches = StockBatch.objects.select_for_update().in_bulk(batch_ids)

            total_refund = Decimal('0.00')
            return_item_specs = []
            for si_id, qty in requested_by_item.items():
                si = locked_sale_items.get(si_id)
                if si is None:
                    raise serializers.ValidationError({'items': f'Sale item {si_id} not found on order.'})
                remaining_returnable = si.quantity - already_returned[si_id]
                if qty > remaining_returnable:
                    raise serializers.ValidationError(
                        {
                            'items': (
                                f'Cannot return {qty} unit(s) of {si.batch.medicine.brand_name}: '
                                f'only {remaining_returnable} unit(s) remain returnable.'
                            )
                        }
                    )
                line_refund = (si.unit_price * qty).quantize(Decimal('0.01'))
                total_refund += line_refund
                return_item_specs.append((si, locked_batches[si.batch_id], qty, si.unit_price, line_refund))

            validated_data['total_refund'] = total_refund.quantize(Decimal('0.01'))
            sales_return = SalesReturn.objects.create(**validated_data)

            if restock_items:
                for _si, batch, qty, _up, _lr in return_item_specs:
                    batch.available_qty = min(batch.initial_qty, batch.available_qty + qty)
                    batch.save(update_fields=['available_qty'])

            SalesReturnItem.objects.bulk_create(
                [
                    SalesReturnItem(
                        tenant=tenant,
                        sales_return=sales_return,
                        sale_item=si,
                        batch=batch,
                        quantity=qty,
                        unit_price=unit_price,
                        line_refund=line_refund,
                        restocked=bool(restock_items),
                    )
                    for si, batch, qty, unit_price, line_refund in return_item_specs
                ]
            )

            total_sold_units = sum(int(si.quantity) for si in locked_sale_items.values())
            total_returned_units = sum(already_returned.values()) + sum(requested_by_item.values())
            if total_returned_units >= total_sold_units:
                locked_order.payment_status = SalesOrder.PaymentStatus.REFUNDED
                locked_order.save(update_fields=['payment_status'])
            elif locked_order.payment_status == SalesOrder.PaymentStatus.PAID:
                locked_order.payment_status = SalesOrder.PaymentStatus.PARTIAL
                locked_order.save(update_fields=['payment_status'])

        return sales_return


class StockAdjustmentSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Atomic stock adjustment serializer for expiry write-offs, damage, lost stock, recount, & supplier debit notes."""

    tenant_scoped_fields = ('branch', 'batch', 'supplier', 'adjusted_by')
    branch_scoped_fields = ('batch',)

    medicine_name = serializers.CharField(source='batch.medicine.brand_name', read_only=True)
    generic_name = serializers.CharField(source='batch.medicine.generic_name', read_only=True)
    batch_number = serializers.CharField(source='batch.batch_number', read_only=True)
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default='')
    supplier_name = serializers.CharField(
        source='supplier.company_name', read_only=True, default=None
    )
    adjusted_by_name = serializers.SerializerMethodField()
    branch = serializers.PrimaryKeyRelatedField(
        queryset=StockBatch._meta.get_field('branch').related_model.objects.all(),
        required=False,
    )

    class Meta:
        model = StockAdjustment
        fields = [
            'id',
            'tenant',
            'branch',
            'branch_name',
            'batch',
            'medicine_name',
            'generic_name',
            'batch_number',
            'supplier',
            'supplier_name',
            'adjusted_by',
            'adjusted_by_name',
            'adjustment_type',
            'quantity',
            'unit_cost',
            'total_loss_value',
            'debit_note_no',
            'reason',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'branch_name',
            'medicine_name',
            'generic_name',
            'batch_number',
            'supplier_name',
            'adjusted_by_name',
            'unit_cost',
            'total_loss_value',
            'created_at',
        ]

    def get_adjusted_by_name(self, obj) -> str:
        user = getattr(obj, 'adjusted_by', None)
        if not user:
            return ''
        return getattr(user, 'full_name', '') or getattr(user, 'email', '')

    def validate(self, attrs):
        batch = attrs.get('batch')
        if batch is not None and not attrs.get('branch'):
            attrs['branch'] = batch.branch
        if batch is not None and not attrs.get('supplier') and batch.supplier:
            attrs['supplier'] = batch.supplier

        attrs = super().validate(attrs)

        adj_type = attrs.get('adjustment_type', StockAdjustment.AdjustmentType.DAMAGED)
        debit_note = (attrs.get('debit_note_no') or '').strip()
        if adj_type == StockAdjustment.AdjustmentType.SUPPLIER_RETURN and not debit_note:
            attrs['debit_note_no'] = (
                f'DN-{timezone.localdate().strftime("%Y%m%d")}-{uuid.uuid4().hex[:4].upper()}'
            )
        return attrs


    def create(self, validated_data):
        batch = validated_data['batch']
        qty = int(validated_data['quantity'])
        adj_type = validated_data['adjustment_type']

        with transaction.atomic():
            locked_batch = (
                StockBatch.objects.select_for_update(of=('self',))
                .select_related('medicine')
                .get(pk=batch.pk)
            )
            if adj_type == StockAdjustment.AdjustmentType.RECOUNT_IN:
                locked_batch.available_qty += qty
                if locked_batch.available_qty > locked_batch.initial_qty:
                    locked_batch.initial_qty = locked_batch.available_qty
                locked_batch.save(update_fields=['available_qty', 'initial_qty'])
            else:
                if locked_batch.available_qty < qty:
                    raise serializers.ValidationError(
                        {
                            'quantity': (
                                f'Cannot adjust {qty} unit(s) from batch {locked_batch.batch_number}: '
                                f'only {locked_batch.available_qty} unit(s) available.'
                            )
                        }
                    )
                locked_batch.available_qty -= qty
                locked_batch.save(update_fields=['available_qty'])

            unit_cost = locked_batch.purchase_price
            total_loss = (unit_cost * qty).quantize(Decimal('0.01'))
            validated_data['unit_cost'] = unit_cost
            validated_data['total_loss_value'] = total_loss
            return StockAdjustment.objects.create(**validated_data)


class StockTransferSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for inter-branch stock transfer requests and lifecycle status metadata."""

    tenant_scoped_fields = (
        'source_branch',
        'destination_branch',
        'source_batch',
        'destination_batch',
        'medicine',
    )

    transfer_no = serializers.CharField(
        max_length=100, required=False, allow_blank=True, default=''
    )
    source_branch_name = serializers.CharField(source='source_branch.branch_name', read_only=True)
    destination_branch_name = serializers.CharField(
        source='destination_branch.branch_name', read_only=True
    )
    medicine_name = serializers.CharField(source='medicine.brand_name', read_only=True)
    batch_number = serializers.CharField(source='source_batch.batch_number', read_only=True)
    medicine = serializers.PrimaryKeyRelatedField(queryset=Medicine.objects.all(), required=False)

    class Meta:
        model = StockTransfer
        validators = []
        fields = [
            'id',
            'tenant',
            'transfer_no',
            'source_branch',
            'source_branch_name',
            'destination_branch',
            'destination_branch_name',
            'source_batch',
            'destination_batch',
            'batch_number',
            'medicine',
            'medicine_name',
            'quantity',
            'status',
            'notes',
            'requested_by',
            'dispatched_by',
            'received_by',
            'requested_at',
            'dispatched_at',
            'received_at',
        ]
        read_only_fields = [
            'id',
            'source_branch_name',
            'destination_branch_name',
            'batch_number',
            'medicine_name',
            'destination_batch',
            'requested_by',
            'dispatched_by',
            'received_by',
            'requested_at',
            'dispatched_at',
            'received_at',
        ]

    def validate(self, attrs):
        source_batch = attrs.get('source_batch') or getattr(self.instance, 'source_batch', None)
        if source_batch is not None and not attrs.get('medicine'):
            attrs['medicine'] = source_batch.medicine
        if source_batch is not None and not attrs.get('source_branch'):
            attrs['source_branch'] = source_batch.branch

        attrs = super().validate(attrs)

        source_branch = attrs.get('source_branch') or getattr(self.instance, 'source_branch', None)
        dest_branch = attrs.get('destination_branch') or getattr(
            self.instance, 'destination_branch', None
        )
        if source_branch and dest_branch and source_branch.id == dest_branch.id:
            raise serializers.ValidationError(
                {'destination_branch': 'Destination branch must be different from source branch.'}
            )
        if source_batch and source_branch and source_batch.branch_id != source_branch.id:
            raise serializers.ValidationError(
                {'source_batch': 'Source batch does not belong to the selected source branch.'}
            )

        qty = attrs.get('quantity', getattr(self.instance, 'quantity', 0))
        if self.instance is None and source_batch and qty > source_batch.available_qty:
            raise serializers.ValidationError(
                {
                    'quantity': (
                        f'Only {source_batch.available_qty} unit(s) available in source batch '
                        f'{source_batch.batch_number}.'
                    )
                }
            )

        if self.instance is None:
            transfer_no = (attrs.get('transfer_no') or '').strip()
            if not transfer_no:
                transfer_no = f'TRF-{timezone.localdate().strftime("%Y%m%d")}-{uuid.uuid4().hex[:4].upper()}'
            attrs['transfer_no'] = transfer_no
            tenant = attrs.get('tenant')
            if tenant and StockTransfer.objects.filter(
                tenant=tenant, transfer_no=transfer_no
            ).exists():
                raise serializers.ValidationError(
                    {'transfer_no': 'A transfer with this reference number already exists.'}
                )

        return attrs


class OperatingExpenseSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for branch/tenant operating expenses (rent, utilities, salaries, misc)."""

    tenant_scoped_fields = ('branch', 'recorded_by')
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default='All / HQ')
    tenant_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True, default='')
    recorded_by_name = serializers.SerializerMethodField()
    category_label = serializers.CharField(source='get_category_display', read_only=True)

    class Meta:
        model = OperatingExpense
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'branch',
            'branch_name',
            'category',
            'category_label',
            'title',
            'amount',
            'expense_date',
            'payment_method',
            'reference_no',
            'notes',
            'recorded_by',
            'recorded_by_name',
            'created_at',
        ]
        read_only_fields = ['id', 'tenant_name', 'branch_name', 'recorded_by_name', 'category_label', 'created_at']

    def get_recorded_by_name(self, obj) -> str:
        user = getattr(obj, 'recorded_by', None)
        return (getattr(user, 'full_name', '') or getattr(user, 'email', '')) if user else ''

    def validate(self, attrs):
        attrs = super().validate(attrs)
        for field_name in ('title', 'reference_no', 'notes'):
            if field_name in attrs and attrs[field_name] is not None:
                attrs[field_name] = sanitize_plain_text(attrs[field_name])
        return attrs


class SupplierPaymentSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for supplier invoice settlement disbursements."""

    tenant_scoped_fields = ('supplier', 'supplier_invoice', 'paid_by')
    paid_by_name = serializers.SerializerMethodField()
    invoice_no = serializers.CharField(source='supplier_invoice.invoice_no', read_only=True)
    supplier_name = serializers.CharField(source='supplier.company_name', read_only=True)

    class Meta:
        model = SupplierPayment
        fields = [
            'id',
            'tenant',
            'supplier',
            'supplier_name',
            'supplier_invoice',
            'invoice_no',
            'amount',
            'payment_method',
            'payment_date',
            'reference_no',
            'notes',
            'paid_by',
            'paid_by_name',
            'created_at',
        ]
        read_only_fields = ['id', 'supplier_name', 'invoice_no', 'paid_by_name', 'created_at']

    def get_paid_by_name(self, obj) -> str:
        user = getattr(obj, 'paid_by', None)
        return (getattr(user, 'full_name', '') or getattr(user, 'email', '')) if user else ''


class SupplierInvoiceSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for supplier payable bills with aging bucket computation."""

    tenant_scoped_fields = ('branch', 'supplier', 'stock_batch', 'created_by')
    supplier_name = serializers.CharField(source='supplier.company_name', read_only=True)
    supplier_phone = serializers.CharField(source='supplier.phone', read_only=True, default='')
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default='Main Branch')
    tenant_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True, default='')
    due_amount = serializers.SerializerMethodField()
    days_overdue = serializers.SerializerMethodField()
    aging_bucket = serializers.SerializerMethodField()
    payments = SupplierPaymentSerializer(many=True, read_only=True)
    invoice_no = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')

    class Meta:
        model = SupplierInvoice
        validators = []
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'branch',
            'branch_name',
            'supplier',
            'supplier_name',
            'supplier_phone',
            'stock_batch',
            'invoice_no',
            'invoice_date',
            'due_date',
            'total_amount',
            'paid_amount',
            'due_amount',
            'status',
            'days_overdue',
            'aging_bucket',
            'notes',
            'created_by',
            'payments',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'tenant_name',
            'branch_name',
            'supplier_name',
            'supplier_phone',
            'due_amount',
            'days_overdue',
            'aging_bucket',
            'payments',
            'created_at',
        ]

    def get_due_amount(self, obj) -> str:
        return str(obj.due_amount)

    def get_days_overdue(self, obj) -> int:
        if obj.status == SupplierInvoice.Status.PAID or obj.due_amount <= Decimal('0.00'):
            return 0
        today = timezone.localdate()
        return max(0, (today - obj.due_date).days)

    def get_aging_bucket(self, obj) -> str:
        if obj.status == SupplierInvoice.Status.PAID or obj.due_amount <= Decimal('0.00'):
            return 'PAID'
        days = self.get_days_overdue(obj)
        if days <= 30:
            return '0-30'
        if days <= 60:
            return '31-60'
        if days <= 90:
            return '61-90'
        return '90+'

    def validate(self, attrs):
        attrs = super().validate(attrs)
        total_amount = Decimal(str(attrs.get('total_amount', getattr(self.instance, 'total_amount', 0)) or 0))
        paid_amount = Decimal(str(attrs.get('paid_amount', getattr(self.instance, 'paid_amount', 0)) or 0))
        if paid_amount > total_amount:
            raise serializers.ValidationError({'paid_amount': 'Paid amount cannot exceed total invoice amount.'})
        if paid_amount <= Decimal('0.00'):
            attrs['status'] = SupplierInvoice.Status.UNPAID
        elif paid_amount < total_amount:
            attrs['status'] = SupplierInvoice.Status.PARTIAL
        else:
            attrs['status'] = SupplierInvoice.Status.PAID

        if self.instance is None:
            invoice_no = (attrs.get('invoice_no') or '').strip()
            if not invoice_no:
                invoice_no = f'SUP-{timezone.localdate().strftime("%Y%m%d")}-{uuid.uuid4().hex[:4].upper()}'
            attrs['invoice_no'] = invoice_no
            tenant = attrs.get('tenant')
            if tenant and SupplierInvoice.objects.filter(tenant=tenant, invoice_no=invoice_no).exists():
                raise serializers.ValidationError(
                    {'invoice_no': 'A supplier invoice with this number already exists.'}
                )
        return attrs


class PatientDuePaymentSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for customer Baki / credit settlement receipts."""

    tenant_scoped_fields = ('branch', 'patient', 'sale_order', 'received_by')
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    invoice_no = serializers.CharField(source='sale_order.invoice_no', read_only=True)
    received_by_name = serializers.SerializerMethodField()

    class Meta:
        model = PatientDuePayment
        fields = [
            'id',
            'tenant',
            'branch',
            'patient',
            'patient_name',
            'sale_order',
            'invoice_no',
            'amount',
            'payment_method',
            'payment_date',
            'reference_no',
            'notes',
            'received_by',
            'received_by_name',
            'created_at',
        ]
        read_only_fields = ['id', 'patient_name', 'invoice_no', 'received_by_name', 'created_at']

    def get_received_by_name(self, obj) -> str:
        user = getattr(obj, 'received_by', None)
        return (getattr(user, 'full_name', '') or getattr(user, 'email', '')) if user else ''


class CashierShiftCloseSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for cashier shift cash drawer closings (Z-reports)."""

    tenant_scoped_fields = ('branch', 'cashier_user', 'closed_by')
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True)
    tenant_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True, default='')
    cashier_name = serializers.SerializerMethodField()
    closed_by_name = serializers.SerializerMethodField()

    class Meta:
        model = CashierShiftClose
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'branch',
            'branch_name',
            'cashier_user',
            'cashier_name',
            'closed_by',
            'closed_by_name',
            'shift_date',
            'shift_label',
            'opening_cash',
            'cash_sales_total',
            'card_sales_total',
            'mobile_sales_total',
            'baki_due_total',
            'baki_collected_cash',
            'cash_refunds_total',
            'cash_expenses_total',
            'expected_cash',
            'actual_cash',
            'variance',
            'orders_count',
            'notes',
            'closed_at',
        ]
        read_only_fields = [
            'id',
            'tenant_name',
            'branch_name',
            'cashier_name',
            'closed_by_name',
            'cash_sales_total',
            'card_sales_total',
            'mobile_sales_total',
            'baki_due_total',
            'baki_collected_cash',
            'cash_refunds_total',
            'cash_expenses_total',
            'expected_cash',
            'variance',
            'orders_count',
            'closed_at',
        ]

    def get_cashier_name(self, obj) -> str:
        user = getattr(obj, 'cashier_user', None)
        return (getattr(user, 'full_name', '') or getattr(user, 'email', '')) if user else ''

    def get_closed_by_name(self, obj) -> str:
        user = getattr(obj, 'closed_by', None)
        return (getattr(user, 'full_name', '') or getattr(user, 'email', '')) if user else ''

