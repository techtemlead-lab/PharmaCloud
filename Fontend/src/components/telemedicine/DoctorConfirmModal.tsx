'use client';

import { Calendar, CheckCircle2, FileText, Video, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useUpdateAppointmentStatusMutation } from '@/store/api/pharmacyApi';
import type { TelemedicineAppointment } from '@/types/schema';

function toLocalDateTimeInput(isoString: string): string {
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return '';
  const yyyy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}

export function DoctorConfirmModal({
  appointment,
  onClose,
}: {
  appointment: TelemedicineAppointment | null;
  onClose: () => void;
}) {
  const [meetUrl, setMeetUrl] = useState('');
  const [scheduledLocal, setScheduledLocal] = useState('');
  const [doctorNote, setDoctorNote] = useState('');
  const [updateAppointmentStatus, { isLoading }] = useUpdateAppointmentStatusMutation();

  useEffect(() => {
    if (!appointment) return;
    setMeetUrl(appointment.meeting_room_url || 'https://meet.google.com/');
    setScheduledLocal(toLocalDateTimeInput(appointment.scheduled_at));
    setDoctorNote(appointment.doctor_note || '');
  }, [appointment]);

  useEffect(() => {
    if (!appointment) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [appointment, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!appointment) return;
    if (!meetUrl.trim()) {
      toast.error('Please enter a Google Meet link before confirming.');
      return;
    }
    try {
      await updateAppointmentStatus({
        id: appointment.id,
        booking_status: 'CONFIRMED',
        meeting_room_url: meetUrl.trim(),
        scheduled_at: scheduledLocal ? new Date(scheduledLocal).toISOString() : undefined,
        doctor_note: doctorNote.trim(),
      }).unwrap();
      toast.success(`Appointment confirmed & notification sent to ${appointment.patient_name}.`);
      onClose();
    } catch (err) {
      const msg =
        err && typeof err === 'object' && 'message' in err
          ? String((err as { message: string }).message)
          : 'Failed to confirm appointment.';
      toast.error(msg);
    }
  };

  return (
    <AnimatePresence>
      {appointment && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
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
            aria-label="Confirm Appointment and Share Google Meet Link"
            className="w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400">
                  <Video className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Confirm &amp; Share Google Meet Link
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Patient: <strong>{appointment.patient_name}</strong> ·{' '}
                    {appointment.consultation_mode}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close modal"
                className="cursor-pointer rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 p-6 text-xs">
              {appointment.patient_note && (
                <div className="rounded-xl border border-purple-200/70 bg-purple-50/60 p-3 text-purple-950 dark:border-purple-900/50 dark:bg-purple-950/30 dark:text-purple-100">
                  <span className="font-semibold">Patient&apos;s Note:</span>{' '}
                  {appointment.patient_note}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="doc-confirm-meet" className="flex items-center gap-1.5">
                  <Video className="h-3.5 w-3.5 text-purple-500" />
                  Google Meet / Video Link *
                </Label>
                <Input
                  id="doc-confirm-meet"
                  type="url"
                  value={meetUrl}
                  onChange={(e) => setMeetUrl(e.target.value)}
                  placeholder="https://meet.google.com/abc-defg-hij"
                  required
                  className="font-mono text-xs focus-visible:border-purple-500"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-confirm-dt" className="flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-purple-500" />
                  Confirmed / Rescheduled Date &amp; Time *
                </Label>
                <Input
                  id="doc-confirm-dt"
                  type="datetime-local"
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  required
                  className="text-xs focus-visible:border-purple-500"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="doc-confirm-note" className="flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-purple-500" />
                  Doctor Note for Patient (Optional)
                </Label>
                <textarea
                  id="doc-confirm-note"
                  rows={3}
                  value={doctorNote}
                  onChange={(e) => setDoctorNote(e.target.value)}
                  placeholder="e.g. Please keep your recent blood sugar / prescription handy before joining the call."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isLoading}
                  className="bg-emerald-600 text-white hover:bg-emerald-500"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {isLoading ? 'Confirming...' : 'Confirm & Notify Patient'}
                </Button>
              </div>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
