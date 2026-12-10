from django.urls import path

from .finance_views import (
    CashierShiftCloseListCreateAPIView,
    FinanceSummaryAPIView,
    OperatingExpenseDetailAPIView,
    OperatingExpenseListCreateAPIView,
    PatientDueLedgerAPIView,
    PatientDueSettleAPIView,
    SupplierInvoiceDetailAPIView,
    SupplierInvoiceListCreateAPIView,
    SupplierPaymentListCreateAPIView,
)
from .views import (
    DashboardSummaryAPIView,
    InventoryAlertsAPIView,
    MedicineCategoryDetailAPIView,
    MedicineCategoryListCreateAPIView,
    MedicineDetailAPIView,
    MedicineListCreateAPIView,
    RackDetailAPIView,
    RackListCreateAPIView,
    SaleItemListAPIView,
    SalesOrderDetailAPIView,
    SalesOrderListCreateAPIView,
    SalesReturnListCreateAPIView,
    StockAdjustmentListCreateAPIView,
    StockBatchDetailAPIView,
    StockBatchListCreateAPIView,
    StockTransferDetailAPIView,
    StockTransferListCreateAPIView,
    SupplierDetailAPIView,
    SupplierListCreateAPIView,
)

urlpatterns = [
    path('racks/', RackListCreateAPIView.as_view(), name='rack-list-create'),
    path('racks/<uuid:pk>/', RackDetailAPIView.as_view(), name='rack-detail'),
    path('suppliers/', SupplierListCreateAPIView.as_view(), name='supplier-list-create'),
    path('suppliers/<uuid:pk>/', SupplierDetailAPIView.as_view(), name='supplier-detail'),
    path(
        'medicine-categories/',
        MedicineCategoryListCreateAPIView.as_view(),
        name='medicine-category-list-create',
    ),
    path(
        'medicine-categories/<uuid:pk>/',
        MedicineCategoryDetailAPIView.as_view(),
        name='medicine-category-detail',
    ),
    path('medicines/', MedicineListCreateAPIView.as_view(), name='medicine-list-create'),
    path('medicines/<uuid:pk>/', MedicineDetailAPIView.as_view(), name='medicine-detail'),
    path('stock-batches/', StockBatchListCreateAPIView.as_view(), name='stock-batch-list-create'),
    path('stock-batches/<uuid:pk>/', StockBatchDetailAPIView.as_view(), name='stock-batch-detail'),
    path(
        'stock-adjustments/',
        StockAdjustmentListCreateAPIView.as_view(),
        name='stock-adjustment-list-create',
    ),
    path(
        'stock-transfers/',
        StockTransferListCreateAPIView.as_view(),
        name='stock-transfer-list-create',
    ),
    path(
        'stock-transfers/<uuid:pk>/',
        StockTransferDetailAPIView.as_view(),
        name='stock-transfer-detail',
    ),
    path('inventory/alerts/', InventoryAlertsAPIView.as_view(), name='inventory-alerts'),
    path('dashboard/summary/', DashboardSummaryAPIView.as_view(), name='dashboard-summary'),
    path('sales-orders/', SalesOrderListCreateAPIView.as_view(), name='sales-order-list-create'),
    path('sales-orders/<uuid:pk>/', SalesOrderDetailAPIView.as_view(), name='sales-order-detail'),
    path('sales-returns/', SalesReturnListCreateAPIView.as_view(), name='sales-return-list-create'),
    path('sale-items/', SaleItemListAPIView.as_view(), name='sale-item-list'),
    # Financial, Accounting & Reporting
    path('finance/summary/', FinanceSummaryAPIView.as_view(), name='finance-summary'),
    path(
        'finance/expenses/',
        OperatingExpenseListCreateAPIView.as_view(),
        name='finance-expense-list-create',
    ),
    path(
        'finance/expenses/<uuid:pk>/',
        OperatingExpenseDetailAPIView.as_view(),
        name='finance-expense-detail',
    ),
    path(
        'finance/supplier-invoices/',
        SupplierInvoiceListCreateAPIView.as_view(),
        name='finance-supplier-invoice-list-create',
    ),
    path(
        'finance/supplier-invoices/<uuid:pk>/',
        SupplierInvoiceDetailAPIView.as_view(),
        name='finance-supplier-invoice-detail',
    ),
    path(
        'finance/supplier-payments/',
        SupplierPaymentListCreateAPIView.as_view(),
        name='finance-supplier-payment-list-create',
    ),
    path('finance/patient-dues/', PatientDueLedgerAPIView.as_view(), name='finance-patient-dues'),
    path(
        'finance/patient-dues/settle/',
        PatientDueSettleAPIView.as_view(),
        name='finance-patient-dues-settle',
    ),
    path(
        'finance/shift-closings/',
        CashierShiftCloseListCreateAPIView.as_view(),
        name='finance-shift-closings',
    ),
]
