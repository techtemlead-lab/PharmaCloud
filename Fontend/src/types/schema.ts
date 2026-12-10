// TypeScript definitions matching all 28 Django backend models & DRF serializers 1:1

export type SuperAdminRoleLevel =
  | 'SUPER_ADMIN'
  | 'PLATFORM_ADMIN'
  | 'SUPPORT_ADMIN'
  | 'BILLING_ADMIN';

export interface SuperAdmin {
  id: string;
  full_name: string;
  email: string;
  role_level: SuperAdminRoleLevel;
  is_active: boolean;
  created_at: string;
}

export type TenantAccountStatus = 'PENDING' | 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';

export interface Tenant {
  id: string;
  pharmacy_name: string;
  slug_subdomain: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  drug_license_no: string;
  logo_url?: string;
  tagline?: string;
  account_status: TenantAccountStatus;
  created_at: string;
  updated_at: string;
}

export interface Branch {
  id: string;
  tenant: string;
  branch_name: string;
  branch_code: string;
  address: string;
  phone: string;
  is_main_branch: boolean;
  is_active: boolean;
}

export interface Permission {
  id: string;
  module_name: string;
  permission_key: string;
  description: string;
}

export interface RolePermission {
  id: string;
  role: string;
  permission: string;
  permission_key?: string;
  module_name?: string;
}

export interface RolePermissionSummary {
  id: string;
  permission_key: string;
  module_name: string;
}

export interface Role {
  id: string;
  tenant: string;
  name: string;
  description: string;
  is_system_default: boolean;
  created_at: string;
  permissions: RolePermissionSummary[];
}

export type UserType = 'OWNER' | 'MANAGER' | 'PHARMACIST' | 'CASHIER' | 'DOCTOR' | 'STAFF';

export interface User {
  id: string;
  tenant: string;
  branch: string | null;
  branch_name: string | null;
  full_name: string;
  email: string;
  phone: string;
  user_type: UserType;
  is_active: boolean;
  last_login_at: string | null;
  roles: { id: string; name: string; user_role_id?: string }[];
  specialty?: string;
  qualification?: string;
  experience_years?: number;
  consultation_fee?: string;
  bio?: string;
  available_days?: string;
  slot_start_hour?: number;
  slot_end_hour?: number;
}

export interface UserRole {
  id: string;
  user: string;
  user_name: string;
  role: string;
  role_name: string;
  assigned_by_user: string | null;
  assigned_at: string;
}

export type AuditActionType =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'LOGIN'
  | 'LOGOUT'
  | 'VERIFY'
  | 'DISPENSE'
  | 'EXPORT'
  | 'OTHER';

export interface AuditLog {
  id: string;
  tenant: string;
  user: string | null;
  user_name: string | null;
  action_type: AuditActionType;
  entity_name: string;
  entity_id: string | null;
  change_details: Record<string, unknown>;
  created_at: string;
}

// ==========================================
// LAYER 2: SUBSCRIPTIONS & FEATURE GATING
// ==========================================

export interface Feature {
  id: string;
  feature_key: string;
  feature_name: string;
  module_category: string;
}

export interface PlanFeature {
  id: string;
  plan: string;
  feature: string;
  feature_key: string;
  feature_name: string;
  module_category: string;
  is_enabled: boolean;
  usage_limit: number | null;
}

export interface SubscriptionPlan {
  id: string;
  plan_name: string;
  plan_code: string;
  monthly_price: string;
  yearly_price: string;
  max_users: number;
  max_branches: number;
  is_active: boolean;
  plan_features: PlanFeature[];
}

export type BillingCycle = 'MONTHLY' | 'YEARLY';
export type SubscriptionStatus = 'TRIAL' | 'ACTIVE' | 'PAST_DUE' | 'EXPIRED' | 'CANCELLED';

export interface TenantSubscription {
  id: string;
  tenant: string;
  tenant_name?: string;
  plan: string;
  plan_name: string;
  plan_code: string;
  billing_cycle: BillingCycle;
  status: SubscriptionStatus;
  start_date: string;
  end_date: string;
  auto_renew: boolean;
  is_currently_active: boolean;
}

export type PaymentGateway =
  | 'SSLCOMMERZ'
  | 'EPS'
  | 'BKASH'
  | 'NAGAD'
  | 'AAMARPAY'
  | 'SHURJOPAY'
  | 'UDDOKTAPAY'
  | 'STRIPE'
  | 'BANK_TRANSFER'
  | 'MANUAL';
export type InvoicePaymentStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';

export interface PaymentGatewayRecord {
  id: string;
  scope: 'PLATFORM' | 'STORE';
  tenant: string | null;
  provider: string;
  display_name: string;
  mode: 'sandbox' | 'live';
  is_active: boolean;
  is_default: boolean;
  supported_currencies: string[];
  notes: string;
  last_tested_at: string | null;
  last_test_status: string;
  last_test_message: string;
  public_credentials: Record<string, string>;
  configured_fields: string[];
  is_configured: boolean;
  webhook_url: string;
  ipn_url: string;
}

export interface PublicPaymentGateway {
  id: string;
  provider: string;
  display_name: string;
  mode: 'sandbox' | 'live';
  is_default: boolean;
  supported_currencies: string[];
  manual_instructions?: string;
}

