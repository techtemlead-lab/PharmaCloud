'use client';

import { FlaskConical, Upload, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useUpdateEPrescriptionTestMutation } from '@/store/api/pharmacyApi';

export interface LabReportTarget {
  id: string;
  test_name: string;
  instructions?: string;
  is_completed: boolean;
  report_url?: string;
  result_notes?: string;
  patientName?: string;
}

interface LabReportUploadModalProps {
  test: LabReportTarget | null;
  onClose: () => void;
}

export function LabReportUploadModal({ test, onClose }: LabReportUploadModalProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [resultNotes, setResultNotes] = useState('');
  const [isCompleted, setIsCompleted] = useState(true);

  const [updateTest, { isLoading }] = useUpdateEPrescriptionTestMutation();

  useEffect(() => {
    if (!test) return;
    setSelectedFile(null);
    setResultNotes(test.result_notes || '');
    setIsCompleted(true);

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
  }, [test, onClose]);

  if (!test) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !resultNotes.trim() && !test.report_url) {
      toast.error('Please attach a lab report file (PDF/Image) or enter result findings.');
      return;
    }
    try {
      await updateTest({
        id: test.id,
        is_completed: isCompleted,
        result_notes: resultNotes.trim(),
        file: selectedFile,
      }).unwrap();
      toast.success(`Lab test "${test.test_name}" updated.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update diagnostic lab report.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/75 p-3 backdrop-blur-xs sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`Upload report for ${test.test_name}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="my-4 w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 bg-slate-50/80 px-6 py-4 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
              <FlaskConical className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {test.test_name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {test.patientName ? `Patient: ${test.patientName} · ` : ''}
                Upload diagnostic report PDF/image for this prescribed test
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close lab report modal"
            onClick={onClose}
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-6 text-xs">
          <div className="space-y-1.5">
            <Label htmlFor="lab-report-file">Upload Lab Report (PDF, JPG, PNG, WEBP)</Label>
            <label
              htmlFor="lab-report-file"
              className="flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 px-4 py-5 text-center transition hover:border-indigo-400 hover:bg-indigo-50/70 dark:border-indigo-900/70 dark:bg-indigo-950/20"
            >
              <Upload className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                {selectedFile ? selectedFile.name : 'Click to select diagnostic report file'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {selectedFile
                  ? `${(selectedFile.size / 1024).toFixed(1)} KB ready to upload`
                  : 'Max 10 MB · Direct upload attached to this prescription test'}
              </span>
              <input
                id="lab-report-file"
                type="file"
                accept="image/*,.pdf"
                className="sr-only"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="lab-result-notes">Result Summary / Clinical Findings</Label>
            <textarea
              id="lab-result-notes"
              rows={3}
              value={resultNotes}
              onChange={(e) => setResultNotes(e.target.value)}
              placeholder="e.g. Hemoglobin 13.4 g/dL, WBC 7,800/cumm — within normal limits."
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            <input
              type="checkbox"
              checked={isCompleted}
              onChange={(e) => setIsCompleted(e.target.checked)}
              className="h-4 w-4 rounded accent-indigo-600"
            />
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              Mark diagnostic lab test as Completed
            </span>
          </label>

          <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={isLoading}>
              <Upload className="h-3.5 w-3.5" />
              {isLoading ? 'Uploading...' : 'Save Lab Report'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
