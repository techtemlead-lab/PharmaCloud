from datetime import timedelta
from decimal import Decimal

from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q

from core.models import PasswordAuthMixin, UUIDModel


class PatientAccount(UUIDModel, PasswordAuthMixin):
    """Global patient portal account usable across multiple pharmacy tenants."""

    phone = models.CharField(max_length=30, unique=True)
    email = models.EmailField(unique=True, null=True, blank=True)
    is_verified = models.BooleanField(default=False)
    dose_schedule_prefs = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'patient_accounts'
        ordering = ['-created_at']

    def __str__(self) -> str:
        return self.email or self.phone


class Patient(UUIDModel):
    """Pharmacy-specific patient profile optionally linked to a global PatientAccount."""

    class Gender(models.TextChoices):
        MALE = 'MALE', 'Male'
        FEMALE = 'FEMALE', 'Female'
        OTHER = 'OTHER', 'Other'

    class BloodGroup(models.TextChoices):
        A_POS = 'A+', 'A+'
        A_NEG = 'A-', 'A-'
        B_POS = 'B+', 'B+'
        B_NEG = 'B-', 'B-'
        AB_POS = 'AB+', 'AB+'
        AB_NEG = 'AB-', 'AB-'
        O_POS = 'O+', 'O+'
        O_NEG = 'O-', 'O-'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='patients',
    )
    patient_account = models.ForeignKey(
        PatientAccount,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='pharmacy_profiles',
    )
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=30)
    gender = models.CharField(max_length=10, choices=Gender.choices, blank=True, default='')
    date_of_birth = models.DateField(null=True, blank=True)
    blood_group = models.CharField(max_length=5, choices=BloodGroup.choices, blank=True, default='')
    address = models.CharField(max_length=500, blank=True, default='')
    registered_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'patients'
        ordering = ['full_name']
        constraints = [
            models.UniqueConstraint(
                fields=['tenant', 'patient_account'],
                condition=Q(patient_account__isnull=False),
                name='uq_patient_tenant_account',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'phone'], name='idx_patient_tenant_phone'),
            models.Index(fields=['tenant', 'full_name'], name='idx_patient_tenant_name'),
        ]

    def __str__(self) -> str:
        return f'{self.full_name} ({self.phone})'