export interface SubscriptionInvoice {
  id: string;
  tenant: string;
  tenant_name?: string;
  tenant_slug?: string;
  subscription: string;
  plan_name?: string;
  plan_code?: string;
  billing_cycle?: BillingCycle;
  subscription_status?: SubscriptionStatus;
  invoice_number: string;
  amount: string;
  payment_gateway: PaymentGateway;
  transaction_ref: string;
  gateway_session_id?: string;
  payment_status: InvoicePaymentStatus;
  paid_at: string | null;
  created_at?: string | null;
}

// ==========================================
// LAYER 3: PHARMACY STOCK, RACKS & POS
// ==========================================

export interface Rack {
  id: string;
  tenant: string;
  branch: string;
  rack_code: string;
  shelf_level: string;
  box_bin_code: string;
  zone_label: string;
  location_label: string;
}

export interface Supplier {
  id: string;
  tenant: string;
  company_name: string;
  contact_person: string;
  phone: string;
  address: string;
}

export interface MedicineCategory {
  id: string;
  tenant: string;
  name: string;
  description: string;
  is_active: boolean;
  created_at: string;
}

export type MedicineStockStatus = 'OUT_OF_STOCK' | 'LOW_STOCK' | 'IN_STOCK';

export interface Medicine {
  id: string;
  tenant: string;
  category?: string | null;
  category_name?: string | null;
  brand_name: string;
  generic_name: string;
  strength: string;
  dosage_form: string;
  manufacturer: string;
  barcode: string | null;
  reorder_threshold: number;
  requires_prescription: boolean;
  total_available_qty?: number;
  stock_status?: MedicineStockStatus;
}

export interface StockBatch {
  id: string;
  tenant: string;
  branch: string;
  medicine: string;
  medicine_name: string;
  generic_name: string;
  rack: string | null;
  rack_location: string | null;
  rack_zone: string | null;
  supplier: string | null;
  supplier_name: string | null;
  batch_number: string;
  initial_qty: number;
  available_qty: number;
  purchase_price: string;
  selling_price: string;
  mfg_date: string | null;
  expiry_date: string;
  is_expired: boolean;
}

export type SalesPaymentMethod =
  | 'CASH'
  | 'CARD'
  | 'MOBILE_BANKING'
  | 'BANK_TRANSFER'
  | 'INSURANCE'
  | 'MIXED';
export type SalesPaymentStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'REFUNDED' | 'CANCELLED';

export interface SaleItem {
  id: string;
  tenant: string;
  sale_order: string;
  batch: string;
  medicine_name: string;
  batch_number: string;
  rack_location: string | null;
  quantity: number;
  unit_price: string;
  line_total: string;
}

export type OrderFulfillmentStatus =
  | 'PENDING'
  | 'CONFIRMED'
  | 'PACKING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface OrderTrackingStep {
  step: string;
  status: 'completed' | 'active' | 'pending' | 'cancelled';
  note: string;
}

export interface SalesOrder {
  id: string;
  tenant: string;
  branch: string;
  branch_name?: string;
  patient: string | null;
  patient_name?: string;
  prescription: string | null;
  e_prescription: string | null;
  cashier_user: string | null;
  cashier_name?: string;
  invoice_no: string;
  order_source?: 'ONLINE' | 'COUNTER';
  subtotal: string;
  discount_amount: string;
  tax_amount: string;
  net_total: string;
  paid_amount?: string;
  due_amount?: string;
  payment_method: SalesPaymentMethod;
  payment_status: SalesPaymentStatus;
  payment_breakdown?: Record<string, number | string>;
  fulfillment_status?: OrderFulfillmentStatus;
  fulfillment_status_label?: string;
  delivery_note?: string;
  status_updated_at?: string | null;
  tracking_timeline?: OrderTrackingStep[];
  returned_total?: string;
  returned_qty_by_item?: Record<string, number>;
  created_at: string;
  line_items: SaleItem[];
}

export type RefundMethod = 'CASH' | 'CARD' | 'MOBILE_BANKING' | 'BANK_TRANSFER' | 'STORE_CREDIT';

export interface SalesReturnItem {
  id: string;
  sale_item: string;
  batch: string;
  medicine_name: string;
  batch_number: string;
  rack_location: string | null;
  quantity: number;
  unit_price: string;
  line_refund: string;
  restocked: boolean;
}

export interface SalesReturn {
  id: string;
  tenant: string;
  branch: string;
  branch_name?: string;
  sale_order: string;
  invoice_no: string;
  patient_name?: string;
  processed_by?: string | null;
  processed_by_name?: string;
  credit_note_no: string;
  reason: string;
  refund_method: RefundMethod;
  restock_items: boolean;
  total_refund: string;
  created_at: string;
  line_items: SalesReturnItem[];
}

export type StockAdjustmentType =
  | 'DAMAGED'
  | 'EXPIRED'
  | 'LOST'
  | 'SUPPLIER_RETURN'
  | 'RECOUNT_IN'
  | 'RECOUNT_OUT';

