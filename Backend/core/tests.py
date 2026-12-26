from datetime import date, timedelta
from decimal import Decimal
from io import StringIO
from unittest.mock import patch

from asgiref.sync import async_to_sync
from channels.testing import WebsocketCommunicator
from django.core.management import call_command
from django.db import IntegrityError
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APITestCase

from core.authentication import issue_token_pair
from core.management.commands.seed_dummy_data import ALL_MODELS

from patients.models import (
    ChatMessage,
    MedicationCourse,
    MedicationDoseLog,
    Patient,
    PatientAccount,
    PatientMedicalProfile,
    RefillReminder,
    SmartNotification,
    TelemedicineAppointment,
)
from patients.tasks import (
    dispatch_due_refill_reminders,
    run_course_refill_scheduler,
    send_scheduled_dose_reminders,
    send_upcoming_appointment_reminders,
)
from saascore.asgi import application as asgi_application
from patients.serializers import (
    EPrescriptionSerializer,
    PatientAccountSerializer,
    PatientSerializer,
    PrescriptionSerializer,
    RefillReminderSerializer,
    TelemedicineAppointmentSerializer,
)
from pharmacy.models import Medicine, Rack, SalesOrder, StockBatch, Supplier
from pharmacy.serializers import (
    MedicineSerializer,
    RackSerializer,
    SalesOrderSerializer,
    StockBatchSerializer,
    SupplierSerializer,
)
from subscriptions.models import (
    Feature,
    PaymentGatewayConfig,
    PlanFeature,
    SubscriptionInvoice,
    SubscriptionPlan,
    TenantSubscription,
)
from subscriptions.gateway_client import (
    test_gateway_connection,
    verify_stripe_webhook_signature,
)
from subscriptions.serializers import (
    PlanFeatureSerializer,
    SubscriptionInvoiceSerializer,
    SubscriptionPlanSerializer,
    TenantSubscriptionSerializer,
)
from tenants.models import Branch, Permission, Role, SuperAdmin, Tenant, User, UserRole
from tenants.serializers import (
    AuditLogSerializer,
    BranchSerializer,
    RoleSerializer,
    SuperAdminSerializer,
    TenantSerializer,
    UserRoleSerializer,
    UserSerializer,
)


class Layer1TenantsRBACTests(TestCase):
    def setUp(self):
        self.tenant_a = Tenant.objects.create(
            pharmacy_name='Alpha Care Pharmacy',
            slug_subdomain='alpha-care',
            owner_name='Dr. Alpha',
            owner_email='owner@alpha.test',
            owner_phone='+8801700000001',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.tenant_b = Tenant.objects.create(
            pharmacy_name='Beta Health Pharmacy',
            slug_subdomain='beta-health',
            owner_name='Dr. Beta',
            owner_email='owner@beta.test',
            owner_phone='+8801700000002',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch_a_main = Branch.objects.create(
            tenant=self.tenant_a,
            branch_name='Main Branch',
            branch_code='ALPHA-01',
            is_main_branch=True,
        )
        self.branch_b_main = Branch.objects.create(
            tenant=self.tenant_b,
            branch_name='Beta Main',
            branch_code='BETA-01',
            is_main_branch=True,
        )

    def test_super_admin_password_hashing_and_output_hides_hash(self):
        serializer = SuperAdminSerializer(
            data={
                'full_name': 'Platform Root',
                'email': 'root@saas.test',
                'password': 'StrongPassword!123',
                'role_level': 'SUPER_ADMIN',
            }
        )
        self.assertTrue(serializer.is_valid(), serializer.errors)
        admin_obj = serializer.save()
        self.assertTrue(admin_obj.check_password('StrongPassword!123'))
        self.assertFalse(admin_obj.check_password('wrong'))
        self.assertNotIn('password_hash', serializer.data)
        self.assertNotIn('password', serializer.data)

    def test_tenant_serializer_and_single_main_branch_rule(self):
        tenant_ser = TenantSerializer(
            data={
                'pharmacy_name': 'Gamma Pharmacy',
                'slug_subdomain': 'gamma-rx',
                'owner_name': 'Gamma Owner',
                'owner_email': 'gamma@rx.test',
                'owner_phone': '+8801700000003',
            }
        )
        self.assertTrue(tenant_ser.is_valid(), tenant_ser.errors)
        tenant_ser.save()

        dup_main = BranchSerializer(
            data={
                'tenant': self.tenant_a.id,
                'branch_name': 'Second Main',
                'branch_code': 'ALPHA-02',
                'is_main_branch': True,
            }
        )
        self.assertFalse(dup_main.is_valid())
        self.assertIn('is_main_branch', dup_main.errors)

        second_branch = BranchSerializer(
            data={
                'tenant': self.tenant_a.id,
                'branch_name': 'Sub Branch',
                'branch_code': 'ALPHA-02',
                'is_main_branch': False,
            }
        )
        self.assertTrue(second_branch.is_valid(), second_branch.errors)
        second_branch.save()

        with self.assertRaises(IntegrityError):
            Branch.objects.create(
                tenant=self.tenant_a,
                branch_name='DB Dup Main',
                branch_code='ALPHA-03',
                is_main_branch=True,
            )

    def test_role_permission_bulk_assignment_and_user_tenant_isolation(self):
        perm_pos = Permission.objects.create(
            module_name='POS',
            permission_key='pos.create_sale',
            description='Create POS sale',
        )
        perm_stock = Permission.objects.create(
            module_name='INVENTORY',
            permission_key='inventory.view_rack',
            description='View rack locations',
        )

        role_ser = RoleSerializer(
            data={
                'tenant': self.tenant_a.id,
                'name': 'Pharmacist',
                'description': 'Dispensing & verification',
                'permission_ids': [perm_pos.id, perm_stock.id],
            }
        )
        self.assertTrue(role_ser.is_valid(), role_ser.errors)
        role_a = role_ser.save()
        self.assertEqual(len(role_ser.data['permissions']), 2)

        bad_user = UserSerializer(
            data={
                'tenant': self.tenant_a.id,
                'branch': self.branch_b_main.id,
                'full_name': 'Cross Tenant Staff',
                'email': 'cross@alpha.test',
                'password': 'UserPass!123',
                'user_type': 'CASHIER',
            }
        )
        self.assertFalse(bad_user.is_valid())
        self.assertIn('branch', bad_user.errors)

        good_user_ser = UserSerializer(
            data={
                'tenant': self.tenant_a.id,
                'branch': self.branch_a_main.id,
                'full_name': 'Cashier One',
                'email': 'cashier@alpha.test',
                'password': 'UserPass!123',
                'user_type': 'CASHIER',
            }
        )
        self.assertTrue(good_user_ser.is_valid(), good_user_ser.errors)
        user_a = good_user_ser.save()
        self.assertTrue(user_a.check_password('UserPass!123'))
        self.assertNotIn('password_hash', good_user_ser.data)

        role_b = Role.objects.create(tenant=self.tenant_b, name='Cashier')
        bad_user_role = UserRoleSerializer(
            data={
                'user': user_a.id,
                'role': role_b.id,
            }
        )
        self.assertFalse(bad_user_role.is_valid())
        self.assertIn('role', bad_user_role.errors)

        good_user_role = UserRoleSerializer(
            data={
                'user': user_a.id,
                'role': role_a.id,
                'assigned_by_user': user_a.id,
            }
        )
        self.assertTrue(good_user_role.is_valid(), good_user_role.errors)
        good_user_role.save()

        audit_ser = AuditLogSerializer(
            data={
                'tenant': self.tenant_a.id,
                'user': user_a.id,
                'action_type': 'CREATE',
                'entity_name': 'UserRole',
                'entity_id': str(good_user_role.instance.id),
                'change_details': {'role': 'Pharmacist'},
            }
        )
        self.assertTrue(audit_ser.is_valid(), audit_ser.errors)
        audit_ser.save()


class Layer2SubscriptionsTests(TestCase):
    def setUp(self):
        self.tenant_a = Tenant.objects.create(
            pharmacy_name='Sub Alpha',
            slug_subdomain='sub-alpha',
            owner_name='Owner A',
            owner_email='suba@test.com',
            owner_phone='01711111111',
        )
        self.tenant_b = Tenant.objects.create(
            pharmacy_name='Sub Beta',
            slug_subdomain='sub-beta',
            owner_name='Owner B',
            owner_email='subb@test.com',
            owner_phone='01722222222',
        )
        self.plan = SubscriptionPlan.objects.create(
            plan_name='Pro',
            plan_code='pro',
            monthly_price=Decimal('49.99'),
            yearly_price=Decimal('499.99'),
            max_users=25,
            max_branches=5,
        )
        self.feature = Feature.objects.create(
            feature_key='rack_map',
            feature_name='Digital Rack Map',
            module_category='INVENTORY',
        )

    def test_plan_feature_subscription_and_invoice_validation(self):
        pf_ser = PlanFeatureSerializer(
            data={
                'plan': self.plan.id,
                'feature': self.feature.id,
                'is_enabled': True,
                'usage_limit': 100,
            }
        )
        self.assertTrue(pf_ser.is_valid(), pf_ser.errors)
        pf_ser.save()

        plan_ser = SubscriptionPlanSerializer(instance=self.plan)
        self.assertEqual(len(plan_ser.data['plan_features']), 1)
        self.assertEqual(plan_ser.data['plan_features'][0]['feature_key'], 'rack_map')

        today = timezone.localdate()
        bad_sub = TenantSubscriptionSerializer(
            data={
                'tenant': self.tenant_a.id,
                'plan': self.plan.id,
                'billing_cycle': 'MONTHLY',
                'status': 'ACTIVE',
                'start_date': today,
                'end_date': today - timedelta(days=1),
            }
        )
        self.assertFalse(bad_sub.is_valid())
        self.assertIn('end_date', bad_sub.errors)

        good_sub = TenantSubscriptionSerializer(
            data={
                'tenant': self.tenant_a.id,
                'plan': self.plan.id,
                'billing_cycle': 'MONTHLY',
                'status': 'ACTIVE',
                'start_date': today,
                'end_date': today + timedelta(days=30),
            }
        )
        self.assertTrue(good_sub.is_valid(), good_sub.errors)
        sub = good_sub.save()
        self.assertTrue(good_sub.data['is_currently_active'])

        bad_inv = SubscriptionInvoiceSerializer(
            data={
                'tenant': self.tenant_b.id,
                'subscription': sub.id,
                'invoice_number': 'INV-CROSS-01',
                'amount': '49.99',
                'payment_status': 'PAID',
            }
        )
        self.assertFalse(bad_inv.is_valid())
        self.assertIn('subscription', bad_inv.errors)

        good_inv = SubscriptionInvoiceSerializer(
            data={
                'tenant': self.tenant_a.id,
                'subscription': sub.id,
                'invoice_number': 'INV-ALPHA-001',
                'amount': '49.99',
                'payment_gateway': 'BKASH',
                'transaction_ref': 'TRX123456',
                'payment_status': 'PAID',
            }
        )
        self.assertTrue(good_inv.is_valid(), good_inv.errors)
        inv = good_inv.save()
        self.assertIsNotNone(inv.paid_at)


class Layer3PharmacyPOSTests(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(
            pharmacy_name='POS Pharmacy',
            slug_subdomain='pos-pharm',
            owner_name='POS Owner',
            owner_email='pos@test.com',
            owner_phone='01800000001',
        )
        self.other_tenant = Tenant.objects.create(
            pharmacy_name='Other Pharmacy',
            slug_subdomain='other-pharm',
            owner_name='Other Owner',
            owner_email='other@test.com',
            owner_phone='01800000002',
        )
        self.branch_1 = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Branch 1',
            branch_code='B1',
            is_main_branch=True,
        )
        self.branch_2 = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Branch 2',
            branch_code='B2',
            is_main_branch=False,
        )
        self.cashier = User.objects.create(
            tenant=self.tenant,
            branch=self.branch_1,
            full_name='Cashier Ali',
            email='ali@pos.test',
            password_hash='hashed',
            user_type=User.UserType.CASHIER,
        )
        self.rack_b1 = Rack.objects.create(
            tenant=self.tenant,
            branch=self.branch_1,
            rack_code='R1',
            shelf_level='S2',
            box_bin_code='B3',
            zone_label='OTC',
        )
        self.rack_b2 = Rack.objects.create(
            tenant=self.tenant,
            branch=self.branch_2,
            rack_code='R9',
            shelf_level='S1',
        )
        self.supplier = Supplier.objects.create(
            tenant=self.tenant,
            company_name='Square Pharma Dist',
            phone='01900000000',
        )
        self.medicine = Medicine.objects.create(
            tenant=self.tenant,
            brand_name='Napa',
            generic_name='Paracetamol',
            strength='500mg',
            dosage_form='Tablet',
        )

    def test_rack_supplier_medicine_and_stock_batch_validations(self):
        rack_ser = RackSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'rack_code': 'R2',
                'shelf_level': 'S1',
                'box_bin_code': 'B1',
                'zone_label': 'Antibiotics',
            }
        )
        self.assertTrue(rack_ser.is_valid(), rack_ser.errors)
        rack_ser.save()
        self.assertEqual(rack_ser.data['location_label'], 'R2 / S1 / B1')

        med_ser_1 = MedicineSerializer(
            data={
                'tenant': self.tenant.id,
                'brand_name': 'Seclo',
                'generic_name': 'Omeprazole',
                'strength': '20mg',
                'barcode': '   ',
            }
        )
        self.assertTrue(med_ser_1.is_valid(), med_ser_1.errors)
        med_1 = med_ser_1.save()
        self.assertIsNone(med_1.barcode)

        med_ser_2 = MedicineSerializer(
            data={
                'tenant': self.tenant.id,
                'brand_name': 'Sergel',
                'generic_name': 'Esomeprazole',
                'strength': '20mg',
                'barcode': '',
            }
        )
        self.assertTrue(med_ser_2.is_valid(), med_ser_2.errors)
        med_2 = med_ser_2.save()
        self.assertIsNone(med_2.barcode)

        # Cross-branch rack must be rejected
        bad_batch = StockBatchSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'medicine': self.medicine.id,
                'rack': self.rack_b2.id,
                'supplier': self.supplier.id,
                'batch_number': 'BATCH-X',
                'initial_qty': 100,
                'purchase_price': '0.80',
                'selling_price': '1.20',
                'expiry_date': timezone.localdate() + timedelta(days=365),
            }
        )
        self.assertFalse(bad_batch.is_valid())
        self.assertIn('rack', bad_batch.errors)

        # available_qty defaults to initial_qty on create
        good_batch = StockBatchSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'medicine': self.medicine.id,
                'rack': self.rack_b1.id,
                'supplier': self.supplier.id,
                'batch_number': 'BATCH-100',
                'initial_qty': 50,
                'purchase_price': '0.80',
                'selling_price': '1.50',
                'mfg_date': timezone.localdate() - timedelta(days=30),
                'expiry_date': timezone.localdate() + timedelta(days=365),
            }
        )
        self.assertTrue(good_batch.is_valid(), good_batch.errors)
        batch = good_batch.save()
        self.assertEqual(batch.available_qty, 50)
        self.assertEqual(good_batch.data['rack_location'], 'R1 / S2 / B3')
        self.assertFalse(good_batch.data['is_expired'])

    def test_sales_order_atomic_stock_deduction_and_failures(self):
        today = timezone.localdate()
        active_batch = StockBatch.objects.create(
            tenant=self.tenant,
            branch=self.branch_1,
            medicine=self.medicine,
            rack=self.rack_b1,
            supplier=self.supplier,
            batch_number='NAPA-01',
            initial_qty=20,
            available_qty=20,
            purchase_price=Decimal('0.80'),
            selling_price=Decimal('2.00'),
            expiry_date=today + timedelta(days=180),
        )
        expired_batch = StockBatch.objects.create(
            tenant=self.tenant,
            branch=self.branch_1,
            medicine=self.medicine,
            rack=self.rack_b1,
            batch_number='NAPA-EXP',
            initial_qty=10,
            available_qty=10,
            purchase_price=Decimal('0.80'),
            selling_price=Decimal('2.00'),
            expiry_date=today - timedelta(days=1),
        )

        # Reject expired batch
        exp_sale = SalesOrderSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'cashier_user': self.cashier.id,
                'invoice_no': 'INV-EXP-1',
                'items': [{'batch': expired_batch.id, 'quantity': 2}],
            }
        )
        self.assertTrue(exp_sale.is_valid(), exp_sale.errors)
        with self.assertRaises(Exception):
            exp_sale.save()

        # Reject insufficient stock and ensure active_batch untouched
        over_sale = SalesOrderSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'cashier_user': self.cashier.id,
                'invoice_no': 'INV-OVER-1',
                'items': [{'batch': active_batch.id, 'quantity': 25}],
            }
        )
        self.assertTrue(over_sale.is_valid(), over_sale.errors)
        with self.assertRaises(Exception):
            over_sale.save()
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.available_qty, 20)

        # Valid POS sale deducts stock and calculates totals accurately
        valid_sale = SalesOrderSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch_1.id,
                'cashier_user': self.cashier.id,
                'invoice_no': 'INV-POS-001',
                'discount_amount': '1.00',
                'tax_amount': '0.50',
                'payment_method': 'CASH',
                'payment_status': 'PAID',
                'items': [
                    {'batch': active_batch.id, 'quantity': 5},
                ],
            }
        )
        self.assertTrue(valid_sale.is_valid(), valid_sale.errors)
        order = valid_sale.save()
        active_batch.refresh_from_db()
        self.assertEqual(active_batch.available_qty, 15)
        self.assertEqual(order.subtotal, Decimal('10.00'))
        self.assertEqual(order.net_total, Decimal('9.50'))
        self.assertEqual(len(valid_sale.data['line_items']), 1)
        self.assertEqual(valid_sale.data['line_items'][0]['rack_location'], 'R1 / S2 / B3')


class Layer4PatientsTelemedicineTests(TestCase):
    def setUp(self):
        self.tenant = Tenant.objects.create(
            pharmacy_name='Care Clinic Pharmacy',
            slug_subdomain='care-clinic',
            owner_name='Owner Care',
            owner_email='care@test.com',
            owner_phone='01600000001',
        )
        self.other_tenant = Tenant.objects.create(
            pharmacy_name='Other Clinic',
            slug_subdomain='other-clinic',
            owner_name='Other',
            owner_email='otherclinic@test.com',
            owner_phone='01600000002',
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Care Main',
            branch_code='CARE-1',
            is_main_branch=True,
        )
        self.doctor = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Dr. Rahman',
            email='dr.rahman@care.test',
            password_hash='hashed',
            user_type=User.UserType.DOCTOR,
        )
        self.medicine = Medicine.objects.create(
            tenant=self.tenant,
            brand_name='Monas',
            generic_name='Montelukast',
            strength='10mg',
        )
        self.other_medicine = Medicine.objects.create(
            tenant=self.other_tenant,
            brand_name='ForeignMed',
        )

    def test_patient_account_nested_profile_telemedicine_erx_and_refill(self):
        acct_ser = PatientAccountSerializer(
            data={
                'phone': '+8801712345678',
                'email': '',
                'password': 'PatientPass!123',
            }
        )
        self.assertTrue(acct_ser.is_valid(), acct_ser.errors)
        acct = acct_ser.save()
        self.assertIsNone(acct.email)
        self.assertTrue(acct.check_password('PatientPass!123'))
        self.assertNotIn('password_hash', acct_ser.data)

        patient_ser = PatientSerializer(
            data={
                'tenant': self.tenant.id,
                'patient_account': acct.id,
                'full_name': 'Sadia Islam',
                'phone': '+8801712345678',
                'gender': 'FEMALE',
                'blood_group': 'O+',
                'medical_profile': {
                    'drug_allergies': 'Penicillin',
                    'chronic_conditions': 'Asthma',
                },
            }
        )
        self.assertTrue(patient_ser.is_valid(), patient_ser.errors)
        patient = patient_ser.save()
        self.assertTrue(PatientMedicalProfile.objects.filter(patient=patient).exists())
        self.assertEqual(patient_ser.data['medical_profile']['drug_allergies'], 'Penicillin')

        rx_ser = PrescriptionSerializer(
            data={
                'tenant': self.tenant.id,
                'patient': patient.id,
                'uploaded_by_user': self.doctor.id,
                'doctor_name': 'Dr. Rahman',
                'file_url': 'https://cdn.example.com/rx/123.jpg',
                'verification_status': 'VERIFIED',
            }
        )
        self.assertTrue(rx_ser.is_valid(), rx_ser.errors)
        rx_ser.save()

        appt_ser = TelemedicineAppointmentSerializer(
            data={
                'tenant': self.tenant.id,
                'branch': self.branch.id,
                'patient': patient.id,
                'doctor_user': self.doctor.id,
                'scheduled_at': timezone.now() + timedelta(days=1),
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
                'consultation_fee': '500.00',
            }
        )
        self.assertTrue(appt_ser.is_valid(), appt_ser.errors)
        appt = appt_ser.save()

        # Cross-tenant medicine inside EPrescription items must be rejected
        bad_erx = EPrescriptionSerializer(
            data={
                'tenant': self.tenant.id,
                'appointment': appt.id,
                'patient': patient.id,
                'doctor_user': self.doctor.id,
                'diagnosis': 'Mild Asthma',
                'items': [
                    {
                        'medicine': self.other_medicine.id,
                        'dosage_schedule': '0+0+1',
                        'duration_days': 15,
                        'total_quantity': 15,
                    }
                ],
            }
        )
        self.assertFalse(bad_erx.is_valid())
        self.assertIn('items', bad_erx.errors)

        # Valid EPrescription with catalog medicine + free-text item
        good_erx = EPrescriptionSerializer(
            data={
                'tenant': self.tenant.id,
                'appointment': appt.id,
                'patient': patient.id,
                'doctor_user': self.doctor.id,
                'chief_complaints': 'Shortness of breath',
                'diagnosis': 'Allergic Asthma',
                'items': [
                    {
                        'medicine': self.medicine.id,
                        'dosage_schedule': '0+0+1',
                        'duration_days': 30,
                        'total_quantity': 30,
                        'meal_instruction': 'After dinner',
                    },
                    {
                        'medicine_name_text': 'Salbutamol Inhaler 100mcg',
                        'dosage_schedule': '2 puffs SOS',
                        'duration_days': 30,
                        'total_quantity': 1,
                    },
                ],
            }
        )
        self.assertTrue(good_erx.is_valid(), good_erx.errors)
        erx = good_erx.save()
        self.assertEqual(erx.items.count(), 2)
        first_item = erx.items.filter(medicine=self.medicine).first()
        self.assertEqual(first_item.medicine_name_text, 'Monas 10mg')

        refill_ser = RefillReminderSerializer(
            data={
                'tenant': self.tenant.id,
                'patient': patient.id,
                'medicine': self.medicine.id,
                'next_refill_date': date.today() + timedelta(days=28),
                'channel': 'WHATSAPP',
            }
        )
        self.assertTrue(refill_ser.is_valid(), refill_ser.errors)
        refill_ser.save()


class SeedDummyDataCommandTests(TestCase):
    def test_seed_dummy_data_populates_all_28_models_idempotently(self):
        out = StringIO()
        call_command('seed_dummy_data', stdout=out)

        first_counts = {model._meta.db_table: model.objects.count() for model in ALL_MODELS}
        self.assertEqual(len(first_counts), 33)
        for table, count in first_counts.items():
            self.assertGreater(count, 0, f'Expected seeded rows in {table}')

        call_command('seed_dummy_data', stdout=StringIO())
        second_counts = {model._meta.db_table: model.objects.count() for model in ALL_MODELS}
        self.assertEqual(first_counts, second_counts)

        call_command('seed_dummy_data', clear=True, stdout=StringIO())
        cleared_counts = {model._meta.db_table: model.objects.count() for model in ALL_MODELS}
        self.assertEqual(first_counts, cleared_counts)