class PatientMedicalProfile(UUIDModel):
    """One-to-one health summary storing allergies, chronic conditions, and current meds."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='patient_medical_profiles',
    )
    patient = models.OneToOneField(
        Patient,
        on_delete=models.CASCADE,
        related_name='medical_profile',
    )
    drug_allergies = models.TextField(blank=True, default='')
    chronic_conditions = models.TextField(blank=True, default='')
    current_medications = models.TextField(blank=True, default='')
    emergency_notes = models.TextField(blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'patient_medical_profiles'

    def __str__(self) -> str:
        return f'Medical Profile: {self.patient.full_name}'


class Prescription(UUIDModel):
    """Uploaded paper or digital prescription awaiting or passing pharmacist verification."""

    class VerificationStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        VERIFIED = 'VERIFIED', 'Verified'
        REJECTED = 'REJECTED', 'Rejected'
        EXPIRED = 'EXPIRED', 'Expired'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='prescriptions',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='prescriptions',
    )
    uploaded_by_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='uploaded_prescriptions',
    )
    doctor_name = models.CharField(max_length=150, blank=True, default='')
    hospital_or_chamber = models.CharField(max_length=200, blank=True, default='')
    prescription_date = models.DateField(null=True, blank=True)
    file_url = models.CharField(max_length=500, blank=True, default='')
    uploaded_file = models.FileField(upload_to='prescriptions/%Y/%m/', null=True, blank=True)
    verification_status = models.CharField(
        max_length=20,
        choices=VerificationStatus.choices,
        default=VerificationStatus.PENDING,
    )
    pharmacist_notes = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'prescriptions'
        ordering = ['-prescription_date']
        indexes = [
            models.Index(fields=['tenant', 'patient'], name='idx_rx_tenant_patient'),
            models.Index(fields=['tenant', 'verification_status'], name='idx_rx_tenant_status'),
        ]

    def __str__(self) -> str:
        return f'Rx for {self.patient.full_name} ({self.verification_status})'


class TelemedicineAppointment(UUIDModel):
    """Scheduled online or in-branch consultation between a patient and a tenant doctor."""

    class ConsultationMode(models.TextChoices):
        VIDEO = 'VIDEO', 'Video'
        AUDIO = 'AUDIO', 'Audio'
        CHAT = 'CHAT', 'Chat'
        IN_PERSON = 'IN_PERSON', 'In Person'

    class BookingStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        SCHEDULED = 'SCHEDULED', 'Scheduled'
        CONFIRMED = 'CONFIRMED', 'Confirmed'
        IN_PROGRESS = 'IN_PROGRESS', 'In Progress'
        COMPLETED = 'COMPLETED', 'Completed'
        CANCELLED = 'CANCELLED', 'Cancelled'
        NO_SHOW = 'NO_SHOW', 'No Show'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='telemedicine_appointments',
    )
    branch = models.ForeignKey(
        'tenants.Branch',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='telemedicine_appointments',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='telemedicine_appointments',
    )
    doctor_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.PROTECT,
        related_name='doctor_appointments',
    )
    scheduled_at = models.DateTimeField()
    duration_minutes = models.PositiveIntegerField(
        default=15,
        validators=[MinValueValidator(5)],
    )
    consultation_mode = models.CharField(
        max_length=20,
        choices=ConsultationMode.choices,
        default=ConsultationMode.VIDEO,
    )
    meeting_room_url = models.CharField(max_length=500, blank=True, default='')
    class PaymentStatus(models.TextChoices):
        UNPAID = 'UNPAID', 'Unpaid'
        PAID = 'PAID', 'Paid'
        REFUNDED = 'REFUNDED', 'Refunded'

    consultation_fee = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=Decimal('0.00'),
        validators=[MinValueValidator(Decimal('0.00'))],
    )
    payment_gateway = models.CharField(max_length=40, blank=True, default='')
    payment_status = models.CharField(
        max_length=20,
        choices=PaymentStatus.choices,
        default=PaymentStatus.UNPAID,
    )
    transaction_ref = models.CharField(max_length=150, blank=True, default='')
    booking_status = models.CharField(
        max_length=20,
        choices=BookingStatus.choices,
        default=BookingStatus.SCHEDULED,
    )
    doctor_note = models.TextField(blank=True, default='')
    patient_note = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'telemedicine_appointments'
        ordering = ['-scheduled_at']
        indexes = [
            models.Index(
                fields=['tenant', 'doctor_user', 'scheduled_at'],
                name='idx_appt_doctor_sched',
            ),
            models.Index(
                fields=['tenant', 'patient', 'scheduled_at'],
                name='idx_appt_patient_sched',
            ),
            models.Index(fields=['tenant', 'booking_status'], name='idx_appt_tenant_status'),
        ]

    def __str__(self) -> str:
        return f'{self.patient.full_name} with {self.doctor_user.full_name} @ {self.scheduled_at}'


class EPrescription(UUIDModel):
    """Structured digital prescription issued by a doctor, fulfillable directly in POS."""

    class FulfillmentStatus(models.TextChoices):
        PENDING = 'PENDING', 'Pending'
        PARTIALLY_FULFILLED = 'PARTIALLY_FULFILLED', 'Partially Fulfilled'
        FULFILLED = 'FULFILLED', 'Fulfilled'
        CANCELLED = 'CANCELLED', 'Cancelled'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='e_prescriptions',
    )
    appointment = models.OneToOneField(
        TelemedicineAppointment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='e_prescription',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='e_prescriptions',
    )
    doctor_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.PROTECT,
        related_name='issued_e_prescriptions',
    )
    chief_complaints = models.TextField(blank=True, default='')
    diagnosis = models.TextField(blank=True, default='')
    general_advice = models.TextField(blank=True, default='')
    next_visit_date = models.DateField(null=True, blank=True)
    reference_code = models.CharField(max_length=40, blank=True, default='')
    patient_age = models.CharField(max_length=40, blank=True, default='')
    patient_weight = models.CharField(max_length=40, blank=True, default='')
    doctor_header_note = models.TextField(blank=True, default='')
    follow_up_note = models.CharField(max_length=200, blank=True, default='')
    notepad_meta = models.JSONField(default=dict, blank=True)
    notepad_meta = models.JSONField(default=dict, blank=True)
    fulfillment_status = models.CharField(
        max_length=25,
        choices=FulfillmentStatus.choices,
        default=FulfillmentStatus.PENDING,
    )
    issued_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'e_prescriptions'
        ordering = ['-issued_at']
        indexes = [
            models.Index(fields=['tenant', 'patient', 'issued_at'], name='idx_erx_patient_issued'),
            models.Index(fields=['tenant', 'fulfillment_status'], name='idx_erx_tenant_status'),
        ]

    def __str__(self) -> str:
        return f'E-Rx for {self.patient.full_name} ({self.fulfillment_status})'


class EPrescriptionItem(UUIDModel):
    """Individual prescribed medication line linked optionally to a catalog Medicine."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='e_prescription_items',
    )
    e_prescription = models.ForeignKey(
        EPrescription,
        on_delete=models.CASCADE,
        related_name='items',
    )
    medicine = models.ForeignKey(
        'pharmacy.Medicine',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='e_prescription_items',
    )
    medicine_name_text = models.CharField(max_length=255)
    dosage_schedule = models.CharField(max_length=100)
    duration_days = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    total_quantity = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    meal_instruction = models.TextField(blank=True, default='')

    class Meta:
        db_table = 'e_prescription_items'

    def __str__(self) -> str:
        return f'{self.medicine_name_text} ({self.dosage_schedule})'