export interface StockAdjustment {
  id: string;
  tenant: string;
  branch: string;
  branch_name?: string;
  batch: string;
  medicine_name: string;
  generic_name?: string;
  batch_number: string;
  supplier: string | null;
  supplier_name?: string | null;
  adjusted_by?: string | null;
  adjusted_by_name?: string;
  adjustment_type: StockAdjustmentType;
  quantity: number;
  unit_cost: string;
  total_loss_value: string;
  debit_note_no: string;
  reason: string;
  created_at: string;
}

export type StockTransferStatus = 'REQUESTED' | 'DISPATCHED' | 'RECEIVED' | 'CANCELLED';

export interface StockTransfer {
  id: string;
  tenant: string;
  transfer_no: string;
  source_branch: string;
  source_branch_name: string;
  destination_branch: string;
  destination_branch_name: string;
  source_batch: string;
  destination_batch: string | null;
  batch_number: string;
  medicine: string;
  medicine_name: string;
  quantity: number;
  status: StockTransferStatus;
  notes: string;
  requested_by?: string | null;
  dispatched_by?: string | null;
  received_by?: string | null;
  requested_at: string;
  dispatched_at: string | null;
  received_at: string | null;
}

// ==========================================
// LAYER 4: PATIENTS, PRESCRIPTIONS & TELEMEDICINE
// ==========================================

export interface DoseSchedulePrefs {
  breakfast_time: string;
  lunch_time: string;
  dinner_time: string;
  before_meal_offset_mins: number;
  after_meal_offset_mins: number;
  grace_window_mins: number;
  auto_miss_enabled: boolean;
  auto_notify_enabled: boolean;
}

export interface DoseScheduleEvaluation {
  auto_missed_count: number;
  reminders_created: number;
  evaluated_at: string;
}

export interface PatientAccount {
  id: string;
  phone: string;
  email: string | null;
  is_verified: boolean;
  dose_schedule_prefs?: DoseSchedulePrefs;
  created_at: string;
}

export type Gender = 'MALE' | 'FEMALE' | 'OTHER' | '';
export type BloodGroup = 'A+' | 'A-' | 'B+' | 'B-' | 'AB+' | 'AB-' | 'O+' | 'O-' | '';

export interface PatientMedicalProfile {
  id: string;
  tenant?: string;
  patient?: string;
  drug_allergies: string;
  chronic_conditions: string;
  current_medications: string;
  emergency_notes: string;
  updated_at: string;
}

export interface Patient {
  id: string;
  tenant: string;
  patient_account: string | null;
  full_name: string;
  phone: string;
  gender: Gender;
  date_of_birth: string | null;
  blood_group: BloodGroup;
  address: string;
  registered_at: string;
  medical_profile: PatientMedicalProfile | null;
}

export type VerificationStatus = 'PENDING' | 'VERIFIED' | 'REJECTED' | 'EXPIRED';

export interface Prescription {
  id: string;
  tenant: string;
  patient: string;
  patient_name: string;
  uploaded_by_user: string | null;
  uploaded_by_name: string | null;
  doctor_name: string;
  hospital_or_chamber: string;
  prescription_date: string | null;
  file_url: string;
  verification_status: VerificationStatus;
  pharmacist_notes: string;
}

export type ConsultationMode = 'VIDEO' | 'AUDIO' | 'CHAT' | 'IN_PERSON';
export type BookingStatus =
  | 'PENDING'
  | 'SCHEDULED'
  | 'CONFIRMED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'NO_SHOW';

export interface TelemedicineAppointment {
  id: string;
  tenant: string;
  branch: string | null;
  branch_name: string | null;
  patient: string;
  patient_name: string;
  doctor_user: string;
  doctor_name: string;
  doctor_specialty?: string;
  scheduled_at: string;
  duration_minutes: number;
  consultation_mode: ConsultationMode;
  meeting_room_url: string;
  consultation_fee: string;
  payment_gateway?: string;
  payment_status?: 'UNPAID' | 'PAID' | 'REFUNDED';
  transaction_ref?: string;
  booking_status: BookingStatus;
  doctor_note?: string;
  patient_note?: string;
}

export interface DoctorAvailabilitySlot {
  time: string;
  label: string;
  iso: string;
  is_free: boolean;
}

export interface DoctorAvailabilityResponse {
  doctor: {
    id: string;
    full_name: string;
    email: string;
    phone?: string;
    branch_name?: string | null;
    user_type: string;
    is_active: boolean;
    specialty?: string;
    qualification?: string;
    experience_years?: number;
    consultation_fee?: string;
    bio?: string;
    available_days?: string;
    slot_start_hour?: number;
    slot_end_hour?: number;
  };
  date: string;
  weekday: string;
  is_available_day: boolean;
  slots: DoctorAvailabilitySlot[];
}

export type FulfillmentStatus = 'PENDING' | 'PARTIALLY_FULFILLED' | 'FULFILLED' | 'CANCELLED';

export interface EPrescriptionItem {
  id: string;
  tenant?: string;
  e_prescription?: string;
  medicine: string | null;
  medicine_name_text: string;
  dosage_schedule: string;
  duration_days: number;
  total_quantity: number;
  meal_instruction: string;
}

