'use client';

import {
  AlertCircle,
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarCheck2,
  CheckCircle2,
  FileText,
  HeartPulse,
  Info,
  MapPin,
  Pencil,
  Phone,
  Pill,
  Save,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Stethoscope,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import {
  findPrescriptionForAppointment,
  PatientPrescriptionModal,
} from '@/components/patient/PatientPrescriptionModal';
import { AceternityObsidianBanner, AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { classifyNotification, getNotificationTargetHref } from '@/lib/notifications';
import { formatDate } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetPatientPortalOverviewQuery,
  usePatientMarkNotificationReadMutation,
  usePatientUpdateProfileMutation,
} from '@/store/api/pharmacyApi';
import type { BloodGroup, EPrescription, Gender, TelemedicineAppointment } from '@/types/schema';

const BLOOD_GROUPS: BloodGroup[] = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const ALLERGY_QUICK_CHIPS = ['Penicillin', 'Sulfa', 'Aspirin', 'NSAIDs', 'None'];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function calculateAge(dob: string | null | undefined): string {
  if (!dob) return '—';
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return '—';
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const monthDiff = today.getMonth() - parsed.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < parsed.getDate())) {
    age -= 1;
  }
  return age >= 0 ? `${age} yrs` : '—';
}

function formatGenderDisplay(g?: Gender | null): string {
  if (g === 'MALE') return 'Male';
  if (g === 'FEMALE') return 'Female';
  if (g === 'OTHER') return 'Other';
  return 'Not specified';
}