class RefillReminder(UUIDModel):
    """Scheduled chronic-medication refill notification for a pharmacy patient."""

    class Channel(models.TextChoices):
        SMS = 'SMS', 'SMS'
        EMAIL = 'EMAIL', 'Email'
        WHATSAPP = 'WHATSAPP', 'WhatsApp'
        PUSH = 'PUSH', 'Push'

    class ReminderStatus(models.TextChoices):
        SCHEDULED = 'SCHEDULED', 'Scheduled'
        SENT = 'SENT', 'Sent'
        COMPLETED = 'COMPLETED', 'Completed'
        CANCELLED = 'CANCELLED', 'Cancelled'
        FAILED = 'FAILED', 'Failed'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='refill_reminders',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='refill_reminders',
    )
    medicine = models.ForeignKey(
        'pharmacy.Medicine',
        on_delete=models.CASCADE,
        related_name='refill_reminders',
    )
    next_refill_date = models.DateField()
    channel = models.CharField(
        max_length=20,
        choices=Channel.choices,
        default=Channel.SMS,
    )
    reminder_status = models.CharField(
        max_length=20,
        choices=ReminderStatus.choices,
        default=ReminderStatus.SCHEDULED,
    )

    class Meta:
        db_table = 'refill_reminders'
        ordering = ['next_refill_date']
        indexes = [
            models.Index(
                fields=['tenant', 'next_refill_date', 'reminder_status'],
                name='idx_refill_due_status',
            ),
            models.Index(fields=['tenant', 'patient'], name='idx_refill_tenant_patient'),
        ]

    def __str__(self) -> str:
        return f'Refill {self.medicine.brand_name} for {self.patient.full_name} on {self.next_refill_date}'


class EPrescriptionTest(UUIDModel):
    """Diagnostic or lab test prescribed inside a digital E-Prescription."""

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='e_prescription_tests',
    )
    e_prescription = models.ForeignKey(
        EPrescription,
        on_delete=models.CASCADE,
        related_name='tests',
    )
    test_name = models.CharField(max_length=200)
    instructions = models.TextField(blank=True, default='')
    is_completed = models.BooleanField(default=False)
    report_file = models.FileField(upload_to='lab_reports/%Y/%m/', null=True, blank=True)
    report_url = models.CharField(max_length=500, blank=True, default='')
    result_notes = models.TextField(blank=True, default='')
    completed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'e_prescription_tests'

    def __str__(self) -> str:
        return f'{self.test_name} ({self.e_prescription.patient.full_name})'


