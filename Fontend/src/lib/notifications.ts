import type { EffectivePortalRole } from '@/lib/rbac';
import type { SmartNotification, SmartNotificationType } from '@/types/schema';

export type NotificationSeverity = 'CONFIRMED' | 'WARNING' | 'DANGER' | 'INFO';

const DANGER_PATTERN =
  /\b(missed|overdue|expired|expiring|rejected|cancelled|canceled|urgent|critical|conflict|allergy|low stock|out of stock|failed|no-show|no show)\b/i;

const TYPE_LABELS: Record<SmartNotificationType, string> = {
  APPOINTMENT_CONFIRMED: 'Appointment Confirmed',
  ERX_ISSUED: 'E-Prescription Issued',
  RX_VERIFIED: 'Rx Verified',
  ORDER_UPDATE: 'Order Update',
  DOSE_REMINDER: 'Dose Reminder',
  COURSE_REFILL: 'Course Refill',
  APPOINTMENT_BOOKED: 'New Booking',
  CHAT_MESSAGE: 'Chat Message',
  SUBSCRIPTION_PAYMENT: 'SaaS Payment',
  PAYMENT_RECEIVED: 'Payment Received',
  TENANT_REGISTERED: 'New Pharmacy',
  SAAS_ALERT: 'SaaS Alert',
  GENERAL: 'General Notice',
};

export interface NotificationClassification {
  severity: NotificationSeverity;
  label: 'Confirmed' | 'Warning' | 'Danger' | 'Info';
  typeLabel: string;
  badgeVariant: 'success' | 'warning' | 'danger' | 'info';
}

export function classifyNotification(
  notif: SmartNotification
): NotificationClassification {
  const typeLabel = TYPE_LABELS[notif.notification_type] ?? 'Notification';
  const combined = `${notif.title || ''} ${notif.message || ''}`;

  if (DANGER_PATTERN.test(combined)) {
    return {
      severity: 'DANGER',
      label: 'Danger',
      typeLabel,
      badgeVariant: 'danger',
    };
  }

  if (
    notif.notification_type === 'APPOINTMENT_CONFIRMED' ||
    notif.notification_type === 'ERX_ISSUED' ||
    notif.notification_type === 'RX_VERIFIED' ||
    notif.notification_type === 'ORDER_UPDATE' ||
    notif.notification_type === 'SUBSCRIPTION_PAYMENT' ||
    notif.notification_type === 'PAYMENT_RECEIVED' ||
    notif.notification_type === 'TENANT_REGISTERED'
  ) {
    return {
      severity: 'CONFIRMED',
      label: 'Confirmed',
      typeLabel,
      badgeVariant: 'success',
    };
  }

  if (
    notif.notification_type === 'DOSE_REMINDER' ||
    notif.notification_type === 'COURSE_REFILL' ||
    notif.notification_type === 'APPOINTMENT_BOOKED'
  ) {
    return {
      severity: 'WARNING',
      label: 'Warning',
      typeLabel,
      badgeVariant: 'warning',
    };
  }

  return {
    severity: 'INFO',
    label: 'Info',
    typeLabel,
    badgeVariant: 'info',
  };
}

export function getNotificationTargetHref(
  notif: SmartNotification,
  role: EffectivePortalRole
): string {
  if (role === 'PATIENT') {
    switch (notif.notification_type) {
      case 'APPOINTMENT_CONFIRMED':
      case 'APPOINTMENT_BOOKED':
        return '/patient-portal/doctors';
      case 'ERX_ISSUED':
      case 'RX_VERIFIED':
        return '/patient-portal/prescriptions';
      case 'ORDER_UPDATE':
        return '/patient-portal/orders';
      case 'CHAT_MESSAGE':
        return '/chat';
      case 'DOSE_REMINDER':
      case 'COURSE_REFILL':
        return '/patient-portal/courses';
      default:
        return '/dashboard';
    }
  }

  if (role === 'DOCTOR') {
    switch (notif.notification_type) {
      case 'APPOINTMENT_BOOKED':
      case 'APPOINTMENT_CONFIRMED':
        return '/telemedicine';
      case 'ERX_ISSUED':
        return '/doctor/erx';
      case 'CHAT_MESSAGE':
        return '/chat';
      default:
        return '/patients';
    }
  }

  if (role === 'SUPER_ADMIN') {
    switch (notif.notification_type) {
      case 'SUBSCRIPTION_PAYMENT':
      case 'PAYMENT_RECEIVED':
        return '/billing';
      case 'TENANT_REGISTERED':
        return '/subscribers';
      default:
        return '/dashboard';
    }
  }

  switch (notif.notification_type) {
    case 'SUBSCRIPTION_PAYMENT':
      return '/billing';
    case 'PAYMENT_RECEIVED':
      return `${notif.title} ${notif.message}`.toLowerCase().includes('appointment')
        ? '/telemedicine'
        : '/pos/orders';
    case 'ORDER_UPDATE':
      return '/pos/orders';
    case 'APPOINTMENT_BOOKED':
    case 'APPOINTMENT_CONFIRMED':
    case 'ERX_ISSUED':
      return '/telemedicine';
    case 'CHAT_MESSAGE':
      return '/chat';
    default:
      return '/patients';
  }
}
