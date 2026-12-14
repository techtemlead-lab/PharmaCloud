import sys
from datetime import date, timedelta
from decimal import Decimal

from django.conf import settings
from django.contrib.auth.hashers import make_password
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from patients.models import (
    EPrescription,
    EPrescriptionItem,
    EPrescriptionTest,
    MedicationCourse,
    MedicationDoseLog,
    Patient,
    PatientAccount,
    PatientMedicalProfile,
    Prescription,
    RefillReminder,
    SmartNotification,
    TelemedicineAppointment,
)
from patients.notifications import evaluate_course_notifications
from pharmacy.models import Medicine, MedicineCategory, Rack, SaleItem, SalesOrder, StockBatch, Supplier
from subscriptions.models import (
    Feature,
    PlanFeature,
    SubscriptionInvoice,
    SubscriptionPlan,
    TenantSubscription,
)
from tenants.models import (
    AuditLog,
    Branch,
    Permission,
    Role,
    RolePermission,
    SuperAdmin,
    Tenant,
    User,
    UserRole,
)


ALL_MODELS = [
    SuperAdmin,
    Tenant,
    Branch,
    Role,
    Permission,
    RolePermission,
    User,
    UserRole,
    AuditLog,
    SubscriptionPlan,
    Feature,
    PlanFeature,
    TenantSubscription,
    SubscriptionInvoice,
    Rack,
    Supplier,
    MedicineCategory,
    Medicine,
    StockBatch,
    SalesOrder,
    SaleItem,
    PatientAccount,
    Patient,
    PatientMedicalProfile,
    Prescription,
    TelemedicineAppointment,
    EPrescription,
    EPrescriptionItem,
    EPrescriptionTest,
    MedicationCourse,
    MedicationDoseLog,
    SmartNotification,
    RefillReminder,
]


def _is_test_runner() -> bool:
    return 'test' in sys.argv or (bool(sys.argv) and 'pytest' in sys.argv[0])