class FullstackAuthRBACAPIViewTests(APITestCase):
    def setUp(self):
        call_command('seed_dummy_data', stdout=StringIO())

    def _login(self, actor_type: str, email: str, password: str, tenant_slug: str = ''):
        payload = {'actor_type': actor_type, 'email': email, 'password': password}
        if tenant_slug:
            payload['tenant_slug'] = tenant_slug
        return self.client.post('/api/auth/login/', payload, format='json')

    def test_multi_actor_login_me_refresh_and_logout_revocation(self):
        # Staff login
        staff_res = self._login('STAFF', 'rafiq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(staff_res.status_code, 200, staff_res.data)
        self.assertIn('access', staff_res.data)
        self.assertIn('refresh', staff_res.data)
        self.assertEqual(staff_res.data['actor_type'], 'STAFF')
        self.assertIn('pos.create_sale', staff_res.data['permissions'])

        # /api/auth/me/
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {staff_res.data['access']}")
        me_res = self.client.get('/api/auth/me/')
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.data['user']['email'], 'rafiq@dhakacare.test')

        # /api/auth/refresh/
        refresh_res = self.client.post(
            '/api/auth/refresh/', {'refresh': staff_res.data['refresh']}, format='json'
        )
        self.assertEqual(refresh_res.status_code, 200)
        self.assertIn('access', refresh_res.data)

        # /api/auth/logout/ revokes access token
        logout_res = self.client.post(
            '/api/auth/logout/', {'refresh': staff_res.data['refresh']}, format='json'
        )
        self.assertEqual(logout_res.status_code, 200)
        revoked_me = self.client.get('/api/auth/me/')
        self.assertEqual(revoked_me.status_code, 401)

        # SuperAdmin & Patient login
        self.client.credentials()
        sa_res = self._login('SUPER_ADMIN', 'root@saaspharmacy.test', 'Admin@1234')
        self.assertEqual(sa_res.status_code, 200)
        self.assertEqual(sa_res.data['actor_type'], 'SUPER_ADMIN')

        pat_res = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_res.status_code, 200)
        self.assertEqual(pat_res.data['actor_type'], 'PATIENT')

    def test_self_service_register_tenant_and_rbac_enforcement(self):
        reg_res = self.client.post(
            '/api/auth/register-tenant/',
            {
                'pharmacy_name': 'Banani Health Mart',
                'slug_subdomain': 'banani-mart',
                'owner_name': 'Dr. Karim',
                'owner_email': 'karim@bananimart.test',
                'owner_phone': '+8801799999999',
                'password': 'OwnerPass!123',
                'plan_code': 'basic',
            },
            format='json',
        )
        self.assertEqual(reg_res.status_code, 201, reg_res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_res.data['access']}")

        branches_res = self.client.get('/api/branches/')
        self.assertEqual(branches_res.status_code, 200)
        self.assertEqual(len(branches_res.data['results']), 1)

        # Basic plan disables telemedicine -> 403
        tele_res = self.client.get('/api/telemedicine-appointments/')
        self.assertEqual(tele_res.status_code, 403)

    def test_rbac_pos_checkout_rx_verify_and_tenant_isolation(self):
        from patients.models import Prescription

        cashier_login = self._login('STAFF', 'rafiq@dhakacare.test', 'Staff@1234')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {cashier_login.data['access']}")

        pending_rx = Prescription.objects.filter(
            verification_status=Prescription.VerificationStatus.PENDING
        ).first()
        # Cashier lacks prescriptions.verify -> 403
        forbidden_rx = self.client.patch(
            f'/api/prescriptions/{pending_rx.id}/',
            {'verification_status': 'VERIFIED'},
            format='json',
        )
        self.assertEqual(forbidden_rx.status_code, 403)

        # Cashier creates POS sales order -> 201 + stock deducted
        napa_batch = StockBatch.objects.get(batch_number='NP-2601')
        qty_before = napa_batch.available_qty
        sale_res = self.client.post(
            '/api/sales-orders/',
            {
                'invoice_no': 'INV-API-0099',
                'payment_method': 'CASH',
                'payment_status': 'PAID',
                'items': [{'batch': str(napa_batch.id), 'quantity': 5}],
            },
            format='json',
        )
        self.assertEqual(sale_res.status_code, 201, sale_res.data)
        napa_batch.refresh_from_db()
        self.assertEqual(napa_batch.available_qty, qty_before - 5)

        # Pharmacist can verify prescription -> 200
        pharm_login = self._login('STAFF', 'farhana@dhakacare.test', 'Staff@1234')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pharm_login.data['access']}")
        ok_rx = self.client.patch(
            f'/api/prescriptions/{pending_rx.id}/',
            {'verification_status': 'VERIFIED', 'pharmacist_notes': 'Checked'},
            format='json',
        )
        self.assertEqual(ok_rx.status_code, 200)
        self.assertEqual(ok_rx.data['verification_status'], 'VERIFIED')

        # Inventory alerts endpoint
        alerts_res = self.client.get('/api/inventory/alerts/')
        self.assertEqual(alerts_res.status_code, 200)
        self.assertIn('low_stock', alerts_res.data)

        # Cross-tenant isolation: Green Life owner cannot view Dhaka Care batch
        gl_login = self._login('STAFF', 'nusrat@greenlife.test', 'Staff@1234')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {gl_login.data['access']}")
        cross_res = self.client.get(f'/api/stock-batches/{napa_batch.id}/')
        self.assertEqual(cross_res.status_code, 403)

    def test_public_plans_and_unauthenticated_guard(self):
        self.client.credentials()
        public_plans = self.client.get('/api/subscription-plans/')
        self.assertEqual(public_plans.status_code, 200)
        self.assertGreaterEqual(len(public_plans.data['results']), 3)

        unauth_batches = self.client.get('/api/stock-batches/')
        self.assertEqual(unauth_batches.status_code, 401)


class PatientPortalAndSubscriptionFlowTests(APITestCase):
    def setUp(self):
        call_command('seed_dummy_data', stdout=StringIO())

    def test_patient_portal_overview_upload_rx_and_book_appointment(self):
        pat_login = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia.rahman@patient.test',
                'password': 'Patient@1234',
                'tenant_slug': 'dhaka-care',
            },
            format='json',
        )
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        # Patient cannot access staff-only endpoints
        forbidden_stock = self.client.get('/api/stock-batches/')
        self.assertEqual(forbidden_stock.status_code, 403)

        overview = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(overview.status_code, 200)
        self.assertGreaterEqual(len(overview.data['profiles']), 1)
        self.assertGreaterEqual(len(overview.data['doctors']), 1)

        patient_id = overview.data['profiles'][0]['id']
        doctor_id = overview.data['doctors'][0]['id']

        rx_res = self.client.post(
            '/api/patient-portal/prescriptions/',
            {
                'patient': patient_id,
                'doctor_name': 'Dr. Mahmudul Karim',
                'hospital_or_chamber': 'Dhaka Care Telemedicine',
                'file_url': 'https://cdn.example.com/rx/sadia-new.jpg',
            },
            format='json',
        )
        self.assertEqual(rx_res.status_code, 201, rx_res.data)
        self.assertEqual(rx_res.data['verification_status'], 'PENDING')

        appt_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': (timezone.now() + timedelta(days=3)).isoformat(),
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
            },
            format='json',
        )
        self.assertEqual(appt_res.status_code, 201, appt_res.data)
        self.assertTrue(appt_res.data['meeting_room_url'].startswith('https://'))

    def test_owner_upgrade_plan_unlocks_gated_feature(self):
        reg_res = self.client.post(
            '/api/auth/register-tenant/',
            {
                'pharmacy_name': 'Upgrade Demo Rx',
                'slug_subdomain': 'upgrade-demo',
                'owner_name': 'Owner Upgrade',
                'owner_email': 'owner@upgradedemo.test',
                'owner_phone': '+8801788888888',
                'password': 'OwnerPass!123',
                'plan_code': 'basic',
            },
            format='json',
        )
        self.assertEqual(reg_res.status_code, 201, reg_res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_res.data['access']}")

        # Basic plan locks telemedicine -> 403
        locked_res = self.client.get('/api/telemedicine-appointments/')
        self.assertEqual(locked_res.status_code, 403)

        # Owner upgrades to Pro plan -> 201 + unlocks telemedicine immediately
        sub_res = self.client.post(
            '/api/tenant-subscriptions/subscribe/',
            {
                'plan_code': 'pro',
                'billing_cycle': 'YEARLY',
                'payment_gateway': 'BKASH',
                'pay_now': True,
            },
            format='json',
        )
        self.assertEqual(sub_res.status_code, 201, sub_res.data)
        self.assertEqual(sub_res.data['subscription']['status'], 'ACTIVE')
        self.assertEqual(sub_res.data['invoice']['payment_status'], 'PAID')
        self.assertIn('telemedicine', sub_res.data['plan_features'])

        unlocked_res = self.client.get('/api/telemedicine-appointments/')
        self.assertEqual(unlocked_res.status_code, 200)


