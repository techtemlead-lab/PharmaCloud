'use client';

import {
  BellRing,
  Check,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  HeartPulse,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShoppingCart,
  Sparkles,
  Upload,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import {
  CourseDoseLogsModal,
  NewCourseModal,
  RegisterPatientModal,
  ScheduleRefillModal,
  UploadRxModal,
} from '@/components/patients/PatientModals';
import { PatientProfileModal } from '@/components/patients/PatientProfileModal';
import {
  calculateAge,
  detectAllergyConflicts,
  exportPatientsCsv,
  getAdherencePct,
  getInitials,
  hasReportedAllergies,
} from '@/components/patients/patientHelpers';
import {
  AceternityObsidianBanner,
  AceternitySegmentedTabs,
  AceternitySpotlightCard,
} from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { resolveMediaUrl } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/utils';
import type { PatientFormValues } from '@/lib/validations';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  useCreateMedicationCourseMutation,
  useCreatePatientMutation,
  useCreatePrescriptionMutation,
  useCreateRefillReminderMutation,
  useEvaluateSmartNotificationsMutation,
  useGetAppointmentsQuery,
  useGetEPrescriptionsQuery,
  useGetMedicationCoursesQuery,
  useGetMedicinesQuery,
  useGetPatientsQuery,
  useGetPrescriptionsQuery,
  useGetRefillRemindersQuery,
  useGetSalesOrdersQuery,
  useGetSmartNotificationsQuery,
  useRefillMedicationCourseMutation,
  useTriggerRemindersMutation,
  useUpdateRefillReminderMutation,
  useVerifyPrescriptionMutation,
} from '@/store/api/pharmacyApi';
import { setPatient } from '@/store/slices/posCartSlice';
import type { MedicationCourse, Patient, RefillReminder } from '@/types/schema';

type WorkspaceTab = 'patients' | 'courses' | 'rx' | 'refills';
type PatientFilter = 'ALL' | 'ALLERGY' | 'PORTAL' | 'COURSES';
type CourseFilter = 'ALL' | 'ACTIVE' | 'REFILL_DUE' | 'COMPLETED';
type RxFilter = 'ALL' | 'PENDING' | 'VERIFIED' | 'REJECTED';
type RefillsSubView = 'reminders' | 'alerts';