class Command(BaseCommand):
    help = 'Populate realistic, idempotent dummy data across all SaaS Pharmacy models.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--clear',
            action='store_true',
            help='Delete existing domain records before seeding dummy data.',
        )
        parser.add_argument(
            '--allow-in-production',
            action='store_true',
            help='Explicitly allow demo data seeding even when DEBUG=False.',
        )
        parser.add_argument(
            '--include-dummy-admins',
            action='store_true',
            help='Allow creating dummy SuperAdmin accounts when DEBUG=False.',
        )

    def handle(self, *args, **options):
        if not settings.DEBUG and not _is_test_runner() and not options['allow_in_production']:
            raise CommandError(
                'Refusing to seed dummy data when DEBUG=False. Pass --allow-in-production only in staging/demo environments.'
            )

        include_dummy_admins = bool(
            settings.DEBUG or _is_test_runner() or options['include_dummy_admins']
        )

        with transaction.atomic():
            if options['clear']:
                self._clear_all()

            self._seed_all(include_dummy_admins=include_dummy_admins)

        self.stdout.write(self.style.SUCCESS('Dummy data seeded successfully:'))
        for model in ALL_MODELS:
            self.stdout.write(f'  - {model._meta.db_table}: {model.objects.count()}')

    def _clear_all(self):
        deletion_order = [
            SaleItem,
            SalesOrder,
            SmartNotification,
            MedicationDoseLog,
            MedicationCourse,
            EPrescriptionTest,
            EPrescriptionItem,
            EPrescription,
            TelemedicineAppointment,
            Prescription,
            RefillReminder,
            PatientMedicalProfile,
            Patient,
            PatientAccount,
            StockBatch,
            Medicine,
            MedicineCategory,
            Rack,
            Supplier,
            SubscriptionInvoice,
            TenantSubscription,
            PlanFeature,
            SubscriptionPlan,
            Feature,
            AuditLog,
            UserRole,
            RolePermission,
            User,
            Role,
            Permission,
            Branch,
            Tenant,
            SuperAdmin,
        ]
        for model in deletion_order:
            model.objects.all().delete()

    def _seed_all(self, include_dummy_admins: bool = True):
        today = timezone.localdate()
        now = timezone.now()

        if include_dummy_admins:
            admin_password_hash = make_password('Admin@1234')
            SuperAdmin.objects.get_or_create(
                email='root@saaspharmacy.test',
                defaults={
                    'full_name': 'Platform Root Admin',
                    'password_hash': admin_password_hash,
                    'role_level': SuperAdmin.RoleLevel.SUPER_ADMIN,
                    'is_active': True,
                },
            )
            SuperAdmin.objects.get_or_create(
                email='billing@saaspharmacy.test',
                defaults={
                    'full_name': 'SaaS Billing Officer',
                    'password_hash': admin_password_hash,
                    'role_level': SuperAdmin.RoleLevel.BILLING_ADMIN,
                    'is_active': True,
                },
            )

        dhaka_care, _ = Tenant.objects.get_or_create(
            slug_subdomain='dhaka-care',
            defaults={
                'pharmacy_name': 'Dhaka Care Pharmacy',
                'owner_name': 'Tariq Hasan',
                'owner_email': 'owner@dhakacare.test',
                'owner_phone': '+8801710000001',
                'drug_license_no': 'DGDA-DHK-2026-101',
                'tagline': 'Trusted Multi-Branch Digital Pharmacy & Telehealth Care',
                'account_status': Tenant.AccountStatus.ACTIVE,
            },
        )
        green_life, _ = Tenant.objects.get_or_create(
            slug_subdomain='green-life',
            defaults={
                'pharmacy_name': 'Green Life Meds',
                'owner_name': 'Nusrat Jahan',
                'owner_email': 'owner@greenlife.test',
                'owner_phone': '+8801710000002',
                'drug_license_no': 'DGDA-DHK-2026-205',
                'tagline': 'Everyday Wellness, Lab Diagnostics & Home Delivery',
                'account_status': Tenant.AccountStatus.TRIAL,
            },
        )

        dc_main, _ = Branch.objects.get_or_create(
            tenant=dhaka_care,
            branch_code='DC-MAIN',
            defaults={
                'branch_name': 'Dhaka Main',
                'address': 'House 12, Road 4, Gulshan 1, Dhaka',
                'phone': '+8801710000010',
                'is_main_branch': True,
                'is_active': True,
            },
        )
        dc_dmd, _ = Branch.objects.get_or_create(
            tenant=dhaka_care,
            branch_code='DC-DMD',
            defaults={
                'branch_name': 'Dhanmondi Branch',
                'address': 'Road 27, Dhanmondi, Dhaka',
                'phone': '+8801710000011',
                'is_main_branch': False,
                'is_active': True,
            },
        )
        gl_main, _ = Branch.objects.get_or_create(
            tenant=green_life,
            branch_code='GL-MAIN',
            defaults={
                'branch_name': 'Green Main',
                'address': 'Banani Block C, Dhaka',
                'phone': '+8801710000020',
                'is_main_branch': True,
                'is_active': True,
            },
        )

        permission_specs = [
            ('POS', 'pos.create_sale', 'Create POS sales orders'),
            ('POS', 'pos.apply_discount', 'Apply invoice discounts in POS'),
            ('INVENTORY', 'inventory.manage_stock', 'Receive and adjust stock batches'),
            ('INVENTORY', 'inventory.edit_rack', 'Create and update rack mappings'),
            ('PRESCRIPTIONS', 'prescriptions.verify', 'Verify uploaded prescriptions'),
            ('TELEMEDICINE', 'telemedicine.consult', 'Conduct consultations and issue e-prescriptions'),
            ('PATIENTS', 'patients.manage', 'Manage patient records and medical profiles'),
            ('RBAC', 'rbac.manage_roles', 'Manage tenant staff roles and permissions'),
        ]
        perms = {}
        for module_name, key, desc in permission_specs:
            perm, _ = Permission.objects.get_or_create(
                permission_key=key,
                defaults={'module_name': module_name, 'description': desc},
            )
            perms[key] = perm

        dc_owner_role, _ = Role.objects.get_or_create(
            tenant=dhaka_care,
            name='Owner',
            defaults={'description': 'Full pharmacy access', 'is_system_default': True},
        )
        dc_pharmacist_role, _ = Role.objects.get_or_create(
            tenant=dhaka_care,
            name='Pharmacist',
            defaults={'description': 'Stock, racks, and prescription verification', 'is_system_default': True},
        )
        dc_cashier_role, _ = Role.objects.get_or_create(
            tenant=dhaka_care,
            name='Cashier',
            defaults={'description': 'POS billing and customer checkout', 'is_system_default': True},
        )
        dc_doctor_role, _ = Role.objects.get_or_create(
            tenant=dhaka_care,
            name='Doctor',
            defaults={'description': 'Telemedicine consultations and e-prescriptions', 'is_system_default': True},
        )
        gl_owner_role, _ = Role.objects.get_or_create(
            tenant=green_life,
            name='Owner',
            defaults={'description': 'Full pharmacy access', 'is_system_default': True},
        )

        role_perm_map = {
            dc_owner_role: list(perms.keys()),
            dc_pharmacist_role: [
                'pos.create_sale',
                'inventory.manage_stock',
                'inventory.edit_rack',
                'prescriptions.verify',
                'patients.manage',
            ],
            dc_cashier_role: ['pos.create_sale', 'pos.apply_discount', 'patients.manage'],
            dc_doctor_role: ['telemedicine.consult', 'patients.manage'],
            gl_owner_role: list(perms.keys()),
        }
        for role, keys in role_perm_map.items():
            for key in keys:
                RolePermission.objects.get_or_create(role=role, permission=perms[key])

        staff_password_hash = make_password('Staff@1234')
        dc_owner_user, _ = User.objects.get_or_create(
            tenant=dhaka_care,
            email='tariq@dhakacare.test',
            defaults={
                'branch': dc_main,
                'full_name': 'Tariq Hasan',
                'phone': '+8801710000001',
                'password_hash': staff_password_hash,
                'user_type': User.UserType.OWNER,
                'is_active': True,
            },
        )
        dc_pharmacist_user, _ = User.objects.get_or_create(
            tenant=dhaka_care,
            email='farhana@dhakacare.test',
            defaults={
                'branch': dc_main,
                'full_name': 'Farhana Akter',
                'phone': '+8801710000102',
                'password_hash': staff_password_hash,
                'user_type': User.UserType.PHARMACIST,
                'is_active': True,
            },
        )
        dc_cashier_user, _ = User.objects.get_or_create(
            tenant=dhaka_care,
            email='rafiq@dhakacare.test',
            defaults={
                'branch': dc_main,
                'full_name': 'Rafiqul Islam',
                'phone': '+8801710000103',
                'password_hash': staff_password_hash,
                'user_type': User.UserType.CASHIER,
                'is_active': True,
            },
        )
        dc_doctor_user, _ = User.objects.get_or_create(
            tenant=dhaka_care,
            email='dr.karim@dhakacare.test',
            defaults={
                'branch': dc_dmd,
                'full_name': 'Dr. Mahmudul Karim',
                'phone': '+8801710000104',
                'password_hash': staff_password_hash,
                'user_type': User.UserType.DOCTOR,
                'is_active': True,
            },
        )
        gl_owner_user, _ = User.objects.get_or_create(
            tenant=green_life,
            email='nusrat@greenlife.test',
            defaults={
                'branch': gl_main,
                'full_name': 'Nusrat Jahan',
                'phone': '+8801710000002',
                'password_hash': staff_password_hash,
                'user_type': User.UserType.OWNER,
                'is_active': True,
            },
        )

        for user_obj, role_obj, assigner in [
            (dc_owner_user, dc_owner_role, dc_owner_user),
            (dc_pharmacist_user, dc_pharmacist_role, dc_owner_user),
            (dc_cashier_user, dc_cashier_role, dc_owner_user),
            (dc_doctor_user, dc_doctor_role, dc_owner_user),
            (gl_owner_user, gl_owner_role, gl_owner_user),
        ]:
            UserRole.objects.get_or_create(
                user=user_obj,
                role=role_obj,
                defaults={'assigned_by_user': assigner},
            )

        plan_basic, _ = SubscriptionPlan.objects.get_or_create(
            plan_code='basic',
            defaults={
                'plan_name': 'Basic',
                'monthly_price': Decimal('19.99'),
                'yearly_price': Decimal('199.99'),
                'max_users': 3,
                'max_branches': 1,
                'is_active': True,
            },
        )
        plan_standard, _ = SubscriptionPlan.objects.get_or_create(
            plan_code='standard',
            defaults={
                'plan_name': 'Standard',
                'monthly_price': Decimal('49.99'),
                'yearly_price': Decimal('499.99'),
                'max_users': 10,
                'max_branches': 3,
                'is_active': True,
            },
        )
        plan_pro, _ = SubscriptionPlan.objects.get_or_create(
            plan_code='pro',
            defaults={
                'plan_name': 'Pro',
                'monthly_price': Decimal('99.99'),
                'yearly_price': Decimal('999.99'),
                'max_users': 50,
                'max_branches': 10,
                'is_active': True,
            },
        )

        feature_specs = [
            ('pos_billing', 'POS Billing & Invoices', 'POS'),
            ('rack_map', 'Digital Rack Mapping', 'INVENTORY'),
            ('multi_branch', 'Multi-Branch Operations', 'ORGANIZATION'),
            ('telemedicine', 'Telemedicine & E-Rx', 'CLINICAL'),
            ('refill_reminders', 'Automated Refill Reminders', 'PATIENTS'),
            ('custom_subdomain', 'Custom Subdomain Storefront', 'BRANDING'),
            ('smart_notifications', 'Smart 9-Day Course Notifications', 'PATIENTS'),
        ]
        features = {}
        for key, name, category in feature_specs:
            feat, _ = Feature.objects.get_or_create(
                feature_key=key,
                defaults={'feature_name': name, 'module_category': category},
            )
            features[key] = feat

        plan_matrix = [
            (plan_basic, 'pos_billing', True, 500),
            (plan_basic, 'rack_map', True, 50),
            (plan_basic, 'multi_branch', False, 0),
            (plan_basic, 'telemedicine', False, 0),
            (plan_basic, 'refill_reminders', False, 0),
            (plan_basic, 'custom_subdomain', False, 0),
            (plan_basic, 'smart_notifications', False, 0),
            (plan_standard, 'pos_billing', True, 5000),
            (plan_standard, 'rack_map', True, 250),
            (plan_standard, 'multi_branch', True, 3),
            (plan_standard, 'telemedicine', True, 100),
            (plan_standard, 'refill_reminders', True, 500),
            (plan_standard, 'custom_subdomain', True, 1),
            (plan_standard, 'smart_notifications', True, 500),
            (plan_pro, 'pos_billing', True, None),
            (plan_pro, 'rack_map', True, None),
            (plan_pro, 'multi_branch', True, 10),
            (plan_pro, 'telemedicine', True, None),
            (plan_pro, 'refill_reminders', True, None),
            (plan_pro, 'custom_subdomain', True, 1),
            (plan_pro, 'smart_notifications', True, None),
        ]
        for plan, feat_key, enabled, limit in plan_matrix:
            PlanFeature.objects.get_or_create(
                plan=plan,
                feature=features[feat_key],
                defaults={'is_enabled': enabled, 'usage_limit': limit},
            )

        dc_sub, _ = TenantSubscription.objects.get_or_create(
            tenant=dhaka_care,
            plan=plan_pro,
            defaults={
                'billing_cycle': TenantSubscription.BillingCycle.YEARLY,
                'status': TenantSubscription.Status.ACTIVE,
                'start_date': today - timedelta(days=15),
                'end_date': today + timedelta(days=350),
                'auto_renew': True,
            },
        )
        gl_sub, _ = TenantSubscription.objects.get_or_create(
            tenant=green_life,
            plan=plan_standard,
            defaults={
                'billing_cycle': TenantSubscription.BillingCycle.MONTHLY,
                'status': TenantSubscription.Status.TRIAL,
                'start_date': today - timedelta(days=5),
                'end_date': today + timedelta(days=9),
                'auto_renew': False,
            },
        )

        SubscriptionInvoice.objects.get_or_create(
            invoice_number='INV-SUB-2026-001',
            defaults={
                'tenant': dhaka_care,
                'subscription': dc_sub,
                'amount': Decimal('999.99'),
                'payment_gateway': SubscriptionInvoice.PaymentGateway.BKASH,
                'transaction_ref': 'BKASH-TXN-88412',
                'payment_status': SubscriptionInvoice.PaymentStatus.PAID,
                'paid_at': now - timedelta(days=15),
            },
        )
        SubscriptionInvoice.objects.get_or_create(
            invoice_number='INV-SUB-2026-002',
            defaults={
                'tenant': green_life,
                'subscription': gl_sub,
                'amount': Decimal('49.99'),
                'payment_gateway': SubscriptionInvoice.PaymentGateway.SSLCOMMERZ,
                'transaction_ref': 'SSL-PEND-30119',
                'payment_status': SubscriptionInvoice.PaymentStatus.PENDING,
                'paid_at': None,
            },
        )

        rack_otc, _ = Rack.objects.get_or_create(
            branch=dc_main,
            rack_code='R1',
            shelf_level='S1',
            box_bin_code='B1',
            defaults={'tenant': dhaka_care, 'zone_label': 'OTC & Pain Relief'},
        )
        rack_abx, _ = Rack.objects.get_or_create(
            branch=dc_main,
            rack_code='R1',
            shelf_level='S2',
            box_bin_code='B1',
            defaults={'tenant': dhaka_care, 'zone_label': 'Antibiotics'},
        )
        rack_chronic, _ = Rack.objects.get_or_create(
            branch=dc_main,
            rack_code='R2',
            shelf_level='S1',
            box_bin_code='B2',
            defaults={'tenant': dhaka_care, 'zone_label': 'Chronic Care'},
        )
        rack_gl, _ = Rack.objects.get_or_create(
            branch=gl_main,
            rack_code='G1',
            shelf_level='S1',
            box_bin_code='B1',
            defaults={'tenant': green_life, 'zone_label': 'General Shelf'},
        )

        sup_square, _ = Supplier.objects.get_or_create(
            tenant=dhaka_care,
            company_name='Square Pharma Distributors',
            defaults={
                'contact_person': 'Kamrul Hasan',
                'phone': '+8801811000111',
                'address': 'Tejgaon Industrial Area, Dhaka',
            },
        )
        sup_beximco, _ = Supplier.objects.get_or_create(
            tenant=dhaka_care,
            company_name='Beximco Healthcare Supply',
            defaults={
                'contact_person': 'Sajib Ahmed',
                'phone': '+8801811000222',
                'address': 'Dhanmondi Depot, Dhaka',
            },
        )
        sup_incepta, _ = Supplier.objects.get_or_create(
            tenant=green_life,
            company_name='Incepta Meds Supply',
            defaults={
                'contact_person': 'Mizanur Rahman',
                'phone': '+8801811000333',
                'address': 'Savar Depot, Dhaka',
            },
        )

        cat_otc, _ = MedicineCategory.objects.get_or_create(
            tenant=dhaka_care,
            name='Pain & Fever',
            defaults={'description': 'Analgesics, antipyretics, and OTC pain relief'},
        )
        cat_gastro, _ = MedicineCategory.objects.get_or_create(
            tenant=dhaka_care,
            name='Gastro & PPI',
            defaults={'description': 'Gastric, acidity, and ulcer care medicines'},
        )
        cat_abx, _ = MedicineCategory.objects.get_or_create(
            tenant=dhaka_care,
            name='Antibiotics',
            defaults={'description': 'Prescription antibacterial therapies'},
        )
        cat_resp, _ = MedicineCategory.objects.get_or_create(
            tenant=dhaka_care,
            name='Respiratory & Asthma',
            defaults={'description': 'Inhalers and leukotriene receptor antagonists'},
        )
        cat_chronic, _ = MedicineCategory.objects.get_or_create(
            tenant=dhaka_care,
            name='Diabetes & Cardiac',
            defaults={'description': 'Chronic glycemic and blood pressure care'},
        )
        cat_gl_otc, _ = MedicineCategory.objects.get_or_create(
            tenant=green_life,
            name='OTC & Wellness',
            defaults={'description': 'Daily fever, cold, and pain relief'},
        )

        med_napa, _ = Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000011',
            defaults={
                'category': cat_otc,
                'brand_name': 'Napa',
                'generic_name': 'Paracetamol',
                'strength': '500mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'Beximco Pharmaceuticals',
                'reorder_threshold': 50,
                'requires_prescription': False,
            },
        )
        med_seclo, _ = Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000028',
            defaults={
                'category': cat_gastro,
                'brand_name': 'Seclo',
                'generic_name': 'Omeprazole',
                'strength': '20mg',
                'dosage_form': 'Capsule',
                'manufacturer': 'Square Pharmaceuticals',
                'reorder_threshold': 30,
                'requires_prescription': False,
            },
        )
        med_azithro, _ = Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000035',
            defaults={
                'category': cat_abx,
                'brand_name': 'Azithrocin',
                'generic_name': 'Azithromycin',
                'strength': '500mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'Square Pharmaceuticals',
                'reorder_threshold': 20,
                'requires_prescription': True,
            },
        )
        med_monas, _ = Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000042',
            defaults={
                'category': cat_resp,
                'brand_name': 'Monas',
                'generic_name': 'Montelukast',
                'strength': '10mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'ACME Laboratories',
                'reorder_threshold': 25,
                'requires_prescription': True,
            },
        )
        med_comet, _ = Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000059',
            defaults={
                'category': cat_chronic,
                'brand_name': 'Comet',
                'generic_name': 'Metformin HCl',
                'strength': '500mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'Square Pharmaceuticals',
                'reorder_threshold': 40,
                'requires_prescription': True,
            },
        )
        Medicine.objects.get_or_create(
            tenant=dhaka_care,
            barcode='8901234000066',
            defaults={
                'category': cat_chronic,
                'brand_name': 'Ocsaar',
                'generic_name': 'Losartan Potassium',
                'strength': '50mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'Incepta Pharmaceuticals',
                'reorder_threshold': 30,
                'requires_prescription': True,
            },
        )
        med_gl_napa, _ = Medicine.objects.get_or_create(
            tenant=green_life,
            barcode='8909999000011',
            defaults={
                'category': cat_gl_otc,
                'brand_name': 'Napa Extra',
                'generic_name': 'Paracetamol + Caffeine',
                'strength': '500mg/65mg',
                'dosage_form': 'Tablet',
                'manufacturer': 'Beximco Pharmaceuticals',
                'reorder_threshold': 30,
                'requires_prescription': False,
            },
        )

        batch_napa, _ = StockBatch.objects.get_or_create(
            branch=dc_main,
            medicine=med_napa,
            batch_number='NP-2601',
            defaults={
                'tenant': dhaka_care,
                'rack': rack_otc,
                'supplier': sup_beximco,
                'initial_qty': 500,
                'available_qty': 480,
                'purchase_price': Decimal('0.80'),
                'selling_price': Decimal('1.20'),
                'mfg_date': date(2026, 1, 10),
                'expiry_date': today + timedelta(days=540),
            },
        )
        batch_seclo, _ = StockBatch.objects.get_or_create(
            branch=dc_main,
            medicine=med_seclo,
            batch_number='SC-2602',
            defaults={
                'tenant': dhaka_care,
                'rack': rack_otc,
                'supplier': sup_square,
                'initial_qty': 300,
                'available_qty': 290,
                'purchase_price': Decimal('4.20'),
                'selling_price': Decimal('6.00'),
                'mfg_date': date(2026, 2, 1),
                'expiry_date': today + timedelta(days=480),
            },
        )
        StockBatch.objects.get_or_create(
            branch=dc_main,
            medicine=med_azithro,
            batch_number='AZ-2603',
            defaults={
                'tenant': dhaka_care,
                'rack': rack_abx,
                'supplier': sup_square,
                'initial_qty': 120,
                'available_qty': 18,
                'purchase_price': Decimal('28.00'),
                'selling_price': Decimal('35.00'),
                'mfg_date': date(2026, 3, 5),
                'expiry_date': today + timedelta(days=25),
            },
        )
        batch_monas, _ = StockBatch.objects.get_or_create(
            branch=dc_main,
            medicine=med_monas,
            batch_number='MN-2604',
            defaults={
                'tenant': dhaka_care,
                'rack': rack_chronic,
                'supplier': sup_square,
                'initial_qty': 200,
                'available_qty': 170,
                'purchase_price': Decimal('11.50'),
                'selling_price': Decimal('16.00'),
                'mfg_date': date(2026, 2, 15),
                'expiry_date': today + timedelta(days=420),
            },
        )
        StockBatch.objects.get_or_create(
            branch=dc_main,
            medicine=med_comet,
            batch_number='CM-2605',
            defaults={
                'tenant': dhaka_care,
                'rack': rack_chronic,
                'supplier': sup_square,
                'initial_qty': 400,
                'available_qty': 400,
                'purchase_price': Decimal('2.50'),
                'selling_price': Decimal('4.00'),
                'mfg_date': date(2026, 1, 20),
                'expiry_date': today + timedelta(days=600),
            },
        )
        StockBatch.objects.get_or_create(
            branch=gl_main,
            medicine=med_gl_napa,
            batch_number='GL-NP-01',
            defaults={
                'tenant': green_life,
                'rack': rack_gl,
                'supplier': sup_incepta,
                'initial_qty': 250,
                'available_qty': 250,
                'purchase_price': Decimal('1.60'),
                'selling_price': Decimal('2.50'),
                'mfg_date': date(2026, 2, 1),
                'expiry_date': today + timedelta(days=500),
            },
        )

        patient_pw_hash = make_password('Patient@1234')
        acct_sadia, _ = PatientAccount.objects.get_or_create(
            phone='+8801711000001',
            defaults={
                'email': 'sadia.rahman@patient.test',
                'password_hash': patient_pw_hash,
                'is_verified': True,
            },
        )
        acct_imran, _ = PatientAccount.objects.get_or_create(
            phone='+8801711000002',
            defaults={
                'email': 'imran.kabir@patient.test',
                'password_hash': patient_pw_hash,
                'is_verified': True,
            },
        )

        patient_sadia, _ = Patient.objects.get_or_create(
            tenant=dhaka_care,
            patient_account=acct_sadia,
            defaults={
                'full_name': 'Sadia Rahman',
                'phone': '+8801711000001',
                'gender': Patient.Gender.FEMALE,
                'date_of_birth': date(1994, 6, 14),
                'blood_group': Patient.BloodGroup.O_POS,
                'address': 'Gulshan 2, Dhaka',
            },
        )
        patient_imran, _ = Patient.objects.get_or_create(
            tenant=dhaka_care,
            patient_account=acct_imran,
            defaults={
                'full_name': 'Imran Kabir',
                'phone': '+8801711000002',
                'gender': Patient.Gender.MALE,
                'date_of_birth': date(1982, 11, 3),
                'blood_group': Patient.BloodGroup.B_POS,
                'address': 'Dhanmondi, Dhaka',
            },
        )
        Patient.objects.get_or_create(
            tenant=green_life,
            phone='+8801711000099',
            defaults={
                'full_name': 'Walk-in Arif Hossain',
                'gender': Patient.Gender.MALE,
                'blood_group': Patient.BloodGroup.A_POS,
                'address': 'Banani, Dhaka',
            },
        )

        PatientMedicalProfile.objects.get_or_create(
            patient=patient_sadia,
            defaults={
                'tenant': dhaka_care,
                'drug_allergies': 'Penicillin',
                'chronic_conditions': 'Mild Allergic Asthma',
                'current_medications': 'Monas 10mg (0+0+1)',
                'emergency_notes': 'Keep rescue inhaler nearby.',
            },
        )
        PatientMedicalProfile.objects.get_or_create(
            patient=patient_imran,
            defaults={
                'tenant': dhaka_care,
                'drug_allergies': 'None known',
                'chronic_conditions': 'Type 2 Diabetes',
                'current_medications': 'Comet 500mg (1+0+1)',
                'emergency_notes': 'Monitor fasting blood glucose weekly.',
            },
        )

        rx_verified, _ = Prescription.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_imran,
            file_url='https://cdn.dhakacare.test/prescriptions/imran-rx-2026.jpg',
            defaults={
                'uploaded_by_user': dc_pharmacist_user,
                'doctor_name': 'Prof. Dr. Shafiqul Alam',
                'hospital_or_chamber': 'Square Hospital Dhaka',
                'prescription_date': today - timedelta(days=3),
                'verification_status': Prescription.VerificationStatus.VERIFIED,
                'pharmacist_notes': 'Verified signature and dosage for Metformin.',
            },
        )
        Prescription.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_sadia,
            file_url='https://cdn.dhakacare.test/prescriptions/sadia-rx-pending.jpg',
            defaults={
                'uploaded_by_user': None,
                'doctor_name': 'Dr. Tasnim Chowdhury',
                'hospital_or_chamber': 'United Hospital Dhaka',
                'prescription_date': today,
                'verification_status': Prescription.VerificationStatus.PENDING,
                'pharmacist_notes': '',
            },
        )

        appt_completed, _ = TelemedicineAppointment.objects.get_or_create(
            tenant=dhaka_care,
            meeting_room_url='https://meet.dhakacare.test/room/sadia-001',
            defaults={
                'branch': dc_dmd,
                'patient': patient_sadia,
                'doctor_user': dc_doctor_user,
                'scheduled_at': now - timedelta(days=2),
                'duration_minutes': 20,
                'consultation_mode': TelemedicineAppointment.ConsultationMode.VIDEO,
                'consultation_fee': Decimal('500.00'),
                'booking_status': TelemedicineAppointment.BookingStatus.COMPLETED,
            },
        )
        TelemedicineAppointment.objects.get_or_create(
            tenant=dhaka_care,
            meeting_room_url='https://meet.dhakacare.test/room/imran-002',
            defaults={
                'branch': dc_dmd,
                'patient': patient_imran,
                'doctor_user': dc_doctor_user,
                'scheduled_at': now + timedelta(days=2),
                'duration_minutes': 15,
                'consultation_mode': TelemedicineAppointment.ConsultationMode.AUDIO,
                'consultation_fee': Decimal('400.00'),
                'booking_status': TelemedicineAppointment.BookingStatus.SCHEDULED,
            },
        )

        erx_sadia, _ = EPrescription.objects.get_or_create(
            appointment=appt_completed,
            defaults={
                'tenant': dhaka_care,
                'patient': patient_sadia,
                'doctor_user': dc_doctor_user,
                'chief_complaints': 'Nocturnal dry cough and mild wheezing',
                'diagnosis': 'Mild Persistent Allergic Asthma',
                'general_advice': 'Avoid dust exposure and cold drinks.',
                'next_visit_date': today + timedelta(days=30),
                'fulfillment_status': EPrescription.FulfillmentStatus.FULFILLED,
            },
        )
        EPrescriptionItem.objects.get_or_create(
            e_prescription=erx_sadia,
            medicine=med_monas,
            defaults={
                'tenant': dhaka_care,
                'medicine_name_text': 'Monas 10mg',
                'dosage_schedule': '0+0+1',
                'duration_days': 30,
                'total_quantity': 30,
                'meal_instruction': 'After dinner',
            },
        )
        EPrescriptionItem.objects.get_or_create(
            e_prescription=erx_sadia,
            medicine=None,
            medicine_name_text='Salbutamol Inhaler 100mcg',
            defaults={
                'tenant': dhaka_care,
                'dosage_schedule': '2 puffs SOS',
                'duration_days': 30,
                'total_quantity': 1,
                'meal_instruction': 'Use during shortness of breath',
            },
        )
        EPrescriptionTest.objects.get_or_create(
            e_prescription=erx_sadia,
            test_name='CBC with ESR',
            defaults={
                'tenant': dhaka_care,
                'instructions': 'Fasting not required; check eosinophil count',
                'is_completed': False,
            },
        )
        EPrescriptionTest.objects.get_or_create(
            e_prescription=erx_sadia,
            test_name='Serum Total IgE',
            defaults={
                'tenant': dhaka_care,
                'instructions': 'Morning sample from Gulshan Diagnostic Wing',
                'is_completed': True,
            },
        )

        course_sadia_monas, _ = MedicationCourse.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_sadia,
            medicine=med_monas,
            defaults={
                'medicine_name': 'Monas 10mg',
                'dosage_schedule': '0+0+1',
                'prescribed_days': 30,
                'dispensed_days': 10,
                'start_date': today - timedelta(days=9),
                'status': MedicationCourse.Status.ACTIVE,
            },
        )
        MedicationCourse.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_imran,
            medicine=med_comet,
            defaults={
                'medicine_name': 'Comet 500mg',
                'dosage_schedule': '1+0+1',
                'prescribed_days': 30,
                'dispensed_days': 15,
                'start_date': today - timedelta(days=5),
                'status': MedicationCourse.Status.ACTIVE,
            },
        )

        for offset, status_val in [
            (8, MedicationDoseLog.DoseStatus.TAKEN),
            (7, MedicationDoseLog.DoseStatus.TAKEN),
            (6, MedicationDoseLog.DoseStatus.MISSED),
            (5, MedicationDoseLog.DoseStatus.TAKEN),
            (4, MedicationDoseLog.DoseStatus.TAKEN),
        ]:
            MedicationDoseLog.objects.get_or_create(
                course=course_sadia_monas,
                dose_date=today - timedelta(days=offset),
                dose_slot=MedicationDoseLog.DoseSlot.NIGHT,
                defaults={
                    'tenant': dhaka_care,
                    'patient': patient_sadia,
                    'status': status_val,
                    'notes': 'Seeded nightly adherence entry',
                },
            )

        evaluate_course_notifications(tenant_id=str(dhaka_care.id), as_of_date=today)

        RefillReminder.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_sadia,
            medicine=med_monas,
            defaults={
                'next_refill_date': today + timedelta(days=25),
                'channel': RefillReminder.Channel.WHATSAPP,
                'reminder_status': RefillReminder.ReminderStatus.SCHEDULED,
            },
        )
        RefillReminder.objects.get_or_create(
            tenant=dhaka_care,
            patient=patient_imran,
            medicine=med_comet,
            defaults={
                'next_refill_date': today + timedelta(days=12),
                'channel': RefillReminder.Channel.SMS,
                'reminder_status': RefillReminder.ReminderStatus.SCHEDULED,
            },
        )

        order_walkin, created_walkin = SalesOrder.objects.get_or_create(
            tenant=dhaka_care,
            invoice_no='INV-DC-0001',
            defaults={
                'branch': dc_main,
                'patient': patient_imran,
                'prescription': rx_verified,
                'cashier_user': dc_cashier_user,
                'subtotal': Decimal('84.00'),
                'discount_amount': Decimal('4.00'),
                'tax_amount': Decimal('0.00'),
                'net_total': Decimal('80.00'),
                'payment_method': SalesOrder.PaymentMethod.CASH,
                'payment_status': SalesOrder.PaymentStatus.PAID,
            },
        )
        if created_walkin:
            SaleItem.objects.create(
                tenant=dhaka_care,
                sale_order=order_walkin,
                batch=batch_napa,
                quantity=20,
                unit_price=Decimal('1.20'),
                line_total=Decimal('24.00'),
            )
            SaleItem.objects.create(
                tenant=dhaka_care,
                sale_order=order_walkin,
                batch=batch_seclo,
                quantity=10,
                unit_price=Decimal('6.00'),
                line_total=Decimal('60.00'),
            )

        order_erx, created_erx = SalesOrder.objects.get_or_create(
            tenant=dhaka_care,
            invoice_no='INV-DC-0002',
            defaults={
                'branch': dc_main,
                'patient': patient_sadia,
                'e_prescription': erx_sadia,
                'cashier_user': dc_cashier_user,
                'subtotal': Decimal('480.00'),
                'discount_amount': Decimal('0.00'),
                'tax_amount': Decimal('0.00'),
                'net_total': Decimal('480.00'),
                'payment_method': SalesOrder.PaymentMethod.MOBILE_BANKING,
                'payment_status': SalesOrder.PaymentStatus.PAID,
            },
        )
        if created_erx:
            SaleItem.objects.create(
                tenant=dhaka_care,
                sale_order=order_erx,
                batch=batch_monas,
                quantity=30,
                unit_price=Decimal('16.00'),
                line_total=Decimal('480.00'),
            )

        AuditLog.objects.get_or_create(
            tenant=dhaka_care,
            action_type=AuditLog.ActionType.CREATE,
            entity_name='Branch',
            entity_id=dc_main.id,
            defaults={
                'user': dc_owner_user,
                'change_details': {'branch_code': 'DC-MAIN', 'is_main_branch': True},
            },
        )
        AuditLog.objects.get_or_create(
            tenant=dhaka_care,
            action_type=AuditLog.ActionType.VERIFY,
            entity_name='Prescription',
            entity_id=rx_verified.id,
            defaults={
                'user': dc_pharmacist_user,
                'change_details': {'verification_status': 'VERIFIED'},
            },
        )
        AuditLog.objects.get_or_create(
            tenant=dhaka_care,
            action_type=AuditLog.ActionType.DISPENSE,
            entity_name='SalesOrder',
            entity_id=order_erx.id,
            defaults={
                'user': dc_cashier_user,
                'change_details': {'invoice_no': 'INV-DC-0002', 'net_total': '480.00'},
            },
        )