export interface EPrescriptionTest {
  id: string;
  test_name: string;
  instructions: string;
  is_completed: boolean;
  report_url?: string;
  result_notes?: string;
  completed_at?: string | null;
}

export interface EPrescriptionNotepadPageItem {
  medicine: string | null;
  medicine_name_text: string;
  dosage_schedule: string;
  meal_instruction: string;
  duration_text: string;
  total_quantity: number;
}

export interface EPrescriptionNotepadPageTest {
  test_name: string;
  instructions: string;
  is_completed?: boolean;
}

export interface EPrescriptionNotepadPage {
  complaints?: string[];
  vitals_bp?: string;
  vitals_pulse?: string;
  vitals_temp?: string;
  vitals_spo2?: string;
  diagnosis?: string;
  investigations?: EPrescriptionNotepadPageTest[];
  general_advice?: string;
  items?: EPrescriptionNotepadPageItem[];
}

export interface EPrescriptionNotepadMeta {
  doctor_name?: string;
  doctor_header_lines?: string;
  date_text?: string;
  reference_no?: string;
  patient_name?: string;
  patient_gender?: string;
  patient_age?: string;
  patient_weight?: string;
  patient_blood?: string;
  vitals_bp?: string;
  vitals_pulse?: string;
  vitals_temp?: string;
  vitals_spo2?: string;
  follow_up_text?: string;
  footer_text?: string;
  pages?: EPrescriptionNotepadPage[];
}

export interface EPrescription {
  id: string;
  tenant: string;
  pharmacy_name?: string;
  appointment: string | null;
  patient: string;
  patient_name: string;
  patient_gender?: string;
  patient_dob?: string | null;
  patient_age?: string;
  patient_weight?: string;
  doctor_user: string;
  doctor_name: string;
  doctor_qualification?: string;
  doctor_specialty?: string;
  doctor_header_note?: string;
  reference_code?: string;
  chief_complaints: string;
  diagnosis: string;
  general_advice: string;
  follow_up_note?: string;
  next_visit_date: string | null;
  notepad_meta?: EPrescriptionNotepadMeta;
  fulfillment_status: FulfillmentStatus;
  issued_at: string;
  items: EPrescriptionItem[];
  tests?: EPrescriptionTest[];
}

export type ReminderChannel = 'SMS' | 'EMAIL' | 'WHATSAPP' | 'PUSH';
export type ReminderStatus = 'SCHEDULED' | 'SENT' | 'COMPLETED' | 'CANCELLED' | 'FAILED';

export interface RefillReminder {
  id: string;
  tenant: string;
  patient: string;
  patient_name: string;
  medicine: string;
  medicine_name: string;
  next_refill_date: string;
  channel: ReminderChannel;
  reminder_status: ReminderStatus;
}

export type DoseSlot = 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT';
export type DoseStatus = 'TAKEN' | 'MISSED' | 'SKIPPED';
export type CourseStatus = 'ACTIVE' | 'COMPLETED' | 'STOPPED';
export type SmartNotificationType =
  | 'COURSE_REFILL'
  | 'DOSE_REMINDER'
  | 'ORDER_UPDATE'
  | 'RX_VERIFIED'
  | 'APPOINTMENT_BOOKED'
  | 'APPOINTMENT_CONFIRMED'
  | 'ERX_ISSUED'
  | 'CHAT_MESSAGE'
  | 'SUBSCRIPTION_PAYMENT'
  | 'PAYMENT_RECEIVED'
  | 'TENANT_REGISTERED'
  | 'SAAS_ALERT'
  | 'GENERAL';

export interface MedicationDoseLog {
  id: string;
  tenant: string;
  patient: string;
  course: string;
  dose_date: string;
  dose_slot: DoseSlot;
  status: DoseStatus;
  notes: string;
  logged_at: string;
}

export interface MedicationCourse {
  id: string;
  tenant: string;
  patient: string;
  patient_name: string;
  e_prescription_item?: string | null;
  medicine: string | null;
  medicine_name: string;
  dosage_schedule: string;
  meal_instruction?: string;
  prescribed_days: number;
  dispensed_days: number;
  remaining_days: number;
  notify_on_day: number;
  next_notification_date: string;
  start_date: string;
  status: CourseStatus;
  taken_count: number;
  missed_count: number;
  adherence_pct?: number | null;
  dose_logs: MedicationDoseLog[];
  created_at: string;
}

export interface SmartNotification {
  id: string;
  tenant: string | null;
  tenant_name?: string;
  patient: string | null;
  patient_name: string;
  recipient_user?: string | null;
  target_audience?: 'PATIENT' | 'DOCTOR' | 'STAFF' | 'SUPER_ADMIN';
  course: string | null;
  notification_type: SmartNotificationType;
  title: string;
  message: string;
  scheduled_for: string;
  channel: 'IN_APP' | 'SMS' | 'WHATSAPP' | 'EMAIL';
  is_read: boolean;
  sent_at: string | null;
  created_at: string;
}

export interface ChatThread {
  room_id: string;
  tenant_id: string;
  pharmacy_name: string;
  patient_id: string;
  patient_name: string;
  patient_phone: string;
  doctor_id: string;
  doctor_name: string;
  doctor_specialty?: string;
  last_message: string;
  last_sender_type: 'PATIENT' | 'DOCTOR' | 'STAFF' | null;
  last_message_at: string | null;
  unread_count: number;
}