export default function PatientPortalProfilePage() {
  const auth = useAppSelector((state) => state.auth);
  const { data: overview, isLoading } = useGetPatientPortalOverviewQuery(undefined, {
    skip: !auth.verified || !auth.isAuthenticated || auth.actorType !== 'PATIENT',
  });
  const [markNotificationRead, { isLoading: isMarkingRead }] =
    usePatientMarkNotificationReadMutation();
  const [updateProfile, { isLoading: isSavingProfile }] = usePatientUpdateProfileMutation();

  const [isEditing, setIsEditing] = useState(false);
  const [formFullName, setFormFullName] = useState('');
  const [formGender, setFormGender] = useState<Gender>('');
  const [formDob, setFormDob] = useState('');
  const [formBloodGroup, setFormBloodGroup] = useState<BloodGroup>('');
  const [formAddress, setFormAddress] = useState('');
  const [formAllergies, setFormAllergies] = useState('');
  const [formConditions, setFormConditions] = useState('');
  const [formMedications, setFormMedications] = useState('');
  const [formEmergencyNotes, setFormEmergencyNotes] = useState('');

  const [notifFilter, setNotifFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [modalState, setModalState] = useState<{
    prescription: EPrescription | null;
    appointment: TelemedicineAppointment | null;
  } | null>(null);

  if (isLoading || !overview) {
    return (
      <div className="space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50"
            />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  const profile = overview.profiles[0] ?? null;
  const courses = overview.courses ?? [];
  const ePrescriptions = overview.e_prescriptions ?? [];
  const appointments = overview.appointments ?? [];
  const salesOrders = overview.sales_orders ?? [];
  const doctors = overview.doctors ?? [];
  const notifications = overview.notifications ?? [];

  const unreadNotifs = notifications.filter((n) => !n.is_read);
  const unreadCount = unreadNotifs.length;
  const displayedNotifications = notifFilter === 'UNREAD' ? unreadNotifs : notifications;

  const activeCourses = courses.filter((c) => c.status === 'ACTIVE');
  const upcomingApptsCount = appointments.filter(
    (a) =>
      a.booking_status === 'PENDING' ||
      a.booking_status === 'SCHEDULED' ||
      a.booking_status === 'CONFIRMED' ||
      a.booking_status === 'IN_PROGRESS'
  ).length;
  const totalTaken = courses.reduce((s, c) => s + c.taken_count, 0);
  const totalMissed = courses.reduce((s, c) => s + c.missed_count, 0);
  const adherenceRate =
    totalTaken + totalMissed > 0
      ? `${Math.round((totalTaken / (totalTaken + totalMissed)) * 100)}%`
      : 'No logs yet';

  const fullName = profile?.full_name ?? overview.account.email ?? overview.account.phone;

  const openEditMode = () => {
    setFormFullName(profile?.full_name ?? '');
    setFormGender(profile?.gender ?? '');
    setFormDob(profile?.date_of_birth ?? '');
    setFormBloodGroup(profile?.blood_group ?? '');
    setFormAddress(profile?.address ?? '');
    setFormAllergies(profile?.medical_profile?.drug_allergies ?? '');
    setFormConditions(profile?.medical_profile?.chronic_conditions ?? '');
    setFormMedications(profile?.medical_profile?.current_medications ?? '');
    setFormEmergencyNotes(profile?.medical_profile?.emergency_notes ?? '');
    setIsEditing(true);
  };

  const handleToggleAllergyChip = (chip: string) => {
    if (chip === 'None') {
      setFormAllergies('None');
      return;
    }
    const existing = formAllergies
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && s.toLowerCase() !== 'none');
    if (existing.some((s) => s.toLowerCase() === chip.toLowerCase())) {
      const next = existing.filter((s) => s.toLowerCase() !== chip.toLowerCase());
      setFormAllergies(next.join(', '));
    } else {
      setFormAllergies([...existing, chip].join(', '));
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formFullName.trim()) {
      toast.error('Full name is required.');
      return;
    }
    try {
      await updateProfile({
        patient: profile?.id,
        full_name: formFullName.trim(),
        gender: formGender,
        date_of_birth: formDob.trim() ? formDob.trim() : null,
        blood_group: formBloodGroup,
        address: formAddress.trim(),
        drug_allergies: formAllergies.trim(),
        chronic_conditions: formConditions.trim(),
        current_medications: formMedications.trim(),
        emergency_notes: formEmergencyNotes.trim(),
      }).unwrap();
      toast.success('Health & medical safety profile updated.');
      setIsEditing(false);
    } catch {
      toast.error('Please sign in as a Patient account to update your health profile.');
    }
  };

  const handleMarkAllRead = async () => {
    if (unreadNotifs.length === 0) return;
    try {
      await Promise.all(unreadNotifs.map((n) => markNotificationRead(n.id).unwrap()));
      toast.success('All notifications marked as read.');
    } catch {
      toast.error('Could not mark all notifications as read.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Obsidian Health Profile Banner */}
      <AceternityObsidianBanner tone="rose">
        <div className="flex flex-col justify-between gap-5 xl:flex-row xl:items-center">
          <div className="flex items-start gap-4">
            <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10 font-display text-lg font-bold text-white backdrop-blur-md">
              {getInitials(fullName)}
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium backdrop-blur-md">
                  <HeartPulse className="h-3.5 w-3.5 text-rose-300" />
                  Personal Health Profile
                </span>
                {overview.account.is_verified && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/30 bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-100">
                    <ShieldCheck className="h-3 w-3" />
                    Verified Account
                  </span>
                )}
                {profile?.blood_group && (
                  <span className="inline-flex items-center rounded-full border border-rose-300/30 bg-rose-500/20 px-2.5 py-0.5 text-xs font-semibold text-rose-100">
                    Blood: {profile.blood_group}
                  </span>
                )}
              </div>
              <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
                {fullName}
              </h1>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1 font-mono">
                  <Phone className="h-3.5 w-3.5 text-rose-300" />
                  {overview.account.phone}
                </span>
                <span>
                  Age: {calculateAge(profile?.date_of_birth)}
                  {profile?.date_of_birth ? ` (${formatDate(profile.date_of_birth)})` : ''}
                </span>
                {profile?.address && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-rose-300" />
                    {profile.address}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3 xl:items-end">
            <div className="grid grid-cols-2 gap-3 rounded-2xl border border-white/15 bg-white/[0.07] px-4 py-3 text-xs tabular-nums backdrop-blur-xl sm:grid-cols-4">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Active Meds
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-emerald-300">
                  {activeCourses.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  E-Prescriptions
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-purple-300">
                  {ePrescriptions.length}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Upcoming Visits
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-indigo-300">
                  {upcomingApptsCount}
                </p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-300/80">
                  Unread Alerts
                </p>
                <p className="font-display mt-0.5 text-sm font-bold text-amber-300">
                  {unreadCount}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              {!auth.isAuthenticated && (
                <Link href="/login">
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-white/20 bg-white/10 text-white hover:bg-white/20"
                  >
                    Sign In as Patient
                  </Button>
                </Link>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => (isEditing ? setIsEditing(false) : openEditMode())}
                className="border-white/20 bg-white/10 text-white backdrop-blur-md hover:bg-white/20"
              >
                {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                {isEditing ? 'Cancel Edit' : 'Edit Profile'}
              </Button>
              <Link href="/patient-portal/doctors">
                <Button size="sm" className="bg-white font-semibold text-slate-950 hover:bg-slate-100">
                  <Stethoscope className="h-4 w-4" />
                  Book Doctor
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </AceternityObsidianBanner>

      {/* 4 Clickable Patient Health KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/patient-portal/courses" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(16, 185, 129, 0.085)"
            className="h-full border-t-2 border-t-emerald-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Dose Adherence
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">{adherenceRate}</p>
                <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-400">
                  {activeCourses.length} active course(s)
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                <CalendarCheck2 className="h-5 w-5" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link
          href="/patient-portal/prescriptions"
          className="block transition-transform hover:-translate-y-0.5"
        >
          <AceternitySpotlightCard className="h-full border-t-2 border-t-purple-500">
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  My Prescriptions
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {ePrescriptions.length}
                </p>
                <p className="mt-1 text-xs text-purple-600 dark:text-purple-400">
                  {overview.prescriptions.length} paper upload(s)
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-400">
                <FileText className="h-5 w-5" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/patient-portal/doctors" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(99, 102, 241, 0.085)"
            className="h-full border-t-2 border-t-indigo-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Consultations
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {appointments.length}
                </p>
                <p className="mt-1 text-xs text-indigo-600 dark:text-indigo-400">
                  {upcomingApptsCount} upcoming · {doctors.length} docs
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                <Stethoscope className="h-5 w-5" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>

        <Link href="/patient-portal/orders" className="block transition-transform hover:-translate-y-0.5">
          <AceternitySpotlightCard
            spotlightColor="rgba(245, 158, 11, 0.085)"
            className="h-full border-t-2 border-t-amber-500"
          >
            <CardContent className="flex items-center justify-between pt-5">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Medicine Orders
                </p>
                <p className="font-display mt-1 text-2xl font-bold tabular-nums">
                  {salesOrders.length}
                </p>
                <p className="mt-1 text-xs text-amber-600 dark:text-amber-400">
                  {(overview.available_batches ?? []).length} items in stock
                </p>
              </div>
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400">
                <ShoppingBag className="h-5 w-5" />
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </Link>
      </div>

      {/* Main 2-Column Content */}
      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Left Column: Interactive Personal & Medical Safety Profile + Meds/E-Rx Snapshot */}
        <div className="space-y-6 lg:col-span-7">
          <AceternitySpotlightCard>
            <CardHeader className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <HeartPulse className="h-4 w-4 text-rose-500" />
                  Personal &amp; Medical Safety Profile
                </CardTitle>
                <CardDescription>
                  Shared automatically with your prescribing doctor and pharmacist for allergy &amp; interaction checks
                </CardDescription>
              </div>
              {!isEditing && (
                <Button type="button" size="sm" variant="outline" onClick={openEditMode}>
                  <Pencil className="h-3.5 w-3.5 text-rose-500" />
                  Edit Health Profile
                </Button>
              )}
            </CardHeader>

            <CardContent className="pt-4 text-xs">
              {isEditing ? (
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="pt-full-name">Full Name *</Label>
                      <Input
                        id="pt-full-name"
                        value={formFullName}
                        onChange={(e) => setFormFullName(e.target.value)}
                        placeholder="e.g. Sadia Rahman"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pt-gender">Gender</Label>
                      <select
                        id="pt-gender"
                        value={formGender}
                        onChange={(e) => setFormGender(e.target.value as Gender)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Unspecified</option>
                        <option value="FEMALE">Female</option>
                        <option value="MALE">Male</option>
                        <option value="OTHER">Other</option>
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pt-dob">Date of Birth</Label>
                      <Input
                        id="pt-dob"
                        type="date"
                        value={formDob}
                        onChange={(e) => setFormDob(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pt-blood">Blood Group</Label>
                      <select
                        id="pt-blood"
                        value={formBloodGroup}
                        onChange={(e) => setFormBloodGroup(e.target.value as BloodGroup)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                      >
                        <option value="">Unknown</option>
                        {BLOOD_GROUPS.map((bg) => (
                          <option key={bg} value={bg}>
                            {bg}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pt-address">Delivery / Home Address</Label>
                      <Input
                        id="pt-address"
                        value={formAddress}
                        onChange={(e) => setFormAddress(e.target.value)}
                        placeholder="House, Road, Area, City"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/20">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="pt-allergies"
                        className="flex items-center gap-1.5 text-rose-800 dark:text-rose-200"
                      >
                        <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
                        Drug Allergies (Auto-checked on Doctor E-Rx Pad)
                      </Label>
                      <Input
                        id="pt-allergies"
                        value={formAllergies}
                        onChange={(e) => setFormAllergies(e.target.value)}
                        placeholder="e.g. Penicillin, Sulfa or None"
                      />
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ALLERGY_QUICK_CHIPS.map((chip) => {
                          const active = formAllergies
                            .toLowerCase()
                            .split(',')
                            .map((s) => s.trim())
                            .includes(chip.toLowerCase());
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => handleToggleAllergyChip(chip)}
                              className={`cursor-pointer rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-rose-500 bg-rose-600 text-white'
                                  : 'border-rose-200 bg-white text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300'
                              }`}
                            >
                              + {chip}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="pt-conditions">Chronic Conditions</Label>
                        <Input
                          id="pt-conditions"
                          value={formConditions}
                          onChange={(e) => setFormConditions(e.target.value)}
                          placeholder="e.g. Hypertension, Diabetes"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="pt-meds">Current Medications</Label>
                        <Input
                          id="pt-meds"
                          value={formMedications}
                          onChange={(e) => setFormMedications(e.target.value)}
                          placeholder="e.g. Metformin 500mg"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="pt-emergency">Emergency Notes</Label>
                      <textarea
                        id="pt-emergency"
                        rows={2}
                        value={formEmergencyNotes}
                        onChange={(e) => setFormEmergencyNotes(e.target.value)}
                        placeholder="Emergency contact person or critical clinical notes..."
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setIsEditing(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isSavingProfile}
                      className="bg-rose-600 text-white hover:bg-rose-500"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {isSavingProfile ? 'Saving...' : 'Save Changes'}
                    </Button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Personal Details Grid */}
                  <div className="grid gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Gender
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {formatGenderDisplay(profile?.gender)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Blood Group
                      </p>
                      <p className="mt-0.5 font-semibold text-rose-600 dark:text-rose-400">
                        {profile?.blood_group || 'Not set'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Age / DOB
                      </p>
                      <p className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                        {calculateAge(profile?.date_of_birth)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                        Address
                      </p>
                      <p className="mt-0.5 truncate font-semibold text-slate-900 dark:text-slate-100">
                        {profile?.address || 'Not set'}
                      </p>
                    </div>
                  </div>

                  {/* Drug Allergies Highlight */}
                  <div className="rounded-xl border border-rose-200 bg-rose-50/90 p-3.5 dark:border-rose-900/70 dark:bg-rose-950/40">
                    <div className="flex items-center justify-between gap-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300">
                        <ShieldAlert className="h-3.5 w-3.5" />
                        Drug Allergies
                      </p>
                      <span className="text-[10px] font-medium text-rose-700/80 dark:text-rose-300/80">
                        Protected in Doctor E-Rx Pad
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-semibold text-rose-950 dark:text-rose-100">
                      {profile?.medical_profile?.drug_allergies || 'None reported'}
                    </p>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Chronic Conditions
                      </p>
                      <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {profile?.medical_profile?.chronic_conditions || '—'}
                      </p>
                    </div>
                    <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Current Medications
                      </p>
                      <p className="mt-1 text-sm text-slate-900 dark:text-slate-100">
                        {profile?.medical_profile?.current_medications || '—'}
                      </p>
                    </div>
                  </div>

                  <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                    <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <AlertCircle className="h-3.5 w-3.5 text-purple-500" />
                      Emergency Notes
                    </p>
                    <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">
                      {profile?.medical_profile?.emergency_notes ||
                        'No special emergency notes recorded.'}
                    </p>
                  </div>
                </div>
              )}
            </CardContent>
          </AceternitySpotlightCard>

          {/* Active Medications & Latest E-Rx Snapshot */}
          <AceternitySpotlightCard>
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Pill className="h-4 w-4 text-emerald-600" />
                  Active Medications &amp; Latest E-Rx
                </CardTitle>
                <CardDescription>
                  Quick view of ongoing courses and your newest doctor prescription
                </CardDescription>
              </div>
              <Link href="/patient-portal/prescriptions">
                <Button size="sm" variant="outline">
                  All Prescriptions <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {activeCourses.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Ongoing Medication Courses
                  </p>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {activeCourses.slice(0, 2).map((course) => (
                      <div
                        key={course.id}
                        className="rounded-xl border border-emerald-200/70 bg-emerald-50/50 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white">
                          {course.medicine_name}
                        </p>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                          <span className="font-mono font-semibold">{course.dosage_schedule}</span> ·{' '}
                          <strong>{course.remaining_days}d left</strong>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {ePrescriptions[0] ? (
                <div className="flex flex-col justify-between gap-3 rounded-xl border border-purple-200/80 bg-purple-50/50 p-3.5 sm:flex-row sm:items-center dark:border-purple-900/60 dark:bg-purple-950/25">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        {ePrescriptions[0].diagnosis}
                      </span>
                      <Badge
                        variant={
                          ePrescriptions[0].fulfillment_status === 'FULFILLED'
                            ? 'success'
                            : 'warning'
                        }
                      >
                        {ePrescriptions[0].fulfillment_status === 'FULFILLED'
                          ? 'Ordered'
                          : 'Ready to Order'}
                      </Badge>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">
                      {ePrescriptions[0].doctor_name} · {ePrescriptions[0].items.length} medicine(s) ·{' '}
                      {formatDate(ePrescriptions[0].issued_at)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      setModalState({
                        prescription: ePrescriptions[0],
                        appointment: null,
                      })
                    }
                    className="shrink-0 bg-indigo-600 text-white hover:bg-indigo-500"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    View Prescription
                  </Button>
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                  No digital E-Prescriptions issued yet.
                </p>
              )}
            </CardContent>
          </AceternitySpotlightCard>
        </div>

        {/* Right Column: Recent Health Alerts + How Patient Portal Works */}
        <div className="space-y-6 lg:col-span-5">
          <AceternitySpotlightCard>
            <CardHeader className="flex flex-col gap-2.5 border-b border-slate-100 pb-4 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BellRing className="h-4 w-4 text-amber-500" />
                    Recent Health Alerts
                  </CardTitle>
                  <CardDescription>
                    Confirmations, E-Rx updates, and dose reminders
                  </CardDescription>
                </div>
                <Link
                  href="/notifications"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-purple-600 hover:underline dark:text-purple-400"
                >
                  Show All Notifications <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-xl bg-slate-100 p-0.5 text-xs dark:bg-slate-800">
                  <button
                    type="button"
                    onClick={() => setNotifFilter('ALL')}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold transition ${
                      notifFilter === 'ALL'
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All ({notifications.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNotifFilter('UNREAD')}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 font-semibold transition ${
                      notifFilter === 'UNREAD'
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    Unread ({unreadCount})
                  </button>
                </div>
                {unreadCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={isMarkingRead}
                    onClick={handleMarkAllRead}
                  >
                    Mark All Read
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="space-y-3 pt-4 text-xs">
              {displayedNotifications.length === 0 ? (
                <p className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-slate-500 dark:border-slate-800">
                  {notifFilter === 'UNREAD'
                    ? "You're all caught up! No unread alerts."
                    : 'No notifications right now.'}
                </p>
              ) : (
                displayedNotifications.slice(0, 5).map((notif) => {
                  const cls = classifyNotification(notif);
                  const targetHref = getNotificationTargetHref(notif, 'PATIENT');
                  const SeverityIcon =
                    cls.severity === 'CONFIRMED'
                      ? CheckCircle2
                      : cls.severity === 'WARNING'
                        ? AlertTriangle
                        : cls.severity === 'DANGER'
                          ? AlertOctagon
                          : Info;
                  const confirmedAppt =
                    notif.notification_type === 'APPOINTMENT_CONFIRMED'
                      ? appointments.find(
                          (a) =>
                            a.booking_status === 'CONFIRMED' ||
                            a.booking_status === 'IN_PROGRESS'
                        ) ?? null
                      : null;
                  return (
                    <div
                      key={notif.id}
                      className={`space-y-2 rounded-xl border p-3.5 ${
                        notif.is_read
                          ? 'border-slate-100 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40'
                          : 'border-amber-300 bg-amber-50/70 dark:border-amber-900/70 dark:bg-amber-950/30'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <SeverityIcon className="h-3.5 w-3.5 text-slate-600 dark:text-slate-300" />
                          <Badge variant={cls.badgeVariant}>{cls.label}</Badge>
                          {!notif.is_read && <Badge variant="warning">New</Badge>}
                        </div>
                        <span className="text-[11px] text-slate-400">
                          {formatDate(notif.created_at)}
                        </span>
                      </div>
                      <p className="font-bold text-slate-900 dark:text-white">{notif.title}</p>
                      <p className="leading-relaxed text-slate-700 dark:text-slate-300">
                        {notif.message}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        {notif.notification_type === 'ERX_ISSUED' && ePrescriptions[0] && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              setModalState({
                                prescription: ePrescriptions[0],
                                appointment: null,
                              })
                            }
                            className="bg-purple-600 text-white hover:bg-purple-500"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            View Prescription
                          </Button>
                        )}
                        {confirmedAppt && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() =>
                              setModalState({
                                prescription: findPrescriptionForAppointment(
                                  confirmedAppt,
                                  ePrescriptions
                                ),
                                appointment: confirmedAppt,
                              })
                            }
                            className="bg-indigo-600 text-white hover:bg-indigo-500"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            View Prescription
                          </Button>
                        )}
                        <Link href={targetHref}>
                          <Button size="sm" variant="outline">
                            Open <ArrowRight className="h-3 w-3" />
                          </Button>
                        </Link>
                        {!notif.is_read && (
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={isMarkingRead}
                            onClick={async () => {
                              await markNotificationRead(notif.id).unwrap();
                              toast.success('Notification marked as read.');
                            }}
                          >
                            Mark Read
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </AceternitySpotlightCard>

          {/* How Your Patient Portal Works Guide */}
          <AceternitySpotlightCard>
            <CardHeader className="border-b border-slate-100 pb-3.5 dark:border-slate-800">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                How Your Patient Portal Works
              </CardTitle>
              <CardDescription>
                Connected end-to-end between you, your doctor, and your pharmacy
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs">
              {[
                {
                  step: '1',
                  title: 'Keep Your Safety Profile Updated',
                  desc: 'Allergies, chronic conditions, and current meds sync automatically to warn doctors before prescribing.',
                  href: '#top',
                },
                {
                  step: '2',
                  title: 'Book & Join Telemedicine Visits',
                  desc: 'Pick a specialist, reserve a free 30-min slot, chat live, and join your confirmed Google Meet link.',
                  href: '/patient-portal/doctors',
                },
                {
                  step: '3',
                  title: 'View, Print & Order E-Prescriptions',
                  desc: 'Signed doctor E-Rx sheets appear instantly so you can print or send in-stock meds straight to pharmacy.',
                  href: '/patient-portal/prescriptions',
                },
                {
                  step: '4',
                  title: 'Track Daily Doses & Refills',
                  desc: 'Log Morning/Afternoon/Evening/Night doses and receive automatic refill & dose reminders.',
                  href: '/patient-portal/courses',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  className="flex items-start gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-600 font-mono text-[11px] font-bold text-white">
                    {item.step}
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-semibold text-slate-900 dark:text-white">{item.title}</p>
                    <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                      {item.desc}
                    </p>
                  </div>
                </div>
              ))}
            </CardContent>
          </AceternitySpotlightCard>
        </div>
      </div>

      <PatientPrescriptionModal
        isOpen={Boolean(modalState)}
        onClose={() => setModalState(null)}
        prescription={modalState?.prescription ?? null}
        appointment={modalState?.appointment ?? null}
        patient={profile}
        doctor={
          doctors.find(
            (d) =>
              d.id ===
              (modalState?.prescription?.doctor_user || modalState?.appointment?.doctor_user)
          ) ?? null
        }
      />
    </div>
  );
}