class FullBlueprintFeaturesTests(APITestCase):
    def setUp(self):
        call_command('seed_dummy_data', stdout=StringIO())

    def _login(self, actor_type: str, email: str, password: str, tenant_slug: str = ''):
        payload = {'actor_type': actor_type, 'email': email, 'password': password}
        if tenant_slug:
            payload['tenant_slug'] = tenant_slug
        return self.client.post('/api/auth/login/', payload, format='json')

    def test_subdomain_workspace_update_and_public_resolve(self):
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(owner_login.status_code, 200, owner_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")

        patch_res = self.client.patch(
            '/api/tenants/my-workspace/',
            {
                'slug_subdomain': 'rosida-dhaka',
                'tagline': 'Rosida 24/7 Smart Pharmacy Storefront',
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        self.assertEqual(patch_res.data['slug_subdomain'], 'rosida-dhaka')

        # Public slug resolution works anonymously
        self.client.credentials()
        resolve_res = self.client.get('/api/tenants/resolve/rosida-dhaka/')
        self.assertEqual(resolve_res.status_code, 200, resolve_res.data)
        self.assertEqual(resolve_res.data['tenant']['slug_subdomain'], 'rosida-dhaka')
        self.assertGreaterEqual(len(resolve_res.data['categories']), 1)
        self.assertGreaterEqual(len(resolve_res.data['featured_batches']), 1)

    def test_super_admin_overview_and_rbac_guard(self):
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")
        denied = self.client.get('/api/super-admin/overview/')
        self.assertEqual(denied.status_code, 403)

        self.client.credentials()
        sa_login = self._login('SUPER_ADMIN', 'root@saaspharmacy.test', 'Admin@1234')
        self.assertEqual(sa_login.status_code, 200, sa_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {sa_login.data['access']}")
        overview = self.client.get('/api/super-admin/overview/')
        self.assertEqual(overview.status_code, 200, overview.data)
        self.assertGreaterEqual(overview.data['counts']['tenants'], 2)
        self.assertGreaterEqual(overview.data['counts']['categories'], 5)
        self.assertGreaterEqual(overview.data['counts']['doctors'], 1)

    def test_medicine_categories_stock_out_and_erx_tests(self):
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")

        cat_res = self.client.post(
            '/api/medicine-categories/',
            {'name': 'Pediatric Syrup', 'description': 'Children suspensions'},
            format='json',
        )
        self.assertEqual(cat_res.status_code, 201, cat_res.data)
        cat_id = cat_res.data['id']

        med_res = self.client.post(
            '/api/medicines/',
            {
                'category': cat_id,
                'brand_name': 'Napa Drops',
                'generic_name': 'Paracetamol',
                'strength': '80mg/ml',
                'dosage_form': 'Drops',
                'reorder_threshold': 15,
            },
            format='json',
        )
        self.assertEqual(med_res.status_code, 201, med_res.data)
        self.assertEqual(med_res.data['category_name'], 'Pediatric Syrup')
        self.assertEqual(med_res.data['stock_status'], 'OUT_OF_STOCK')
        self.assertEqual(med_res.data['total_available_qty'], 0)

        # Creating a medicine with opening stock immediately creates a StockBatch & IN_STOCK status
        stocked_med_res = self.client.post(
            '/api/medicines/',
            {
                'category': cat_id,
                'brand_name': 'Sergel',
                'generic_name': 'Esomeprazole',
                'strength': '20mg',
                'dosage_form': 'Capsule',
                'reorder_threshold': 20,
                'initial_stock_qty': 60,
                'purchase_price': 4.5,
                'selling_price': 7.0,
            },
            format='json',
        )
        self.assertEqual(stocked_med_res.status_code, 201, stocked_med_res.data)
        self.assertEqual(stocked_med_res.data['total_available_qty'], 60)
        self.assertEqual(stocked_med_res.data['stock_status'], 'IN_STOCK')

        # Doctor issues E-Prescription with diagnostic lab tests
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(doc_login.status_code, 200, doc_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")

        patients_res = self.client.get('/api/patients/')
        self.assertEqual(patients_res.status_code, 200)
        patient_id = patients_res.data['results'][0]['id']

        erx_res = self.client.post(
            '/api/e-prescriptions/',
            {
                'patient': patient_id,
                'diagnosis': 'Viral Fever',
                'general_advice': 'Hydrate well',
                'items': [
                    {
                        'medicine': med_res.data['id'],
                        'medicine_name_text': 'Napa Drops 80mg/ml',
                        'dosage_schedule': '1+1+1',
                        'duration_days': 5,
                        'total_quantity': 1,
                        'meal_instruction': 'After meal',
                    }
                ],
                'tests': [
                    {'test_name': 'Dengue NS1 Antigen', 'instructions': 'Immediate test'},
                    {'test_name': 'CBC', 'instructions': 'Morning blood sample'},
                ],
            },
            format='json',
        )
        self.assertEqual(erx_res.status_code, 201, erx_res.data)
        self.assertEqual(len(erx_res.data['tests']), 2)
        self.assertEqual(erx_res.data['tests'][0]['test_name'], 'Dengue NS1 Antigen')

    def test_course_refill_alert_dose_log_and_online_order_flow(self):
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")

        patients_res = self.client.get('/api/patients/')
        sadia = next(p for p in patients_res.data['results'] if 'Sadia' in p['full_name'])

        # Create a 30-day prescribed / 10-day dispensed course that started 9 days ago
        course_res = self.client.post(
            '/api/medication-courses/',
            {
                'patient': sadia['id'],
                'medicine_name': 'Cardivas 3.125mg',
                'dosage_schedule': '1+0+1',
                'prescribed_days': 30,
                'dispensed_days': 10,
                'start_date': (timezone.localdate() - timedelta(days=9)).isoformat(),
            },
            format='json',
        )
        self.assertEqual(course_res.status_code, 201, course_res.data)
        self.assertEqual(course_res.data['remaining_days'], 20)
        self.assertEqual(course_res.data['notify_on_day'], 9)

        # Trigger smart notification evaluation twice to verify idempotency
        eval_1 = self.client.post('/api/smart-notifications/evaluate/', {}, format='json')
        self.assertEqual(eval_1.status_code, 200, eval_1.data)
        self.assertGreaterEqual(eval_1.data['created_count'], 1)

        eval_2 = self.client.post('/api/smart-notifications/evaluate/', {}, format='json')
        self.assertEqual(eval_2.status_code, 200)
        self.assertEqual(eval_2.data['created_count'], 0)

        # Patient logs daily dose, marks notification read, and places an online order
        self.client.credentials()
        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        overview = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(overview.status_code, 200, overview.data)
        self.assertGreaterEqual(len(overview.data['notifications']), 1)
        self.assertGreaterEqual(len(overview.data['available_batches']), 1)

        dose_res = self.client.post(
            '/api/patient-portal/dose-logs/',
            {
                'course': course_res.data['id'],
                'dose_slot': 'MORNING',
                'status': 'TAKEN',
                'notes': 'Took after breakfast',
            },
            format='json',
        )
        self.assertIn(dose_res.status_code, (200, 201), dose_res.data)
        self.assertEqual(dose_res.data['status'], 'TAKEN')

        notif_id = overview.data['notifications'][0]['id']
        read_res = self.client.patch(
            f'/api/patient-portal/notifications/{notif_id}/read/',
            {'is_read': True},
            format='json',
        )
        self.assertEqual(read_res.status_code, 200, read_res.data)
        self.assertTrue(read_res.data['is_read'])

        batch = overview.data['available_batches'][0]
        initial_qty = batch['available_qty']
        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': sadia['id'],
                'payment_method': 'MOBILE_BANKING',
                'items': [{'batch': batch['id'], 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        self.assertTrue(order_res.data['invoice_no'].startswith('WEB-'))
        updated_batch = StockBatch.objects.get(pk=batch['id'])
        self.assertEqual(updated_batch.available_qty, initial_qty - 2)

        # Staff refills the course by +10 days
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")
        refill_res = self.client.post(
            f"/api/medication-courses/{course_res.data['id']}/refill/",
            {'additional_days': 10},
            format='json',
        )
        self.assertEqual(refill_res.status_code, 200, refill_res.data)
        self.assertEqual(refill_res.data['dispensed_days'], 20)
        self.assertEqual(refill_res.data['remaining_days'], 10)

    def test_dashboard_summary_endpoint(self):
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(owner_login.status_code, 200, owner_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")

        res = self.client.get('/api/dashboard/summary/')
        self.assertEqual(res.status_code, 200, res.data)
        for key in (
            'workspace',
            'kpis',
            'revenue_series',
            'category_distribution',
            'rack_zones',
            'out_of_stock_medicines',
            'low_stock_batches',
            'active_courses',
            'smart_notifications',
            'recent_orders',
            'upcoming_appointments',
        ):
            self.assertIn(key, res.data)

        self.assertEqual(res.data['workspace']['slug_subdomain'], 'dhaka-care')
        self.assertEqual(len(res.data['revenue_series']), 7)
        self.assertGreaterEqual(res.data['kpis']['total_medicines'], 6)
        self.assertGreaterEqual(res.data['kpis']['out_of_stock_count'], 1)
        self.assertGreaterEqual(len(res.data['smart_notifications']), 1)

        # Invalid/demo non-UUID tenant & branch params as SuperAdmin should not crash with 500
        sa_login = self._login('SUPER_ADMIN', 'root@saaspharmacy.test', 'Admin@1234')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {sa_login.data['access']}")
        safe_summary = self.client.get('/api/dashboard/summary/?tenant=t-dhaka-care&branch=b-dc-main')
        self.assertEqual(safe_summary.status_code, 200, safe_summary.data)
        safe_notifs = self.client.get('/api/smart-notifications/?tenant=t-dhaka-care')
        self.assertEqual(safe_notifs.status_code, 200, safe_notifs.data)

    def test_simplejwt_claims_and_tightened_rbac_permissions(self):
        from rest_framework_simplejwt.tokens import AccessToken, RefreshToken

        sa_login = self._login('SUPER_ADMIN', 'root@saaspharmacy.test', 'Admin@1234')
        self.assertEqual(sa_login.status_code, 200, sa_login.data)

        access_obj = AccessToken(sa_login.data['access'])
        refresh_obj = RefreshToken(sa_login.data['refresh'])
        self.assertEqual(access_obj['actor_type'], 'SUPER_ADMIN')
        self.assertEqual(access_obj['token_type'], 'access')
        self.assertEqual(refresh_obj['token_type'], 'refresh')
        self.assertTrue(access_obj.get('jti'))

        # Refresh access token via SimpleJWT
        refresh_res = self.client.post(
            '/api/auth/refresh/', {'refresh': sa_login.data['refresh']}, format='json'
        )
        self.assertEqual(refresh_res.status_code, 200, refresh_res.data)
        self.assertEqual(AccessToken(refresh_res.data['access'])['actor_type'], 'SUPER_ADMIN')

        # Cashier lacks rbac.manage_roles -> 403 on audit logs, workspace PATCH, and subscribe POST
        cashier_login = self._login('STAFF', 'rafiq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(cashier_login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {cashier_login.data['access']}")

        self.assertEqual(self.client.get('/api/audit-logs/').status_code, 403)
        self.assertEqual(
            self.client.patch(
                '/api/tenants/my-workspace/', {'tagline': 'Blocked'}, format='json'
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                '/api/tenant-subscriptions/subscribe/', {'plan_code': 'pro'}, format='json'
            ).status_code,
            403,
        )

        # Pharmacy Owner succeeds -> 200
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")
        self.assertEqual(self.client.get('/api/audit-logs/').status_code, 200)

        # Pharmacy Owner RBAC Role CRUD: default role delete blocked (400), custom role create/patch/delete works
        roles_res = self.client.get('/api/roles/')
        self.assertEqual(roles_res.status_code, 200)
        owner_role = next(r for r in roles_res.data['results'] if r['is_system_default'])
        self.assertEqual(self.client.delete(f"/api/roles/{owner_role['id']}/").status_code, 400)

        perms_res = self.client.get('/api/permissions/')
        self.assertEqual(perms_res.status_code, 200)
        first_perm_id = perms_res.data['results'][0]['id']

        custom_create = self.client.post(
            '/api/roles/',
            {
                'name': 'Shift Supervisor',
                'description': 'Handles shift handover',
                'permission_ids': [first_perm_id],
            },
            format='json',
        )
        self.assertEqual(custom_create.status_code, 201, custom_create.data)
        self.assertEqual(len(custom_create.data['permissions']), 1)

        custom_patch = self.client.patch(
            f"/api/roles/{custom_create.data['id']}/",
            {'name': 'Senior Supervisor', 'permission_ids': []},
            format='json',
        )
        self.assertEqual(custom_patch.status_code, 200, custom_patch.data)
        self.assertEqual(custom_patch.data['name'], 'Senior Supervisor')
        self.assertEqual(len(custom_patch.data['permissions']), 0)

        custom_delete = self.client.delete(f"/api/roles/{custom_create.data['id']}/")
        self.assertEqual(custom_delete.status_code, 204)

        # Assign and revoke role via UserRole endpoints + check user_role_id exposure
        users_res = self.client.get('/api/users/')
        self.assertEqual(users_res.status_code, 200)
        cashier_user = next(
            u for u in users_res.data['results'] if u['email'] == 'rafiq@dhakacare.test'
        )
        self.assertTrue(all('user_role_id' in r for r in cashier_user['roles']))

        recreate = self.client.post(
            '/api/roles/',
            {'name': 'Audit Reviewer', 'description': 'Checks logs', 'permission_ids': [first_perm_id]},
            format='json',
        )
        self.assertEqual(recreate.status_code, 201)
        assign_res = self.client.post(
            '/api/user-roles/',
            {'user': cashier_user['id'], 'role': recreate.data['id']},
            format='json',
        )
        self.assertEqual(assign_res.status_code, 201, assign_res.data)
        revoke_res = self.client.delete(f"/api/user-roles/{assign_res.data['id']}/")
        self.assertEqual(revoke_res.status_code, 204)

    def test_super_admin_plan_builder_subscriber_management_and_monitoring(self):
        sa_login = self._login('SUPER_ADMIN', 'root@saaspharmacy.test', 'Admin@1234')
        self.assertEqual(sa_login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {sa_login.data['access']}")

        # 1. Create plan with feature_toggles and verify auto-created PlanFeatures
        plan_res = self.client.post(
            '/api/subscription-plans/',
            {
                'plan_name': 'Enterprise Chain',
                'plan_code': 'enterprise',
                'monthly_price': '199.99',
                'yearly_price': '1999.99',
                'max_users': 100,
                'max_branches': 25,
                'feature_toggles': {
                    'custom_subdomain': {'is_enabled': True, 'usage_limit': 1},
                    'smart_notifications': {'is_enabled': False, 'usage_limit': 0},
                },
            },
            format='json',
        )
        self.assertEqual(plan_res.status_code, 201, plan_res.data)
        self.assertEqual(len(plan_res.data['plan_features']), 7)
        smart_pf = next(
            pf for pf in plan_res.data['plan_features'] if pf['feature_key'] == 'smart_notifications'
        )
        self.assertFalse(smart_pf['is_enabled'])

        # 2. Unlock feature + update plan price/limits
        pf_patch = self.client.patch(
            f"/api/plan-features/{smart_pf['id']}/",
            {'is_enabled': True, 'usage_limit': None},
            format='json',
        )
        self.assertEqual(pf_patch.status_code, 200, pf_patch.data)
        self.assertTrue(pf_patch.data['is_enabled'])

        plan_patch = self.client.patch(
            f"/api/subscription-plans/{plan_res.data['id']}/",
            {'monthly_price': '249.99', 'max_branches': 30},
            format='json',
        )
        self.assertEqual(plan_patch.status_code, 200)
        self.assertEqual(plan_patch.data['max_branches'], 30)

        # 3. Inspect Super Admin Global Overview (commerce, subscribers, health, audit logs)
        overview_res = self.client.get('/api/super-admin/overview/')
        self.assertEqual(overview_res.status_code, 200, overview_res.data)
        self.assertIn('commerce_overview', overview_res.data)
        self.assertIn('subscribers', overview_res.data)
        self.assertIn('recent_audit_logs', overview_res.data)
        self.assertIn('system_health', overview_res.data)
        self.assertEqual(overview_res.data['system_health']['database_status'], 'HEALTHY')
        self.assertGreaterEqual(len(overview_res.data['subscribers']), 2)

        # 4. Suspend and re-activate a subscriber tenant + switch their plan
        green_life = next(
            s for s in overview_res.data['subscribers'] if s['slug_subdomain'] == 'green-life'
        )
        susp_res = self.client.patch(
            f"/api/tenants/{green_life['tenant_id']}/",
            {'account_status': 'SUSPENDED'},
            format='json',
        )
        self.assertEqual(susp_res.status_code, 200)
        self.assertEqual(susp_res.data['account_status'], 'SUSPENDED')

        act_res = self.client.patch(
            f"/api/tenants/{green_life['tenant_id']}/",
            {'account_status': 'ACTIVE'},
            format='json',
        )
        self.assertEqual(act_res.status_code, 200)

        switch_res = self.client.post(
            '/api/tenant-subscriptions/subscribe/',
            {
                'tenant': green_life['tenant_id'],
                'plan_code': 'enterprise',
                'billing_cycle': 'YEARLY',
                'payment_gateway': 'STRIPE',
                'pay_now': True,
            },
            format='json',
        )
        self.assertEqual(switch_res.status_code, 201, switch_res.data)
        self.assertEqual(switch_res.data['subscription']['plan_code'], 'enterprise')

        # 5. Super Admin per-tenant detailed monitoring breakdown
        detail_res = self.client.get(f"/api/super-admin/tenants/{green_life['tenant_id']}/details/")
        self.assertEqual(detail_res.status_code, 200, detail_res.data)
        self.assertEqual(detail_res.data['tenant']['id'], green_life['tenant_id'])
        self.assertIn('counts', detail_res.data)
        for key in ('total_medicines', 'total_staff', 'total_doctors', 'total_patients'):
            self.assertIn(key, detail_res.data['counts'])
        self.assertIn('medicines', detail_res.data)
        self.assertIn('staff', detail_res.data)
        self.assertIn('doctors', detail_res.data)
        self.assertIn('patients', detail_res.data)
        self.assertGreaterEqual(len(detail_res.data['staff']), 1)

        # Unknown tenant returns 404
        not_found_res = self.client.get(
            '/api/super-admin/tenants/00000000-0000-0000-0000-000000000000/details/'
        )
        self.assertEqual(not_found_res.status_code, 404)

        # Pharmacy staff cannot access super admin tenant details
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(owner_login.status_code, 200, owner_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")
        staff_denied = self.client.get(
            f"/api/super-admin/tenants/{green_life['tenant_id']}/details/"
        )
        self.assertEqual(staff_denied.status_code, 403)

    def test_sales_order_fulfillment_notification_and_atomic_restock(self):
        # Resolve Sadia's patient record as pharmacy staff, then place an online WEB- order as patient
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(owner_login.status_code, 200, owner_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")
        patients_res = self.client.get('/api/patients/')
        sadia = next(p for p in patients_res.data['results'] if 'Sadia' in p['full_name'])

        self.client.credentials()
        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")
        overview = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(overview.status_code, 200, overview.data)
        batch = overview.data['available_batches'][0]
        starting_qty = batch['available_qty']

        online_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': sadia['id'],
                'payment_method': 'MOBILE_BANKING',
                'items': [{'batch': batch['id'], 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(online_res.status_code, 201, online_res.data)
        self.assertEqual(StockBatch.objects.get(pk=batch['id']).available_qty, starting_qty - 2)

        # Pharmacy staff lists online orders with filter and confirms WEB- order -> PAID + SmartNotification
        owner_login = self._login('STAFF', 'tariq@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(owner_login.status_code, 200, owner_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {owner_login.data['access']}")

        filtered = self.client.get('/api/sales-orders/?source=ONLINE&payment_status=PENDING')
        self.assertEqual(filtered.status_code, 200, filtered.data)
        results = filtered.data.get('results', filtered.data)
        matched = next(o for o in results if o['id'] == online_res.data['id'])
        self.assertEqual(matched['order_source'], 'ONLINE')
        self.assertTrue(matched['patient_name'])
        self.assertTrue(matched['branch_name'])

        notif_before = SmartNotification.objects.filter(
            patient_id=sadia['id'],
            notification_type=SmartNotification.NotificationType.ORDER_UPDATE,
        ).count()
        confirm_res = self.client.patch(
            f"/api/sales-orders/{online_res.data['id']}/",
            {'payment_status': SalesOrder.PaymentStatus.PAID},
            format='json',
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.data)
        self.assertEqual(confirm_res.data['payment_status'], SalesOrder.PaymentStatus.PAID)
        notif_after = SmartNotification.objects.filter(
            patient_id=sadia['id'],
            notification_type=SmartNotification.NotificationType.ORDER_UPDATE,
        ).count()
        self.assertEqual(notif_after, notif_before + 1)

        # Cancelling the order restores batch stock atomically and prevents reopening
        cancel_res = self.client.patch(
            f"/api/sales-orders/{online_res.data['id']}/",
            {'payment_status': SalesOrder.PaymentStatus.CANCELLED},
            format='json',
        )
        self.assertEqual(cancel_res.status_code, 200, cancel_res.data)
        self.assertEqual(cancel_res.data['payment_status'], SalesOrder.PaymentStatus.CANCELLED)
        self.assertEqual(StockBatch.objects.get(pk=batch['id']).available_qty, starting_qty)

        reopen_res = self.client.patch(
            f"/api/sales-orders/{online_res.data['id']}/",
            {'payment_status': SalesOrder.PaymentStatus.PAID},
            format='json',
        )
        self.assertEqual(reopen_res.status_code, 400)

    def test_end_to_end_patient_doctor_booking_erx_and_pharmacy_order(self):
        # 1. Patient inspects doctor availability and books a free slot (status PENDING)
        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        overview = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(overview.status_code, 200, overview.data)
        patient_id = overview.data['profiles'][0]['id']
        doctor_id = overview.data['doctors'][0]['id']
        batch = overview.data['available_batches'][0]

        # Find next Monday (always inside default Sun,Mon,Tue,Wed,Thu schedule)
        target_date = timezone.localdate() + timedelta(days=1)
        while target_date.weekday() != 0:
            target_date += timedelta(days=1)

        avail_res = self.client.get(
            f"/api/patient-portal/doctors/{doctor_id}/availability/?date={target_date.isoformat()}"
        )
        self.assertEqual(avail_res.status_code, 200, avail_res.data)
        self.assertTrue(avail_res.data['is_available_day'])
        free_slot = next(s for s in avail_res.data['slots'] if s['is_free'])

        book_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': free_slot['iso'],
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
                'patient_note': 'Mild wheezing at night',
            },
            format='json',
        )
        self.assertEqual(book_res.status_code, 201, book_res.data)
        self.assertEqual(book_res.data['booking_status'], 'PENDING')
        appt_id = book_res.data['id']

        # Double booking the exact same slot is rejected
        dup_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': free_slot['iso'],
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, 400)

        # 2. Doctor logs in, sees booking notification, confirms with Google Meet link + rescheduled time + note
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(doc_login.status_code, 200, doc_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")

        doc_notifs = self.client.get('/api/smart-notifications/')
        self.assertEqual(doc_notifs.status_code, 200, doc_notifs.data)
        doc_notif_list = doc_notifs.data.get('results', doc_notifs.data)
        self.assertTrue(
            any(n['notification_type'] == 'APPOINTMENT_BOOKED' for n in doc_notif_list)
        )

        next_free_slot = next(
            s for s in avail_res.data['slots'] if s['is_free'] and s['iso'] != free_slot['iso']
        )
        confirm_res = self.client.patch(
            f'/api/telemedicine-appointments/{appt_id}/',
            {
                'booking_status': 'CONFIRMED',
                'scheduled_at': next_free_slot['iso'],
                'meeting_room_url': 'https://meet.google.com/rxq-care-789',
                'doctor_note': 'Keep inhaler ready during our call.',
            },
            format='json',
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.data)
        self.assertEqual(confirm_res.data['booking_status'], 'CONFIRMED')
        self.assertEqual(confirm_res.data['meeting_room_url'], 'https://meet.google.com/rxq-care-789')
        self.assertEqual(confirm_res.data['doctor_note'], 'Keep inhaler ready during our call.')

        # 3. Doctor writes E-Prescription -> notifies patient and appears on patient overview
        erx_res = self.client.post(
            '/api/e-prescriptions/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'appointment': appt_id,
                'chief_complaints': 'Night cough',
                'diagnosis': 'Seasonal Bronchitis',
                'general_advice': 'Warm fluids',
                'items': [
                    {
                        'medicine': batch['medicine'],
                        'dosage_schedule': '1+0+1',
                        'duration_days': 14,
                        'total_quantity': 4,
                        'meal_instruction': 'After meal',
                    }
                ],
                'tests': [{'test_name': 'CBC', 'instructions': 'Morning sample'}],
            },
            format='json',
        )
        self.assertEqual(erx_res.status_code, 201, erx_res.data)
        erx_id = erx_res.data['id']

        # 4. Patient sees confirmation + E-Rx notifications and orders prescribed medicine quantity
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")
        pat_overview_2 = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(pat_overview_2.status_code, 200)
        notif_types = {n['notification_type'] for n in pat_overview_2.data['notifications']}
        self.assertIn('APPOINTMENT_CONFIRMED', notif_types)
        self.assertIn('ERX_ISSUED', notif_types)
        self.assertTrue(any(e['id'] == erx_id for e in pat_overview_2.data['e_prescriptions']))

        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': patient_id,
                'e_prescription': erx_id,
                'payment_method': 'MOBILE_BANKING',
                'items': [{'medicine': batch['medicine'], 'quantity': 3}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        self.assertEqual(str(order_res.data['e_prescription']), str(erx_id))

        # Pharmacy staff sees this order in SalesOrders & E-Rx is marked FULFILLED
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")
        erx_check = self.client.get(f'/api/e-prescriptions/{erx_id}/')
        self.assertEqual(erx_check.status_code, 200)
        self.assertEqual(erx_check.data['fulfillment_status'], 'FULFILLED')

    def test_booking_slot_matches_availability_after_15min_appointment(self):
        from datetime import datetime, time

        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        overview = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(overview.status_code, 200, overview.data)
        patient_id = overview.data['profiles'][0]['id']
        doctor_id = overview.data['doctors'][0]['id']
        patient_obj = Patient.objects.get(id=patient_id)
        doctor_obj = User.objects.get(id=doctor_id)

        # Choose a clean Monday at least 14 days out (avoids any seeded appointments)
        target_date = timezone.localdate() + timedelta(days=14)
        while target_date.weekday() != 0:
            target_date += timedelta(days=1)

        tz = timezone.get_current_timezone()
        early_dt = timezone.make_aware(datetime.combine(target_date, time(9, 44)), tz)
        TelemedicineAppointment.objects.create(
            tenant=patient_obj.tenant,
            patient=patient_obj,
            doctor_user=doctor_obj,
            scheduled_at=early_dt,
            duration_minutes=15,
            consultation_mode=TelemedicineAppointment.ConsultationMode.AUDIO,
            booking_status=TelemedicineAppointment.BookingStatus.SCHEDULED,
        )

        avail_res = self.client.get(
            f'/api/patient-portal/doctors/{doctor_id}/availability/?date={target_date.isoformat()}'
        )
        self.assertEqual(avail_res.status_code, 200, avail_res.data)
        slot_10 = next(s for s in avail_res.data['slots'] if s['time'] == '10:00')
        self.assertTrue(slot_10['is_free'])

        # 09:44-09:59 does NOT overlap 10:00-10:20 -> booking must succeed
        ok_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': slot_10['iso'],
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
            },
            format='json',
        )
        self.assertEqual(ok_res.status_code, 201, ok_res.data)

        # Overlapping 09:50 (overlaps 09:44-09:59) and duplicate 10:00 must be rejected
        overlap_dt = timezone.make_aware(datetime.combine(target_date, time(9, 50)), tz)
        overlap_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': overlap_dt.isoformat(),
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
            },
            format='json',
        )
        self.assertEqual(overlap_res.status_code, 400)

        dup_res = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': patient_id,
                'doctor_user': doctor_id,
                'scheduled_at': slot_10['iso'],
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
            },
            format='json',
        )
        self.assertEqual(dup_res.status_code, 400)

    def test_doctor_self_profile_and_schedule_update_ignores_role_escalation(self):
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(doc_login.status_code, 200, doc_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")

        get_res = self.client.get('/api/users/me/profile/')
        self.assertEqual(get_res.status_code, 200, get_res.data)
        self.assertEqual(get_res.data['user_type'], 'DOCTOR')

        patch_res = self.client.patch(
            '/api/users/me/profile/',
            {
                'specialty': 'Pulmonology & Respiratory Medicine',
                'qualification': 'MBBS, FCPS, MD',
                'consultation_fee': '650.00',
                'available_days': 'Sun,Mon,Tue,Thu',
                'slot_start_hour': 9,
                'slot_end_hour': 17,
                'bio': 'Updated clinical profile bio.',
                'user_type': 'OWNER',
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        self.assertEqual(patch_res.data['specialty'], 'Pulmonology & Respiratory Medicine')
        self.assertEqual(patch_res.data['consultation_fee'], '650.00')
        self.assertEqual(patch_res.data['available_days'], 'Sun,Mon,Tue,Thu')
        self.assertEqual(patch_res.data['user_type'], 'DOCTOR')

    def test_doctor_without_explicit_user_role_can_confirm_appointment_but_cannot_access_admin_logs(self):
        doctor = User.objects.get(email='dr.karim@dhakacare.test')
        UserRole.objects.filter(user=doctor).delete()

        appt = TelemedicineAppointment.objects.filter(doctor_user=doctor).first()
        self.assertIsNotNone(appt)

        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(doc_login.status_code, 200, doc_login.data)
        self.assertIn('telemedicine.consult', doc_login.data['permissions'])
        self.assertIn('patients.manage', doc_login.data['permissions'])

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")
        confirm_res = self.client.patch(
            f'/api/telemedicine-appointments/{appt.id}/',
            {
                'booking_status': 'CONFIRMED',
                'meeting_room_url': 'https://meet.google.com/doc-rbac-fix',
                'doctor_note': 'Confirmed without explicit UserRole fallback.',
            },
            format='json',
        )
        self.assertEqual(confirm_res.status_code, 200, confirm_res.data)
        self.assertEqual(confirm_res.data['booking_status'], 'CONFIRMED')

        # Baseline clinical permissions must not grant admin/audit access
        audit_res = self.client.get('/api/audit-logs/')
        self.assertEqual(audit_res.status_code, 403)

    def test_celery_reminder_tasks_and_trigger_endpoint(self):
        today = timezone.localdate()
        tenant = Tenant.objects.get(slug_subdomain='dhaka-care')
        patient = Patient.objects.filter(tenant=tenant).first()
        doctor = User.objects.get(email='dr.karim@dhakacare.test')
        medicine = Medicine.objects.filter(tenant=tenant).first()
        self.assertIsNotNone(patient)
        self.assertIsNotNone(medicine)

        # Active morning+night course with no logged MORNING dose yet
        course = MedicationCourse.objects.create(
            tenant=tenant,
            patient=patient,
            medicine=medicine,
            medicine_name='Cefuroxime 500mg',
            dosage_schedule='1+0+1',
            prescribed_days=14,
            dispensed_days=5,
            start_date=today,
            status=MedicationCourse.Status.ACTIVE,
        )

        # Already taken course should be skipped by MORNING reminder
        taken_course = MedicationCourse.objects.create(
            tenant=tenant,
            patient=patient,
            medicine=medicine,
            medicine_name='Omeprazole 20mg',
            dosage_schedule='1+0+0',
            prescribed_days=10,
            dispensed_days=10,
            start_date=today,
            status=MedicationCourse.Status.ACTIVE,
        )
        MedicationDoseLog.objects.create(
            tenant=tenant,
            patient=patient,
            course=taken_course,
            dose_date=today,
            dose_slot=MedicationDoseLog.DoseSlot.MORNING,
            status=MedicationDoseLog.DoseStatus.TAKEN,
        )

        dose_res = send_scheduled_dose_reminders(slot='MORNING', tenant_id=str(tenant.id))
        self.assertGreaterEqual(dose_res['created_count'], 1)
        self.assertGreaterEqual(dose_res['skipped_taken'], 1)
        self.assertTrue(
            SmartNotification.objects.filter(
                patient=patient,
                course=course,
                notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
            ).exists()
        )

        # Idempotent rerun creates 0 duplicates
        dose_rerun = send_scheduled_dose_reminders(slot='MORNING', tenant_id=str(tenant.id))
        self.assertEqual(dose_rerun['created_count'], 0)

        # RefillReminder scheduled for today gets marked SENT
        reminder = RefillReminder.objects.create(
            tenant=tenant,
            patient=patient,
            medicine=medicine,
            next_refill_date=today,
            channel=RefillReminder.Channel.WHATSAPP,
            reminder_status=RefillReminder.ReminderStatus.SCHEDULED,
        )
        refill_res = dispatch_due_refill_reminders(tenant_id=str(tenant.id))
        self.assertGreaterEqual(refill_res['dispatched_count'], 1)
        reminder.refresh_from_db()
        self.assertEqual(reminder.reminder_status, RefillReminder.ReminderStatus.SENT)

        # Upcoming confirmed appointment triggers both patient & doctor reminders
        TelemedicineAppointment.objects.create(
            tenant=tenant,
            patient=patient,
            doctor_user=doctor,
            scheduled_at=timezone.now() + timedelta(minutes=15),
            duration_minutes=15,
            consultation_mode=TelemedicineAppointment.ConsultationMode.VIDEO,
            booking_status=TelemedicineAppointment.BookingStatus.CONFIRMED,
            meeting_room_url='https://meet.google.com/imminent-call',
        )
        appt_res = send_upcoming_appointment_reminders(window_minutes=30, tenant_id=str(tenant.id))
        self.assertGreaterEqual(appt_res['created_count'], 2)

        # Patient is forbidden from triggering tenant reminder scheduler endpoint
        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")
        denied = self.client.post('/api/reminders/trigger/', {'slot': 'NIGHT'}, format='json')
        self.assertEqual(denied.status_code, 403)

        # Doctor can trigger /api/reminders/trigger/
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")
        trig_res = self.client.post('/api/reminders/trigger/', {'slot': 'NIGHT'}, format='json')
        self.assertEqual(trig_res.status_code, 200, trig_res.data)
        self.assertIn('dose_reminders', trig_res.data)
        self.assertIn('course_refill', trig_res.data)

    def test_chat_rest_endpoints_and_tenant_isolation(self):
        pat_login = self._login('PATIENT', 'sadia.rahman@patient.test', 'Patient@1234', 'dhaka-care')
        self.assertEqual(pat_login.status_code, 200, pat_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        threads_res = self.client.get('/api/chat/threads/')
        self.assertEqual(threads_res.status_code, 200, threads_res.data)
        self.assertGreaterEqual(len(threads_res.data['results']), 1)
        thread = threads_res.data['results'][0]

        send_res = self.client.post(
            '/api/chat/messages/',
            {
                'patient': thread['patient_id'],
                'doctor_user': thread['doctor_id'],
                'body': 'Doctor, should I take the antibiotic after dinner?',
            },
            format='json',
        )
        self.assertEqual(send_res.status_code, 201, send_res.data)
        self.assertEqual(send_res.data['sender_type'], 'PATIENT')

        # Unlinked patient from GreenLeaf cannot access Dhaka Care thread -> 403
        other_pat = Patient.objects.exclude(id=thread['patient_id']).first()
        self.assertIsNotNone(other_pat)
        forbidden = self.client.get(
            f"/api/chat/messages/?patient={other_pat.id}&doctor={thread['doctor_id']}"
        )
        self.assertIn(forbidden.status_code, (400, 403))

        # Doctor replies and marks patient message as read
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")
        read_res = self.client.post(
            '/api/chat/messages/read/',
            {'patient': thread['patient_id'], 'doctor_user': thread['doctor_id']},
            format='json',
        )
        self.assertEqual(read_res.status_code, 200)
        self.assertGreaterEqual(read_res.data['read_count'], 1)

        reply_res = self.client.post(
            '/api/chat/messages/',
            {
                'patient': thread['patient_id'],
                'doctor_user': thread['doctor_id'],
                'body': 'Yes, take it 30 minutes after your meal with water.',
            },
            format='json',
        )
        self.assertEqual(reply_res.status_code, 201)
        self.assertEqual(reply_res.data['sender_type'], 'DOCTOR')

        hist_res = self.client.get(
            f"/api/chat/messages/?patient={thread['patient_id']}&doctor={thread['doctor_id']}"
        )
        self.assertEqual(hist_res.status_code, 200)
        self.assertEqual(len(hist_res.data['results']), 2)

    def test_doctor_erx_notepad_create_patch_and_delete(self):
        doc_login = self._login('STAFF', 'dr.karim@dhakacare.test', 'Staff@1234', 'dhaka-care')
        self.assertEqual(doc_login.status_code, 200, doc_login.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {doc_login.data['access']}")

        tenant = Tenant.objects.get(slug_subdomain='dhaka-care')
        patient = Patient.objects.filter(tenant=tenant).first()
        doctor = User.objects.get(email='dr.karim@dhakacare.test')

        create_res = self.client.post(
            '/api/e-prescriptions/',
            {
                'tenant': str(tenant.id),
                'patient': str(patient.id),
                'doctor_user': str(doctor.id),
                'chief_complaints': 'Fever\nGeneralized Weakness\nCough',
                'diagnosis': 'Viral Fever',
                'general_advice': 'Drink plenty of fluids.',
                'patient_age': '23y 8m',
                'patient_weight': '69 kg',
                'follow_up_note': 'Follow-up within: 3 Days',
                'notepad_meta': {
                    'doctor_name': 'Dr. Mahmudul Karim',
                    'doctor_header_lines': 'MBBS, BCS\nGeneral Physician',
                    'date_text': '07 December, 2026',
                    'reference_no': 'JCGUB3HZAO',
                    'patient_name': patient.full_name,
                    'patient_gender': 'Male',
                    'patient_age': '23y 8m',
                    'patient_weight': '69 kg',
                    'follow_up_text': '3 Days',
                    'footer_text': 'Powered by Dhaka Care Pharmacy',
                },
                'items': [
                    {
                        'medicine': None,
                        'medicine_name_text': 'Cap. Sergel 20 mg (Esomeprazole Magnesium)',
                        'dosage_schedule': '1+0+1',
                        'duration_days': 10,
                        'total_quantity': 20,
                        'meal_instruction': 'খাওয়ার ১৫ মিনিট আগে',
                    }
                ],
                'tests': [{'test_name': 'CBC with ESR', 'instructions': ''}],
            },
            format='json',
        )
        self.assertEqual(create_res.status_code, 201, create_res.data)
        erx_id = create_res.data['id']
        self.assertEqual(create_res.data['notepad_meta']['reference_no'], 'JCGUB3HZAO')

        patch_res = self.client.patch(
            f'/api/e-prescriptions/{erx_id}/',
            {
                'diagnosis': 'Dengue Suspected',
                'notepad_meta': {
                    **create_res.data['notepad_meta'],
                    'follow_up_text': '5 Days',
                },
                'items': [
                    {
                        'medicine': None,
                        'medicine_name_text': 'Tab. Napa Extend 665 mg (Paracetamol)',
                        'dosage_schedule': '1+1+1',
                        'duration_days': 3,
                        'total_quantity': 9,
                        'meal_instruction': 'ভরাপেটে, জ্বর বা ব্যথা থাকলে',
                    }
                ],
                'tests': [{'test_name': 'Dengue NS1 Ag', 'instructions': 'Urgent'}],
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        self.assertEqual(patch_res.data['diagnosis'], 'Dengue Suspected')
        self.assertEqual(patch_res.data['notepad_meta']['follow_up_text'], '5 Days')
        self.assertEqual(len(patch_res.data['items']), 1)
        self.assertEqual(len(patch_res.data['tests']), 1)

        del_res = self.client.delete(f'/api/e-prescriptions/{erx_id}/')
        self.assertEqual(del_res.status_code, 204)


class ChannelsRealtimeTests(TransactionTestCase):
    """End-to-end ASGI WebSocket tests for real-time Notifications and Clinical Chat."""

    def setUp(self):
        call_command('seed_dummy_data', stdout=StringIO())
        self.patient_account = PatientAccount.objects.get(email='sadia.rahman@patient.test')
        self.patient = Patient.objects.filter(patient_account=self.patient_account).first()
        self.doctor = User.objects.get(email='dr.karim@dhakacare.test')
        self.other_patient = (
            Patient.objects.filter(tenant=self.patient.tenant)
            .exclude(id=self.patient.id)
            .first()
        )
        self.patient_token = issue_token_pair('PATIENT', self.patient_account)['access']
        self.doctor_token = issue_token_pair('STAFF', self.doctor)['access']

    def test_websocket_notifications_and_realtime_chat(self):
        async def _scenario():
            # 1. Unauthenticated WebSocket connection is rejected with 4001
            anon_comm = WebsocketCommunicator(asgi_application, '/ws/notifications/')
            connected, close_code = await anon_comm.connect()
            self.assertFalse(connected)
            self.assertEqual(close_code, 4001)

            # 2. Authenticated Patient connects to ws/notifications/
            pat_notif_comm = WebsocketCommunicator(
                asgi_application,
                f'/ws/notifications/?token={self.patient_token}',
            )
            connected, _ = await pat_notif_comm.connect()
            self.assertTrue(connected)
            welcome = await pat_notif_comm.receive_json_from()
            self.assertEqual(welcome['type'], 'connected')
            self.assertEqual(welcome['actor_type'], 'PATIENT')

            # Creating a SmartNotification pushes immediately to patient WS
            notif = await async_to_sync_to_thread_create_notif(self.patient)
            pushed = await pat_notif_comm.receive_json_from()
            self.assertEqual(pushed['type'], 'notification')
            self.assertEqual(pushed['notification']['id'], str(notif.id))
            self.assertIn('Night Dose', pushed['notification']['title'])

            # 3. Unauthorized chat room participant rejected with 4003
            bad_chat = WebsocketCommunicator(
                asgi_application,
                f'/ws/chat/{self.other_patient.id}/{self.doctor.id}/?token={self.patient_token}',
            )
            bad_connected, bad_code = await bad_chat.connect()
            self.assertFalse(bad_connected)
            self.assertEqual(bad_code, 4003)

            # 4. Patient & Doctor connect to the same chat room and exchange live messages
            room_path = f'/ws/chat/{self.patient.id}/{self.doctor.id}/'
            pat_chat = WebsocketCommunicator(
                asgi_application, f'{room_path}?token={self.patient_token}'
            )
            doc_chat = WebsocketCommunicator(
                asgi_application, f'{room_path}?token={self.doctor_token}'
            )
            p_ok, _ = await pat_chat.connect()
            d_ok, _ = await doc_chat.connect()
            self.assertTrue(p_ok and d_ok)
            self.assertEqual((await pat_chat.receive_json_from())['type'], 'room_ready')
            self.assertEqual((await doc_chat.receive_json_from())['type'], 'room_ready')

            await pat_chat.send_json_to({'action': 'typing', 'is_typing': True})
            doc_typing = await doc_chat.receive_json_from()
            self.assertEqual(doc_typing['type'], 'typing')
            self.assertTrue(doc_typing['typing']['is_typing'])
            # Patient also receives room typing broadcast; drain it
            await pat_chat.receive_json_from()

            await pat_chat.send_json_to(
                {'action': 'message', 'body': 'Hello Doctor, my fever is 101F.'}
            )
            doc_msg = await doc_chat.receive_json_from()
            self.assertEqual(doc_msg['type'], 'message')
            self.assertEqual(doc_msg['message']['body'], 'Hello Doctor, my fever is 101F.')
            self.assertEqual(doc_msg['message']['sender_type'], 'PATIENT')

            await pat_chat.disconnect()
            await doc_chat.disconnect()
            await pat_notif_comm.disconnect()

        from asgiref.sync import sync_to_async

        async_to_sync_to_thread_create_notif = sync_to_async(
            lambda p: SmartNotification.objects.create(
                tenant=p.tenant,
                patient=p,
                target_audience=SmartNotification.TargetAudience.PATIENT,
                notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                title='Night Dose Reminder: Azithromycin',
                message='Take 1 tablet tonight after dinner.',
                scheduled_for=timezone.localdate(),
                channel=SmartNotification.Channel.IN_APP,
                sent_at=timezone.now(),
            )
        )
        async_to_sync(_scenario)()
        self.assertTrue(
            ChatMessage.objects.filter(
                patient=self.patient,
                doctor_user=self.doctor,
                body='Hello Doctor, my fever is 101F.',
            ).exists()
        )

    def test_patient_portal_profile_patch_updates_personal_and_medical_profile(self):
        from rest_framework.test import APIClient

        api_client = APIClient()
        api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.patient_token}')
        res = api_client.patch(
            '/api/patient-portal/profile/',
            {
                'patient': str(self.patient.id),
                'full_name': 'Sadia Rahman Updated',
                'gender': 'FEMALE',
                'date_of_birth': '1994-06-15',
                'blood_group': 'O+',
                'address': 'Dhanmondi 27, Dhaka',
                'drug_allergies': 'Penicillin, Sulfa',
                'chronic_conditions': 'Mild Asthma',
                'current_medications': 'Montelukast 10mg',
                'emergency_notes': 'Call husband before procedure.',
            },
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['full_name'], 'Sadia Rahman Updated')
        self.assertEqual(res.data['blood_group'], 'O+')
        self.assertEqual(res.data['address'], 'Dhanmondi 27, Dhaka')
        self.assertEqual(res.data['medical_profile']['drug_allergies'], 'Penicillin, Sulfa')
        self.assertEqual(res.data['medical_profile']['chronic_conditions'], 'Mild Asthma')

        self.patient.refresh_from_db()
        self.assertEqual(self.patient.full_name, 'Sadia Rahman Updated')
        self.assertEqual(self.patient.medical_profile.emergency_notes, 'Call husband before procedure.')


class CorePharmacyOperationsTests(APITestCase):
    def setUp(self):
        call_command('seed_dummy_data', stdout=StringIO())

    def _login_staff(self, email: str, password: str, tenant_slug: str = 'dhaka-care'):
        res = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'STAFF',
                'email': email,
                'password': password,
                'tenant_slug': tenant_slug,
            },
            format='json',
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
        return res.data['user']

    def test_sales_return_credit_note_and_split_payment(self):
        import uuid
        from pharmacy.models import SalesOrder, StockBatch

        owner = self._login_staff('tariq@dhakacare.test', 'Staff@1234')
        batches_res = self.client.get('/api/stock-batches/')
        self.assertEqual(batches_res.status_code, 200)
        batch = batches_res.data['results'][0]
        initial_avail = int(batch['available_qty'])

        # 1. Create POS order with MIXED split payment
        order_res = self.client.post(
            '/api/sales-orders/',
            {
                'branch': batch['branch'],
                'cashier_user': owner['id'],
                'invoice_no': f'POS-SPLIT-{uuid.uuid4().hex[:5].upper()}',
                'discount_amount': '0.00',
                'tax_amount': '0.00',
                'payment_method': 'MIXED',
                'payment_breakdown': {'CASH': 50, 'MOBILE_BANKING': 50},
                'items': [{'batch': batch['id'], 'quantity': 4}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        self.assertEqual(order_res.data['payment_method'], 'MIXED')
        self.assertEqual(order_res.data['payment_breakdown']['CASH'], 50)
        sale_item_id = order_res.data['line_items'][0]['id']

        batch_obj = StockBatch.objects.get(pk=batch['id'])
        self.assertEqual(batch_obj.available_qty, initial_avail - 4)

        # 2. Partial sales return (2 of 4 units) -> restocks 2 units and marks order PARTIAL
        partial_ret = self.client.post(
            '/api/sales-returns/',
            {
                'sale_order': order_res.data['id'],
                'reason': 'Patient bought extra strip',
                'refund_method': 'CASH',
                'restock_items': True,
                'items': [{'sale_item': sale_item_id, 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(partial_ret.status_code, 201, partial_ret.data)
        self.assertTrue(partial_ret.data['credit_note_no'].startswith('CN-'))

        batch_obj.refresh_from_db()
        self.assertEqual(batch_obj.available_qty, initial_avail - 2)
        order_obj = SalesOrder.objects.get(pk=order_res.data['id'])
        self.assertEqual(order_obj.payment_status, SalesOrder.PaymentStatus.PARTIAL)

        # 3. Over-return (trying to return 3 when only 2 remain) -> 400
        over_ret = self.client.post(
            '/api/sales-returns/',
            {
                'sale_order': order_res.data['id'],
                'refund_method': 'CASH',
                'items': [{'sale_item': sale_item_id, 'quantity': 3}],
            },
            format='json',
        )
        self.assertEqual(over_ret.status_code, 400)

        # 4. Return remaining 2 units -> restocks all 4 and marks order REFUNDED
        full_ret = self.client.post(
            '/api/sales-returns/',
            {
                'sale_order': order_res.data['id'],
                'refund_method': 'CASH',
                'restock_items': True,
                'items': [{'sale_item': sale_item_id, 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(full_ret.status_code, 201, full_ret.data)
        batch_obj.refresh_from_db()
        self.assertEqual(batch_obj.available_qty, initial_avail)
        order_obj.refresh_from_db()
        self.assertEqual(order_obj.payment_status, SalesOrder.PaymentStatus.REFUNDED)

    def test_stock_adjustment_and_supplier_debit_note(self):
        from pharmacy.models import StockBatch

        self._login_staff('tariq@dhakacare.test', 'Staff@1234')
        batches_res = self.client.get('/api/stock-batches/')
        batch = batches_res.data['results'][0]
        avail = int(batch['available_qty'])

        # Record damaged adjustment (deducts qty)
        dmg_res = self.client.post(
            '/api/stock-adjustments/',
            {
                'batch': batch['id'],
                'adjustment_type': 'DAMAGED',
                'quantity': 3,
                'reason': 'Water damage in storage box',
            },
            format='json',
        )
        self.assertEqual(dmg_res.status_code, 201, dmg_res.data)
        batch_obj = StockBatch.objects.get(pk=batch['id'])
        self.assertEqual(batch_obj.available_qty, avail - 3)

        # Supplier return generates automatic DN- debit note
        ret_res = self.client.post(
            '/api/stock-adjustments/',
            {
                'batch': batch['id'],
                'adjustment_type': 'SUPPLIER_RETURN',
                'quantity': 2,
                'reason': 'Near expiry return to vendor',
            },
            format='json',
        )
        self.assertEqual(ret_res.status_code, 201, ret_res.data)
        self.assertTrue(ret_res.data['debit_note_no'].startswith('DN-'))
        batch_obj.refresh_from_db()
        self.assertEqual(batch_obj.available_qty, avail - 5)

        # Recount in restores qty cleanly
        inc_res = self.client.post(
            '/api/stock-adjustments/',
            {
                'batch': batch['id'],
                'adjustment_type': 'RECOUNT_IN',
                'quantity': 5,
                'reason': 'Physical audit recount surplus',
            },
            format='json',
        )
        self.assertEqual(inc_res.status_code, 201, inc_res.data)
        batch_obj.refresh_from_db()
        self.assertEqual(batch_obj.available_qty, avail)

    def test_inter_branch_stock_transfer_lifecycle(self):
        from pharmacy.models import StockBatch
        from tenants.models import Branch

        self._login_staff('tariq@dhakacare.test', 'Staff@1234')
        branches = Branch.objects.filter(tenant__slug_subdomain='dhaka-care')
        src_branch = branches.first()
        dest_branch = branches.exclude(pk=src_branch.pk).first()
        if dest_branch is None:
            dest_branch = Branch.objects.create(
                tenant=src_branch.tenant,
                branch_name='Uttara Branch',
                branch_code='DC-UTT',
                phone='+8801700001122',
                address='Sector 7, Uttara',
            )

        src_batch = StockBatch.objects.filter(
            tenant=src_branch.tenant, branch=src_branch, available_qty__gte=10
        ).first()
        src_avail_before = src_batch.available_qty

        # 1. Request transfer
        req_res = self.client.post(
            '/api/stock-transfers/',
            {
                'source_branch': str(src_branch.id),
                'destination_branch': str(dest_branch.id),
                'source_batch': str(src_batch.id),
                'quantity': 5,
                'notes': 'Urgent stock replenishment',
            },
            format='json',
        )
        self.assertEqual(req_res.status_code, 201, req_res.data)
        transfer_id = req_res.data['id']
        self.assertEqual(req_res.data['status'], 'REQUESTED')

        # 2. Dispatch -> deducts from source branch batch
        disp_res = self.client.patch(
            f'/api/stock-transfers/{transfer_id}/',
            {'status': 'DISPATCHED'},
            format='json',
        )
        self.assertEqual(disp_res.status_code, 200, disp_res.data)
        self.assertEqual(disp_res.data['status'], 'DISPATCHED')
        src_batch.refresh_from_db()
        self.assertEqual(src_batch.available_qty, src_avail_before - 5)

        # 3. Receive -> creates or increments batch at destination branch
        recv_res = self.client.patch(
            f'/api/stock-transfers/{transfer_id}/',
            {'status': 'RECEIVED'},
            format='json',
        )
        self.assertEqual(recv_res.status_code, 200, recv_res.data)
        self.assertEqual(recv_res.data['status'], 'RECEIVED')
        self.assertIsNotNone(recv_res.data['destination_batch'])

        dest_batch = StockBatch.objects.get(pk=recv_res.data['destination_batch'])
        self.assertEqual(dest_batch.branch_id, dest_branch.id)
        self.assertGreaterEqual(dest_batch.available_qty, 5)

    def test_multipart_prescription_and_lab_report_upload(self):
        import tempfile
        from django.core.files.uploadedfile import SimpleUploadedFile
        from django.test import override_settings

        temp_media = tempfile.mkdtemp()
        with override_settings(MEDIA_ROOT=temp_media):
            # Patient uploads a real prescription scan file
            pat_login = self.client.post(
                '/api/auth/login/',
                {
                    'actor_type': 'PATIENT',
                    'email': 'sadia.rahman@patient.test',
                    'password': 'Patient@1234',
                    'tenant_slug': 'dhaka-care',
                },
                format='json',
            )
            self.assertEqual(pat_login.status_code, 200)
            self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

            overview = self.client.get('/api/patient-portal/overview/')
            self.assertEqual(overview.status_code, 200)
            patient_id = overview.data['profiles'][0]['id']

            rx_file = SimpleUploadedFile(
                'rx_scan.png',
                b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR',
                content_type='image/png',
            )
            upload_res = self.client.post(
                '/api/patient-portal/prescriptions/',
                {
                    'patient': patient_id,
                    'doctor_name': 'Dr. Karim',
                    'hospital_or_chamber': 'Dhaka Care Clinic',
                    'uploaded_file': rx_file,
                },
                format='multipart',
            )
            self.assertEqual(upload_res.status_code, 201, upload_res.data)
            self.assertIn('/media/prescriptions/', upload_res.data['file_url'])

            # Doctor issues E-Rx with a diagnostic test, then patient uploads lab report PDF
            self._login_staff('dr.karim@dhakacare.test', 'Staff@1234')
            erx_res = self.client.post(
                '/api/e-prescriptions/',
                {
                    'patient': patient_id,
                    'diagnosis': 'Suspected Infection',
                    'items': [],
                    'tests': [{'test_name': 'CBC Blood Test', 'instructions': 'Fasting'}],
                },
                format='json',
            )
            self.assertEqual(erx_res.status_code, 201, erx_res.data)
            test_id = erx_res.data['tests'][0]['id']

            self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")
            lab_pdf = SimpleUploadedFile(
                'cbc_report.pdf',
                b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF',
                content_type='application/pdf',
            )
            test_patch = self.client.patch(
                f'/api/e-prescription-tests/{test_id}/',
                {
                    'report_file': lab_pdf,
                    'result_notes': 'WBC slightly elevated, hemoglobin normal.',
                    'is_completed': 'true',
                },
                format='multipart',
            )
            self.assertEqual(test_patch.status_code, 200, test_patch.data)
            self.assertTrue(test_patch.data['is_completed'])
            self.assertIn('/media/lab_reports/', test_patch.data['report_url'])
            self.assertIsNotNone(test_patch.data['completed_at'])

    def test_meal_aware_dose_schedule_auto_miss_and_notifications(self):
        from datetime import datetime, time
        from django.utils import timezone
        from patients.dose_engine import evaluate_patient_dose_schedule
        from patients.models import (
            EPrescription,
            EPrescriptionItem,
            MedicationCourse,
            MedicationDoseLog,
            Patient,
            PatientAccount,
            SmartNotification,
        )

        pat_login = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia.rahman@patient.test',
                'password': 'Patient@1234',
                'tenant_slug': 'dhaka-care',
            },
            format='json',
        )
        self.assertEqual(pat_login.status_code, 200)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pat_login.data['access']}")

        account = PatientAccount.objects.get(email='sadia.rahman@patient.test')
        patient = Patient.objects.filter(patient_account=account).first()
        tz = timezone.get_current_timezone()
        today = timezone.localdate()

        # 1. Configure Breakfast/Lunch/Dinner times & auto-miss settings via API
        sched_res = self.client.patch(
            '/api/patient-portal/dose-schedule/',
            {
                'breakfast_time': '08:00',
                'lunch_time': '13:30',
                'dinner_time': '20:30',
                'before_meal_offset_mins': 20,
                'after_meal_offset_mins': 20,
                'grace_window_mins': 45,
                'auto_miss_enabled': True,
                'auto_notify_enabled': True,
            },
            format='json',
        )
        self.assertEqual(sched_res.status_code, 200, sched_res.data)
        self.assertEqual(sched_res.data['dose_schedule_prefs']['breakfast_time'], '08:00')
        account.refresh_from_db()

        doctor = User.objects.get(email='dr.karim@dhakacare.test')
        erx = EPrescription.objects.create(
            tenant=patient.tenant,
            patient=patient,
            doctor_user=doctor,
            diagnosis='Gastritis & Pyrexia',
        )
        before_meal_item = EPrescriptionItem.objects.create(
            tenant=patient.tenant,
            e_prescription=erx,
            medicine_name_text='Cap. Sergel 20mg',
            dosage_schedule='1+0+1',
            duration_days=7,
            total_quantity=14,
            meal_instruction='Before meal',
        )
        after_meal_item = EPrescriptionItem.objects.create(
            tenant=patient.tenant,
            e_prescription=erx,
            medicine_name_text='Tab. Napa 500mg',
            dosage_schedule='1+1+1',
            duration_days=7,
            total_quantity=21,
            meal_instruction='After meal',
        )

        course_before = MedicationCourse.objects.create(
            tenant=patient.tenant,
            patient=patient,
            e_prescription_item=before_meal_item,
            medicine_name='Cap. Sergel 20mg',
            dosage_schedule='1+0+1',
            prescribed_days=7,
            dispensed_days=7,
            start_date=today,
        )
        course_after = MedicationCourse.objects.create(
            tenant=patient.tenant,
            patient=patient,
            e_prescription_item=after_meal_item,
            medicine_name='Tab. Napa 500mg',
            dosage_schedule='1+1+1',
            prescribed_days=7,
            dispensed_days=7,
            start_date=today,
        )
        course_sos = MedicationCourse.objects.create(
            tenant=patient.tenant,
            patient=patient,
            medicine_name='Tab. Cetirizine 10mg',
            dosage_schedule='SOS',
            prescribed_days=7,
            dispensed_days=7,
            start_date=today,
        )

        # Mark MORNING as TAKEN for course_after -> must remain TAKEN
        MedicationDoseLog.objects.create(
            tenant=patient.tenant,
            patient=patient,
            course=course_after,
            dose_date=today,
            dose_slot=MedicationDoseLog.DoseSlot.MORNING,
            status=MedicationDoseLog.DoseStatus.TAKEN,
        )

        # Simulate 13:55 (past breakfast deadline 08:25, and inside after-lunch due window 13:50)
        sim_now = timezone.make_aware(datetime.combine(today, time(13, 55)), tz)
        result = evaluate_patient_dose_schedule(
            account,
            [patient],
            [course_before, course_after, course_sos],
            now_dt=sim_now,
        )
        self.assertGreaterEqual(result['auto_missed_count'], 1)
        self.assertGreaterEqual(result['reminders_created'], 2)

        # Morning unconfirmed Before Meal dose on course_before is auto-marked MISSED
        missed_log = MedicationDoseLog.objects.get(
            course=course_before,
            dose_date=today,
            dose_slot=MedicationDoseLog.DoseSlot.MORNING,
        )
        self.assertEqual(missed_log.status, MedicationDoseLog.DoseStatus.MISSED)
        self.assertIn('Before Breakfast', missed_log.notes)

        # Confirmed TAKEN Morning dose on course_after is preserved
        taken_log = MedicationDoseLog.objects.get(
            course=course_after,
            dose_date=today,
            dose_slot=MedicationDoseLog.DoseSlot.MORNING,
        )
        self.assertEqual(taken_log.status, MedicationDoseLog.DoseStatus.TAKEN)

        # After Lunch dose on course_after triggered a DOSE_REMINDER (not missed yet)
        self.assertTrue(
            SmartNotification.objects.filter(
                course=course_after,
                scheduled_for=today,
                notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
                title__icontains='After Lunch',
            ).exists()
        )
        self.assertFalse(
            MedicationDoseLog.objects.filter(
                course=course_after,
                dose_date=today,
                dose_slot=MedicationDoseLog.DoseSlot.AFTERNOON,
            ).exists()
        )

        # SOS course is never auto-marked missed
        self.assertEqual(MedicationDoseLog.objects.filter(course=course_sos).count(), 0)

        # Idempotent re-evaluation endpoint returns 200
        eval_res = self.client.post('/api/patient-portal/dose-schedule/evaluate/', {}, format='json')
        self.assertEqual(eval_res.status_code, 200, eval_res.data)

    def test_dual_scope_payment_gateways_platform_and_store_checkout(self):
        import json

        super_admin = SuperAdmin.objects.create(
            full_name='Gateway Root Admin',
            email='gw-superadmin@saas.test',
            password_hash='hashed',
            role_level=SuperAdmin.RoleLevel.SUPER_ADMIN,
        )
        tenant = Tenant.objects.create(
            pharmacy_name='Gateway Care Pharmacy',
            slug_subdomain='gw-care',
            owner_name='Owner GW',
            owner_email='owner@gwcare.test',
            owner_phone='+8801999990001',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        branch = Branch.objects.create(
            tenant=tenant,
            branch_name='GW Main Branch',
            branch_code='GW-01',
            is_main_branch=True,
        )
        owner = User.objects.create(
            tenant=tenant,
            branch=branch,
            full_name='Owner GW',
            email='gw-owner@gwcare.test',
            password_hash='hashed',
            user_type=User.UserType.OWNER,
        )
        doctor = User.objects.create(
            tenant=tenant,
            branch=branch,
            full_name='Dr. GW',
            email='gw-doctor@gwcare.test',
            password_hash='hashed',
            user_type=User.UserType.DOCTOR,
        )
        patient_account = PatientAccount.objects.create(
            phone='+8801999990002',
            email='gw-patient@test.com',
            password_hash='hashed',
        )
        patient = Patient.objects.create(
            tenant=tenant,
            patient_account=patient_account,
            full_name='Patient GW',
            phone='+8801999990002',
            gender=Patient.Gender.MALE,
        )
        medicine = Medicine.objects.create(
            tenant=tenant,
            brand_name='Napa Extra',
            generic_name='Paracetamol + Caffeine',
            strength='500mg',
        )
        batch = StockBatch.objects.create(
            tenant=tenant,
            branch=branch,
            medicine=medicine,
            batch_number='GW-B1',
            expiry_date=date.today() + timedelta(days=365),
            purchase_price=Decimal('2.00'),
            selling_price=Decimal('5.00'),
            initial_qty=100,
            available_qty=100,
        )
        plan = SubscriptionPlan.objects.create(
            plan_name='Growth Pro',
            plan_code='gw-growth-pro',
            monthly_price=Decimal('1999.00'),
            yearly_price=Decimal('19990.00'),
            is_active=True,
        )
        tele_feat, _ = Feature.objects.get_or_create(
            feature_key='telemedicine',
            defaults={'feature_name': 'Telemedicine'},
        )
        PlanFeature.objects.create(plan=plan, feature=tele_feat, is_enabled=True)

        super_token = issue_token_pair('SUPER_ADMIN', super_admin)['access']
        owner_token = issue_token_pair('STAFF', owner)['access']
        patient_token = issue_token_pair('PATIENT', patient_account)['access']

        # 1. SuperAdmin configures Platform SSLCommerz & Stripe gateways
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {super_token}')
        ssl_res = self.client.post(
            '/api/payment-gateways/platform/',
            {
                'provider': 'sslcommerz',
                'display_name': 'SSLCommerz',
                'mode': 'sandbox',
                'is_active': True,
                'is_default': True,
                'supported_currencies': ['BDT'],
                'credentials': {
                    'store_id': 'testbox_store_001',
                    'store_passwd': 'secret_ssl_pass_9999',
                },
            },
            format='json',
        )
        self.assertEqual(ssl_res.status_code, 201, ssl_res.data)
        self.assertNotIn('credentials', ssl_res.data)
        self.assertNotIn('secret_ssl_pass_9999', ssl_res.content.decode('utf-8'))
        self.assertEqual(ssl_res.data['public_credentials']['store_id'], 'testbox_store_001')
        self.assertIn('••', ssl_res.data['public_credentials']['store_passwd'])
        self.assertIn('store_passwd', ssl_res.data['configured_fields'])
        self.assertTrue(ssl_res.data['is_configured'])
        self.assertIn('/webhooks/sslcommerz/', ssl_res.data['webhook_url'])
        self.assertIn('/ipn/sslcommerz/', ssl_res.data['ipn_url'])

        stripe_res = self.client.post(
            '/api/payment-gateways/platform/',
            {
                'provider': 'stripe',
                'display_name': 'Stripe',
                'mode': 'sandbox',
                'is_active': True,
                'is_default': False,
                'supported_currencies': ['USD'],
                'credentials': {
                    'publishable_key': 'pk_test_123456',
                    'secret_key': 'sk_test_supersecret999',
                },
            },
            format='json',
        )
        self.assertEqual(stripe_res.status_code, 201, stripe_res.data)
        self.assertNotIn('sk_test_supersecret999', stripe_res.content.decode('utf-8'))

        # Blank secret during PATCH preserves existing server secret & passes test endpoint
        ssl_id = ssl_res.data['id']
        patch_res = self.client.patch(
            f'/api/payment-gateways/platform/{ssl_id}/',
            {
                'notes': 'Updated note without clearing secret',
                'credentials': {'store_id': 'testbox_store_002', 'store_passwd': ''},
            },
            format='json',
        )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        ssl_db = PaymentGatewayConfig.objects.get(pk=ssl_id)
        self.assertEqual(ssl_db.credentials.get('store_passwd'), 'secret_ssl_pass_9999')

        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {'status': 'SUCCESS', 'GatewayPageURL': 'https://sandbox.sslcommerz.com/gw/test'},
                '{}',
            )
            test_ssl = self.client.post(f'/api/payment-gateways/platform/{ssl_id}/test/', {}, format='json')
        self.assertEqual(test_ssl.status_code, 200, test_ssl.data)
        self.assertTrue(test_ssl.data['ok'])
        ssl_db.refresh_from_db()
        self.assertEqual(ssl_db.last_test_status, 'passed')

        # 2. Pharmacy Owner cannot mutate Platform gateways, can fetch active ones & subscribe
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {owner_token}')
        forbidden_platform = self.client.post(
            '/api/payment-gateways/platform/',
            {'provider': 'bkash', 'mode': 'sandbox', 'credentials': {}},
            format='json',
        )
        self.assertEqual(forbidden_platform.status_code, 403)

        active_platform = self.client.get('/api/payment-gateways/platform/active/')
        self.assertEqual(active_platform.status_code, 200, active_platform.data)
        active_text = active_platform.content.decode('utf-8')
        self.assertNotIn('secret_ssl_pass_9999', active_text)
        self.assertNotIn('sk_test_supersecret999', active_text)
        self.assertGreaterEqual(len(active_platform.data), 2)

        sub_res = self.client.post(
            '/api/tenant-subscriptions/subscribe/',
            {
                'plan_code': 'gw-growth-pro',
                'billing_cycle': 'MONTHLY',
                'payment_gateway': 'SSLCOMMERZ',
                'pay_now': True,
            },
            format='json',
        )
        self.assertEqual(sub_res.status_code, 201, sub_res.data)
        self.assertEqual(sub_res.data['invoice']['payment_gateway'], 'SSLCOMMERZ')

        # 3. Pharmacy Owner configures Store bKash & EPS gateways
        bkash_res = self.client.post(
            '/api/payment-gateways/store/',
            {
                'provider': 'bkash',
                'display_name': 'bKash',
                'mode': 'sandbox',
                'is_active': True,
                'is_default': True,
                'supported_currencies': ['BDT'],
                'credentials': {
                    'app_key': 'bk_app_key_01',
                    'app_secret': 'bk_app_secret_987654',
                    'username': 'bk_merchant_user',
                    'password': 'bk_merchant_pass_xyz',
                },
            },
            format='json',
        )
        self.assertEqual(bkash_res.status_code, 201, bkash_res.data)
        self.assertNotIn('bk_app_secret_987654', bkash_res.content.decode('utf-8'))
        self.assertNotIn('bk_merchant_pass_xyz', bkash_res.content.decode('utf-8'))

        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (200, {'id_token': 'bk-tok-123'}, '{}')
            test_bkash = self.client.post(
                f"/api/payment-gateways/store/{bkash_res.data['id']}/test/",
                {},
                format='json',
            )
        self.assertEqual(test_bkash.status_code, 200, test_bkash.data)
        self.assertTrue(test_bkash.data['ok'])

        eps_res = self.client.post(
            '/api/payment-gateways/store/',
            {
                'provider': 'eps',
                'display_name': 'EPS Payment',
                'mode': 'sandbox',
                'is_active': True,
                'supported_currencies': ['BDT'],
                'credentials': {
                    'merchant_id': 'eps_merch_01',
                    'store_id': 'eps_store_01',
                    'username': 'eps_user_01',
                    'password': 'eps_secret_pass_111',
                    'hash_key': 'eps_hash_secret_222',
                },
            },
            format='json',
        )
        self.assertEqual(eps_res.status_code, 201, eps_res.data)

        # 4. Patient sees safe Store gateways & completes paid order + paid/unpaid appointments
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {patient_token}')
        ov_res = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(ov_res.status_code, 200, ov_res.data)
        ov_text = ov_res.content.decode('utf-8')
        for secret_val in ('bk_app_secret_987654', 'bk_merchant_pass_xyz', 'eps_secret_pass_111', 'eps_hash_secret_222'):
            self.assertNotIn(secret_val, ov_text)
        ov_providers = {g['provider'] for g in ov_res.data.get('store_payment_gateways', [])}
        self.assertIn('bkash', ov_providers)
        self.assertIn('eps', ov_providers)

        gw_list_res = self.client.get('/api/patient-portal/payment-gateways/')
        self.assertEqual(gw_list_res.status_code, 200, gw_list_res.data)
        self.assertNotIn('bk_app_secret_987654', gw_list_res.content.decode('utf-8'))
        self.assertIn('bkash', {g['provider'] for g in gw_list_res.data})

        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': str(patient.id),
                'payment_gateway': 'bkash',
                'transaction_ref': 'TRX-BKASH-001',
                'items': [{'batch': str(batch.id), 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        self.assertEqual(order_res.data['payment_status'], 'PENDING')
        self.assertEqual(order_res.data['payment_method'], 'MOBILE_BANKING')

        slot_paid = (timezone.now() + timedelta(days=1, hours=2)).isoformat()
        appt_paid = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': str(patient.id),
                'doctor_user': str(doctor.id),
                'scheduled_at': slot_paid,
                'duration_minutes': 20,
                'consultation_mode': 'VIDEO',
                'consultation_fee': '600.00',
                'payment_gateway': 'eps',
                'transaction_ref': 'TRX-EPS-002',
            },
            format='json',
        )
        self.assertEqual(appt_paid.status_code, 201, appt_paid.data)
        self.assertEqual(appt_paid.data['payment_gateway'], 'EPS')
        self.assertEqual(appt_paid.data['payment_status'], 'PAID')
        self.assertEqual(appt_paid.data['transaction_ref'], 'TRX-EPS-002')

        slot_later = (timezone.now() + timedelta(days=1, hours=4)).isoformat()
        appt_later = self.client.post(
            '/api/patient-portal/appointments/',
            {
                'patient': str(patient.id),
                'doctor_user': str(doctor.id),
                'scheduled_at': slot_later,
                'duration_minutes': 20,
                'consultation_mode': 'AUDIO',
                'consultation_fee': '600.00',
                'payment_gateway': 'pay_later',
            },
            format='json',
        )
        self.assertEqual(appt_later.status_code, 201, appt_later.data)
        self.assertEqual(appt_later.data['payment_status'], 'UNPAID')


class PaymentGatewayClientTests(APITestCase):
    """Unit and API tests for real HTTP gateway client, webhooks, IPNs, and checkout verify."""

    def setUp(self):
        self.super_admin = SuperAdmin.objects.create(
            full_name='PG Test Root',
            email='pg-root@saas.test',
            password_hash='hashed',
            role_level=SuperAdmin.RoleLevel.SUPER_ADMIN,
        )
        self.tenant = Tenant.objects.create(
            pharmacy_name='MedLine Pharma',
            slug_subdomain='medline-pg',
            owner_name='Owner MedLine',
            owner_email='owner@medline.test',
            owner_phone='+8801888880001',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='MedLine Main',
            branch_code='MED-01',
            is_main_branch=True,
        )
        self.owner = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Owner MedLine',
            email='staff-owner@medline.test',
            password_hash='hashed',
            user_type=User.UserType.OWNER,
        )
        self.doctor = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Dr. Alam',
            email='dr.alam@medline.test',
            password_hash='hashed',
            user_type=User.UserType.DOCTOR,
        )
        self.patient_account = PatientAccount.objects.create(
            phone='+8801888880002',
            email='pat@medline.test',
            password_hash='hashed',
        )
        self.patient = Patient.objects.create(
            tenant=self.tenant,
            patient_account=self.patient_account,
            full_name='Rahim Patient',
            phone='+8801888880002',
            gender=Patient.Gender.MALE,
        )
        self.plan = SubscriptionPlan.objects.create(
            plan_name='Enterprise',
            plan_code='pg-enterprise',
            monthly_price=Decimal('2500.00'),
            yearly_price=Decimal('25000.00'),
            is_active=True,
        )
        self.sub = TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=self.plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.PAST_DUE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )
        self.invoice = SubscriptionInvoice.objects.create(
            tenant=self.tenant,
            subscription=self.sub,
            invoice_number='INV-PG-0001',
            amount=Decimal('2500.00'),
            payment_gateway=SubscriptionInvoice.PaymentGateway.STRIPE,
            payment_status=SubscriptionInvoice.PaymentStatus.PENDING,
        )
        self.order = SalesOrder.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            patient=self.patient,
            cashier_user=self.owner,
            invoice_no='SO-PG-0001',
            subtotal=Decimal('300.00'),
            net_total=Decimal('300.00'),
            payment_method=SalesOrder.PaymentMethod.MOBILE_BANKING,
            payment_status=SalesOrder.PaymentStatus.PENDING,
        )
        self.appointment = TelemedicineAppointment.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            patient=self.patient,
            doctor_user=self.doctor,
            scheduled_at=timezone.now() + timedelta(days=1),
            duration_minutes=20,
            consultation_mode=TelemedicineAppointment.ConsultationMode.VIDEO,
            consultation_fee=Decimal('700.00'),
            payment_status=TelemedicineAppointment.PaymentStatus.UNPAID,
        )

        self.super_token = issue_token_pair('SUPER_ADMIN', self.super_admin)['access']
        self.owner_token = issue_token_pair('STAFF', self.owner)['access']
        self.patient_token = issue_token_pair('PATIENT', self.patient_account)['access']

    def test_connection_all_providers_success_error_and_network_failure(self):
        # Manual & Nagad (format-only checks)
        self.assertTrue(
            test_gateway_connection(
                'manual_bank',
                {'account_title': 'DBBL Pharma', 'instructions': 'Send to A/C 1234'},
                'sandbox',
            )['ok']
        )
        bad_nagad = test_gateway_connection(
            'nagad',
            {
                'merchant_id': 'm1',
                'merchant_number': '01700000000',
                'public_key': 'short',
                'private_key': 'priv',
            },
            'sandbox',
        )
        self.assertFalse(bad_nagad['ok'])
        good_nagad = test_gateway_connection(
            'nagad',
            {
                'merchant_id': 'm1',
                'merchant_number': '01700000000',
                'public_key': '-----BEGIN PUBLIC KEY-----\n' + 'A' * 64,
                'private_key': 'priv',
            },
            'sandbox',
        )
        self.assertTrue(good_nagad['ok'])

        provider_cases = [
            (
                'stripe',
                {'publishable_key': 'pk_test_abc', 'secret_key': 'sk_test_abc'},
                (200, {'available': []}, '{}'),
                (401, {'error': {'message': 'Invalid API Key'}}, 'Unauthorized'),
            ),
            (
                'aamarpay',
                {'store_id': 'aamartest', 'signature_key': 'sig123'},
                (200, {'status': 'Not Found'}, '{}'),
                (401, {'msg': 'Invalid Store ID'}, 'Invalid Store'),
            ),
            (
                'uddoktapay',
                {'api_key': 'udp_key', 'base_url': 'https://sandbox.uddoktapay.com'},
                (200, {'message': 'Invoice not found'}, '{}'),
                (401, {'message': 'Invalid API Key'}, 'Unauthorized'),
            ),
            (
                'shurjopay',
                {'username': 'sp_user', 'password': 'sp_pass', 'prefix': 'PHC'},
                (200, {'token': 'sp_tok'}, '{}'),
                (401, {'message': 'Bad credentials'}, 'Bad credentials'),
            ),
            (
                'eps',
                {
                    'merchant_id': 'm1',
                    'store_id': 's1',
                    'username': 'eps_u',
                    'password': 'p1',
                    'hash_key': 'hash_secret',
                },
                (200, {'token': 'eps_tok'}, '{}'),
                (401, {'errorMessage': 'Unauthorized EPS'}, 'Unauthorized'),
            ),
        ]

        for prov, creds, ok_resp, err_resp in provider_cases:
            with patch('subscriptions.gateway_client._http_request', return_value=ok_resp):
                ok_res = test_gateway_connection(prov, creds, 'sandbox')
                self.assertTrue(ok_res['ok'], f'{prov} failed: {ok_res}')
            with patch('subscriptions.gateway_client._http_request', return_value=err_resp):
                bad_res = test_gateway_connection(prov, creds, 'sandbox')
                self.assertFalse(bad_res['ok'], f'{prov} unexpectedly passed')
            with patch(
                'subscriptions.gateway_client._http_request',
                return_value=(0, {'_network_error': 'timed out'}, 'timed out'),
            ):
                net_res = test_gateway_connection(prov, creds, 'sandbox')
                self.assertFalse(net_res['ok'])
                self.assertIn('timed out', net_res['message'])

        # EPS x-hash verification (HMAC-SHA512 base64)
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (200, {'token': 'eps_tok'}, '{}')
            test_gateway_connection(
                'eps',
                {
                    'merchant_id': 'm1',
                    'store_id': 's1',
                    'username': 'eps_u',
                    'password': 'p1',
                    'hash_key': 'hash_secret',
                },
                'sandbox',
            )
            _, kwargs = mock_http.call_args
            self.assertIn('x-hash', kwargs['headers'])
            self.assertEqual(len(kwargs['headers']['x-hash']), 88)

        # bKash token grant + 2049 WAF callback error handling
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.side_effect = [
                (200, {'id_token': 'bk_tok'}, '{}'),
                (400, {'statusCode': '2049', 'statusMessage': 'Invalid callbackURL'}, '{}'),
            ]
            bk_waf = test_gateway_connection(
                'bkash',
                {
                    'app_key': 'ak',
                    'app_secret': 'as',
                    'username': 'bu',
                    'password': 'bp',
                    'callback_url': 'https://evil-tunnel.example/cb',
                },
                'sandbox',
            )
            self.assertFalse(bk_waf['ok'])
            self.assertIn('2049', bk_waf['message'])

    def test_sslcommerz_sandbox_at_ssl_auto_save_and_ipn_callback(self):
        gw = PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='sslcommerz',
            display_name='SSLCommerz',
            mode='sandbox',
            is_active=True,
            credentials={'store_id': 'pharma0live', 'store_passwd': 'wrong_panel_pw'},
        )
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.super_token}')

        # First call with wrong_panel_pw fails, fallback call with pharma0live@ssl succeeds and auto-saves!
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.side_effect = [
                (200, {'status': 'FAILED', 'failedreason': 'Store Credential Error'}, '{}'),
                (
                    200,
                    {'status': 'SUCCESS', 'GatewayPageURL': 'https://sandbox.sslcommerz.com/gw/ok'},
                    '{}',
                ),
            ]
            test_res = self.client.post(f'/api/payment-gateways/platform/{gw.id}/test/', {}, format='json')
        self.assertEqual(test_res.status_code, 200, test_res.data)
        self.assertTrue(test_res.data['ok'])
        gw.refresh_from_db()
        self.assertEqual(gw.credentials['store_passwd'], 'pharma0live@ssl')

        # Pharmacy Owner initiates hosted checkout for invoice -> IPN settles invoice & activates sub
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {
                    'status': 'SUCCESS',
                    'GatewayPageURL': 'https://sandbox.sslcommerz.com/gw/session123',
                    'sessionkey': 'SESS-123',
                },
                '{}',
            )
            init_res = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'platform',
                    'provider': 'sslcommerz',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                },
                format='json',
            )
        self.assertEqual(init_res.status_code, 200, init_res.data)
        self.assertEqual(init_res.data['payment_url'], 'https://sandbox.sslcommerz.com/gw/session123')
        tx_id = init_res.data['tx_id']

        self.client.credentials()  # IPN comes unauthenticated from SSLCommerz
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {'APIConnect': 'DONE', 'status': 'VALID', 'val_id': 'VAL-999'},
                '{}',
            )
            ipn_res = self.client.post(
                '/api/billing/ipn/sslcommerz/',
                {'tran_id': tx_id, 'val_id': 'VAL-999', 'value_a': str(self.invoice.id)},
                format='json',
            )
        self.assertEqual(ipn_res.status_code, 200, ipn_res.data)
        self.assertTrue(ipn_res.data['paid'])
        self.invoice.refresh_from_db()
        self.sub.refresh_from_db()
        self.assertEqual(self.invoice.payment_status, SubscriptionInvoice.PaymentStatus.PAID)
        self.assertEqual(self.sub.status, TenantSubscription.Status.ACTIVE)

    def test_hosted_checkout_initiate_verify_stripe_webhook_and_store_callback(self):
        import hashlib
        import hmac as hmac_mod
        import json as json_mod
        import time

        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='stripe',
            display_name='Stripe',
            mode='sandbox',
            is_active=True,
            credentials={
                'publishable_key': 'pk_test_111',
                'secret_key': 'sk_test_222',
                'webhook_secret': 'whsec_test_secret_abc',
            },
        )
        # Create store configs for all remaining online providers to test checkout initiation
        store_creds_map = {
            'aamarpay': {'store_id': 'am1', 'signature_key': 'sig1'},
            'uddoktapay': {'api_key': 'u1', 'base_url': 'https://sandbox.uddoktapay.com'},
            'bkash': {'app_key': 'ak', 'app_secret': 'as', 'username': 'u', 'password': 'p'},
            'shurjopay': {'username': 'su', 'password': 'sp', 'prefix': 'PHC'},
            'eps': {
                'merchant_id': 'm1',
                'store_id': 's1',
                'username': 'eu',
                'password': 'ep',
                'hash_key': 'eh',
            },
            'sslcommerz': {'store_id': 'st1', 'store_passwd': 'st1@ssl'},
        }
        for prov, creds in store_creds_map.items():
            PaymentGatewayConfig.objects.create(
                scope=PaymentGatewayConfig.Scope.STORE,
                tenant=self.tenant,
                provider=prov,
                display_name=prov.upper(),
                mode='sandbox',
                is_active=True,
                credentials=creds,
            )

        # 1. Initiate & Verify across Stripe platform invoice
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {'id': 'cs_test_001', 'url': 'https://checkout.stripe.com/c/pay/cs_test_001'},
                '{}',
            )
            stripe_init = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'platform',
                    'provider': 'stripe',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                },
                format='json',
            )
        self.assertEqual(stripe_init.status_code, 200, stripe_init.data)
        self.assertEqual(stripe_init.data['gateway_session_id'], 'cs_test_001')

        # Test Stripe Webhook HMAC signature verification (valid & forged)
        wh_payload = json_mod.dumps(
            {
                'type': 'checkout.session.completed',
                'data': {
                    'object': {
                        'id': 'cs_test_001',
                        'payment_intent': 'pi_test_777',
                        'payment_status': 'paid',
                        'metadata': {
                            'target_type': 'invoice',
                            'target_id': str(self.invoice.id),
                            'invoice_id': str(self.invoice.id),
                        },
                    }
                },
            }
        ).encode('utf-8')
        ts = str(int(time.time()))
        sig_digest = hmac_mod.new(
            b'whsec_test_secret_abc',
            f'{ts}.'.encode('utf-8') + wh_payload,
            hashlib.sha256,
        ).hexdigest()
        sig_header = f't={ts},v1={sig_digest}'
        self.assertTrue(verify_stripe_webhook_signature(wh_payload, sig_header, 'whsec_test_secret_abc'))
        self.assertFalse(verify_stripe_webhook_signature(wh_payload, f't={ts},v1=deadbeef', 'whsec_test_secret_abc'))

        self.client.credentials()
        bad_wh = self.client.post(
            '/api/billing/webhooks/stripe/',
            data=wh_payload,
            content_type='application/json',
            HTTP_STRIPE_SIGNATURE=f't={ts},v1=forgedsig',
        )
        self.assertEqual(bad_wh.status_code, 400)

        good_wh = self.client.post(
            '/api/billing/webhooks/stripe/',
            data=wh_payload,
            content_type='application/json',
            HTTP_STRIPE_SIGNATURE=sig_header,
        )
        self.assertEqual(good_wh.status_code, 200, good_wh.data)
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.payment_status, SubscriptionInvoice.PaymentStatus.PAID)
        self.assertEqual(self.invoice.transaction_ref, 'pi_test_777')

        # 2. Patient initiates Store checkouts across aamarPay, UddoktaPay, bKash, ShurjoPay, EPS
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.patient_token}')
        store_init_mocks = {
            'aamarpay': [(200, {'payment_url': 'https://sandbox.aamarpay.com/pay/1'}, '{}')],
            'uddoktapay': [(200, {'payment_url': 'https://sandbox.uddoktapay.com/pay/2'}, '{}')],
            'bkash': [
                (200, {'id_token': 'bk_tok_init'}, '{}'),
                (200, {'bkashURL': 'https://sandbox.bkash.com/pay/3', 'paymentID': 'BK-PAY-3'}, '{}'),
            ],
            'shurjopay': [
                (200, {'token': 'sp_tok', 'execute_url': 'https://sandbox.shurjopayment.com/pay', 'store_id': 1}, '{}'),
                (200, {'checkout_url': 'https://sandbox.shurjopayment.com/checkout/4', 'sp_order_id': 'SP-4'}, '{}'),
            ],
            'eps': [
                (200, {'token': 'eps_tok'}, '{}'),
                (200, {'RedirectURL': 'https://sandboxpgapi.eps.com.bd/pay/5'}, '{}'),
            ],
        }
        for prov, side_effects in store_init_mocks.items():
            with patch('subscriptions.gateway_client._http_request', side_effect=side_effects):
                res = self.client.post(
                    '/api/payment-gateways/checkout/initiate/',
                    {
                        'scope': 'store',
                        'provider': prov,
                        'target_type': 'order',
                        'target_id': str(self.order.id),
                    },
                    format='json',
                )
            self.assertEqual(res.status_code, 200, f'{prov} init failed: {res.data}')
            self.assertTrue(res.data['payment_url'].startswith('https://'))

        # Verify endpoint settles SalesOrder and TelemedicineAppointment
        with patch(
            'subscriptions.gateway_client._http_request',
            return_value=(200, {'pay_status': 'Successful', 'pg_txnid': 'AAMAR-TX-888'}, '{}'),
        ):
            verify_order = self.client.post(
                '/api/payment-gateways/checkout/verify/',
                {
                    'scope': 'store',
                    'provider': 'aamarpay',
                    'target_type': 'order',
                    'target_id': str(self.order.id),
                    'tx_id': 'TX-AAMAR-1',
                },
                format='json',
            )
        self.assertEqual(verify_order.status_code, 200, verify_order.data)
        self.assertTrue(verify_order.data['settled'])
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, SalesOrder.PaymentStatus.PAID)

        # Store SSLCommerz Callback settles TelemedicineAppointment & redirects safely
        self.client.credentials()
        with patch(
            'subscriptions.gateway_client._http_request',
            return_value=(200, {'APIConnect': 'DONE', 'status': 'VALID'}, '{}'),
        ):
            cb_res = self.client.get(
                f'/api/payments/callback/{self.tenant.slug_subdomain}/sslcommerz/success/',
                {
                    'invoice_id': str(self.appointment.id),
                    'target_type': 'appointment',
                    'tx_id': 'TX-APPT-SSL',
                    'val_id': 'VAL-APPT-77',
                    'frontend_origin': 'http://localhost:3000',
                },
            )
        self.assertEqual(cb_res.status_code, 302)
        self.assertTrue(cb_res['Location'].startswith('http://localhost:3000/billing/payment-result?'))
        self.assertIn('status=paid', cb_res['Location'])
        self.appointment.refresh_from_db()
        self.assertEqual(self.appointment.payment_status, TelemedicineAppointment.PaymentStatus.PAID)
        self.assertEqual(self.appointment.transaction_ref, 'VAL-APPT-77')

    def test_pending_subscribe_preserves_existing_active_plan_until_gateway_verifies(self):
        basic_plan = SubscriptionPlan.objects.create(
            plan_name='Starter Basic',
            plan_code='pg-basic-active',
            monthly_price=Decimal('500.00'),
            yearly_price=Decimal('5000.00'),
            is_active=True,
        )
        existing_active = TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=basic_plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.ACTIVE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )
        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='sslcommerz',
            display_name='SSLCommerz',
            mode='sandbox',
            is_active=True,
            credentials={'store_id': 'pend_store', 'store_passwd': 'pend_store@ssl'},
        )

        # Subscribe with pay_now=False creates PENDING invoice + PAST_DUE sub, preserving existing active plan
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        sub_res = self.client.post(
            '/api/tenant-subscriptions/subscribe/',
            {
                'plan_code': 'pg-enterprise',
                'billing_cycle': 'MONTHLY',
                'payment_gateway': 'SSLCOMMERZ',
                'pay_now': False,
            },
            format='json',
        )
        self.assertEqual(sub_res.status_code, 201, sub_res.data)
        self.assertEqual(sub_res.data['invoice']['payment_status'], 'PENDING')
        self.assertEqual(sub_res.data['subscription']['status'], 'PAST_DUE')

        existing_active.refresh_from_db()
        self.assertEqual(existing_active.status, TenantSubscription.Status.ACTIVE)

        new_sub_id = sub_res.data['subscription']['id']
        new_inv_id = sub_res.data['invoice']['id']

        # Initiate hosted checkout -> returns payment_url
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {
                    'status': 'SUCCESS',
                    'GatewayPageURL': 'https://sandbox.sslcommerz.com/gw/redirect-pay',
                    'sessionkey': 'SESS-PEND-1',
                },
                '{}',
            )
            init_res = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'platform',
                    'provider': 'sslcommerz',
                    'target_type': 'invoice',
                    'target_id': new_inv_id,
                },
                format='json',
            )
        self.assertEqual(init_res.status_code, 200, init_res.data)
        self.assertEqual(init_res.data['payment_url'], 'https://sandbox.sslcommerz.com/gw/redirect-pay')
        tx_id = init_res.data['tx_id']

        # SSLCommerz IPN confirms payment -> settles invoice, activates new sub, expires old active plan
        self.client.credentials()
        with patch('subscriptions.gateway_client._http_request') as mock_http:
            mock_http.return_value = (
                200,
                {'APIConnect': 'DONE', 'status': 'VALID', 'val_id': 'VAL-NEW-555'},
                '{}',
            )
            ipn_res = self.client.post(
                '/api/billing/ipn/sslcommerz/',
                {'tran_id': tx_id, 'val_id': 'VAL-NEW-555', 'value_a': new_inv_id},
                format='json',
            )
        self.assertEqual(ipn_res.status_code, 200, ipn_res.data)
        self.assertTrue(ipn_res.data['paid'])

        existing_active.refresh_from_db()
        new_sub = TenantSubscription.objects.get(pk=new_sub_id)
        new_inv = SubscriptionInvoice.objects.get(pk=new_inv_id)
        self.assertEqual(new_inv.payment_status, SubscriptionInvoice.PaymentStatus.PAID)
        self.assertEqual(new_sub.status, TenantSubscription.Status.ACTIVE)
        self.assertEqual(existing_active.status, TenantSubscription.Status.EXPIRED)

    def test_shurjopay_glued_query_order_id_callback_and_verification(self):
        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='shurjopay',
            display_name='ShurjoPay',
            mode='sandbox',
            is_active=True,
            is_default=True,
            credentials={'username': 'sp_sandbox', 'password': 'sp_password', 'prefix': 'PHC'},
        )

        # Initiate ShurjoPay checkout -> caches sp_order_id SP-SANDBOX-999
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (
                    200,
                    {
                        'token': 'sp_tok_1',
                        'execute_url': 'https://sandbox.shurjopayment.com/api/secret-pay',
                        'store_id': 1,
                    },
                    '{}',
                ),
                (
                    200,
                    {
                        'checkout_url': 'https://sandbox.shurjopayment.com/pay/SP-SANDBOX-999',
                        'sp_order_id': 'SP-SANDBOX-999',
                    },
                    '{}',
                ),
            ],
        ):
            init_res = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'platform',
                    'provider': 'shurjopay',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                },
                format='json',
            )
        self.assertEqual(init_res.status_code, 200, init_res.data)
        self.assertEqual(init_res.data['gateway_session_id'], 'SP-SANDBOX-999')
        tx_id = init_res.data['tx_id']

        # ShurjoPay redirects with `?order_id=SP-SANDBOX-999` glued onto frontend_origin
        self.client.credentials()
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (200, {'token': 'sp_tok_verify'}, '{}'),
                (
                    200,
                    {'_raw': [{'sp_code': '1000', 'bank_status': 'Success', 'bank_trx_id': 'SP-BANK-77'}]},
                    '[]',
                ),
            ],
        ) as mock_verify_http:
            cb_res = self.client.get(
                '/api/billing/callback/shurjopay/success/',
                {
                    'invoice_id': str(self.invoice.id),
                    'tx_id': tx_id,
                    'scope': 'platform',
                    'target_type': 'invoice',
                    'frontend_origin': 'http://localhost:3000?order_id=SP-SANDBOX-999',
                },
            )
        self.assertEqual(cb_res.status_code, 302)
        self.assertTrue(cb_res['Location'].startswith('http://localhost:3000/billing/payment-result?'))
        self.assertIn('status=paid', cb_res['Location'])

        # Assert /api/verification received sp_order_id (`SP-SANDBOX-999`), NOT merchant tx_id
        verify_call_kwargs = mock_verify_http.call_args_list[1].kwargs
        self.assertEqual(verify_call_kwargs['json_body'], {'order_id': 'SP-SANDBOX-999'})

        self.invoice.refresh_from_db()
        self.sub.refresh_from_db()
        self.assertEqual(self.invoice.payment_status, SubscriptionInvoice.PaymentStatus.PAID)
        self.assertEqual(self.invoice.transaction_ref, 'SP-BANK-77')
        self.assertEqual(self.sub.status, TenantSubscription.Status.ACTIVE)

    def test_shurjopay_stripped_query_params_callback_settles_and_upgrades_same_day_plan(self):
        from django.core.cache import cache

        starter_plan = SubscriptionPlan.objects.create(
            plan_name='Starter Trial',
            plan_code='pg-starter-trial',
            monthly_price=Decimal('300.00'),
            yearly_price=Decimal('3000.00'),
            is_active=True,
        )
        self.tenant.account_status = Tenant.AccountStatus.TRIAL
        self.tenant.save(update_fields=['account_status'])
        prior_trial = TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=starter_plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.TRIAL,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=14),
        )
        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='shurjopay',
            display_name='ShurjoPay',
            mode='sandbox',
            is_active=True,
            is_default=True,
            credentials={'username': 'sp_sandbox', 'password': 'sp_password', 'prefix': 'PHC'},
        )

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (
                    200,
                    {
                        'token': 'sp_tok_strip',
                        'execute_url': 'https://sandbox.shurjopayment.com/api/secret-pay',
                        'store_id': 1,
                    },
                    '{}',
                ),
                (
                    200,
                    {
                        'checkout_url': 'https://sandbox.shurjopayment.com/pay/SP-STRIPPED-888',
                        'sp_order_id': 'SP-STRIPPED-888',
                    },
                    '{}',
                ),
            ],
        ):
            init_res = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'platform',
                    'provider': 'shurjopay',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                },
                format='json',
            )
        self.assertEqual(init_res.status_code, 200, init_res.data)
        tx_id = init_res.data['tx_id']
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.gateway_session_id, 'SP-STRIPPED-888')

        # Simulate cache flush AND gateway stripping invoice_id/tx_id from return_url
        cache.clear()
        self.client.credentials()
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (200, {'token': 'sp_tok_verify'}, '{}'),
                (
                    200,
                    {
                        '_raw': [
                            {
                                'order_id': 'SP-STRIPPED-888',
                                'customer_order_id': tx_id,
                                'sp_massage': 'Success',
                                'bank_trx_id': 'SP-TXN-888',
                            }
                        ]
                    },
                    '[]',
                ),
            ],
        ):
            cb_res = self.client.get(
                '/api/billing/callback/shurjopay/success/',
                {'order_id': 'SP-STRIPPED-888'},
            )
        self.assertEqual(cb_res.status_code, 302)
        self.assertIn('status=paid', cb_res['Location'])
        self.assertIn(f'invoice_id={self.invoice.id}', cb_res['Location'])

        self.invoice.refresh_from_db()
        self.sub.refresh_from_db()
        prior_trial.refresh_from_db()
        self.tenant.refresh_from_db()
        self.assertEqual(self.invoice.payment_status, SubscriptionInvoice.PaymentStatus.PAID)
        self.assertEqual(self.invoice.transaction_ref, 'SP-TXN-888')
        self.assertEqual(self.sub.status, TenantSubscription.Status.ACTIVE)
        self.assertEqual(prior_trial.status, TenantSubscription.Status.EXPIRED)
        self.assertEqual(self.tenant.account_status, Tenant.AccountStatus.ACTIVE)

        # Dashboard summary resolves newly ACTIVE Enterprise plan over same-day expired TRIAL
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        dash_res = self.client.get('/api/dashboard/summary/')
        self.assertEqual(dash_res.status_code, 200, dash_res.data)
        self.assertEqual(dash_res.data['workspace']['plan_name'], 'Enterprise')
        self.assertEqual(dash_res.data['workspace']['subscription_status'], 'ACTIVE')

        # Re-verifying an already PAID invoice short-circuits cleanly and returns plan_features
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=AssertionError('External HTTP should not be called for already PAID invoice'),
        ):
            reverify_res = self.client.post(
                '/api/payment-gateways/checkout/verify/',
                {
                    'scope': 'platform',
                    'provider': 'shurjopay',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                },
                format='json',
            )
        self.assertEqual(reverify_res.status_code, 200, reverify_res.data)
        self.assertTrue(reverify_res.data['paid'])
        self.assertTrue(reverify_res.data['settled'])
        self.assertIn('plan_features', reverify_res.data)

    def test_super_admin_payment_history_ignores_ambient_tenant_slug_and_exposes_overview_invoices(self):
        other_tenant = Tenant.objects.create(
            pharmacy_name='Green Crescent Pharma',
            slug_subdomain='green-crescent',
            owner_name='Other Owner',
            owner_email='owner@green.test',
            owner_phone='+8801777770009',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        other_sub = TenantSubscription.objects.create(
            tenant=other_tenant,
            plan=self.plan,
            billing_cycle=TenantSubscription.BillingCycle.YEARLY,
            status=TenantSubscription.Status.ACTIVE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=365),
        )
        other_inv = SubscriptionInvoice.objects.create(
            tenant=other_tenant,
            subscription=other_sub,
            invoice_number='INV-PG-OTHER-01',
            amount=Decimal('25000.00'),
            payment_gateway=SubscriptionInvoice.PaymentGateway.SHURJOPAY,
            transaction_ref='SP-OTHER-1',
            payment_status=SubscriptionInvoice.PaymentStatus.PAID,
            paid_at=timezone.now(),
        )

        # Even when ambient X-Tenant-Slug header is sent, SuperAdmin sees ALL tenants' payment history
        self.client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {self.super_token}',
            HTTP_X_TENANT_SLUG=self.tenant.slug_subdomain,
        )
        inv_res = self.client.get('/api/subscription-invoices/')
        self.assertEqual(inv_res.status_code, 200, inv_res.data)
        results = inv_res.data.get('results', inv_res.data)
        inv_ids = {item['id'] for item in results}
        self.assertIn(str(self.invoice.id), inv_ids)
        self.assertIn(str(other_inv.id), inv_ids)
        other_row = next(item for item in results if item['id'] == str(other_inv.id))
        self.assertEqual(other_row['tenant_name'], 'Green Crescent Pharma')
        self.assertEqual(other_row['plan_name'], 'Enterprise')
        self.assertEqual(other_row['billing_cycle'], 'YEARLY')

        # Explicit ?tenant=<uuid> query param still filters accurately
        filtered_res = self.client.get(f'/api/subscription-invoices/?tenant={other_tenant.id}')
        self.assertEqual(filtered_res.status_code, 200)
        filtered_results = filtered_res.data.get('results', filtered_res.data)
        self.assertEqual([item['id'] for item in filtered_results], [str(other_inv.id)])

        # SuperAdmin overview includes recent_subscription_invoices feed
        ov_res = self.client.get('/api/super-admin/overview/')
        self.assertEqual(ov_res.status_code, 200, ov_res.data)
        self.assertIn('recent_subscription_invoices', ov_res.data)
        ov_inv_ids = {item['id'] for item in ov_res.data['recent_subscription_invoices']}
        self.assertIn(str(other_inv.id), ov_inv_ids)
        self.assertIn(str(self.invoice.id), ov_inv_ids)

    def test_payment_creates_admin_notifications_and_super_admin_only_sees_saas_notifications(self):
        # Create patient medicine dose & refill alerts that SuperAdmin must NEVER see
        dose_notif = SmartNotification.objects.create(
            tenant=self.tenant,
            patient=self.patient,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            notification_type=SmartNotification.NotificationType.DOSE_REMINDER,
            title='Napa 500mg — ডোজ রিমাইন্ডার',
            message='Morning medicine dose reminder for patient.',
            scheduled_for=date.today(),
            channel=SmartNotification.Channel.IN_APP,
        )
        refill_notif = SmartNotification.objects.create(
            tenant=self.tenant,
            patient=self.patient,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            notification_type=SmartNotification.NotificationType.COURSE_REFILL,
            title='Seclo 20mg — কোর্স রিফিল রিমাইন্ডার',
            message='Course refill alert for patient.',
            scheduled_for=date.today(),
            channel=SmartNotification.Channel.IN_APP,
        )

        # Configure platform SSLCommerz & store aamarPay gateways
        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.PLATFORM,
            tenant=None,
            provider='sslcommerz',
            display_name='SSLCommerz',
            mode='sandbox',
            is_active=True,
            credentials={'store_id': 'ntf_store', 'store_passwd': 'ntf_store@ssl'},
        )
        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant=self.tenant,
            provider='aamarpay',
            display_name='aamarPay',
            mode='sandbox',
            is_active=True,
            credentials={'store_id': 'aam_store', 'signature_key': 'aam_sig'},
        )

        # 1. Verify subscription invoice payment -> creates SUPER_ADMIN + STAFF SUBSCRIPTION_PAYMENT notifications
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        with patch(
            'subscriptions.gateway_client._http_request',
            return_value=(200, {'APIConnect': 'DONE', 'status': 'VALID', 'val_id': 'VAL-NOTIF-1'}, '{}'),
        ):
            sub_verify = self.client.post(
                '/api/payment-gateways/checkout/verify/',
                {
                    'scope': 'platform',
                    'provider': 'sslcommerz',
                    'target_type': 'invoice',
                    'target_id': str(self.invoice.id),
                    'val_id': 'VAL-NOTIF-1',
                },
                format='json',
            )
        self.assertEqual(sub_verify.status_code, 200, sub_verify.data)
        self.assertTrue(sub_verify.data['paid'])

        # Re-verify does NOT create duplicate notifications
        reverify = self.client.post(
            '/api/payment-gateways/checkout/verify/',
            {
                'scope': 'platform',
                'provider': 'sslcommerz',
                'target_type': 'invoice',
                'target_id': str(self.invoice.id),
            },
            format='json',
        )
        self.assertEqual(reverify.status_code, 200)
        self.assertEqual(
            SmartNotification.objects.filter(
                target_audience=SmartNotification.TargetAudience.SUPER_ADMIN,
                notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
                message__contains=self.invoice.invoice_number,
            ).count(),
            1,
        )
        self.assertEqual(
            SmartNotification.objects.filter(
                tenant=self.tenant,
                target_audience=SmartNotification.TargetAudience.STAFF,
                notification_type=SmartNotification.NotificationType.SUBSCRIPTION_PAYMENT,
                message__contains=self.invoice.invoice_number,
            ).count(),
            1,
        )

        # 2. Verify store SalesOrder payment -> creates STAFF PAYMENT_RECEIVED notification, NOT SUPER_ADMIN
        with patch(
            'subscriptions.gateway_client._http_request',
            return_value=(200, {'pay_status': 'Successful', 'pg_txnid': 'AAM-NTF-2'}, '{}'),
        ):
            ord_verify = self.client.post(
                '/api/payment-gateways/checkout/verify/',
                {
                    'scope': 'store',
                    'provider': 'aamarpay',
                    'target_type': 'order',
                    'target_id': str(self.order.id),
                    'tx_id': 'TX-ORD-NTF',
                },
                format='json',
            )
        self.assertEqual(ord_verify.status_code, 200, ord_verify.data)
        self.assertTrue(ord_verify.data['paid'])
        self.assertEqual(
            SmartNotification.objects.filter(
                tenant=self.tenant,
                target_audience=SmartNotification.TargetAudience.STAFF,
                notification_type=SmartNotification.NotificationType.PAYMENT_RECEIVED,
                message__contains=self.order.invoice_no,
            ).count(),
            1,
        )

        # 3. SuperAdmin GET /api/smart-notifications/ ONLY returns SUPER_ADMIN SaaS notifications
        self.client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {self.super_token}',
            HTTP_X_TENANT_SLUG=self.tenant.slug_subdomain,
        )
        sa_notifs = self.client.get('/api/smart-notifications/')
        self.assertEqual(sa_notifs.status_code, 200, sa_notifs.data)
        sa_rows = sa_notifs.data.get('results', sa_notifs.data)
        sa_ids = {row['id'] for row in sa_rows}
        sa_types = {row['notification_type'] for row in sa_rows}
        sa_audiences = {row['target_audience'] for row in sa_rows}
        self.assertEqual(sa_audiences, {'SUPER_ADMIN'})
        self.assertEqual(sa_types, {'SUBSCRIPTION_PAYMENT'})
        self.assertNotIn(str(dose_notif.id), sa_ids)
        self.assertNotIn(str(refill_notif.id), sa_ids)

        # 4. Pharmacy Owner GET /api/smart-notifications/ receives STAFF payment alerts and NEVER SUPER_ADMIN alerts
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        staff_notifs = self.client.get('/api/smart-notifications/')
        self.assertEqual(staff_notifs.status_code, 200, staff_notifs.data)
        staff_rows = staff_notifs.data.get('results', staff_notifs.data)
        staff_audiences = {row['target_audience'] for row in staff_rows}
        staff_types = {row['notification_type'] for row in staff_rows}
        self.assertNotIn('SUPER_ADMIN', staff_audiences)
        self.assertIn('SUBSCRIPTION_PAYMENT', staff_types)
        self.assertIn('PAYMENT_RECEIVED', staff_types)

    def test_patient_online_order_hosted_shurjopay_checkout_lifecycle(self):
        from pharmacy.models import Medicine, StockBatch
        from subscriptions.models import PaymentGatewayConfig

        PaymentGatewayConfig.objects.create(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant=self.tenant,
            provider='shurjopay',
            display_name='ShurjoPay Store',
            mode='sandbox',
            is_active=True,
            is_default=True,
            credentials={
                'username': 'sp_store_user',
                'password': 'sp_store_password',
                'prefix': 'SP',
            },
        )
        med = Medicine.objects.create(
            tenant=self.tenant,
            brand_name='Napa Extra',
            generic_name='Paracetamol + Caffeine',
            strength='500mg',
        )
        batch = StockBatch.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            medicine=med,
            batch_number='ORD-PG-01',
            expiry_date=date.today() + timedelta(days=120),
            purchase_price=Decimal('2.00'),
            selling_price=Decimal('5.00'),
            initial_qty=40,
            available_qty=40,
        )

        # 1. Patient creates online order -> remains PENDING until hosted payment completes
        self.client.credentials(
            HTTP_AUTHORIZATION=f'Bearer {self.patient_token}',
            HTTP_X_TENANT_SLUG=self.tenant.slug_subdomain,
        )
        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': str(self.patient.id),
                'payment_gateway': 'shurjopay',
                'items': [{'batch': str(batch.id), 'quantity': 3}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        self.assertEqual(order_res.data['payment_status'], 'PENDING')
        order_id = order_res.data['id']

        # 2. Initiate hosted ShurjoPay checkout for this SalesOrder
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (200, {'token': 'sp_store_tok', 'execute_url': 'https://sandbox.shurjopayment.com/pay', 'store_id': 99}, '{}'),
                (200, {'checkout_url': 'https://sandbox.shurjopayment.com/checkout/ORD-77', 'sp_order_id': 'SP-ORD-77'}, '{}'),
            ],
        ):
            init_res = self.client.post(
                '/api/payment-gateways/checkout/initiate/',
                {
                    'scope': 'store',
                    'provider': 'shurjopay',
                    'target_type': 'order',
                    'target_id': order_id,
                    'frontend_origin': 'http://store.localhost:3000',
                },
                format='json',
            )
        self.assertEqual(init_res.status_code, 200, init_res.data)
        self.assertEqual(init_res.data['payment_url'], 'https://sandbox.shurjopayment.com/checkout/ORD-77')
        tx_id = init_res.data['tx_id']

        # 3. Verify payment settles SalesOrder -> PAID
        with patch(
            'subscriptions.gateway_client._http_request',
            side_effect=[
                (200, {'token': 'sp_store_tok'}, '{}'),
                (
                    200,
                    {
                        '_raw': [
                            {
                                'order_id': 'SP-ORD-77',
                                'customer_order_id': tx_id,
                                'sp_massage': 'Success',
                                'bank_trx_id': 'SP-ORD-TRX-77',
                            }
                        ]
                    },
                    '{}',
                ),
            ],
        ):
            verify_res = self.client.post(
                '/api/payment-gateways/checkout/verify/',
                {
                    'scope': 'store',
                    'provider': 'shurjopay',
                    'target_type': 'order',
                    'target_id': order_id,
                    'tx_id': tx_id,
                },
                format='json',
            )
        self.assertEqual(verify_res.status_code, 200, verify_res.data)
        self.assertTrue(verify_res.data['paid'])
        created_order = SalesOrder.objects.get(pk=order_id)
        self.assertEqual(created_order.payment_status, SalesOrder.PaymentStatus.PAID)