export interface ChatMessage {
  id: string;
  room_id: string;
  tenant: string;
  patient: string;
  patient_name: string;
  doctor_user: string;
  doctor_name: string;
  appointment?: string | null;
  sender_type: 'PATIENT' | 'DOCTOR' | 'STAFF';
  sender_user?: string | null;
  sender_patient_account?: string | null;
  sender_name: string;
  body: string;
  is_read: boolean;
  read_at?: string | null;
  created_at: string;
}

export interface ReminderTriggerResult {
  queued: boolean;
  dose_reminders?: {
    slot: string;
    date: string;
    checked_courses: number;
    skipped_taken: number;
    created_count: number;
  };
  course_refill?: {
    date: string;
    created_count: number;
  };
  due_refills?: {
    date: string;
    dispatched_count: number;
  };
  upcoming_appointments?: {
    window_minutes: number;
    created_count: number;
  };
  tasks?: Record<string, string>;
}

export interface SuperAdminSubscriber {
  tenant_id: string;
  pharmacy_name: string;
  slug_subdomain: string;
  owner_name: string;
  owner_email: string;
  drug_license_no: string;
  account_status: TenantAccountStatus;
  subscription_id: string | null;
  plan_id: string | null;
  plan_name: string;
  plan_code: string;
  billing_cycle: BillingCycle;
  subscription_status: string;
  start_date: string | null;
  end_date: string | null;
  active_users: number;
  max_users: number;
  active_branches: number;
  max_branches: number;
  total_paid: string;
  pending_amount: string;
}

export interface SuperAdminOverview {
  counts: {
    tenants: number;
    active_tenants: number;
    trial_tenants?: number;
    suspended_tenants?: number;
    branches: number;
    doctors: number;
    categories: number;
    medicines: number;
    patients: number;
    total_orders?: number;
    active_courses?: number;
    smart_notifications?: number;
    audit_logs?: number;
    sales_revenue: string;
    subscription_revenue: string;
    pending_subscription_revenue?: string;
  };
  commerce_overview?: {
    total_purchase_value: string;
    current_stock_cost_value: string;
    current_stock_retail_value: string;
    total_sales_revenue: string;
    total_orders: number;
    subscription_paid: string;
    subscription_pending: string;
  };
  subscribers?: SuperAdminSubscriber[];
  categories: {
    id: string;
    name: string;
    tenant_name: string;
    medicine_count?: number;
    is_active: boolean;
  }[];
  doctors: {
    id: string;
    full_name: string;
    email: string;
    phone?: string;
    tenant_name: string;
    branch_name: string | null;
    appointments_count?: number;
    erx_count?: number;
  }[];
  recent_orders: {
    id: string;
    invoice_no: string;
    tenant_name: string;
    branch_name: string;
    net_total: string;
    payment_method: string;
    created_at: string;
  }[];
  recent_subscription_invoices?: {
    id: string;
    invoice_number: string;
    tenant_id: string;
    tenant_name: string;
    plan_name: string;
    billing_cycle: BillingCycle;
    amount: string;
    payment_gateway: PaymentGateway;
    transaction_ref: string;
    payment_status: InvoicePaymentStatus;
    paid_at: string | null;
    created_at: string | null;
  }[];
  recent_audit_logs?: {
    id: string;
    tenant_name: string;
    user_name: string;
    action_type: string;
    entity_name: string;
    change_details: Record<string, unknown>;
    created_at: string;
  }[];
  system_health?: {
    database_status: string;
    auth_engine: string;
    total_models: number;
    revoked_tokens_count: number;
    total_users: number;
    total_super_admins: number;
    server_time: string;
  };
}

export interface ResolvedTenantWorkspace {
  tenant: Pick<
    Tenant,
    'id' | 'pharmacy_name' | 'slug_subdomain' | 'account_status' | 'logo_url' | 'tagline'
  > & {
    owner_phone?: string;
    drug_license_no?: string;
  };
  branches: Branch[];
  doctors: {
    id: string;
    full_name: string;
    branch: string | null;
    branch_name?: string | null;
    specialty?: string;
    qualification?: string;
    experience_years?: number;
    consultation_fee?: string;
    available_days?: string;
    bio?: string;
    slot_start_hour?: number;
    slot_end_hour?: number;
  }[];
  categories: MedicineCategory[];
  featured_batches: (StockBatch & {
    medicine_id?: string | null;
    manufacturer?: string | null;
    category_id?: string | null;
    category_name?: string | null;
    strength?: string;
    dosage_form?: string;
    requires_prescription?: boolean;
    branch_name?: string | null;
  })[];
  total_medicines: number;
  active_payment_methods?: {
    provider: string;
    display_name: string;
  }[];
}

