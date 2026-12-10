from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from core.models import UUIDModel


class Rack(UUIDModel):
    """Physical storage mapping inside a pharmacy branch (rack, shelf, bin, zone)."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='racks',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.CASCADE,
        related_name='racks',
    )
    rack_code = models.CharField(max_length=50)
    shelf_level = models.CharField(max_length=50)
    box_bin_code = models.CharField(max_length=50, blank=True, default='')
    zone_label = models.CharField(max_length=100, blank=True, default='')

    class Meta:
        db_table = 'racks'
        ordering = ['rack_code', 'shelf_level', 'box_bin_code']
        constraints = [
            models.UniqueConstraint(
                fields=['branch', 'rack_code', 'shelf_level', 'box_bin_code'],
                name='uq_rack_location_per_branch',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'branch'], name='idx_rack_tenant_branch'),
        ]

    @property
    def location_label(self) -> str:
        return ' / '.join(
            part for part in (self.rack_code, self.shelf_level, self.box_bin_code) if part
        )

    def __str__(self) -> str:
        return f'{self.branch.branch_code}: {self.location_label}'


class Supplier(UUIDModel):
    """Medicine distributor or wholesaler supplying a tenant."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='suppliers',
    )
    company_name = models.CharField(max_length=200)
    contact_person = models.CharField(max_length=150, blank=True, default='')
    phone = models.CharField(max_length=30)
    address = models.CharField(max_length=500, blank=True, default='')

    class Meta:
        db_table = 'suppliers'
        ordering = ['company_name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'company_name'],
                name='uq_supplier_tenant_company',
            ),
        ]

    def __str__(self) -> str:
        return self.company_name


class MedicineCategory(UUIDModel):
    """Tenant-scoped therapeutic or retail category for medicines."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='medicine_categories',
    )
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=255, blank=True, default='')
    is_active = models.BooleanField(default=True)

    class Meta:
        db_table = 'medicine_categories'
        ordering = ['name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'name'],
                name='uq_med_category_tenant_name',
            ),
        ]

    def __str__(self) -> str:
        return self.name


class Medicine(UUIDModel):
    """Tenant-specific medicine catalog entry with category, generic, strength, and barcode info."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='medicines',
    )
    category = models.ForeignKey(
        MedicineCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='medicines',
    )
    brand_name = models.CharField(max_length=200)
    generic_name = models.CharField(max_length=200, blank=True, default='')
    strength = models.CharField(max_length=100, blank=True, default='')
    dosage_form = models.CharField(max_length=80, blank=True, default='')
    manufacturer = models.CharField(max_length=200, blank=True, default='')
    barcode = models.CharField(max_length=100, null=True, blank=True)
    reorder_threshold = models.PositiveIntegerField(default=10)
    requires_prescription = models.BooleanField(default=False)

    class Meta:
        db_table = 'medicines'
        ordering = ['brand_name', 'strength']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'barcode'],
                condition=Q(barcode__isnull=False) & ~Q(barcode=''),
                name='uq_medicine_tenant_barcode',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'brand_name'], name='idx_med_tenant_brand'),
            models.Index(fields=['tenant', 'generic_name'], name='idx_med_tenant_generic'),
            models.Index(fields=['tenant', 'barcode'], name='idx_med_tenant_barcode'),
        ]

    def __str__(self) -> str:
        return f'{self.brand_name} {self.strength}'.strip()