class MedicationCourse(UUIDModel):
    """Tracks prescribed course days vs. dispensed supply days to drive Day-N refill alerts."""

    class Status(models.TextChoices):
        ACTIVE = 'ACTIVE', 'Active'
        COMPLETED = 'COMPLETED', 'Completed'
        PAUSED = 'PAUSED', 'Paused'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='medication_courses',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='medication_courses',
    )
    e_prescription_item = models.ForeignKey(
        EPrescriptionItem,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='medication_courses',
    )
    medicine = models.ForeignKey(
        'pharmacy.Medicine',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='medication_courses',
    )
    medicine_name = models.CharField(max_length=255)
    dosage_schedule = models.CharField(max_length=100, default='1+0+1')
    prescribed_days = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    dispensed_days = models.PositiveIntegerField(validators=[MinValueValidator(1)])
    start_date = models.DateField()
    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.ACTIVE,
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'medication_courses'
        ordering = ['-created_at']
        constraints = [
            models.CheckConstraint(
                condition=Q(dispensed_days__lte=F('prescribed_days')),
                name='chk_course_dispensed_lte_prescribed',
            ),
        ]
        indexes = [
            models.Index(fields=['tenant', 'status'], name='idx_course_tenant_status'),
            models.Index(fields=['patient', 'status'], name='idx_course_patient_status'),
        ]

    @property
    def remaining_days(self) -> int:
        return max(0, self.prescribed_days - self.dispensed_days)

    @property
    def notify_on_day(self) -> int:
        # e.g., 10 days dispensed -> notify on Day 9 (1 day before supply runs out)
        return max(1, self.dispensed_days - 1)

    @property
    def next_notification_date(self):
        return self.start_date + timedelta(days=max(0, self.dispensed_days - 1))

    def __str__(self) -> str:
        return f'{self.patient.full_name} - {self.medicine_name} ({self.dispensed_days}/{self.prescribed_days}d)'


class MedicationDoseLog(UUIDModel):
    """Patient daily adherence log tracking Taken vs. Missed doses."""

    class DoseSlot(models.TextChoices):
        MORNING = 'MORNING', 'Morning'
        AFTERNOON = 'AFTERNOON', 'Afternoon'
        NIGHT = 'NIGHT', 'Night'
        DAILY = 'DAILY', 'Daily'

    class DoseStatus(models.TextChoices):
        TAKEN = 'TAKEN', 'Taken'
        MISSED = 'MISSED', 'Missed'
        SKIPPED = 'SKIPPED', 'Skipped'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='dose_logs',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='dose_logs',
    )
    course = models.ForeignKey(
        MedicationCourse,
        on_delete=models.CASCADE,
        related_name='dose_logs',
    )
    dose_date = models.DateField()
    dose_slot = models.CharField(
        max_length=20,
        choices=DoseSlot.choices,
        default=DoseSlot.DAILY,
    )
    status = models.CharField(
        max_length=20,
        choices=DoseStatus.choices,
        default=DoseStatus.TAKEN,
    )
    notes = models.CharField(max_length=255, blank=True, default='')
    logged_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'medication_dose_logs'
        ordering = ['-dose_date', 'dose_slot']
        constraints = [
            models.UniqueConstraint(
                fields=['course', 'dose_date', 'dose_slot'],
                name='uq_course_dose_slot',
            ),
        ]

    def __str__(self) -> str:
        return f'{self.course.medicine_name} {self.dose_date} [{self.dose_slot}]: {self.status}'