export interface DashboardSummaryResponse {
  workspace: {
    id: string;
    pharmacy_name: string;
    slug_subdomain: string;
    tagline?: string;
    account_status: TenantAccountStatus;
    plan_name: string;
    subscription_status: string;
    subscription_end_date: string | null;
  };
  kpis: {
    total_pos_revenue: string;
    today_pos_revenue: string;
    total_orders: number;
    total_medicines: number;
    total_categories: number;
    out_of_stock_count: number;
    low_stock_count: number;
    near_expiry_count: number;
    expired_count: number;
    total_patients: number;
    pending_rx_count: number;
    upcoming_appointments_count: number;
    total_erx_count: number;
    active_courses_count: number;
    unread_smart_notifications_count: number;
    total_branches: number;
    active_staff_count: number;
    doctors_count: number;
  };
  revenue_series: {
    day: string;
    date: string;
    posSales: number;
    teleRx: number;
    cost?: number;
    profit?: number;
    orders: number;
  }[];
  financials?: {
    gross_sales: string;
    net_sales: string;
    today_sales: string;
    total_cogs: string;
    today_cogs: string;
    gross_profit: string;
    today_profit: string;
    profit_margin_pct: number;
    total_discounts: string;
    total_tax: string;
    refunded_loss: string;
    refunded_orders_count: number;
    expired_stock_loss: string;
    near_expiry_at_risk_value: string;
    net_profit_after_loss: string;
    stock_purchase_value: string;
    stock_retail_value: string;
    potential_stock_profit: string;
    total_purchase_investment: string;
    avg_order_value: string;
    unpaid_due_amount: string;
    pending_orders_count: number;
  };
  payment_breakdown?: {
    method: string;
    total: string;
    count: number;
  }[];
  top_medicines?: {
    medicine_id: string;
    medicine_name: string;
    units_sold: number;
    revenue: string;
    cost: string;
    profit: string;
    margin_pct: number;
  }[];
  category_distribution: {
    id: string;
    name: string;
    medicine_count: number;
    available_units: number;
  }[];
  rack_zones: {
    zone: string;
    units: number;
  }[];
  out_of_stock_medicines: Medicine[];
  low_stock_batches: StockBatch[];
  active_courses: MedicationCourse[];
  smart_notifications: SmartNotification[];
  recent_orders: {
    id: string;
    invoice_no: string;
    patient_name: string;
    net_total: string;
    payment_method: string;
    payment_status: string;
    created_at: string;
  }[];
  upcoming_appointments: TelemedicineAppointment[];
}

export interface SuperAdminTenantMedicineBatch {
  id: string;
  batch_number: string;
  branch_name: string;
  rack_label: string;
  supplier_name: string;
  available_qty: number;
  purchase_price: string;
  selling_price: string;
  expiry_date: string;
}

export interface SuperAdminTenantMedicine {
  id: string;
  brand_name: string;
  generic_name: string;
  category_name: string;
  strength: string;
  dosage_form: string;
  manufacturer: string;
  barcode: string;
  reorder_threshold: number;
  requires_prescription: boolean;
  total_available_qty: number;
  batch_count: number;
  earliest_expiry: string | null;
  min_selling_price: string;
  max_selling_price: string;
  stock_status: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK';
  batches: SuperAdminTenantMedicineBatch[];
}

export interface SuperAdminTenantStaffMember {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  user_type: UserType;
  branch_name: string;
  is_active: boolean;
  roles: string[];
  last_login_at: string | null;
}

export interface SuperAdminTenantDoctor extends SuperAdminTenantStaffMember {
  appointments_count: number;
  completed_appointments_count: number;
  erx_count: number;
}

export interface SuperAdminTenantPatient {
  id: string;
  full_name: string;
  phone: string;
  gender: Patient['gender'];
  date_of_birth: string | null;
  blood_group: Patient['blood_group'];
  address: string;
  registered_at: string;
  drug_allergies: string;
  chronic_conditions: string;
  current_medications: string;
  prescriptions_count: number;
  appointments_count: number;
  active_courses_count: number;
  orders_count: number;
  total_spent: string;
}

export interface SuperAdminTenantDetail {
  tenant: {
    id: string;
    pharmacy_name: string;
    slug_subdomain: string;
    owner_name: string;
    owner_email: string;
    owner_phone: string;
    drug_license_no: string;
    logo_url?: string;
    tagline?: string;
    account_status: TenantAccountStatus;
    created_at: string;
  };
  subscription: {
    plan_name: string;
    plan_code: string;
    billing_cycle: BillingCycle;
    status: string;
    start_date: string | null;
    end_date: string | null;
    max_users: number;
    max_branches: number;
    total_paid: string;
    pending_amount: string;
  };
  counts: {
    total_branches: number;
    total_medicines: number;
    total_stock_units: number;
    low_stock_medicines: number;
    out_of_stock_medicines: number;
    near_expiry_batches: number;
    current_stock_cost_value: string;
    current_stock_retail_value: string;
    total_staff: number;
    total_doctors: number;
    total_patients: number;
    total_orders: number;
    total_sales_revenue: string;
    total_appointments: number;
    total_erx: number;
    active_courses: number;
  };
  branches: Branch[];
  medicines: SuperAdminTenantMedicine[];
  staff: SuperAdminTenantStaffMember[];
  doctors: SuperAdminTenantDoctor[];
  patients: SuperAdminTenantPatient[];
  recent_orders: {
    id: string;
    invoice_no: string;
    branch_name: string;
    patient_name: string;
    net_total: string;
    payment_method: string;
    payment_status: string;
    created_at: string;
  }[];
}