class SecurityAndPerformanceRegressionTests(APITestCase):
    """Regression tests for CORS allowlist, login brute-force throttling, XSS hygiene, UUID safety, and N+1 fixes."""

    def setUp(self):
        from django.core.cache import cache

        cache.clear()
        self.tenant = Tenant.objects.create(
            pharmacy_name='Secure Care Pharma',
            slug_subdomain='secure-care',
            owner_name='Owner Sec',
            owner_email='owner@secure.test',
            owner_phone='+8801555550001',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Sec Main',
            branch_code='SEC-01',
            is_main_branch=True,
        )
        self.owner = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Owner Sec',
            email='sec-owner@secure.test',
            password_hash='hashed',
            user_type=User.UserType.OWNER,
        )
        self.owner_token = issue_token_pair('STAFF', self.owner)['access']

    def tearDown(self):
        from django.core.cache import cache

        cache.clear()

    def test_cors_blocks_untrusted_origin_and_allows_localhost(self):
        evil = self.client.get('/api/health/', HTTP_ORIGIN='https://evil.attacker.com')
        self.assertEqual(evil.status_code, 200)
        self.assertIsNone(evil.get('Access-Control-Allow-Origin'))
        self.assertIsNone(evil.get('Access-Control-Allow-Credentials'))

        good = self.client.get('/api/health/', HTTP_ORIGIN='http://localhost:3000')
        self.assertEqual(good.status_code, 200)
        self.assertEqual(good.get('Access-Control-Allow-Origin'), 'http://localhost:3000')
        self.assertEqual(good.get('Access-Control-Allow-Credentials'), 'true')

    def test_login_brute_force_rate_limit_429(self):
        statuses = []
        last_res = None
        for _ in range(6):
            last_res = self.client.post(
                '/api/auth/login/',
                {'actor_type': 'STAFF', 'email': 'nonexistent@secure.test', 'password': 'badpassword'},
                format='json',
            )
            statuses.append(last_res.status_code)
        self.assertEqual(statuses[:5], [401, 401, 401, 401, 401])
        self.assertEqual(statuses[5], 429)
        self.assertEqual(last_res.get('Retry-After'), '60')

    def test_xss_sanitization_n_plus_one_medicines_and_malformed_uuid(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')

        # Script-only brand name rejected cleanly
        pure_xss = self.client.post(
            '/api/medicines/',
            {'brand_name': '<script>alert(1)</script>', 'generic_name': 'Safe'},
            format='json',
        )
        self.assertEqual(pure_xss.status_code, 400)

        # Mixed XSS payload strips executable tag and preserves plain brand text
        mixed_xss = self.client.post(
            '/api/medicines/',
            {'brand_name': '<script>alert(1)</script>Paracetamol 500', 'generic_name': '<img src=x onerror=alert(1)>Acetaminophen'},
            format='json',
        )
        self.assertEqual(mixed_xss.status_code, 201, mixed_xss.data)
        self.assertNotIn('<script>', mixed_xss.data['brand_name'])
        self.assertEqual(mixed_xss.data['brand_name'], 'Paracetamol 500')
        self.assertNotIn('<img', mixed_xss.data['generic_name'])

        # Seed 5 medicines + batches and assert GET /api/medicines/ avoids N+1 (<= 6 queries)
        for i in range(5):
            m = Medicine.objects.create(
                tenant=self.tenant,
                brand_name=f'OptMed {i}',
                generic_name=f'OptGen {i}',
            )
            StockBatch.objects.create(
                tenant=self.tenant,
                branch=self.branch,
                medicine=m,
                batch_number=f'OB-{i}',
                expiry_date=date.today() + timedelta(days=90),
                purchase_price=Decimal('5.00'),
                selling_price=Decimal('8.00'),
                initial_qty=20,
                available_qty=20,
            )

        with CaptureQueriesContext(connection) as ctx:
            med_res = self.client.get('/api/medicines/')
        self.assertEqual(med_res.status_code, 200)
        self.assertLessEqual(len(ctx), 6, f'Expected <=6 queries, got {len(ctx)}')

        # Malformed UUID returns 400 cleanly instead of 500
        bad_uuid = self.client.post(
            '/api/payment-gateways/checkout/initiate/',
            {
                'scope': 'platform',
                'provider': 'stripe',
                'target_type': 'invoice',
                'target_id': 'not-a-valid-uuid',
            },
            format='json',
        )
        self.assertEqual(bad_uuid.status_code, 400)


class AccessTokenPermissionSecurityTests(APITestCase):
    """Verify JWT effective_role/permissions claims and strict multi-actor API boundaries."""

    def setUp(self):
        from django.contrib.auth.hashers import make_password
        from tenants.models import RolePermission

        self.super_admin = SuperAdmin.objects.create(
            email='root.sec@saaspharmacy.test',
            full_name='Root Admin',
            role_level=SuperAdmin.RoleLevel.SUPER_ADMIN,
            password_hash=make_password('Admin@1234'),
        )
        self.tenant = Tenant.objects.create(
            pharmacy_name='Secure Care Pharmacy',
            slug_subdomain='secure-care',
            owner_name='Owner Tariq',
            owner_email='owner@securecare.test',
            owner_phone='+8801700000101',
            drug_license_no='DGDA-SEC-01',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Main Branch',
            branch_code='SC-01',
            is_main_branch=True,
        )
        self.owner = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Owner Tariq',
            email='owner@securecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.OWNER,
        )
        self.cashier = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Cashier Rafiq',
            email='cashier@securecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.CASHIER,
        )
        self.doctor = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Dr. Karim',
            email='doctor@securecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.DOCTOR,
        )
        perm_pos, _ = Permission.objects.get_or_create(
            permission_key='pos.create_sale',
            defaults={'module_name': 'pos', 'description': 'Create POS sales'},
        )
        cashier_role = Role.objects.create(tenant=self.tenant, name='Cashier')
        RolePermission.objects.create(role=cashier_role, permission=perm_pos)
        UserRole.objects.create(user=self.cashier, role=cashier_role)

        self.patient_account = PatientAccount.objects.create(
            email='sadia@securecare.test',
            phone='+8801700000202',
            password_hash=make_password('Patient@1234'),
            is_verified=True,
        )
        self.patient = Patient.objects.create(
            tenant=self.tenant,
            patient_account=self.patient_account,
            full_name='Sadia Rahman',
            phone='+8801700000202',
        )
        self.medicine = Medicine.objects.create(
            tenant=self.tenant,
            brand_name='Napa 500',
            generic_name='Paracetamol',
            strength='500mg',
        )
        self.batch = StockBatch.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            medicine=self.medicine,
            batch_number='SEC-B1',
            expiry_date=date.today() + timedelta(days=180),
            purchase_price=Decimal('1.50'),
            selling_price=Decimal('2.00'),
            initial_qty=50,
            available_qty=50,
        )

        self.sa_tokens = issue_token_pair('SUPER_ADMIN', self.super_admin)
        self.owner_tokens = issue_token_pair('STAFF', self.owner)
        self.cashier_tokens = issue_token_pair('STAFF', self.cashier)
        self.doctor_tokens = issue_token_pair('STAFF', self.doctor)
        self.patient_tokens = issue_token_pair('PATIENT', self.patient_account)

    def test_access_tokens_contain_authoritative_role_and_permissions_claims(self):
        from rest_framework_simplejwt.tokens import AccessToken

        sa_claims = AccessToken(self.sa_tokens['access'])
        self.assertEqual(sa_claims['actor_type'], 'SUPER_ADMIN')
        self.assertEqual(sa_claims['effective_role'], 'SUPER_ADMIN')
        self.assertEqual(sa_claims['permissions'], ['*'])

        owner_claims = AccessToken(self.owner_tokens['access'])
        self.assertEqual(owner_claims['actor_type'], 'STAFF')
        self.assertEqual(owner_claims['effective_role'], 'PHARMACY_OWNER')
        self.assertEqual(owner_claims['permissions'], ['*'])

        cashier_claims = AccessToken(self.cashier_tokens['access'])
        self.assertEqual(cashier_claims['actor_type'], 'STAFF')
        self.assertEqual(cashier_claims['effective_role'], 'STAFF')
        self.assertEqual(cashier_claims['permissions'], ['pos.create_sale'])

        doctor_claims = AccessToken(self.doctor_tokens['access'])
        self.assertEqual(doctor_claims['actor_type'], 'STAFF')
        self.assertEqual(doctor_claims['effective_role'], 'DOCTOR')
        self.assertIn('telemedicine.consult', doctor_claims['permissions'])

        patient_claims = AccessToken(self.patient_tokens['access'])
        self.assertEqual(patient_claims['actor_type'], 'PATIENT')
        self.assertEqual(patient_claims['effective_role'], 'PATIENT')
        self.assertEqual(patient_claims['permissions'], [])

    def test_auth_me_verifies_token_and_rejects_unauthenticated_or_revoked(self):
        self.client.credentials()
        unauth = self.client.get('/api/auth/me/')
        self.assertEqual(unauth.status_code, 401)

        self.client.credentials(HTTP_AUTHORIZATION='Bearer invalid.jwt.token')
        invalid = self.client.get('/api/auth/me/')
        self.assertEqual(invalid.status_code, 401)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}")
        me_patient = self.client.get('/api/auth/me/')
        self.assertEqual(me_patient.status_code, 200)
        self.assertEqual(me_patient.data['actor_type'], 'PATIENT')
        self.assertEqual(me_patient.data['effective_role'], 'PATIENT')

        # Logout revokes access token so subsequent /api/auth/me/ returns 401
        logout_res = self.client.post('/api/auth/logout/', {'refresh': self.patient_tokens['refresh']}, format='json')
        self.assertEqual(logout_res.status_code, 200)
        after_revoke = self.client.get('/api/auth/me/')
        self.assertEqual(after_revoke.status_code, 401)

    def test_patient_portal_orders_blocks_unauthenticated_super_admin_and_staff_tokens(self):
        # Unauthenticated
        self.client.credentials()
        self.assertEqual(self.client.get('/api/patient-portal/overview/').status_code, 401)
        self.assertEqual(
            self.client.post(
                '/api/patient-portal/orders/',
                {'items': [{'batch': str(self.batch.id), 'quantity': 1}]},
                format='json',
            ).status_code,
            401,
        )

        # Super Admin token cannot access Patient Portal
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.sa_tokens['access']}")
        self.assertEqual(self.client.get('/api/patient-portal/overview/').status_code, 403)
        self.assertEqual(
            self.client.post(
                '/api/patient-portal/orders/',
                {'items': [{'batch': str(self.batch.id), 'quantity': 1}]},
                format='json',
            ).status_code,
            403,
        )

        # Pharmacy Staff / Owner token cannot access Patient Portal
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.owner_tokens['access']}")
        self.assertEqual(self.client.get('/api/patient-portal/overview/').status_code, 403)

        # Valid Patient token succeeds
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}")
        ov_res = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(ov_res.status_code, 200)

        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {
                'patient': str(self.patient.id),
                'payment_method': 'CASH',
                'items': [{'batch': str(self.batch.id), 'quantity': 2}],
            },
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)

    def test_super_admin_routes_block_patient_and_staff_tokens(self):
        self.client.credentials()
        self.assertEqual(self.client.get('/api/super-admin/overview/').status_code, 401)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}")
        self.assertEqual(self.client.get('/api/super-admin/overview/').status_code, 403)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.owner_tokens['access']}")
        self.assertEqual(self.client.get('/api/super-admin/overview/').status_code, 403)

        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.sa_tokens['access']}")
        self.assertEqual(self.client.get('/api/super-admin/overview/').status_code, 200)

    def test_patient_cannot_login_or_access_unregistered_pharmacy(self):
        from rest_framework_simplejwt.tokens import AccessToken

        other_tenant = Tenant.objects.create(
            pharmacy_name='Metro Meds Pharmacy',
            slug_subdomain='metro-meds',
            owner_name='Owner Metro',
            owner_email='owner@metromeds.test',
            owner_phone='+8801700000909',
            drug_license_no='DGDA-MM-09',
            account_status=Tenant.AccountStatus.ACTIVE,
        )

        # Attempting to log in on root SaaS login route (NO tenant_slug / NO X-Tenant-Slug) -> 403 Forbidden
        root_blocked = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia@securecare.test',
                'password': 'Patient@1234',
            },
            format='json',
        )
        self.assertEqual(root_blocked.status_code, 403)
        self.assertNotIn('access', root_blocked.data)

        # Registered at secure-care -> login at secure-care succeeds and binds tenant_slug claim
        ok_login = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia@securecare.test',
                'password': 'Patient@1234',
                'tenant_slug': 'secure-care',
            },
            format='json',
        )
        self.assertEqual(ok_login.status_code, 200, ok_login.data)
        self.assertEqual(ok_login.data['tenant']['slug_subdomain'], 'secure-care')
        self.assertEqual(AccessToken(ok_login.data['access'])['tenant_slug'], 'secure-care')

        # Attempting to log in at metro-meds (via tenant_slug body OR X-Tenant-Slug header) -> 403
        blocked_body = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia@securecare.test',
                'password': 'Patient@1234',
                'tenant_slug': 'metro-meds',
            },
            format='json',
        )
        self.assertEqual(blocked_body.status_code, 403)
        self.assertNotIn('access', blocked_body.data)

        blocked_header = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'PATIENT',
                'email': 'sadia@securecare.test',
                'password': 'Patient@1234',
            },
            format='json',
            HTTP_X_TENANT_SLUG='metro-meds',
        )
        self.assertEqual(blocked_header.status_code, 403)
        self.assertNotIn('access', blocked_header.data)

        # Reusing secure-care patient access token on metro-meds subdomain -> 401 rejected
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {ok_login.data['access']}")
        ok_ov = self.client.get('/api/patient-portal/overview/', HTTP_X_TENANT_SLUG='secure-care')
        self.assertEqual(ok_ov.status_code, 200)

        cross_me = self.client.get('/api/auth/me/', HTTP_X_TENANT_SLUG='metro-meds')
        self.assertEqual(cross_me.status_code, 401)
        cross_ov = self.client.get('/api/patient-portal/overview/', HTTP_X_TENANT_SLUG='metro-meds')
        self.assertEqual(cross_ov.status_code, 401)

    def test_patient_self_registration_on_storefront_subdomain(self):
        from rest_framework_simplejwt.tokens import AccessToken

        self.client.credentials()
        reg_res = self.client.post(
            '/api/auth/register-patient/',
            {
                'full_name': 'Nadia Islam',
                'phone': '+8801799000111',
                'email': 'nadia@patient.test',
                'password': 'Patient@1234',
                'gender': 'FEMALE',
                'blood_group': 'O+',
                'tenant_slug': 'secure-care',
            },
            format='json',
        )
        self.assertEqual(reg_res.status_code, 201, reg_res.data)
        self.assertEqual(reg_res.data['actor_type'], 'PATIENT')
        self.assertEqual(reg_res.data['effective_role'], 'PATIENT')

        access_claims = AccessToken(reg_res.data['access'])
        self.assertEqual(access_claims['actor_type'], 'PATIENT')
        self.assertEqual(access_claims['effective_role'], 'PATIENT')

        # Duplicate phone or email rejected cleanly
        dup_phone = self.client.post(
            '/api/auth/register-patient/',
            {
                'full_name': 'Dup Phone',
                'phone': '+8801799000111',
                'password': 'Patient@1234',
                'tenant_slug': 'secure-care',
            },
            format='json',
        )
        self.assertEqual(dup_phone.status_code, 400)

        # Registered patient can access Patient Portal linked to secure-care but NOT Super Admin
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg_res.data['access']}")
        ov = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(ov.status_code, 200)
        self.assertEqual(len(ov.data['profiles']), 1)
        self.assertEqual(str(ov.data['profiles'][0]['tenant']), str(self.tenant.id))
        self.assertEqual(self.client.get('/api/super-admin/overview/').status_code, 403)

    def test_public_storefront_order_tracking_by_invoice_and_phone(self):
        from pharmacy.models import SaleItem

        order = SalesOrder.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            patient=self.patient,
            cashier_user=self.cashier,
            invoice_no='INV-TRACK-9001',
            subtotal=Decimal('20.00'),
            discount_amount=Decimal('0.00'),
            tax_amount=Decimal('0.00'),
            net_total=Decimal('20.00'),
            payment_method=SalesOrder.PaymentMethod.MOBILE_BANKING,
            payment_status=SalesOrder.PaymentStatus.PENDING,
        )
        SaleItem.objects.create(
            tenant=self.tenant,
            sale_order=order,
            batch=self.batch,
            quantity=10,
            unit_price=Decimal('2.00'),
            line_total=Decimal('20.00'),
        )

        self.client.credentials()
        res = self.client.get(
            '/api/tenants/resolve/secure-care/track-order/',
            {'invoice_no': 'INV-TRACK-9001', 'phone': '+8801700000202'},
        )
        self.assertEqual(res.status_code, 200, res.data)
        self.assertEqual(res.data['invoice_no'], 'INV-TRACK-9001')
        self.assertEqual(res.data['payment_status'], 'PENDING')
        self.assertEqual(len(res.data['items']), 1)
        self.assertEqual(res.data['items'][0]['medicine_name'], 'Napa 500')
        self.assertGreaterEqual(len(res.data['timeline']), 3)

        wrong_phone = self.client.get(
            '/api/tenants/resolve/secure-care/track-order/',
            {'invoice_no': 'INV-TRACK-9001', 'phone': '01999999999'},
        )
        self.assertEqual(wrong_phone.status_code, 404)

        wrong_tenant = self.client.get(
            '/api/tenants/resolve/other-pharmacy/track-order/',
            {'invoice_no': 'INV-TRACK-9001', 'phone': '+8801700000202'},
        )
        self.assertEqual(wrong_tenant.status_code, 404)

    def test_patient_order_create_and_staff_order_patch_avoid_outer_join_for_update(self):
        from django.db import connection
        from django.test.utils import CaptureQueriesContext

        # 1. Patient creates order on batch with rack=None (PostgreSQL FOR UPDATE outer-join regression)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}")
        with CaptureQueriesContext(connection) as create_queries:
            res = self.client.post(
                '/api/patient-portal/orders/',
                {
                    'items': [{'batch': str(self.batch.id), 'quantity': 2}],
                    'payment_method': 'CASH',
                },
                format='json',
                HTTP_X_TENANT_SLUG='secure-care',
            )
        self.assertEqual(res.status_code, 201, res.data)
        order_id = res.data['id']

        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_qty, 48)

        # Verify SalesOrderSerializer.create stock_batches locking query does NOT outer-join "racks"
        batch_lock_queries = [
            q['sql']
            for q in create_queries.captured_queries
            if 'FROM "stock_batches"' in q['sql'] and 'IN (' in q['sql']
        ]
        self.assertTrue(batch_lock_queries)
        for sql in batch_lock_queries:
            self.assertNotIn('LEFT OUTER JOIN "racks"', sql)

        # Verify PostgreSQL SQL compiler produces valid FOR UPDATE OF without nullable outer join
        from pharmacy.models import StockBatch

        qs_sql, _ = (
            StockBatch.objects.select_for_update(of=('self',))
            .select_related('medicine')
            .filter(id__in=[self.batch.id])
            .query.sql_with_params()
        )
        self.assertNotIn('LEFT OUTER JOIN', qs_sql)

        # 2. Staff patches order payment_status -> PAID without locking LEFT OUTER JOIN on patients
        from subscriptions.models import Feature, PlanFeature, SubscriptionPlan, TenantSubscription

        plan = SubscriptionPlan.objects.create(
            plan_name='Sec Pro',
            plan_code='sec-pro',
            monthly_price=Decimal('1000.00'),
            yearly_price=Decimal('10000.00'),
            is_active=True,
        )
        pos_feature, _ = Feature.objects.get_or_create(
            feature_key='pos_billing',
            defaults={'feature_name': 'POS Billing', 'module_category': 'pos'},
        )
        PlanFeature.objects.create(plan=plan, feature=pos_feature, is_enabled=True)
        TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.ACTIVE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {self.owner_tokens['access']}")
        with CaptureQueriesContext(connection) as patch_queries:
            patch_res = self.client.patch(
                f'/api/sales-orders/{order_id}/',
                {'payment_status': 'PAID'},
                format='json',
            )
        self.assertEqual(patch_res.status_code, 200, patch_res.data)
        self.assertEqual(patch_res.data['payment_status'], 'PAID')

        # Exactly one SalesOrder lookup runs inside atomic block (no LEFT OUTER JOIN "patients")
        # followed by one post-commit refresh query with select_related.
        sales_selects = [
            q['sql']
            for q in patch_queries.captured_queries
            if 'FROM "sales_orders"' in q['sql'] and 'SELECT ' in q['sql']
        ]
        # Inside SalesOrderDetailAPIView.patch atomic block, locked_order query must not outer-join patients
        atomic_locked_order_queries = [
            sql
            for sql in sales_selects
            if 'WHERE "sales_orders"."id" =' in sql and 'LEFT OUTER JOIN "patients"' not in sql
        ]
        self.assertGreaterEqual(len(atomic_locked_order_queries), 1)
        self.batch.refresh_from_db()
        self.assertEqual(self.batch.available_qty, 48)

    def test_pharmacist_fulfillment_status_updates_patient_portal_and_tracking(self):
        from django.contrib.auth.hashers import make_password
        from patients.models import SmartNotification
        from subscriptions.models import Feature, PlanFeature, SubscriptionPlan, TenantSubscription
        from tenants.models import RolePermission

        plan = SubscriptionPlan.objects.create(
            plan_name='Fulfillment Pro',
            plan_code='fulfillment-pro',
            monthly_price=Decimal('1500.00'),
            yearly_price=Decimal('15000.00'),
            is_active=True,
        )
        pos_feature, _ = Feature.objects.get_or_create(
            feature_key='pos_billing',
            defaults={'feature_name': 'POS Billing', 'module_category': 'pos'},
        )
        PlanFeature.objects.create(plan=plan, feature=pos_feature, is_enabled=True)
        TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.ACTIVE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )

        # Pharmacist role with inventory.manage_stock + prescriptions.verify (NO pos.create_sale)
        pharmacist = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Farhana Pharmacist',
            email='farhana.sec@securecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.PHARMACIST,
        )
        pharm_role = Role.objects.create(tenant=self.tenant, name='Pharmacist')
        for pkey in ('inventory.manage_stock', 'prescriptions.verify'):
            perm_obj, _ = Permission.objects.get_or_create(
                permission_key=pkey,
                defaults={'module_name': 'pharmacy', 'description': pkey},
            )
            RolePermission.objects.create(role=pharm_role, permission=perm_obj)
        UserRole.objects.create(user=pharmacist, role=pharm_role)
        pharm_tokens = issue_token_pair('STAFF', pharmacist)

        # 1. Patient places an online order
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}",
            HTTP_X_TENANT_SLUG='secure-care',
        )
        order_res = self.client.post(
            '/api/patient-portal/orders/',
            {'items': [{'batch': str(self.batch.id), 'quantity': 2}], 'payment_method': 'CASH'},
            format='json',
        )
        self.assertEqual(order_res.status_code, 201, order_res.data)
        order_id = order_res.data['id']
        invoice_no = order_res.data['invoice_no']
        self.assertEqual(order_res.data['fulfillment_status'], 'PENDING')

        # 2. Pharmacist progresses fulfillment CONFIRMED -> PACKING -> OUT_FOR_DELIVERY -> DELIVERED
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {pharm_tokens['access']}")
        for stage, extra in [
            ('CONFIRMED', {'payment_status': 'PAID'}),
            ('PACKING', {}),
            ('OUT_FOR_DELIVERY', {'delivery_note': 'Rider Rahim 01711000999'}),
            ('DELIVERED', {'delivery_note': 'Delivered by Rider Rahim 01711000999'}),
        ]:
            patch_res = self.client.patch(
                f'/api/sales-orders/{order_id}/',
                {'fulfillment_status': stage, **extra},
                format='json',
            )
            self.assertEqual(patch_res.status_code, 200, patch_res.data)
            self.assertEqual(patch_res.data['fulfillment_status'], stage)

        # 3. Patient portal overview reflects DELIVERED status, delivery_note & 5-step timeline
        self.client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {self.patient_tokens['access']}",
            HTTP_X_TENANT_SLUG='secure-care',
        )
        ov_res = self.client.get('/api/patient-portal/overview/')
        self.assertEqual(ov_res.status_code, 200, ov_res.data)
        matched = next(o for o in ov_res.data['sales_orders'] if o['id'] == order_id)
        self.assertEqual(matched['fulfillment_status'], 'DELIVERED')
        self.assertEqual(matched['delivery_note'], 'Delivered by Rider Rahim 01711000999')
        self.assertIsNotNone(matched['status_updated_at'])
        self.assertEqual(len(matched['tracking_timeline']), 5)
        self.assertTrue(all(s['status'] == 'completed' for s in matched['tracking_timeline']))
        self.assertGreaterEqual(
            SmartNotification.objects.filter(
                patient=self.patient,
                notification_type=SmartNotification.NotificationType.ORDER_UPDATE,
            ).count(),
            4,
        )

        # 4. Public storefront tracking returns updated fulfillment_status, note, and 5-step timeline
        self.client.credentials()
        track_res = self.client.get(
            '/api/tenants/resolve/secure-care/track-order/',
            {'invoice_no': invoice_no, 'phone': '+8801700000202'},
        )
        self.assertEqual(track_res.status_code, 200, track_res.data)
        self.assertEqual(track_res.data['fulfillment_status'], 'DELIVERED')
        self.assertEqual(track_res.data['delivery_note'], 'Delivered by Rider Rahim 01711000999')
        self.assertEqual(len(track_res.data['timeline']), 5)
        self.assertTrue(all(s['status'] == 'completed' for s in track_res.data['timeline']))

    def test_httponly_refresh_cookie_lifecycle_login_refresh_and_logout(self):
        # 1. Login sets HttpOnly, SameSite=Lax refresh cookie
        self.client.credentials()
        login_res = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'STAFF',
                'email': 'owner@securecare.test',
                'password': 'Staff@1234',
                'tenant_slug': 'secure-care',
            },
            format='json',
        )
        self.assertEqual(login_res.status_code, 200, login_res.data)
        self.assertIn('pharmacy_refresh_token', login_res.cookies)
        refresh_cookie = login_res.cookies['pharmacy_refresh_token']
        self.assertTrue(refresh_cookie['httponly'])
        self.assertEqual(str(refresh_cookie['samesite']).lower(), 'lax')
        refresh_val = refresh_cookie.value

        # 2. Refresh endpoint succeeds with empty body using ONLY HttpOnly cookie
        self.client.cookies['pharmacy_refresh_token'] = refresh_val
        refresh_res = self.client.post('/api/auth/refresh/', {}, format='json')
        self.assertEqual(refresh_res.status_code, 200, refresh_res.data)
        self.assertTrue(refresh_res.data.get('access'))
        self.assertEqual(refresh_res.data.get('actor_type'), 'STAFF')
        self.assertEqual(refresh_res.data.get('effective_role'), 'PHARMACY_OWNER')

        # 3. Logout revokes the cookie refresh token & clears auth cookies
        logout_res = self.client.post('/api/auth/logout/', {}, format='json')
        self.assertEqual(logout_res.status_code, 200)
        self.assertEqual(logout_res.cookies['pharmacy_refresh_token'].value, '')

        # 4. Subsequent refresh attempt with revoked token must return 401
        self.client.cookies['pharmacy_refresh_token'] = refresh_val
        after_logout_refresh = self.client.post('/api/auth/refresh/', {}, format='json')
        self.assertEqual(after_logout_refresh.status_code, 401)


