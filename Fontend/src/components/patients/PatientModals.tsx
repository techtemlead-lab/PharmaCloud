'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  HeartPulse,
  Plus,
  RefreshCw,
  Upload,
  UserPlus,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';

import { getAdherencePct } from '@/components/patients/patientHelpers';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatDate } from '@/lib/utils';
import { patientFormSchema, type PatientFormValues } from '@/lib/validations';
import type { Medicine, MedicationCourse, Patient, RefillReminder } from '@/types/schema';

interface ModalShellProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  icon: ReactNode;
  maxWidthClass?: string;
  children: ReactNode;
}

function ModalShell({
  open,
  onClose,
  title,
  subtitle,
  icon,
  maxWidthClass = 'max-w-2xl',
  children,
}: ModalShellProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handleKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`my-4 w-full ${maxWidthClass} overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-purple-100 text-purple-700 dark:bg-purple-950/70 dark:text-purple-300">
              {icon}
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {title}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label={`Close ${title}`}
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[78vh] overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

const ALLERGY_QUICK_CHIPS = [
  'Penicillin',
  'Sulfa',
  'NSAIDs',
  'Aspirin',
  'Latex',
  'No Known Allergies',
];

interface RegisterPatientModalProps {
  open: boolean;
  onClose: () => void;
  isSubmitting: boolean;
  onSubmit: (values: PatientFormValues) => Promise<void>;
}

export function RegisterPatientModal({
  open,
  onClose,
  isSubmitting,
  onSubmit,
}: RegisterPatientModalProps) {
  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    formState: { errors },
  } = useForm<PatientFormValues>({
    resolver: zodResolver(patientFormSchema),
    defaultValues: {
      full_name: '',
      phone: '',
      gender: 'FEMALE',
      date_of_birth: '',
      blood_group: 'O+',
      address: '',
      drug_allergies: '',
      chronic_conditions: '',
      current_medications: '',
      emergency_notes: '',
    },
  });

  const currentAllergyValue = watch('drug_allergies');

  const handleToggleAllergyChip = (chip: string) => {
    if (chip === 'No Known Allergies') {
      setValue('drug_allergies', 'No Known Allergies', { shouldDirty: true });
      return;
    }
    const existing = (currentAllergyValue || '')
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.toLowerCase() !== 'no known allergies');

    if (existing.some((item) => item.toLowerCase() === chip.toLowerCase())) {
      setValue(
        'drug_allergies',
        existing.filter((item) => item.toLowerCase() !== chip.toLowerCase()).join(', '),
        { shouldDirty: true }
      );
    } else {
      setValue('drug_allergies', [...existing, chip].join(', '), { shouldDirty: true });
    }
  };

  const handleFormSubmit = async (values: PatientFormValues) => {
    await onSubmit(values);
    reset();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Register Pharmacy Patient & Medical Profile"
      subtitle="Saves patient demographics and one-to-one clinical allergy record atomically"
      icon={<UserPlus className="h-5 w-5" />}
      maxWidthClass="max-w-3xl"
    >
      <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-5">
        {/* Section 1 */}
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
          <p className="text-[11px] font-bold uppercase tracking-wider text-purple-700 dark:text-purple-300">
            1. Personal &amp; Contact Details
          </p>
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="reg-pat-name">Full Name</Label>
              <Input
                id="reg-pat-name"
                {...register('full_name')}
                placeholder="e.g. Ayesha Siddiqua"
                className="focus-visible:border-purple-500"
              />
              {errors.full_name && (
                <p className="text-xs text-rose-500">{errors.full_name.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-pat-phone">Phone</Label>
              <Input
                id="reg-pat-phone"
                {...register('phone')}
                placeholder="+88017..."
                className="focus-visible:border-purple-500"
              />
              {errors.phone && <p className="text-xs text-rose-500">{errors.phone.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="reg-pat-gender">Gender</Label>
                <select
                  id="reg-pat-gender"
                  {...register('gender')}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="FEMALE">Female</option>
                  <option value="MALE">Male</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="reg-pat-bg">Blood Group</Label>
                <select
                  id="reg-pat-bg"
                  {...register('blood_group')}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="O+">O+</option>
                  <option value="A+">A+</option>
                  <option value="B+">B+</option>
                  <option value="AB+">AB+</option>
                  <option value="O-">O-</option>
                  <option value="A-">A-</option>
                  <option value="B-">B-</option>
                  <option value="AB-">AB-</option>
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-pat-dob">Date of Birth</Label>
              <Input
                id="reg-pat-dob"
                type="date"
                {...register('date_of_birth')}
                className="focus-visible:border-purple-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-pat-address">Address</Label>
              <Input
                id="reg-pat-address"
                {...register('address')}
                placeholder="e.g. House 14, Road 6, Dhanmondi, Dhaka"
                className="focus-visible:border-purple-500"
              />
            </div>
          </div>
        </div>

        {/* Section 2 */}
        <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/40">
          <p className="text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
            2. Clinical &amp; Allergy Safety
          </p>

          <div className="space-y-2">
            <Label htmlFor="reg-pat-allergy">Drug Allergies</Label>
            <Input
              id="reg-pat-allergy"
              {...register('drug_allergies')}
              placeholder="e.g. Sulfa, Penicillin"
              className="focus-visible:border-purple-500"
            />
            <div className="flex flex-wrap gap-1.5">
              {ALLERGY_QUICK_CHIPS.map((chip) => {
                const isActive = (currentAllergyValue || '')
                  .toLowerCase()
                  .includes(chip.toLowerCase());
                return (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => handleToggleAllergyChip(chip)}
                    className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition ${
                      isActive
                        ? 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    + {chip}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="reg-pat-chronic">Chronic Conditions</Label>
              <Input
                id="reg-pat-chronic"
                {...register('chronic_conditions')}
                placeholder="e.g. Hypertension, Type 2 Diabetes"
                className="focus-visible:border-purple-500"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="reg-pat-meds">Current Medications</Label>
              <Input
                id="reg-pat-meds"
                {...register('current_medications')}
                placeholder="e.g. Losartan 50mg"
                className="focus-visible:border-purple-500"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="reg-pat-notes">Emergency Notes (Optional)</Label>
              <Input
                id="reg-pat-notes"
                {...register('emergency_notes')}
                placeholder="e.g. Carry asthma inhaler, notify Dr. Karim in emergency"
                className="focus-visible:border-purple-500"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            <Plus className="h-4 w-4" />
            {isSubmitting ? 'Saving...' : 'Save Patient Profile'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

interface NewCourseModalProps {
  open: boolean;
  onClose: () => void;
  patients: Patient[];
  medicines: Medicine[];
  defaultPatientId?: string;
  isSubmitting: boolean;
  onSubmit: (payload: {
    patient: string;
    medicine: string | null;
    dosage_schedule: string;
    prescribed_days: number;
    dispensed_days: number;
    start_date: string;
  }) => Promise<void>;
}

const DOSAGE_PRESETS = ['1+0+1', '1+1+1', '0+0+1', '1+0+0'];

export function NewCourseModal({
  open,
  onClose,
  patients,
  medicines,
  defaultPatientId,
  isSubmitting,
  onSubmit,
}: NewCourseModalProps) {
  const [patientId, setPatientId] = useState(defaultPatientId || patients[0]?.id || '');
  const [medicineId, setMedicineId] = useState(medicines[0]?.id || '');
  const [schedule, setSchedule] = useState('0+0+1');
  const [prescribedDays, setPrescribedDays] = useState(30);
  const [dispensedDays, setDispensedDays] = useState(10);
  const [startDate, setStartDate] = useState(() =>
    new Date(Date.now() - 9 * 86400000).toISOString().slice(0, 10)
  );

  useEffect(() => {
    if (!open) return;
    setPatientId(defaultPatientId || patients[0]?.id || '');
    setMedicineId((prev) => prev || medicines[0]?.id || '');
  }, [open, defaultPatientId, patients, medicines]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      patient: patientId || patients[0]?.id || '',
      medicine: medicineId || medicines[0]?.id || null,
      dosage_schedule: schedule.trim() || '0+0+1',
      prescribed_days: prescribedDays,
      dispensed_days: dispensedDays,
      start_date: startDate,
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Start Medication Course"
      subtitle="Tracks prescribed vs. dispensed days with Day-9 smart refill reminders"
      icon={<CalendarCheck2 className="h-5 w-5" />}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="modal-course-patient">Patient</Label>
            <select
              id="modal-course-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-course-medicine">Medicine</Label>
            <select
              id="modal-course-medicine"
              value={medicineId}
              onChange={(e) => setMedicineId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.brand_name} {m.strength}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="modal-course-schedule">Dosage Schedule</Label>
          <Input
            id="modal-course-schedule"
            value={schedule}
            onChange={(e) => setSchedule(e.target.value)}
            placeholder="0+0+1"
          />
          <div className="flex flex-wrap gap-1.5">
            {DOSAGE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setSchedule(preset)}
                className={`cursor-pointer rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  schedule === preset
                    ? 'border-purple-400 bg-purple-100 text-purple-800 dark:border-purple-700 dark:bg-purple-950/60 dark:text-purple-200'
                    : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3.5 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="modal-course-prescribed">Prescribed Days</Label>
            <Input
              id="modal-course-prescribed"
              type="number"
              min={1}
              value={prescribedDays}
              onChange={(e) => setPrescribedDays(Number(e.target.value) || 1)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="modal-course-dispensed">Dispensed Days</Label>
            <Input
              id="modal-course-dispensed"
              type="number"
              min={1}
              value={dispensedDays}
              onChange={(e) => setDispensedDays(Number(e.target.value) || 1)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="modal-course-start">Start Date</Label>
            <Input
              id="modal-course-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            <Plus className="h-4 w-4" />
            {isSubmitting ? 'Saving...' : 'Create Course'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

interface UploadRxModalProps {
  open: boolean;
  onClose: () => void;
  patients: Patient[];
  defaultPatientId?: string;
  isSubmitting: boolean;
  onSubmit: (payload: {
    patient: string;
    doctor_name: string;
    hospital_or_chamber: string;
    prescription_date: string;
    file: File;
  }) => Promise<void>;
}

export function UploadRxModal({
  open,
  onClose,
  patients,
  defaultPatientId,
  isSubmitting,
  onSubmit,
}: UploadRxModalProps) {
  const [patientId, setPatientId] = useState(defaultPatientId || patients[0]?.id || '');
  const [doctorName, setDoctorName] = useState('');
  const [hospital, setHospital] = useState('');
  const [rxDate, setRxDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedFile, setSelectedFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) return;
    setPatientId(defaultPatientId || patients[0]?.id || '');
    setSelectedFile(null);
  }, [open, defaultPatientId, patients]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;
    await onSubmit({
      patient: patientId || patients[0]?.id || '',
      doctor_name: doctorName.trim(),
      hospital_or_chamber: hospital.trim(),
      prescription_date: rxDate,
      file: selectedFile,
    });
    setDoctorName('');
    setHospital('');
    setSelectedFile(null);
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Upload Patient Prescription"
      subtitle="Upload prescription image or PDF scan for pharmacist verification"
      icon={<Upload className="h-5 w-5" />}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="modal-rx-patient">Patient</Label>
            <select
              id="modal-rx-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-rx-date">Prescription Date</Label>
            <Input
              id="modal-rx-date"
              type="date"
              value={rxDate}
              onChange={(e) => setRxDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-rx-doctor">Doctor Name</Label>
            <Input
              id="modal-rx-doctor"
              value={doctorName}
              onChange={(e) => setDoctorName(e.target.value)}
              placeholder="e.g. Dr. Mahmudul Karim"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-rx-hospital">Hospital / Chamber</Label>
            <Input
              id="modal-rx-hospital"
              value={hospital}
              onChange={(e) => setHospital(e.target.value)}
              placeholder="e.g. Dhaka Medical Center"
            />
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="modal-rx-file">Prescription Image / PDF File *</Label>
          <label
            htmlFor="modal-rx-file"
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-purple-200 bg-purple-50/40 px-4 py-5 text-center text-xs transition hover:border-purple-400 hover:bg-purple-50/70 dark:border-purple-800/70 dark:bg-purple-950/20"
          >
            <Upload className="h-5 w-5 text-purple-600 dark:text-purple-400" />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {selectedFile ? selectedFile.name : 'Choose JPG, PNG, WEBP or PDF scan'}
            </span>
            <span className="text-[11px] text-slate-500">
              {selectedFile
                ? `${(selectedFile.size / 1024).toFixed(1)} KB selected`
                : 'Max 10 MB · Direct file upload'}
            </span>
            <input
              id="modal-rx-file"
              type="file"
              accept="image/*,.pdf"
              className="sr-only"
              onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || !selectedFile}>
            <Upload className="h-4 w-4" />
            {isSubmitting ? 'Uploading...' : 'Submit Prescription'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

interface ScheduleRefillModalProps {
  open: boolean;
  onClose: () => void;
  patients: Patient[];
  medicines: Medicine[];
  defaultPatientId?: string;
  isSubmitting: boolean;
  onSubmit: (payload: {
    patient: string;
    medicine: string;
    next_refill_date: string;
    channel: RefillReminder['channel'];
  }) => Promise<void>;
}

export function ScheduleRefillModal({
  open,
  onClose,
  patients,
  medicines,
  defaultPatientId,
  isSubmitting,
  onSubmit,
}: ScheduleRefillModalProps) {
  const [patientId, setPatientId] = useState(defaultPatientId || patients[0]?.id || '');
  const [medicineId, setMedicineId] = useState(medicines[0]?.id || '');
  const [refillDate, setRefillDate] = useState(() =>
    new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10)
  );
  const [channel, setChannel] = useState<RefillReminder['channel']>('WHATSAPP');

  useEffect(() => {
    if (!open) return;
    setPatientId(defaultPatientId || patients[0]?.id || '');
    setMedicineId((prev) => prev || medicines[0]?.id || '');
  }, [open, defaultPatientId, patients, medicines]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      patient: patientId || patients[0]?.id || '',
      medicine: medicineId || medicines[0]?.id || '',
      next_refill_date: refillDate,
      channel,
    });
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Schedule Chronic Refill Reminder"
      subtitle="Automate WhatsApp, SMS, Email, or Push reminder for returning patients"
      icon={<BellRing className="h-5 w-5" />}
      maxWidthClass="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-3.5 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="modal-refill-patient">Patient</Label>
            <select
              id="modal-refill-patient"
              value={patientId}
              onChange={(e) => setPatientId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.full_name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-refill-medicine">Medicine</Label>
            <select
              id="modal-refill-medicine"
              value={medicineId}
              onChange={(e) => setMedicineId(e.target.value)}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              {medicines.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.brand_name} {m.strength}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-refill-date">Next Refill Date</Label>
            <Input
              id="modal-refill-date"
              type="date"
              value={refillDate}
              onChange={(e) => setRefillDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="modal-refill-channel">Reminder Channel</Label>
            <select
              id="modal-refill-channel"
              value={channel}
              onChange={(e) => setChannel(e.target.value as RefillReminder['channel'])}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-sm focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            >
              <option value="WHATSAPP">WHATSAPP</option>
              <option value="SMS">SMS</option>
              <option value="EMAIL">EMAIL</option>
              <option value="PUSH">PUSH</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            <BellRing className="h-4 w-4" />
            {isSubmitting ? 'Scheduling...' : 'Save Reminder'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

interface CourseDoseLogsModalProps {
  course: MedicationCourse | null;
  onClose: () => void;
  onRefill?: (course: MedicationCourse) => Promise<void>;
}

export function CourseDoseLogsModal({
  course,
  onClose,
  onRefill,
}: CourseDoseLogsModalProps) {
  const [isRefilling, setIsRefilling] = useState(false);

  if (!course) {
    return (
      <ModalShell
        open={false}
        onClose={onClose}
        title=""
        subtitle=""
        icon={<HeartPulse className="h-5 w-5" />}
      >
        {null}
      </ModalShell>
    );
  }

  const fillPct =
    course.prescribed_days > 0
      ? Math.min(100, Math.round((course.dispensed_days / course.prescribed_days) * 100))
      : 0;
  const adherencePct = getAdherencePct(course);

  return (
    <ModalShell
      open={Boolean(course)}
      onClose={onClose}
      title={`${course.patient_name} — ${course.medicine_name}`}
      subtitle={`Dosage ${course.dosage_schedule}${course.meal_instruction ? ` · ${course.meal_instruction}` : ''} · Started ${formatDate(course.start_date)}`}
      icon={<HeartPulse className="h-5 w-5" />}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {/* Metrics Summary */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Dispensed
            </p>
            <p className="mt-0.5 font-display text-sm font-bold text-slate-900 tabular-nums dark:text-white">
              {course.dispensed_days} / {course.prescribed_days} days
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Remaining
            </p>
            <p className="mt-0.5 font-display text-sm font-bold text-purple-600 tabular-nums dark:text-purple-400">
              {course.remaining_days} days
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Adherence
            </p>
            <p className="mt-0.5 font-display text-sm font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
              {adherencePct !== null ? `${adherencePct}%` : 'No logs yet'}
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Next Alert
            </p>
            <p className="mt-0.5 font-display text-sm font-bold text-amber-600 tabular-nums dark:text-amber-400">
              Day {course.notify_on_day} · {formatDate(course.next_notification_date)}
            </p>
          </div>
        </div>

        {/* Supply Bar + Counters */}
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Supply Fill Progress ({fillPct}%)
            </span>
            <div className="flex items-center gap-2">
              <Badge variant="success">{course.taken_count} Taken</Badge>
              <Badge variant={course.missed_count > 0 ? 'danger' : 'outline'}>
                {course.missed_count} Missed
              </Badge>
              <Badge variant={course.status === 'COMPLETED' ? 'success' : 'info'}>
                {course.status}
              </Badge>
            </div>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className="h-full rounded-full bg-purple-600 dark:bg-purple-500"
              style={{ width: `${fillPct}%` }}
            />
          </div>
        </div>

        {/* Full Daily Dose Logs */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Daily Dose Logs ({course.dose_logs.length})
          </p>
          {course.dose_logs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-500 dark:border-slate-800">
              No daily dose entries logged by this patient yet.
            </div>
          ) : (
            <div className="grid gap-2 sm:grid-cols-2">
              {course.dose_logs.map((log) => (
                <div
                  key={log.id}
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs ${
                    log.status === 'TAKEN'
                      ? 'border-emerald-200 bg-emerald-50/70 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200'
                      : log.status === 'MISSED'
                        ? 'border-rose-200 bg-rose-50/70 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200'
                        : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    {log.status === 'TAKEN' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" />
                    )}
                    <span className="font-medium tabular-nums">
                      {formatDate(log.dose_date)} · {log.dose_slot}
                    </span>
                  </div>
                  <Badge
                    variant={
                      log.status === 'TAKEN'
                        ? 'success'
                        : log.status === 'MISSED'
                          ? 'danger'
                          : 'outline'
                    }
                    className="text-[10px]"
                  >
                    {log.status}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
          {course.remaining_days > 0 && onRefill && (
            <Button
              type="button"
              variant="outline"
              disabled={isRefilling}
              onClick={async () => {
                setIsRefilling(true);
                try {
                  await onRefill(course);
                } finally {
                  setIsRefilling(false);
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5 text-purple-600" />
              {isRefilling ? 'Refilling...' : `Refill +${Math.min(10, course.remaining_days)}d`}
            </Button>
          )}
          <Button type="button" onClick={onClose}>
            Done
          </Button>
        </div>
      </div>
    </ModalShell>
  );
}