// ==========================================
// 2. FINANCIAL, ACCOUNTING & REPORTING TYPES
// ==========================================

export type FinancePeriodKey = 'day' | 'week' | 'month' | 'year' | 'custom';

export interface FinanceWindowMetrics {
  label?: string;
  start_date: string;
  end_date: string;
  gross_sales: string;
  discounts_given: string;
  tax_collected: string;
  net_sales: string;
  sales_returns_total: string;
  net_revenue: string;
  cogs: string;
  gross_profit: string;
  gross_margin_pct: number;
  operating_expenses: string;
  wastage_loss: string;
  total_loss_and_expenses: string;
  net_profit: string;
  net_margin_pct: number;
  is_profitable: boolean;
  orders_count: number;
  avg_order_value: string;
  saas_subscription_revenue: string;
  supplier_payable_due?: string;
  patient_baki_due?: string;
}

export interface FinanceSeriesPoint {
  label: string;
  date: string;
  revenue: number;
  cogs: number;
  expenses: number;
  wastage: number;
  profit: number;
  loss: number;
  net_profit: number;
  orders: number;
}

export interface FinanceMedicineMargin {
  medicine_id: string;
  medicine_name: string;
  generic_name: string;
  category_name: string;
  units_sold: number;
  revenue: string;
  cogs: string;
  gross_profit: string;
  margin_pct: number;
}

export interface FinanceCategoryMargin {
  category_id: string;
  category_name: string;
  units_sold: number;
  revenue: string;
  cogs: string;
  gross_profit: string;
  margin_pct: number;
}

export interface FinanceTaxSummary {
  orders_count: number;
  gross_taxable_sales: string;
  total_discounts: string;
  total_tax_collected: string;
  effective_tax_rate_pct: number;
  net_sales_incl_tax: string;
  by_payment_method: {
    method: string;
    total: string;
    tax: string;
    count: number;
  }[];
}

export interface FinanceTenantBreakdownRow {
  tenant_id: string;
  pharmacy_name: string;
  slug_subdomain: string;
  sales: string;
  cogs: string;
  expenses: string;
  wastage: string;
  net_profit: string;
  is_profitable: boolean;
  orders_count: number;
  saas_paid: string;
}

export interface SaasWindowMetrics {
  label?: string;
  start_date: string;
  end_date: string;
  paid_revenue: string;
  refunded_loss: string;
  pending_amount: string;
  failed_amount: string;
  net_profit: string;
  paid_invoices_count: number;
  pending_invoices_count: number;
  refunded_invoices_count: number;
  new_subscriptions_count: number;
}

export interface SaasPeriodSummary extends SaasWindowMetrics {
  active_subscribers_count: number;
  trial_subscribers_count: number;
  suspended_tenants_count: number;
  total_tenants_count: number;
  mrr_estimate: string;
  arr_estimate: string;
  collection_rate_pct: number;
}

export interface SaasSeriesPoint {
  label: string;
  date: string;
  paid_revenue: number;
  pending_amount: number;
  refunded_loss: number;
  net_profit: number;
  invoices_count: number;
}

export interface SaasPlanRevenueRow {
  plan_id: string;
  plan_name: string;
  plan_code: string;
  active_count: number;
  paid_revenue: number;
  pending_amount: number;
  invoices_count: number;
}

export interface SaasGatewayRevenueRow {
  gateway: string;
  paid_revenue: string;
  count: number;
}

export interface SaasSubscriberRevenueRow {
  tenant_id: string;
  pharmacy_name: string;
  slug_subdomain: string;
  plan_name: string;
  billing_cycle: string;
  subscription_status: string;
  paid_revenue: string;
  pending_amount: string;
  refunded_loss: string;
  net_profit: string;
  invoices_count: number;
}

export interface SaasAnalyticsBlock {
  period: FinancePeriodKey;
  start_date: string;
  end_date: string;
  benchmarks: {
    day: SaasWindowMetrics;
    week: SaasWindowMetrics;
    month: SaasWindowMetrics;
    year: SaasWindowMetrics;
  };
  period_summary: SaasPeriodSummary;
  series: SaasSeriesPoint[];
  revenue_by_plan: SaasPlanRevenueRow[];
  revenue_by_gateway: SaasGatewayRevenueRow[];
  subscriber_breakdown: SaasSubscriberRevenueRow[];
}

export interface FinanceSummaryResponse {
  scope: 'platform' | 'tenant';
  pharmacy_name: string;
  period: FinancePeriodKey;
  start_date: string;
  end_date: string;
  selected_tenant_id: string | null;
  selected_branch_id: string | null;
  benchmarks: {
    day: FinanceWindowMetrics;
    week: FinanceWindowMetrics;
    month: FinanceWindowMetrics;
    year: FinanceWindowMetrics;
  };
  period_pnl: FinanceWindowMetrics;
  series: FinanceSeriesPoint[];
  margin_by_medicine: FinanceMedicineMargin[];
  margin_by_category: FinanceCategoryMargin[];
  tax_summary: FinanceTaxSummary;
  expense_by_category: {
    category: string;
    label: string;
    total: string;
    count: number;
  }[];
  tenant_breakdown: FinanceTenantBreakdownRow[];
  saas_analytics?: SaasAnalyticsBlock | null;
  tenants: { id: string; pharmacy_name: string; slug_subdomain: string }[];
  branches: { id: string; branch_name: string; branch_code: string; tenant: string }[];
}