class StockBatch(UUIDModel):
    """Batch-level inventory lot tracked by branch, rack location, supplier, and expiry."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='stock_batches',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.CASCADE,
        related_name='stock_batches',
    )
    medicine = models.ForeignKey(
        Medicine,
        on_delete=models.PROTECT,
        related_name='stock_batches',
    )
    rack = models.ForeignKey(
        Rack,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_batches',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_batches',
    )
    batch_number = models.CharField(max_length=100)
    initial_qty = models.PositiveIntegerField()
    available_qty = models.PositiveIntegerField()
    purchase_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    selling_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    mfg_date = models.DateField(null=True, blank=True)
    expiry_date = models.DateField()

    class Meta:
        db_table = 'stock_batches'
        ordering = ['expiry_date', 'batch_number']
        constraints = [
            models.UniqueConstraint(
                fields=['branch', 'medicine', 'batch_number'],
                name='uq_batch_per_branch_medicine',
            ),
            models.CheckConstraint(
                condition=Q(available_qty__lte=F('initial_qty')),
                name='chk_batch_available_lte_initial',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'branch', 'expiry_date'], name='idx_batch_branch_expiry'),
            models.Index(fields=['tenant', 'medicine', 'available_qty'], name='idx_batch_med_qty'),
        ]

    def __str__(self) -> str:
        return f'{self.medicine.brand_name} [{self.batch_number}] ({self.available_qty})'


class SalesOrder(UUIDModel):
    """POS invoice header linking branch, cashier, optional patient/prescriptions, and totals."""

    class PaymentMethod(models.TextChoices):
        CASH = 'CASH', 'Cash'
        CARD = 'CARD', 'Card'
        MOBILE_BANKING = 'MOBILE_BANKING', 'Mobile Banking'
        BANK_TRANSFER = 'BANK_TRANSFER', 'Bank Transfer'
        INSURANCE = 'INSURANCE', 'Insurance'
        MIXED = 'MIXED', 'Mixed'

    class PaymentStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        PARTIAL = 'PARTIAL', 'Partial'
        PAID = 'PAID', 'Paid'
        REFUNDED = 'REFUNDED', 'Refunded'
        CANCELLED = 'CANCELLED', 'Cancelled'

    class FulfillmentStatus(models.TextChoices):
        PENDING = 'PENDING', 'Order Placed'
        CONFIRMED = 'CONFIRMED', 'Confirmed by Pharmacist'
        PACKING = 'PACKING', 'Packing & Quality Check'
        OUT_FOR_DELIVERY = 'OUT_FOR_DELIVERY', 'Out for Delivery'
        DELIVERED = 'DELIVERED', 'Delivered / Picked Up'
        CANCELLED = 'CANCELLED', 'Cancelled'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='sales_orders',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='sales_orders',
    )
    patient = models.ForeignKey(
        'patients.Patient',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sales_orders',
    )
    prescription = models.ForeignKey(
        'patients.Prescription',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sales_orders',
    )
    e_prescription = models.ForeignKey(
        'patients.EPrescription',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sales_orders',
    )
    cashier_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.PROTECT,
        related_name='sales_orders',
    )
    invoice_no = models.CharField(max_length=100)
    subtotal = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    discount_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    tax_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    net_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    paid_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    payment_status = models.CharField(
        max_length=20,
        choices=PaymentStatus.choices,
        default=PaymentStatus.PAID,
    )
    payment_breakdown = models.JSONField(default=dict, blank=True)
    fulfillment_status = models.CharField(
        max_length=25,
        choices=FulfillmentStatus.choices,
        default=FulfillmentStatus.PENDING,
        db_index=True,
    )
    delivery_note = models.CharField(max_length=255, blank=True, default='')
    status_updated_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'sales_orders'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'invoice_no'],
                name='uq_sales_order_tenant_invoice',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'branch', 'created_at'], name='idx_sales_branch_created'),
            models.Index(fields=['tenant', 'payment_status'], name='idx_sales_tenant_status'),
        ]

    def __str__(self) -> str:
        return f'{self.invoice_no} ({self.net_total})'

    @property
    def effective_paid_amount(self) -> Decimal:
        """Return amount collected so far, treating legacy PAID orders with 0.00 as fully paid."""
        net_val = Decimal(str(self.net_total or Decimal('0.00')))
        paid_val = Decimal(str(self.paid_amount or Decimal('0.00')))
        if self.payment_status == self.PaymentStatus.PAID and paid_val == Decimal('0.00') and net_val > Decimal('0.00'):
            return net_val
        return min(paid_val, net_val).quantize(Decimal('0.01'))

    @property
    def due_amount(self) -> Decimal:
        """Return remaining unpaid baki balance for this order."""
        if self.payment_status in (self.PaymentStatus.CANCELLED, self.PaymentStatus.REFUNDED):
            return Decimal('0.00')
        net_val = Decimal(str(self.net_total or Decimal('0.00')))
        return max(Decimal('0.00'), net_val - self.effective_paid_amount).quantize(Decimal('0.01'))


def build_order_tracking_timeline(order: SalesOrder) -> tuple[str, list[dict[str, str]]]:
    """Return human-readable fulfillment label and multi-step tracking timeline for a SalesOrder."""
    pay_st = str(getattr(order, 'payment_status', 'PENDING') or 'PENDING').upper()
    ful_st = str(getattr(order, 'fulfillment_status', '') or 'PENDING').upper()
    delivery_note = str(getattr(order, 'delivery_note', '') or '').strip()
    pay_method = str(getattr(order, 'payment_method', 'CASH') or 'CASH').replace('_', ' ')

    if pay_st == SalesOrder.PaymentStatus.REFUNDED:
        return 'Order Refunded', [
            {'step': 'Order Placed', 'status': 'completed', 'note': 'Order recorded at pharmacy'},
            {
                'step': 'Refund Processed',
                'status': 'completed',
                'note': delivery_note or 'Payment refunded / returned',
            },
        ]

    if pay_st == SalesOrder.PaymentStatus.CANCELLED or ful_st == SalesOrder.FulfillmentStatus.CANCELLED:
        return 'Order Cancelled', [
            {'step': 'Order Placed', 'status': 'completed', 'note': 'Order recorded at pharmacy'},
            {
                'step': 'Order Cancelled',
                'status': 'cancelled',
                'note': delivery_note or 'This order has been cancelled and stock restored',
            },
        ]

    # Backward compatibility: legacy PAID orders with untouched fulfillment_status default to Confirmed
    if ful_st == SalesOrder.FulfillmentStatus.PENDING and pay_st == SalesOrder.PaymentStatus.PAID:
        effective_stage = SalesOrder.FulfillmentStatus.CONFIRMED
    elif ful_st in SalesOrder.FulfillmentStatus.values:
        effective_stage = ful_st
    else:
        effective_stage = SalesOrder.FulfillmentStatus.PENDING

    stage_order = [
        SalesOrder.FulfillmentStatus.PENDING,
        SalesOrder.FulfillmentStatus.CONFIRMED,
        SalesOrder.FulfillmentStatus.PACKING,
        SalesOrder.FulfillmentStatus.OUT_FOR_DELIVERY,
        SalesOrder.FulfillmentStatus.DELIVERED,
    ]
    current_idx = stage_order.index(effective_stage)

    label_map = {
        SalesOrder.FulfillmentStatus.PENDING: 'Order Placed • Awaiting Pharmacist Review',
        SalesOrder.FulfillmentStatus.CONFIRMED: 'Confirmed by Pharmacist',
        SalesOrder.FulfillmentStatus.PACKING: 'Packing & Quality Check',
        SalesOrder.FulfillmentStatus.OUT_FOR_DELIVERY: 'Out for Delivery',
        SalesOrder.FulfillmentStatus.DELIVERED: 'Delivered / Picked Up',
    }
    status_label = label_map.get(effective_stage, 'Order Placed')

    pay_note = (
        f'Paid via {pay_method}'
        if pay_st == SalesOrder.PaymentStatus.PAID
        else f'Payment {pay_st.title()} ({pay_method})'
    )

    step_specs = [
        (
            'Order Placed',
            f'Received by dispensary • {pay_note}',
        ),
        (
            'Pharmacist Confirmed',
            'Order accepted & prescription/stock verified',
        ),
        (
            'Packing & Quality Check',
            'Medicine batches & expiry dates checked and sealed',
        ),
        (
            'Out for Delivery',
            'Dispatched with courier / ready for pickup',
        ),
        (
            'Delivered / Picked Up',
            'Completed and handed over to customer',
        ),
    ]

    timeline: list[dict[str, str]] = []
    for idx, (title, default_note) in enumerate(step_specs):
        if current_idx == len(step_specs) - 1:
            step_state = 'completed'
        elif idx < current_idx:
            step_state = 'completed'
        elif idx == current_idx:
            step_state = 'active'
        else:
            step_state = 'pending'

        note = delivery_note if (delivery_note and idx == current_idx) else default_note
        timeline.append({'step': title, 'status': step_state, 'note': note})

    return status_label, timeline


class SaleItem(UUIDModel):
    """Individual stock batch line item sold within a SalesOrder."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='sale_items',
    )
    sale_order = models.ForeignKey(
        SalesOrder,
        on_delete=models.CASCADE,
        related_name='items',
    )
    batch = models.ForeignKey(
        StockBatch,
        on_delete=models.PROTECT,
        related_name='sale_items',
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    line_total = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )

    class Meta:
        db_table = 'sale_items'
        indexes = [
            models.Index(fields=['tenant', 'sale_order'], name='idx_sale_item_order'),
            models.Index(fields=['batch'], name='idx_sale_item_batch'),
        ]

    def __str__(self) -> str:
        return f'{self.sale_order.invoice_no} - {self.batch.batch_number} x {self.quantity}'


