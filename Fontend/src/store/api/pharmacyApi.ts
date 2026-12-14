import { createApi, type BaseQueryFn } from '@reduxjs/toolkit/query/react';
import { AxiosError } from 'axios';

import { apiClient, extractApiError } from '@/lib/api';
import {
  SEED_APPOINTMENTS,
  SEED_AUDIT_LOGS,
  SEED_BRANCHES,
  SEED_E_PRESCRIPTIONS,
  SEED_FEATURES,
  SEED_MEDICATION_COURSES,
  SEED_MEDICINES,
  SEED_MEDICINE_CATEGORIES,
  SEED_PATIENTS,
  SEED_PERMISSIONS,
  SEED_PLANS,
  SEED_PRESCRIPTIONS,
  SEED_RACKS,
  SEED_REFILL_REMINDERS,
  SEED_ROLES,
  SEED_SALES_ORDERS,
  SEED_SMART_NOTIFICATIONS,
  SEED_STOCK_BATCHES,
  SEED_SUBSCRIPTION_INVOICES,
  SEED_SUPPLIERS,
  SEED_TENANTS,
  SEED_TENANT_SUBSCRIPTIONS,
  SEED_USERS,
} from '@/lib/mock-data';
import { daysUntilExpiry } from '@/lib/utils';
import type { AuthActorType, AuthSessionPayload } from '@/store/slices/authSlice';
import type {
  AuditLog,
  Branch,
  CashierShiftClose,
  CashierShiftListResponse,
  ChatMessage,
  ChatThread,
  DashboardSummaryResponse,
  DoctorAvailabilityResponse,
  DoseScheduleEvaluation,
  DoseSchedulePrefs,
  DoseSlot,
  DoseStatus,
  EPrescription,
  EPrescriptionNotepadMeta,
  FinancePeriodKey,
  FinanceSummaryResponse,
  MedicationCourse,
  MedicationDoseLog,
  Medicine,
  MedicineCategory,
  OperatingExpense,
  OperatingExpenseCategory,
  OperatingExpenseListResponse,
  OrderFulfillmentStatus,
  Patient,
  PatientDueLedgerResponse,
  PaymentGateway,
  PaymentGatewayRecord,
  Permission,
  PlanFeature,
  Prescription,
  PublicPaymentGateway,
  Rack,
  RefillReminder,
  RefundMethod,
  ReminderTriggerResult,
  ResolvedTenantWorkspace,
  Role,
  SalesOrder,
  SalesPaymentMethod,
  SalesReturn,
  SmartNotification,
  StockAdjustment,
  StockAdjustmentType,
  StockBatch,
  StockTransfer,
  StockTransferStatus,
  SubscriptionInvoice,
  SubscriptionPlan,
  SuperAdminOverview,
  SuperAdminTenantDetail,
  Supplier,
  SupplierInvoice,
  SupplierLedgerResponse,
  SupplierPayment,
  TelemedicineAppointment,
  Tenant,
  TenantAccountStatus,
  TenantSubscription,
  User,
  VerificationStatus,
} from '@/types/schema';

const DEMO_FALLBACK_LOGIN_ENABLED =
  process.env.NEXT_PUBLIC_ENABLE_DEMO_PRESETS === 'true' ||
  (process.env.NODE_ENV !== 'production' &&
    process.env.NEXT_PUBLIC_ENABLE_DEMO_PRESETS !== 'false');

// In-memory demo store initialized from seed data, used automatically when the
// backend API endpoint is offline or returns 404 during standalone frontend dev.
const demoDb = {
  tenants: structuredClone(SEED_TENANTS) as Tenant[],
  branches: structuredClone(SEED_BRANCHES) as Branch[],
  roles: structuredClone(SEED_ROLES) as Role[],
  permissions: structuredClone(SEED_PERMISSIONS) as Permission[],
  users: structuredClone(SEED_USERS) as User[],
  auditLogs: structuredClone(SEED_AUDIT_LOGS) as AuditLog[],
  plans: structuredClone(SEED_PLANS) as SubscriptionPlan[],
  tenantSubscriptions: structuredClone(SEED_TENANT_SUBSCRIPTIONS) as TenantSubscription[],
  subscriptionInvoices: structuredClone(SEED_SUBSCRIPTION_INVOICES) as SubscriptionInvoice[],
  racks: structuredClone(SEED_RACKS) as Rack[],
  suppliers: structuredClone(SEED_SUPPLIERS) as Supplier[],
  medicineCategories: structuredClone(SEED_MEDICINE_CATEGORIES) as MedicineCategory[],
  medicines: structuredClone(SEED_MEDICINES) as Medicine[],
  stockBatches: structuredClone(SEED_STOCK_BATCHES) as StockBatch[],
  salesOrders: structuredClone(SEED_SALES_ORDERS) as SalesOrder[],
  salesReturns: [] as SalesReturn[],
  stockAdjustments: [] as StockAdjustment[],
  stockTransfers: [] as StockTransfer[],
  patients: structuredClone(SEED_PATIENTS) as Patient[],
  prescriptions: structuredClone(SEED_PRESCRIPTIONS) as Prescription[],
  appointments: structuredClone(SEED_APPOINTMENTS) as TelemedicineAppointment[],
  ePrescriptions: structuredClone(SEED_E_PRESCRIPTIONS) as EPrescription[],
  medicationCourses: structuredClone(SEED_MEDICATION_COURSES) as MedicationCourse[],
  smartNotifications: structuredClone(SEED_SMART_NOTIFICATIONS) as SmartNotification[],
  refillReminders: structuredClone(SEED_REFILL_REMINDERS) as RefillReminder[],
};

export interface LoginPayload {
  actor_type: AuthActorType;
  email: string;
  password: string;
  tenant_slug?: string;
}

export interface RegisterTenantPayload {
  pharmacy_name: string;
  slug_subdomain: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  drug_license_no?: string;
  password: string;
  plan_code?: string;
}

export interface CreateTenantPayload {
  pharmacy_name: string;
  slug_subdomain: string;
  owner_name: string;
  owner_email: string;
  owner_phone: string;
  drug_license_no: string;
  account_status: TenantAccountStatus;
}

export interface CreateStockBatchPayload {
  tenant: string;
  branch: string;
  medicine: string;
  rack: string;
  supplier: string;
  batch_number: string;
  initial_qty: number;
  available_qty: number;
  purchase_price: number;
  selling_price: number;
  mfg_date: string;
  expiry_date: string;
}

export interface CreateSalesOrderPayload {
  tenant: string;
  branch: string;
  patient: string | null;
  prescription?: string | null;
  e_prescription: string | null;
  cashier_user: string;
  discount_amount: number;
  tax_amount: number;
  payment_method: SalesPaymentMethod;
  payment_status?: 'PAID' | 'PARTIAL' | 'PENDING';
  paid_amount?: number;
  payment_breakdown?: Record<string, number>;
  items: { batch: string; quantity: number }[];
}

export interface CreateSalesReturnPayload {
  tenant: string;
  sale_order: string;
  reason?: string;
  refund_method: RefundMethod;
  restock_items: boolean;
  items: { sale_item: string; quantity: number }[];
}

export interface CreateStockAdjustmentPayload {
  tenant: string;
  batch: string;
  supplier?: string | null;
  adjustment_type: StockAdjustmentType;
  quantity: number;
  debit_note_no?: string;
  reason?: string;
}

export interface CreateStockTransferPayload {
  tenant: string;
  source_branch: string;
  destination_branch: string;
  source_batch: string;
  quantity: number;
  notes?: string;
}

export interface InventoryAlertsResponse {
  expired: StockBatch[];
  expiring_30_days: StockBatch[];
  expiring_60_days: StockBatch[];
  low_stock: StockBatch[];
}

export interface PatientPortalOverview {
  account: {
    id: string;
    phone: string;
    email: string | null;
    is_verified: boolean;
    dose_schedule_prefs?: DoseSchedulePrefs;
  };
  profiles: Patient[];
  prescriptions: Prescription[];
  appointments: TelemedicineAppointment[];
  e_prescriptions: EPrescription[];
  refill_reminders: RefillReminder[];
  courses: MedicationCourse[];
  notifications: SmartNotification[];
  available_batches: StockBatch[];
  sales_orders: SalesOrder[];
  doctors: {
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
  }[];
  store_payment_gateways?: PublicPaymentGateway[];
}

export interface CreatePatientPayload {
  tenant: string;
  full_name: string;
  phone: string;
  gender: Patient['gender'];
  date_of_birth: string;
  blood_group: Patient['blood_group'];
  address: string;
  medical_profile: {
    drug_allergies: string;
    chronic_conditions: string;
    current_medications: string;
    emergency_notes: string;
  };
}

export interface VerifyPrescriptionPayload {
  id: string;
  verification_status: VerificationStatus;
  pharmacist_notes: string;
}

export interface CreateEPrescriptionPayload {
  tenant: string;
  appointment: string | null;
  patient: string;
  doctor_user: string;
  chief_complaints: string;
  diagnosis: string;
  general_advice: string;
  next_visit_date: string | null;
  reference_code?: string;
  patient_age?: string;
  patient_weight?: string;
  doctor_header_note?: string;
  follow_up_note?: string;
  notepad_meta?: EPrescriptionNotepadMeta;
  items: {
    medicine: string | null;
    medicine_name_text: string;
    dosage_schedule: string;
    duration_days: number;
    total_quantity: number;
    meal_instruction: string;
  }[];
  tests?: {
    test_name: string;
    instructions: string;
    is_completed?: boolean;
  }[];
}

export interface UpdateEPrescriptionPayload
  extends Partial<Omit<CreateEPrescriptionPayload, 'tenant'>> {
  id: string;
}

interface PharmacyQueryArgs {
  url: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  params?: Record<string, string | undefined>;
  data?: unknown;
  sameOrigin?: boolean;
  fallback: () => unknown;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UUID_PARAM_KEYS = new Set(['tenant', 'branch', 'patient']);

function sanitizeRequestParams(
  params?: Record<string, string | undefined>
): Record<string, string | undefined> | undefined {
  if (!params) return undefined;
  const cleaned: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(params)) {
    if (!v) continue;
    if (UUID_PARAM_KEYS.has(k) && !UUID_RE.test(v)) continue;
    cleaned[k] = v;
  }
  return cleaned;
}

const pharmacyBaseQuery: BaseQueryFn<PharmacyQueryArgs, unknown, { status?: number; message: string }> =
  async ({ url, method = 'GET', params, data, sameOrigin, fallback }) => {
    try {
      const response = await apiClient.request({
        ...(sameOrigin ? { baseURL: '', withCredentials: true } : {}),
        url,
        method,
        params: sanitizeRequestParams(params),
        data,
      });
      const payload = response.data;
      // Normalize DRF paginated responses (`{ results: [...] }`) automatically,
      // while preserving rich finance summary envelopes (`total_amount`, `aging_summary`, `preview`).
      if (
        method === 'GET' &&
        payload &&
        typeof payload === 'object' &&
        'results' in payload &&
        Array.isArray((payload as { results: unknown[] }).results) &&
        !('total_amount' in payload) &&
        !('aging_summary' in payload) &&
        !('preview' in payload)
      ) {
        return { data: (payload as { results: unknown[] }).results };
      }
      return { data: payload };
    } catch (err) {
      const axiosErr = err instanceof AxiosError ? err : null;
      const status = axiosErr?.response?.status;
      const isPublicEndpoint =
        method === 'GET' &&
        (url.startsWith('/tenants/resolve/') || url === '/health/' || url.startsWith('/health'));
      // Never return mock/demo data on 401/403 or for authenticated endpoints.
      // Offline fallback is allowed ONLY when a public storefront/health endpoint cannot reach the backend.
      if (!axiosErr?.response && isPublicEndpoint) {
        try {
          return { data: fallback() };
        } catch (fallbackErr) {
          return {
            error: {
              status: 400,
              message:
                fallbackErr instanceof Error ? fallbackErr.message : 'Operation failed.',
            },
          };
        }
      }
      return {
        error: {
          status,
          message: extractApiError(err),
        },
      };
    }
  };

export interface RegisterPatientPayload {
  full_name: string;
  phone: string;
  email?: string;
  password: string;
  gender?: string;
  blood_group?: string;
  address?: string;
  tenant_slug?: string;
}