export type OperatingExpenseCategory =
  | 'RENT'
  | 'UTILITIES'
  | 'SALARIES'
  | 'SUPPLIES'
  | 'MAINTENANCE'
  | 'MARKETING'
  | 'TRANSPORT'
  | 'OTHER';

export interface OperatingExpense {
  id: string;
  tenant: string;
  tenant_name?: string;
  branch: string | null;
  branch_name?: string;
  category: OperatingExpenseCategory;
  category_label?: string;
  title: string;
  amount: string;
  expense_date: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_BANKING' | 'CARD';
  reference_no: string;
  notes: string;
  recorded_by?: string | null;
  recorded_by_name?: string;
  created_at: string;
}

export interface OperatingExpenseListResponse {
  count: number;
  total_amount: string;
  by_category: { category: string; label: string; total: string }[];
  results: OperatingExpense[];
}

export interface SupplierPayment {
  id: string;
  tenant: string;
  supplier: string;
  supplier_name?: string;
  supplier_invoice: string;
  invoice_no?: string;
  amount: string;
  payment_method: 'CASH' | 'BANK_TRANSFER' | 'MOBILE_BANKING' | 'CARD' | 'CHEQUE';
  payment_date: string;
  reference_no: string;
  notes: string;
  paid_by?: string | null;
  paid_by_name?: string;
  created_at: string;
}

export interface SupplierInvoice {
  id: string;
  tenant: string;
  tenant_name?: string;
  branch: string | null;
  branch_name?: string;
  supplier: string;
  supplier_name?: string;
  supplier_phone?: string;
  stock_batch?: string | null;
  invoice_no: string;
  invoice_date: string;
  due_date: string;
  total_amount: string;
  paid_amount: string;
  due_amount: string;
  status: 'UNPAID' | 'PARTIAL' | 'PAID';
  days_overdue: number;
  aging_bucket: 'PAID' | '0-30' | '31-60' | '61-90' | '90+';
  notes: string;
  created_by?: string | null;
  payments: SupplierPayment[];
  created_at: string;
}

export interface SupplierLedgerResponse {
  count: number;
  aging_summary: {
    current_0_30: string;
    days_31_60: string;
    days_61_90: string;
    days_90_plus: string;
    total_payable: string;
    total_invoiced: string;
    total_paid: string;
  };
  supplier_summary: {
    supplier_id: string;
    company_name: string;
    phone: string;
    invoice_count: number;
    total_invoiced: string;
    total_paid: string;
    total_due: string;
  }[];
  results: SupplierInvoice[];
}

export interface PatientDueSummary {
  patient_id: string;
  full_name: string;
  phone: string;
  open_invoices_count: number;
  total_billed: string;
  total_paid: string;
  total_due: string;
  oldest_due_date: string;
}

export interface PatientDueInvoice {
  sale_order_id: string;
  invoice_no: string;
  patient_id: string;
  patient_name: string;
  patient_phone: string;
  branch_name: string;
  net_total: string;
  paid_amount: string;
  due_amount: string;
  payment_status: string;
  created_at: string;
}

export interface PatientDuePayment {
  id: string;
  tenant: string;
  branch: string | null;
  patient: string;
  patient_name?: string;
  sale_order: string;
  invoice_no?: string;
  amount: string;
  payment_method: SalesPaymentMethod;
  payment_date: string;
  reference_no: string;
  notes: string;
  received_by?: string | null;
  received_by_name?: string;
  created_at: string;
}

export interface PatientDueLedgerResponse {
  total_due: string;
  patients_with_due_count: number;
  open_invoices_count: number;
  patients: PatientDueSummary[];
  open_invoices: PatientDueInvoice[];
  recent_payments: PatientDuePayment[];
}

export interface CashierShiftPreview {
  shift_date: string;
  orders_count: number;
  suggested_opening_cash: string;
  cash_sales_total: string;
  card_sales_total: string;
  mobile_sales_total: string;
  baki_due_total: string;
  baki_collected_cash: string;
  cash_refunds_total: string;
  cash_expenses_total: string;
}

export interface CashierShiftClose {
  id: string;
  tenant: string;
  tenant_name?: string;
  branch: string;
  branch_name?: string;
  cashier_user?: string | null;
  cashier_name?: string;
  closed_by?: string | null;
  closed_by_name?: string;
  shift_date: string;
  shift_label: string;
  opening_cash: string;
  cash_sales_total: string;
  card_sales_total: string;
  mobile_sales_total: string;
  baki_due_total: string;
  baki_collected_cash: string;
  cash_refunds_total: string;
  cash_expenses_total: string;
  expected_cash: string;
  actual_cash: string;
  variance: string;
  orders_count: number;
  notes: string;
  closed_at: string;
}

export interface CashierShiftListResponse {
  count: number;
  preview: CashierShiftPreview | null;
  results: CashierShiftClose[];
}
