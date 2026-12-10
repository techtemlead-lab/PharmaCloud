'use client';

import { FileText, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { DoctorPrescriptionPad } from '@/components/telemedicine/DoctorPrescriptionPad';
import { Button } from '@/components/ui/button';
import type { EPrescription, Medicine, Patient, TelemedicineAppointment, User } from '@/types/schema';

export interface PrescriptionPadModalProps {
  open: boolean;
  onClose: () => void;
  tenantId: string;
  pharmacyName?: string;
  patients: Patient[];
  doctors: User[];
  medicines: Medicine[];
  appointments?: TelemedicineAppointment[];
  initialPatientId?: string;
  initialDoctorId?: string;
  initialAppointmentId?: string | null;
  editingErx?: EPrescription | null;
  onSaved?: (erx: EPrescription) => void;
  onDeleted?: (id: string) => void;
}

export function PrescriptionPadModal({
  open,
  onClose,
  tenantId,
  pharmacyName,
  patients,
  doctors,
  medicines,
  appointments = [],
  initialPatientId,
  initialDoctorId,
  initialAppointmentId,
  editingErx,
  onSaved,
  onDeleted,
}: PrescriptionPadModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('doctor-rx-pad-open');
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove('doctor-rx-pad-open');
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!mounted) return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="doctor-rx-pad-print-root fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-2 backdrop-blur-xs sm:p-3 print:static print:block print:h-auto print:bg-white print:p-0"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label={editingErx ? 'Edit Digital E-Prescription' : 'Write Digital E-Prescription'}
            className="flex h-[96vh] max-h-[96vh] w-[97vw] max-w-[1400px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-2xl dark:border-slate-800 dark:bg-slate-950 print:block print:h-auto print:max-h-none print:w-full print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:bg-white print:shadow-none"
          >
            {/* Modal Sticky Top Bar (hidden on print) */}
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-2 dark:border-slate-800 dark:bg-slate-900 print:hidden">
              <div className="flex items-center gap-2.5">
                <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300">
                  <FileText className="h-4 w-4" />
                </div>
                <h2 className="font-display text-sm font-bold text-slate-950 dark:text-white">
                  {editingErx ? 'Edit Prescription Notepad' : 'Write Digital E-Prescription'}
                </h2>
              </div>

              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                onClick={onClose}
                aria-label="Close prescription modal"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Non-Scrollable Clinical Desk Canvas */}
            <div className="flex flex-1 min-h-0 flex-col overflow-hidden bg-slate-200/75 p-2 sm:p-2.5 dark:bg-slate-950 print:block print:overflow-visible print:bg-white print:p-0">
              <DoctorPrescriptionPad
                tenantId={tenantId}
                pharmacyName={pharmacyName}
                patients={patients}
                doctors={doctors}
                medicines={medicines}
                appointments={appointments}
                initialPatientId={initialPatientId}
                initialDoctorId={initialDoctorId}
                initialAppointmentId={initialAppointmentId}
                editingErx={editingErx}
                onSaved={(erx) => {
                  onSaved?.(erx);
                  onClose();
                }}
                onDeleted={(id) => {
                  onDeleted?.(id);
                  onClose();
                }}
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