class FinancialAccountingReportingTests(TestCase):
    """Verify P&L, period filters, Operating Expenses, Supplier Aging, Patient Baki & Shift Closing."""

    def setUp(self):
        from core.authentication import issue_token_pair
        from django.contrib.auth.hashers import make_password
        from rest_framework.test import APIClient
        from patients.models import Patient, PatientAccount
        from pharmacy.models import (
            Medicine,
            MedicineCategory,
            Rack,
            StockBatch,
            Supplier,
        )
        from subscriptions.models import Feature, PlanFeature, SubscriptionPlan, TenantSubscription
        from tenants.models import (
            Branch,
            Permission,
            Role,
            RolePermission,
            SuperAdmin,
            Tenant,
            User,
            UserRole,
        )

        self.client = APIClient()
        self.super_admin = SuperAdmin.objects.create(
            full_name='Root Finance Admin',
            email='root.fin@saaspharmacy.test',
            password_hash=make_password('Admin@1234'),
        )
        self.tenant = Tenant.objects.create(
            pharmacy_name='Finance Care Pharmacy',
            slug_subdomain='finance-care',
            owner_name='Tariq Owner',
            owner_email='owner.fin@financecare.test',
            owner_phone='+8801711111111',
            drug_license_no='DGDA-FIN-01',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Main Branch',
            branch_code='FIN-01',
            address='Dhaka',
            phone='+8801711111111',
            is_main_branch=True,
        )
        self.owner = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Tariq Owner',
            email='owner.fin@financecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.OWNER,
        )
        self.pharmacist = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Rafiq Pharmacist',
            email='pharm.fin@financecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.PHARMACIST,
        )
        self.doctor = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Dr. Karim',
            email='doc.fin@financecare.test',
            password_hash=make_password('Staff@1234'),
            user_type=User.UserType.DOCTOR,
        )
        self.patient_account = PatientAccount.objects.create(
            phone='+8801711112222',
            email='pat.fin@patient.test',
            password_hash=make_password('Patient@1234'),
            is_verified=True,
        )
        self.patient = Patient.objects.create(
            tenant=self.tenant,
            patient_account=self.patient_account,
            full_name='Karim Uddin',
            phone='+8801711112222',
        )

        # Grant pos_billing plan feature + POS/inventory permissions
        plan = SubscriptionPlan.objects.create(
            plan_name='Finance Pro',
            plan_code='finance-pro',
            monthly_price=Decimal('1500.00'),
            yearly_price=Decimal('15000.00'),
            is_active=True,
        )
        pos_feat, _ = Feature.objects.get_or_create(
            feature_key='pos_billing',
            defaults={'feature_name': 'POS Billing', 'module_category': 'pos'},
        )
        PlanFeature.objects.create(plan=plan, feature=pos_feat, is_enabled=True)
        TenantSubscription.objects.create(
            tenant=self.tenant,
            plan=plan,
            billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
            status=TenantSubscription.Status.ACTIVE,
            start_date=date.today(),
            end_date=date.today() + timedelta(days=30),
        )
        owner_role = Role.objects.create(tenant=self.tenant, name='Owner')
        pharm_role = Role.objects.create(tenant=self.tenant, name='Pharmacist')
        for pkey in ('pos.create_sale', 'inventory.manage_stock'):
            perm, _ = Permission.objects.get_or_create(
                permission_key=pkey, defaults={'module_name': 'pharmacy', 'description': pkey}
            )
            RolePermission.objects.create(role=owner_role, permission=perm)
            RolePermission.objects.create(role=pharm_role, permission=perm)
        UserRole.objects.create(user=self.owner, role=owner_role)
        UserRole.objects.create(user=self.pharmacist, role=pharm_role)

        self.super_token = issue_token_pair('SUPER_ADMIN', self.super_admin)['access']
        self.owner_token = issue_token_pair('STAFF', self.owner)['access']
        self.pharm_token = issue_token_pair('STAFF', self.pharmacist)['access']
        self.doctor_token = issue_token_pair('STAFF', self.doctor)['access']
        self.patient_token = issue_token_pair('PATIENT', self.patient_account)['access']

        self.category = MedicineCategory.objects.create(
            tenant=self.tenant, name='Analgesics', is_active=True
        )
        self.supplier = Supplier.objects.create(
            tenant=self.tenant, company_name='Square Pharma Dist', phone='+8801800000001'
        )
        self.rack = Rack.objects.create(
            tenant=self.tenant, branch=self.branch, rack_code='A1', shelf_level='S1', zone_label='Pain'
        )
        self.med = Medicine.objects.create(
            tenant=self.tenant,
            category=self.category,
            brand_name='Napa Extend',
            generic_name='Paracetamol',
            strength='665mg',
            dosage_form='Tablet',
            manufacturer='Beximco',
        )
        self.batch = StockBatch.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            medicine=self.med,
            rack=self.rack,
            supplier=self.supplier,
            batch_number='FIN-BATCH-01',
            initial_qty=100,
            available_qty=100,
            purchase_price=Decimal('6.00'),
            selling_price=Decimal('10.00'),
            expiry_date=date.today() + timedelta(days=365),
        )

    def test_finance_pnl_expenses_supplier_aging_baki_shift_and_rbac(self):
        # 1. RBAC checks: Patient & Doctor must get 403
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.patient_token}')
        self.assertEqual(self.client.get('/api/finance/summary/').status_code, 403)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.doctor_token}')
        self.assertEqual(self.client.get('/api/finance/summary/').status_code, 403)

        # 2. Pharmacy Owner creates 1 Cash Paid order (qty 10 -> 100.00 subtotal, 5.00 tax = 105.00 net, COGS 60.00)
        # and 1 Partial Baki order for patient (qty 5 -> 50.00 net, COGS 30.00, paid 20.00 -> due 30.00)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.owner_token}')
        paid_order_res = self.client.post(
            '/api/sales-orders/',
            {
                'tenant': str(self.tenant.id),
                'branch': str(self.branch.id),
                'cashier_user': str(self.owner.id),
                'invoice_no': 'INV-FIN-001',
                'discount_amount': '0.00',
                'tax_amount': '5.00',
                'payment_method': 'CASH',
                'payment_status': 'PAID',
                'items': [{'batch': str(self.batch.id), 'quantity': 10}],
            },
            format='json',
        )
        self.assertEqual(paid_order_res.status_code, 201, paid_order_res.data)
        self.assertEqual(paid_order_res.data['due_amount'], '0.00')

        baki_order_res = self.client.post(
            '/api/sales-orders/',
            {
                'tenant': str(self.tenant.id),
                'branch': str(self.branch.id),
                'patient': str(self.patient.id),
                'cashier_user': str(self.owner.id),
                'invoice_no': 'INV-FIN-002',
                'discount_amount': '0.00',
                'tax_amount': '0.00',
                'payment_method': 'CASH',
                'payment_status': 'PARTIAL',
                'paid_amount': '20.00',
                'items': [{'batch': str(self.batch.id), 'quantity': 5}],
            },
            format='json',
        )
        self.assertEqual(baki_order_res.status_code, 201, baki_order_res.data)
        self.assertEqual(baki_order_res.data['payment_status'], 'PARTIAL')
        self.assertEqual(baki_order_res.data['paid_amount'], '20.00')
        self.assertEqual(baki_order_res.data['due_amount'], '30.00')

        # 3. Record Operating Expense (Cash Rent 25.00)
        exp_res = self.client.post(
            '/api/finance/expenses/',
            {
                'tenant': str(self.tenant.id),
                'branch': str(self.branch.id),
                'category': 'RENT',
                'title': 'Daily Counter Rent',
                'amount': '25.00',
                'expense_date': date.today().isoformat(),
                'payment_method': 'CASH',
            },
            format='json',
        )
        self.assertEqual(exp_res.status_code, 201, exp_res.data)

        # 4. Verify Finance P&L Summary across day/week/month/year
        # Total Net Revenue = 105 + 50 = 155.00; Total COGS = 15 * 6 = 90.00;
        # Gross Profit = 65.00; OpEx = 25.00; Net Profit = 40.00
        for p_key in ('day', 'week', 'month', 'year'):
            fin_res = self.client.get(f'/api/finance/summary/?period={p_key}')
            self.assertEqual(fin_res.status_code, 200, fin_res.data)
            pnl = fin_res.data['period_pnl']
            self.assertEqual(pnl['net_revenue'], '155.00')
            self.assertEqual(pnl['cogs'], '90.00')
            self.assertEqual(pnl['gross_profit'], '65.00')
            self.assertEqual(pnl['operating_expenses'], '25.00')
            self.assertEqual(pnl['net_profit'], '40.00')
            self.assertEqual(pnl['tax_collected'], '5.00')
            self.assertEqual(pnl['patient_baki_due'], '30.00')
            self.assertEqual(len(fin_res.data['margin_by_medicine']), 1)
            self.assertEqual(fin_res.data['margin_by_medicine'][0]['units_sold'], 15)
            self.assertEqual(len(fin_res.data['margin_by_category']), 1)

        # 5. Supplier Invoice & Aging + Partial/Full Payment
        overdue_date = (date.today() - timedelta(days=45)).isoformat()
        sup_inv_res = self.client.post(
            '/api/finance/supplier-invoices/',
            {
                'tenant': str(self.tenant.id),
                'branch': str(self.branch.id),
                'supplier': str(self.supplier.id),
                'invoice_no': 'SUP-TEST-45',
                'invoice_date': (date.today() - timedelta(days=60)).isoformat(),
                'due_date': overdue_date,
                'total_amount': '600.00',
                'paid_amount': '100.00',
            },
            format='json',
        )
        self.assertEqual(sup_inv_res.status_code, 201, sup_inv_res.data)
        self.assertEqual(sup_inv_res.data['status'], 'PARTIAL')
        self.assertEqual(sup_inv_res.data['aging_bucket'], '31-60')
        self.assertEqual(sup_inv_res.data['due_amount'], '500.00')

        sup_ledger = self.client.get('/api/finance/supplier-invoices/')
        self.assertEqual(sup_ledger.status_code, 200)
        self.assertEqual(sup_ledger.data['aging_summary']['days_31_60'], '500.00')

        sup_pay_res = self.client.post(
            '/api/finance/supplier-payments/',
            {
                'supplier_invoice': sup_inv_res.data['id'],
                'amount': '500.00',
                'payment_method': 'BANK_TRANSFER',
                'payment_date': date.today().isoformat(),
            },
            format='json',
        )
        self.assertEqual(sup_pay_res.status_code, 201, sup_pay_res.data)
        self.assertEqual(sup_pay_res.data['invoice']['status'], 'PAID')
        self.assertEqual(sup_pay_res.data['invoice']['due_amount'], '0.00')

        # 6. Patient Baki Ledger & Settlement (settle 10.00 then 20.00 -> PAID)
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.pharm_token}')
        due_ledger = self.client.get('/api/finance/patient-dues/')
        self.assertEqual(due_ledger.status_code, 200, due_ledger.data)
        self.assertEqual(due_ledger.data['total_due'], '30.00')
        self.assertEqual(due_ledger.data['open_invoices_count'], 1)

        s1 = self.client.post(
            '/api/finance/patient-dues/settle/',
            {
                'sale_order': baki_order_res.data['id'],
                'amount': '10.00',
                'payment_method': 'CASH',
                'payment_date': date.today().isoformat(),
            },
            format='json',
        )
        self.assertEqual(s1.status_code, 201, s1.data)
        self.assertEqual(s1.data['payment_status'], 'PARTIAL')
        self.assertEqual(s1.data['due_amount'], '20.00')

        s2 = self.client.post(
            '/api/finance/patient-dues/settle/',
            {
                'sale_order': baki_order_res.data['id'],
                'amount': '20.00',
                'payment_method': 'MOBILE_BANKING',
                'payment_date': date.today().isoformat(),
            },
            format='json',
        )
        self.assertEqual(s2.status_code, 201, s2.data)
        self.assertEqual(s2.data['payment_status'], 'PAID')
        self.assertEqual(s2.data['due_amount'], '0.00')

        # 7. Cashier Shift Closing preview & submit
        # Cash Sales = 105.00 + 20.00 = 125.00; Baki Cash Collected = 10.00; Cash Expenses = 25.00;
        # Opening = 50.00 -> Expected Cash = 50 + 125 + 10 - 25 = 160.00
        shift_preview = self.client.get(
            f'/api/finance/shift-closings/?preview=1&branch={self.branch.id}&shift_date={date.today().isoformat()}'
        )
        self.assertEqual(shift_preview.status_code, 200, shift_preview.data)
        self.assertEqual(shift_preview.data['preview']['cash_sales_total'], '125.00')
        self.assertEqual(shift_preview.data['preview']['baki_collected_cash'], '10.00')
        self.assertEqual(shift_preview.data['preview']['cash_expenses_total'], '25.00')

        shift_close = self.client.post(
            '/api/finance/shift-closings/',
            {
                'tenant': str(self.tenant.id),
                'branch': str(self.branch.id),
                'shift_date': date.today().isoformat(),
                'shift_label': 'Night Closing',
                'opening_cash': '50.00',
                'actual_cash': '158.00',
            },
            format='json',
        )
        self.assertEqual(shift_close.status_code, 201, shift_close.data)
        self.assertEqual(shift_close.data['expected_cash'], '160.00')
        self.assertEqual(shift_close.data['variance'], '-2.00')

        # 8. Super Admin Platform Finance Summary works & returns pure saas_analytics
        from subscriptions.models import SubscriptionInvoice, TenantSubscription

        sub_obj = TenantSubscription.objects.filter(tenant=self.tenant).first()
        SubscriptionInvoice.objects.create(
            tenant=self.tenant,
            subscription=sub_obj,
            invoice_number='INV-SAAS-PAID-01',
            amount=Decimal('1500.00'),
            payment_gateway=SubscriptionInvoice.PaymentGateway.SHURJOPAY,
            payment_status=SubscriptionInvoice.PaymentStatus.PAID,
            paid_at=timezone.now(),
        )
        SubscriptionInvoice.objects.create(
            tenant=self.tenant,
            subscription=sub_obj,
            invoice_number='INV-SAAS-PEND-01',
            amount=Decimal('2500.00'),
            payment_gateway=SubscriptionInvoice.PaymentGateway.SSLCOMMERZ,
            payment_status=SubscriptionInvoice.PaymentStatus.PENDING,
        )

        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {self.super_token}')
        sa_fin = self.client.get('/api/finance/summary/?period=month')
        self.assertEqual(sa_fin.status_code, 200, sa_fin.data)
        self.assertEqual(sa_fin.data['scope'], 'platform')
        self.assertGreaterEqual(len(sa_fin.data['tenant_breakdown']), 1)

        saas = sa_fin.data['saas_analytics']
        self.assertIsNotNone(saas)
        self.assertEqual(saas['period_summary']['paid_revenue'], '1500.00')
        self.assertEqual(saas['period_summary']['pending_amount'], '2500.00')
        self.assertEqual(saas['period_summary']['net_profit'], '1500.00')
        for bkey in ('day', 'week', 'month', 'year'):
            self.assertEqual(saas['benchmarks'][bkey]['net_profit'], '1500.00')
        self.assertGreaterEqual(len(saas['series']), 1)
        self.assertGreaterEqual(len(saas['revenue_by_plan']), 1)
        self.assertGreaterEqual(len(saas['subscriber_breakdown']), 1)


