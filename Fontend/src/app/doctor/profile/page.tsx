'use client';

import {
  Award,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Save,
  Stethoscope,
  Video,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { AceternityObsidianBanner, AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { useAppSelector } from '@/store';
import {
  useGetUsersQuery,
  useUpdateMyDoctorProfileMutation,
} from '@/store/api/pharmacyApi';

const WEEK_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function getInitials(name: string): string {
  const parts = name
    .trim()
    .replace(/^dr\.?\s+/i, '')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'DR';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function formatHourRange(startHour: number, endHour: number): string {
  const fmt = (h: number) => {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hr = h % 12 === 0 ? 12 : h % 12;
    return `${hr}:00 ${suffix}`;
  };
  return `${fmt(startHour)} – ${fmt(endHour)}`;
}

export default function DoctorProfilePage() {
  const { activeTenantId } = useAppSelector((state) => state.workspace);
  const auth = useAppSelector((state) => state.auth);
  const { data: users = [], isLoading } = useGetUsersQuery(activeTenantId);
  const [updateProfile, { isLoading: isSaving }] = useUpdateMyDoctorProfileMutation();

  const authUserId = String(auth.user?.id || '');
  const doctorProfile =
    users.find((u) => u.id === authUserId && u.user_type === 'DOCTOR') ??
    users.find((u) => u.user_type === 'DOCTOR');

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [qualification, setQualification] = useState('');
  const [experienceYears, setExperienceYears] = useState(5);
  const [consultationFee, setConsultationFee] = useState('500.00');
  const [bio, setBio] = useState('');
  const [selectedDays, setSelectedDays] = useState<string[]>([
    'Sun',
    'Mon',
    'Tue',
    'Wed',
    'Thu',
  ]);
  const [startHour, setStartHour] = useState(10);
  const [endHour, setEndHour] = useState(20);

  useEffect(() => {
    if (!doctorProfile) return;
    setFullName(doctorProfile.full_name || '');
    setPhone(doctorProfile.phone || '');
    setSpecialty(doctorProfile.specialty || '');
    setQualification(doctorProfile.qualification || '');
    setExperienceYears(doctorProfile.experience_years ?? 5);
    setConsultationFee(doctorProfile.consultation_fee || '500.00');
    setBio(doctorProfile.bio || '');
    setSelectedDays(
      (doctorProfile.available_days || 'Sun,Mon,Tue,Wed,Thu')
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean)
    );
    setStartHour(doctorProfile.slot_start_hour ?? 10);
    setEndHour(doctorProfile.slot_end_hour ?? 20);
  }, [doctorProfile]);

  const toggleDay = (day: string) => {
    setSelectedDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day]
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedDays.length === 0) {
      toast.error('Select at least one available clinic day.');
      return;
    }
    if (startHour >= endHour) {
      toast.error('Closing hour must be later than opening hour.');
      return;
    }
    try {
      await updateProfile({
        full_name: fullName.trim(),
        phone: phone.trim(),
        specialty: specialty.trim(),
        qualification: qualification.trim(),
        experience_years: experienceYears,
        consultation_fee: consultationFee.trim() || '500.00',
        bio: bio.trim(),
        available_days: WEEK_DAYS.filter((d) => selectedDays.includes(d)).join(','),
        slot_start_hour: startHour,
        slot_end_hour: endHour,
      }).unwrap();
      toast.success('Clinical profile & availability updated for patient booking!');
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to update clinical profile.';
      toast.error(msg);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl bg-slate-200/70 dark:bg-slate-800/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60 dark:bg-slate-800/50" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <AceternityObsidianBanner tone="purple">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-purple-200 backdrop-blur-md">
              <Stethoscope className="h-3.5 w-3.5 text-purple-300" />
              Doctor Settings &amp; Slot Schedule
            </div>
            <h1 className="font-display text-2xl font-bold tracking-tight sm:text-3xl">
              My Clinical Profile &amp; Availability
            </h1>
            <p className="max-w-2xl text-sm text-slate-300">
              Customize your specialty, consultation fee, bio, and weekly clinic hours — updates appear immediately on the Patient Booking Calendar.
            </p>
          </div>
        </div>
      </AceternityObsidianBanner>

      <div className="grid items-start gap-6 lg:grid-cols-12">
        {/* Editable Clinical Profile Form */}
        <AceternitySpotlightCard className="lg:col-span-7">
          <CardHeader className="border-b border-slate-100 pb-4 dark:border-slate-800">
            <CardTitle className="text-base">Edit Credentials &amp; Clinic Hours</CardTitle>
            <CardDescription>
              Patients see these details before picking a 30-minute consultation slot
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-name">Full Name</Label>
                  <Input
                    id="doc-name"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-phone">Contact Phone</Label>
                  <Input
                    id="doc-phone"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-spec">Medical Specialty</Label>
                  <Input
                    id="doc-spec"
                    value={specialty}
                    onChange={(e) => setSpecialty(e.target.value)}
                    placeholder="e.g. Pulmonology & Internal Medicine"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-qual">Qualifications / Degrees</Label>
                  <Input
                    id="doc-qual"
                    value={qualification}
                    onChange={(e) => setQualification(e.target.value)}
                    placeholder="e.g. MBBS, FCPS (Medicine)"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-exp">Experience (Years)</Label>
                  <Input
                    id="doc-exp"
                    type="number"
                    min={0}
                    max={60}
                    value={experienceYears}
                    onChange={(e) => setExperienceYears(Number(e.target.value) || 0)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-fee">Consultation Fee (BDT)</Label>
                  <Input
                    id="doc-fee"
                    value={consultationFee}
                    onChange={(e) => setConsultationFee(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-bio">Clinical Bio &amp; Focus Areas</Label>
                <textarea
                  id="doc-bio"
                  rows={3}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Describe your specialties, consultation focus, and patient care approach..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="space-y-2">
                <Label>Available Clinic Days</Label>
                <div className="flex flex-wrap gap-2">
                  {WEEK_DAYS.map((day) => {
                    const active = selectedDays.includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        className={`cursor-pointer rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'border-purple-600 bg-purple-600 text-white shadow-xs'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="doc-start">Daily Slots Start Hour</Label>
                  <select
                    id="doc-start"
                    value={startHour}
                    onChange={(e) => setStartHour(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {Array.from({ length: 16 }, (_, i) => i + 6).map((hr) => (
                      <option key={hr} value={hr}>
                        {hr % 12 === 0 ? 12 : hr % 12}:00 {hr >= 12 ? 'PM' : 'AM'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="doc-end">Daily Slots End Hour</Label>
                  <select
                    id="doc-end"
                    value={endHour}
                    onChange={(e) => setEndHour(Number(e.target.value))}
                    className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs dark:border-slate-700 dark:bg-slate-950"
                  >
                    {Array.from({ length: 16 }, (_, i) => i + 8).map((hr) => (
                      <option key={hr} value={hr}>
                        {hr % 12 === 0 ? 12 : hr % 12}:00 {hr >= 12 ? 'PM' : 'AM'}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button
                  type="submit"
                  disabled={isSaving}
                  className="bg-purple-600 text-white hover:bg-purple-500"
                >
                  <Save className="h-4 w-4" />
                  {isSaving ? 'Saving Profile...' : 'Save Clinical Profile'}
                </Button>
              </div>
            </form>
          </CardContent>
        </AceternitySpotlightCard>

        {/* Live Patient-Facing Card Preview */}
        <div className="space-y-4 lg:col-span-5">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            Live Patient Portal Card Preview
          </p>
          <AceternitySpotlightCard>
            <CardHeader className="pb-3">
              <div className="flex items-start gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 font-display text-sm font-bold text-white">
                  {getInitials(fullName || 'DR')}
                </div>
                <div className="min-w-0">
                  <CardTitle className="text-base">{fullName || 'Doctor Name'}</CardTitle>
                  <div className="mt-1">
                    <Badge variant="info">{specialty || 'General Physician'}</Badge>
                  </div>
                  {qualification && (
                    <CardDescription className="mt-1 text-xs">{qualification}</CardDescription>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                {bio || 'Your clinical biography appears here for patients browsing specialists.'}
              </p>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <div>
                  <p className="flex items-center gap-1 text-[10px] uppercase text-slate-400">
                    <Award className="h-3 w-3 text-purple-500" /> Exp
                  </p>
                  <p className="mt-0.5 font-semibold">{experienceYears} yrs</p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[10px] uppercase text-slate-400">
                    <Building2 className="h-3 w-3 text-indigo-500" /> Branch
                  </p>
                  <p className="mt-0.5 truncate font-semibold">
                    {doctorProfile?.branch_name || 'Main'}
                  </p>
                </div>
                <div>
                  <p className="flex items-center gap-1 text-[10px] uppercase text-slate-400">
                    <Video className="h-3 w-3 text-emerald-500" /> Fee
                  </p>
                  <p className="mt-0.5 font-mono font-bold text-purple-600 dark:text-purple-400">
                    {formatCurrency(consultationFee || '500.00')}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-purple-500" />
                  {WEEK_DAYS.filter((d) => selectedDays.includes(d)).join(',') || '—'}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-emerald-500" />
                  {formatHourRange(startHour, endHour)}
                </span>
              </div>
            </CardContent>
          </AceternitySpotlightCard>
        </div>
      </div>
    </div>
  );
}
