import uuid
from datetime import date, datetime, time, timedelta

from django.db.models import Q
from django.utils import timezone
from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from core.permissions import (
    HasActivePlanFeature,
    HasRBACPermission,
    IsAuthenticatedActor,
    IsPatientAccount,
    IsTenantStaff,
)
from core.realtime import push_chat_message_to_ws, push_chat_read_receipt
from core.views import TenantScopedAPIView, parse_uuid
from pharmacy.models import SalesOrder, StockBatch
from pharmacy.serializers import SalesOrderSerializer, StockBatchSerializer
from subscriptions.gateways import is_gateway_configured
from subscriptions.models import PaymentGatewayConfig, PlanFeature, TenantSubscription
from subscriptions.serializers import PublicPaymentGatewaySerializer
from tenants.models import AuditLog, Tenant, User
from tenants.serializers import UserSummarySerializer

from .dose_engine import evaluate_patient_dose_schedule, resolve_dose_schedule_prefs
from .models import (
    ChatMessage,
    EPrescription,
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
from .notifications import evaluate_course_notifications
from .serializers import (
    ChatMessageSerializer,
    EPrescriptionSerializer,
    EPrescriptionTestUpdateSerializer,
    MedicationCourseSerializer,
    MedicationDoseLogSerializer,
    PatientAccountSerializer,
    PatientMedicalProfileSerializer,
    PatientSerializer,
    PrescriptionSerializer,
    RefillReminderSerializer,
    SmartNotificationSerializer,
    TelemedicineAppointmentSerializer,
)


from .tasks import (
    dispatch_due_refill_reminders,
    run_course_refill_scheduler,
    send_scheduled_dose_reminders,
    send_upcoming_appointment_reminders,
)


class PatientAccountListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff]

    def get(self, request):
        return self.paginate_and_respond(
            PatientAccount.objects.all(), PatientAccountSerializer, request
        )

    def post(self, request):
        serializer = PatientAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PatientListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}

    def get(self, request):
        qs = self.filter_by_tenant(Patient.objects.select_related('medical_profile'), request)
        q = (request.GET.get('q') or '').strip()
        if q:
            qs = qs.filter(Q(full_name__icontains=q) | Q(phone__icontains=q))
        return self.paginate_and_respond(qs, PatientSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = PatientSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        patient = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Patient',
            entity_id=patient.id,
            change_details={'full_name': patient.full_name},
            tenant_id=patient.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PatientDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'patients.manage',
        'PUT': 'patients.manage',
        'DELETE': 'patients.manage',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(Patient, pk, request, select_related=('medical_profile',))
        return Response(PatientSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Patient, pk, request)
        serializer = PatientSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Patient, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class PatientMedicalProfileDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'PATCH': 'patients.manage', 'PUT': 'patients.manage'}

    def get(self, request, pk):
        obj = self.get_tenant_object(PatientMedicalProfile, pk, request)
        return Response(PatientMedicalProfileSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(PatientMedicalProfile, pk, request)
        serializer = PatientMedicalProfileSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class PrescriptionListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request):
        qs = self.filter_by_tenant(
            Prescription.objects.select_related('patient', 'uploaded_by_user'), request
        )
        return self.paginate_and_respond(qs, PrescriptionSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if self.get_actor_type(request) == 'STAFF' and not data.get('uploaded_by_user'):
            data['uploaded_by_user'] = str(request.user.id)
        uploaded_file = request.FILES.get('uploaded_file') or request.FILES.get('file')
        if uploaded_file and 'uploaded_file' not in data:
            data['uploaded_file'] = uploaded_file
        serializer = PrescriptionSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        rx = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'Prescription',
            entity_id=rx.id,
            tenant_id=rx.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class PrescriptionDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {
        'PATCH': 'prescriptions.verify',
        'PUT': 'prescriptions.verify',
        'DELETE': 'prescriptions.verify',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            Prescription, pk, request, select_related=('patient', 'uploaded_by_user')
        )
        return Response(PrescriptionSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(Prescription, pk, request)
        serializer = PrescriptionSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        rx = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.VERIFY,
            'Prescription',
            entity_id=rx.id,
            change_details={'verification_status': rx.verification_status},
            tenant_id=rx.tenant_id,
        )
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(Prescription, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class TelemedicineAppointmentListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'telemedicine'
    permission_map = {'POST': 'telemedicine.consult'}

    def get(self, request):
        qs = self.filter_by_tenant(
            TelemedicineAppointment.objects.select_related('patient', 'doctor_user', 'branch'),
            request,
        )
        return self.paginate_and_respond(qs, TelemedicineAppointmentSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = TelemedicineAppointmentSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        appt = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'TelemedicineAppointment',
            entity_id=appt.id,
            tenant_id=appt.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class TelemedicineAppointmentDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'telemedicine'
    permission_map = {
        'PATCH': 'telemedicine.consult',
        'PUT': 'telemedicine.consult',
        'DELETE': 'telemedicine.consult',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            TelemedicineAppointment,
            pk,
            request,
            select_related=('patient', 'doctor_user', 'branch'),
        )
        return Response(TelemedicineAppointmentSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(TelemedicineAppointment, pk, request)
        prev_status = obj.booking_status
        prev_scheduled_at = obj.scheduled_at
        prev_meet_url = obj.meeting_room_url
        prev_note = obj.doctor_note

        serializer = TelemedicineAppointmentSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        appt = serializer.save()

        if appt.booking_status == TelemedicineAppointment.BookingStatus.CONFIRMED and (
            prev_status != TelemedicineAppointment.BookingStatus.CONFIRMED
            or appt.scheduled_at != prev_scheduled_at
            or appt.meeting_room_url != prev_meet_url
            or appt.doctor_note != prev_note
        ):
            sched_local = timezone.localtime(appt.scheduled_at).strftime('%d %b %Y, %I:%M %p')
            msg_parts = [
                f'{appt.doctor_user.full_name} confirmed your consultation for {sched_local}.',
            ]
            if appt.meeting_room_url:
                msg_parts.append(f'Google Meet: {appt.meeting_room_url}')
            if appt.doctor_note:
                msg_parts.append(f'Doctor Note: {appt.doctor_note}')

            SmartNotification.objects.create(
                tenant=appt.tenant,
                patient=appt.patient,
                target_audience=SmartNotification.TargetAudience.PATIENT,
                notification_type=SmartNotification.NotificationType.APPOINTMENT_CONFIRMED,
                title=f'Appointment Confirmed by {appt.doctor_user.full_name}',
                message=' | '.join(msg_parts),
                scheduled_for=timezone.localdate(),
                channel=SmartNotification.Channel.IN_APP,
                sent_at=timezone.now(),
            )
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(TelemedicineAppointment, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class EPrescriptionListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'telemedicine'
    permission_map = {'POST': 'telemedicine.consult'}

    def get(self, request):
        qs = self.filter_by_tenant(
            EPrescription.objects.select_related('tenant', 'patient', 'doctor_user').prefetch_related(
                'items__medicine', 'tests'
            ),
            request,
        )
        return self.paginate_and_respond(qs, EPrescriptionSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        if self.get_actor_type(request) == 'STAFF' and not data.get('doctor_user'):
            data['doctor_user'] = str(request.user.id)
        serializer = EPrescriptionSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        erx = serializer.save()
        item_count = erx.items.count()
        SmartNotification.objects.create(
            tenant=erx.tenant,
            patient=erx.patient,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            notification_type=SmartNotification.NotificationType.ERX_ISSUED,
            title=f'New E-Prescription from {erx.doctor_user.full_name}',
            message=(
                f'Diagnosis: {erx.diagnosis}. {item_count} prescribed medicine(s) '
                f'synced to your dashboard for dose tracking and online ordering.'
            ),
            scheduled_for=timezone.localdate(),
            channel=SmartNotification.Channel.IN_APP,
            sent_at=timezone.now(),
        )
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'EPrescription',
            entity_id=erx.id,
            change_details={'diagnosis': erx.diagnosis},
            tenant_id=erx.tenant_id,
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class EPrescriptionDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'telemedicine'
    permission_map = {
        'PATCH': 'telemedicine.consult',
        'PUT': 'telemedicine.consult',
        'DELETE': 'telemedicine.consult',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            EPrescription, pk, request, select_related=('tenant', 'patient', 'doctor_user')
        )
        return Response(EPrescriptionSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(
            EPrescription, pk, request, select_related=('tenant', 'patient', 'doctor_user')
        )
        serializer = EPrescriptionSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        erx = serializer.save()
        item_count = erx.items.count()
        SmartNotification.objects.create(
            tenant=erx.tenant,
            patient=erx.patient,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            notification_type=SmartNotification.NotificationType.ERX_ISSUED,
            title=f'Updated E-Prescription from {erx.doctor_user.full_name}',
            message=(
                f'Diagnosis: {erx.diagnosis}. {item_count} prescribed medicine(s) '
                f'updated and synced to your patient portal.'
            ),
            scheduled_for=timezone.localdate(),
            channel=SmartNotification.Channel.IN_APP,
            sent_at=timezone.now(),
        )
        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'EPrescription',
            entity_id=erx.id,
            change_details={'diagnosis': erx.diagnosis},
            tenant_id=erx.tenant_id,
        )
        return Response(EPrescriptionSerializer(erx).data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(EPrescription, pk, request)
        entity_id = obj.id
        tenant_id = obj.tenant_id
        obj.delete()
        self.log_audit(
            request,
            AuditLog.ActionType.DELETE,
            'EPrescription',
            entity_id=entity_id,
            tenant_id=tenant_id,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class RefillReminderListCreateAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'refill_reminders'
    permission_map = {'POST': 'patients.manage'}

    def get(self, request):
        qs = self.filter_by_tenant(
            RefillReminder.objects.select_related('patient', 'medicine'), request
        )
        return self.paginate_and_respond(qs, RefillReminderSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = RefillReminderSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data, status=status.HTTP_201_CREATED)


class RefillReminderDetailAPIView(TenantScopedAPIView):
    permission_classes = [IsTenantStaff, HasActivePlanFeature, HasRBACPermission]
    required_feature = 'refill_reminders'
    permission_map = {
        'PATCH': 'patients.manage',
        'PUT': 'patients.manage',
        'DELETE': 'patients.manage',
    }

    def get(self, request, pk):
        obj = self.get_tenant_object(
            RefillReminder, pk, request, select_related=('patient', 'medicine')
        )
        return Response(RefillReminderSerializer(obj).data)

    def patch(self, request, pk):
        obj = self.get_tenant_object(RefillReminder, pk, request)
        serializer = RefillReminderSerializer(obj, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)

    def delete(self, request, pk):
        obj = self.get_tenant_object(RefillReminder, pk, request)
        obj.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


# ==========================================
# PATIENT SELF-SERVICE PORTAL APIViews
# ==========================================


class PatientPortalOverviewAPIView(TenantScopedAPIView):
    """Returns all health records, prescriptions, appointments, e-Rx, orders, and refills for the logged-in patient."""

    permission_classes = [IsPatientAccount]

    def get(self, request):
        profiles = list(
            Patient.objects.filter(patient_account=request.user).select_related(
                'tenant', 'medical_profile'
            )
        )
        active_tenant_id = parse_uuid(getattr(request, 'tenant_id', None))
        if active_tenant_id:
            profiles = [p for p in profiles if str(p.tenant_id) == active_tenant_id]
            if not profiles:
                raise PermissionDenied('This account is not registered with this pharmacy.')

        patient_ids = [p.id for p in profiles]
        tenant_ids = [p.tenant_id for p in profiles]

        prescriptions = Prescription.objects.filter(patient_id__in=patient_ids).select_related(
            'patient', 'uploaded_by_user'
        )
        appointments = TelemedicineAppointment.objects.filter(
            patient_id__in=patient_ids
        ).select_related('patient', 'doctor_user', 'branch')
        e_prescriptions = (
            EPrescription.objects.filter(patient_id__in=patient_ids)
            .select_related('tenant', 'patient', 'doctor_user')
            .prefetch_related('items__medicine', 'tests')
            .order_by('-issued_at')
        )
        refill_reminders = RefillReminder.objects.filter(
            patient_id__in=patient_ids
        ).select_related('patient', 'medicine')
        courses_list = list(
            MedicationCourse.objects.filter(patient_id__in=patient_ids)
            .select_related('patient', 'medicine', 'e_prescription_item')
            .prefetch_related('dose_logs')
            .order_by('-created_at')
        )
        eval_summary = evaluate_patient_dose_schedule(request.user, profiles, courses_list)
        if eval_summary['auto_missed_count'] > 0:
            courses_list = list(
                MedicationCourse.objects.filter(patient_id__in=patient_ids)
                .select_related('patient', 'medicine', 'e_prescription_item')
                .prefetch_related('dose_logs')
                .order_by('-created_at')
            )
        notifications = (
            SmartNotification.objects.filter(
                patient_id__in=patient_ids,
                target_audience=SmartNotification.TargetAudience.PATIENT,
            )
            .select_related('patient', 'course')
            .order_by('-created_at')
        )
        available_batches = (
            StockBatch.objects.filter(
                tenant_id__in=tenant_ids,
                available_qty__gt=0,
                expiry_date__gte=timezone.localdate(),
            )
            .select_related('medicine', 'rack', 'supplier')
            .order_by('expiry_date')
        )
        sales_orders = (
            SalesOrder.objects.filter(patient_id__in=patient_ids)
            .select_related('patient', 'branch', 'cashier_user')
            .prefetch_related(
                'items__batch__medicine',
                'items__batch__rack',
                'items__return_items',
                'returns',
            )
        )
        doctors = User.objects.filter(
            tenant_id__in=tenant_ids,
            user_type=User.UserType.DOCTOR,
            is_active=True,
        ).select_related('branch')
        raw_store_gateways = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant_id__in=tenant_ids,
            is_active=True,
        ).order_by('-is_default', 'provider')
        store_gateways = [
            gw for gw in raw_store_gateways if is_gateway_configured(gw.provider, gw.credentials)
        ]

        return Response(
            {
                'account': PatientAccountSerializer(request.user).data,
                'profiles': PatientSerializer(profiles, many=True).data,
                'prescriptions': PrescriptionSerializer(prescriptions, many=True).data,
                'appointments': TelemedicineAppointmentSerializer(appointments, many=True).data,
                'e_prescriptions': EPrescriptionSerializer(e_prescriptions, many=True).data,
                'refill_reminders': RefillReminderSerializer(refill_reminders, many=True).data,
                'courses': MedicationCourseSerializer(courses_list, many=True).data,
                'notifications': SmartNotificationSerializer(notifications, many=True).data,
                'available_batches': StockBatchSerializer(available_batches, many=True).data,
                'sales_orders': SalesOrderSerializer(sales_orders, many=True).data,
                'doctors': UserSummarySerializer(doctors, many=True).data,
                'store_payment_gateways': PublicPaymentGatewaySerializer(
                    store_gateways, many=True
                ).data,
            },
            status=status.HTTP_200_OK,
        )


class PatientPortalProfileUpdateAPIView(TenantScopedAPIView):
    """Allows the authenticated PatientAccount to update their personal info and medical safety profile."""

    permission_classes = [IsPatientAccount]

    def patch(self, request):
        requested_patient_id = request.data.get('patient')
        qs = Patient.objects.filter(patient_account=request.user).select_related(
            'tenant', 'medical_profile'
        )
        if requested_patient_id:
            parsed_patient_id = parse_uuid(requested_patient_id)
            if not parsed_patient_id:
                raise ValidationError({'patient': 'Invalid patient UUID.'})
            patient = qs.filter(id=parsed_patient_id).first()
        else:
            patient = qs.first()

        if patient is None:
            return Response(
                {'detail': 'No linked patient profile found for this account.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        patient_fields_updated = []
        if 'full_name' in request.data:
            name_val = str(request.data.get('full_name') or '').strip()
            if not name_val:
                raise ValidationError({'full_name': 'Full name cannot be empty.'})
            patient.full_name = name_val[:150]
            patient_fields_updated.append('full_name')

        if 'gender' in request.data:
            gender_val = str(request.data.get('gender') or '').strip().upper()
            valid_genders = {choice for choice in Patient.Gender.values} | {''}
            if gender_val not in valid_genders:
                raise ValidationError({'gender': 'Gender must be MALE, FEMALE, OTHER, or blank.'})
            patient.gender = gender_val
            patient_fields_updated.append('gender')

        if 'date_of_birth' in request.data:
            raw_dob = request.data.get('date_of_birth')
            if raw_dob in (None, ''):
                patient.date_of_birth = None
            else:
                try:
                    patient.date_of_birth = date.fromisoformat(str(raw_dob).strip())
                except ValueError:
                    raise ValidationError({'date_of_birth': 'Invalid date format (YYYY-MM-DD).'})
            patient_fields_updated.append('date_of_birth')

        if 'blood_group' in request.data:
            bg_val = str(request.data.get('blood_group') or '').strip().upper()
            valid_bgs = {choice for choice in Patient.BloodGroup.values} | {''}
            if bg_val not in valid_bgs:
                raise ValidationError({'blood_group': 'Invalid blood group selection.'})
            patient.blood_group = bg_val
            patient_fields_updated.append('blood_group')

        if 'address' in request.data:
            patient.address = str(request.data.get('address') or '').strip()[:500]
            patient_fields_updated.append('address')

        if patient_fields_updated:
            patient.save(update_fields=patient_fields_updated)

        med_fields = (
            'drug_allergies',
            'chronic_conditions',
            'current_medications',
            'emergency_notes',
        )
        if any(f in request.data for f in med_fields):
            med_profile, _ = PatientMedicalProfile.objects.get_or_create(
                patient=patient,
                defaults={'tenant': patient.tenant},
            )
            for field in med_fields:
                if field in request.data:
                    setattr(med_profile, field, str(request.data.get(field) or '').strip())
            med_profile.save()

        patient = Patient.objects.select_related('tenant', 'medical_profile').get(pk=patient.pk)
        return Response(PatientSerializer(patient).data, status=status.HTTP_200_OK)


class PatientPortalDoctorsAPIView(TenantScopedAPIView):
    """Lists active doctors at pharmacies linked to the authenticated PatientAccount."""

    permission_classes = [IsPatientAccount]

    def get(self, request):
        tenant_ids = Patient.objects.filter(patient_account=request.user).values_list(
            'tenant_id', flat=True
        )
        doctors = User.objects.filter(
            tenant_id__in=tenant_ids,
            user_type=User.UserType.DOCTOR,
            is_active=True,
        ).select_related('branch')
        return Response(UserSummarySerializer(doctors, many=True).data)


class PatientPortalDoctorAvailabilityAPIView(TenantScopedAPIView):
    """Returns free/booked 30-minute telemedicine slots for a doctor on a given calendar date."""

    permission_classes = [IsPatientAccount]

    def get(self, request, doctor_id):
        tenant_ids = Patient.objects.filter(patient_account=request.user).values_list(
            'tenant_id', flat=True
        )
        doctor = (
            User.objects.filter(
                pk=doctor_id,
                tenant_id__in=tenant_ids,
                user_type=User.UserType.DOCTOR,
                is_active=True,
            )
            .select_related('branch')
            .first()
        )
        if doctor is None:
            raise PermissionDenied('Doctor not found at your linked pharmacy.')

        date_str = request.GET.get('date')
        if date_str:
            try:
                target_date = datetime.strptime(date_str, '%Y-%m-%d').date()
            except ValueError as exc:
                raise ValidationError({'date': 'Use YYYY-MM-DD format.'}) from exc
        else:
            target_date = timezone.localdate() + timedelta(days=1)

        weekday = target_date.strftime('%a')
        allowed_days = {
            d.strip().lower()[:3] for d in (doctor.available_days or '').split(',') if d.strip()
        }
        is_available_day = not allowed_days or weekday.lower() in allowed_days

        start_hour = max(0, min(23, int(doctor.slot_start_hour or 10)))
        end_hour = max(start_hour + 1, min(23, int(doctor.slot_end_hour or 20)))

        tz = timezone.get_current_timezone()
        day_start = timezone.make_aware(datetime.combine(target_date, time(0, 0)), tz)
        day_end = day_start + timedelta(days=1)

        booked_times = list(
            TelemedicineAppointment.objects.filter(
                doctor_user=doctor,
                scheduled_at__gte=day_start,
                scheduled_at__lt=day_end,
                booking_status__in=[
                    TelemedicineAppointment.BookingStatus.PENDING,
                    TelemedicineAppointment.BookingStatus.SCHEDULED,
                    TelemedicineAppointment.BookingStatus.CONFIRMED,
                    TelemedicineAppointment.BookingStatus.IN_PROGRESS,
                ],
            ).values_list('scheduled_at', 'duration_minutes')
        )

        now_dt = timezone.now()
        slots = []
        if is_available_day:
            cursor = timezone.make_aware(datetime.combine(target_date, time(start_hour, 0)), tz)
            end_cursor = timezone.make_aware(datetime.combine(target_date, time(end_hour, 0)), tz)
            while cursor < end_cursor:
                slot_end = cursor + timedelta(minutes=30)
                is_past = cursor <= now_dt
                has_conflict = any(
                    booked_at < slot_end
                    and (booked_at + timedelta(minutes=max(15, dur or 20))) > cursor
                    for booked_at, dur in booked_times
                )
                slots.append(
                    {
                        'time': timezone.localtime(cursor).strftime('%H:%M'),
                        'label': timezone.localtime(cursor).strftime('%I:%M %p'),
                        'iso': cursor.isoformat(),
                        'is_free': (not is_past) and (not has_conflict),
                    }
                )
                cursor += timedelta(minutes=30)

        return Response(
            {
                'doctor': UserSummarySerializer(doctor).data,
                'date': target_date.isoformat(),
                'weekday': weekday,
                'is_available_day': is_available_day,
                'slots': slots,
            }
        )


class PatientPortalPrescriptionUploadAPIView(TenantScopedAPIView):
    """Allows a logged-in patient to upload a prescription file or URL to their pharmacy profile."""

    permission_classes = [IsPatientAccount]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def post(self, request):
        patient_id = request.data.get('patient')
        patient = Patient.objects.filter(pk=patient_id, patient_account=request.user).first()
        if patient is None:
            raise PermissionDenied('You can only upload prescriptions for your own profile.')

        payload = {
            'tenant': str(patient.tenant_id),
            'patient': str(patient.id),
            'doctor_name': request.data.get('doctor_name', ''),
            'hospital_or_chamber': request.data.get('hospital_or_chamber', ''),
            'prescription_date': request.data.get('prescription_date') or None,
            'file_url': request.data.get('file_url', ''),
            'verification_status': Prescription.VerificationStatus.PENDING,
        }
        uploaded_file = request.FILES.get('uploaded_file') or request.FILES.get('file')
        if uploaded_file:
            payload['uploaded_file'] = uploaded_file

        serializer = PrescriptionSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        rx = serializer.save()
        return Response(PrescriptionSerializer(rx).data, status=status.HTTP_201_CREATED)


class EPrescriptionTestDetailAPIView(TenantScopedAPIView):
    """Allow doctors, pharmacy staff, or owning patients to upload lab reports and mark tests completed."""

    permission_classes = [IsAuthenticatedActor]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def patch(self, request, pk):
        test_obj = EPrescriptionTest.objects.select_related(
            'e_prescription__patient', 'e_prescription__doctor_user'
        ).filter(pk=pk).first()
        if test_obj is None:
            raise PermissionDenied('Diagnostic lab order not found.')

        actor_type = self.get_actor_type(request)
        if actor_type == 'PATIENT':
            if test_obj.e_prescription.patient.patient_account_id != request.user.id:
                raise PermissionDenied('You can only upload lab reports for your own prescriptions.')
        elif actor_type == 'STAFF':
            if str(test_obj.tenant_id) != str(request.user.tenant_id):
                raise PermissionDenied('You cannot modify lab orders from another pharmacy.')

        payload = request.data.copy() if hasattr(request.data, 'copy') else dict(request.data)
        uploaded_report = request.FILES.get('report_file') or request.FILES.get('file')
        if uploaded_report and 'report_file' not in payload:
            payload['report_file'] = uploaded_report

        serializer = EPrescriptionTestUpdateSerializer(test_obj, data=payload, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(EPrescriptionTestUpdateSerializer(updated).data, status=status.HTTP_200_OK)


class PatientPortalAppointmentBookAPIView(TenantScopedAPIView):
    """Allows a logged-in patient to book a telemedicine consultation at their pharmacy."""

    permission_classes = [IsPatientAccount]

    def post(self, request):
        patient_id = request.data.get('patient')
        patient = Patient.objects.filter(pk=patient_id, patient_account=request.user).first()
        if patient is None:
            raise PermissionDenied('You can only book appointments for your own profile.')

        # Check pharmacy has active telemedicine entitlement
        today = timezone.localdate()
        active_sub = (
            TenantSubscription.objects.filter(
                tenant_id=patient.tenant_id,
                status__in=[TenantSubscription.Status.ACTIVE, TenantSubscription.Status.TRIAL],
                start_date__lte=today,
                end_date__gte=today,
            )
            .select_related('plan')
            .order_by('-end_date')
            .first()
        )
        if active_sub is None or not PlanFeature.objects.filter(
            plan=active_sub.plan,
            feature__feature_key='telemedicine',
            is_enabled=True,
        ).exists():
            raise PermissionDenied('Telemedicine is not enabled on this pharmacy subscription.')

        doctor_id = request.data.get('doctor_user')
        doctor = User.objects.filter(
            pk=doctor_id,
            tenant_id=patient.tenant_id,
            user_type=User.UserType.DOCTOR,
            is_active=True,
        ).first()
        if doctor is None:
            raise ValidationError({'doctor_user': 'Select an active doctor at this pharmacy.'})

        scheduled_raw = request.data.get('scheduled_at')
        if not scheduled_raw:
            raise ValidationError({'scheduled_at': 'Select a valid appointment date and time.'})

        room_url = (
            request.data.get('meeting_room_url')
            or f'https://meet.pharmacloud.app/room/{uuid.uuid4().hex[:10]}'
        )
        raw_gateway = str(request.data.get('payment_gateway') or '').strip().lower()
        appt_payment_gateway = ''
        appt_payment_status = TelemedicineAppointment.PaymentStatus.UNPAID
        appt_tx_ref = ''
        if raw_gateway and raw_gateway not in ('pay_later', 'unpaid', 'none'):
            gw_obj = PaymentGatewayConfig.objects.filter(
                scope=PaymentGatewayConfig.Scope.STORE,
                tenant_id=patient.tenant_id,
                provider=raw_gateway,
                is_active=True,
            ).first()
            if gw_obj and not is_gateway_configured(gw_obj.provider, gw_obj.credentials):
                raise ValidationError({'payment_gateway': 'Selected payment gateway is not configured.'})
            appt_payment_gateway = raw_gateway.upper()
            appt_payment_status = (
                TelemedicineAppointment.PaymentStatus.UNPAID
                if raw_gateway == 'manual'
                else TelemedicineAppointment.PaymentStatus.PAID
            )
            appt_tx_ref = (
                str(request.data.get('transaction_ref') or '').strip()
                or f'{appt_payment_gateway}-{uuid.uuid4().hex[:8].upper()}'
            )

        payload = {
            'tenant': str(patient.tenant_id),
            'branch': str(doctor.branch_id) if doctor.branch_id else None,
            'patient': str(patient.id),
            'doctor_user': str(doctor.id),
            'scheduled_at': scheduled_raw,
            'duration_minutes': request.data.get('duration_minutes', 20),
            'consultation_mode': request.data.get(
                'consultation_mode', TelemedicineAppointment.ConsultationMode.VIDEO
            ),
            'meeting_room_url': room_url,
            'consultation_fee': request.data.get('consultation_fee') or str(doctor.consultation_fee),
            'payment_gateway': appt_payment_gateway,
            'payment_status': appt_payment_status,
            'transaction_ref': appt_tx_ref,
            'booking_status': TelemedicineAppointment.BookingStatus.PENDING,
            'patient_note': request.data.get('patient_note', ''),
        }
        serializer = TelemedicineAppointmentSerializer(data=payload)
        serializer.is_valid(raise_exception=True)

        req_dt = serializer.validated_data['scheduled_at']
        req_dur = max(15, int(serializer.validated_data.get('duration_minutes') or 20))
        req_end = req_dt + timedelta(minutes=req_dur)
        existing_slots = TelemedicineAppointment.objects.filter(
            doctor_user=doctor,
            booking_status__in=[
                TelemedicineAppointment.BookingStatus.PENDING,
                TelemedicineAppointment.BookingStatus.SCHEDULED,
                TelemedicineAppointment.BookingStatus.CONFIRMED,
                TelemedicineAppointment.BookingStatus.IN_PROGRESS,
            ],
            scheduled_at__gte=req_dt - timedelta(hours=4),
            scheduled_at__lt=req_end,
        ).values_list('scheduled_at', 'duration_minutes')
        conflict_exists = any(
            booked_at < req_end
            and (booked_at + timedelta(minutes=max(15, dur or 20))) > req_dt
            for booked_at, dur in existing_slots
        )
        if conflict_exists:
            raise ValidationError(
                {'scheduled_at': 'This time slot is already booked. Please select another free slot.'}
            )

        appt = serializer.save()
        sched_local = timezone.localtime(appt.scheduled_at).strftime('%d %b %Y, %I:%M %p')
        SmartNotification.objects.create(
            tenant=patient.tenant,
            patient=patient,
            recipient_user=doctor,
            target_audience=SmartNotification.TargetAudience.DOCTOR,
            notification_type=SmartNotification.NotificationType.APPOINTMENT_BOOKED,
            title=f'New Appointment Request: {patient.full_name}',
            message=(
                f'{patient.full_name} requested a {appt.consultation_mode} consultation for '
                f'{sched_local}. Please review, confirm, and share a Google Meet link.'
            ),
            scheduled_for=timezone.localdate(),
            channel=SmartNotification.Channel.IN_APP,
            sent_at=timezone.now(),
        )
        return Response(TelemedicineAppointmentSerializer(appt).data, status=status.HTTP_201_CREATED)


class MedicationCourseListCreateAPIView(TenantScopedAPIView):
    """Staff management for prescribed vs. dispensed patient medication courses."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}

    def get(self, request):
        qs = self.filter_by_tenant(
            MedicationCourse.objects.select_related('patient', 'medicine', 'e_prescription_item')
            .prefetch_related('dose_logs')
            .order_by('-created_at'),
            request,
        )
        patient_id = parse_uuid(request.GET.get('patient'))
        if patient_id:
            qs = qs.filter(patient_id=patient_id)
        status_filter = request.GET.get('status')
        if status_filter:
            qs = qs.filter(status=status_filter)
        return self.paginate_and_respond(qs, MedicationCourseSerializer, request)

    def post(self, request):
        data = self.prepare_tenant_data(request)
        serializer = MedicationCourseSerializer(data=data)
        serializer.is_valid(raise_exception=True)
        course = serializer.save()
        self.log_audit(
            request,
            AuditLog.ActionType.CREATE,
            'MedicationCourse',
            entity_id=course.id,
            change_details={
                'medicine_name': course.medicine_name,
                'prescribed_days': course.prescribed_days,
                'dispensed_days': course.dispensed_days,
            },
            tenant_id=course.tenant_id,
        )
        return Response(MedicationCourseSerializer(course).data, status=status.HTTP_201_CREATED)


class MedicationCourseRefillAPIView(TenantScopedAPIView):
    """Staff action to add dispensed days when a patient returns to refill their course."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}

    def post(self, request, pk):
        course = self.get_tenant_object(MedicationCourse, pk, request)
        raw_days = request.data.get('additional_days')
        try:
            additional_days = int(raw_days)
        except (TypeError, ValueError):
            raise ValidationError({'additional_days': 'A positive integer is required.'})
        if additional_days <= 0:
            raise ValidationError({'additional_days': 'additional_days must be greater than 0.'})

        new_dispensed = min(course.prescribed_days, course.dispensed_days + additional_days)
        course.dispensed_days = new_dispensed
        if new_dispensed >= course.prescribed_days:
            course.status = MedicationCourse.Status.COMPLETED
        course.save(update_fields=['dispensed_days', 'status'])

        self.log_audit(
            request,
            AuditLog.ActionType.UPDATE,
            'MedicationCourse',
            entity_id=course.id,
            change_details={
                'additional_days': additional_days,
                'dispensed_days': course.dispensed_days,
                'status': course.status,
            },
            tenant_id=course.tenant_id,
        )
        return Response(MedicationCourseSerializer(course).data, status=status.HTTP_200_OK)


class SmartNotificationListAPIView(TenantScopedAPIView):
    """Role- and audience-isolated list of smart notifications."""

    permission_classes = [IsTenantStaff, HasRBACPermission]

    def get(self, request):
        base_qs = SmartNotification.objects.select_related(
            'tenant', 'patient', 'course', 'recipient_user'
        ).order_by('-created_at')
        if self.get_actor_type(request) == 'SUPER_ADMIN':
            qs = base_qs.filter(target_audience=SmartNotification.TargetAudience.SUPER_ADMIN)
            explicit_tenant = parse_uuid(request.GET.get('tenant'))
            if explicit_tenant:
                qs = qs.filter(tenant_id=explicit_tenant)
        else:
            qs = self.filter_by_tenant(base_qs, request).exclude(
                target_audience=SmartNotification.TargetAudience.SUPER_ADMIN
            )
            if getattr(request.user, 'user_type', '') == User.UserType.DOCTOR:
                qs = qs.filter(
                    target_audience=SmartNotification.TargetAudience.DOCTOR,
                ).filter(Q(recipient_user=request.user) | Q(recipient_user__isnull=True))
            patient_id = parse_uuid(request.GET.get('patient'))
            if patient_id:
                qs = qs.filter(patient_id=patient_id)
        return self.paginate_and_respond(qs, SmartNotificationSerializer, request)


class SmartNotificationReadAPIView(TenantScopedAPIView):
    """Mark an audience-scoped notification as read."""

    permission_classes = [IsTenantStaff]

    def patch(self, request, pk):
        if self.get_actor_type(request) == 'SUPER_ADMIN':
            notif = SmartNotification.objects.filter(
                pk=pk, target_audience=SmartNotification.TargetAudience.SUPER_ADMIN
            ).first()
            if notif is None:
                raise NotFound('Requested notification was not found.')
        else:
            notif = self.get_tenant_object(SmartNotification, pk, request)
            if notif.target_audience == SmartNotification.TargetAudience.SUPER_ADMIN:
                raise PermissionDenied('You cannot modify platform admin notifications.')
        notif.is_read = True
        notif.save(update_fields=['is_read'])
        return Response(SmartNotificationSerializer(notif).data, status=status.HTTP_200_OK)


class SmartNotificationEvaluateAPIView(TenantScopedAPIView):
    """Evaluate active medication courses and generate due smart refill alerts."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}

    def post(self, request):
        actor_type = self.get_actor_type(request)
        tenant_id = request.data.get('tenant') if actor_type == 'SUPER_ADMIN' else str(request.user.tenant_id)
        created = evaluate_course_notifications(tenant_id=tenant_id)
        return Response(
            {
                'created_count': len(created),
                'notifications': SmartNotificationSerializer(created, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class PatientPortalDoseLogAPIView(TenantScopedAPIView):
    """Allow an authenticated patient to log or toggle Taken/Missed status for a medication course."""

    permission_classes = [IsPatientAccount]

    def post(self, request):
        course_id = request.data.get('course')
        if not course_id:
            raise ValidationError({'course': 'course is required.'})

        try:
            course = MedicationCourse.objects.select_related('patient').get(
                pk=course_id,
                patient__patient_account=request.user,
            )
        except MedicationCourse.DoesNotExist as exc:
            raise PermissionDenied('You do not have access to this medication course.') from exc

        dose_date = request.data.get('dose_date') or timezone.localdate().isoformat()
        dose_slot = request.data.get('dose_slot') or MedicationDoseLog.DoseSlot.MORNING
        dose_status = request.data.get('status') or MedicationDoseLog.DoseStatus.TAKEN
        notes = request.data.get('notes', '')

        validation_payload = {
            'tenant': str(course.tenant_id),
            'patient': str(course.patient_id),
            'course': str(course.id),
            'dose_date': dose_date,
            'dose_slot': dose_slot,
            'status': dose_status,
            'notes': notes,
        }
        serializer = MedicationDoseLogSerializer(data=validation_payload)
        serializer.is_valid(raise_exception=True)

        log_obj, created = MedicationDoseLog.objects.update_or_create(
            course=course,
            dose_date=serializer.validated_data['dose_date'],
            dose_slot=serializer.validated_data['dose_slot'],
            defaults={
                'tenant': course.tenant,
                'patient': course.patient,
                'status': serializer.validated_data['status'],
                'notes': serializer.validated_data.get('notes', ''),
            },
        )
        return Response(
            MedicationDoseLogSerializer(log_obj).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class PatientPortalDoseScheduleAPIView(TenantScopedAPIView):
    """Allow an authenticated patient to configure meal times & auto-miss / notification settings."""

    permission_classes = [IsPatientAccount]

    def patch(self, request):
        existing = resolve_dose_schedule_prefs(request.user.dose_schedule_prefs)
        merged = {**existing, **(request.data if isinstance(request.data, dict) else {})}
        normalized = resolve_dose_schedule_prefs(merged)
        request.user.dose_schedule_prefs = normalized
        request.user.save(update_fields=['dose_schedule_prefs'])

        profiles = list(Patient.objects.filter(patient_account=request.user).select_related('tenant'))
        patient_ids = [p.id for p in profiles]
        courses = list(
            MedicationCourse.objects.filter(patient_id__in=patient_ids)
            .select_related('patient', 'medicine', 'e_prescription_item')
            .prefetch_related('dose_logs')
        )
        evaluation = evaluate_patient_dose_schedule(request.user, profiles, courses)
        return Response(
            {
                'dose_schedule_prefs': normalized,
                'evaluation': evaluation,
            },
            status=status.HTTP_200_OK,
        )


class PatientPortalDoseEvaluateAPIView(TenantScopedAPIView):
    """Evaluate due meal doses & overdue auto-misses for the logged-in patient on demand."""

    permission_classes = [IsPatientAccount]

    def post(self, request):
        profiles = list(Patient.objects.filter(patient_account=request.user).select_related('tenant'))
        patient_ids = [p.id for p in profiles]
        courses = list(
            MedicationCourse.objects.filter(patient_id__in=patient_ids)
            .select_related('patient', 'medicine', 'e_prescription_item')
            .prefetch_related('dose_logs')
        )
        evaluation = evaluate_patient_dose_schedule(request.user, profiles, courses)
        return Response(evaluation, status=status.HTTP_200_OK)


class PatientPortalNotificationReadAPIView(TenantScopedAPIView):
    """Mark a smart notification as read for the authenticated patient."""

    permission_classes = [IsPatientAccount]

    def patch(self, request, pk):
        try:
            notif = SmartNotification.objects.get(
                pk=pk,
                patient__patient_account=request.user,
            )
        except SmartNotification.DoesNotExist as exc:
            raise PermissionDenied('Notification not found for your account.') from exc

        notif.is_read = True
        notif.save(update_fields=['is_read'])
        return Response(SmartNotificationSerializer(notif).data, status=status.HTTP_200_OK)


class PatientPortalOrderCreateAPIView(TenantScopedAPIView):
    """Allow an authenticated patient to place an online medicine order from available stock batches."""

    permission_classes = [IsPatientAccount]

    def post(self, request):
        items = request.data.get('items') or []
        if not isinstance(items, list) or not items:
            raise ValidationError({'items': 'At least one medicine item is required.'})

        patient_id = request.data.get('patient')
        if patient_id:
            try:
                patient = Patient.objects.select_related('tenant').get(
                    pk=patient_id,
                    patient_account=request.user,
                )
            except Patient.DoesNotExist as exc:
                raise PermissionDenied('Patient profile does not belong to your account.') from exc
        else:
            patient = Patient.objects.select_related('tenant').filter(patient_account=request.user).first()
            if patient is None:
                raise PermissionDenied('No patient profile linked to your account.')

        today = timezone.localdate()
        resolved_items = []
        first_batch = None
        for idx, raw in enumerate(items):
            qty = int(raw.get('quantity') or 0)
            if qty <= 0:
                raise ValidationError({'items': f'Quantity must be greater than 0 for item #{idx + 1}.'})
            batch_id = raw.get('batch')
            medicine_id = raw.get('medicine')
            if batch_id:
                try:
                    batch = StockBatch.objects.select_related('tenant', 'branch', 'medicine').get(
                        pk=batch_id,
                        tenant_id=patient.tenant_id,
                    )
                except StockBatch.DoesNotExist as exc:
                    raise ValidationError({'items': 'Selected medicine batch does not exist at your pharmacy.'}) from exc
            elif medicine_id:
                batch = (
                    StockBatch.objects.select_related('tenant', 'branch', 'medicine')
                    .filter(
                        tenant_id=patient.tenant_id,
                        medicine_id=medicine_id,
                        available_qty__gte=qty,
                        expiry_date__gte=today,
                    )
                    .order_by('expiry_date')
                    .first()
                )
                if batch is None:
                    raise ValidationError({'items': 'Requested medicine is currently out of stock for that quantity.'})
            else:
                raise ValidationError({'items': 'Each item must include a valid batch or medicine UUID.'})

            if first_batch is None:
                first_batch = batch
            resolved_items.append({'batch': str(batch.id), 'quantity': qty})

        e_prescription = None
        e_rx_id = request.data.get('e_prescription')
        if e_rx_id:
            e_prescription = EPrescription.objects.filter(
                pk=e_rx_id,
                patient_id=patient.id,
                tenant_id=first_batch.tenant_id,
            ).first()
            if e_prescription is None:
                raise PermissionDenied('E-prescription does not belong to your account.')

        cashier = (
            User.objects.filter(
                tenant_id=first_batch.tenant_id,
                branch_id=first_batch.branch_id,
                is_active=True,
            ).first()
            or User.objects.filter(tenant_id=first_batch.tenant_id, is_active=True).first()
        )
        if cashier is None:
            raise ValidationError({'tenant': 'No active pharmacy staff user available to process online orders.'})

        payment_gateway_raw = str(request.data.get('payment_gateway') or '').strip().lower()
        resolved_payment_method = (
            request.data.get('payment_method') or SalesOrder.PaymentMethod.MOBILE_BANKING
        )
        resolved_payment_status = SalesOrder.PaymentStatus.PENDING
        payment_breakdown = {}
        if payment_gateway_raw and payment_gateway_raw not in ('cod', 'cash', 'none'):
            gw_obj = PaymentGatewayConfig.objects.filter(
                scope=PaymentGatewayConfig.Scope.STORE,
                tenant_id=first_batch.tenant_id,
                provider=payment_gateway_raw,
                is_active=True,
            ).first()
            if gw_obj is None:
                raise ValidationError(
                    {
                        'payment_gateway': (
                            f'{payment_gateway_raw.upper()} payment gateway is not active for this pharmacy.'
                        )
                    }
                )
            if not is_gateway_configured(gw_obj.provider, gw_obj.credentials):
                raise ValidationError({'payment_gateway': 'Selected payment gateway is not configured.'})
            if gw_obj.provider == 'stripe':
                resolved_payment_method = SalesOrder.PaymentMethod.CARD
            elif gw_obj.provider == 'manual':
                resolved_payment_method = SalesOrder.PaymentMethod.BANK_TRANSFER
            else:
                resolved_payment_method = SalesOrder.PaymentMethod.MOBILE_BANKING
            # Hosted online orders remain PENDING until gateway callback/verification confirms settlement.
            resolved_payment_status = SalesOrder.PaymentStatus.PENDING
            explicit_tx_ref = str(request.data.get('transaction_ref') or '').strip()
            payment_breakdown = {
                'gateway': gw_obj.provider,
                'gateway_name': gw_obj.display_name or gw_obj.provider.upper(),
                'mode': gw_obj.mode,
                **({'transaction_ref': explicit_tx_ref} if explicit_tx_ref else {}),
            }

        payload = {
            'tenant': str(first_batch.tenant_id),
            'branch': str(request.data.get('branch') or first_batch.branch_id),
            'patient': str(patient.id),
            'e_prescription': str(e_prescription.id) if e_prescription else None,
            'cashier_user': str(cashier.id),
            'invoice_no': f'WEB-{timezone.now().strftime("%Y%m%d")}-{uuid.uuid4().hex[:6].upper()}',
            'discount_amount': '0.00',
            'tax_amount': '0.00',
            'payment_method': resolved_payment_method,
            'payment_status': resolved_payment_status,
            'payment_breakdown': payment_breakdown,
            'items': resolved_items,
        }
        serializer = SalesOrderSerializer(data=payload)
        serializer.is_valid(raise_exception=True)
        order = serializer.save()

        if e_prescription is not None:
            e_prescription.fulfillment_status = EPrescription.FulfillmentStatus.FULFILLED
            e_prescription.save(update_fields=['fulfillment_status'])

        SmartNotification.objects.create(
            tenant=first_batch.tenant,
            patient=patient,
            target_audience=SmartNotification.TargetAudience.PATIENT,
            notification_type=SmartNotification.NotificationType.ORDER_UPDATE,
            title=f'Order Placed ({order.invoice_no})',
            message=f'Your online medicine order ({order.invoice_no}) has been received by the pharmacy. Total: BDT {order.net_total}.',
            scheduled_for=timezone.localdate(),
            channel=SmartNotification.Channel.IN_APP,
            sent_at=timezone.now(),
        )
        return Response(SalesOrderSerializer(order).data, status=status.HTTP_201_CREATED)


class PatientPortalPaymentGatewaysAPIView(TenantScopedAPIView):
    """Returns active, configured Store Payment Gateways for the patient's linked pharmacy."""

    permission_classes = [IsPatientAccount]

    def get(self, request):
        tenant_ids = Patient.objects.filter(patient_account=request.user).values_list(
            'tenant_id', flat=True
        )
        qs = PaymentGatewayConfig.objects.filter(
            scope=PaymentGatewayConfig.Scope.STORE,
            tenant_id__in=tenant_ids,
            is_active=True,
        ).order_by('-is_default', 'provider')
        configured = [gw for gw in qs if is_gateway_configured(gw.provider, gw.credentials)]
        return Response(PublicPaymentGatewaySerializer(configured, many=True).data)


def _authorize_chat_participants(request, patient_id: str, doctor_id: str):
    patient = Patient.objects.select_related('tenant', 'patient_account').filter(id=patient_id).first()
    doctor = User.objects.select_related('tenant').filter(id=doctor_id).first()
    if patient is None or doctor is None or patient.tenant_id != doctor.tenant_id:
        raise ValidationError({'detail': 'Invalid patient or doctor chat room participants.'})

    actor = request.user
    actor_type = getattr(actor, 'actor_type', None)

    if actor_type == 'PATIENT':
        if patient.patient_account_id != actor.id:
            raise PermissionDenied('You can only access your own clinical chat threads.')
        return patient, doctor, ChatMessage.SenderType.PATIENT, patient.full_name

    if actor_type == 'STAFF':
        if actor.tenant_id != patient.tenant_id:
            raise PermissionDenied('Cross-tenant chat access is not allowed.')
        is_target_doctor = str(actor.id) == str(doctor.id)
        is_pharmacy_lead = getattr(actor, 'user_type', '') in (
            User.UserType.OWNER,
            User.UserType.MANAGER,
            User.UserType.PHARMACIST,
        )
        if not (is_target_doctor or is_pharmacy_lead):
            raise PermissionDenied('You do not have access to this consultation chat thread.')
        sender_type = (
            ChatMessage.SenderType.DOCTOR
            if getattr(actor, 'user_type', '') == User.UserType.DOCTOR
            else ChatMessage.SenderType.STAFF
        )
        return patient, doctor, sender_type, actor.full_name

    if actor_type == 'SUPER_ADMIN':
        return (
            patient,
            doctor,
            ChatMessage.SenderType.STAFF,
            getattr(actor, 'full_name', 'Platform Support'),
        )

    raise PermissionDenied('Authentication required for chat access.')


class ChatThreadListAPIView(TenantScopedAPIView):
    """List active or available Patient <-> Doctor chat rooms with last message & unread counters."""

    permission_classes = [IsAuthenticatedActor]

    def get(self, request):
        actor = request.user
        actor_type = getattr(actor, 'actor_type', None)
        pairs: dict[tuple[str, str], tuple[Patient, User]] = {}

        if actor_type == 'PATIENT':
            profiles = list(
                Patient.objects.select_related('tenant').filter(patient_account=actor)
            )
            tenant_ids = [p.tenant_id for p in profiles]
            doctors_by_tenant: dict = {}
            for doc in User.objects.select_related('tenant').filter(
                tenant_id__in=tenant_ids,
                user_type=User.UserType.DOCTOR,
                is_active=True,
            ):
                doctors_by_tenant.setdefault(doc.tenant_id, []).append(doc)
            for p in profiles:
                for doc in doctors_by_tenant.get(p.tenant_id, []):
                    pairs[(str(p.id), str(doc.id))] = (p, doc)
            for msg in ChatMessage.objects.select_related('patient__tenant', 'doctor_user').filter(
                patient__in=profiles
            ):
                pairs[(str(msg.patient_id), str(msg.doctor_user_id))] = (msg.patient, msg.doctor_user)
            reader_side = 'PATIENT'

        elif actor_type == 'STAFF':
            tenant_id = actor.tenant_id
            if getattr(actor, 'user_type', '') == User.UserType.DOCTOR:
                for appt in TelemedicineAppointment.objects.select_related(
                    'patient__tenant', 'doctor_user'
                ).filter(tenant_id=tenant_id, doctor_user=actor):
                    pairs[(str(appt.patient_id), str(appt.doctor_user_id))] = (
                        appt.patient,
                        appt.doctor_user,
                    )
                for erx in EPrescription.objects.select_related(
                    'patient__tenant', 'doctor_user'
                ).filter(tenant_id=tenant_id, doctor_user=actor):
                    pairs[(str(erx.patient_id), str(erx.doctor_user_id))] = (
                        erx.patient,
                        erx.doctor_user,
                    )
                for msg in ChatMessage.objects.select_related(
                    'patient__tenant', 'doctor_user'
                ).filter(tenant_id=tenant_id, doctor_user=actor):
                    pairs[(str(msg.patient_id), str(msg.doctor_user_id))] = (
                        msg.patient,
                        msg.doctor_user,
                    )
                # Also include active tenant patients so a doctor can initiate a message anytime
                for pat in Patient.objects.select_related('tenant').filter(tenant_id=tenant_id)[:30]:
                    pairs.setdefault((str(pat.id), str(actor.id)), (pat, actor))
            else:
                for msg in ChatMessage.objects.select_related(
                    'patient__tenant', 'doctor_user'
                ).filter(tenant_id=tenant_id):
                    pairs[(str(msg.patient_id), str(msg.doctor_user_id))] = (
                        msg.patient,
                        msg.doctor_user,
                    )
                for appt in TelemedicineAppointment.objects.select_related(
                    'patient__tenant', 'doctor_user'
                ).filter(tenant_id=tenant_id)[:40]:
                    pairs.setdefault(
                        (str(appt.patient_id), str(appt.doctor_user_id)),
                        (appt.patient, appt.doctor_user),
                    )
            reader_side = 'STAFF'

        else:
            for msg in ChatMessage.objects.select_related(
                'patient__tenant', 'doctor_user'
            ).order_by('-created_at')[:100]:
                pairs[(str(msg.patient_id), str(msg.doctor_user_id))] = (
                    msg.patient,
                    msg.doctor_user,
                )
            reader_side = 'STAFF'

        threads = []
        for (pid, did), (patient, doctor) in pairs.items():
            room_qs = ChatMessage.objects.filter(patient_id=pid, doctor_user_id=did)
            last_msg = room_qs.order_by('-created_at').first()
            if reader_side == 'PATIENT':
                unread = room_qs.filter(is_read=False).exclude(
                    sender_type=ChatMessage.SenderType.PATIENT
                ).count()
            else:
                unread = room_qs.filter(
                    sender_type=ChatMessage.SenderType.PATIENT,
                    is_read=False,
                ).count()
            threads.append(
                {
                    'room_id': f'{pid}_{did}',
                    'tenant_id': str(patient.tenant_id),
                    'pharmacy_name': patient.tenant.pharmacy_name,
                    'patient_id': pid,
                    'patient_name': patient.full_name,
                    'patient_phone': patient.phone,
                    'doctor_id': did,
                    'doctor_name': doctor.full_name,
                    'doctor_specialty': doctor.specialty,
                    'last_message': last_msg.body if last_msg else '',
                    'last_sender_type': last_msg.sender_type if last_msg else None,
                    'last_message_at': last_msg.created_at.isoformat() if last_msg else None,
                    'unread_count': unread,
                }
            )

        threads.sort(
            key=lambda item: (item['last_message_at'] or '', item['patient_name']),
            reverse=True,
        )
        return Response({'results': threads}, status=status.HTTP_200_OK)


class ChatMessageListCreateAPIView(TenantScopedAPIView):
    """Fetch message history or send a persisted chat message (broadcasting over Channels)."""

    permission_classes = [IsAuthenticatedActor]

    def get(self, request):
        patient_id = parse_uuid(request.GET.get('patient'))
        doctor_id = parse_uuid(request.GET.get('doctor'))
        if not (patient_id and doctor_id):
            raise ValidationError({'detail': 'Both patient and doctor UUID query params are required.'})

        patient, doctor, _, _ = _authorize_chat_participants(request, patient_id, doctor_id)
        msgs = (
            ChatMessage.objects.select_related('patient', 'doctor_user')
            .filter(patient=patient, doctor_user=doctor)
            .order_by('created_at')
        )
        return Response({'results': ChatMessageSerializer(msgs, many=True).data})

    def post(self, request):
        patient_id = parse_uuid(request.data.get('patient'))
        doctor_id = parse_uuid(request.data.get('doctor_user') or request.data.get('doctor'))
        body = str(request.data.get('body') or '').strip()
        if not (patient_id and doctor_id):
            raise ValidationError({'detail': 'Both patient and doctor_user UUIDs are required.'})
        if not body:
            raise ValidationError({'body': 'Message body cannot be empty.'})

        patient, doctor, sender_type, sender_name = _authorize_chat_participants(
            request, patient_id, doctor_id
        )
        actor = request.user
        actor_type = getattr(actor, 'actor_type', None)
        appointment_id = parse_uuid(request.data.get('appointment'))

        msg = ChatMessage.objects.create(
            tenant=patient.tenant,
            patient=patient,
            doctor_user=doctor,
            appointment_id=appointment_id,
            sender_type=sender_type,
            sender_user=actor if actor_type == 'STAFF' else None,
            sender_patient_account=actor if actor_type == 'PATIENT' else None,
            sender_name=sender_name,
            body=body,
        )
        push_chat_message_to_ws(msg)
        return Response(ChatMessageSerializer(msg).data, status=status.HTTP_201_CREATED)


class ChatMarkReadAPIView(TenantScopedAPIView):
    """Mark unread messages from the opposite party in a chat thread as read."""

    permission_classes = [IsAuthenticatedActor]

    def post(self, request):
        patient_id = parse_uuid(request.data.get('patient'))
        doctor_id = parse_uuid(request.data.get('doctor_user') or request.data.get('doctor'))
        if not (patient_id and doctor_id):
            raise ValidationError({'detail': 'Both patient and doctor_user UUIDs are required.'})

        patient, doctor, reader_type, _ = _authorize_chat_participants(
            request, patient_id, doctor_id
        )
        now = timezone.now()
        if reader_type == ChatMessage.SenderType.PATIENT:
            qs = ChatMessage.objects.filter(
                patient=patient,
                doctor_user=doctor,
                is_read=False,
            ).exclude(sender_type=ChatMessage.SenderType.PATIENT)
        else:
            qs = ChatMessage.objects.filter(
                patient=patient,
                doctor_user=doctor,
                sender_type=ChatMessage.SenderType.PATIENT,
                is_read=False,
            )
        read_ids = [str(pk) for pk in qs.values_list('id', flat=True)]
        if read_ids:
            qs.update(is_read=True, read_at=now)
            push_chat_read_receipt(patient.id, doctor.id, reader_type, read_ids)

        return Response({'read_count': len(read_ids), 'read_ids': read_ids}, status=status.HTTP_200_OK)


class ReminderTriggerAPIView(TenantScopedAPIView):
    """Trigger Celery medicine reminder & course refill schedulers immediately or asynchronously."""

    permission_classes = [IsTenantStaff, HasRBACPermission]
    permission_map = {'POST': 'patients.manage'}

    def post(self, request):
        actor_type = self.get_actor_type(request)
        tenant_id = (
            request.data.get('tenant')
            if actor_type == 'SUPER_ADMIN'
            else str(request.user.tenant_id)
        )
        slot = request.data.get('slot')
        as_of_date = request.data.get('as_of_date')
        async_mode = bool(request.data.get('async_mode', False))

        if async_mode:
            dose_task = send_scheduled_dose_reminders.delay(
                slot=slot,
                tenant_id=tenant_id,
                as_of_date=as_of_date,
            )
            course_task = run_course_refill_scheduler.delay(
                tenant_id=tenant_id,
                as_of_date=as_of_date,
            )
            refill_task = dispatch_due_refill_reminders.delay(
                tenant_id=tenant_id,
                as_of_date=as_of_date,
            )
            appt_task = send_upcoming_appointment_reminders.delay(tenant_id=tenant_id)
            return Response(
                {
                    'queued': True,
                    'tasks': {
                        'dose_reminders': dose_task.id,
                        'course_refill': course_task.id,
                        'due_refills': refill_task.id,
                        'upcoming_appointments': appt_task.id,
                    },
                },
                status=status.HTTP_202_ACCEPTED,
            )

        dose_res = send_scheduled_dose_reminders(
            slot=slot,
            tenant_id=tenant_id,
            as_of_date=as_of_date,
        )
        course_res = run_course_refill_scheduler(
            tenant_id=tenant_id,
            as_of_date=as_of_date,
        )
        refill_res = dispatch_due_refill_reminders(
            tenant_id=tenant_id,
            as_of_date=as_of_date,
        )
        appt_res = send_upcoming_appointment_reminders(tenant_id=tenant_id)
        return Response(
            {
                'queued': False,
                'dose_reminders': dose_res,
                'course_refill': course_res,
                'due_refills': refill_res,
                'upcoming_appointments': appt_res,
            },
            status=status.HTTP_200_OK,
        )