class SmartNotification(UUIDModel):
    """Automated and actionable patient notifications (course refill alerts, order updates)."""

    class NotificationType(models.TextChoices):
        COURSE_REFILL = 'COURSE_REFILL', 'Course Refill Alert'
        DOSE_REMINDER = 'DOSE_REMINDER', 'Dose Reminder'
        ORDER_UPDATE = 'ORDER_UPDATE', 'Order Update'
        RX_VERIFIED = 'RX_VERIFIED', 'Prescription Verified'
        APPOINTMENT_BOOKED = 'APPOINTMENT_BOOKED', 'Appointment Booked'
        APPOINTMENT_CONFIRMED = 'APPOINTMENT_CONFIRMED', 'Appointment Confirmed'
        ERX_ISSUED = 'ERX_ISSUED', 'E-Prescription Issued'
        CHAT_MESSAGE = 'CHAT_MESSAGE', 'New Chat Message'
        SUBSCRIPTION_PAYMENT = 'SUBSCRIPTION_PAYMENT', 'Subscription Payment'
        PAYMENT_RECEIVED = 'PAYMENT_RECEIVED', 'Payment Received'
        TENANT_REGISTERED = 'TENANT_REGISTERED', 'New Pharmacy Registered'
        SAAS_ALERT = 'SAAS_ALERT', 'SaaS Platform Alert'

    class TargetAudience(models.TextChoices):
        PATIENT = 'PATIENT', 'Patient'
        DOCTOR = 'DOCTOR', 'Doctor'
        STAFF = 'STAFF', 'Staff'
        SUPER_ADMIN = 'SUPER_ADMIN', 'Super Admin'

    class Channel(models.TextChoices):
        IN_APP = 'IN_APP', 'In-App'
        SMS = 'SMS', 'SMS'
        WHATSAPP = 'WHATSAPP', 'WhatsApp'
        EMAIL = 'EMAIL', 'Email'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='smart_notifications',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications',
    )
    recipient_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name='notifications',
    )
    target_audience = models.CharField(
        max_length=15,
        choices=TargetAudience.choices,
        default=TargetAudience.PATIENT,
    )
    course = models.ForeignKey(
        MedicationCourse,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='notifications',
    )
    notification_type = models.CharField(
        max_length=25,
        choices=NotificationType.choices,
        default=NotificationType.COURSE_REFILL,
    )
    title = models.CharField(max_length=200)
    message = models.TextField()
    scheduled_for = models.DateField()
    channel = models.CharField(
        max_length=20,
        choices=Channel.choices,
        default=Channel.IN_APP,
    )
    is_read = models.BooleanField(default=False)
    sent_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'smart_notifications'
        ordering = ['-scheduled_for', '-created_at']
        indexes = [
            models.Index(fields=['tenant', 'scheduled_for'], name='idx_notif_tenant_sched'),
            models.Index(fields=['patient', 'is_read'], name='idx_notif_patient_read'),
            models.Index(fields=['target_audience', 'is_read'], name='idx_notif_audience_read'),
        ]

    def __str__(self) -> str:
        target = (
            self.patient.full_name
            if self.patient_id
            else (self.tenant.pharmacy_name if self.tenant_id else self.target_audience)
        )
        return f'{self.title} -> {target}'


class ChatMessage(UUIDModel):
    """Real-time consultation and pharmacy care chat message between patient and doctor/staff."""

    class SenderType(models.TextChoices):
        PATIENT = 'PATIENT', 'Patient'
        DOCTOR = 'DOCTOR', 'Doctor'
        STAFF = 'STAFF', 'Pharmacy Staff'

    tenant = models.ForeignKey(
        'tenants.Tenant',
        on_delete=models.CASCADE,
        related_name='chat_messages',
    )
    patient = models.ForeignKey(
        Patient,
        on_delete=models.CASCADE,
        related_name='chat_messages',
    )
    doctor_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.CASCADE,
        related_name='doctor_chat_messages',
    )
    appointment = models.ForeignKey(
        TelemedicineAppointment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='chat_messages',
    )
    sender_type = models.CharField(
        max_length=15,
        choices=SenderType.choices,
        default=SenderType.PATIENT,
    )
    sender_user = models.ForeignKey(
        'tenants.User',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sent_chat_messages',
    )
    sender_patient_account = models.ForeignKey(
        PatientAccount,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='sent_chat_messages',
    )
    sender_name = models.CharField(max_length=150)
    body = models.TextField()
    is_read = models.BooleanField(default=False)
    read_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'chat_messages'
        ordering = ['created_at']
        indexes = [
            models.Index(
                fields=['tenant', 'patient', 'doctor_user', 'created_at'],
                name='idx_chat_room_created',
            ),
            models.Index(fields=['doctor_user', 'is_read'], name='idx_chat_doc_read'),
        ]

    def __str__(self) -> str:
        return f'{self.sender_name} ({self.sender_type}): {self.body[:40]}'
