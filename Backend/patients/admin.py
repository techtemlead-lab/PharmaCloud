from django.contrib import admin

from .models import (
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


@admin.register(PatientAccount)
class PatientAccountAdmin(admin.ModelAdmin):
    list_display = ('phone', 'email', 'is_verified', 'created_at')
    search_fields = ('phone', 'email')
    list_filter = ('is_verified',)


@admin.register(Patient)
class PatientAdmin(admin.ModelAdmin):
    list_display = ('full_name', 'phone', 'tenant', 'gender', 'blood_group', 'registered_at')
    search_fields = ('full_name', 'phone', 'tenant__pharmacy_name')
    list_filter = ('gender', 'blood_group')


@admin.register(PatientMedicalProfile)
class PatientMedicalProfileAdmin(admin.ModelAdmin):
    list_display = ('patient', 'tenant', 'updated_at')
    search_fields = ('patient__full_name', 'drug_allergies', 'chronic_conditions')


@admin.register(Prescription)
class PrescriptionAdmin(admin.ModelAdmin):
    list_display = ('patient', 'doctor_name', 'prescription_date', 'verification_status', 'tenant')
    search_fields = ('patient__full_name', 'doctor_name', 'hospital_or_chamber')
    list_filter = ('verification_status',)


@admin.register(TelemedicineAppointment)
class TelemedicineAppointmentAdmin(admin.ModelAdmin):
    list_display = (
        'patient',
        'doctor_user',
        'scheduled_at',
        'consultation_mode',
        'booking_status',
        'tenant',
    )
    search_fields = ('patient__full_name', 'doctor_user__full_name')
    list_filter = ('consultation_mode', 'booking_status')


@admin.register(EPrescription)
class EPrescriptionAdmin(admin.ModelAdmin):
    list_display = ('patient', 'doctor_user', 'fulfillment_status', 'issued_at', 'tenant')
    search_fields = ('patient__full_name', 'doctor_user__full_name', 'diagnosis')
    list_filter = ('fulfillment_status',)


@admin.register(EPrescriptionItem)
class EPrescriptionItemAdmin(admin.ModelAdmin):
    list_display = ('e_prescription', 'medicine_name_text', 'dosage_schedule', 'duration_days', 'total_quantity')
    search_fields = ('medicine_name_text', 'e_prescription__patient__full_name')


@admin.register(RefillReminder)
class RefillReminderAdmin(admin.ModelAdmin):
    list_display = ('patient', 'medicine', 'next_refill_date', 'channel', 'reminder_status', 'tenant')
    search_fields = ('patient__full_name', 'medicine__brand_name')
    list_filter = ('channel', 'reminder_status')


@admin.register(EPrescriptionTest)
class EPrescriptionTestAdmin(admin.ModelAdmin):
    list_display = ('test_name', 'e_prescription', 'is_completed', 'tenant')
    search_fields = ('test_name', 'e_prescription__patient__full_name')


@admin.register(MedicationCourse)
class MedicationCourseAdmin(admin.ModelAdmin):
    list_display = (
        'patient',
        'medicine_name',
        'prescribed_days',
        'dispensed_days',
        'start_date',
        'status',
        'tenant',
    )
    search_fields = ('patient__full_name', 'medicine_name')
    list_filter = ('status',)


@admin.register(MedicationDoseLog)
class MedicationDoseLogAdmin(admin.ModelAdmin):
    list_display = ('course', 'patient', 'dose_date', 'dose_slot', 'status')
    list_filter = ('status', 'dose_slot')


@admin.register(SmartNotification)
class SmartNotificationAdmin(admin.ModelAdmin):
    list_display = ('title', 'patient', 'notification_type', 'scheduled_for', 'channel', 'is_read')
    list_filter = ('notification_type', 'channel', 'is_read')
