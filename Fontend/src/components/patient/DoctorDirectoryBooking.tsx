'use client';

import {
  Award,
  Building2,
  Calendar,
  CalendarCheck2,
  CheckCircle2,
  Clock,
  MessageSquare,
  Search,
  Stethoscope,
  Video,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { AceternitySpotlightCard } from '@/components/ui/aceternity';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatCurrency } from '@/lib/utils';
import { StoreGatewaySelector } from '@/components/payments/StoreGatewaySelector';
import {
  useGetDoctorAvailabilityQuery,
  usePatientBookAppointmentMutation,
  type PatientPortalOverview,
} from '@/store/api/pharmacyApi';
import type { PublicPaymentGateway, TelemedicineAppointment } from '@/types/schema';

type DoctorItem = PatientPortalOverview['doctors'][number];

function getInitials(name: string): string {
  const parts = name.trim().replace(/^dr\.?\s+/i, '').split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'DR';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

function getNext14Days(): { iso: string; dayShort: string; dayNum: string; monthShort: string }[] {
  const list: { iso: string; dayShort: string; dayNum: string; monthShort: string }[] = [];
  const base = new Date();
  for (let i = 0; i < 14; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    list.push({
      iso: `${yyyy}-${mm}-${dd}`,
      dayShort: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dayNum: dd,
      monthShort: d.toLocaleDateString('en-US', { month: 'short' }),
    });
  }
  return list;
}

function formatHourRange(startHour?: number, endHour?: number): string {
  const s = startHour ?? 10;
  const e = endHour ?? 20;
  const fmt = (h: number) => {
    const suffix = h >= 12 ? 'PM' : 'AM';
    const hr = h % 12 === 0 ? 12 : h % 12;
    return `${hr}:00 ${suffix}`;
  };
  return `${fmt(s)} – ${fmt(e)}`;
}

export function DoctorDirectoryBooking({
  doctors,
  patientId,
  storeGateways = [],
  onBooked,
}: {
  doctors: DoctorItem[];
  patientId?: string;
  storeGateways?: PublicPaymentGateway[];
  onBooked?: () => void;
}) {
  const [selectedGateway, setSelectedGateway] = useState<string>('');
  const resolvedGateway =
    selectedGateway &&
    (selectedGateway === 'pay_later' || storeGateways.some((g) => g.provider === selectedGateway))
      ? selectedGateway
      : storeGateways[0]?.provider || 'pay_later';
  const [searchQuery, setSearchQuery] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState<string>('ALL');
  const [activeDoctor, setActiveDoctor] = useState<DoctorItem | null>(null);
  const [modalStep, setModalStep] = useState<'details' | 'book'>('details');

  const days = useMemo(() => getNext14Days(), []);
  const [selectedDate, setSelectedDate] = useState<string>(() => days[1]?.iso ?? days[0].iso);
  const [selectedSlotIso, setSelectedSlotIso] = useState<string>('');
  const [selectedSlotLabel, setSelectedSlotLabel] = useState<string>('');
  const [mode, setMode] = useState<TelemedicineAppointment['consultation_mode']>('VIDEO');
  const [patientNote, setPatientNote] = useState('');

  const [bookAppointment, { isLoading: isBooking }] = usePatientBookAppointmentMutation();

  const { data: availability, isFetching: loadingSlots } = useGetDoctorAvailabilityQuery(
    { doctorId: activeDoctor?.id ?? '', date: selectedDate },
    { skip: !activeDoctor || modalStep !== 'book' }
  );

  useEffect(() => {
    if (!activeDoctor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActiveDoctor(null);
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activeDoctor]);

  const specialties = useMemo(() => {
    const set = new Set<string>();
    doctors.forEach((d) => {
      if (d.specialty?.trim()) set.add(d.specialty.trim());
    });
    return Array.from(set);
  }, [doctors]);

  const filteredDoctors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return doctors.filter((d) => {
      if (specialtyFilter !== 'ALL' && (d.specialty || '') !== specialtyFilter) return false;
      if (!q) return true;
      return (
        d.full_name.toLowerCase().includes(q) ||
        (d.specialty || '').toLowerCase().includes(q) ||
        (d.qualification || '').toLowerCase().includes(q)
      );
    });
  }, [doctors, searchQuery, specialtyFilter]);

  const handleOpenDoctor = (doc: DoctorItem, step: 'details' | 'book' = 'details') => {
    setActiveDoctor(doc);
    setModalStep(step);
    setSelectedSlotIso('');
    setSelectedSlotLabel('');
    setPatientNote('');
    // Pick first available day from 14-day window starting tomorrow
    const allowed = (doc.available_days || 'Sun,Mon,Tue,Wed,Thu')
      .split(',')
      .map((s) => s.trim().toLowerCase().slice(0, 3));
    const firstMatch =
      days.slice(1).find((d) => allowed.includes(d.dayShort.toLowerCase().slice(0, 3))) ?? days[1];
    if (firstMatch) setSelectedDate(firstMatch.iso);
  };

  const handleConfirmBooking = async () => {
    if (!activeDoctor || !patientId) {
      toast.error('Please sign in with a patient account to book an appointment.');
      return;
    }
    if (!selectedSlotIso) {
      toast.error('Please select an available free time slot from the calendar.');
      return;
    }
    try {
      await bookAppointment({
        patient: patientId,
        doctor_user: activeDoctor.id,
        scheduled_at: selectedSlotIso,
        duration_minutes: 20,
        consultation_mode: mode,
        patient_note: patientNote.trim(),
        consultation_fee: activeDoctor.consultation_fee || '500.00',
        ...(resolvedGateway !== 'pay_later' ? { payment_gateway: resolvedGateway } : {}),
      }).unwrap();
      toast.success(
        `Appointment requested with ${activeDoctor.full_name} (${selectedSlotLabel}). Status: PENDING confirmation.`
      );
      setActiveDoctor(null);
      onBooked?.();
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Could not book slot. Try another free time slot.';
      toast.error(msg);
    }
  };

  return (
    <div id="book" className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="font-display flex items-center gap-2 text-lg font-bold text-slate-900 dark:text-white">
            <Stethoscope className="h-5 w-5 text-purple-600 dark:text-purple-400" />
            Specialist Doctors Directory
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Click any doctor to inspect qualifications, check free calendar slots, and book a video consultation.
          </p>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search doctor or specialty..."
            className="h-9 pl-9 text-xs focus-visible:border-purple-500"
          />
        </div>
      </div>

      {/* Specialty Filter Pills */}
      {specialties.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSpecialtyFilter('ALL')}
            className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
              specialtyFilter === 'ALL'
                ? 'bg-purple-600 text-white shadow-xs'
                : 'border border-slate-200 bg-white text-slate-600 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
            }`}
          >
            All Specialties ({doctors.length})
          </button>
          {specialties.map((spec) => (
            <button
              key={spec}
              type="button"
              onClick={() => setSpecialtyFilter(spec)}
              className={`cursor-pointer rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                specialtyFilter === spec
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'border border-slate-200 bg-white text-slate-600 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              {spec}
            </button>
          ))}
        </div>
      )}

      {/* Doctors Grid */}
      {filteredDoctors.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/40">
          No specialist doctors match your filter.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredDoctors.map((doc) => (
            <AceternitySpotlightCard key={doc.id} className="flex flex-col justify-between">
              <CardHeader className="pb-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 font-display text-sm font-bold text-white shadow-xs">
                    {getInitials(doc.full_name)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <CardTitle className="truncate text-base">{doc.full_name}</CardTitle>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant="info" className="text-[11px]">
                        {doc.specialty || 'General Physician'}
                      </Badge>
                    </div>
                    {doc.qualification && (
                      <CardDescription className="mt-1 truncate text-xs">
                        {doc.qualification}
                      </CardDescription>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 pt-0 text-xs">
                {doc.bio && (
                  <p className="line-clamp-2 leading-relaxed text-slate-600 dark:text-slate-300">
                    {doc.bio}
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Experience
                    </p>
                    <p className="mt-0.5 font-semibold text-slate-800 dark:text-slate-100">
                      {doc.experience_years ? `${doc.experience_years}+ yrs` : 'Senior Specialist'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                      Consult Fee
                    </p>
                    <p className="mt-0.5 font-mono font-bold text-purple-600 dark:text-purple-400">
                      {formatCurrency(doc.consultation_fee || '500.00')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 truncate">
                    <Calendar className="h-3.5 w-3.5 shrink-0 text-purple-500" />
                    {doc.available_days || 'Sun,Mon,Tue,Wed,Thu'}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-emerald-500" />
                    {formatHourRange(doc.slot_start_hour, doc.slot_end_hour)}
                  </span>
                </div>

                <div className="flex gap-2 pt-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="flex-1"
                    onClick={() => handleOpenDoctor(doc, 'details')}
                  >
                    Doctor Details
                  </Button>
                  <Link
                    href={
                      patientId
                        ? `/chat?patient=${encodeURIComponent(patientId)}&doctor=${encodeURIComponent(doc.id)}`
                        : '/chat'
                    }
                  >
                    <Button type="button" size="sm" variant="outline" title="Live Chat">
                      <MessageSquare className="h-3.5 w-3.5 text-purple-600" />
                    </Button>
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    className="flex-1 bg-purple-600 text-white hover:bg-purple-500"
                    onClick={() => handleOpenDoctor(doc, 'book')}
                  >
                    <CalendarCheck2 className="h-3.5 w-3.5" />
                    Book Slot
                  </Button>
                </div>
              </CardContent>
            </AceternitySpotlightCard>
          ))}
        </div>
      )}

      {/* Doctor Details + Interactive Calendar Booking Modal */}
      <AnimatePresence>
        {activeDoctor && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setActiveDoctor(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              role="dialog"
              aria-modal="true"
              aria-label={`Doctor profile for ${activeDoctor.full_name}`}
              className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
                <div className="flex items-center gap-3.5">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-purple-600 to-indigo-600 font-display text-base font-bold text-white">
                    {getInitials(activeDoctor.full_name)}
                  </div>
                  <div>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {activeDoctor.full_name}
                    </h3>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant="info">
                        {activeDoctor.specialty || 'General Physician'}
                      </Badge>
                      {activeDoctor.qualification && (
                        <span className="text-slate-500 dark:text-slate-400">
                          {activeDoctor.qualification}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDoctor(null)}
                  aria-label="Close modal"
                  className="cursor-pointer rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Modal Body */}
              <div className="space-y-5 p-6 text-xs">
                {modalStep === 'details' ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <Award className="h-3.5 w-3.5 text-purple-500" />
                          Experience
                        </p>
                        <p className="mt-1 font-display text-sm font-bold text-slate-900 dark:text-white">
                          {activeDoctor.experience_years
                            ? `${activeDoctor.experience_years} Years`
                            : 'Senior Consultant'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <Building2 className="h-3.5 w-3.5 text-indigo-500" />
                          Branch
                        </p>
                        <p className="mt-1 font-display text-sm font-bold text-slate-900 dark:text-white">
                          {activeDoctor.branch_name || 'Main Clinic'}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                        <p className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          <Video className="h-3.5 w-3.5 text-emerald-500" />
                          Consultation Fee
                        </p>
                        <p className="mt-1 font-display text-sm font-bold text-purple-600 dark:text-purple-400">
                          {formatCurrency(activeDoctor.consultation_fee || '500.00')}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5 rounded-xl border border-slate-200/80 p-3.5 dark:border-slate-800">
                      <p className="font-semibold text-slate-900 dark:text-white">About Doctor</p>
                      <p className="leading-relaxed text-slate-600 dark:text-slate-300">
                        {activeDoctor.bio ||
                          'Experienced specialist available for structured video, audio, and follow-up E-Prescription consultations.'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-purple-200/70 bg-purple-50/50 p-3.5 dark:border-purple-900/50 dark:bg-purple-950/20">
                      <div>
                        <p className="font-semibold text-purple-950 dark:text-purple-200">
                          Weekly Clinic Hours
                        </p>
                        <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                          {activeDoctor.available_days || 'Sun,Mon,Tue,Wed,Thu'} ·{' '}
                          {formatHourRange(
                            activeDoctor.slot_start_hour,
                            activeDoctor.slot_end_hour
                          )}
                        </p>
                      </div>
                      <Button
                        type="button"
                        onClick={() => setModalStep('book')}
                        className="bg-purple-600 text-white hover:bg-purple-500"
                      >
                        <CalendarCheck2 className="h-4 w-4" />
                        Book Appointment
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    {/* Step 2: Interactive Calendar & Free Slots */}
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => setModalStep('details')}
                        className="cursor-pointer font-semibold text-purple-600 hover:underline dark:text-purple-400"
                      >
                        ← Back to Doctor Details
                      </button>
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                        Fee: {formatCurrency(activeDoctor.consultation_fee || '500.00')}
                      </span>
                    </div>

                    {/* Quick 14-day Calendar Strip + Date Input */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Label className="text-xs font-semibold">1. Choose Date</Label>
                        <Input
                          type="date"
                          aria-label="Pick Consultation Date"
                          value={selectedDate}
                          min={days[0].iso}
                          onChange={(e) => {
                            setSelectedDate(e.target.value);
                            setSelectedSlotIso('');
                            setSelectedSlotLabel('');
                          }}
                          className="h-8 w-40 text-xs"
                        />
                      </div>

                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {days.map((d) => {
                          const isSelected = d.iso === selectedDate;
                          const allowed = (activeDoctor.available_days || 'Sun,Mon,Tue,Wed,Thu')
                            .split(',')
                            .map((s) => s.trim().toLowerCase().slice(0, 3));
                          const isWorkingDay = allowed.includes(d.dayShort.toLowerCase().slice(0, 3));
                          return (
                            <button
                              key={d.iso}
                              type="button"
                              onClick={() => {
                                setSelectedDate(d.iso);
                                setSelectedSlotIso('');
                                setSelectedSlotLabel('');
                              }}
                              className={`flex min-w-[60px] shrink-0 cursor-pointer flex-col items-center rounded-xl border px-2.5 py-2 transition-all ${
                                isSelected
                                  ? 'border-purple-600 bg-purple-600 text-white shadow-sm'
                                  : isWorkingDay
                                    ? 'border-slate-200 bg-white text-slate-800 hover:border-purple-300 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200'
                                    : 'border-slate-100 bg-slate-50 text-slate-400 dark:border-slate-800/60 dark:bg-slate-900/40 dark:text-slate-500'
                              }`}
                            >
                              <span className="text-[10px] uppercase">{d.dayShort}</span>
                              <span className="font-display text-sm font-bold">{d.dayNum}</span>
                              <span className="text-[10px] opacity-80">{d.monthShort}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Time Slots Grid */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-xs font-semibold">
                          2. Select Free Time Slot ({availability?.weekday || ''})
                        </Label>
                        <div className="flex items-center gap-3 text-[11px]">
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                            <span className="h-2 w-2 rounded-full bg-emerald-500" /> Free
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <span className="h-2 w-2 rounded-full bg-slate-300 dark:bg-slate-700" />{' '}
                            Booked
                          </span>
                        </div>
                      </div>

                      {loadingSlots ? (
                        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                          {[1, 2, 3, 4, 5, 6].map((n) => (
                            <div
                              key={n}
                              className="h-9 animate-pulse rounded-lg bg-slate-100 dark:bg-slate-800"
                            />
                          ))}
                        </div>
                      ) : availability && !availability.is_available_day ? (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-3 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                          {activeDoctor.full_name} is not scheduled on{' '}
                          <strong>{availability.weekday}</strong> ({availability.date}). Choose one
                          of the doctor&apos;s clinic days:{' '}
                          <strong>{activeDoctor.available_days || 'Sun–Thu'}</strong>.
                        </div>
                      ) : availability && availability.slots.length > 0 ? (
                        <div className="grid max-h-48 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
                          {availability.slots.map((slot) => {
                            const isSelected = selectedSlotIso === slot.iso;
                            return (
                              <button
                                key={slot.iso}
                                type="button"
                                disabled={!slot.is_free}
                                onClick={() => {
                                  setSelectedSlotIso(slot.iso);
                                  setSelectedSlotLabel(`${selectedDate} at ${slot.label}`);
                                }}
                                className={`flex flex-col items-center justify-center rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                                  !slot.is_free
                                    ? 'cursor-not-allowed border-slate-100 bg-slate-100/80 text-slate-400 line-through dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-600'
                                    : isSelected
                                      ? 'cursor-pointer border-purple-600 bg-purple-600 text-white shadow-xs'
                                      : 'cursor-pointer border-emerald-200 bg-emerald-50/40 text-slate-900 hover:border-purple-400 hover:bg-purple-50/60 dark:border-emerald-900/50 dark:bg-emerald-950/20 dark:text-slate-100 dark:hover:border-purple-500'
                                }`}
                              >
                                <span>{slot.label}</span>
                                {!slot.is_free && (
                                  <span className="text-[9px] font-semibold uppercase no-underline">
                                    Booked
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-slate-500 dark:border-slate-800">
                          No open slots found for this date.
                        </p>
                      )}
                    </div>

                    {/* Consultation Mode + Note */}
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label htmlFor="bk-mode-modal">3. Consultation Mode</Label>
                        <select
                          id="bk-mode-modal"
                          value={mode}
                          onChange={(e) =>
                            setMode(e.target.value as TelemedicineAppointment['consultation_mode'])
                          }
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
                        >
                          <option value="VIDEO">Video Call (Google Meet)</option>
                          <option value="AUDIO">Audio Consultation</option>
                          <option value="CHAT">Clinical Chat</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor="bk-note-modal">Reason / Symptoms (Optional)</Label>
                        <Input
                          id="bk-note-modal"
                          value={patientNote}
                          onChange={(e) => setPatientNote(e.target.value)}
                          placeholder="e.g. Dry cough for 3 days, refill needed"
                          className="h-9 text-xs"
                        />
                      </div>
                    </div>

                    {/* Consultation Fee Payment Gateway */}
                    <div className="space-y-1.5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-900/40">
                      <div className="flex items-center justify-between gap-2">
                        <Label className="text-xs font-semibold">4. Pay Consultation Fee</Label>
                        <span className="font-mono text-xs font-bold text-purple-700 dark:text-purple-300">
                          {formatCurrency(activeDoctor.consultation_fee || '500.00')}
                        </span>
                      </div>
                      <StoreGatewaySelector
                        gateways={storeGateways}
                        value={resolvedGateway}
                        onChange={setSelectedGateway}
                        fallbackValue="pay_later"
                        fallbackLabel="Pay Later at Clinic / After Confirmation"
                        ariaLabel="Consultation Fee Payment Gateway"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {selectedSlotLabel ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-purple-700 dark:text-purple-300">
                            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                            Selected: {selectedSlotLabel}
                          </span>
                        ) : (
                          'Pick any free slot above to request confirmation'
                        )}
                      </p>
                      <Button
                        type="button"
                        disabled={isBooking || !selectedSlotIso}
                        onClick={handleConfirmBooking}
                        className="bg-purple-600 text-white hover:bg-purple-500"
                      >
                        {isBooking
                          ? 'Requesting...'
                          : resolvedGateway !== 'pay_later'
                          ? `Pay ${formatCurrency(activeDoctor.consultation_fee || '500.00')} & Book Slot`
                          : 'Book Slot (Pending)'}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