export const pharmacyApi = createApi({
  reducerPath: 'pharmacyApi',
  baseQuery: pharmacyBaseQuery,
  tagTypes: [
    'Tenant',
    'Branch',
    'Role',
    'Permission',
    'User',
    'AuditLog',
    'SubscriptionPlan',
    'TenantSubscription',
    'SubscriptionInvoice',
    'PaymentGateway',
    'Rack',
    'Supplier',
    'MedicineCategory',
    'Medicine',
    'StockBatch',
    'StockAdjustment',
    'StockTransfer',
    'SalesOrder',
    'SalesReturn',
    'InventoryAlerts',
    'Patient',
    'PatientPortal',
    'Prescription',
    'Appointment',
    'EPrescription',
    'MedicationCourse',
    'SmartNotification',
    'RefillReminder',
    'ChatThread',
    'ChatMessage',
    'SuperAdminOverview',
    'DashboardSummary',
    'FinanceSummary',
    'OperatingExpense',
    'SupplierLedger',
    'PatientDue',
    'ShiftClose',
  ],
  endpoints: (builder) => ({
    // ==========================================
    // AUTHENTICATION & TENANT REGISTRATION
    // ==========================================
    login: builder.mutation<AuthSessionPayload, LoginPayload>({
      query: (body) => ({
        url: '/api/auth/login',
        method: 'POST',
        sameOrigin: true,
        data: body,
        fallback: DEMO_FALLBACK_LOGIN_ENABLED
          ? () => {
              const email = body.email.trim().toLowerCase();
              if (body.actor_type === 'SUPER_ADMIN') {
                if (email === 'root@saaspharmacy.test' && body.password === 'Admin@1234') {
                  return {
                    access: `demo-access-admin-${Date.now()}`,
                    refresh: `demo-refresh-admin-${Date.now()}`,
                    actor_type: 'SUPER_ADMIN',
                    user: {
                      id: 'sa-1',
                      full_name: 'Platform Root Admin',
                      email,
                      role_level: 'SUPER_ADMIN',
                    },
                    tenant: null,
                    branch: null,
                    permissions: ['*'],
                    plan_features: [],
                  } satisfies AuthSessionPayload;
                }
                throw new Error('Invalid super admin credentials.');
              }
              if (body.actor_type === 'PATIENT') {
                const pat = demoDb.patients.find((p) => p.phone === body.email.trim());
                if (
                  (email === 'sadia.rahman@patient.test' || pat?.id === 'pat-sadia') &&
                  body.password === 'Patient@1234'
                ) {
                  return {
                    access: `demo-access-patient-${Date.now()}`,
                    refresh: `demo-refresh-patient-${Date.now()}`,
                    actor_type: 'PATIENT',
                    user: { id: 'pa-1', phone: '+8801711000001', email: 'sadia.rahman@patient.test' },
                    tenant: null,
                    branch: null,
                    permissions: [],
                    plan_features: [],
                  } satisfies AuthSessionPayload;
                }
                throw new Error('Invalid patient credentials.');
              }
              const staff = demoDb.users.find(
                (u) =>
                  u.email.toLowerCase() === email &&
                  (!body.tenant_slug ||
                    demoDb.tenants.find((t) => t.id === u.tenant)?.slug_subdomain === body.tenant_slug)
              );
              if (!staff || body.password !== 'Staff@1234') {
                throw new Error('Invalid staff email or password.');
              }
              const tenant = demoDb.tenants.find((t) => t.id === staff.tenant) ?? null;
              const branch = demoDb.branches.find((b) => b.id === staff.branch) ?? null;
              const roleObj = demoDb.roles.find((r) => staff.roles.some((sr) => sr.id === r.id));
              const perms =
                staff.user_type === 'OWNER'
                  ? ['*']
                  : roleObj?.permissions.map((p) => p.permission_key) ?? [];
              return {
                access: `demo-access-staff-${Date.now()}`,
                refresh: `demo-refresh-staff-${Date.now()}`,
                actor_type: 'STAFF',
                user: staff as unknown as Record<string, unknown>,
                tenant: tenant
                  ? {
                      id: tenant.id,
                      pharmacy_name: tenant.pharmacy_name,
                      slug_subdomain: tenant.slug_subdomain,
                      account_status: tenant.account_status,
                    }
                  : null,
                branch: branch
                  ? { id: branch.id, branch_name: branch.branch_name, branch_code: branch.branch_code }
                  : null,
                permissions: perms,
                plan_features: ['pos_billing', 'rack_map', 'multi_branch', 'telemedicine', 'refill_reminders'],
              } satisfies AuthSessionPayload;
            }
          : () => {
              throw new Error('Authentication server is unreachable.');
            },
      }),
    }),

    logout: builder.mutation<{ detail: string }, { refresh?: string | null } | void>({
      query: (body) => ({
        url: '/api/auth/logout',
        method: 'POST',
        sameOrigin: true,
        data: body ?? {},
        fallback: () => ({ detail: 'Logged out successfully.' }),
      }),
    }),

    registerTenant: builder.mutation<AuthSessionPayload, RegisterTenantPayload>({
      query: (body) => ({
        url: '/api/auth/register-tenant',
        method: 'POST',
        sameOrigin: true,
        data: body,
        fallback: () => {
          const tenantId = `t-${Date.now()}`;
          const branchId = `b-${Date.now()}`;
          const userId = `u-${Date.now()}`;
          const newTenant: Tenant = {
            id: tenantId,
            pharmacy_name: body.pharmacy_name,
            slug_subdomain: body.slug_subdomain,
            owner_name: body.owner_name,
            owner_email: body.owner_email,
            owner_phone: body.owner_phone,
            drug_license_no: body.drug_license_no ?? '',
            account_status: 'TRIAL',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          const newBranch: Branch = {
            id: branchId,
            tenant: tenantId,
            branch_name: `${body.pharmacy_name} Main`,
            branch_code: `${body.slug_subdomain.toUpperCase().slice(0, 6)}-01`,
            address: 'Main Branch',
            phone: body.owner_phone,
            is_main_branch: true,
            is_active: true,
          };
          const newUser: User = {
            id: userId,
            tenant: tenantId,
            branch: branchId,
            branch_name: newBranch.branch_name,
            full_name: body.owner_name,
            email: body.owner_email,
            phone: body.owner_phone,
            user_type: 'OWNER',
            is_active: true,
            last_login_at: new Date().toISOString(),
            roles: [{ id: 'role-owner', name: 'Owner' }],
          };
          demoDb.tenants = [newTenant, ...demoDb.tenants];
          demoDb.branches.push(newBranch);
          demoDb.users.push(newUser);
          return {
            access: `demo-access-staff-${Date.now()}`,
            refresh: `demo-refresh-staff-${Date.now()}`,
            actor_type: 'STAFF',
            user: newUser as unknown as Record<string, unknown>,
            tenant: {
              id: newTenant.id,
              pharmacy_name: newTenant.pharmacy_name,
              slug_subdomain: newTenant.slug_subdomain,
              account_status: newTenant.account_status,
            },
            branch: {
              id: newBranch.id,
              branch_name: newBranch.branch_name,
              branch_code: newBranch.branch_code,
            },
            permissions: ['*'],
            plan_features: ['pos_billing', 'rack_map', 'multi_branch', 'telemedicine', 'refill_reminders'],
          } satisfies AuthSessionPayload;
        },
      }),
      invalidatesTags: ['Tenant', 'Branch', 'User'],
    }),

    registerPatient: builder.mutation<AuthSessionPayload, RegisterPatientPayload>({
      query: (body) => ({
        url: '/api/auth/register-patient',
        method: 'POST',
        sameOrigin: true,
        data: body,
        fallback: () => {
          throw new Error('Offline mode cannot register a new patient account.');
        },
      }),
      invalidatesTags: ['Patient', 'PatientPortal'],
    }),

    getMe: builder.query<Omit<AuthSessionPayload, 'access' | 'refresh'>, void>({
      query: () => ({
        url: '/auth/me/',
        fallback: () => ({
          actor_type: 'STAFF',
          user: demoDb.users[0] as unknown as Record<string, unknown>,
          tenant: {
            id: demoDb.tenants[0].id,
            pharmacy_name: demoDb.tenants[0].pharmacy_name,
            slug_subdomain: demoDb.tenants[0].slug_subdomain,
            account_status: demoDb.tenants[0].account_status,
          },
          branch: {
            id: demoDb.branches[0].id,
            branch_name: demoDb.branches[0].branch_name,
            branch_code: demoDb.branches[0].branch_code,
          },
          permissions: ['*'],
          plan_features: ['pos_billing', 'rack_map', 'multi_branch', 'telemedicine', 'refill_reminders'],
        }),
      }),
    }),

    // ==========================================
    // LAYER 1: TENANTS, BRANCHES, RBAC & AUDIT
    // ==========================================
    getTenants: builder.query<Tenant[], void>({
      query: () => ({
        url: '/tenants/',
        fallback: () => [...demoDb.tenants],
      }),
      providesTags: ['Tenant'],
    }),

    createTenant: builder.mutation<Tenant, CreateTenantPayload>({
      query: (body) => ({
        url: '/tenants/',
        method: 'POST',
        data: body,
        fallback: () => {
          const newTenant: Tenant = {
            id: `t-${Date.now()}`,
            ...body,
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
          };
          demoDb.tenants = [newTenant, ...demoDb.tenants];
          demoDb.branches.push({
            id: `b-${Date.now()}`,
            tenant: newTenant.id,
            branch_name: `${newTenant.pharmacy_name} Main`,
            branch_code: `${newTenant.slug_subdomain.toUpperCase().slice(0, 6)}-01`,
            address: 'Main Branch Address',
            phone: newTenant.owner_phone,
            is_main_branch: true,
            is_active: true,
          });
          return newTenant;
        },
      }),
      invalidatesTags: ['Tenant', 'Branch', 'SuperAdminOverview'],
    }),

    updateTenant: builder.mutation<Tenant, { id: string; account_status: TenantAccountStatus }>({
      query: ({ id, account_status }) => ({
        url: `/tenants/${id}/`,
        method: 'PATCH',
        data: { account_status },
        fallback: () => {
          const t = demoDb.tenants.find((item) => item.id === id);
          if (!t) throw new Error('Tenant not found.');
          t.account_status = account_status;
          t.updated_at = new Date().toISOString();
          return { ...t };
        },
      }),
      invalidatesTags: ['Tenant', 'SuperAdminOverview', 'DashboardSummary'],
    }),

    getBranches: builder.query<Branch[], string | void>({
      query: (tenantId) => ({
        url: '/branches/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId ? demoDb.branches.filter((b) => b.tenant === tenantId) : [...demoDb.branches],
      }),
      providesTags: ['Branch'],
    }),

    createBranch: builder.mutation<
      Branch,
      {
        tenant: string;
        branch_name: string;
        branch_code: string;
        address: string;
        phone: string;
        is_main_branch: boolean;
      }
    >({
      query: (body) => ({
        url: '/branches/',
        method: 'POST',
        data: body,
        fallback: () => {
          const branch: Branch = {
            id: `b-${Date.now()}`,
            ...body,
            is_active: true,
          };
          demoDb.branches = [...demoDb.branches, branch];
          return branch;
        },
      }),
      invalidatesTags: ['Branch', 'AuditLog'],
    }),

    getRoles: builder.query<Role[], string | void>({
      query: (tenantId) => ({
        url: '/roles/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId ? demoDb.roles.filter((r) => r.tenant === tenantId) : [...demoDb.roles],
      }),
      providesTags: ['Role'],
    }),

    createRole: builder.mutation<
      Role,
      { tenant: string; name: string; description: string; permission_ids?: string[] }
    >({
      query: (body) => ({
        url: '/roles/',
        method: 'POST',
        data: body,
        fallback: () => {
          const perms = demoDb.permissions
            .filter((p) => (body.permission_ids ?? []).includes(p.id))
            .map((p) => ({
              id: p.id,
              permission_key: p.permission_key,
              module_name: p.module_name,
            }));
          const role: Role = {
            id: `role-${Date.now()}`,
            tenant: body.tenant,
            name: body.name,
            description: body.description,
            is_system_default: false,
            created_at: new Date().toISOString(),
            permissions: perms,
          };
          demoDb.roles = [...demoDb.roles, role];
          return role;
        },
      }),
      invalidatesTags: ['Role', 'AuditLog'],
    }),

    updateRole: builder.mutation<
      Role,
      { id: string; name?: string; description?: string; permission_ids?: string[] }
    >({
      query: ({ id, name, description, permission_ids }) => {
        const body: Record<string, unknown> = {};
        if (name !== undefined) body.name = name;
        if (description !== undefined) body.description = description;
        if (permission_ids !== undefined) body.permission_ids = permission_ids;
        return {
          url: `/roles/${id}/`,
          method: 'PATCH',
          data: body,
          fallback: () => {
            const role = demoDb.roles.find((r) => r.id === id);
            if (!role) throw new Error('Role not found.');
            if (name !== undefined) role.name = name;
            if (description !== undefined) role.description = description;
            if (permission_ids !== undefined) {
              role.permissions = demoDb.permissions
                .filter((p) => permission_ids.includes(p.id))
                .map((p) => ({
                  id: p.id,
                  permission_key: p.permission_key,
                  module_name: p.module_name,
                }));
            }
            return { ...role };
          },
        };
      },
      invalidatesTags: ['Role', 'User', 'AuditLog'],
    }),

    deleteRole: builder.mutation<void, string>({
      query: (id) => ({
        url: `/roles/${id}/`,
        method: 'DELETE',
        fallback: () => {
          const target = demoDb.roles.find((r) => r.id === id);
          if (!target) throw new Error('Role not found.');
          if (target.is_system_default) {
            throw new Error('System default roles cannot be deleted.');
          }
          demoDb.roles = demoDb.roles.filter((r) => r.id !== id);
          demoDb.users = demoDb.users.map((u) => ({
            ...u,
            roles: u.roles.filter((r) => r.id !== id),
          }));
          return undefined;
        },
      }),
      invalidatesTags: ['Role', 'User', 'AuditLog'],
    }),

    getPermissions: builder.query<Permission[], void>({
      query: () => ({
        url: '/permissions/',
        fallback: () => [...demoDb.permissions],
      }),
      providesTags: ['Permission'],
    }),

    getUsers: builder.query<User[], string | void>({
      query: (tenantId) => ({
        url: '/users/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId ? demoDb.users.filter((u) => u.tenant === tenantId) : [...demoDb.users],
      }),
      providesTags: ['User'],
    }),

    createUser: builder.mutation<
      User,
      {
        tenant: string;
        branch: string | null;
        full_name: string;
        email: string;
        phone: string;
        password: string;
        user_type: User['user_type'];
        specialty?: string;
        qualification?: string;
        experience_years?: number;
        consultation_fee?: string;
        bio?: string;
        available_days?: string;
      }
    >({
      query: (body) => ({
        url: '/users/',
        method: 'POST',
        data: body,
        fallback: () => {
          const branch = demoDb.branches.find((b) => b.id === body.branch);
          const newUser: User = {
            id: `u-${Date.now()}`,
            tenant: body.tenant,
            branch: body.branch,
            branch_name: branch?.branch_name ?? null,
            full_name: body.full_name,
            email: body.email,
            phone: body.phone,
            user_type: body.user_type,
            is_active: true,
            last_login_at: null,
            roles: [],
            specialty: body.specialty,
            qualification: body.qualification,
            experience_years: body.experience_years,
            consultation_fee: body.consultation_fee,
            bio: body.bio,
            available_days: body.available_days,
          };
          demoDb.users = [...demoDb.users, newUser];
          return newUser;
        },
      }),
      invalidatesTags: ['User', 'AuditLog'],
    }),

    updateMyDoctorProfile: builder.mutation<
      User,
      {
        full_name?: string;
        phone?: string;
        specialty?: string;
        qualification?: string;
        experience_years?: number;
        consultation_fee?: string;
        bio?: string;
        available_days?: string;
        slot_start_hour?: number;
        slot_end_hour?: number;
      }
    >({
      query: (body) => ({
        url: '/users/me/profile/',
        method: 'PATCH',
        data: body,
        fallback: () => {
          const doc = demoDb.users.find((u) => u.user_type === 'DOCTOR');
          if (!doc) throw new Error('Doctor profile not found.');
          Object.assign(doc, body);
          return { ...doc };
        },
      }),
      invalidatesTags: ['User', 'DashboardSummary'],
    }),

    assignUserRole: builder.mutation<unknown, { user: string; role: string }>({
      query: (body) => ({
        url: '/user-roles/',
        method: 'POST',
        data: body,
        fallback: () => {
          const user = demoDb.users.find((u) => u.id === body.user);
          const role = demoDb.roles.find((r) => r.id === body.role);
          const urId = `ur-${Date.now()}`;
          if (user && role && !user.roles.some((r) => r.id === role.id)) {
            user.roles.push({ id: role.id, name: role.name, user_role_id: urId });
          }
          return { id: urId, ...body };
        },
      }),
      invalidatesTags: ['User', 'Role', 'AuditLog'],
    }),

    removeUserRole: builder.mutation<
      void,
      { userRoleId: string; userId?: string; roleId?: string }
    >({
      query: ({ userRoleId, userId, roleId }) => ({
        url: `/user-roles/${userRoleId}/`,
        method: 'DELETE',
        fallback: () => {
          demoDb.users = demoDb.users.map((u) => {
            if (userId && u.id !== userId) return u;
            return {
              ...u,
              roles: u.roles.filter(
                (r) =>
                  r.user_role_id !== userRoleId && !(roleId && r.id === roleId && u.id === userId)
              ),
            };
          });
          return undefined;
        },
      }),
      invalidatesTags: ['User', 'Role', 'AuditLog'],
    }),

    getAuditLogs: builder.query<AuditLog[], string | void>({
      query: (tenantId) => ({
        url: '/audit-logs/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.auditLogs.filter((a) => a.tenant === tenantId)
            : [...demoDb.auditLogs],
      }),
      providesTags: ['AuditLog'],
    }),

    // ==========================================
    // LAYER 2: SUBSCRIPTIONS & FEATURE GATING
    // ==========================================
    getSubscriptionPlans: builder.query<SubscriptionPlan[], void>({
      query: () => ({
        url: '/subscription-plans/',
        fallback: () => [...demoDb.plans],
      }),
      providesTags: ['SubscriptionPlan'],
    }),

    getTenantSubscriptions: builder.query<TenantSubscription[], string | void>({
      query: (tenantId) => ({
        url: '/tenant-subscriptions/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.tenantSubscriptions.filter((s) => s.tenant === tenantId)
            : [...demoDb.tenantSubscriptions],
      }),
      providesTags: ['TenantSubscription'],
    }),

    getSubscriptionInvoices: builder.query<SubscriptionInvoice[], string | void>({
      query: (tenantId) => ({
        url: '/subscription-invoices/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.subscriptionInvoices.filter((inv) => inv.tenant === tenantId)
            : [...demoDb.subscriptionInvoices],
      }),
      providesTags: ['SubscriptionInvoice'],
    }),

    subscribePlan: builder.mutation<
      {
        subscription: TenantSubscription;
        invoice: SubscriptionInvoice;
        plan_features: string[];
      },
      {
        tenant?: string;
        plan_code: string;
        billing_cycle: 'MONTHLY' | 'YEARLY';
        payment_gateway: SubscriptionInvoice['payment_gateway'];
        pay_now?: boolean;
      }
    >({
      query: (body) => ({
        url: '/tenant-subscriptions/subscribe/',
        method: 'POST',
        data: body,
        fallback: () => {
          const plan = demoDb.plans.find((p) => p.plan_code === body.plan_code) ?? demoDb.plans[0];
          const tenantId = body.tenant ?? demoDb.tenants[0].id;
          const payNow = body.pay_now ?? true;
          const amount = body.billing_cycle === 'YEARLY' ? plan.yearly_price : plan.monthly_price;
          if (payNow) {
            demoDb.tenantSubscriptions.forEach((s) => {
              if (s.tenant === tenantId) s.status = 'EXPIRED';
            });
          }
          const sub: TenantSubscription = {
            id: `sub-${Date.now()}`,
            tenant: tenantId,
            plan: plan.id,
            plan_name: plan.plan_name,
            plan_code: plan.plan_code,
            billing_cycle: body.billing_cycle,
            status: payNow ? 'ACTIVE' : 'PAST_DUE',
            start_date: new Date().toISOString().slice(0, 10),
            end_date: '2027-12-05',
            auto_renew: true,
            is_currently_active: payNow,
          };
          demoDb.tenantSubscriptions = [sub, ...demoDb.tenantSubscriptions];
          const inv: SubscriptionInvoice = {
            id: `sinv-${Date.now()}`,
            tenant: tenantId,
            subscription: sub.id,
            invoice_number: `INV-SUB-${String(Date.now()).slice(-6)}`,
            amount,
            payment_gateway: body.payment_gateway,
            transaction_ref: `${body.payment_gateway}-${String(Date.now()).slice(-6)}`,
            payment_status: payNow ? 'PAID' : 'PENDING',
            paid_at: payNow ? new Date().toISOString() : null,
          };
          demoDb.subscriptionInvoices = [inv, ...demoDb.subscriptionInvoices];
          return {
            subscription: sub,
            invoice: inv,
            plan_features: plan.plan_features
              .filter((pf) => pf.is_enabled)
              .map((pf) => pf.feature_key),
          };
        },
      }),
      invalidatesTags: [
        'TenantSubscription',
        'SubscriptionInvoice',
        'AuditLog',
        'DashboardSummary',
        'SuperAdminOverview',
      ],
    }),

    paySubscriptionInvoice: builder.mutation<
      SubscriptionInvoice,
      string | { id: string; payment_gateway?: PaymentGateway; transaction_ref?: string }
    >({
      query: (arg) => {
        const id = typeof arg === 'string' ? arg : arg.id;
        const bodyData: Record<string, unknown> = { payment_status: 'PAID' };
        if (typeof arg === 'object') {
          if (arg.payment_gateway) bodyData.payment_gateway = arg.payment_gateway;
          if (arg.transaction_ref) bodyData.transaction_ref = arg.transaction_ref;
        }
        return {
          url: `/subscription-invoices/${id}/`,
          method: 'PATCH',
          data: bodyData,
          fallback: () => {
            const inv = demoDb.subscriptionInvoices.find((i) => i.id === id);
            if (!inv) throw new Error('Invoice not found.');
            inv.payment_status = 'PAID';
            inv.paid_at = new Date().toISOString();
            if (typeof arg === 'object' && arg.payment_gateway) {
              inv.payment_gateway = arg.payment_gateway;
            }
            const sub = demoDb.tenantSubscriptions.find((s) => s.id === inv.subscription);
            if (sub) sub.status = 'ACTIVE';
            return { ...inv };
          },
        };
      },
      invalidatesTags: ['SubscriptionInvoice', 'TenantSubscription', 'SuperAdminOverview'],
    }),

    getPlatformPaymentGateways: builder.query<PaymentGatewayRecord[], void>({
      query: () => ({
        url: '/payment-gateways/platform/',
        fallback: () => [],
      }),
      providesTags: ['PaymentGateway'],
    }),

    getActivePlatformGateways: builder.query<PublicPaymentGateway[], void>({
      query: () => ({
        url: '/payment-gateways/platform/active/',
        fallback: () => [],
      }),
      providesTags: ['PaymentGateway'],
    }),

    savePlatformPaymentGateway: builder.mutation<
      PaymentGatewayRecord,
      {
        existingId?: string;
        provider: string;
        display_name: string;
        mode: 'sandbox' | 'live';
        is_active: boolean;
        is_default?: boolean;
        supported_currencies: string[];
        notes?: string;
        credentials?: Record<string, string>;
      }
    >({
      query: ({ existingId, ...body }) => ({
        url: existingId ? `/payment-gateways/platform/${existingId}/` : '/payment-gateways/platform/',
        method: existingId ? 'PATCH' : 'POST',
        data: body,
        fallback: () => ({
          id: existingId || `pg-plat-${Date.now()}`,
          scope: 'PLATFORM',
          tenant: null,
          provider: body.provider,
          display_name: body.display_name,
          mode: body.mode,
          is_active: body.is_active,
          is_default: Boolean(body.is_default),
          supported_currencies: body.supported_currencies,
          notes: body.notes || '',
          last_tested_at: null,
          last_test_status: '',
          last_test_message: '',
          public_credentials: {},
          configured_fields: Object.keys(body.credentials || {}),
          is_configured: true,
          webhook_url: '',
          ipn_url: '',
        }),
      }),
      invalidatesTags: ['PaymentGateway'],
    }),

    deletePlatformPaymentGateway: builder.mutation<void, string>({
      query: (id) => ({
        url: `/payment-gateways/platform/${id}/`,
        method: 'DELETE',
        fallback: () => undefined,
      }),
      invalidatesTags: ['PaymentGateway'],
    }),

    testPlatformPaymentGateway: builder.mutation<
      { ok: boolean; message: string; missing_fields?: string[] },
      string
    >({
      query: (id) => ({
        url: `/payment-gateways/platform/${id}/test/`,
        method: 'POST',
        data: {},
        fallback: () => ({ ok: true, message: 'Sandbox credentials validated.', missing_fields: [] }),
      }),
      invalidatesTags: ['PaymentGateway'],
    }),

    getStorePaymentGateways: builder.query<PaymentGatewayRecord[], string | undefined>({
      query: (tenantId) => ({
        url: '/payment-gateways/store/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () => [],
      }),
      providesTags: ['PaymentGateway'],
    }),

    saveStorePaymentGateway: builder.mutation<
      PaymentGatewayRecord,
      {
        existingId?: string;
        tenant?: string;
        provider: string;
        display_name: string;
        mode: 'sandbox' | 'live';
        is_active: boolean;
        is_default?: boolean;
        supported_currencies: string[];
        notes?: string;
        credentials?: Record<string, string>;
      }
    >({
      query: ({ existingId, ...body }) => ({
        url: existingId ? `/payment-gateways/store/${existingId}/` : '/payment-gateways/store/',
        method: existingId ? 'PATCH' : 'POST',
        data: body,
        fallback: () => ({
          id: existingId || `pg-store-${Date.now()}`,
          scope: 'STORE',
          tenant: body.tenant || null,
          provider: body.provider,
          display_name: body.display_name,
          mode: body.mode,
          is_active: body.is_active,
          is_default: Boolean(body.is_default),
          supported_currencies: body.supported_currencies,
          notes: body.notes || '',
          last_tested_at: null,
          last_test_status: '',
          last_test_message: '',
          public_credentials: {},
          configured_fields: Object.keys(body.credentials || {}),
          is_configured: true,
          webhook_url: '',
          ipn_url: '',
        }),
      }),
      invalidatesTags: ['PaymentGateway', 'PatientPortal'],
    }),

    deleteStorePaymentGateway: builder.mutation<void, string>({
      query: (id) => ({
        url: `/payment-gateways/store/${id}/`,
        method: 'DELETE',
        fallback: () => undefined,
      }),
      invalidatesTags: ['PaymentGateway', 'PatientPortal'],
    }),

    testStorePaymentGateway: builder.mutation<
      { ok: boolean; message: string; missing_fields?: string[] },
      string
    >({
      query: (id) => ({
        url: `/payment-gateways/store/${id}/test/`,
        method: 'POST',
        data: {},
        fallback: () => ({ ok: true, message: 'Sandbox credentials validated.', missing_fields: [] }),
      }),
      invalidatesTags: ['PaymentGateway'],
    }),

    initiateGatewayCheckout: builder.mutation<
      {
        payment_url: string;
        gateway_session_id: string;
        tx_id: string;
        provider: string;
        mode: string;
        scope: 'platform' | 'store';
        target_type: 'invoice' | 'order' | 'appointment';
        target_id: string;
      },
      {
        scope: 'platform' | 'store';
        provider: string;
        target_type: 'invoice' | 'order' | 'appointment';
        target_id: string;
        currency?: string;
        frontend_origin?: string;
      }
    >({
      query: (body) => ({
        url: '/payment-gateways/checkout/initiate/',
        method: 'POST',
        data: body,
        fallback: () => ({
          payment_url: `/billing/payment-result?provider=${encodeURIComponent(body.provider)}&scope=${body.scope}&target_type=${body.target_type}&invoice_id=${encodeURIComponent(body.target_id)}&status=paid`,
          gateway_session_id: `demo-sess-${Date.now()}`,
          tx_id: `TX-DEMO-${Date.now()}`,
          provider: body.provider,
          mode: 'sandbox',
          scope: body.scope,
          target_type: body.target_type,
          target_id: body.target_id,
        }),
      }),
    }),

    verifyGatewayPayment: builder.mutation<
      {
        paid: boolean;
        status: string;
        message: string;
        gateway_ref: string;
        settled: boolean;
        target_type: string;
        target_id: string;
        subscription?: TenantSubscription;
        plan_features?: string[];
      },
      {
        scope: 'platform' | 'store';
        provider: string;
        target_type?: string;
        target_id?: string;
        tx_id?: string;
        session_id?: string;
        val_id?: string;
        paymentID?: string;
      }
    >({
      query: (body) => ({
        url: '/payment-gateways/checkout/verify/',
        method: 'POST',
        data: body,
        fallback: () => ({
          paid: true,
          status: 'paid',
          message: 'Demo payment verified.',
          gateway_ref: body.tx_id || `REF-${Date.now()}`,
          settled: true,
          target_type: body.target_type || 'invoice',
          target_id: body.target_id || '',
        }),
      }),
      invalidatesTags: [
        'SubscriptionInvoice',
        'TenantSubscription',
        'SuperAdminOverview',
        'DashboardSummary',
        'SalesOrder',
        'Appointment',
        'PatientPortal',
      ],
    }),

    // ==========================================
    // LAYER 3: PHARMACY STOCK, RACKS & POS
    // ==========================================
    getRacks: builder.query<Rack[], { tenantId?: string; branchId?: string } | void>({
      query: (arg) => ({
        url: '/racks/',
        params: arg ? { tenant: arg.tenantId, branch: arg.branchId || undefined } : undefined,
        fallback: () =>
          demoDb.racks.filter(
            (r) =>
              (!arg?.tenantId || r.tenant === arg.tenantId) &&
              (!arg?.branchId || r.branch === arg.branchId)
          ),
      }),
      providesTags: ['Rack'],
    }),

    createRack: builder.mutation<
      Rack,
      {
        tenant: string;
        branch: string;
        rack_code: string;
        shelf_level: string;
        box_bin_code: string;
        zone_label: string;
      }
    >({
      query: (body) => ({
        url: '/racks/',
        method: 'POST',
        data: body,
        fallback: () => {
          const rack: Rack = {
            id: `rack-${Date.now()}`,
            ...body,
            location_label: [body.rack_code, body.shelf_level, body.box_bin_code]
              .filter(Boolean)
              .join(' / '),
          };
          demoDb.racks = [...demoDb.racks, rack];
          return rack;
        },
      }),
      invalidatesTags: ['Rack', 'AuditLog'],
    }),

    getSuppliers: builder.query<Supplier[], string | void>({
      query: (tenantId) => ({
        url: '/suppliers/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.suppliers.filter((s) => s.tenant === tenantId)
            : [...demoDb.suppliers],
      }),
      providesTags: ['Supplier'],
    }),

    createSupplier: builder.mutation<
      Supplier,
      { tenant: string; company_name: string; contact_person: string; phone: string; address: string }
    >({
      query: (body) => ({
        url: '/suppliers/',
        method: 'POST',
        data: body,
        fallback: () => {
          const sup: Supplier = { id: `sup-${Date.now()}`, ...body };
          demoDb.suppliers = [...demoDb.suppliers, sup];
          return sup;
        },
      }),
      invalidatesTags: ['Supplier', 'AuditLog'],
    }),

    getMedicines: builder.query<Medicine[], string | void>({
      query: (tenantId) => ({
        url: '/medicines/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () => {
          const list = tenantId
            ? demoDb.medicines.filter((m) => m.tenant === tenantId)
            : [...demoDb.medicines];
          return list.map((m) => {
            const availQty = demoDb.stockBatches
              .filter((b) => b.medicine === m.id && daysUntilExpiry(b.expiry_date) >= 0)
              .reduce((sum, b) => sum + b.available_qty, 0);
            const stockStatus: Medicine['stock_status'] =
              availQty <= 0
                ? 'OUT_OF_STOCK'
                : availQty <= m.reorder_threshold
                ? 'LOW_STOCK'
                : 'IN_STOCK';
            return {
              ...m,
              total_available_qty: availQty,
              stock_status: stockStatus,
            };
          });
        },
      }),
      providesTags: ['Medicine'],
    }),

    createMedicine: builder.mutation<
      Medicine,
      {
        tenant: string;
        category?: string | null;
        brand_name: string;
        generic_name: string;
        strength: string;
        dosage_form: string;
        manufacturer: string;
        barcode: string;
        reorder_threshold: number;
        requires_prescription: boolean;
        branch?: string | null;
        rack?: string | null;
        supplier?: string | null;
        initial_stock_qty?: number;
        batch_number?: string;
        purchase_price?: number;
        selling_price?: number;
        expiry_date?: string;
      }
    >({
      query: (body) => ({
        url: '/medicines/',
        method: 'POST',
        data: body,
        fallback: () => {
          const cat = body.category
            ? demoDb.medicineCategories.find((c) => c.id === body.category)
            : null;
          const openingQty = Math.max(0, body.initial_stock_qty ?? 0);
          const medId = `med-${Date.now()}`;
          const stockStatus: Medicine['stock_status'] =
            openingQty <= 0
              ? 'OUT_OF_STOCK'
              : openingQty <= body.reorder_threshold
              ? 'LOW_STOCK'
              : 'IN_STOCK';
          const med: Medicine = {
            id: medId,
            tenant: body.tenant,
            category: body.category || null,
            category_name: cat?.name ?? null,
            brand_name: body.brand_name,
            generic_name: body.generic_name,
            strength: body.strength,
            dosage_form: body.dosage_form,
            manufacturer: body.manufacturer,
            barcode: body.barcode || null,
            reorder_threshold: body.reorder_threshold,
            requires_prescription: body.requires_prescription,
            total_available_qty: openingQty,
            stock_status: stockStatus,
          };
          demoDb.medicines = [...demoDb.medicines, med];

          if (openingQty > 0) {
            const branchObj =
              demoDb.branches.find((b) => b.id === body.branch && b.tenant === body.tenant) ??
              demoDb.branches.find((b) => b.tenant === body.tenant);
            const rackObj = demoDb.racks.find((r) => r.id === body.rack);
            const supObj = demoDb.suppliers.find((s) => s.id === body.supplier);
            const expiryDate = body.expiry_date || '2027-12-31';
            const newBatch: StockBatch = {
              id: `sb-${Date.now()}`,
              tenant: body.tenant,
              branch: branchObj?.id ?? 'b-dc-main',
              medicine: medId,
              medicine_name: med.brand_name,
              generic_name: med.generic_name,
              rack: rackObj?.id ?? null,
              rack_location: rackObj?.location_label ?? null,
              rack_zone: rackObj?.zone_label ?? null,
              supplier: supObj?.id ?? null,
              supplier_name: supObj?.company_name ?? null,
              batch_number: body.batch_number?.trim() || `INIT-${String(Date.now()).slice(-6)}`,
              initial_qty: openingQty,
              available_qty: openingQty,
              purchase_price: (body.purchase_price ?? 0).toFixed(2),
              selling_price: (body.selling_price ?? 0).toFixed(2),
              mfg_date: null,
              expiry_date: expiryDate,
              is_expired: daysUntilExpiry(expiryDate) < 0,
            };
            demoDb.stockBatches = [newBatch, ...demoDb.stockBatches];
          }
          return med;
        },
      }),
      invalidatesTags: ['Medicine', 'StockBatch', 'AuditLog', 'DashboardSummary', 'SuperAdminOverview'],
    }),

    getMedicineCategories: builder.query<MedicineCategory[], string | void>({
      query: (tenantId) => ({
        url: '/medicine-categories/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.medicineCategories.filter((c) => c.tenant === tenantId)
            : [...demoDb.medicineCategories],
      }),
      providesTags: ['MedicineCategory'],
    }),

    createMedicineCategory: builder.mutation<
      MedicineCategory,
      { tenant: string; name: string; description?: string; is_active?: boolean }
    >({
      query: (body) => ({
        url: '/medicine-categories/',
        method: 'POST',
        data: body,
        fallback: () => {
          const cat: MedicineCategory = {
            id: `cat-${Date.now()}`,
            tenant: body.tenant,
            name: body.name,
            description: body.description ?? '',
            is_active: body.is_active ?? true,
            created_at: new Date().toISOString(),
          };
          demoDb.medicineCategories = [...demoDb.medicineCategories, cat];
          return cat;
        },
      }),
      invalidatesTags: ['MedicineCategory', 'Medicine', 'AuditLog', 'DashboardSummary'],
    }),

    getInventoryAlerts: builder.query<
      InventoryAlertsResponse,
      { tenantId?: string; branchId?: string } | void
    >({
      query: (arg) => ({
        url: '/inventory/alerts/',
        params: arg ? { tenant: arg.tenantId, branch: arg.branchId || undefined } : undefined,
        fallback: () => {
          const batches = demoDb.stockBatches.filter(
            (b) =>
              b.available_qty > 0 &&
              (!arg?.tenantId || b.tenant === arg.tenantId) &&
              (!arg?.branchId || b.branch === arg.branchId)
          );
          return {
            expired: batches.filter((b) => daysUntilExpiry(b.expiry_date) < 0),
            expiring_30_days: batches.filter((b) => {
              const d = daysUntilExpiry(b.expiry_date);
              return d >= 0 && d <= 30;
            }),
            expiring_60_days: batches.filter((b) => {
              const d = daysUntilExpiry(b.expiry_date);
              return d > 30 && d <= 60;
            }),
            low_stock: batches.filter((b) => b.available_qty <= 25),
          };
        },
      }),
      providesTags: ['StockBatch'],
    }),

    getStockBatches: builder.query<
      StockBatch[],
      { tenantId?: string; branchId?: string } | void
    >({
      query: (arg) => ({
        url: '/stock-batches/',
        params: arg ? { tenant: arg.tenantId, branch: arg.branchId || undefined } : undefined,
        fallback: () =>
          demoDb.stockBatches.filter(
            (b) =>
              (!arg?.tenantId || b.tenant === arg.tenantId) &&
              (!arg?.branchId || b.branch === arg.branchId)
          ),
      }),
      providesTags: ['StockBatch'],
    }),

    createStockBatch: builder.mutation<StockBatch, CreateStockBatchPayload>({
      query: (body) => ({
        url: '/stock-batches/',
        method: 'POST',
        data: body,
        fallback: () => {
          const med = demoDb.medicines.find((m) => m.id === body.medicine);
          const rack = demoDb.racks.find((r) => r.id === body.rack);
          const sup = demoDb.suppliers.find((s) => s.id === body.supplier);
          const newBatch: StockBatch = {
            id: `sb-${Date.now()}`,
            tenant: body.tenant,
            branch: body.branch,
            medicine: body.medicine,
            medicine_name: med?.brand_name ?? 'Medicine',
            generic_name: med?.generic_name ?? '',
            rack: body.rack,
            rack_location: rack?.location_label ?? null,
            rack_zone: rack?.zone_label ?? null,
            supplier: body.supplier,
            supplier_name: sup?.company_name ?? null,
            batch_number: body.batch_number,
            initial_qty: body.initial_qty,
            available_qty: body.available_qty,
            purchase_price: body.purchase_price.toFixed(2),
            selling_price: body.selling_price.toFixed(2),
            mfg_date: body.mfg_date || null,
            expiry_date: body.expiry_date,
            is_expired: daysUntilExpiry(body.expiry_date) < 0,
          };
          demoDb.stockBatches = [newBatch, ...demoDb.stockBatches];
          return newBatch;
        },
      }),
      invalidatesTags: ['StockBatch', 'Medicine', 'DashboardSummary', 'SuperAdminOverview'],
    }),

    getSalesOrders: builder.query<
      SalesOrder[],
      {
        tenantId?: string;
        branchId?: string;
        paymentStatus?: string;
        source?: 'ONLINE' | 'COUNTER';
      } | void
    >({
      query: (arg) => ({
        url: '/sales-orders/',
        params: arg
          ? {
              tenant: arg.tenantId,
              branch: arg.branchId || undefined,
              payment_status: arg.paymentStatus || undefined,
              source: arg.source || undefined,
            }
          : undefined,
        fallback: () =>
          demoDb.salesOrders
            .filter(
              (o) =>
                (!arg?.tenantId || o.tenant === arg.tenantId) &&
                (!arg?.branchId || o.branch === arg.branchId) &&
                (!arg?.paymentStatus || o.payment_status === arg.paymentStatus) &&
                (!arg?.source ||
                  (arg.source === 'ONLINE'
                    ? o.invoice_no.toUpperCase().startsWith('WEB-')
                    : !o.invoice_no.toUpperCase().startsWith('WEB-')))
            )
            .map((o) => {
              const pat = demoDb.patients.find((p) => p.id === o.patient);
              const br = demoDb.branches.find((b) => b.id === o.branch);
              const cashier = demoDb.users.find((u) => u.id === o.cashier_user);
              return {
                ...o,
                patient_name: o.patient_name ?? pat?.full_name ?? '',
                branch_name: o.branch_name ?? br?.branch_name ?? '',
                cashier_name: o.cashier_name ?? cashier?.full_name ?? '',
                order_source:
                  o.order_source ??
                  (o.invoice_no.toUpperCase().startsWith('WEB-') ? 'ONLINE' : 'COUNTER'),
              };
            }),
      }),
      providesTags: ['SalesOrder'],
    }),

    createSalesOrder: builder.mutation<SalesOrder, CreateSalesOrderPayload>({
      query: (body) => {
        const invoiceNo = `INV-POS-${String(Date.now()).slice(-6)}`;
        return {
          url: '/sales-orders/',
          method: 'POST',
          data: { ...body, invoice_no: invoiceNo },
          fallback: () => {
            let subtotal = 0;
            const orderId = `so-${Date.now()}`;
            const lineItems = body.items.map((item, idx) => {
              const batch = demoDb.stockBatches.find((b) => b.id === item.batch);
              if (!batch) throw new Error('Stock batch not found.');
              if (batch.available_qty < item.quantity) {
                throw new Error(`Insufficient stock for ${batch.medicine_name}.`);
              }
              const unitPrice = Number(batch.selling_price);
              const lineTotal = unitPrice * item.quantity;
              subtotal += lineTotal;
              return {
                id: `si-${Date.now()}-${idx}`,
                tenant: body.tenant,
                sale_order: orderId,
                batch: batch.id,
                medicine_name: batch.medicine_name,
                batch_number: batch.batch_number,
                rack_location: batch.rack_location,
                quantity: item.quantity,
                unit_price: unitPrice.toFixed(2),
                line_total: lineTotal.toFixed(2),
              };
            });

            if (body.discount_amount > subtotal) {
              throw new Error('Discount cannot exceed subtotal.');
            }

            // Deduct stock quantities
            for (const item of body.items) {
              const batch = demoDb.stockBatches.find((b) => b.id === item.batch);
              if (batch) {
                batch.available_qty = Math.max(0, batch.available_qty - item.quantity);
              }
            }

            const cashier = demoDb.users.find((u) => u.id === body.cashier_user);
            const patient = demoDb.patients.find((p) => p.id === body.patient);
            const branch = demoDb.branches.find((b) => b.id === body.branch);
            const netTotal = Math.max(0, subtotal - body.discount_amount + body.tax_amount);
            const order: SalesOrder = {
              id: orderId,
              tenant: body.tenant,
              branch: body.branch,
              branch_name: branch?.branch_name ?? '',
              patient: body.patient,
              patient_name: patient?.full_name ?? '',
              prescription: body.prescription ?? null,
              e_prescription: body.e_prescription,
              cashier_user: body.cashier_user,
              cashier_name: cashier?.full_name ?? '',
              invoice_no: invoiceNo,
              order_source: 'COUNTER',
              subtotal: subtotal.toFixed(2),
              discount_amount: body.discount_amount.toFixed(2),
              tax_amount: body.tax_amount.toFixed(2),
              net_total: netTotal.toFixed(2),
              payment_method: body.payment_method,
              payment_status: 'PAID',
              payment_breakdown: body.payment_breakdown ?? {},
              created_at: new Date().toISOString(),
              line_items: lineItems,
            };
            demoDb.salesOrders = [order, ...demoDb.salesOrders];
            demoDb.auditLogs = [
              {
                id: `aud-${Date.now()}`,
                tenant: body.tenant,
                user: body.cashier_user,
                user_name: cashier?.full_name ?? 'Cashier',
                action_type: 'DISPENSE',
                entity_name: 'SalesOrder',
                entity_id: order.id,
                change_details: { invoice_no: order.invoice_no, net_total: order.net_total },
                created_at: new Date().toISOString(),
              },
              ...demoDb.auditLogs,
            ];
            return order;
          },
        };
      },
      invalidatesTags: [
        'SalesOrder',
        'StockBatch',
        'Medicine',
        'AuditLog',
        'DashboardSummary',
        'FinanceSummary',
        'PatientDue',
        'ShiftClose',
      ],
    }),

    getSalesReturns: builder.query<SalesReturn[], { tenantId?: string; branchId?: string } | void>({
      query: (arg) => ({
        url: '/sales-returns/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
        },
        fallback: () =>
          demoDb.salesReturns.filter(
            (r) =>
              (!arg?.tenantId || r.tenant === arg.tenantId) &&
              (!arg?.branchId || r.branch === arg.branchId)
          ),
      }),
      providesTags: ['SalesReturn'],
    }),

    createSalesReturn: builder.mutation<SalesReturn, CreateSalesReturnPayload>({
      query: (body) => ({
        url: '/sales-returns/',
        method: 'POST',
        data: body,
        fallback: () => {
          const order = demoDb.salesOrders.find((o) => o.id === body.sale_order);
          if (!order) throw new Error('Sales order not found.');
          let totalRefund = 0;
          const returnLineItems = body.items.map((entry, idx) => {
            const si = order.line_items.find((l) => l.id === entry.sale_item);
            if (!si) throw new Error('Sale item not found on order.');
            const lineRefund = Number(si.unit_price) * entry.quantity;
            totalRefund += lineRefund;
            if (body.restock_items) {
              const batch = demoDb.stockBatches.find((b) => b.id === si.batch);
              if (batch) {
                batch.available_qty = Math.min(batch.initial_qty, batch.available_qty + entry.quantity);
              }
            }
            return {
              id: `sri-${Date.now()}-${idx}`,
              sale_item: si.id,
              batch: si.batch,
              medicine_name: si.medicine_name,
              batch_number: si.batch_number,
              rack_location: si.rack_location,
              quantity: entry.quantity,
              unit_price: si.unit_price,
              line_refund: lineRefund.toFixed(2),
              restocked: body.restock_items,
            };
          });
          const created: SalesReturn = {
            id: `sr-${Date.now()}`,
            tenant: body.tenant,
            branch: order.branch,
            branch_name: order.branch_name,
            sale_order: order.id,
            invoice_no: order.invoice_no,
            patient_name: order.patient_name,
            credit_note_no: `CN-DEMO-${String(Date.now()).slice(-5)}`,
            reason: body.reason ?? '',
            refund_method: body.refund_method,
            restock_items: body.restock_items,
            total_refund: totalRefund.toFixed(2),
            created_at: new Date().toISOString(),
            line_items: returnLineItems,
          };
          demoDb.salesReturns = [created, ...demoDb.salesReturns];
          order.returned_total = (Number(order.returned_total || 0) + totalRefund).toFixed(2);
          const returnedMap = { ...(order.returned_qty_by_item ?? {}) };
          for (const entry of body.items) {
            returnedMap[entry.sale_item] = (returnedMap[entry.sale_item] || 0) + entry.quantity;
          }
          order.returned_qty_by_item = returnedMap;
          const soldTotal = order.line_items.reduce((s, l) => s + l.quantity, 0);
          const retTotalQty = Object.values(returnedMap).reduce((s, q) => s + q, 0);
          order.payment_status = retTotalQty >= soldTotal ? 'REFUNDED' : 'PARTIAL';
          return created;
        },
      }),
      invalidatesTags: [
        'SalesReturn',
        'SalesOrder',
        'StockBatch',
        'Medicine',
        'DashboardSummary',
        'FinanceSummary',
        'ShiftClose',
      ],
    }),

    getStockAdjustments: builder.query<StockAdjustment[], { tenantId?: string; branchId?: string } | void>({
      query: (arg) => ({
        url: '/stock-adjustments/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
        },
        fallback: () =>
          demoDb.stockAdjustments.filter(
            (a) =>
              (!arg?.tenantId || a.tenant === arg.tenantId) &&
              (!arg?.branchId || a.branch === arg.branchId)
          ),
      }),
      providesTags: ['StockAdjustment'],
    }),

    createStockAdjustment: builder.mutation<StockAdjustment, CreateStockAdjustmentPayload>({
      query: (body) => ({
        url: '/stock-adjustments/',
        method: 'POST',
        data: body,
        fallback: () => {
          const batch = demoDb.stockBatches.find((b) => b.id === body.batch);
          if (!batch) throw new Error('Stock batch not found.');
          if (body.adjustment_type === 'RECOUNT_IN') {
            batch.available_qty += body.quantity;
            if (batch.available_qty > batch.initial_qty) batch.initial_qty = batch.available_qty;
          } else {
            if (batch.available_qty < body.quantity) throw new Error('Insufficient stock in batch.');
            batch.available_qty -= body.quantity;
          }
          const unitCost = Number(batch.purchase_price || 0);
          const br = demoDb.branches.find((b) => b.id === batch.branch);
          const sup = demoDb.suppliers.find((s) => s.id === (body.supplier || batch.supplier));
          const created: StockAdjustment = {
            id: `adj-${Date.now()}`,
            tenant: body.tenant,
            branch: batch.branch,
            branch_name: br?.branch_name ?? '',
            batch: batch.id,
            medicine_name: batch.medicine_name,
            generic_name: batch.generic_name,
            batch_number: batch.batch_number,
            supplier: sup?.id ?? null,
            supplier_name: sup?.company_name ?? null,
            adjustment_type: body.adjustment_type,
            quantity: body.quantity,
            unit_cost: unitCost.toFixed(2),
            total_loss_value: (unitCost * body.quantity).toFixed(2),
            debit_note_no:
              body.debit_note_no ||
              (body.adjustment_type === 'SUPPLIER_RETURN'
                ? `DN-DEMO-${String(Date.now()).slice(-5)}`
                : ''),
            reason: body.reason ?? '',
            created_at: new Date().toISOString(),
          };
          demoDb.stockAdjustments = [created, ...demoDb.stockAdjustments];
          return created;
        },
      }),
      invalidatesTags: [
        'StockAdjustment',
        'StockBatch',
        'Medicine',
        'InventoryAlerts',
        'DashboardSummary',
        'FinanceSummary',
      ],
    }),

    getStockTransfers: builder.query<StockTransfer[], { tenantId?: string; branchId?: string } | void>({
      query: (arg) => ({
        url: '/stock-transfers/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
        },
        fallback: () =>
          demoDb.stockTransfers.filter(
            (t) =>
              (!arg?.tenantId || t.tenant === arg.tenantId) &&
              (!arg?.branchId || t.source_branch === arg.branchId || t.destination_branch === arg.branchId)
          ),
      }),
      providesTags: ['StockTransfer'],
    }),

    createStockTransfer: builder.mutation<StockTransfer, CreateStockTransferPayload>({
      query: (body) => ({
        url: '/stock-transfers/',
        method: 'POST',
        data: body,
        fallback: () => {
          const srcBr = demoDb.branches.find((b) => b.id === body.source_branch);
          const dstBr = demoDb.branches.find((b) => b.id === body.destination_branch);
          const batch = demoDb.stockBatches.find((b) => b.id === body.source_batch);
          if (!batch) throw new Error('Source batch not found.');
          const created: StockTransfer = {
            id: `trf-${Date.now()}`,
            tenant: body.tenant,
            transfer_no: `TRF-DEMO-${String(Date.now()).slice(-5)}`,
            source_branch: body.source_branch,
            source_branch_name: srcBr?.branch_name ?? '',
            destination_branch: body.destination_branch,
            destination_branch_name: dstBr?.branch_name ?? '',
            source_batch: batch.id,
            destination_batch: null,
            batch_number: batch.batch_number,
            medicine: batch.medicine,
            medicine_name: batch.medicine_name,
            quantity: body.quantity,
            status: 'REQUESTED',
            notes: body.notes ?? '',
            requested_at: new Date().toISOString(),
            dispatched_at: null,
            received_at: null,
          };
          demoDb.stockTransfers = [created, ...demoDb.stockTransfers];
          return created;
        },
      }),
      invalidatesTags: ['StockTransfer'],
    }),

    updateStockTransfer: builder.mutation<
      StockTransfer,
      { id: string; status: StockTransferStatus; destination_rack?: string | null }
    >({
      query: ({ id, ...body }) => ({
        url: `/stock-transfers/${id}/`,
        method: 'PATCH',
        data: body,
        fallback: () => {
          const target = demoDb.stockTransfers.find((t) => t.id === id);
          if (!target) throw new Error('Transfer not found.');
          const srcBatch = demoDb.stockBatches.find((b) => b.id === target.source_batch);
          if (body.status === 'DISPATCHED' && srcBatch) {
            srcBatch.available_qty = Math.max(0, srcBatch.available_qty - target.quantity);
            target.dispatched_at = new Date().toISOString();
          } else if (body.status === 'RECEIVED' && srcBatch) {
            target.received_at = new Date().toISOString();
            const destBatchId = `sb-trf-${Date.now()}`;
            demoDb.stockBatches = [
              {
                ...srcBatch,
                id: destBatchId,
                branch: target.destination_branch,
                rack: body.destination_rack || null,
                rack_location: null,
                initial_qty: target.quantity,
                available_qty: target.quantity,
              },
              ...demoDb.stockBatches,
            ];
            target.destination_batch = destBatchId;
          } else if (body.status === 'CANCELLED' && target.status === 'DISPATCHED' && srcBatch) {
            srcBatch.available_qty = Math.min(srcBatch.initial_qty, srcBatch.available_qty + target.quantity);
          }
          target.status = body.status;
          return { ...target };
        },
      }),
      invalidatesTags: ['StockTransfer', 'StockBatch', 'InventoryAlerts', 'DashboardSummary'],
    }),

    updateSalesOrder: builder.mutation<
      SalesOrder,
      {
        id: string;
        payment_status?: SalesOrder['payment_status'];
        payment_method?: SalesOrder['payment_method'];
        fulfillment_status?: OrderFulfillmentStatus;
        delivery_note?: string;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/sales-orders/${id}/`,
        method: 'PATCH',
        data: body,
        fallback: () => {
          const existing = demoDb.salesOrders.find((o) => o.id === id);
          if (!existing) throw new Error('Sales order not found.');
          const cancelledStates = ['CANCELLED', 'REFUNDED'];
          const prevStatus = existing.payment_status;
          const nextStatus =
            body.fulfillment_status === 'CANCELLED' && !cancelledStates.includes(prevStatus)
              ? 'CANCELLED'
              : (body.payment_status ?? prevStatus);
          if (cancelledStates.includes(prevStatus) && nextStatus !== prevStatus) {
            throw new Error('Cancelled or refunded orders cannot be reopened.');
          }
          if (!cancelledStates.includes(prevStatus) && cancelledStates.includes(nextStatus)) {
            for (const item of existing.line_items) {
              const batch = demoDb.stockBatches.find((b) => b.id === item.batch);
              if (batch) {
                batch.available_qty = Math.min(batch.initial_qty, batch.available_qty + item.quantity);
              }
            }
          }
          const updated: SalesOrder = {
            ...existing,
            payment_status: nextStatus,
            payment_method: body.payment_method ?? existing.payment_method,
            fulfillment_status:
              cancelledStates.includes(nextStatus)
                ? 'CANCELLED'
                : (body.fulfillment_status ?? existing.fulfillment_status),
            delivery_note: body.delivery_note ?? existing.delivery_note,
            status_updated_at: new Date().toISOString(),
          };
          demoDb.salesOrders = demoDb.salesOrders.map((o) => (o.id === id ? updated : o));
          return updated;
        },
      }),
      invalidatesTags: ['SalesOrder', 'StockBatch', 'Medicine', 'AuditLog', 'DashboardSummary', 'PatientPortal'],
    }),

    // ==========================================
    // LAYER 4: PATIENTS, PRESCRIPTIONS & TELEMEDICINE
    // ==========================================
    getPatients: builder.query<Patient[], string | void>({
      query: (tenantId) => ({
        url: '/patients/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.patients.filter((p) => p.tenant === tenantId)
            : [...demoDb.patients],
      }),
      providesTags: ['Patient'],
    }),

    createPatient: builder.mutation<Patient, CreatePatientPayload>({
      query: (body) => ({
        url: '/patients/',
        method: 'POST',
        data: body,
        fallback: () => {
          const newPatient: Patient = {
            id: `pat-${Date.now()}`,
            tenant: body.tenant,
            patient_account: null,
            full_name: body.full_name,
            phone: body.phone,
            gender: body.gender,
            date_of_birth: body.date_of_birth || null,
            blood_group: body.blood_group,
            address: body.address,
            registered_at: new Date().toISOString(),
            medical_profile: {
              id: `mp-${Date.now()}`,
              ...body.medical_profile,
              updated_at: new Date().toISOString(),
            },
          };
          demoDb.patients = [newPatient, ...demoDb.patients];
          return newPatient;
        },
      }),
      invalidatesTags: ['Patient'],
    }),

    getPrescriptions: builder.query<Prescription[], string | void>({
      query: (tenantId) => ({
        url: '/prescriptions/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.prescriptions.filter((rx) => rx.tenant === tenantId)
            : [...demoDb.prescriptions],
      }),
      providesTags: ['Prescription'],
    }),

    verifyPrescription: builder.mutation<Prescription, VerifyPrescriptionPayload>({
      query: ({ id, verification_status, pharmacist_notes }) => ({
        url: `/prescriptions/${id}/`,
        method: 'PATCH',
        data: { verification_status, pharmacist_notes },
        fallback: () => {
          const target = demoDb.prescriptions.find((p) => p.id === id);
          if (!target) throw new Error('Prescription not found.');
          target.verification_status = verification_status;
          target.pharmacist_notes = pharmacist_notes;
          return { ...target };
        },
      }),
      invalidatesTags: ['Prescription', 'AuditLog', 'DashboardSummary'],
    }),

    createPrescription: builder.mutation<
      Prescription,
      {
        tenant: string;
        patient: string;
        doctor_name: string;
        hospital_or_chamber: string;
        prescription_date: string;
        file_url?: string;
        file?: File | null;
      }
    >({
      query: (body) => {
        let data: unknown = body;
        if (body.file && typeof FormData !== 'undefined') {
          const fd = new FormData();
          fd.append('tenant', body.tenant);
          fd.append('patient', body.patient);
          fd.append('doctor_name', body.doctor_name);
          fd.append('hospital_or_chamber', body.hospital_or_chamber);
          if (body.prescription_date) fd.append('prescription_date', body.prescription_date);
          if (body.file_url) fd.append('file_url', body.file_url);
          fd.append('uploaded_file', body.file);
          data = fd;
        }
        return {
          url: '/prescriptions/',
          method: 'POST',
          data,
          fallback: () => {
            const pat = demoDb.patients.find((p) => p.id === body.patient);
            const rx: Prescription = {
              id: `rx-${Date.now()}`,
              tenant: body.tenant,
              patient: body.patient,
              patient_name: pat?.full_name ?? 'Patient',
              uploaded_by_user: null,
              uploaded_by_name: null,
              doctor_name: body.doctor_name,
              hospital_or_chamber: body.hospital_or_chamber,
              prescription_date: body.prescription_date || null,
              file_url:
                body.file && typeof URL !== 'undefined'
                  ? URL.createObjectURL(body.file)
                  : body.file_url || '',
              verification_status: 'PENDING',
              pharmacist_notes: '',
            };
            demoDb.prescriptions = [rx, ...demoDb.prescriptions];
            return rx;
          },
        };
      },
      invalidatesTags: ['Prescription', 'AuditLog', 'DashboardSummary'],
    }),

    getAppointments: builder.query<TelemedicineAppointment[], string | void>({
      query: (tenantId) => ({
        url: '/telemedicine-appointments/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.appointments.filter((a) => a.tenant === tenantId)
            : [...demoDb.appointments],
      }),
      providesTags: ['Appointment'],
    }),

    createAppointment: builder.mutation<
      TelemedicineAppointment,
      {
        tenant: string;
        branch: string | null;
        patient: string;
        doctor_user: string;
        scheduled_at: string;
        duration_minutes: number;
        consultation_mode: TelemedicineAppointment['consultation_mode'];
        consultation_fee: string;
      }
    >({
      query: (body) => ({
        url: '/telemedicine-appointments/',
        method: 'POST',
        data: body,
        fallback: () => {
          const pat = demoDb.patients.find((p) => p.id === body.patient);
          const doc = demoDb.users.find((u) => u.id === body.doctor_user);
          const br = demoDb.branches.find((b) => b.id === body.branch);
          const appt: TelemedicineAppointment = {
            id: `appt-${Date.now()}`,
            tenant: body.tenant,
            branch: body.branch,
            branch_name: br?.branch_name ?? null,
            patient: body.patient,
            patient_name: pat?.full_name ?? 'Patient',
            doctor_user: body.doctor_user,
            doctor_name: doc?.full_name ?? 'Doctor',
            scheduled_at: body.scheduled_at,
            duration_minutes: body.duration_minutes,
            consultation_mode: body.consultation_mode,
            meeting_room_url: `https://meet.pharmacloud.app/room/${String(Date.now()).slice(-6)}`,
            consultation_fee: body.consultation_fee,
            booking_status: 'SCHEDULED',
          };
          demoDb.appointments = [appt, ...demoDb.appointments];
          return appt;
        },
      }),
      invalidatesTags: ['Appointment', 'AuditLog', 'DashboardSummary'],
    }),

    updateAppointmentStatus: builder.mutation<
      TelemedicineAppointment,
      {
        id: string;
        booking_status?: TelemedicineAppointment['booking_status'];
        meeting_room_url?: string;
        scheduled_at?: string;
        doctor_note?: string;
        consultation_mode?: TelemedicineAppointment['consultation_mode'];
        duration_minutes?: number;
      }
    >({
      query: ({ id, ...patchBody }) => ({
        url: `/telemedicine-appointments/${id}/`,
        method: 'PATCH',
        data: patchBody,
        fallback: () => {
          const appt = demoDb.appointments.find((a) => a.id === id);
          if (!appt) throw new Error('Appointment not found.');
          if (patchBody.booking_status) appt.booking_status = patchBody.booking_status;
          if (patchBody.meeting_room_url !== undefined) appt.meeting_room_url = patchBody.meeting_room_url;
          if (patchBody.scheduled_at !== undefined) appt.scheduled_at = patchBody.scheduled_at;
          if (patchBody.doctor_note !== undefined) appt.doctor_note = patchBody.doctor_note;
          if (patchBody.consultation_mode !== undefined) appt.consultation_mode = patchBody.consultation_mode;
          if (patchBody.duration_minutes !== undefined) appt.duration_minutes = patchBody.duration_minutes;

          if (patchBody.booking_status === 'CONFIRMED') {
            demoDb.smartNotifications = [
              {
                id: `notif-conf-${Date.now()}`,
                tenant: appt.tenant,
                patient: appt.patient,
                patient_name: appt.patient_name,
                target_audience: 'PATIENT',
                course: null,
                notification_type: 'APPOINTMENT_CONFIRMED',
                title: `Appointment Confirmed by ${appt.doctor_name}`,
                message: `Confirmed for ${new Date(appt.scheduled_at).toLocaleString()}${appt.meeting_room_url ? ` | Google Meet: ${appt.meeting_room_url}` : ''}${appt.doctor_note ? ` | Doctor Note: ${appt.doctor_note}` : ''}`,
                scheduled_for: new Date().toISOString().slice(0, 10),
                channel: 'IN_APP',
                is_read: false,
                sent_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
              },
              ...demoDb.smartNotifications,
            ];
          }
          return { ...appt };
        },
      }),
      invalidatesTags: ['Appointment', 'SmartNotification', 'DashboardSummary'],
    }),

    getEPrescriptions: builder.query<EPrescription[], string | void>({
      query: (tenantId) => ({
        url: '/e-prescriptions/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.ePrescriptions.filter((e) => e.tenant === tenantId)
            : [...demoDb.ePrescriptions],
      }),
      providesTags: ['EPrescription'],
    }),

    createEPrescription: builder.mutation<EPrescription, CreateEPrescriptionPayload>({
      query: (body) => ({
        url: '/e-prescriptions/',
        method: 'POST',
        data: body,
        fallback: () => {
          const pat = demoDb.patients.find((p) => p.id === body.patient);
          const doc = demoDb.users.find((u) => u.id === body.doctor_user);
          const created: EPrescription = {
            id: `erx-${Date.now()}`,
            tenant: body.tenant,
            appointment: body.appointment,
            patient: body.patient,
            patient_name: pat?.full_name ?? 'Patient',
            doctor_user: body.doctor_user,
            doctor_name: doc?.full_name ?? 'Doctor',
            doctor_qualification: doc?.qualification ?? '',
            doctor_specialty: doc?.specialty ?? '',
            doctor_header_note: body.doctor_header_note ?? '',
            reference_code:
              body.reference_code || Math.random().toString(36).slice(2, 12).toUpperCase(),
            patient_gender: pat?.gender ?? '',
            patient_age: body.patient_age ?? '',
            patient_weight: body.patient_weight ?? '',
            chief_complaints: body.chief_complaints,
            diagnosis: body.diagnosis,
            general_advice: body.general_advice,
            follow_up_note: body.follow_up_note ?? '',
            next_visit_date: body.next_visit_date || null,
            notepad_meta: body.notepad_meta ?? {},
            fulfillment_status: 'PENDING',
            issued_at: new Date().toISOString(),
            items: body.items.map((item, idx) => ({
              id: `eri-${Date.now()}-${idx}`,
              ...item,
            })),
            tests: (body.tests ?? []).map((t, idx) => ({
              id: `ert-${Date.now()}-${idx}`,
              test_name: t.test_name,
              instructions: t.instructions,
              is_completed: t.is_completed ?? false,
            })),
          };
          demoDb.ePrescriptions = [created, ...demoDb.ePrescriptions];
          const today = new Date();
          const startDate = today.toISOString().slice(0, 10);
          const autoCourses = created.items.map((item, idx) => {
            const prescribed = Math.max(Number(item.duration_days || 1), 1);
            const dispensed = prescribed > 10 ? Math.min(10, prescribed) : prescribed;
            const remaining = Math.max(prescribed - dispensed, 0);
            const notifyOnDay = remaining > 0 ? Math.max(dispensed - 1, 0) : 0;
            const nextNotify = new Date(today);
            nextNotify.setDate(nextNotify.getDate() + Math.max(notifyOnDay, 0));
            return {
              id: `crs-erx-${Date.now()}-${idx}`,
              tenant: body.tenant,
              patient: body.patient,
              patient_name: pat?.full_name ?? 'Patient',
              e_prescription_item: item.id,
              medicine: item.medicine ?? null,
              medicine_name: item.medicine_name_text || 'Prescribed Medicine',
              dosage_schedule: item.dosage_schedule || '1+0+1',
              meal_instruction: item.meal_instruction || '',
              prescribed_days: prescribed,
              dispensed_days: dispensed,
              remaining_days: remaining,
              notify_on_day: notifyOnDay,
              next_notification_date: nextNotify.toISOString().slice(0, 10),
              start_date: startDate,
              status: 'ACTIVE' as const,
              taken_count: 0,
              missed_count: 0,
              adherence_pct: null,
              dose_logs: [],
              created_at: new Date().toISOString(),
            };
          });
          if (autoCourses.length > 0) {
            demoDb.medicationCourses = [...autoCourses, ...demoDb.medicationCourses];
          }
          demoDb.smartNotifications = [
            {
              id: `notif-erx-${Date.now()}`,
              tenant: body.tenant,
              patient: body.patient,
              patient_name: pat?.full_name ?? 'Patient',
              target_audience: 'PATIENT',
              course: null,
              notification_type: 'ERX_ISSUED',
              title: `New E-Prescription from ${doc?.full_name ?? 'Doctor'}`,
              message: `Diagnosis: ${created.diagnosis}. ${created.items.length} prescribed medicine(s) synced to your dashboard.`,
              scheduled_for: startDate,
              channel: 'IN_APP',
              is_read: false,
              sent_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
            },
            ...demoDb.smartNotifications,
          ];
          return created;
        },
      }),
      invalidatesTags: ['EPrescription', 'MedicationCourse', 'SmartNotification', 'DashboardSummary'],
    }),

    updateEPrescription: builder.mutation<EPrescription, UpdateEPrescriptionPayload>({
      query: ({ id, ...patch }) => ({
        url: `/e-prescriptions/${id}/`,
        method: 'PATCH',
        data: patch,
        fallback: () => {
          const idx = demoDb.ePrescriptions.findIndex((e) => e.id === id);
          if (idx === -1) throw new Error('E-Prescription not found.');
          const prev = demoDb.ePrescriptions[idx];
          const updated: EPrescription = {
            ...prev,
            ...patch,
            items: patch.items
              ? patch.items.map((item, i) => ({ id: `eri-${Date.now()}-${i}`, ...item }))
              : prev.items,
            tests: patch.tests
              ? patch.tests.map((t, i) => ({
                  id: `ert-${Date.now()}-${i}`,
                  test_name: t.test_name,
                  instructions: t.instructions,
                  is_completed: t.is_completed ?? false,
                }))
              : prev.tests,
          };
          demoDb.ePrescriptions[idx] = updated;
          return updated;
        },
      }),
      invalidatesTags: ['EPrescription', 'MedicationCourse', 'DashboardSummary'],
    }),

    deleteEPrescription: builder.mutation<{ id: string }, string>({
      query: (id) => ({
        url: `/e-prescriptions/${id}/`,
        method: 'DELETE',
        fallback: () => {
          demoDb.ePrescriptions = demoDb.ePrescriptions.filter((e) => e.id !== id);
          return { id };
        },
      }),
      invalidatesTags: ['EPrescription', 'MedicationCourse', 'DashboardSummary'],
    }),

    getRefillReminders: builder.query<RefillReminder[], string | void>({
      query: (tenantId) => ({
        url: '/refill-reminders/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.refillReminders.filter((r) => r.tenant === tenantId)
            : [...demoDb.refillReminders],
      }),
      providesTags: ['RefillReminder'],
    }),

    createRefillReminder: builder.mutation<
      RefillReminder,
      {
        tenant: string;
        patient: string;
        medicine: string;
        next_refill_date: string;
        channel: RefillReminder['channel'];
      }
    >({
      query: (body) => ({
        url: '/refill-reminders/',
        method: 'POST',
        data: body,
        fallback: () => {
          const pat = demoDb.patients.find((p) => p.id === body.patient);
          const med = demoDb.medicines.find((m) => m.id === body.medicine);
          const rem: RefillReminder = {
            id: `ref-${Date.now()}`,
            tenant: body.tenant,
            patient: body.patient,
            patient_name: pat?.full_name ?? 'Patient',
            medicine: body.medicine,
            medicine_name: med?.brand_name ?? 'Medicine',
            next_refill_date: body.next_refill_date,
            channel: body.channel,
            reminder_status: 'SCHEDULED',
          };
          demoDb.refillReminders = [rem, ...demoDb.refillReminders];
          return rem;
        },
      }),
      invalidatesTags: ['RefillReminder'],
    }),

    updateRefillReminder: builder.mutation<
      RefillReminder,
      { id: string; reminder_status: RefillReminder['reminder_status'] }
    >({
      query: ({ id, reminder_status }) => ({
        url: `/refill-reminders/${id}/`,
        method: 'PATCH',
        data: { reminder_status },
        fallback: () => {
          const rem = demoDb.refillReminders.find((r) => r.id === id);
          if (!rem) throw new Error('Refill reminder not found.');
          rem.reminder_status = reminder_status;
          return { ...rem };
        },
      }),
      invalidatesTags: ['RefillReminder'],
    }),

    // ==========================================
    // PATIENT SELF-SERVICE PORTAL
    // ==========================================
    getPatientPortalOverview: builder.query<PatientPortalOverview, void>({
      query: () => ({
        url: '/patient-portal/overview/',
        fallback: () => {
          const profiles = demoDb.patients.filter((p) => p.patient_account === 'pa-1');
          const patIds = profiles.map((p) => p.id);
          return {
            account: {
              id: 'pa-1',
              phone: '+8801711000001',
              email: 'patient@example.invalid',
              is_verified: true,
            },
            profiles,
            prescriptions: demoDb.prescriptions.filter((rx) => patIds.includes(rx.patient)),
            appointments: demoDb.appointments.filter((a) => patIds.includes(a.patient)),
            e_prescriptions: demoDb.ePrescriptions.filter((e) => patIds.includes(e.patient)),
            refill_reminders: demoDb.refillReminders.filter((r) => patIds.includes(r.patient)),
            courses: demoDb.medicationCourses.filter((c) => patIds.includes(c.patient)),
            notifications: demoDb.smartNotifications.filter(
              (n) => Boolean(n.patient) && patIds.includes(n.patient as string) && (!n.target_audience || n.target_audience === 'PATIENT')
            ),
            available_batches: demoDb.stockBatches.filter((b) => b.available_qty > 0 && !b.is_expired),
            sales_orders: demoDb.salesOrders.filter((o) => o.patient && patIds.includes(o.patient)),
            doctors: demoDb.users.filter((u) => u.user_type === 'DOCTOR'),
          };
        },
      }),
      providesTags: [
        'PatientPortal',
        'Patient',
        'Prescription',
        'Appointment',
        'EPrescription',
        'MedicationCourse',
        'SmartNotification',
        'RefillReminder',
        'SalesOrder',
        'StockBatch',
      ],
    }),

    getDoctorAvailability: builder.query<
      DoctorAvailabilityResponse,
      { doctorId: string; date: string }
    >({
      query: ({ doctorId, date }) => ({
        url: `/patient-portal/doctors/${doctorId}/availability/`,
        params: { date },
        fallback: () => {
          const doc = demoDb.users.find((u) => u.id === doctorId);
          if (!doc) throw new Error('Doctor not found.');
          const parsed = new Date(`${date}T00:00:00`);
          const weekday = parsed.toLocaleDateString('en-US', { weekday: 'short' });
          const allowed = (doc.available_days || 'Sun,Mon,Tue,Wed,Thu')
            .split(',')
            .map((d) => d.trim().toLowerCase().slice(0, 3));
          const isAvailableDay = allowed.includes(weekday.toLowerCase().slice(0, 3));
          const startHour = doc.slot_start_hour ?? 10;
          const endHour = doc.slot_end_hour ?? 20;
          const slots: DoctorAvailabilityResponse['slots'] = [];
          if (isAvailableDay) {
            for (let hour = startHour; hour < endHour; hour += 1) {
              for (const min of [0, 30]) {
                const hh = String(hour).padStart(2, '0');
                const mm = String(min).padStart(2, '0');
                const iso = `${date}T${hh}:${mm}:00`;
                const slotTime = new Date(iso).getTime();
                const hasConflict = demoDb.appointments.some((a) => {
                  if (a.doctor_user !== doctorId) return false;
                  if (['CANCELLED', 'NO_SHOW', 'COMPLETED'].includes(a.booking_status)) return false;
                  const diffMin = Math.abs(new Date(a.scheduled_at).getTime() - slotTime) / 60000;
                  return diffMin < 20;
                });
                slots.push({
                  time: `${hh}:${mm}`,
                  label: new Date(iso).toLocaleTimeString('en-US', {
                    hour: 'numeric',
                    minute: '2-digit',
                  }),
                  iso: new Date(iso).toISOString(),
                  is_free: !hasConflict,
                });
              }
            }
          }
          return {
            doctor: doc,
            date,
            weekday,
            is_available_day: isAvailableDay,
            slots,
          };
        },
      }),
      providesTags: ['Appointment'],
    }),

    patientUploadPrescription: builder.mutation<
      Prescription,
      {
        patient: string;
        doctor_name: string;
        hospital_or_chamber: string;
        prescription_date: string;
        file_url?: string;
        file?: File | null;
      }
    >({
      query: (body) => {
        let data: unknown = body;
        if (body.file && typeof FormData !== 'undefined') {
          const fd = new FormData();
          fd.append('patient', body.patient);
          fd.append('doctor_name', body.doctor_name);
          fd.append('hospital_or_chamber', body.hospital_or_chamber);
          if (body.prescription_date) fd.append('prescription_date', body.prescription_date);
          if (body.file_url) fd.append('file_url', body.file_url);
          fd.append('uploaded_file', body.file);
          data = fd;
        }
        return {
          url: '/patient-portal/prescriptions/',
          method: 'POST',
          data,
          fallback: () => {
            const pat = demoDb.patients.find((p) => p.id === body.patient);
            const rx: Prescription = {
              id: `rx-${Date.now()}`,
              tenant: pat?.tenant ?? demoDb.tenants[0].id,
              patient: body.patient,
              patient_name: pat?.full_name ?? 'Patient',
              uploaded_by_user: null,
              uploaded_by_name: null,
              doctor_name: body.doctor_name,
              hospital_or_chamber: body.hospital_or_chamber,
              prescription_date: body.prescription_date || null,
              file_url:
                body.file && typeof URL !== 'undefined'
                  ? URL.createObjectURL(body.file)
                  : body.file_url || '',
              verification_status: 'PENDING',
              pharmacist_notes: '',
            };
            demoDb.prescriptions = [rx, ...demoDb.prescriptions];
            return rx;
          },
        };
      },
      invalidatesTags: ['Prescription', 'PatientPortal'],
    }),

    updateEPrescriptionTest: builder.mutation<
      {
        id: string;
        test_name: string;
        instructions: string;
        is_completed: boolean;
        report_url: string;
        result_notes: string;
        completed_at: string | null;
      },
      {
        id: string;
        is_completed?: boolean;
        result_notes?: string;
        report_url?: string;
        file?: File | null;
      }
    >({
      query: ({ id, ...body }) => {
        let data: unknown = body;
        if (body.file && typeof FormData !== 'undefined') {
          const fd = new FormData();
          if (body.is_completed !== undefined) fd.append('is_completed', String(body.is_completed));
          if (body.result_notes !== undefined) fd.append('result_notes', body.result_notes);
          if (body.report_url !== undefined) fd.append('report_url', body.report_url);
          fd.append('report_file', body.file);
          data = fd;
        }
        return {
          url: `/e-prescription-tests/${id}/`,
          method: 'PATCH',
          data,
          fallback: () => ({
            id,
            test_name: 'Lab Test',
            instructions: '',
            is_completed: body.is_completed ?? true,
            report_url:
              body.file && typeof URL !== 'undefined'
                ? URL.createObjectURL(body.file)
                : body.report_url || '',
            result_notes: body.result_notes ?? '',
            completed_at: new Date().toISOString(),
          }),
        };
      },
      invalidatesTags: ['EPrescription', 'PatientPortal', 'DashboardSummary'],
    }),

    patientBookAppointment: builder.mutation<
      TelemedicineAppointment,
      {
        patient: string;
        doctor_user: string;
        scheduled_at: string;
        duration_minutes: number;
        consultation_mode: TelemedicineAppointment['consultation_mode'];
        patient_note?: string;
        consultation_fee?: string;
        payment_gateway?: string;
        transaction_ref?: string;
      }
    >({
      query: (body) => ({
        url: '/patient-portal/appointments/',
        method: 'POST',
        data: body,
        fallback: () => {
          const pat = demoDb.patients.find((p) => p.id === body.patient);
          const doc = demoDb.users.find((u) => u.id === body.doctor_user);
          const appt: TelemedicineAppointment = {
            id: `appt-${Date.now()}`,
            tenant: pat?.tenant ?? demoDb.tenants[0].id,
            branch: doc?.branch ?? null,
            branch_name: doc?.branch_name ?? null,
            patient: body.patient,
            patient_name: pat?.full_name ?? 'Patient',
            doctor_user: body.doctor_user,
            doctor_name: doc?.full_name ?? 'Doctor',
            doctor_specialty: doc?.specialty ?? '',
            scheduled_at: body.scheduled_at,
            duration_minutes: body.duration_minutes,
            consultation_mode: body.consultation_mode,
            meeting_room_url: `https://meet.pharmacloud.app/room/${String(Date.now()).slice(-6)}`,
            consultation_fee: body.consultation_fee || doc?.consultation_fee || '500.00',
            booking_status: 'PENDING',
            doctor_note: '',
            patient_note: body.patient_note ?? '',
          };
          demoDb.appointments = [appt, ...demoDb.appointments];
          demoDb.smartNotifications = [
            {
              id: `notif-book-${Date.now()}`,
              tenant: appt.tenant,
              patient: appt.patient,
              patient_name: appt.patient_name,
              recipient_user: appt.doctor_user,
              target_audience: 'DOCTOR',
              course: null,
              notification_type: 'APPOINTMENT_BOOKED',
              title: `New Appointment Request: ${appt.patient_name}`,
              message: `${appt.patient_name} requested a ${appt.consultation_mode} consult for ${new Date(appt.scheduled_at).toLocaleString()}.`,
              scheduled_for: new Date().toISOString().slice(0, 10),
              channel: 'IN_APP',
              is_read: false,
              sent_at: new Date().toISOString(),
              created_at: new Date().toISOString(),
            },
            ...demoDb.smartNotifications,
          ];
          return appt;
        },
      }),
      invalidatesTags: ['Appointment', 'SmartNotification'],
    }),

    patientUpdateProfile: builder.mutation<
      Patient,
      {
        patient?: string;
        full_name?: string;
        gender?: Patient['gender'];
        date_of_birth?: string | null;
        blood_group?: Patient['blood_group'];
        address?: string;
        drug_allergies?: string;
        chronic_conditions?: string;
        current_medications?: string;
        emergency_notes?: string;
      }
    >({
      query: (body) => ({
        url: '/patient-portal/profile/',
        method: 'PATCH',
        data: body,
        fallback: () => {
          const target =
            (body.patient
              ? demoDb.patients.find((p) => p.id === body.patient)
              : demoDb.patients.find((p) => p.patient_account === 'pa-1')) ?? demoDb.patients[0];
          if (!target) throw new Error('Patient profile not found.');
          if (body.full_name !== undefined) target.full_name = body.full_name;
          if (body.gender !== undefined) target.gender = body.gender;
          if (body.date_of_birth !== undefined) target.date_of_birth = body.date_of_birth;
          if (body.blood_group !== undefined) target.blood_group = body.blood_group;
          if (body.address !== undefined) target.address = body.address;
          const prevMed = target.medical_profile ?? {
            id: `pmp-${target.id}`,
            drug_allergies: '',
            chronic_conditions: '',
            current_medications: '',
            emergency_notes: '',
            updated_at: new Date().toISOString(),
          };
          target.medical_profile = {
            ...prevMed,
            drug_allergies: body.drug_allergies ?? prevMed.drug_allergies,
            chronic_conditions: body.chronic_conditions ?? prevMed.chronic_conditions,
            current_medications: body.current_medications ?? prevMed.current_medications,
            emergency_notes: body.emergency_notes ?? prevMed.emergency_notes,
            updated_at: new Date().toISOString(),
          };
          return { ...target };
        },
      }),
      invalidatesTags: ['Patient'],
    }),

    // ==========================================
    // CUSTOM SUBDOMAIN, SUPER ADMIN & PLAN BUILDER
    // ==========================================
    resolveTenantBySlug: builder.query<ResolvedTenantWorkspace, string>({
      query: (slug) => ({
        url: `/tenants/resolve/${slug}/`,
        fallback: () => {
          const tenant =
            demoDb.tenants.find((t) => t.slug_subdomain.toLowerCase() === slug.toLowerCase()) ??
            demoDb.tenants[0];
          return {
            tenant: {
              id: tenant.id,
              pharmacy_name: tenant.pharmacy_name,
              slug_subdomain: tenant.slug_subdomain,
              account_status: tenant.account_status,
              logo_url: tenant.logo_url,
              tagline: tenant.tagline,
            },
            branches: demoDb.branches.filter((b) => b.tenant === tenant.id && b.is_active),
            doctors: demoDb.users
              .filter((u) => u.tenant === tenant.id && u.user_type === 'DOCTOR' && u.is_active)
              .map((d) => ({ id: d.id, full_name: d.full_name, branch: d.branch })),
            categories: demoDb.medicineCategories.filter((c) => c.tenant === tenant.id && c.is_active),
            featured_batches: demoDb.stockBatches.filter(
              (b) => b.tenant === tenant.id && b.available_qty > 0 && !b.is_expired
            ),
            total_medicines: demoDb.medicines.filter((m) => m.tenant === tenant.id).length,
          };
        },
      }),
      providesTags: ['Tenant', 'Branch', 'MedicineCategory', 'StockBatch'],
    }),

    updateMyWorkspace: builder.mutation<
      Tenant,
      {
        pharmacy_name?: string;
        slug_subdomain?: string;
        owner_phone?: string;
        drug_license_no?: string;
        logo_url?: string;
        tagline?: string;
      }
    >({
      query: (body) => ({
        url: '/tenants/my-workspace/',
        method: 'PATCH',
        data: body,
        fallback: () => {
          const tenant = demoDb.tenants[0];
          Object.assign(tenant, body, { updated_at: new Date().toISOString() });
          return { ...tenant };
        },
      }),
      invalidatesTags: ['Tenant', 'AuditLog', 'DashboardSummary'],
    }),

    getSuperAdminOverview: builder.query<SuperAdminOverview, void>({
      query: () => ({
        url: '/super-admin/overview/',
        fallback: () => {
          const salesRev = demoDb.salesOrders.reduce((acc, o) => acc + Number(o.net_total || 0), 0);
          const subRev = demoDb.subscriptionInvoices
            .filter((i) => i.payment_status === 'PAID')
            .reduce((acc, i) => acc + Number(i.amount || 0), 0);
          const subPending = demoDb.subscriptionInvoices
            .filter((i) => i.payment_status === 'PENDING')
            .reduce((acc, i) => acc + Number(i.amount || 0), 0);
          const purchaseVal = demoDb.stockBatches.reduce(
            (acc, b) => acc + b.initial_qty * Number(b.purchase_price || 0),
            0
          );
          const stockCostVal = demoDb.stockBatches.reduce(
            (acc, b) => acc + b.available_qty * Number(b.purchase_price || 0),
            0
          );
          const stockRetailVal = demoDb.stockBatches.reduce(
            (acc, b) => acc + b.available_qty * Number(b.selling_price || 0),
            0
          );

          return {
            counts: {
              tenants: demoDb.tenants.length,
              active_tenants: demoDb.tenants.filter((t) => t.account_status === 'ACTIVE').length,
              trial_tenants: demoDb.tenants.filter((t) => t.account_status === 'TRIAL').length,
              suspended_tenants: demoDb.tenants.filter((t) => t.account_status === 'SUSPENDED').length,
              branches: demoDb.branches.length,
              doctors: demoDb.users.filter((u) => u.user_type === 'DOCTOR').length,
              categories: demoDb.medicineCategories.length,
              medicines: demoDb.medicines.length,
              patients: demoDb.patients.length,
              total_orders: demoDb.salesOrders.length,
              active_courses: demoDb.medicationCourses.filter((c) => c.status === 'ACTIVE').length,
              smart_notifications: demoDb.smartNotifications.length,
              audit_logs: demoDb.auditLogs.length,
              sales_revenue: salesRev.toFixed(2),
              subscription_revenue: subRev.toFixed(2),
              pending_subscription_revenue: subPending.toFixed(2),
            },
            commerce_overview: {
              total_purchase_value: purchaseVal.toFixed(2),
              current_stock_cost_value: stockCostVal.toFixed(2),
              current_stock_retail_value: stockRetailVal.toFixed(2),
              total_sales_revenue: salesRev.toFixed(2),
              total_orders: demoDb.salesOrders.length,
              subscription_paid: subRev.toFixed(2),
              subscription_pending: subPending.toFixed(2),
            },
            subscribers: demoDb.tenants.map((t) => {
              const sub = demoDb.tenantSubscriptions.find((s) => s.tenant === t.id);
              const plan = demoDb.plans.find((p) => p.id === sub?.plan);
              const paidAmt = demoDb.subscriptionInvoices
                .filter((i) => i.tenant === t.id && i.payment_status === 'PAID')
                .reduce((acc, i) => acc + Number(i.amount || 0), 0);
              const pendAmt = demoDb.subscriptionInvoices
                .filter((i) => i.tenant === t.id && i.payment_status === 'PENDING')
                .reduce((acc, i) => acc + Number(i.amount || 0), 0);
              return {
                tenant_id: t.id,
                pharmacy_name: t.pharmacy_name,
                slug_subdomain: t.slug_subdomain,
                owner_name: t.owner_name,
                owner_email: t.owner_email,
                drug_license_no: t.drug_license_no,
                account_status: t.account_status,
                subscription_id: sub?.id ?? null,
                plan_id: sub?.plan ?? null,
                plan_name: sub?.plan_name ?? 'No Plan',
                plan_code: sub?.plan_code ?? '',
                billing_cycle: sub?.billing_cycle ?? 'MONTHLY',
                subscription_status: sub?.status ?? 'NONE',
                start_date: sub?.start_date ?? null,
                end_date: sub?.end_date ?? null,
                active_users: demoDb.users.filter((u) => u.tenant === t.id && u.is_active).length,
                max_users: plan?.max_users ?? 0,
                active_branches: demoDb.branches.filter((b) => b.tenant === t.id && b.is_active).length,
                max_branches: plan?.max_branches ?? 0,
                total_paid: paidAmt.toFixed(2),
                pending_amount: pendAmt.toFixed(2),
              };
            }),
            categories: demoDb.medicineCategories.map((c) => ({
              id: c.id,
              name: c.name,
              tenant_name: demoDb.tenants.find((t) => t.id === c.tenant)?.pharmacy_name ?? 'Tenant',
              medicine_count: demoDb.medicines.filter((m) => m.category === c.id).length,
              is_active: c.is_active,
            })),
            doctors: demoDb.users
              .filter((u) => u.user_type === 'DOCTOR')
              .map((d) => ({
                id: d.id,
                full_name: d.full_name,
                email: d.email,
                phone: d.phone,
                tenant_name: demoDb.tenants.find((t) => t.id === d.tenant)?.pharmacy_name ?? 'Tenant',
                branch_name: d.branch_name,
                appointments_count: demoDb.appointments.filter((a) => a.doctor_user === d.id).length,
                erx_count: demoDb.ePrescriptions.filter((e) => e.doctor_user === d.id).length,
              })),
            recent_orders: demoDb.salesOrders.map((o) => ({
              id: o.id,
              invoice_no: o.invoice_no,
              tenant_name: demoDb.tenants.find((t) => t.id === o.tenant)?.pharmacy_name ?? 'Tenant',
              branch_name: demoDb.branches.find((b) => b.id === o.branch)?.branch_name ?? 'Branch',
              net_total: o.net_total,
              payment_method: o.payment_method,
              created_at: o.created_at,
            })),
            recent_audit_logs: demoDb.auditLogs.map((a) => ({
              id: a.id,
              tenant_name: demoDb.tenants.find((t) => t.id === a.tenant)?.pharmacy_name ?? 'Platform',
              user_name: a.user_name ?? 'System',
              action_type: a.action_type,
              entity_name: a.entity_name,
              change_details: a.change_details,
              created_at: a.created_at,
            })),
            system_health: {
              database_status: 'HEALTHY',
              auth_engine: 'SimpleJWT (HS256)',
              total_models: 33,
              revoked_tokens_count: 0,
              total_users: demoDb.users.length,
              total_super_admins: 2,
              server_time: new Date().toISOString(),
            },
          };
        },
      }),
      providesTags: [
        'SuperAdminOverview',
        'Tenant',
        'TenantSubscription',
        'SubscriptionInvoice',
        'MedicineCategory',
        'SalesOrder',
        'AuditLog',
      ],
    }),

    getSuperAdminTenantDetail: builder.query<SuperAdminTenantDetail, string>({
      query: (tenantId) => ({
        url: `/super-admin/tenants/${tenantId}/details/`,
        fallback: () => {
          const tenant = demoDb.tenants.find((t) => t.id === tenantId);
          if (!tenant) throw new Error('Tenant not found.');

          const sub = demoDb.tenantSubscriptions.find((s) => s.tenant === tenantId);
          const plan = demoDb.plans.find((p) => p.id === sub?.plan);
          const paidSum = demoDb.subscriptionInvoices
            .filter((i) => i.tenant === tenantId && i.payment_status === 'PAID')
            .reduce((acc, i) => acc + Number(i.amount || 0), 0);
          const pendingSum = demoDb.subscriptionInvoices
            .filter((i) => i.tenant === tenantId && i.payment_status === 'PENDING')
            .reduce((acc, i) => acc + Number(i.amount || 0), 0);

          const tenantBranches = demoDb.branches.filter((b) => b.tenant === tenantId);
          const tenantBatches = demoDb.stockBatches.filter((b) => b.tenant === tenantId);
          const tenantMeds = demoDb.medicines.filter((m) => m.tenant === tenantId);

          let lowStockCount = 0;
          let outOfStockCount = 0;
          const medicines = tenantMeds.map((med) => {
            const batches = tenantBatches.filter((b) => b.medicine === med.id);
            const totalAvail = batches.reduce((s, b) => s + b.available_qty, 0);
            const activePool = batches.filter((b) => b.available_qty > 0);
            const pool = activePool.length > 0 ? activePool : batches;
            const prices = pool.map((b) => Number(b.selling_price || 0));
            const sortedExp = [...pool].sort((a, b) => a.expiry_date.localeCompare(b.expiry_date));
            const stockStatus: 'IN_STOCK' | 'LOW_STOCK' | 'OUT_OF_STOCK' =
              totalAvail === 0
                ? 'OUT_OF_STOCK'
                : totalAvail <= med.reorder_threshold
                ? 'LOW_STOCK'
                : 'IN_STOCK';
            if (stockStatus === 'OUT_OF_STOCK') outOfStockCount += 1;
            else if (stockStatus === 'LOW_STOCK') lowStockCount += 1;

            return {
              id: med.id,
              brand_name: med.brand_name,
              generic_name: med.generic_name,
              category_name:
                med.category_name ||
                demoDb.medicineCategories.find((c) => c.id === med.category)?.name ||
                'Uncategorized',
              strength: med.strength,
              dosage_form: med.dosage_form,
              manufacturer: med.manufacturer,
              barcode: med.barcode ?? '',
              reorder_threshold: med.reorder_threshold,
              requires_prescription: med.requires_prescription,
              total_available_qty: totalAvail,
              batch_count: batches.length,
              earliest_expiry: sortedExp[0]?.expiry_date ?? null,
              min_selling_price: (prices.length ? Math.min(...prices) : 0).toFixed(2),
              max_selling_price: (prices.length ? Math.max(...prices) : 0).toFixed(2),
              stock_status: stockStatus,
              batches: batches.map((b) => ({
                id: b.id,
                batch_number: b.batch_number,
                branch_name:
                  tenantBranches.find((br) => br.id === b.branch)?.branch_name ?? 'Branch',
                rack_label: b.rack_location ?? 'Unassigned',
                supplier_name: b.supplier_name ?? 'Direct',
                available_qty: b.available_qty,
                purchase_price: b.purchase_price,
                selling_price: b.selling_price,
                expiry_date: b.expiry_date,
              })),
            };
          });

          const totalUnits = tenantBatches.reduce((s, b) => s + b.available_qty, 0);
          const stockCost = tenantBatches.reduce(
            (s, b) => s + b.available_qty * Number(b.purchase_price || 0),
            0
          );
          const stockRetail = tenantBatches.reduce(
            (s, b) => s + b.available_qty * Number(b.selling_price || 0),
            0
          );
          const nearExpiryBatches = tenantBatches.filter(
            (b) => b.available_qty > 0 && daysUntilExpiry(b.expiry_date) <= 60
          ).length;

          const tenantUsers = demoDb.users.filter((u) => u.tenant === tenantId);
          const staff = tenantUsers
            .filter((u) => u.user_type !== 'DOCTOR')
            .map((u) => ({
              id: u.id,
              full_name: u.full_name,
              email: u.email,
              phone: u.phone,
              user_type: u.user_type,
              branch_name: u.branch_name ?? 'All Branches',
              is_active: u.is_active,
              roles: u.roles.map((r) => r.name),
              last_login_at: u.last_login_at,
            }));
          const doctors = tenantUsers
            .filter((u) => u.user_type === 'DOCTOR')
            .map((d) => {
              const appts = demoDb.appointments.filter((a) => a.doctor_user === d.id);
              return {
                id: d.id,
                full_name: d.full_name,
                email: d.email,
                phone: d.phone,
                user_type: d.user_type,
                branch_name: d.branch_name ?? 'All Branches',
                is_active: d.is_active,
                roles: d.roles.map((r) => r.name),
                last_login_at: d.last_login_at,
                appointments_count: appts.length,
                completed_appointments_count: appts.filter(
                  (a) => a.booking_status === 'COMPLETED'
                ).length,
                erx_count: demoDb.ePrescriptions.filter((e) => e.doctor_user === d.id).length,
              };
            });

          const tenantOrders = demoDb.salesOrders.filter((o) => o.tenant === tenantId);
          const patients = demoDb.patients
            .filter((p) => p.tenant === tenantId)
            .map((p) => {
              const pOrders = tenantOrders.filter((o) => o.patient === p.id);
              const spent = pOrders.reduce((s, o) => s + Number(o.net_total || 0), 0);
              return {
                id: p.id,
                full_name: p.full_name,
                phone: p.phone,
                gender: p.gender,
                date_of_birth: p.date_of_birth,
                blood_group: p.blood_group,
                address: p.address,
                registered_at: p.registered_at,
                drug_allergies: p.medical_profile?.drug_allergies ?? '',
                chronic_conditions: p.medical_profile?.chronic_conditions ?? '',
                current_medications: p.medical_profile?.current_medications ?? '',
                prescriptions_count: demoDb.prescriptions.filter((rx) => rx.patient === p.id)
                  .length,
                appointments_count: demoDb.appointments.filter((a) => a.patient === p.id).length,
                active_courses_count: demoDb.medicationCourses.filter(
                  (c) => c.patient === p.id && c.status === 'ACTIVE'
                ).length,
                orders_count: pOrders.length,
                total_spent: spent.toFixed(2),
              };
            });

          const totalSalesRev = tenantOrders.reduce((s, o) => s + Number(o.net_total || 0), 0);

          return {
            tenant: {
              id: tenant.id,
              pharmacy_name: tenant.pharmacy_name,
              slug_subdomain: tenant.slug_subdomain,
              owner_name: tenant.owner_name,
              owner_email: tenant.owner_email,
              owner_phone: tenant.owner_phone,
              drug_license_no: tenant.drug_license_no,
              logo_url: tenant.logo_url,
              tagline: tenant.tagline,
              account_status: tenant.account_status,
              created_at: tenant.created_at,
            },
            subscription: {
              plan_name: sub?.plan_name ?? 'No Plan',
              plan_code: sub?.plan_code ?? '',
              billing_cycle: sub?.billing_cycle ?? 'MONTHLY',
              status: sub?.status ?? 'NONE',
              start_date: sub?.start_date ?? null,
              end_date: sub?.end_date ?? null,
              max_users: plan?.max_users ?? 0,
              max_branches: plan?.max_branches ?? 0,
              total_paid: paidSum.toFixed(2),
              pending_amount: pendingSum.toFixed(2),
            },
            counts: {
              total_branches: tenantBranches.length,
              total_medicines: medicines.length,
              total_stock_units: totalUnits,
              low_stock_medicines: lowStockCount,
              out_of_stock_medicines: outOfStockCount,
              near_expiry_batches: nearExpiryBatches,
              current_stock_cost_value: stockCost.toFixed(2),
              current_stock_retail_value: stockRetail.toFixed(2),
              total_staff: staff.length,
              total_doctors: doctors.length,
              total_patients: patients.length,
              total_orders: tenantOrders.length,
              total_sales_revenue: totalSalesRev.toFixed(2),
              total_appointments: doctors.reduce((s, d) => s + d.appointments_count, 0),
              total_erx: doctors.reduce((s, d) => s + d.erx_count, 0),
              active_courses: patients.reduce((s, p) => s + p.active_courses_count, 0),
            },
            branches: tenantBranches,
            medicines,
            staff,
            doctors,
            patients,
            recent_orders: tenantOrders.slice(0, 15).map((o) => ({
              id: o.id,
              invoice_no: o.invoice_no,
              branch_name:
                tenantBranches.find((b) => b.id === o.branch)?.branch_name ?? 'Branch',
              patient_name:
                demoDb.patients.find((p) => p.id === o.patient)?.full_name ?? 'Walk-in Customer',
              net_total: o.net_total,
              payment_method: o.payment_method,
              payment_status: o.payment_status,
              created_at: o.created_at,
            })),
          };
        },
      }),
      providesTags: [
        'Tenant',
        'Medicine',
        'StockBatch',
        'User',
        'Patient',
        'SalesOrder',
        'SuperAdminOverview',
      ],
    }),

    createSubscriptionPlan: builder.mutation<
      SubscriptionPlan,
      {
        plan_name: string;
        plan_code: string;
        monthly_price: string | number;
        yearly_price: string | number;
        max_users: number;
        max_branches: number;
        is_active?: boolean;
        feature_toggles?: Record<string, { is_enabled: boolean; usage_limit?: number | null }>;
      }
    >({
      query: (body) => ({
        url: '/subscription-plans/',
        method: 'POST',
        data: body,
        fallback: () => {
          const planId = `plan-${Date.now()}`;
          const plan: SubscriptionPlan = {
            id: planId,
            plan_name: body.plan_name,
            plan_code: body.plan_code.toLowerCase(),
            monthly_price: Number(body.monthly_price).toFixed(2),
            yearly_price: Number(body.yearly_price).toFixed(2),
            max_users: body.max_users,
            max_branches: body.max_branches,
            is_active: body.is_active ?? true,
            plan_features: SEED_FEATURES.map((feat, idx) => {
              const cfg = body.feature_toggles?.[feat.feature_key];
              return {
                id: `pf-${Date.now()}-${idx}`,
                plan: planId,
                feature: feat.id,
                feature_key: feat.feature_key,
                feature_name: feat.feature_name,
                module_category: feat.module_category,
                is_enabled: cfg ? cfg.is_enabled : true,
                usage_limit: cfg?.usage_limit ?? null,
              };
            }),
          };
          demoDb.plans = [...demoDb.plans, plan];
          return plan;
        },
      }),
      invalidatesTags: ['SubscriptionPlan', 'SuperAdminOverview'],
    }),

    updateSubscriptionPlan: builder.mutation<
      SubscriptionPlan,
      {
        id: string;
        plan_name?: string;
        monthly_price?: string | number;
        yearly_price?: string | number;
        max_users?: number;
        max_branches?: number;
        is_active?: boolean;
      }
    >({
      query: ({ id, ...body }) => ({
        url: `/subscription-plans/${id}/`,
        method: 'PATCH',
        data: body,
        fallback: () => {
          const plan = demoDb.plans.find((p) => p.id === id);
          if (!plan) throw new Error('Plan not found.');
          if (body.plan_name !== undefined) plan.plan_name = body.plan_name;
          if (body.monthly_price !== undefined)
            plan.monthly_price = Number(body.monthly_price).toFixed(2);
          if (body.yearly_price !== undefined)
            plan.yearly_price = Number(body.yearly_price).toFixed(2);
          if (body.max_users !== undefined) plan.max_users = body.max_users;
          if (body.max_branches !== undefined) plan.max_branches = body.max_branches;
          if (body.is_active !== undefined) plan.is_active = body.is_active;
          return { ...plan };
        },
      }),
      invalidatesTags: ['SubscriptionPlan', 'SuperAdminOverview'],
    }),

    updatePlanFeature: builder.mutation<PlanFeature, { id: string; is_enabled: boolean; usage_limit?: number | null }>({
      query: ({ id, ...body }) => ({
        url: `/plan-features/${id}/`,
        method: 'PATCH',
        data: body,
        fallback: () => {
          for (const plan of demoDb.plans) {
            const pf = plan.plan_features.find((f) => f.id === id);
            if (pf) {
              pf.is_enabled = body.is_enabled;
              if (body.usage_limit !== undefined) pf.usage_limit = body.usage_limit;
              return { ...pf };
            }
          }
          throw new Error('Plan feature not found.');
        },
      }),
      invalidatesTags: ['SubscriptionPlan', 'SuperAdminOverview'],
    }),

    // ==========================================
    // MEDICATION COURSES, DOSE TRACKER & SMART ALERTS
    // ==========================================
    getMedicationCourses: builder.query<MedicationCourse[], { tenantId?: string; patientId?: string } | void>({
      query: (arg) => ({
        url: '/medication-courses/',
        params: arg ? { tenant: arg.tenantId, patient: arg.patientId } : undefined,
        fallback: () =>
          demoDb.medicationCourses.filter(
            (c) => (!arg?.tenantId || c.tenant === arg.tenantId) && (!arg?.patientId || c.patient === arg.patientId)
          ),
      }),
      providesTags: ['MedicationCourse'],
    }),

    createMedicationCourse: builder.mutation<
      MedicationCourse,
      {
        tenant: string;
        patient: string;
        medicine?: string | null;
        medicine_name?: string;
        dosage_schedule: string;
        prescribed_days: number;
        dispensed_days: number;
        start_date: string;
      }
    >({
      query: (body) => ({
        url: '/medication-courses/',
        method: 'POST',
        data: body,
        fallback: () => {
          const pat = demoDb.patients.find((p) => p.id === body.patient);
          const med = body.medicine ? demoDb.medicines.find((m) => m.id === body.medicine) : null;
          const remaining = Math.max(0, body.prescribed_days - body.dispensed_days);
          const notifyOnDay = Math.max(1, body.dispensed_days - 1);
          const startMs = new Date(body.start_date).getTime();
          const nextDate = new Date(startMs + (notifyOnDay - 1) * 86400000).toISOString().slice(0, 10);
          const course: MedicationCourse = {
            id: `course-${Date.now()}`,
            tenant: body.tenant,
            patient: body.patient,
            patient_name: pat?.full_name ?? 'Patient',
            medicine: body.medicine ?? null,
            medicine_name: body.medicine_name || med?.brand_name || 'Medicine',
            dosage_schedule: body.dosage_schedule,
            prescribed_days: body.prescribed_days,
            dispensed_days: body.dispensed_days,
            remaining_days: remaining,
            notify_on_day: notifyOnDay,
            next_notification_date: nextDate,
            start_date: body.start_date,
            status: 'ACTIVE',
            taken_count: 0,
            missed_count: 0,
            dose_logs: [],
            created_at: new Date().toISOString(),
          };
          demoDb.medicationCourses = [course, ...demoDb.medicationCourses];
          return course;
        },
      }),
      invalidatesTags: ['MedicationCourse', 'AuditLog', 'DashboardSummary'],
    }),

    refillMedicationCourse: builder.mutation<MedicationCourse, { id: string; additional_days: number }>({
      query: ({ id, additional_days }) => ({
        url: `/medication-courses/${id}/refill/`,
        method: 'POST',
        data: { additional_days },
        fallback: () => {
          const course = demoDb.medicationCourses.find((c) => c.id === id);
          if (!course) throw new Error('Medication course not found.');
          course.dispensed_days = Math.min(course.prescribed_days, course.dispensed_days + additional_days);
          course.remaining_days = Math.max(0, course.prescribed_days - course.dispensed_days);
          if (course.dispensed_days >= course.prescribed_days) {
            course.status = 'COMPLETED';
          }
          return { ...course };
        },
      }),
      invalidatesTags: ['MedicationCourse', 'SmartNotification', 'AuditLog', 'DashboardSummary'],
    }),

    getSmartNotifications: builder.query<SmartNotification[], string | void>({
      query: (tenantId) => ({
        url: '/smart-notifications/',
        params: tenantId ? { tenant: tenantId } : undefined,
        fallback: () =>
          tenantId
            ? demoDb.smartNotifications.filter((n) => n.tenant === tenantId)
            : [...demoDb.smartNotifications],
      }),
      providesTags: ['SmartNotification'],
    }),

    markStaffNotificationRead: builder.mutation<SmartNotification, string>({
      query: (id) => ({
        url: `/smart-notifications/${id}/read/`,
        method: 'PATCH',
        fallback: () => {
          const notif = demoDb.smartNotifications.find((n) => n.id === id);
          if (!notif) throw new Error('Notification not found.');
          notif.is_read = true;
          return { ...notif };
        },
      }),
      invalidatesTags: ['SmartNotification', 'DashboardSummary'],
    }),

    evaluateSmartNotifications: builder.mutation<
      { created_count: number; notifications: SmartNotification[] },
      { tenant?: string } | void
    >({
      query: (arg) => ({
        url: '/smart-notifications/evaluate/',
        method: 'POST',
        data: arg ?? {},
        fallback: () => {
          const today = new Date().toISOString().slice(0, 10);
          const created: SmartNotification[] = [];
          for (const course of demoDb.medicationCourses) {
            if (course.status !== 'ACTIVE' || course.remaining_days <= 0) continue;
            const exists = demoDb.smartNotifications.some(
              (n) => n.course === course.id && n.notification_type === 'COURSE_REFILL'
            );
            if (!exists && today >= course.next_notification_date) {
              const notif: SmartNotification = {
                id: `snotif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                tenant: course.tenant,
                patient: course.patient,
                patient_name: course.patient_name,
                course: course.id,
                notification_type: 'COURSE_REFILL',
                title: `${course.medicine_name} — কোর্স রিফিল রিমাইন্ডার (${course.remaining_days} দিন বাকি)`,
                message: `কাল আপনার ${course.medicine_name} ওষুধ শেষ; আরও ${course.remaining_days} দিনের ওষুধ বাকি আছে, এসে ওষুধ নিয়ে যান।`,
                scheduled_for: today,
                channel: 'IN_APP',
                is_read: false,
                sent_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
              };
              demoDb.smartNotifications = [notif, ...demoDb.smartNotifications];
              created.push(notif);
            }
          }
          return { created_count: created.length, notifications: created };
        },
      }),
      invalidatesTags: ['SmartNotification', 'DashboardSummary'],
    }),

    patientLogDose: builder.mutation<
      MedicationDoseLog,
      { course: string; dose_date?: string; dose_slot: DoseSlot; status: DoseStatus; notes?: string }
    >({
      query: (body) => ({
        url: '/patient-portal/dose-logs/',
        method: 'POST',
        data: body,
        fallback: () => {
          const course = demoDb.medicationCourses.find((c) => c.id === body.course);
          if (!course) throw new Error('Course not found.');
          const doseDate = body.dose_date || new Date().toISOString().slice(0, 10);
          const existing = course.dose_logs.find(
            (l) => l.dose_date === doseDate && l.dose_slot === body.dose_slot
          );
          if (existing) {
            existing.status = body.status;
            existing.notes = body.notes ?? existing.notes;
          } else {
            course.dose_logs.unshift({
              id: `dl-${Date.now()}`,
              tenant: course.tenant,
              patient: course.patient,
              course: course.id,
              dose_date: doseDate,
              dose_slot: body.dose_slot,
              status: body.status,
              notes: body.notes ?? '',
              logged_at: new Date().toISOString(),
            });
          }
          course.taken_count = course.dose_logs.filter((l) => l.status === 'TAKEN').length;
          course.missed_count = course.dose_logs.filter((l) => l.status === 'MISSED').length;
          return course.dose_logs[0];
        },
      }),
      invalidatesTags: ['MedicationCourse', 'PatientPortal', 'SmartNotification'],
    }),

    patientUpdateDoseSchedule: builder.mutation<
      { dose_schedule_prefs: DoseSchedulePrefs; evaluation: DoseScheduleEvaluation },
      Partial<DoseSchedulePrefs>
    >({
      query: (body) => ({
        url: '/patient-portal/dose-schedule/',
        method: 'PATCH',
        data: body,
        fallback: () => ({
          dose_schedule_prefs: {
            breakfast_time: body.breakfast_time ?? '08:00',
            lunch_time: body.lunch_time ?? '13:30',
            dinner_time: body.dinner_time ?? '20:30',
            before_meal_offset_mins: body.before_meal_offset_mins ?? 20,
            after_meal_offset_mins: body.after_meal_offset_mins ?? 20,
            grace_window_mins: body.grace_window_mins ?? 45,
            auto_miss_enabled: body.auto_miss_enabled ?? true,
            auto_notify_enabled: body.auto_notify_enabled ?? true,
          },
          evaluation: {
            auto_missed_count: 0,
            reminders_created: 0,
            evaluated_at: new Date().toISOString(),
          },
        }),
      }),
      invalidatesTags: ['PatientPortal', 'MedicationCourse', 'SmartNotification'],
    }),

    patientEvaluateDoseSchedule: builder.mutation<DoseScheduleEvaluation, void>({
      query: () => ({
        url: '/patient-portal/dose-schedule/evaluate/',
        method: 'POST',
        data: {},
        fallback: () => ({
          auto_missed_count: 0,
          reminders_created: 0,
          evaluated_at: new Date().toISOString(),
        }),
      }),
      invalidatesTags: ['PatientPortal', 'MedicationCourse', 'SmartNotification'],
    }),

    patientMarkNotificationRead: builder.mutation<SmartNotification, string>({
      query: (id) => ({
        url: `/patient-portal/notifications/${id}/read/`,
        method: 'PATCH',
        data: { is_read: true },
        fallback: () => {
          const notif = demoDb.smartNotifications.find((n) => n.id === id);
          if (!notif) throw new Error('Notification not found.');
          notif.is_read = true;
          return { ...notif };
        },
      }),
      invalidatesTags: ['SmartNotification', 'DashboardSummary'],
    }),

    patientCreateOrder: builder.mutation<
      SalesOrder,
      {
        patient?: string;
        e_prescription?: string;
        payment_method?: SalesPaymentMethod;
        payment_gateway?: string;
        transaction_ref?: string;
        items: { batch?: string; medicine?: string; quantity: number }[];
      }
    >({
      query: (body) => ({
        url: '/patient-portal/orders/',
        method: 'POST',
        data: body,
        fallback: () => {
          let subtotal = 0;
          let resolvedFirstBatch: StockBatch | null = null;
          const lineItems = body.items.map((item, idx) => {
            const batch = item.batch
              ? demoDb.stockBatches.find((b) => b.id === item.batch)
              : demoDb.stockBatches.find(
                  (b) => b.medicine === item.medicine && b.available_qty >= item.quantity && !b.is_expired
                );
            if (!batch) throw new Error('Selected batch not found or insufficient stock.');
            if (!resolvedFirstBatch) resolvedFirstBatch = batch;
            if (batch.available_qty < item.quantity) {
              throw new Error(`Insufficient stock for ${batch.medicine_name}.`);
            }
            batch.available_qty -= item.quantity;
            const unitPrice = Number(batch.selling_price);
            const lineTotal = unitPrice * item.quantity;
            subtotal += lineTotal;
            return {
              id: `si-${Date.now()}-${idx}`,
              tenant: batch.tenant,
              sale_order: '',
              batch: batch.id,
              medicine_name: batch.medicine_name,
              batch_number: batch.batch_number,
              rack_location: batch.rack_location,
              quantity: item.quantity,
              unit_price: unitPrice.toFixed(2),
              line_total: lineTotal.toFixed(2),
            };
          });
          const firstBatch = resolvedFirstBatch!;
          if (body.e_prescription) {
            const erx = demoDb.ePrescriptions.find((e) => e.id === body.e_prescription);
            if (erx) erx.fulfillment_status = 'FULFILLED';
          }
          const pat = demoDb.patients.find((p) => p.id === (body.patient ?? 'pat-sadia'));
          const order: SalesOrder = {
            id: `so-${Date.now()}`,
            tenant: firstBatch.tenant,
            branch: firstBatch.branch,
            patient: body.patient ?? 'pat-sadia',
            patient_name: pat?.full_name ?? 'Patient',
            prescription: null,
            e_prescription: body.e_prescription ?? null,
            cashier_user: 'u-rafiq',
            invoice_no: `WEB-${Date.now().toString().slice(-6)}`,
            order_source: 'ONLINE',
            subtotal: subtotal.toFixed(2),
            discount_amount: '0.00',
            tax_amount: '0.00',
            net_total: subtotal.toFixed(2),
            payment_method: body.payment_method ?? 'MOBILE_BANKING',
            payment_status: 'PENDING',
            created_at: new Date().toISOString(),
            line_items: lineItems,
          };
          demoDb.salesOrders = [order, ...demoDb.salesOrders];
          return order;
        },
      }),
      invalidatesTags: [
        'SalesOrder',
        'StockBatch',
        'Medicine',
        'EPrescription',
        'SmartNotification',
        'DashboardSummary',
      ],
    }),

    // ==========================================
    // DASHBOARD COMMAND CENTER SUMMARY
    // ==========================================
    getDashboardSummary: builder.query<
      DashboardSummaryResponse,
      { tenantId?: string; branchId?: string } | void
    >({
      query: (arg) => ({
        url: '/dashboard/summary/',
        params: arg
          ? {
              tenant: arg.tenantId || undefined,
              branch: arg.branchId || undefined,
            }
          : undefined,
        fallback: () => {
          const tenant =
            demoDb.tenants.find((t) => t.id === arg?.tenantId) ?? demoDb.tenants[0];
          const sub =
            demoDb.tenantSubscriptions.find((s) => s.tenant === tenant.id) ??
            demoDb.tenantSubscriptions[0];
          const orders = demoDb.salesOrders.filter(
            (o) => o.tenant === tenant.id && (!arg?.branchId || o.branch === arg.branchId)
          );
          const batches = demoDb.stockBatches.filter(
            (b) => b.tenant === tenant.id && (!arg?.branchId || b.branch === arg.branchId)
          );
          const meds = demoDb.medicines.filter((m) => m.tenant === tenant.id);
          const cats = demoDb.medicineCategories.filter((c) => c.tenant === tenant.id);
          const rxList = demoDb.prescriptions.filter((r) => r.tenant === tenant.id);
          const appts = demoDb.appointments.filter((a) => a.tenant === tenant.id);
          const courses = demoDb.medicationCourses.filter(
            (c) => c.tenant === tenant.id && c.status === 'ACTIVE'
          );
          const notifs = demoDb.smartNotifications.filter((n) => n.tenant === tenant.id);

          const validOrders = orders.filter(
            (o) => o.payment_status !== 'CANCELLED' && o.payment_status !== 'REFUNDED'
          );
          const refundedOrders = orders.filter(
            (o) => o.payment_status === 'CANCELLED' || o.payment_status === 'REFUNDED'
          );
          const pendingOrders = validOrders.filter(
            (o) => o.payment_status === 'PENDING' || o.payment_status === 'PARTIAL'
          );

          const grossSales = validOrders.reduce((s, o) => s + Number(o.subtotal || o.net_total || 0), 0);
          const netSales = validOrders.reduce((s, o) => s + Number(o.net_total || 0), 0);
          const totalDiscounts = validOrders.reduce((s, o) => s + Number(o.discount_amount || 0), 0);
          const totalTax = validOrders.reduce((s, o) => s + Number(o.tax_amount || 0), 0);
          const refundedLoss = refundedOrders.reduce((s, o) => s + Number(o.net_total || 0), 0);
          const unpaidDue = pendingOrders.reduce((s, o) => s + Number(o.net_total || 0), 0);

          const batchMap = new Map(batches.map((b) => [b.id, b]));
          let totalCogs = 0;
          const medPerfMap = new Map<
            string,
            { medicine_id: string; medicine_name: string; units_sold: number; revenue: number; cost: number }
          >();

          for (const order of validOrders) {
            for (const item of order.line_items ?? []) {
              const matchedBatch = batchMap.get(item.batch);
              const unitPurchase = matchedBatch
                ? Number(matchedBatch.purchase_price || 0)
                : Number(item.unit_price || 0) * 0.72;
              const itemCost = item.quantity * unitPurchase;
              const itemRev = Number(item.line_total || 0);
              totalCogs += itemCost;

              const medId = matchedBatch?.medicine ?? item.medicine_name;
              const existing = medPerfMap.get(medId) ?? {
                medicine_id: medId,
                medicine_name: item.medicine_name,
                units_sold: 0,
                revenue: 0,
                cost: 0,
              };
              existing.units_sold += item.quantity;
              existing.revenue += itemRev;
              existing.cost += itemCost;
              medPerfMap.set(medId, existing);
            }
          }

          if (totalCogs === 0 && netSales > 0) {
            totalCogs = netSales * 0.72;
          }

          const topMedicines = Array.from(medPerfMap.values())
            .sort((a, b) => b.revenue - b.cost - (a.revenue - a.cost))
            .slice(0, 5)
            .map((entry) => {
              const profit = entry.revenue - entry.cost;
              return {
                medicine_id: entry.medicine_id,
                medicine_name: entry.medicine_name,
                units_sold: entry.units_sold,
                revenue: entry.revenue.toFixed(2),
                cost: entry.cost.toFixed(2),
                profit: profit.toFixed(2),
                margin_pct: entry.revenue > 0 ? Number(((profit / entry.revenue) * 100).toFixed(1)) : 0,
              };
            });

          let totalPurchaseInvestment = 0;
          let stockPurchaseValue = 0;
          let stockRetailValue = 0;
          let expiredStockLoss = 0;
          let nearExpiryAtRiskValue = 0;
          for (const b of batches) {
            totalPurchaseInvestment += Number(b.initial_qty || 0) * Number(b.purchase_price || 0);
            if (b.available_qty > 0) {
              const d = daysUntilExpiry(b.expiry_date);
              if (d < 0) {
                expiredStockLoss += b.available_qty * Number(b.purchase_price || 0);
              } else {
                stockPurchaseValue += b.available_qty * Number(b.purchase_price || 0);
                stockRetailValue += b.available_qty * Number(b.selling_price || 0);
                if (d <= 45) {
                  nearExpiryAtRiskValue += b.available_qty * Number(b.purchase_price || 0);
                }
              }
            }
          }

          const grossProfit = netSales - totalCogs;
          const profitMarginPct = netSales > 0 ? Number(((grossProfit / netSales) * 100).toFixed(1)) : 0;
          const netProfitAfterLoss = grossProfit - expiredStockLoss;
          const avgOrderValue = validOrders.length > 0 ? netSales / validOrders.length : 0;

          const paymentMap = new Map<string, { total: number; count: number }>();
          for (const order of validOrders) {
            const cur = paymentMap.get(order.payment_method) ?? { total: 0, count: 0 };
            cur.total += Number(order.net_total || 0);
            cur.count += 1;
            paymentMap.set(order.payment_method, cur);
          }
          const paymentBreakdown = Array.from(paymentMap.entries())
            .map(([method, stats]) => ({
              method,
              total: stats.total.toFixed(2),
              count: stats.count,
            }))
            .sort((a, b) => Number(b.total) - Number(a.total));

          const zoneMap = new Map<string, number>();
          for (const b of batches) {
            if (b.available_qty > 0) {
              const z = b.rack_zone || 'Unassigned';
              zoneMap.set(z, (zoneMap.get(z) ?? 0) + b.available_qty);
            }
          }

          const latestPosSales = netSales + 2560;
          const latestCost = Number((latestPosSales * 0.72).toFixed(2));

          return {
            workspace: {
              id: tenant.id,
              pharmacy_name: tenant.pharmacy_name,
              slug_subdomain: tenant.slug_subdomain,
              tagline: tenant.tagline,
              account_status: tenant.account_status,
              plan_name: sub?.plan_name ?? 'No Plan',
              subscription_status: sub?.status ?? 'INACTIVE',
              subscription_end_date: sub?.end_date ?? null,
            },
            kpis: {
              total_pos_revenue: netSales.toFixed(2),
              today_pos_revenue: netSales.toFixed(2),
              total_orders: validOrders.length,
              total_medicines: meds.length,
              total_categories: cats.length,
              out_of_stock_count: meds.filter((m) => m.stock_status === 'OUT_OF_STOCK').length,
              low_stock_count: batches.filter((b) => b.available_qty > 0 && b.available_qty <= 25).length,
              near_expiry_count: batches.filter((b) => {
                const d = daysUntilExpiry(b.expiry_date);
                return d >= 0 && d <= 45;
              }).length,
              expired_count: batches.filter((b) => daysUntilExpiry(b.expiry_date) < 0).length,
              total_patients: demoDb.patients.filter((p) => p.tenant === tenant.id).length,
              pending_rx_count: rxList.filter((r) => r.verification_status === 'PENDING').length,
              upcoming_appointments_count: appts.filter(
                (a) => a.booking_status === 'SCHEDULED' || a.booking_status === 'CONFIRMED'
              ).length,
              total_erx_count: demoDb.ePrescriptions.filter((e) => e.tenant === tenant.id).length,
              active_courses_count: courses.length,
              unread_smart_notifications_count: notifs.filter((n) => !n.is_read).length,
              total_branches: demoDb.branches.filter((b) => b.tenant === tenant.id && b.is_active).length,
              active_staff_count: demoDb.users.filter((u) => u.tenant === tenant.id && u.is_active).length,
              doctors_count: demoDb.users.filter(
                (u) => u.tenant === tenant.id && u.user_type === 'DOCTOR' && u.is_active
              ).length,
            },
            financials: {
              gross_sales: grossSales.toFixed(2),
              net_sales: netSales.toFixed(2),
              today_sales: netSales.toFixed(2),
              total_cogs: totalCogs.toFixed(2),
              today_cogs: totalCogs.toFixed(2),
              gross_profit: grossProfit.toFixed(2),
              today_profit: grossProfit.toFixed(2),
              profit_margin_pct: profitMarginPct,
              total_discounts: totalDiscounts.toFixed(2),
              total_tax: totalTax.toFixed(2),
              refunded_loss: refundedLoss.toFixed(2),
              refunded_orders_count: refundedOrders.length,
              expired_stock_loss: expiredStockLoss.toFixed(2),
              near_expiry_at_risk_value: nearExpiryAtRiskValue.toFixed(2),
              net_profit_after_loss: netProfitAfterLoss.toFixed(2),
              stock_purchase_value: stockPurchaseValue.toFixed(2),
              stock_retail_value: stockRetailValue.toFixed(2),
              potential_stock_profit: (stockRetailValue - stockPurchaseValue).toFixed(2),
              total_purchase_investment: totalPurchaseInvestment.toFixed(2),
              avg_order_value: avgOrderValue.toFixed(2),
              unpaid_due_amount: unpaidDue.toFixed(2),
              pending_orders_count: pendingOrders.length,
            },
            payment_breakdown: paymentBreakdown,
            top_medicines: topMedicines,
            revenue_series: [
              { day: 'Thu', date: '2026-11-29', posSales: 1420, teleRx: 450, cost: 1020, profit: 400, orders: 4 },
              { day: 'Fri', date: '2026-11-30', posSales: 1850, teleRx: 620, cost: 1330, profit: 520, orders: 6 },
              { day: 'Sat', date: '2026-12-01', posSales: 2340, teleRx: 890, cost: 1680, profit: 660, orders: 7 },
              { day: 'Sun', date: '2026-12-02', posSales: 1980, teleRx: 710, cost: 1420, profit: 560, orders: 5 },
              { day: 'Mon', date: '2026-12-03', posSales: 2610, teleRx: 980, cost: 1870, profit: 740, orders: 9 },
              { day: 'Tue', date: '2026-12-04', posSales: 2290, teleRx: 840, cost: 1640, profit: 650, orders: 8 },
              { day: 'Wed', date: '2026-12-05', posSales: latestPosSales, teleRx: 1180, cost: latestCost, profit: Number((latestPosSales - latestCost).toFixed(2)), orders: validOrders.length + 10 },
            ],
            category_distribution: cats.map((c) => {
              const catMeds = meds.filter((m) => m.category === c.id);
              const medIds = new Set(catMeds.map((m) => m.id));
              const units = batches
                .filter((b) => medIds.has(b.medicine) && b.available_qty > 0 && !b.is_expired)
                .reduce((s, b) => s + b.available_qty, 0);
              return {
                id: c.id,
                name: c.name,
                medicine_count: catMeds.length,
                available_units: units,
              };
            }),
            rack_zones: Array.from(zoneMap.entries()).map(([zone, units]) => ({ zone, units })),
            out_of_stock_medicines: meds.filter(
              (m) => m.stock_status === 'OUT_OF_STOCK' || m.stock_status === 'LOW_STOCK'
            ),
            low_stock_batches: batches.filter(
              (b) => b.available_qty <= 25 || daysUntilExpiry(b.expiry_date) <= 45
            ),
            active_courses: courses.slice(0, 5),
            smart_notifications: notifs.slice(0, 6),
            recent_orders: orders.slice(0, 6).map((o) => ({
              id: o.id,
              invoice_no: o.invoice_no,
              patient_name:
                demoDb.patients.find((p) => p.id === o.patient)?.full_name ?? 'Walk-in Customer',
              net_total: o.net_total,
              payment_method: o.payment_method,
              payment_status: o.payment_status,
              created_at: o.created_at,
            })),
            upcoming_appointments: appts.slice(0, 5),
          };
        },
      }),
      providesTags: [
        'DashboardSummary',
        'Tenant',
        'SalesOrder',
        'StockBatch',
        'Medicine',
        'MedicineCategory',
        'MedicationCourse',
        'SmartNotification',
        'Appointment',
        'Prescription',
      ],
    }),

    // ==========================================
    // REAL-TIME CHAT & CELERY REMINDER SCHEDULER
    // ==========================================
    getChatThreads: builder.query<ChatThread[], void>({
      query: () => ({
        url: '/chat/threads/',
        fallback: () => {
          const doctorUsers = demoDb.users.filter((u) => u.user_type === 'DOCTOR');
          return demoDb.patients.slice(0, 6).flatMap((p) =>
            doctorUsers
              .filter((d) => d.tenant === p.tenant)
              .map((d) => ({
                room_id: `${p.id}_${d.id}`,
                tenant_id: p.tenant,
                pharmacy_name:
                  demoDb.tenants.find((t) => t.id === p.tenant)?.pharmacy_name ?? 'PharmaCloud',
                patient_id: p.id,
                patient_name: p.full_name,
                patient_phone: p.phone,
                doctor_id: d.id,
                doctor_name: d.full_name,
                doctor_specialty: d.specialty,
                last_message: '',
                last_sender_type: null,
                last_message_at: null,
                unread_count: 0,
              }))
          );
        },
      }),
      transformResponse: (res: ChatThread[] | { results?: ChatThread[] }) =>
        Array.isArray(res) ? res : (res.results ?? []),
      providesTags: ['ChatThread'],
    }),

    getChatMessages: builder.query<ChatMessage[], { patientId: string; doctorId: string }>({
      query: ({ patientId, doctorId }) => ({
        url: '/chat/messages/',
        params: { patient: patientId, doctor: doctorId },
        fallback: () => [],
      }),
      transformResponse: (res: ChatMessage[] | { results?: ChatMessage[] }) =>
        Array.isArray(res) ? res : (res.results ?? []),
      providesTags: (_result, _err, arg) => [
        { type: 'ChatMessage', id: `${arg.patientId}_${arg.doctorId}` },
        'ChatMessage',
      ],
    }),

    sendChatMessage: builder.mutation<
      ChatMessage,
      { patient: string; doctor_user: string; body: string; appointment?: string | null }
    >({
      query: (body) => ({
        url: '/chat/messages/',
        method: 'POST',
        data: body,
        fallback: () => ({
          id: `demo-chat-${Date.now()}`,
          room_id: `${body.patient}_${body.doctor_user}`,
          tenant: demoDb.tenants[0].id,
          patient: body.patient,
          patient_name: demoDb.patients.find((p) => p.id === body.patient)?.full_name ?? 'Patient',
          doctor_user: body.doctor_user,
          doctor_name:
            demoDb.users.find((u) => u.id === body.doctor_user)?.full_name ?? 'Doctor',
          appointment: body.appointment ?? null,
          sender_type: 'PATIENT',
          sender_name: 'You',
          body: body.body,
          is_read: false,
          created_at: new Date().toISOString(),
        }),
      }),
      invalidatesTags: ['ChatThread', 'ChatMessage'],
    }),

    markChatRead: builder.mutation<
      { read_count: number; read_ids: string[] },
      { patient: string; doctor_user: string }
    >({
      query: (body) => ({
        url: '/chat/messages/read/',
        method: 'POST',
        data: body,
        fallback: () => ({ read_count: 0, read_ids: [] }),
      }),
      invalidatesTags: ['ChatThread', 'ChatMessage'],
    }),

    triggerReminders: builder.mutation<
      ReminderTriggerResult,
      { slot?: 'MORNING' | 'AFTERNOON' | 'NIGHT'; tenant?: string; async_mode?: boolean }
    >({
      query: (body) => ({
        url: '/reminders/trigger/',
        method: 'POST',
        data: body,
        fallback: () => ({
          queued: false,
          dose_reminders: {
            slot: body.slot ?? 'MORNING',
            date: new Date().toISOString().slice(0, 10),
            checked_courses: demoDb.medicationCourses.length,
            skipped_taken: 0,
            created_count: 0,
          },
          course_refill: {
            date: new Date().toISOString().slice(0, 10),
            created_count: 0,
          },
          due_refills: {
            date: new Date().toISOString().slice(0, 10),
            dispatched_count: 0,
          },
          upcoming_appointments: {
            window_minutes: 30,
            created_count: 0,
          },
        }),
      }),
      invalidatesTags: ['SmartNotification', 'RefillReminder', 'DashboardSummary'],
    }),

    // ==========================================
    // 2. FINANCIAL, ACCOUNTING & REPORTING
    // ==========================================
    getFinanceSummary: builder.query<
      FinanceSummaryResponse,
      {
        period?: FinancePeriodKey;
        startDate?: string;
        endDate?: string;
        tenantId?: string;
        branchId?: string;
      } | void
    >({
      query: (arg) => ({
        url: '/finance/summary/',
        params: {
          ...(arg?.period ? { period: arg.period } : {}),
          ...(arg?.startDate ? { start_date: arg.startDate } : {}),
          ...(arg?.endDate ? { end_date: arg.endDate } : {}),
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
        },
        fallback: () => ({
          scope: 'tenant',
          pharmacy_name: 'Pharmacy Workspace',
          period: arg?.period ?? 'month',
          start_date: new Date().toISOString().slice(0, 10),
          end_date: new Date().toISOString().slice(0, 10),
          selected_tenant_id: arg?.tenantId ?? null,
          selected_branch_id: arg?.branchId ?? null,
          benchmarks: {
            day: {
              label: 'Today',
              start_date: '',
              end_date: '',
              gross_sales: '0.00',
              discounts_given: '0.00',
              tax_collected: '0.00',
              net_sales: '0.00',
              sales_returns_total: '0.00',
              net_revenue: '0.00',
              cogs: '0.00',
              gross_profit: '0.00',
              gross_margin_pct: 0,
              operating_expenses: '0.00',
              wastage_loss: '0.00',
              total_loss_and_expenses: '0.00',
              net_profit: '0.00',
              net_margin_pct: 0,
              is_profitable: true,
              orders_count: 0,
              avg_order_value: '0.00',
              saas_subscription_revenue: '0.00',
            },
            week: {
              label: 'This Week',
              start_date: '',
              end_date: '',
              gross_sales: '0.00',
              discounts_given: '0.00',
              tax_collected: '0.00',
              net_sales: '0.00',
              sales_returns_total: '0.00',
              net_revenue: '0.00',
              cogs: '0.00',
              gross_profit: '0.00',
              gross_margin_pct: 0,
              operating_expenses: '0.00',
              wastage_loss: '0.00',
              total_loss_and_expenses: '0.00',
              net_profit: '0.00',
              net_margin_pct: 0,
              is_profitable: true,
              orders_count: 0,
              avg_order_value: '0.00',
              saas_subscription_revenue: '0.00',
            },
            month: {
              label: 'This Month',
              start_date: '',
              end_date: '',
              gross_sales: '0.00',
              discounts_given: '0.00',
              tax_collected: '0.00',
              net_sales: '0.00',
              sales_returns_total: '0.00',
              net_revenue: '0.00',
              cogs: '0.00',
              gross_profit: '0.00',
              gross_margin_pct: 0,
              operating_expenses: '0.00',
              wastage_loss: '0.00',
              total_loss_and_expenses: '0.00',
              net_profit: '0.00',
              net_margin_pct: 0,
              is_profitable: true,
              orders_count: 0,
              avg_order_value: '0.00',
              saas_subscription_revenue: '0.00',
            },
            year: {
              label: 'This Year',
              start_date: '',
              end_date: '',
              gross_sales: '0.00',
              discounts_given: '0.00',
              tax_collected: '0.00',
              net_sales: '0.00',
              sales_returns_total: '0.00',
              net_revenue: '0.00',
              cogs: '0.00',
              gross_profit: '0.00',
              gross_margin_pct: 0,
              operating_expenses: '0.00',
              wastage_loss: '0.00',
              total_loss_and_expenses: '0.00',
              net_profit: '0.00',
              net_margin_pct: 0,
              is_profitable: true,
              orders_count: 0,
              avg_order_value: '0.00',
              saas_subscription_revenue: '0.00',
            },
          },
          period_pnl: {
            start_date: '',
            end_date: '',
            gross_sales: '0.00',
            discounts_given: '0.00',
            tax_collected: '0.00',
            net_sales: '0.00',
            sales_returns_total: '0.00',
            net_revenue: '0.00',
            cogs: '0.00',
            gross_profit: '0.00',
            gross_margin_pct: 0,
            operating_expenses: '0.00',
            wastage_loss: '0.00',
            total_loss_and_expenses: '0.00',
            net_profit: '0.00',
            net_margin_pct: 0,
            is_profitable: true,
            orders_count: 0,
            avg_order_value: '0.00',
            saas_subscription_revenue: '0.00',
            supplier_payable_due: '0.00',
            patient_baki_due: '0.00',
          },
          series: [],
          margin_by_medicine: [],
          margin_by_category: [],
          tax_summary: {
            orders_count: 0,
            gross_taxable_sales: '0.00',
            total_discounts: '0.00',
            total_tax_collected: '0.00',
            effective_tax_rate_pct: 0,
            net_sales_incl_tax: '0.00',
            by_payment_method: [],
          },
          expense_by_category: [],
          tenant_breakdown: [],
          tenants: [],
          branches: [],
        }),
      }),
      providesTags: ['FinanceSummary'],
    }),

    getOperatingExpenses: builder.query<
      OperatingExpenseListResponse,
      {
        tenantId?: string;
        branchId?: string;
        category?: string;
        period?: FinancePeriodKey;
        startDate?: string;
        endDate?: string;
      } | void
    >({
      query: (arg) => ({
        url: '/finance/expenses/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
          ...(arg?.category && arg.category !== 'ALL' ? { category: arg.category } : {}),
          ...(arg?.period ? { period: arg.period } : {}),
          ...(arg?.startDate ? { start_date: arg.startDate } : {}),
          ...(arg?.endDate ? { end_date: arg.endDate } : {}),
        },
        fallback: () => ({ count: 0, total_amount: '0.00', by_category: [], results: [] }),
      }),
      providesTags: ['OperatingExpense'],
    }),

    createOperatingExpense: builder.mutation<
      OperatingExpense,
      {
        tenant?: string;
        branch?: string | null;
        category: OperatingExpenseCategory;
        title: string;
        amount: number;
        expense_date: string;
        payment_method: OperatingExpense['payment_method'];
        reference_no?: string;
        notes?: string;
      }
    >({
      query: (body) => ({
        url: '/finance/expenses/',
        method: 'POST',
        data: body,
        fallback: () => {
          throw new Error('Backend connection required to record operating expenses.');
        },
      }),
      invalidatesTags: ['OperatingExpense', 'FinanceSummary', 'ShiftClose'],
    }),

    updateOperatingExpense: builder.mutation<
      OperatingExpense,
      {
        id: string;
        category?: OperatingExpenseCategory;
        title?: string;
        amount?: number;
        expense_date?: string;
        payment_method?: OperatingExpense['payment_method'];
        reference_no?: string;
        notes?: string;
      }
    >({
      query: ({ id, ...patch }) => ({
        url: `/finance/expenses/${id}/`,
        method: 'PATCH',
        data: patch,
        fallback: () => {
          throw new Error('Backend connection required to update expenses.');
        },
      }),
      invalidatesTags: ['OperatingExpense', 'FinanceSummary', 'ShiftClose'],
    }),

    deleteOperatingExpense: builder.mutation<{ id: string }, string>({
      query: (id) => ({
        url: `/finance/expenses/${id}/`,
        method: 'DELETE',
        fallback: () => ({ id }),
      }),
      invalidatesTags: ['OperatingExpense', 'FinanceSummary', 'ShiftClose'],
    }),

    getSupplierLedger: builder.query<
      SupplierLedgerResponse,
      { tenantId?: string; branchId?: string; supplierId?: string; status?: string } | void
    >({
      query: (arg) => ({
        url: '/finance/supplier-invoices/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
          ...(arg?.supplierId ? { supplier: arg.supplierId } : {}),
          ...(arg?.status && arg.status !== 'ALL' ? { status: arg.status } : {}),
        },
        fallback: () => ({
          count: 0,
          aging_summary: {
            current_0_30: '0.00',
            days_31_60: '0.00',
            days_61_90: '0.00',
            days_90_plus: '0.00',
            total_payable: '0.00',
            total_invoiced: '0.00',
            total_paid: '0.00',
          },
          supplier_summary: [],
          results: [],
        }),
      }),
      providesTags: ['SupplierLedger'],
    }),

    createSupplierInvoice: builder.mutation<
      SupplierInvoice,
      {
        tenant?: string;
        branch?: string | null;
        supplier: string;
        stock_batch?: string | null;
        invoice_no?: string;
        invoice_date: string;
        due_date: string;
        total_amount: number;
        paid_amount?: number;
        notes?: string;
      }
    >({
      query: (body) => ({
        url: '/finance/supplier-invoices/',
        method: 'POST',
        data: body,
        fallback: () => {
          throw new Error('Backend connection required to record supplier invoice.');
        },
      }),
      invalidatesTags: ['SupplierLedger', 'FinanceSummary'],
    }),

    recordSupplierPayment: builder.mutation<
      { payment: SupplierPayment; invoice: SupplierInvoice },
      {
        supplier_invoice: string;
        amount: number;
        payment_method: SupplierPayment['payment_method'];
        payment_date: string;
        reference_no?: string;
        notes?: string;
      }
    >({
      query: (body) => ({
        url: '/finance/supplier-payments/',
        method: 'POST',
        data: body,
        fallback: () => {
          throw new Error('Backend connection required to record supplier payment.');
        },
      }),
      invalidatesTags: ['SupplierLedger', 'FinanceSummary'],
    }),

    getPatientDueLedger: builder.query<
      PatientDueLedgerResponse,
      { tenantId?: string; branchId?: string; patientId?: string } | void
    >({
      query: (arg) => ({
        url: '/finance/patient-dues/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
          ...(arg?.patientId ? { patient: arg.patientId } : {}),
        },
        fallback: () => ({
          total_due: '0.00',
          patients_with_due_count: 0,
          open_invoices_count: 0,
          patients: [],
          open_invoices: [],
          recent_payments: [],
        }),
      }),
      providesTags: ['PatientDue'],
    }),

    settlePatientDue: builder.mutation<
      {
        sale_order_id: string;
        invoice_no: string;
        paid_amount: string;
        due_amount: string;
        payment_status: string;
      },
      {
        sale_order: string;
        amount: number;
        payment_method: SalesPaymentMethod;
        payment_date: string;
        reference_no?: string;
        notes?: string;
      }
    >({
      query: (body) => ({
        url: '/finance/patient-dues/settle/',
        method: 'POST',
        data: body,
        fallback: () => {
          throw new Error('Backend connection required to settle patient due.');
        },
      }),
      invalidatesTags: ['PatientDue', 'SalesOrder', 'FinanceSummary', 'ShiftClose'],
    }),

    getCashierShifts: builder.query<
      CashierShiftListResponse,
      { tenantId?: string; branchId?: string; shiftDate?: string; preview?: boolean } | void
    >({
      query: (arg) => ({
        url: '/finance/shift-closings/',
        params: {
          ...(arg?.tenantId ? { tenant: arg.tenantId } : {}),
          ...(arg?.branchId ? { branch: arg.branchId } : {}),
          ...(arg?.shiftDate ? { shift_date: arg.shiftDate } : {}),
          ...(arg?.preview ? { preview: '1' } : {}),
        },
        fallback: () => ({ count: 0, preview: null, results: [] }),
      }),
      providesTags: ['ShiftClose'],
    }),

    createCashierShiftClose: builder.mutation<
      CashierShiftClose,
      {
        tenant?: string;
        branch: string;
        shift_date: string;
        shift_label: string;
        opening_cash: number;
        actual_cash: number;
        notes?: string;
      }
    >({
      query: (body) => ({
        url: '/finance/shift-closings/',
        method: 'POST',
        data: body,
        fallback: () => {
          throw new Error('Backend connection required to close cashier shift.');
        },
      }),
      invalidatesTags: ['ShiftClose', 'FinanceSummary'],
    }),
  }),
});

export const {
  useLoginMutation,
  useLogoutMutation,
  useRegisterTenantMutation,
  useRegisterPatientMutation,
  useGetMeQuery,
  useGetTenantsQuery,
  useCreateTenantMutation,
  useUpdateTenantMutation,
  useGetBranchesQuery,
  useCreateBranchMutation,
  useGetRolesQuery,
  useCreateRoleMutation,
  useUpdateRoleMutation,
  useDeleteRoleMutation,
  useGetPermissionsQuery,
  useGetUsersQuery,
  useCreateUserMutation,
  useUpdateMyDoctorProfileMutation,
  useAssignUserRoleMutation,
  useRemoveUserRoleMutation,
  useGetAuditLogsQuery,
  useGetSubscriptionPlansQuery,
  useGetTenantSubscriptionsQuery,
  useGetSubscriptionInvoicesQuery,
  useSubscribePlanMutation,
  usePaySubscriptionInvoiceMutation,
  useGetPlatformPaymentGatewaysQuery,
  useGetActivePlatformGatewaysQuery,
  useSavePlatformPaymentGatewayMutation,
  useDeletePlatformPaymentGatewayMutation,
  useTestPlatformPaymentGatewayMutation,
  useGetStorePaymentGatewaysQuery,
  useSaveStorePaymentGatewayMutation,
  useDeleteStorePaymentGatewayMutation,
  useTestStorePaymentGatewayMutation,
  useInitiateGatewayCheckoutMutation,
  useVerifyGatewayPaymentMutation,
  useGetRacksQuery,
  useCreateRackMutation,
  useGetSuppliersQuery,
  useCreateSupplierMutation,
  useGetMedicinesQuery,
  useCreateMedicineMutation,
  useGetInventoryAlertsQuery,
  useGetStockBatchesQuery,
  useCreateStockBatchMutation,
  useGetSalesOrdersQuery,
  useCreateSalesOrderMutation,
  useUpdateSalesOrderMutation,
  useGetSalesReturnsQuery,
  useCreateSalesReturnMutation,
  useGetStockAdjustmentsQuery,
  useCreateStockAdjustmentMutation,
  useGetStockTransfersQuery,
  useCreateStockTransferMutation,
  useUpdateStockTransferMutation,
  useGetPatientsQuery,
  useCreatePatientMutation,
  useGetPrescriptionsQuery,
  useVerifyPrescriptionMutation,
  useCreatePrescriptionMutation,
  useGetAppointmentsQuery,
  useCreateAppointmentMutation,
  useUpdateAppointmentStatusMutation,
  useGetEPrescriptionsQuery,
  useCreateEPrescriptionMutation,
  useUpdateEPrescriptionMutation,
  useDeleteEPrescriptionMutation,
  useGetRefillRemindersQuery,
  useCreateRefillReminderMutation,
  useUpdateRefillReminderMutation,
  useGetPatientPortalOverviewQuery,
  useGetDoctorAvailabilityQuery,
  usePatientUploadPrescriptionMutation,
  useUpdateEPrescriptionTestMutation,
  usePatientBookAppointmentMutation,
  usePatientUpdateProfileMutation,
  useResolveTenantBySlugQuery,
  useUpdateMyWorkspaceMutation,
  useGetSuperAdminOverviewQuery,
  useGetSuperAdminTenantDetailQuery,
  useCreateSubscriptionPlanMutation,
  useUpdateSubscriptionPlanMutation,
  useUpdatePlanFeatureMutation,
  useGetMedicineCategoriesQuery,
  useCreateMedicineCategoryMutation,
  useGetMedicationCoursesQuery,
  useCreateMedicationCourseMutation,
  useRefillMedicationCourseMutation,
  useGetSmartNotificationsQuery,
  useMarkStaffNotificationReadMutation,
  useEvaluateSmartNotificationsMutation,
  usePatientLogDoseMutation,
  usePatientUpdateDoseScheduleMutation,
  usePatientEvaluateDoseScheduleMutation,
  usePatientMarkNotificationReadMutation,
  usePatientCreateOrderMutation,
  useGetDashboardSummaryQuery,
  useGetChatThreadsQuery,
  useGetChatMessagesQuery,
  useSendChatMessageMutation,
  useMarkChatReadMutation,
  useTriggerRemindersMutation,
  useGetFinanceSummaryQuery,
  useGetOperatingExpensesQuery,
  useCreateOperatingExpenseMutation,
  useUpdateOperatingExpenseMutation,
  useDeleteOperatingExpenseMutation,
  useGetSupplierLedgerQuery,
  useCreateSupplierInvoiceMutation,
  useRecordSupplierPaymentMutation,
  useGetPatientDueLedgerQuery,
  useSettlePatientDueMutation,
  useGetCashierShiftsQuery,
  useCreateCashierShiftCloseMutation,
} = pharmacyApi;