class SalesReturn(UUIDModel):
    """Customer return / credit note header against a SalesOrder with optional batch restock."""

    class RefundMethod(models.TextChoices):
        CASH = 'CASH', 'Cash'
        CARD = 'CARD', 'Card'
        MOBILE_BANKING = 'MOBILE_BANKING', 'Mobile Banking'
        BANK_TRANSFER = 'BANK_TRANSFER', 'Bank Transfer'
        STORE_CREDIT = 'STORE_CREDIT', 'Store Credit'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='sales_returns',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='sales_returns',
    )
    sale_order = models.ForeignKey(
        SalesOrder,
        on_delete=models.CASCADE,
        related_name='returns',
    )
    processed_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='processed_sales_returns',
    )
    credit_note_no = models.CharField(max_length=100)
    reason = models.CharField(max_length=255, blank=True, default='')
    refund_method = models.CharField(
        max_length=20,
        choices=RefundMethod.choices,
        default=RefundMethod.CASH,
    )
    restock_items = models.BooleanField(default=True)
    total_refund = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'sales_returns'
        ordering = ['-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'credit_note_no'],
                name='uq_sales_return_tenant_credit_note',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'branch', 'created_at'], name='idx_return_branch_created'),
            models.Index(fields=['sale_order'], name='idx_return_sale_order'),
        ]

    def __str__(self) -> str:
        return f'{self.credit_note_no} ({self.sale_order.invoice_no})'