class AuthProductionHardeningTests(TestCase):
    """Verify per-account brute-force lockout against XFF spoofing and atomic refresh token rotation."""

    def setUp(self):
        from django.contrib.auth.hashers import make_password
        from django.core.cache import cache
        from rest_framework.test import APIClient
        from tenants.models import Branch, Tenant, User

        cache.clear()
        self.client = APIClient()
        self.tenant = Tenant.objects.create(
            pharmacy_name='Hardened Care Pharmacy',
            slug_subdomain='hardened-care',
            owner_name='Owner Hardened',
            owner_email='owner@hardened.test',
            owner_phone='+8801712223334',
            drug_license_no='DGDA-HARD-01',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.branch = Branch.objects.create(
            tenant=self.tenant,
            branch_name='Main Branch',
            branch_code='MAIN',
            address='Dhaka',
            phone='+8801712223334',
            is_main_branch=True,
        )
        self.staff = User.objects.create(
            tenant=self.tenant,
            branch=self.branch,
            full_name='Hardened Staff',
            email='staff@hardened.test',
            phone='+8801712223335',
            password_hash=make_password('SecurePass@123'),
            user_type=User.UserType.OWNER,
            is_active=True,
        )

    def test_login_per_account_lockout_cannot_be_bypassed_by_xff_spoofing(self):
        for i in range(5):
            r = self.client.post(
                '/api/auth/login/',
                {
                    'actor_type': 'STAFF',
                    'email': 'staff@hardened.test',
                    'password': 'WrongPassword!',
                },
                format='json',
                HTTP_X_FORWARDED_FOR=f'203.0.113.{10 + i}',
            )
            self.assertEqual(r.status_code, 401)

        # Even with a brand-new spoofed X-Forwarded-For IP and the REAL password, lockout holds!
        spoofed = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'STAFF',
                'email': 'staff@hardened.test',
                'password': 'SecurePass@123',
            },
            format='json',
            HTTP_X_FORWARDED_FOR='198.51.100.77',
        )
        self.assertEqual(spoofed.status_code, 429)
        self.assertEqual(spoofed.get('Retry-After'), '60')

    def test_refresh_token_atomic_rotation_blocks_replay(self):
        login_res = self.client.post(
            '/api/auth/login/',
            {
                'actor_type': 'STAFF',
                'email': 'staff@hardened.test',
                'password': 'SecurePass@123',
            },
            format='json',
        )
        self.assertEqual(login_res.status_code, 200, login_res.data)
        refresh_1 = login_res.data['refresh']

        rot_1 = self.client.post('/api/auth/refresh/', {'refresh': refresh_1}, format='json')
        self.assertEqual(rot_1.status_code, 200, rot_1.data)
        refresh_2 = rot_1.data['refresh']
        self.assertNotEqual(refresh_1, refresh_2)
        self.assertEqual(rot_1.cookies['pharmacy_refresh_token'].value, refresh_2)

        # Replaying refresh_1 (either via body without cookie or via stale cookie) must fail with 401
        self.client.cookies.clear()
        replay_body_res = self.client.post('/api/auth/refresh/', {'refresh': refresh_1}, format='json')
        self.assertEqual(replay_body_res.status_code, 401)

        self.client.cookies['pharmacy_refresh_token'] = refresh_1
        replay_cookie_res = self.client.post('/api/auth/refresh/', {}, format='json')
        self.assertEqual(replay_cookie_res.status_code, 401)

        # Using newly rotated refresh_2 must succeed
        self.client.cookies.clear()
        rot_2 = self.client.post('/api/auth/refresh/', {'refresh': refresh_2}, format='json')
        self.assertEqual(rot_2.status_code, 200, rot_2.data)
        self.assertNotEqual(rot_2.data['refresh'], refresh_2)

    def test_password_auth_mixin_upgrades_pbkdf2_hash_without_storing_plaintext(self):
        from django.contrib.auth.hashers import make_password

        self.staff.password_hash = make_password('LegacyPass@99', hasher='pbkdf2_sha256')
        self.staff.save(update_fields=['password_hash'])
        self.assertTrue(self.staff.check_password('LegacyPass@99'))
        self.staff.refresh_from_db()
        self.assertIn('$', self.staff.password_hash)
        self.assertNotEqual(self.staff.password_hash, 'LegacyPass@99')
        self.assertTrue(self.staff.check_password('LegacyPass@99'))
        self.assertFalse(self.staff.check_password('WrongPass@99'))