export default function PatientsPage() {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { activeTenantId } = useAppSelector((state) => state.workspace);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('patients');
  const [searchQuery, setSearchQuery] = useState('');

  // Per-tab filters
  const [patientFilter, setPatientFilter] = useState<PatientFilter>('ALL');
  const [courseFilter, setCourseFilter] = useState<CourseFilter>('ALL');
  const [rxFilter, setRxFilter] = useState<RxFilter>('ALL');
  const [refillsSubView, setRefillsSubView] = useState<RefillsSubView>('reminders');

  // Modal states
  const [inspectingPatientId, setInspectingPatientId] = useState<string | null>(null);
  const [inspectingCourseId, setInspectingCourseId] = useState<string | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState(false);
  const [showCourseModal, setShowCourseModal] = useState(false);
  const [showRxModal, setShowRxModal] = useState(false);
  const [showRefillModal, setShowRefillModal] = useState(false);
  const [modalDefaultPatientId, setModalDefaultPatientId] = useState<string | undefined>(undefined);

  // Queries
  const { data: tenantPatients = [], isLoading: loadingPatients } =
    useGetPatientsQuery(activeTenantId);
  const { data: tenantMedicines = [] } = useGetMedicinesQuery(activeTenantId);
  const { data: tenantRx = [] } = useGetPrescriptionsQuery(activeTenantId);
  const { data: tenantRefills = [] } = useGetRefillRemindersQuery(activeTenantId);
  const { data: tenantCourses = [] } = useGetMedicationCoursesQuery({ tenantId: activeTenantId });
  const { data: smartNotifications = [] } = useGetSmartNotificationsQuery(activeTenantId);
  const { data: salesOrders = [] } = useGetSalesOrdersQuery({ tenantId: activeTenantId });
  const { data: appointments = [] } = useGetAppointmentsQuery(activeTenantId);
  const { data: tenantERx = [] } = useGetEPrescriptionsQuery(activeTenantId);

  // Mutations
  const [createPatient, { isLoading: isCreating }] = useCreatePatientMutation();
  const [createPrescription, { isLoading: isUploadingRx }] = useCreatePrescriptionMutation();
  const [verifyPrescription] = useVerifyPrescriptionMutation();
  const [createRefillReminder, { isLoading: isCreatingRefill }] = useCreateRefillReminderMutation();
  const [updateRefillReminder] = useUpdateRefillReminderMutation();
  const [createMedicationCourse, { isLoading: isCreatingCourse }] =
    useCreateMedicationCourseMutation();
  const [refillCourse] = useRefillMedicationCourseMutation();
  const [evaluateNotifications, { isLoading: isEvaluating }] =
    useEvaluateSmartNotificationsMutation();
  const [triggerReminders, { isLoading: isRunningReminders }] = useTriggerRemindersMutation();

  // KPI metrics
  const pendingRxCount = tenantRx.filter((r) => r.verification_status === 'PENDING').length;
  const activeCoursesCount = tenantCourses.filter((c) => c.status === 'ACTIVE').length;
  const unreadNotifsCount = smartNotifications.filter((n) => !n.is_read).length;

  // Pre-compute per-patient stats map for fast row rendering
  const patientStatsMap = useMemo(() => {
    const map = new Map<
      string,
      {
        courses: MedicationCourse[];
        activeCourseCount: number;
        orderCount: number;
        totalSpend: number;
        rxCount: number;
        hasAllergies: boolean;
        conflicts: string[];
      }
    >();

    for (const pat of tenantPatients) {
      const courses = tenantCourses.filter((c) => c.patient === pat.id);
      const activeCourseCount = courses.filter((c) => c.status === 'ACTIVE').length;
      const orders = salesOrders.filter((o) => o.patient === pat.id);
      const totalSpend = orders.reduce((sum, o) => sum + Number(o.net_total || 0), 0);
      const rxCount =
        tenantRx.filter((r) => r.patient === pat.id).length +
        tenantERx.filter((e) => e.patient === pat.id).length;

      const allergyText = pat.medical_profile?.drug_allergies;
      const hasAllergies = hasReportedAllergies(allergyText);
      const conflicts = pat.medical_profile
        ? detectAllergyConflicts(allergyText, [
            ...courses.map((c) => c.medicine_name),
            pat.medical_profile.current_medications ?? '',
          ])
        : [];

      map.set(pat.id, {
        courses,
        activeCourseCount,
        orderCount: orders.length,
        totalSpend,
        rxCount,
        hasAllergies,
        conflicts,
      });
    }
    return map;
  }, [tenantPatients, tenantCourses, salesOrders, tenantRx, tenantERx]);

  // Filtered datasets
  const filteredPatients = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantPatients.filter((p) => {
      const stats = patientStatsMap.get(p.id);
      if (patientFilter === 'ALLERGY' && !stats?.hasAllergies) return false;
      if (patientFilter === 'PORTAL' && !p.patient_account) return false;
      if (patientFilter === 'COURSES' && (stats?.activeCourseCount ?? 0) === 0) return false;
      if (!q) return true;
      return [
        p.full_name,
        p.phone,
        p.blood_group,
        p.address,
        p.medical_profile?.drug_allergies,
        p.medical_profile?.chronic_conditions,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tenantPatients, patientStatsMap, patientFilter, searchQuery]);

  const filteredCourses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantCourses.filter((c) => {
      if (courseFilter === 'ACTIVE' && c.status !== 'ACTIVE') return false;
      if (courseFilter === 'COMPLETED' && c.status !== 'COMPLETED') return false;
      if (courseFilter === 'REFILL_DUE' && (c.status !== 'ACTIVE' || c.remaining_days <= 0)) {
        return false;
      }
      if (!q) return true;
      return [c.patient_name, c.medicine_name, c.dosage_schedule, c.meal_instruction]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tenantCourses, courseFilter, searchQuery]);

  const filteredRx = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return tenantRx.filter((rx) => {
      if (rxFilter !== 'ALL' && rx.verification_status !== rxFilter) return false;
      if (!q) return true;
      return [rx.patient_name, rx.doctor_name, rx.hospital_or_chamber, rx.verification_status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [tenantRx, rxFilter, searchQuery]);

  const filteredRefills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tenantRefills;
    return tenantRefills.filter((rem) =>
      [rem.patient_name, rem.medicine_name, rem.channel, rem.reminder_status]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [tenantRefills, searchQuery]);

  const filteredNotifications = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return smartNotifications;
    return smartNotifications.filter((n) =>
      [n.title, n.message, n.patient_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [smartNotifications, searchQuery]);

  // Modal targets
  const inspectingPatient = useMemo(
    () => tenantPatients.find((p) => p.id === inspectingPatientId) ?? null,
    [tenantPatients, inspectingPatientId]
  );

  const inspectingCourse = useMemo(
    () => tenantCourses.find((c) => c.id === inspectingCourseId) ?? null,
    [tenantCourses, inspectingCourseId]
  );

  // Handlers
  const handleRunReminderScheduler = async () => {
    try {
      const res = await triggerReminders({ tenant: activeTenantId }).unwrap();
      const doseCount = res.dose_reminders?.created_count ?? 0;
      const refillCount =
        (res.course_refill?.created_count ?? 0) + (res.due_refills?.dispatched_count ?? 0);
      const apptCount = res.upcoming_appointments?.created_count ?? 0;
      const total = doseCount + refillCount + apptCount;
      toast.success(
        total > 0
          ? `Scheduler pushed ${total} live reminder(s) (${doseCount} dose, ${refillCount} refill, ${apptCount} consult)!`
          : 'Celery reminder check complete — all scheduled doses & refills are up to date.'
      );
    } catch {
      toast.error('Failed to trigger medicine reminder scheduler.');
    }
  };

  const handleEvaluateSmartAlerts = async () => {
    try {
      const res = await evaluateNotifications({ tenant: activeTenantId }).unwrap();
      toast.success(
        res.created_count > 0
          ? `Dispatched ${res.created_count} new smart course refill alert(s)!`
          : 'All due course refill notifications are already dispatched.'
      );
    } catch {
      toast.error('Failed to evaluate course notifications.');
    }
  };

  const handleRegisterPatient = async (values: PatientFormValues) => {
    try {
      const created = await createPatient({
        tenant: activeTenantId,
        full_name: values.full_name,
        phone: values.phone,
        gender: values.gender,
        date_of_birth: values.date_of_birth,
        blood_group: values.blood_group,
        address: values.address,
        medical_profile: {
          drug_allergies: values.drug_allergies,
          chronic_conditions: values.chronic_conditions,
          current_medications: values.current_medications,
          emergency_notes: values.emergency_notes,
        },
      }).unwrap();

      toast.success(`Registered patient ${created.full_name}.`);
      setShowRegisterModal(false);
      setInspectingPatientId(created.id);
    } catch {
      toast.error('Failed to register patient.');
    }
  };

  const handleCreateCourse = async (payload: {
    patient: string;
    medicine: string | null;
    dosage_schedule: string;
    prescribed_days: number;
    dispensed_days: number;
    start_date: string;
  }) => {
    if (!payload.patient || payload.dispensed_days > payload.prescribed_days) {
      toast.error('Select a patient and ensure dispensed days ≤ prescribed days.');
      return;
    }
    const medObj = tenantMedicines.find((m) => m.id === payload.medicine);
    try {
      await createMedicationCourse({
        tenant: activeTenantId,
        patient: payload.patient,
        medicine: payload.medicine,
        medicine_name: medObj ? `${medObj.brand_name} ${medObj.strength}` : 'Course Medicine',
        dosage_schedule: payload.dosage_schedule,
        prescribed_days: payload.prescribed_days,
        dispensed_days: payload.dispensed_days,
        start_date: payload.start_date,
      }).unwrap();
      toast.success('Medication course created with Day-9 smart refill tracking.');
      setShowCourseModal(false);
    } catch {
      toast.error('Failed to create medication course.');
    }
  };

  const handleUploadRx = async (payload: {
    patient: string;
    doctor_name: string;
    hospital_or_chamber: string;
    prescription_date: string;
    file: File;
  }) => {
    if (!payload.patient || !payload.file) {
      toast.error('Select a patient and attach a prescription scan file.');
      return;
    }
    try {
      await createPrescription({
        tenant: activeTenantId,
        patient: payload.patient,
        doctor_name: payload.doctor_name,
        hospital_or_chamber: payload.hospital_or_chamber,
        prescription_date: payload.prescription_date,
        file: payload.file,
      }).unwrap();
      toast.success('Prescription uploaded and queued for pharmacist verification.');
      setShowRxModal(false);
    } catch {
      toast.error('Failed to upload prescription.');
    }
  };

  const handleCreateRefill = async (payload: {
    patient: string;
    medicine: string;
    next_refill_date: string;
    channel: RefillReminder['channel'];
  }) => {
    if (!payload.patient || !payload.medicine || !payload.next_refill_date) {
      toast.error('Select patient, medicine, and refill date.');
      return;
    }
    try {
      await createRefillReminder({
        tenant: activeTenantId,
        patient: payload.patient,
        medicine: payload.medicine,
        next_refill_date: payload.next_refill_date,
        channel: payload.channel,
      }).unwrap();
      toast.success('Refill reminder scheduled.');
      setShowRefillModal(false);
    } catch {
      toast.error('Failed to schedule refill reminder.');
    }
  };

  const handleRefillCourse = async (course: MedicationCourse) => {
    try {
      await refillCourse({
        id: course.id,
        additional_days: Math.min(10, course.remaining_days),
      }).unwrap();
      toast.success(`Refilled course for ${course.patient_name}.`);
    } catch {
      toast.error('Failed to refill medication course.');
    }
  };

  const handleOpenInPos = (patId: string, patName: string) => {
    dispatch(setPatient(patId));
    toast.success(`Loaded ${patName} into POS Billing.`);
    router.push('/pos');
  };

  if (loadingPatients && tenantPatients.length === 0) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-12 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
        <div className="h-72 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Obsidian Clinical Command Header */}
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <Users className="h-3.5 w-3.5 text-purple-300" />
              Patients &amp; Clinical Care
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              Patients, Courses &amp; Prescriptions
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Inspect patient allergy safety profiles, track 9-day medication courses, and verify
              prescriptions in one unified workspace.
            </p>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-2.5 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Patients</p>
                <p className="font-display mt-0.5 text-sm font-bold text-white">
                  {tenantPatients.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Active Courses
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {activeCoursesCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">Pending Rx</p>
                <p className="font-display mt-0.5 text-sm font-bold text-purple-300">
                  {pendingRxCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Unread Alerts
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {unreadNotifsCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isRunningReminders}
                onClick={handleRunReminderScheduler}
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                <BellRing className="h-3.5 w-3.5 text-emerald-300" />
                {isRunningReminders ? 'Running...' : 'Run Dose Reminders'}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isEvaluating}
                onClick={handleEvaluateSmartAlerts}
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                {isEvaluating ? 'Checking...' : 'Run 9-Day Alerts'}
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowRegisterModal(true)}
                className="bg-purple-600 font-semibold text-white shadow-lg shadow-purple-600/30 hover:bg-purple-500"
              >
                <UserPlus className="h-4 w-4" />
                Register Patient
              </Button>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* Workspace Tabs + Search Toolbar */}
      <div className="flex flex-col justify-between gap-3 xl:flex-row xl:items-center">
        <AceternitySegmentedTabs
          layoutId="patients-workspace-tab"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'patients', label: `Patients (${tenantPatients.length})` },
            { value: 'courses', label: `Courses (${tenantCourses.length})` },
            { value: 'rx', label: `Prescriptions (${tenantRx.length})` },
            {
              value: 'refills',
              label: `Refills & Alerts (${tenantRefills.length + smartNotifications.length})`,
            },
          ]}
        />

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'patients'
                  ? 'Search name, phone, blood, allergy...'
                  : activeTab === 'courses'
                    ? 'Search patient, medicine, schedule...'
                    : activeTab === 'rx'
                      ? 'Search patient, doctor, chamber...'
                      : 'Search patient, medicine, alert...'
              }
              className="h-9 pr-8 pl-9 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          {activeTab === 'patients' && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                exportPatientsCsv(filteredPatients);
                toast.success(`Exported ${filteredPatients.length} patient record(s) to CSV.`);
              }}
            >
              <Download className="h-3.5 w-3.5 text-purple-600" />
              Export CSV
            </Button>
          )}
          {activeTab === 'courses' && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setModalDefaultPatientId(undefined);
                setShowCourseModal(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              New Course
            </Button>
          )}
          {activeTab === 'rx' && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setModalDefaultPatientId(undefined);
                setShowRxModal(true);
              }}
            >
              <Upload className="h-3.5 w-3.5" />
              Upload Rx
            </Button>
          )}
          {activeTab === 'refills' && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                setModalDefaultPatientId(undefined);
                setShowRefillModal(true);
              }}
            >
              <Plus className="h-3.5 w-3.5" />
              Schedule Refill
            </Button>
          )}
        </div>
      </div>

      {/* TAB 1: PATIENTS DIRECTORY (FULL-WIDTH HORIZONTAL ROWS) */}
      {activeTab === 'patients' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL' as const, label: `All (${tenantPatients.length})` },
                {
                  key: 'ALLERGY' as const,
                  label: `Allergy Alert (${tenantPatients.filter((p) => patientStatsMap.get(p.id)?.hasAllergies).length})`,
                },
                {
                  key: 'PORTAL' as const,
                  label: `Portal Connected (${tenantPatients.filter((p) => Boolean(p.patient_account)).length})`,
                },
                {
                  key: 'COURSES' as const,
                  label: `Active Courses (${tenantPatients.filter((p) => (patientStatsMap.get(p.id)?.activeCourseCount ?? 0) > 0).length})`,
                },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setPatientFilter(pill.key)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    patientFilter === pill.key
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any patient row to inspect allergies, prescriptions &amp; course history
            </p>
          </div>

          {filteredPatients.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  No patients match your current filter or search.
                </p>
                <div className="flex gap-2">
                  {(searchQuery || patientFilter !== 'ALL') && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setSearchQuery('');
                        setPatientFilter('ALL');
                      }}
                    >
                      Reset Filters
                    </Button>
                  )}
                  <Button type="button" size="sm" onClick={() => setShowRegisterModal(true)}>
                    <UserPlus className="h-3.5 w-3.5" />
                    Register Patient
                  </Button>
                </div>
              </CardContent>
            </AceternitySpotlightCard>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
              <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <div className="col-span-3">Patient</div>
                <div className="col-span-3">Contact &amp; Location</div>
                <div className="col-span-2">Blood &amp; Clinical Safety</div>
                <div className="col-span-2">Activity</div>
                <div className="col-span-2 text-right">Actions</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredPatients.map((patient) => {
                  const stats = patientStatsMap.get(patient.id);
                  const hasConflict = (stats?.conflicts.length ?? 0) > 0;
                  const hasAllergies = stats?.hasAllergies ?? false;
                  const borderAccent = hasConflict
                    ? 'border-l-rose-500'
                    : hasAllergies
                      ? 'border-l-amber-500'
                      : patient.patient_account
                        ? 'border-l-emerald-500'
                        : 'border-l-purple-500';

                  return (
                    <div
                      key={patient.id}
                      onClick={() => setInspectingPatientId(patient.id)}
                      className={`grid cursor-pointer grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs transition-colors hover:bg-slate-50/80 lg:grid-cols-12 dark:hover:bg-slate-800/25 ${borderAccent}`}
                    >
                      {/* Patient Identity */}
                      <div className="flex items-center gap-3 min-w-0 lg:col-span-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-purple-600 to-violet-600 font-display text-xs font-bold text-white shadow-xs">
                          {getInitials(patient.full_name)}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                              {patient.full_name}
                            </p>
                            <Badge
                              variant={patient.patient_account ? 'success' : 'outline'}
                              className="text-[10px]"
                            >
                              {patient.patient_account ? 'Portal' : 'Counter'}
                            </Badge>
                          </div>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {calculateAge(patient.date_of_birth)} · {patient.gender || 'N/A'} · Reg{' '}
                            {formatDate(patient.registered_at, 'dd MMM yyyy')}
                          </p>
                        </div>
                      </div>

                      {/* Contact & Location */}
                      <div className="min-w-0 space-y-0.5 lg:col-span-3">
                        <p className="flex items-center gap-1.5 font-mono font-medium text-slate-800 dark:text-slate-200">
                          <Phone className="h-3 w-3 shrink-0 text-purple-500" />
                          <span className="truncate">{patient.phone}</span>
                        </p>
                        <p className="flex items-center gap-1.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                          <MapPin className="h-3 w-3 shrink-0 text-slate-400" />
                          <span className="truncate">{patient.address || 'No address saved'}</span>
                        </p>
                      </div>

                      {/* Blood & Clinical Safety */}
                      <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2">
                        <Badge variant="outline" className="font-bold">
                          {patient.blood_group || '—'}
                        </Badge>
                        {hasConflict ? (
                          <Badge variant="danger" className="gap-1">
                            <ShieldAlert className="h-3 w-3" />
                            Conflict
                          </Badge>
                        ) : hasAllergies ? (
                          <Badge variant="warning" className="max-w-[140px] truncate">
                            Allergy: {patient.medical_profile?.drug_allergies}
                          </Badge>
                        ) : (
                          <Badge variant="success">No Allergies</Badge>
                        )}
                      </div>

                      {/* Activity */}
                      <div className="space-y-0.5 tabular-nums lg:col-span-2">
                        <p className="font-semibold text-slate-800 dark:text-slate-200">
                          {stats?.activeCourseCount ?? 0} Active Course
                          {stats?.activeCourseCount === 1 ? '' : 's'} · {stats?.rxCount ?? 0} Rx
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {stats?.orderCount ?? 0} orders ({formatCurrency(stats?.totalSpend ?? 0)})
                        </p>
                      </div>

                      {/* Actions */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-2 lg:flex-nowrap lg:justify-end"
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setInspectingPatientId(patient.id)}
                          className="border-purple-200 bg-purple-50/70 px-2.5 text-purple-700 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:text-purple-200"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Profile
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleOpenInPos(patient.id, patient.full_name)}
                          className="px-2.5"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                          POS
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: MEDICATION COURSES (FULL-WIDTH HORIZONTAL ROWS) */}
      {activeTab === 'courses' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL' as const, label: `All (${tenantCourses.length})` },
                { key: 'ACTIVE' as const, label: `Active (${activeCoursesCount})` },
                {
                  key: 'REFILL_DUE' as const,
                  label: `Refill Due (${tenantCourses.filter((c) => c.status === 'ACTIVE' && c.remaining_days > 0).length})`,
                },
                {
                  key: 'COMPLETED' as const,
                  label: `Completed (${tenantCourses.filter((c) => c.status === 'COMPLETED').length})`,
                },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setCourseFilter(pill.key)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    courseFilter === pill.key
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any course row to view daily dose logs &amp; refill actions
            </p>
          </div>

          {filteredCourses.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  No medication courses match this filter.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setModalDefaultPatientId(undefined);
                    setShowCourseModal(true);
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  New Course
                </Button>
              </CardContent>
            </AceternitySpotlightCard>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
              <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <div className="col-span-3">Patient &amp; Medicine</div>
                <div className="col-span-2">Schedule &amp; Alert</div>
                <div className="col-span-3">Supply Progress</div>
                <div className="col-span-2">Adherence</div>
                <div className="col-span-2 text-right">Actions</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredCourses.map((course) => {
                  const fillPct =
                    course.prescribed_days > 0
                      ? Math.min(
                          100,
                          Math.round((course.dispensed_days / course.prescribed_days) * 100)
                        )
                      : 0;
                  const adherencePct = getAdherencePct(course);
                  const borderAccent =
                    course.status === 'COMPLETED'
                      ? 'border-l-emerald-500'
                      : course.remaining_days > 0
                        ? 'border-l-purple-500'
                        : 'border-l-slate-400';

                  return (
                    <div
                      key={course.id}
                      onClick={() => setInspectingCourseId(course.id)}
                      className={`grid cursor-pointer grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs transition-colors hover:bg-slate-50/80 lg:grid-cols-12 dark:hover:bg-slate-800/25 ${borderAccent}`}
                    >
                      {/* Patient & Medicine */}
                      <div className="min-w-0 space-y-0.5 lg:col-span-3">
                        <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                          {course.medicine_name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-[11px] font-medium text-slate-600 dark:text-slate-300">
                            {course.patient_name}
                          </span>
                          <Badge
                            variant={course.status === 'COMPLETED' ? 'success' : 'info'}
                            className="text-[10px]"
                          >
                            {course.status}
                          </Badge>
                        </div>
                      </div>

                      {/* Schedule & Alert */}
                      <div className="space-y-1 lg:col-span-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-100">
                            {course.dosage_schedule}
                          </span>
                          {course.meal_instruction && (
                            <span className="text-[11px] text-slate-500">
                              {course.meal_instruction}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] font-medium text-amber-600 tabular-nums dark:text-amber-400">
                          Alert Day {course.notify_on_day} ·{' '}
                          {formatDate(course.next_notification_date, 'dd MMM')}
                        </p>
                      </div>

                      {/* Supply Progress */}
                      <div className="space-y-1.5 lg:col-span-3">
                        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {course.dispensed_days}/{course.prescribed_days} days ({fillPct}%)
                          </span>
                          <Badge variant={course.remaining_days > 0 ? 'warning' : 'success'}>
                            {course.remaining_days}d left
                          </Badge>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
                          <div
                            className="h-full rounded-full bg-purple-600 dark:bg-purple-500"
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                      </div>

                      {/* Adherence */}
                      <div className="flex flex-wrap items-center gap-1.5 tabular-nums lg:col-span-2">
                        <Badge
                          variant={
                            adherencePct === null
                              ? 'outline'
                              : adherencePct >= 80
                                ? 'success'
                                : adherencePct >= 50
                                  ? 'warning'
                                  : 'danger'
                          }
                        >
                          {adherencePct !== null ? `${adherencePct}%` : 'No logs'}
                        </Badge>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {course.taken_count}✓ · {course.missed_count}✕
                        </span>
                      </div>

                      {/* Actions */}
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-2 lg:flex-nowrap lg:justify-end"
                      >
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setInspectingCourseId(course.id)}
                          className="px-2.5"
                        >
                          <HeartPulse className="h-3.5 w-3.5 text-purple-600" />
                          Logs
                        </Button>
                        {course.remaining_days > 0 && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleRefillCourse(course)}
                            className="px-2.5"
                          >
                            <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
                            +{Math.min(10, course.remaining_days)}d
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: UPLOADED PRESCRIPTIONS QUEUE (FULL-WIDTH HORIZONTAL ROWS) */}
      {activeTab === 'rx' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'ALL' as const, label: `All (${tenantRx.length})` },
                { key: 'PENDING' as const, label: `Pending (${pendingRxCount})` },
                {
                  key: 'VERIFIED' as const,
                  label: `Verified (${tenantRx.filter((r) => r.verification_status === 'VERIFIED').length})`,
                },
                {
                  key: 'REJECTED' as const,
                  label: `Rejected (${tenantRx.filter((r) => r.verification_status === 'REJECTED').length})`,
                },
              ].map((pill) => (
                <button
                  key={pill.key}
                  type="button"
                  onClick={() => setRxFilter(pill.key)}
                  className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                    rxFilter === pill.key
                      ? 'bg-purple-600 text-white shadow-2xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                  }`}
                >
                  {pill.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Verify uploaded paper or scanned prescriptions and launch POS Billing directly
            </p>
          </div>

          {filteredRx.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
                <FileCheck2 className="h-8 w-8 text-slate-400" />
                <p className="font-semibold text-slate-700 dark:text-slate-200">
                  No uploaded prescriptions match this filter.
                </p>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setModalDefaultPatientId(undefined);
                    setShowRxModal(true);
                  }}
                >
                  <Upload className="h-3.5 w-3.5" />
                  Upload Rx
                </Button>
              </CardContent>
            </AceternitySpotlightCard>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
              <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                <div className="col-span-3">Patient &amp; Date</div>
                <div className="col-span-4">Doctor &amp; Chamber</div>
                <div className="col-span-2">Status &amp; Scan</div>
                <div className="col-span-3 text-right">Actions</div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredRx.map((rx) => {
                  const borderAccent =
                    rx.verification_status === 'VERIFIED'
                      ? 'border-l-emerald-500'
                      : rx.verification_status === 'REJECTED'
                        ? 'border-l-rose-500'
                        : 'border-l-amber-500';

                  return (
                    <div
                      key={rx.id}
                      className={`grid grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs transition-colors hover:bg-slate-50/70 lg:grid-cols-12 dark:hover:bg-slate-800/20 ${borderAccent}`}
                    >
                      <div className="min-w-0 space-y-0.5 lg:col-span-3">
                        <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                          {rx.patient_name}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Rx Date: {formatDate(rx.prescription_date)}
                        </p>
                      </div>

                      <div className="min-w-0 space-y-0.5 lg:col-span-4">
                        <p className="truncate font-semibold text-slate-800 dark:text-slate-200">
                          {rx.doctor_name || 'Prescriber not specified'}
                        </p>
                        <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                          {rx.hospital_or_chamber || 'External Chamber'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 lg:col-span-2">
                        <Badge
                          variant={
                            rx.verification_status === 'VERIFIED'
                              ? 'success'
                              : rx.verification_status === 'REJECTED'
                                ? 'danger'
                                : 'warning'
                          }
                        >
                          {rx.verification_status}
                        </Badge>
                        {rx.file_url && (
                          <a
                            href={resolveMediaUrl(rx.file_url)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-purple-600 hover:underline dark:text-purple-400"
                          >
                            Scan <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center justify-start gap-1.5 lg:col-span-3 lg:flex-nowrap lg:justify-end">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => handleOpenInPos(rx.patient, rx.patient_name)}
                          className="px-2.5"
                        >
                          <ShoppingCart className="h-3.5 w-3.5" />
                          Open in POS
                        </Button>
                        {rx.verification_status !== 'VERIFIED' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              try {
                                await verifyPrescription({
                                  id: rx.id,
                                  verification_status: 'VERIFIED',
                                  pharmacist_notes: 'Verified by pharmacist.',
                                }).unwrap();
                                toast.success(
                                  `Prescription for ${rx.patient_name} marked VERIFIED.`
                                );
                              } catch {
                                toast.error('Requires prescriptions.verify permission.');
                              }
                            }}
                            className="px-2.5"
                          >
                            <Check className="h-3.5 w-3.5 text-emerald-600" />
                            Verify
                          </Button>
                        )}
                        {rx.verification_status !== 'REJECTED' && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              try {
                                await verifyPrescription({
                                  id: rx.id,
                                  verification_status: 'REJECTED',
                                  pharmacist_notes: 'Unclear dosage—reupload requested.',
                                }).unwrap();
                                toast.warning(
                                  `Prescription for ${rx.patient_name} rejected.`
                                );
                              } catch {
                                toast.error('Requires prescriptions.verify permission.');
                              }
                            }}
                            className="border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                          >
                            <X className="h-3.5 w-3.5" />
                            Reject
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 4: REFILL REMINDERS & SMART ALERTS */}
      {activeTab === 'refills' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRefillsSubView('reminders')}
                className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  refillsSubView === 'reminders'
                    ? 'bg-purple-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                }`}
              >
                Refill Reminders ({tenantRefills.length})
              </button>
              <button
                type="button"
                onClick={() => setRefillsSubView('alerts')}
                className={`cursor-pointer rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  refillsSubView === 'alerts'
                    ? 'bg-amber-600 text-white shadow-2xs'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-800'
                }`}
              >
                Smart Alerts ({smartNotifications.length})
              </button>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {refillsSubView === 'reminders'
                ? 'Automated WhatsApp, SMS, Email & Push chronic refill reminders'
                : 'Automated Day-9 refill reminders & online order alerts'}
            </p>
          </div>

          {refillsSubView === 'reminders' ? (
            filteredRefills.length === 0 ? (
              <AceternitySpotlightCard>
                <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-xs text-slate-500">
                  <BellRing className="h-8 w-8 text-slate-400" />
                  <p className="font-semibold text-slate-700 dark:text-slate-200">
                    No refill reminders scheduled yet.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setModalDefaultPatientId(undefined);
                      setShowRefillModal(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Schedule Refill
                  </Button>
                </CardContent>
              </AceternitySpotlightCard>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
                <div className="hidden border-b border-slate-200/80 bg-slate-50/90 px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-500 lg:grid lg:grid-cols-12 lg:items-center lg:gap-3 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  <div className="col-span-4">Patient &amp; Medicine</div>
                  <div className="col-span-2">Next Refill</div>
                  <div className="col-span-2">Channel</div>
                  <div className="col-span-2">Status</div>
                  <div className="col-span-2 text-right">Actions</div>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredRefills.map((rem) => {
                    const isSent =
                      rem.reminder_status === 'SENT' || rem.reminder_status === 'COMPLETED';
                    return (
                      <div
                        key={rem.id}
                        className={`grid grid-cols-1 items-center gap-3 border-l-4 px-4 py-3 text-xs transition-colors hover:bg-slate-50/70 lg:grid-cols-12 dark:hover:bg-slate-800/20 ${
                          isSent ? 'border-l-emerald-500' : 'border-l-amber-500'
                        }`}
                      >
                        <div className="min-w-0 space-y-0.5 lg:col-span-4">
                          <p className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                            {rem.patient_name}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {rem.medicine_name}
                          </p>
                        </div>

                        <div className="font-semibold text-slate-700 tabular-nums lg:col-span-2 dark:text-slate-200">
                          {formatDate(rem.next_refill_date)}
                        </div>

                        <div className="lg:col-span-2">
                          <Badge variant="info">{rem.channel}</Badge>
                        </div>

                        <div className="lg:col-span-2">
                          <Badge variant={isSent ? 'success' : 'outline'}>
                            {rem.reminder_status}
                          </Badge>
                        </div>

                        <div className="flex justify-start lg:col-span-2 lg:justify-end">
                          {rem.reminder_status === 'SCHEDULED' ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={async () => {
                                await updateRefillReminder({
                                  id: rem.id,
                                  reminder_status: 'SENT',
                                }).unwrap();
                                toast.success(`Reminder sent via ${rem.channel}.`);
                              }}
                            >
                              Mark Sent
                            </Button>
                          ) : (
                            <span className="text-[11px] text-slate-400">Dispatched</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )
          ) : filteredNotifications.length === 0 ? (
            <AceternitySpotlightCard>
              <CardContent className="py-12 text-center text-xs text-slate-500">
                No notifications dispatched yet. Click &quot;Run 9-Day Alerts&quot; above.
              </CardContent>
            </AceternitySpotlightCard>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/85 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900/75">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredNotifications.map((notif) => (
                  <div
                    key={notif.id}
                    className={`flex flex-col justify-between gap-3 border-l-4 px-4 py-3.5 text-xs sm:flex-row sm:items-center ${
                      notif.is_read
                        ? 'border-l-slate-300 dark:border-l-slate-700'
                        : 'border-l-amber-500 bg-amber-50/40 dark:bg-amber-950/15'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                          {notif.title}
                        </span>
                        <Badge variant={notif.is_read ? 'outline' : 'warning'}>
                          {notif.is_read ? 'Read' : 'Unread'}
                        </Badge>
                      </div>
                      <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                        {notif.message}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Patient: <strong>{notif.patient_name}</strong> · Scheduled:{' '}
                        {formatDate(notif.scheduled_for)}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      <PatientProfileModal
        patient={inspectingPatient}
        courses={
          inspectingPatient
            ? tenantCourses.filter((c) => c.patient === inspectingPatient.id)
            : []
        }
        orders={
          inspectingPatient
            ? salesOrders.filter((o) => o.patient === inspectingPatient.id)
            : []
        }
        prescriptions={
          inspectingPatient
            ? tenantRx.filter((r) => r.patient === inspectingPatient.id)
            : []
        }
        ePrescriptions={
          inspectingPatient
            ? tenantERx.filter((e) => e.patient === inspectingPatient.id)
            : []
        }
        refills={
          inspectingPatient
            ? tenantRefills.filter((r) => r.patient === inspectingPatient.id)
            : []
        }
        appointments={
          inspectingPatient
            ? appointments.filter((a) => a.patient === inspectingPatient.id)
            : []
        }
        onClose={() => setInspectingPatientId(null)}
        onOpenPos={(pat) => {
          setInspectingPatientId(null);
          handleOpenInPos(pat.id, pat.full_name);
        }}
        onNewCourse={(patId) => {
          setInspectingPatientId(null);
          setModalDefaultPatientId(patId);
          setShowCourseModal(true);
        }}
        onUploadRx={(patId) => {
          setInspectingPatientId(null);
          setModalDefaultPatientId(patId);
          setShowRxModal(true);
        }}
        onRefillCourse={handleRefillCourse}
      />

      <RegisterPatientModal
        open={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        isSubmitting={isCreating}
        onSubmit={handleRegisterPatient}
      />

      <NewCourseModal
        open={showCourseModal}
        onClose={() => setShowCourseModal(false)}
        patients={tenantPatients}
        medicines={tenantMedicines}
        defaultPatientId={modalDefaultPatientId}
        isSubmitting={isCreatingCourse}
        onSubmit={handleCreateCourse}
      />

      <UploadRxModal
        open={showRxModal}
        onClose={() => setShowRxModal(false)}
        patients={tenantPatients}
        defaultPatientId={modalDefaultPatientId}
        isSubmitting={isUploadingRx}
        onSubmit={handleUploadRx}
      />

      <ScheduleRefillModal
        open={showRefillModal}
        onClose={() => setShowRefillModal(false)}
        patients={tenantPatients}
        medicines={tenantMedicines}
        defaultPatientId={modalDefaultPatientId}
        isSubmitting={isCreatingRefill}
        onSubmit={handleCreateRefill}
      />

      <CourseDoseLogsModal
        course={inspectingCourse}
        onClose={() => setInspectingCourseId(null)}
        onRefill={handleRefillCourse}
      />
    </div>
  );
}