class SalesReturnItem(UUIDModel):
    """Individual line item returned inside a SalesReturn credit note."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='sales_return_items',
    )
    sales_return = models.ForeignKey(
        SalesReturn,
        on_delete=models.CASCADE,
        related_name='items',
    )
    sale_item = models.ForeignKey(
        SaleItem,
        on_delete=models.PROTECT,
        related_name='return_items',
    )
    batch = models.ForeignKey(
        StockBatch,
        on_delete=models.PROTECT,
        related_name='return_items',
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_price = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    line_refund = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    restocked = models.BooleanField(default=True)

    class Meta:
        db_table = 'sales_return_items'
        indexes = [
            models.Index(fields=['tenant', 'sales_return'], name='idx_return_item_return'),
            models.Index(fields=['sale_item'], name='idx_return_item_sale_item'),
        ]

    def __str__(self) -> str:
        return f'{self.sales_return.credit_note_no} x {self.quantity}'


class StockAdjustment(UUIDModel):
    """Wastage, expiry write-off, lost stock, recount, and supplier debit-note adjustments."""

    class AdjustmentType(models.TextChoices):
        DAMAGED = 'DAMAGED', 'Damaged'
        EXPIRED = 'EXPIRED', 'Expired Write-Off'
        LOST = 'LOST', 'Lost / Shrinkage'
        SUPPLIER_RETURN = 'SUPPLIER_RETURN', 'Supplier Return (Debit Note)'
        RECOUNT_IN = 'RECOUNT_IN', 'Stock Recount (+)'
        RECOUNT_OUT = 'RECOUNT_OUT', 'Stock Recount (-)'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='stock_adjustments',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='stock_adjustments',
    )
    batch = models.ForeignKey(
        StockBatch,
        on_delete=models.PROTECT,
        related_name='adjustments',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_adjustments',
    )
    adjusted_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='stock_adjustments',
    )
    adjustment_type = models.CharField(
        max_length=25,
        choices=AdjustmentType.choices,
        default=AdjustmentType.DAMAGED,
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    unit_cost = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    total_loss_value = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    debit_note_no = models.CharField(max_length=100, blank=True, default='')
    reason = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'stock_adjustments'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['tenant', 'branch', 'created_at'], name='idx_adj_branch_created'),
            models.Index(fields=['tenant', 'adjustment_type'], name='idx_adj_tenant_type'),
        ]

    def __str__(self) -> str:
        return f'{self.adjustment_type}: {self.batch.batch_number} x {self.quantity}'


class StockTransfer(UUIDModel):
    """Inter-branch stock batch transfer workflow (REQUESTED -> DISPATCHED -> RECEIVED)."""

    class TransferStatus(models.TextChoices):
        REQUESTED = 'REQUESTED', 'Requested'
        DISPATCHED = 'DISPATCHED', 'Dispatched'
        RECEIVED = 'RECEIVED', 'Received'
        CANCELLED = 'CANCELLED', 'Cancelled'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='stock_transfers',
    )
    transfer_no = models.CharField(max_length=100)
    source_branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='outgoing_transfers',
    )
    destination_branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='incoming_transfers',
    )
    source_batch = models.ForeignKey(
        StockBatch,
        on_delete=models.PROTECT,
        related_name='outgoing_transfers',
    )
    destination_batch = models.ForeignKey(
        StockBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='incoming_transfers',
    )
    medicine = models.ForeignKey(
        Medicine,
        on_delete=models.PROTECT,
        related_name='stock_transfers',
    )
    quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    status = models.CharField(
        max_length=20,
        choices=TransferStatus.choices,
        default=TransferStatus.REQUESTED,
    )
    notes = models.TextField(blank=True, default='')
    requested_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='requested_transfers',
    )
    dispatched_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='dispatched_transfers',
    )
    received_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='received_transfers',
    )
    requested_at = models.DateTimeField(auto_now_add=True)
    dispatched_at = models.DateTimeField(null=True, blank=True)
    received_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'stock_transfers'
        ordering = ['-requested_at']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'transfer_no'],
                name='uq_stock_transfer_tenant_no',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'status'], name='idx_transfer_tenant_status'),
            models.Index(fields=['source_branch', 'destination_branch'], name='idx_transfer_branches'),
        ]

    def __str__(self) -> str:
        return f'{self.transfer_no}: {self.source_branch.branch_code} -> {self.destination_branch.branch_code}'


class OperatingExpense(UUIDModel):
    """Branch or tenant operating expenses (rent, utilities, salaries, transport, misc)."""

    class Category(models.TextChoices):
        RENT = 'RENT', 'Rent & Lease'
        UTILITIES = 'UTILITIES', 'Utilities (Electricity/Water/Internet)'
        SALARIES = 'SALARIES', 'Staff Salaries & Wages'
        SUPPLIES = 'SUPPLIES', 'Packaging & Store Supplies'
        MAINTENANCE = 'MAINTENANCE', 'Repairs & Maintenance'
        MARKETING = 'MARKETING', 'Marketing & Promotions'
        TRANSPORT = 'TRANSPORT', 'Courier & Transport'
        OTHER = 'OTHER', 'Miscellaneous'

    class PaymentMethod(models.TextChoices):
        CASH = 'CASH', 'Cash'
        BANK_TRANSFER = 'BANK_TRANSFER', 'Bank Transfer'
        MOBILE_BANKING = 'MOBILE_BANKING', 'Mobile Banking'
        CARD = 'CARD', 'Card'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='operating_expenses',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='operating_expenses',
    )
    category = models.CharField(
        max_length=25,
        choices=Category.choices,
        default=Category.OTHER,
    )
    title = models.CharField(max_length=200)
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    expense_date = models.DateField(default=timezone.localdate, db_index=True)
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.CASH,
    )
    reference_no = models.CharField(max_length=100, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    recorded_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='recorded_expenses',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'operating_expenses'
        ordering = ['-expense_date', '-created_at']
        indexes = [
            models.Index(fields=['tenant', 'expense_date'], name='idx_expense_tenant_date'),
            models.Index(fields=['tenant', 'category'], name='idx_expense_tenant_cat'),
        ]

    def __str__(self) -> str:
        return f'{self.title} ({self.amount})'


class SupplierInvoice(UUIDModel):
    """Supplier purchase payable invoice for tracking partial payments and aging."""

    class Status(models.TextChoices):
        UNPAID = 'UNPAID', 'Unpaid'
        PARTIAL = 'PARTIAL', 'Partially Paid'
        PAID = 'PAID', 'Paid'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='supplier_invoices',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supplier_invoices',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name='invoices',
    )
    stock_batch = models.ForeignKey(
        StockBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supplier_invoices',
    )
    invoice_no = models.CharField(max_length=100)
    invoice_date = models.DateField(default=timezone.localdate)
    due_date = models.DateField(default=timezone.localdate, db_index=True)
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    paid_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    status = models.CharField(
        max_length=15,
        choices=Status.choices,
        default=Status.UNPAID,
        db_index=True,
    )
    notes = models.TextField(blank=True, default='')
    created_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_supplier_invoices',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'supplier_invoices'
        ordering = ['-invoice_date', '-created_at']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'invoice_no'],
                name='uq_supplier_invoice_tenant_no',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'status', 'due_date'], name='idx_sup_inv_status_due'),
            models.Index(fields=['tenant', 'supplier'], name='idx_sup_inv_supplier'),
        ]

    @property
    def due_amount(self) -> Decimal:
        """Return remaining unpaid payable amount."""
        return max(
            Decimal('0.00'),
            Decimal(str(self.total_amount or 0)) - Decimal(str(self.paid_amount or 0)),
        ).quantize(Decimal('0.01'))

    def __str__(self) -> str:
        return f'{self.invoice_no} ({self.supplier.company_name})'


class SupplierPayment(UUIDModel):
    """Individual settlement disbursement recorded against a SupplierInvoice."""

    class PaymentMethod(models.TextChoices):
        CASH = 'CASH', 'Cash'
        BANK_TRANSFER = 'BANK_TRANSFER', 'Bank Transfer'
        MOBILE_BANKING = 'MOBILE_BANKING', 'Mobile Banking'
        CARD = 'CARD', 'Card'
        CHEQUE = 'CHEQUE', 'Cheque'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='supplier_payments',
    )
    supplier = models.ForeignKey(
        Supplier,
        on_delete=models.PROTECT,
        related_name='payments',
    )
    supplier_invoice = models.ForeignKey(
        SupplierInvoice,
        on_delete=models.CASCADE,
        related_name='payments',
    )
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=PaymentMethod.choices,
        default=PaymentMethod.BANK_TRANSFER,
    )
    payment_date = models.DateField(default=timezone.localdate)
    reference_no = models.CharField(max_length=100, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    paid_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='supplier_payments',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'supplier_payments'
        ordering = ['-payment_date', '-created_at']
        indexes = [
            models.Index(fields=['tenant', 'payment_date'], name='idx_sup_pay_date'),
        ]

    def __str__(self) -> str:
        return f'{self.supplier_invoice.invoice_no} - {self.amount}'


class PatientDuePayment(UUIDModel):
    """Patient Baki / credit settlement receipt recorded against a partial POS SalesOrder."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='patient_due_payments',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='patient_due_payments',
    )
    patient = models.ForeignKey(
        'patients.Patient',
        on_delete=models.CASCADE,
        related_name='due_payments',
    )
    sale_order = models.ForeignKey(
        SalesOrder,
        on_delete=models.CASCADE,
        related_name='due_payments',
    )
    amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal('0.01'))],
    )
    payment_method = models.CharField(
        max_length=20,
        choices=SalesOrder.PaymentMethod.choices,
        default=SalesOrder.PaymentMethod.CASH,
    )
    payment_date = models.DateField(default=timezone.localdate)
    reference_no = models.CharField(max_length=100, blank=True, default='')
    notes = models.TextField(blank=True, default='')
    received_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='received_due_payments',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'patient_due_payments'
        ordering = ['-payment_date', '-created_at']
        indexes = [
            models.Index(fields=['tenant', 'patient', 'payment_date'], name='idx_pat_due_pay'),
        ]

    def __str__(self) -> str:
        return f'{self.patient.full_name} - {self.amount} ({self.sale_order.invoice_no})'


class CashierShiftClose(UUIDModel):
    """End-of-shift cash drawer reconciliation (Z-report) per branch and date."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='shift_closings',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.PROTECT,
        related_name='shift_closings',
    )
    cashier_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='cashier_shifts',
    )
    closed_by = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='closed_shifts',
    )
    shift_date = models.DateField(default=timezone.localdate, db_index=True)
    shift_label = models.CharField(max_length=50, default='Main Shift')
    opening_cash = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    cash_sales_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    card_sales_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    mobile_sales_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    baki_due_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    baki_collected_cash = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    cash_refunds_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    cash_expenses_total = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    expected_cash = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    actual_cash = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    variance = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal('0.00'))
    orders_count = models.PositiveIntegerField(default=0)
    notes = models.TextField(blank=True, default='')
    closed_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'cashier_shift_closings'
        ordering = ['-shift_date', '-closed_at']
        indexes = [
            models.Index(fields=['tenant', 'branch', 'shift_date'], name='idx_shift_branch_date'),
        ]

    def __str__(self) -> str:
        return f'{self.branch.branch_name} - {self.shift_date} ({self.shift_label})'
