from django.contrib import admin

from .models import Medicine, MedicineCategory, Rack, SaleItem, SalesOrder, StockBatch, Supplier


@admin.register(MedicineCategory)
class MedicineCategoryAdmin(admin.ModelAdmin):
    list_display = ('name', 'tenant', 'is_active')
    search_fields = ('name', 'tenant__pharmacy_name')
    list_filter = ('is_active',)


@admin.register(Rack)
class RackAdmin(admin.ModelAdmin):
    list_display = ('rack_code', 'shelf_level', 'box_bin_code', 'zone_label', 'branch', 'tenant')
    search_fields = ('rack_code', 'shelf_level', 'box_bin_code', 'zone_label')
    list_filter = ('tenant', 'branch')


@admin.register(Supplier)
class SupplierAdmin(admin.ModelAdmin):
    list_display = ('company_name', 'contact_person', 'phone', 'tenant')
    search_fields = ('company_name', 'contact_person', 'phone')


@admin.register(Medicine)
class MedicineAdmin(admin.ModelAdmin):
    list_display = (
        'brand_name',
        'category',
        'generic_name',
        'strength',
        'dosage_form',
        'barcode',
        'requires_prescription',
        'tenant',
    )
    search_fields = ('brand_name', 'generic_name', 'barcode', 'manufacturer')
    list_filter = ('requires_prescription', 'dosage_form')


@admin.register(StockBatch)
class StockBatchAdmin(admin.ModelAdmin):
    list_display = (
        'medicine',
        'batch_number',
        'branch',
        'rack',
        'available_qty',
        'initial_qty',
        'selling_price',
        'expiry_date',
    )
    search_fields = ('batch_number', 'medicine__brand_name', 'medicine__generic_name')
    list_filter = ('branch', 'expiry_date')


@admin.register(SalesOrder)
class SalesOrderAdmin(admin.ModelAdmin):
    list_display = (
        'invoice_no',
        'tenant',
        'branch',
        'patient',
        'net_total',
        'payment_method',
        'payment_status',
        'created_at',
    )
    search_fields = ('invoice_no', 'patient__full_name', 'cashier_user__full_name')
    list_filter = ('payment_method', 'payment_status', 'branch')


@admin.register(SaleItem)
class SaleItemAdmin(admin.ModelAdmin):
    list_display = ('sale_order', 'batch', 'quantity', 'unit_price', 'line_total')
    search_fields = ('sale_order__invoice_no', 'batch__batch_number')