class ProductionSecurityDomainCORSTests(TestCase):
    def setUp(self):
        self.pharma_root_tenant = Tenant.objects.create(
            pharmacy_name='Collision Guard Pharmacy',
            slug_subdomain='pharma',
            owner_name='Collision Guard',
            owner_email='guard@pharma.test',
            owner_phone='+8801700000088',
            account_status=Tenant.AccountStatus.ACTIVE,
        )
        self.dhaka_care = Tenant.objects.create(
            pharmacy_name='Dhaka Care Pharmacy',
            slug_subdomain='dhaka-care',
            owner_name='Tariq Hasan',
            owner_email='owner@dhakacare.test',
            owner_phone='+8801700000089',
            account_status=Tenant.AccountStatus.ACTIVE,
        )

    def test_extract_subdomain_is_root_domain_aware(self):
        from core.domain_utils import extract_subdomain_from_host

        root = 'pharma.techteamlead.com'
        self.assertIsNone(extract_subdomain_from_host('pharma.techteamlead.com', root))
        self.assertIsNone(extract_subdomain_from_host('https://pharma.techteamlead.com:443', root))
        self.assertIsNone(extract_subdomain_from_host('www.pharma.techteamlead.com', root))
        self.assertEqual(
            extract_subdomain_from_host('dhaka-care.pharma.techteamlead.com', root),
            'dhaka-care',
        )
        self.assertEqual(
            extract_subdomain_from_host('dhaka-care.pharma.techteamlead.com:8000', root),
            'dhaka-care',
        )
        self.assertIsNone(extract_subdomain_from_host('api.pharma.techteamlead.com', root))
        self.assertIsNone(extract_subdomain_from_host('a.b.pharma.techteamlead.com', root))
        self.assertEqual(extract_subdomain_from_host('dhaka-care.localhost:3000', root), 'dhaka-care')
        self.assertIsNone(extract_subdomain_from_host('127.0.0.1:8000', root))

    def test_subdomain_middleware_does_not_misread_root_domain_as_tenant(self):
        from django.http import HttpResponse
        from django.test import RequestFactory, override_settings

        from core.middleware import SubdomainTenantMiddleware

        rf = RequestFactory()
        mw = SubdomainTenantMiddleware(lambda req: HttpResponse('ok'))

        with override_settings(PRIMARY_DOMAIN='pharma.techteamlead.com'):
            root_req = rf.get('/api/health/', HTTP_HOST='pharma.techteamlead.com')
            mw(root_req)
            self.assertIsNone(root_req.subdomain_slug)
            self.assertIsNone(root_req.resolved_tenant)

            tenant_req = rf.get('/api/health/', HTTP_HOST='dhaka-care.pharma.techteamlead.com')
            mw(tenant_req)
            self.assertEqual(tenant_req.subdomain_slug, 'dhaka-care')
            self.assertEqual(tenant_req.resolved_tenant, self.dhaka_care)

    def test_cors_middleware_supports_primary_domain_wildcards_and_regex_safely(self):
        from django.http import HttpResponse
        from django.test import RequestFactory, override_settings

        from core.middleware import SimpleCORSMiddleware

        rf = RequestFactory()
        mw = SimpleCORSMiddleware(lambda req: HttpResponse('ok'))

        with override_settings(
            DEBUG=False,
            PRIMARY_DOMAIN='pharma.techteamlead.com',
            CORS_ALLOW_PRIMARY_DOMAIN_SUBDOMAINS=True,
            CORS_ALLOW_LOCALHOST_SUBDOMAINS=False,
            CORS_ALLOWED_ORIGINS=['https://custom.partner.com'],
            CORS_ALLOWED_ORIGIN_REGEXES=[r'^https://[a-z0-9-]+\.preview\.techteamlead\.com$'],
        ):
            for ok_origin in (
                'https://pharma.techteamlead.com',
                'https://www.pharma.techteamlead.com',
                'https://dhaka-care.pharma.techteamlead.com',
                'https://branch-1.preview.techteamlead.com',
                'https://custom.partner.com',
            ):
                res = mw(rf.options('/api/health/', HTTP_ORIGIN=ok_origin))
                self.assertEqual(res.get('Access-Control-Allow-Origin'), ok_origin, ok_origin)
                self.assertEqual(res.get('Access-Control-Allow-Credentials'), 'true', ok_origin)

            for bad_origin in (
                'http://dhaka-care.pharma.techteamlead.com',
                'https://pharma.techteamlead.com.evil.com',
                'https://evil-pharma.techteamlead.com',
                'https://a.b.pharma.techteamlead.com',
                'https://dhaka-care.localhost:3000',
            ):
                res = mw(rf.options('/api/health/', HTTP_ORIGIN=bad_origin))
                self.assertIsNone(res.get('Access-Control-Allow-Origin'), bad_origin)

    def test_seed_dummy_data_blocked_in_production_and_skips_dummy_superadmins(self):
        from django.core.management.base import CommandError
        from django.test import override_settings

        with (
            override_settings(DEBUG=False),
            patch('core.management.commands.seed_dummy_data._is_test_runner', return_value=False),
        ):
            with self.assertRaises(CommandError):
                call_command('seed_dummy_data', stdout=StringIO())

            call_command('seed_dummy_data', allow_in_production=True, stdout=StringIO())
            self.assertEqual(
                SuperAdmin.objects.filter(
                    email__in=['root@saaspharmacy.test', 'billing@saaspharmacy.test']
                ).count(),
                0,
            )








