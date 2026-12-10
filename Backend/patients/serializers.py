from datetime import date
import os
import uuid

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from core.sanitizers import sanitize_plain_text
from core.serializers import PasswordWriteMixin, TenantConsistencyMixin
from pharmacy.models import Medicine

ALLOWED_UPLOAD_EXTENSIONS = {'.jpg', '.jpeg', '.png', '.webp', '.pdf'}
MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB


def _validate_clinical_upload(file_obj):
    if file_obj is None:
        return file_obj
    ext = os.path.splitext(getattr(file_obj, 'name', '') or '')[1].lower()
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise serializers.ValidationError(
            'Unsupported file format. Please upload JPG, PNG, WEBP, or PDF.'
        )
    size = getattr(file_obj, 'size', 0) or 0
    if size > MAX_UPLOAD_BYTES:
        raise serializers.ValidationError('File exceeds maximum 10 MB limit.')
    return file_obj

from .dose_engine import resolve_dose_schedule_prefs
from .models import (
    ChatMessage,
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


class PatientAccountSerializer(PasswordWriteMixin, serializers.ModelSerializer):
    """Serializer for global patient portal accounts with write-only password hashing."""

    password = serializers.CharField(write_only=True, min_length=8, required=False)
    dose_schedule_prefs = serializers.SerializerMethodField(read_only=True)

    class Meta:
        model = PatientAccount
        fields = [
            'id',
            'phone',
            'email',
            'password',
            'is_verified',
            'dose_schedule_prefs',
            'created_at',
        ]
        read_only_fields = ['id', 'dose_schedule_prefs', 'created_at']

    def get_dose_schedule_prefs(self, obj) -> dict:
        return resolve_dose_schedule_prefs(getattr(obj, 'dose_schedule_prefs', None))

    def validate_email(self, value):
        if value is not None and value.strip() == '':
            return None
        return value


class PatientMedicalProfileSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Standalone serializer for patient medical profiles."""

    tenant_scoped_fields = ('patient',)

    class Meta:
        model = PatientMedicalProfile
        fields = [
            'id',
            'tenant',
            'patient',
            'drug_allergies',
            'chronic_conditions',
            'current_medications',
            'emergency_notes',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']


class PatientMedicalProfileNestedSerializer(serializers.ModelSerializer):
    """Nested medical profile serializer embedded inside PatientSerializer."""

    class Meta:
        model = PatientMedicalProfile
        fields = [
            'id',
            'drug_allergies',
            'chronic_conditions',
            'current_medications',
            'emergency_notes',
            'updated_at',
        ]
        read_only_fields = ['id', 'updated_at']


class PatientSerializer(serializers.ModelSerializer):
    """Serializer for tenant patients supporting atomic nested medical_profile read/write."""

    medical_profile = PatientMedicalProfileNestedSerializer(required=False, allow_null=True)

    class Meta:
        model = Patient
        fields = [
            'id',
            'tenant',
            'patient_account',
            'full_name',
            'phone',
            'gender',
            'date_of_birth',
            'blood_group',
            'address',
            'registered_at',
            'medical_profile',
        ]
        read_only_fields = ['id', 'registered_at']

    def validate_full_name(self, value):
        cleaned = sanitize_plain_text(value)
        if not cleaned:
            raise serializers.ValidationError('Patient name cannot be blank.')
        return cleaned

    def validate_address(self, value):
        return sanitize_plain_text(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        patient_account = (
            attrs.get('patient_account')
            if 'patient_account' in attrs
            else getattr(self.instance, 'patient_account', None)
        )
        if tenant is not None and patient_account is not None:
            qs = Patient.objects.filter(tenant=tenant, patient_account=patient_account)
            if self.instance is not None:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError(
                    {'patient_account': 'This patient account is already linked to a patient in this tenant.'}
                )
        return attrs

    def create(self, validated_data):
        profile_data = validated_data.pop('medical_profile', None)
        with transaction.atomic():
            patient = super().create(validated_data)
            if profile_data is not None:
                PatientMedicalProfile.objects.create(
                    tenant=patient.tenant,
                    patient=patient,
                    **profile_data,
                )
        return patient

    def update(self, instance, validated_data):
        profile_data = validated_data.pop('medical_profile', None)
        with transaction.atomic():
            patient = super().update(instance, validated_data)
            if profile_data is not None:
                PatientMedicalProfile.objects.update_or_create(
                    patient=patient,
                    defaults={'tenant': patient.tenant, **profile_data},
                )
        return patient


class PrescriptionSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for uploaded paper/digital prescriptions awaiting pharmacist verification."""

    tenant_scoped_fields = ('patient', 'uploaded_by_user')
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    uploaded_by_name = serializers.CharField(
        source='uploaded_by_user.full_name', read_only=True, default=None
    )
    uploaded_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    file_url = serializers.CharField(max_length=500, required=False, allow_blank=True)

    class Meta:
        model = Prescription
        fields = [
            'id',
            'tenant',
            'patient',
            'patient_name',
            'uploaded_by_user',
            'uploaded_by_name',
            'doctor_name',
            'hospital_or_chamber',
            'prescription_date',
            'file_url',
            'uploaded_file',
            'verification_status',
            'pharmacist_notes',
        ]
        read_only_fields = ['id', 'patient_name', 'uploaded_by_name']

    def validate_uploaded_file(self, value):
        return _validate_clinical_upload(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        if self.instance is None:
            has_file = bool(attrs.get('uploaded_file'))
            has_url = bool((attrs.get('file_url') or '').strip())
            if not has_file and not has_url:
                raise serializers.ValidationError(
                    {'file_url': 'Upload a prescription image/PDF or provide a file URL.'}
                )
        return attrs

    def create(self, validated_data):
        rx = super().create(validated_data)
        if rx.uploaded_file and not rx.file_url:
            rx.file_url = rx.uploaded_file.url
            rx.save(update_fields=['file_url'])
        return rx

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.uploaded_file and not data.get('file_url'):
            data['file_url'] = instance.uploaded_file.url
        return data


class TelemedicineAppointmentSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for telemedicine consultations enforcing tenant consistency."""

    tenant_scoped_fields = ('branch', 'patient', 'doctor_user')
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    doctor_name = serializers.CharField(source='doctor_user.full_name', read_only=True)
    doctor_specialty = serializers.CharField(source='doctor_user.specialty', read_only=True, default='')
    branch_name = serializers.CharField(source='branch.branch_name', read_only=True, default=None)

    class Meta:
        model = TelemedicineAppointment
        fields = [
            'id',
            'tenant',
            'branch',
            'branch_name',
            'patient',
            'patient_name',
            'doctor_user',
            'doctor_name',
            'doctor_specialty',
            'scheduled_at',
            'duration_minutes',
            'consultation_mode',
            'meeting_room_url',
            'consultation_fee',
            'payment_gateway',
            'payment_status',
            'transaction_ref',
            'booking_status',
            'doctor_note',
            'patient_note',
        ]
        read_only_fields = ['id', 'branch_name', 'patient_name', 'doctor_name', 'doctor_specialty']


def _resolve_medicine_name(medicine: Medicine | None, medicine_name_text: str) -> str:
    cleaned = (medicine_name_text or '').strip()
    if cleaned:
        return cleaned
    if medicine is not None:
        return f'{medicine.brand_name} {medicine.strength}'.strip()
    raise serializers.ValidationError(
        {'medicine_name_text': 'Provide either medicine_name_text or a valid catalog medicine.'}
    )


class EPrescriptionItemSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Standalone serializer for e-prescription line items."""

    tenant_scoped_fields = ('e_prescription', 'medicine')
    medicine_name_text = serializers.CharField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = EPrescriptionItem
        fields = [
            'id',
            'tenant',
            'e_prescription',
            'medicine',
            'medicine_name_text',
            'dosage_schedule',
            'duration_days',
            'total_quantity',
            'meal_instruction',
        ]
        read_only_fields = ['id']

    def validate(self, attrs):
        attrs = super().validate(attrs)
        medicine = (
            attrs.get('medicine')
            if 'medicine' in attrs
            else getattr(self.instance, 'medicine', None)
        )
        name_text = (
            attrs.get('medicine_name_text')
            if 'medicine_name_text' in attrs
            else getattr(self.instance, 'medicine_name_text', '')
        )
        attrs['medicine_name_text'] = _resolve_medicine_name(medicine, name_text)
        return attrs


class EPrescriptionItemNestedWriteSerializer(serializers.ModelSerializer):
    """Nested write serializer for items embedded inside EPrescriptionSerializer."""

    medicine_name_text = serializers.CharField(max_length=255, required=False, allow_blank=True)

    class Meta:
        model = EPrescriptionItem
        fields = [
            'id',
            'medicine',
            'medicine_name_text',
            'dosage_schedule',
            'duration_days',
            'total_quantity',
            'meal_instruction',
        ]
        read_only_fields = ['id']

    def validate(self, attrs):
        attrs = super().validate(attrs)
        medicine = attrs.get('medicine')
        name_text = attrs.get('medicine_name_text', '')
        attrs['medicine_name_text'] = _resolve_medicine_name(medicine, name_text)
        return attrs


class EPrescriptionTestNestedSerializer(serializers.ModelSerializer):
    """Nested serializer for diagnostic/lab tests inside EPrescriptionSerializer."""

    class Meta:
        model = EPrescriptionTest
        fields = [
            'id',
            'test_name',
            'instructions',
            'is_completed',
            'report_url',
            'result_notes',
            'completed_at',
        ]
        read_only_fields = ['id', 'completed_at']


class EPrescriptionTestUpdateSerializer(serializers.ModelSerializer):
    """Serializer for uploading lab test reports (PDF/image) and marking diagnostic orders completed."""

    report_file = serializers.FileField(write_only=True, required=False, allow_null=True)
    report_url = serializers.CharField(max_length=500, required=False, allow_blank=True)

    class Meta:
        model = EPrescriptionTest
        fields = [
            'id',
            'test_name',
            'instructions',
            'is_completed',
            'report_file',
            'report_url',
            'result_notes',
            'completed_at',
        ]
        read_only_fields = ['id', 'test_name', 'instructions', 'completed_at']

    def validate_report_file(self, value):
        return _validate_clinical_upload(value)

    def update(self, instance, validated_data):
        report_file = validated_data.pop('report_file', None)
        for attr, val in validated_data.items():
            setattr(instance, attr, val)
        if report_file is not None:
            instance.report_file = report_file
            instance.save()
            instance.report_url = instance.report_file.url
            if 'is_completed' not in validated_data:
                instance.is_completed = True
        if instance.is_completed and instance.completed_at is None:
            instance.completed_at = timezone.now()
        elif not instance.is_completed:
            instance.completed_at = None
        instance.save()
        return instance

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if instance.report_file and not data.get('report_url'):
            data['report_url'] = instance.report_file.url
        return data


class EPrescriptionSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for digital e-prescriptions with atomic nested medication items and lab tests."""

    tenant_scoped_fields = ('appointment', 'patient', 'doctor_user')
    items = EPrescriptionItemNestedWriteSerializer(many=True, required=False)
    tests = EPrescriptionTestNestedSerializer(many=True, required=False)
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    patient_gender = serializers.CharField(source='patient.gender', read_only=True)
    patient_dob = serializers.DateField(source='patient.date_of_birth', read_only=True)
    doctor_name = serializers.CharField(source='doctor_user.full_name', read_only=True)
    doctor_qualification = serializers.CharField(
        source='doctor_user.qualification', read_only=True
    )
    doctor_specialty = serializers.CharField(source='doctor_user.specialty', read_only=True)
    pharmacy_name = serializers.CharField(source='tenant.pharmacy_name', read_only=True)

    class Meta:
        model = EPrescription
        fields = [
            'id',
            'tenant',
            'pharmacy_name',
            'appointment',
            'patient',
            'patient_name',
            'patient_gender',
            'patient_dob',
            'patient_age',
            'patient_weight',
            'doctor_user',
            'doctor_name',
            'doctor_qualification',
            'doctor_specialty',
            'doctor_header_note',
            'reference_code',
            'chief_complaints',
            'diagnosis',
            'general_advice',
            'follow_up_note',
            'next_visit_date',
            'notepad_meta',
            'fulfillment_status',
            'issued_at',
            'items',
            'tests',
        ]
        read_only_fields = [
            'id',
            'pharmacy_name',
            'patient_name',
            'patient_gender',
            'patient_dob',
            'doctor_name',
            'doctor_qualification',
            'doctor_specialty',
            'issued_at',
        ]

    def validate_full_name(self, value):
        cleaned = sanitize_plain_text(value)
        if not cleaned:
            raise serializers.ValidationError('Patient name cannot be blank.')
        return cleaned

    def validate_address(self, value):
        return sanitize_plain_text(value)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        tenant = attrs.get('tenant') if 'tenant' in attrs else getattr(self.instance, 'tenant', None)
        patient = attrs.get('patient') if 'patient' in attrs else getattr(self.instance, 'patient', None)
        appointment = (
            attrs.get('appointment')
            if 'appointment' in attrs
            else getattr(self.instance, 'appointment', None)
        )

        if patient is not None and appointment is not None and appointment.patient_id != patient.id:
            raise serializers.ValidationError(
                {'appointment': 'Selected appointment does not belong to this patient.'}
            )

        items = attrs.get('items')
        if tenant is not None and items is not None:
            for item in items:
                medicine = item.get('medicine')
                if medicine is not None and medicine.tenant_id != tenant.id:
                    raise serializers.ValidationError(
                        {'items': f'Medicine "{medicine.brand_name}" does not belong to this tenant.'}
                    )

        return attrs

    def create(self, validated_data):
        items_data = validated_data.pop('items', None)
        tests_data = validated_data.pop('tests', None)
        if not validated_data.get('reference_code'):
            validated_data['reference_code'] = uuid.uuid4().hex[:10].upper()
        with transaction.atomic():
            e_rx = super().create(validated_data)
            if items_data:
                created_items = EPrescriptionItem.objects.bulk_create(
                    [
                        EPrescriptionItem(
                            tenant=e_rx.tenant,
                            e_prescription=e_rx,
                            **item_data,
                        )
                        for item_data in items_data
                    ]
                )
                today = timezone.localdate()
                courses_to_create = []
                for item in created_items:
                    prescribed = max(int(item.duration_days or 1), 1)
                    dispensed = min(10, prescribed) if prescribed > 10 else prescribed
                    courses_to_create.append(
                        MedicationCourse(
                            tenant=e_rx.tenant,
                            patient=e_rx.patient,
                            e_prescription_item=item,
                            medicine=item.medicine,
                            medicine_name=item.medicine_name_text
                            or (item.medicine.name if item.medicine else 'Prescribed Medicine'),
                            dosage_schedule=item.dosage_schedule or '1+0+1',
                            prescribed_days=prescribed,
                            dispensed_days=dispensed,
                            start_date=today,
                            status=MedicationCourse.Status.ACTIVE,
                        )
                    )
                if courses_to_create:
                    MedicationCourse.objects.bulk_create(courses_to_create)
            if tests_data:
                EPrescriptionTest.objects.bulk_create(
                    [
                        EPrescriptionTest(
                            tenant=e_rx.tenant,
                            e_prescription=e_rx,
                            **test_data,
                        )
                        for test_data in tests_data
                    ]
                )
        return e_rx

    def update(self, instance, validated_data):
        items_data = validated_data.pop('items', None)
        tests_data = validated_data.pop('tests', None)
        with transaction.atomic():
            e_rx = super().update(instance, validated_data)
            if items_data is not None:
                EPrescriptionItem.objects.filter(e_prescription=e_rx).delete()
                EPrescriptionItem.objects.bulk_create(
                    [
                        EPrescriptionItem(
                            tenant=e_rx.tenant,
                            e_prescription=e_rx,
                            **item_data,
                        )
                        for item_data in items_data
                    ]
                )
            if tests_data is not None:
                EPrescriptionTest.objects.filter(e_prescription=e_rx).delete()
                EPrescriptionTest.objects.bulk_create(
                    [
                        EPrescriptionTest(
                            tenant=e_rx.tenant,
                            e_prescription=e_rx,
                            **test_data,
                        )
                        for test_data in tests_data
                    ]
                )
        return e_rx


class RefillReminderSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for chronic-medication refill reminders."""

    tenant_scoped_fields = ('patient', 'medicine')
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    medicine_name = serializers.CharField(source='medicine.brand_name', read_only=True)

    class Meta:
        model = RefillReminder
        fields = [
            'id',
            'tenant',
            'patient',
            'patient_name',
            'medicine',
            'medicine_name',
            'next_refill_date',
            'channel',
            'reminder_status',
        ]
        read_only_fields = ['id', 'patient_name', 'medicine_name']


class MedicationDoseLogSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for daily patient medication dose tracking (Taken vs Missed)."""

    tenant_scoped_fields = ('patient', 'course')

    class Meta:
        model = MedicationDoseLog
        fields = [
            'id',
            'tenant',
            'patient',
            'course',
            'dose_date',
            'dose_slot',
            'status',
            'notes',
            'logged_at',
        ]
        read_only_fields = ['id', 'logged_at']
        validators = []


class MedicationCourseSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for prescribed vs. dispensed medication courses with smart refill metadata."""

    tenant_scoped_fields = ('patient', 'medicine')
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    medicine_name = serializers.CharField(max_length=255, required=False, allow_blank=True)
    remaining_days = serializers.IntegerField(read_only=True)
    notify_on_day = serializers.IntegerField(read_only=True)
    next_notification_date = serializers.DateField(read_only=True)
    meal_instruction = serializers.SerializerMethodField(read_only=True)
    taken_count = serializers.SerializerMethodField(read_only=True)
    missed_count = serializers.SerializerMethodField(read_only=True)
    adherence_pct = serializers.SerializerMethodField(read_only=True)
    dose_logs = MedicationDoseLogSerializer(many=True, read_only=True)

    class Meta:
        model = MedicationCourse
        fields = [
            'id',
            'tenant',
            'patient',
            'patient_name',
            'e_prescription_item',
            'medicine',
            'medicine_name',
            'dosage_schedule',
            'meal_instruction',
            'prescribed_days',
            'dispensed_days',
            'remaining_days',
            'notify_on_day',
            'next_notification_date',
            'start_date',
            'status',
            'taken_count',
            'missed_count',
            'adherence_pct',
            'dose_logs',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'patient_name',
            'remaining_days',
            'notify_on_day',
            'next_notification_date',
            'meal_instruction',
            'taken_count',
            'missed_count',
            'adherence_pct',
            'dose_logs',
            'created_at',
        ]

    def get_meal_instruction(self, obj) -> str:
        if obj.e_prescription_item_id and obj.e_prescription_item:
            return obj.e_prescription_item.meal_instruction or ''
        return ''

    def get_taken_count(self, obj) -> int:
        return obj.dose_logs.filter(status=MedicationDoseLog.DoseStatus.TAKEN).count()

    def get_missed_count(self, obj) -> int:
        return obj.dose_logs.filter(status=MedicationDoseLog.DoseStatus.MISSED).count()

    def get_adherence_pct(self, obj):
        taken = self.get_taken_count(obj)
        missed = self.get_missed_count(obj)
        total = taken + missed
        if total <= 0:
            return None
        return round((taken / total) * 100)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        medicine = (
            attrs.get('medicine')
            if 'medicine' in attrs
            else getattr(self.instance, 'medicine', None)
        )
        med_name = (
            attrs.get('medicine_name')
            if 'medicine_name' in attrs
            else getattr(self.instance, 'medicine_name', '')
        )
        attrs['medicine_name'] = _resolve_medicine_name(medicine, med_name)

        prescribed = (
            attrs.get('prescribed_days')
            if 'prescribed_days' in attrs
            else getattr(self.instance, 'prescribed_days', None)
        )
        dispensed = (
            attrs.get('dispensed_days')
            if 'dispensed_days' in attrs
            else getattr(self.instance, 'dispensed_days', None)
        )
        if prescribed is not None and dispensed is not None and dispensed > prescribed:
            raise serializers.ValidationError(
                {'dispensed_days': 'Dispensed days cannot exceed prescribed course days.'}
            )
        return attrs


class SmartNotificationSerializer(TenantConsistencyMixin, serializers.ModelSerializer):
    """Serializer for smart patient refill, payment, and SaaS notifications."""

    tenant_scoped_fields = ('patient', 'course')
    patient_name = serializers.SerializerMethodField()
    tenant_name = serializers.SerializerMethodField()

    class Meta:
        model = SmartNotification
        fields = [
            'id',
            'tenant',
            'tenant_name',
            'patient',
            'patient_name',
            'recipient_user',
            'target_audience',
            'course',
            'notification_type',
            'title',
            'message',
            'scheduled_for',
            'channel',
            'is_read',
            'sent_at',
            'created_at',
        ]
        read_only_fields = ['id', 'tenant_name', 'patient_name', 'created_at']

    def get_patient_name(self, obj) -> str:
        return obj.patient.full_name if obj.patient_id else ''

    def get_tenant_name(self, obj) -> str:
        return obj.tenant.pharmacy_name if obj.tenant_id else 'Platform'


class ChatMessageSerializer(serializers.ModelSerializer):
    """Serializer for real-time consultation & pharmacy chat messages."""

    room_id = serializers.SerializerMethodField()
    patient_name = serializers.CharField(source='patient.full_name', read_only=True)
    doctor_name = serializers.CharField(source='doctor_user.full_name', read_only=True)

    class Meta:
        model = ChatMessage
        fields = [
            'id',
            'room_id',
            'tenant',
            'patient',
            'patient_name',
            'doctor_user',
            'doctor_name',
            'appointment',
            'sender_type',
            'sender_user',
            'sender_patient_account',
            'sender_name',
            'body',
            'is_read',
            'read_at',
            'created_at',
        ]
        read_only_fields = [
            'id',
            'room_id',
            'patient_name',
            'doctor_name',
            'sender_type',
            'sender_user',
            'sender_patient_account',
            'sender_name',
            'is_read',
            'read_at',
            'created_at',
        ]

    def get_room_id(self, obj) -> str:
        return f'{obj.patient_id}_{obj.doctor_user_id}'
