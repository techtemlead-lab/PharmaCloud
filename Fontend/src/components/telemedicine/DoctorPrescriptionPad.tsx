'use client';

import {
  FilePlus2,
  Pill,
  Plus,
  Printer,
  Save,
  Search,
  ShieldAlert,
  Stethoscope,
  Trash2,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatDate } from '@/lib/utils';
import {
  useCreateEPrescriptionMutation,
  useDeleteEPrescriptionMutation,
  useUpdateEPrescriptionMutation,
} from '@/store/api/pharmacyApi';
import type {
  EPrescription,
  EPrescriptionNotepadPage,
  Medicine,
  Patient,
  TelemedicineAppointment,
  User,
} from '@/types/schema';

interface PadMedicineRow {
  uid: string;
  medicine: string | null;
  medicine_name_text: string;
  dosage_schedule: string;
  meal_instruction: string;
  duration_text: string;
  total_quantity: number;
}

interface PadInvestigationRow {
  uid: string;
  test_name: string;
  instructions: string;
  is_completed?: boolean;
}

interface PadPage {
  uid: string;
  complaints: string[];
  vitalsBp: string;
  vitalsPulse: string;
  vitalsTemp: string;
  vitalsSpo2: string;
  diagnosis: string;
  investigations: PadInvestigationRow[];
  generalAdvice: string;
  medRows: PadMedicineRow[];
}

function newPadPage(initial?: Partial<PadPage>): PadPage {
  return {
    uid: `page-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    complaints: initial?.complaints ?? [''],
    vitalsBp: initial?.vitalsBp ?? '',
    vitalsPulse: initial?.vitalsPulse ?? '',
    vitalsTemp: initial?.vitalsTemp ?? '',
    vitalsSpo2: initial?.vitalsSpo2 ?? '',
    diagnosis: initial?.diagnosis ?? '',
    investigations: initial?.investigations ?? [newInvestigationRow('', '')],
    generalAdvice: initial?.generalAdvice ?? '',
    medRows: initial?.medRows ?? [newMedicineRow()],
  };
}

interface ClinicalTemplate {
  key: string;
  label: string;
  complaints: string[];
  diagnosis: string;
  investigations: { test_name: string; instructions: string }[];
  advice: string;
}

const CLINICAL_TEMPLATES: ClinicalTemplate[] = [
  {
    key: 'viral-fever',
    label: 'Viral Fever',
    complaints: ['High-grade fever (3 days)', 'Body ache & generalized weakness'],
    diagnosis: 'Acute Viral Pyrexia',
    investigations: [
      { test_name: 'CBC with ESR', instructions: 'Morning blood sample' },
      { test_name: 'Dengue NS1 Ag', instructions: 'Urgent test' },
    ],
    advice: 'প্রচুর পানি ও তরল খাবার খাবেন\nপূর্ণ বিশ্রাম নিন ও নিয়মিত তাপমাত্রা মাপুন',
  },
  {
    key: 'gerd',
    label: 'GERD / Acidity',
    complaints: ['Epigastric burning sensation', 'Acid reflux after meals'],
    diagnosis: 'Acid Peptic Disease (GERD)',
    investigations: [{ test_name: 'H. Pylori Antigen', instructions: 'If symptoms persist' }],
    advice: 'তৈলাক্ত ও অতিরিক্ত ঝাল খাবার পরিহার করুন\nখাওয়ার পরপরই শুয়ে পড়বেন না',
  },
  {
    key: 'asthma',
    label: 'Allergic Asthma',
    complaints: ['Dry cough (worse at night)', 'Mild chest tightness & wheezing'],
    diagnosis: 'Mild Persistent Allergic Asthma',
    investigations: [{ test_name: 'Chest X-Ray P/A View', instructions: '' }],
    advice: 'ধুলোবালি ও ঠান্ডা পরিবেশ এড়িয়ে চলুন\nইনহেলার নিয়মমতো ব্যবহার করবেন',
  },
  {
    key: 'htn',
    label: 'Hypertension',
    complaints: ['Occipital headache', 'Occasional dizziness'],
    diagnosis: 'Essential Hypertension (Follow-up)',
    investigations: [
      { test_name: 'Lipid Profile', instructions: 'Fasting 12h' },
      { test_name: 'S. Creatinine', instructions: '' },
      { test_name: 'ECG', instructions: '' },
    ],
    advice: 'কাঁচা লবণ ও চর্বিযুক্ত খাবার পরিহার করুন\nদৈনিক ৩০ মিনিট হাঁটুন ও নিয়মিত BP চেক করুন',
  },
  {
    key: 'uri',
    label: 'URI / Cough',
    complaints: ['Sore throat & nasal congestion', 'Productive cough'],
    diagnosis: 'Upper Respiratory Tract Infection',
    investigations: [{ test_name: 'CBC with ESR', instructions: '' }],
    advice: 'কুসুম গরম পানি দিয়ে গার্গল করুন\nপ্রচুর পানি ও তরল খাবার খাবেন',
  },
];

const COMPLAINT_PRESETS = [
  'Fever',
  'Cough',
  'Headache',
  'Weakness',
  'Sore Throat',
  'Acidity',
  'Body Ache',
  'Shortness of Breath',
];

const INVESTIGATION_PRESETS = [
  'CBC with ESR',
  'Dengue NS1 Ag',
  'RBS',
  'HbA1c',
  'Lipid Profile',
  'Chest X-Ray',
  'ECG',
  'Urine R/E',
  'S. Creatinine',
];

const ADVICE_PRESETS = [
  'প্রচুর পানি ও তরল খাবার খাবেন',
  'পূর্ণ বিশ্রাম নিন',
  'ধূমপান ও তৈলাক্ত খাবার পরিহার করুন',
  'Drink plenty of fluids',
  'Take adequate rest',
];

const IGNORED_ALLERGY_TOKENS = new Set(['', 'none', 'nil', 'n/a', 'na', 'no', 'no known allergies', 'no known drug allergies']);

function computeAgeLabel(dob: string | null | undefined): string {
  if (!dob) return '';
  const birth = new Date(dob);
  if (Number.isNaN(birth.getTime())) return '';
  const now = new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return '';
  return months > 0 ? `${years}y ${months}m` : `${years}y`;
}

function formatGenderLabel(g?: string | null): string {
  if (!g) return '';
  const upper = g.trim().toUpperCase();
  if (upper === 'MALE') return 'Male';
  if (upper === 'FEMALE') return 'Female';
  if (upper === 'OTHER') return 'Other';
  return g;
}

function parseDaysNumber(text: string): number {
  const match = text.match(/(\d+)/);
  if (!match) return 7;
  return Math.max(1, Number.parseInt(match[1], 10) || 1);
}

function estimateDailyDoses(schedule: string): number {
  if (!schedule.includes('+')) return 2;
  const sum = schedule
    .split('+')
    .map((p) => Number.parseFloat(p.trim()) || 0)
    .reduce((acc, n) => acc + n, 0);
  return sum > 0 ? Math.ceil(sum) : 2;
}

function computeNextVisitIso(followUpText: string): string | null {
  const match = followUpText.match(/(\d+)/);
  if (!match) return null;
  const days = Number.parseInt(match[1], 10);
  if (!days || days <= 0 || days > 365) return null;
  const target = new Date();
  target.setDate(target.getDate() + days);
  return target.toISOString().slice(0, 10);
}

function generateRefCode(): string {
  return Math.random().toString(36).slice(2, 12).toUpperCase();
}

function detectAllergyConflicts(allergiesRaw: string, targets: string[]): string[] {
  const normalizedAllergies = allergiesRaw.trim().toLowerCase();
  if (IGNORED_ALLERGY_TOKENS.has(normalizedAllergies)) return [];
  const tokens = normalizedAllergies
    .split(/[,;/\n]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !IGNORED_ALLERGY_TOKENS.has(t));
  if (tokens.length === 0) return [];
  const haystack = targets.join(' ').toLowerCase();
  return tokens.filter((t) => haystack.includes(t));
}

function buildDoctorHeaderLines(doctor?: User, pharmacyName?: string): string {
  if (!doctor) {
    return ['MBBS, BCS', 'General Physician', pharmacyName || 'PharmaCloud Telemedicine'].join('\n');
  }
  const lines = [
    doctor.qualification || 'MBBS, BCS',
    doctor.specialty || 'General Physician',
    doctor.bio ? doctor.bio.split('\n')[0] : '',
    pharmacyName || 'PharmaCloud Care Clinic',
  ].filter(Boolean);
  return lines.join('\n');
}

function newMedicineRow(partial?: Partial<PadMedicineRow>): PadMedicineRow {
  return {
    uid: `med-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    medicine: partial?.medicine ?? null,
    medicine_name_text: partial?.medicine_name_text ?? '',
    dosage_schedule: partial?.dosage_schedule ?? '1+0+1',
    meal_instruction: partial?.meal_instruction ?? 'After meal',
    duration_text: partial?.duration_text ?? '7 days',
    total_quantity: partial?.total_quantity ?? 14,
  };
}

function newInvestigationRow(test_name = '', instructions = '', is_completed = false): PadInvestigationRow {
  return {
    uid: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    test_name,
    instructions,
    is_completed,
  };
}

export function DoctorPrescriptionPad({
  tenantId,
  pharmacyName,
  patients,
  doctors,
  medicines,
  initialPatientId,
  initialDoctorId,
  initialAppointmentId,
  editingErx = null,
  onSaved,
  onDeleted,
}: {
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
  onCancelEdit?: () => void;
}) {
  const [createEPrescription, { isLoading: isCreating }] = useCreateEPrescriptionMutation();
  const [updateEPrescription, { isLoading: isUpdating }] = useUpdateEPrescriptionMutation();
  const [deleteEPrescription, { isLoading: isDeleting }] = useDeleteEPrescriptionMutation();

  const [selectedPatientId, setSelectedPatientId] = useState<string>(
    editingErx?.patient || initialPatientId || patients[0]?.id || ''
  );
  const [selectedDoctorId, setSelectedDoctorId] = useState<string>(
    editingErx?.doctor_user || initialDoctorId || doctors[0]?.id || ''
  );
  const [selectedAppointmentId, setSelectedAppointmentId] = useState<string>(
    editingErx?.appointment || initialAppointmentId || ''
  );

  // Editable notepad header & metadata fields
  const [doctorTitle, setDoctorTitle] = useState<string>('');
  const [doctorHeaderLines, setDoctorHeaderLines] = useState<string>('');
  const [dateText, setDateText] = useState<string>(() =>
    formatDate(new Date().toISOString(), 'dd MMMM, yyyy')
  );
  const [referenceNo, setReferenceNo] = useState<string>(() => generateRefCode());

  // Editable patient strip fields
  const [patientNameText, setPatientNameText] = useState<string>('');
  const [patientGenderText, setPatientGenderText] = useState<string>('');
  const [patientAgeText, setPatientAgeText] = useState<string>('');
  const [patientWeightText, setPatientWeightText] = useState<string>('');
  const [patientBloodText, setPatientBloodText] = useState<string>('');

  // Multi-page clinical & Rx state
  const [pages, setPages] = useState<PadPage[]>(() => [
    newPadPage({
      complaints: ['Fever', 'Generalized Weakness'],
      investigations: [newInvestigationRow('CBC with ESR', '')],
      medRows: [newMedicineRow()],
    }),
  ]);
  const [activePageIdx, setActivePageIdx] = useState<number>(0);

  const activePage = pages[activePageIdx] ?? pages[0];
  const updateActivePage = (updater: (page: PadPage) => PadPage) => {
    setPages((prev) => prev.map((p, idx) => (idx === activePageIdx ? updater(p) : p)));
  };

  const vitalsBp = activePage.vitalsBp;
  const vitalsPulse = activePage.vitalsPulse;
  const vitalsTemp = activePage.vitalsTemp;
  const vitalsSpo2 = activePage.vitalsSpo2;
  const complaints = activePage.complaints;
  const investigations = activePage.investigations;
  const diagnosis = activePage.diagnosis;
  const generalAdvice = activePage.generalAdvice;
  const medRows = activePage.medRows;

  const setVitalsBp = (val: string) =>
    updateActivePage((p) => ({ ...p, vitalsBp: val }));
  const setVitalsPulse = (val: string) =>
    updateActivePage((p) => ({ ...p, vitalsPulse: val }));
  const setVitalsTemp = (val: string) =>
    updateActivePage((p) => ({ ...p, vitalsTemp: val }));
  const setVitalsSpo2 = (val: string) =>
    updateActivePage((p) => ({ ...p, vitalsSpo2: val }));
  const setDiagnosis = (val: string) =>
    updateActivePage((p) => ({ ...p, diagnosis: val }));
  const setGeneralAdvice = (val: string | ((prev: string) => string)) =>
    updateActivePage((p) => ({
      ...p,
      generalAdvice: typeof val === 'function' ? val(p.generalAdvice) : val,
    }));
  const setComplaints = (val: string[] | ((prev: string[]) => string[])) =>
    updateActivePage((p) => ({
      ...p,
      complaints: typeof val === 'function' ? val(p.complaints) : val,
    }));
  const setInvestigations = (
    val: PadInvestigationRow[] | ((prev: PadInvestigationRow[]) => PadInvestigationRow[])
  ) =>
    updateActivePage((p) => ({
      ...p,
      investigations: typeof val === 'function' ? val(p.investigations) : val,
    }));
  const setMedRows = (
    val: PadMedicineRow[] | ((prev: PadMedicineRow[]) => PadMedicineRow[])
  ) =>
    updateActivePage((p) => ({
      ...p,
      medRows: typeof val === 'function' ? val(p.medRows) : val,
    }));

  const [followUpText, setFollowUpText] = useState<string>('3 Days');
  const [footerText, setFooterText] = useState<string>(
    `Powered by ${pharmacyName || 'PharmaCloud SaaS'}`
  );
  const [catalogPickerForUid, setCatalogPickerForUid] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState<string>('');
  const [quickMedSearch, setQuickMedSearch] = useState<string>('');
  const [focusedMedUid, setFocusedMedUid] = useState<string | null>(null);

  // Hydrate when switching between New Pad and Editing an Existing E-Rx
  useEffect(() => {
    if (editingErx) {
      setSelectedPatientId(editingErx.patient);
      setSelectedDoctorId(editingErx.doctor_user);
      setSelectedAppointmentId(editingErx.appointment || '');

      const pat = patients.find((p) => p.id === editingErx.patient);
      const doc = doctors.find((d) => d.id === editingErx.doctor_user);
      const meta = editingErx.notepad_meta || {};

      setDoctorTitle(meta.doctor_name || editingErx.doctor_name || doc?.full_name || 'Doctor');
      setDoctorHeaderLines(
        meta.doctor_header_lines ||
          editingErx.doctor_header_note ||
          buildDoctorHeaderLines(doc, editingErx.pharmacy_name || pharmacyName)
      );
      setDateText(meta.date_text || formatDate(editingErx.issued_at, 'dd MMMM, yyyy'));
      setReferenceNo(
        meta.reference_no || editingErx.reference_code || editingErx.id.slice(0, 10).toUpperCase()
      );
      setPatientNameText(meta.patient_name || editingErx.patient_name || pat?.full_name || '');
      setPatientGenderText(
        formatGenderLabel(meta.patient_gender || editingErx.patient_gender || pat?.gender || '')
      );
      setPatientAgeText(
        meta.patient_age ||
          editingErx.patient_age ||
          computeAgeLabel(editingErx.patient_dob || pat?.date_of_birth)
      );
      setPatientWeightText(meta.patient_weight || editingErx.patient_weight || '');
      setPatientBloodText(meta.patient_blood || pat?.blood_group || '');

      if (Array.isArray(meta.pages) && meta.pages.length > 0) {
        const hydratedPages: PadPage[] = meta.pages.map((pg) =>
          newPadPage({
            complaints:
              pg.complaints && pg.complaints.length > 0 ? pg.complaints : [''],
            vitalsBp: pg.vitals_bp || '',
            vitalsPulse: pg.vitals_pulse || '',
            vitalsTemp: pg.vitals_temp || '',
            vitalsSpo2: pg.vitals_spo2 || '',
            diagnosis: pg.diagnosis || '',
            investigations:
              pg.investigations && pg.investigations.length > 0
                ? pg.investigations.map((t) =>
                    newInvestigationRow(t.test_name, t.instructions || '', Boolean(t.is_completed))
                  )
                : [newInvestigationRow('', '')],
            generalAdvice: pg.general_advice || '',
            medRows:
              pg.items && pg.items.length > 0
                ? pg.items.map((item) =>
                    newMedicineRow({
                      medicine: item.medicine ?? null,
                      medicine_name_text: item.medicine_name_text || '',
                      dosage_schedule: item.dosage_schedule || '1+0+1',
                      meal_instruction: item.meal_instruction || 'After meal',
                      duration_text: item.duration_text || '7 days',
                      total_quantity: item.total_quantity || 14,
                    })
                  )
                : [newMedicineRow()],
          })
        );
        setPages(hydratedPages);
        setActivePageIdx(0);
      } else {
        const parsedComplaints = (editingErx.chief_complaints || '')
          .split(/\r?\n|,/)
          .map((s) => s.trim())
          .filter(Boolean);

        const parsedTests = (editingErx.tests ?? []).map((t) =>
          newInvestigationRow(t.test_name, t.instructions || '', t.is_completed)
        );

        const parsedItems = (editingErx.items ?? []).map((item) =>
          newMedicineRow({
            medicine: item.medicine,
            medicine_name_text: item.medicine_name_text,
            dosage_schedule: item.dosage_schedule || '1+0+1',
            meal_instruction: item.meal_instruction || 'After meal',
            duration_text: `${item.duration_days || 7} days`,
            total_quantity: item.total_quantity || 14,
          })
        );

        setPages([
          newPadPage({
            complaints: parsedComplaints.length > 0 ? parsedComplaints : [''],
            vitalsBp: meta.vitals_bp || '',
            vitalsPulse: meta.vitals_pulse || '',
            vitalsTemp: meta.vitals_temp || '',
            vitalsSpo2: meta.vitals_spo2 || '',
            diagnosis: editingErx.diagnosis || '',
            investigations:
              parsedTests.length > 0 ? parsedTests : [newInvestigationRow('', '')],
            generalAdvice: editingErx.general_advice || '',
            medRows: parsedItems.length > 0 ? parsedItems : [newMedicineRow()],
          }),
        ]);
        setActivePageIdx(0);
      }

      setFollowUpText(
        meta.follow_up_text ||
          editingErx.follow_up_note ||
          (editingErx.next_visit_date
            ? formatDate(editingErx.next_visit_date, 'dd MMM yyyy')
            : '3 Days')
      );
      setFooterText(
        meta.footer_text ||
          `Powered by ${editingErx.pharmacy_name || pharmacyName || 'PharmaCloud SaaS'}`
      );
      return;
    }

    if (initialPatientId) setSelectedPatientId(initialPatientId);
    if (initialDoctorId) setSelectedDoctorId(initialDoctorId);
    if (initialAppointmentId !== undefined) setSelectedAppointmentId(initialAppointmentId || '');
  }, [editingErx, initialPatientId, initialDoctorId, initialAppointmentId, patients, doctors, pharmacyName]);

  // Keep selected patient / doctor defaults synced for blank notepad
  useEffect(() => {
    if (editingErx) return;
    const pat = patients.find((p) => p.id === selectedPatientId) ?? patients[0];
    if (pat) {
      if (!selectedPatientId) setSelectedPatientId(pat.id);
      setPatientNameText(pat.full_name);
      setPatientGenderText(formatGenderLabel(pat.gender) || 'Unspecified');
      setPatientAgeText(computeAgeLabel(pat.date_of_birth) || '—');
      setPatientBloodText(pat.blood_group || '');
    }
  }, [selectedPatientId, patients, editingErx]);

  useEffect(() => {
    if (editingErx) return;
    const doc = doctors.find((d) => d.id === selectedDoctorId) ?? doctors[0];
    if (doc) {
      if (!selectedDoctorId) setSelectedDoctorId(doc.id);
      setDoctorTitle(doc.full_name);
      setDoctorHeaderLines(buildDoctorHeaderLines(doc, pharmacyName));
    }
  }, [selectedDoctorId, doctors, pharmacyName, editingErx]);

  const activePatient = useMemo(
    () => patients.find((p) => p.id === selectedPatientId) ?? null,
    [patients, selectedPatientId]
  );

  const rawAllergies = activePatient?.medical_profile?.drug_allergies?.trim() || '';
  const hasRealAllergies =
    rawAllergies.length > 0 && !IGNORED_ALLERGY_TOKENS.has(rawAllergies.toLowerCase());

  const allergyConflicts = useMemo(() => {
    if (!hasRealAllergies) return [];
    return detectAllergyConflicts(rawAllergies, [
      ...pages.flatMap((p) => p.medRows.map((m) => m.medicine_name_text)),
      activePatient?.medical_profile?.current_medications ?? '',
    ]);
  }, [hasRealAllergies, rawAllergies, pages, activePatient]);

  const medNumberOffset = useMemo(
    () => pages.slice(0, activePageIdx).reduce((sum, p) => sum + p.medRows.length, 0),
    [pages, activePageIdx]
  );

  const totalNonEmptyMedsCount = useMemo(
    () =>
      pages.reduce(
        (sum, p) => sum + p.medRows.filter((m) => m.medicine_name_text.trim().length > 0).length,
        0
      ),
    [pages]
  );

  const quickMedSuggestions = useMemo(() => {
    const q = quickMedSearch.trim().toLowerCase();
    if (!q) return [];
    return medicines
      .filter((m) =>
        `${m.brand_name} ${m.generic_name} ${m.strength} ${m.dosage_form}`
          .toLowerCase()
          .includes(q)
      )
      .slice(0, 8);
  }, [medicines, quickMedSearch]);

  const handleQuickAddMedicine = (m: Medicine) => {
    const formattedName = `${m.dosage_form ? `${m.dosage_form}. ` : ''}${m.brand_name} ${m.strength}${
      m.generic_name ? ` (${m.generic_name})` : ''
    }`;
    setMedRows((prev) => {
      const hasSingleBlank = prev.length === 1 && !prev[0].medicine_name_text.trim();
      const added = newMedicineRow({
        medicine: m.id,
        medicine_name_text: formattedName,
      });
      return hasSingleBlank ? [added] : [...prev, added];
    });
    setQuickMedSearch('');
    toast.success(`Added ${m.brand_name} ${m.strength} to Rx`);
  };

  const handleApplyTemplate = (tpl: ClinicalTemplate) => {
    setComplaints(tpl.complaints);
    setDiagnosis(tpl.diagnosis);
    setInvestigations(
      tpl.investigations.map((t) => newInvestigationRow(t.test_name, t.instructions))
    );
    setGeneralAdvice(tpl.advice);
    toast.success(`Applied "${tpl.label}" clinical template`);
  };

  const handleAddNewPage = () => {
    const nextIdx = pages.length;
    setPages((prev) => [...prev, newPadPage()]);
    setActivePageIdx(nextIdx);
    setCatalogPickerForUid(null);
    setQuickMedSearch('');
    setFocusedMedUid(null);
    toast.success(`Added Page ${nextIdx + 1}`);
  };

  const handleRemovePage = (removeIdx: number) => {
    if (pages.length <= 1) return;
    setPages((prev) => prev.filter((_, i) => i !== removeIdx));
    setActivePageIdx((curr) => {
      if (curr > removeIdx) return curr - 1;
      if (curr === removeIdx) return Math.max(0, removeIdx - 1);
      return curr;
    });
    setCatalogPickerForUid(null);
    setFocusedMedUid(null);
  };

  const handleMedicineChange = (uid: string, patch: Partial<PadMedicineRow>) => {
    setMedRows((prev) =>
      prev.map((row) => {
        if (row.uid !== uid) return row;
        const next = { ...row, ...patch };
        if ('dosage_schedule' in patch || 'duration_text' in patch) {
          const days = parseDaysNumber(next.duration_text);
          const dosesPerDay = estimateDailyDoses(next.dosage_schedule);
          next.total_quantity = Math.max(1, days * dosesPerDay);
        }
        return next;
      })
    );
  };

  const handleSave = async () => {
    const patId = selectedPatientId || patients[0]?.id;
    const docId = selectedDoctorId || doctors[0]?.id;
    if (!patId || !docId) {
      toast.error('Please select a patient and prescribing doctor.');
      return;
    }

    const cleanedItems = pages
      .flatMap((p) => p.medRows)
      .filter((m) => m.medicine_name_text.trim().length > 0)
      .map((m) => ({
        medicine: m.medicine || null,
        medicine_name_text: m.medicine_name_text.trim(),
        dosage_schedule: m.dosage_schedule.trim() || '1+0+1',
        duration_days: parseDaysNumber(m.duration_text),
        total_quantity: Math.max(1, Number(m.total_quantity) || 1),
        meal_instruction: m.meal_instruction.trim(),
      }));

    if (cleanedItems.length === 0) {
      toast.error('Add at least one medicine on the Rx notepad before saving.');
      return;
    }

    const cleanedComplaints = pages
      .flatMap((p) => p.complaints)
      .map((c) => c.trim())
      .filter(Boolean)
      .join('\n');

    const cleanedTests = pages
      .flatMap((p) => p.investigations)
      .filter((t) => t.test_name.trim().length > 0)
      .map((t) => ({
        test_name: t.test_name.trim(),
        instructions: t.instructions.trim(),
        is_completed: Boolean(t.is_completed),
      }));

    const resolvedDiagnosis =
      pages
        .map((p) => p.diagnosis.trim())
        .filter(Boolean)
        .join(' · ') ||
      (cleanedComplaints ? cleanedComplaints.split('\n')[0] : 'Clinical Consultation');

    const combinedAdvice = pages
      .map((p) => p.generalAdvice.trim())
      .filter(Boolean)
      .join('\n');

    const serializedPages: EPrescriptionNotepadPage[] = pages.map((p) => ({
      complaints: p.complaints.map((c) => c.trim()).filter(Boolean),
      vitals_bp: p.vitalsBp.trim(),
      vitals_pulse: p.vitalsPulse.trim(),
      vitals_temp: p.vitalsTemp.trim(),
      vitals_spo2: p.vitalsSpo2.trim(),
      diagnosis: p.diagnosis.trim(),
      investigations: p.investigations
        .filter((t) => t.test_name.trim().length > 0)
        .map((t) => ({
          test_name: t.test_name.trim(),
          instructions: t.instructions.trim(),
          is_completed: Boolean(t.is_completed),
        })),
      general_advice: p.generalAdvice.trim(),
      items: p.medRows
        .filter((m) => m.medicine_name_text.trim().length > 0)
        .map((m) => ({
          medicine: m.medicine || null,
          medicine_name_text: m.medicine_name_text.trim(),
          dosage_schedule: m.dosage_schedule.trim() || '1+0+1',
          meal_instruction: m.meal_instruction.trim(),
          duration_text: m.duration_text.trim() || '7 days',
          total_quantity: Math.max(1, Number(m.total_quantity) || 1),
        })),
    }));

    const notepad_meta = {
      doctor_name: doctorTitle.trim(),
      doctor_header_lines: doctorHeaderLines.trim(),
      date_text: dateText.trim(),
      reference_no: referenceNo.trim(),
      patient_name: patientNameText.trim(),
      patient_gender: patientGenderText.trim(),
      patient_age: patientAgeText.trim(),
      patient_weight: patientWeightText.trim(),
      patient_blood: patientBloodText.trim(),
      vitals_bp: pages[0]?.vitalsBp.trim() || '',
      vitals_pulse: pages[0]?.vitalsPulse.trim() || '',
      vitals_temp: pages[0]?.vitalsTemp.trim() || '',
      vitals_spo2: pages[0]?.vitalsSpo2.trim() || '',
      follow_up_text: followUpText.trim(),
      footer_text: footerText.trim(),
      pages: serializedPages,
    };

    const nextVisit = computeNextVisitIso(followUpText);

    try {
      if (editingErx) {
        const updated = await updateEPrescription({
          id: editingErx.id,
          appointment: selectedAppointmentId || null,
          patient: patId,
          doctor_user: docId,
          chief_complaints: cleanedComplaints,
          diagnosis: resolvedDiagnosis,
          general_advice: combinedAdvice,
          next_visit_date: nextVisit,
          reference_code: referenceNo.trim(),
          patient_age: patientAgeText.trim(),
          patient_weight: patientWeightText.trim(),
          doctor_header_note: doctorHeaderLines.trim(),
          follow_up_note: followUpText.trim(),
          notepad_meta,
          items: cleanedItems,
          tests: cleanedTests,
        }).unwrap();
        toast.success(`Prescription updated for ${updated.patient_name}.`);
        onSaved?.(updated);
      } else {
        const created = await createEPrescription({
          tenant: tenantId,
          appointment: selectedAppointmentId || null,
          patient: patId,
          doctor_user: docId,
          chief_complaints: cleanedComplaints,
          diagnosis: resolvedDiagnosis,
          general_advice: combinedAdvice,
          next_visit_date: nextVisit,
          reference_code: referenceNo.trim(),
          patient_age: patientAgeText.trim(),
          patient_weight: patientWeightText.trim(),
          doctor_header_note: doctorHeaderLines.trim(),
          follow_up_note: followUpText.trim(),
          notepad_meta,
          items: cleanedItems,
          tests: cleanedTests,
        }).unwrap();
        toast.success(`Digital E-Prescription issued for ${created.patient_name} & synced!`);
        onSaved?.(created);
      }
    } catch {
      toast.error('Could not save prescription. Please check all fields.');
    }
  };

  const handleDeleteErx = async () => {
    if (!editingErx) return;
    try {
      await deleteEPrescription(editingErx.id).unwrap();
      toast.success('Prescription deleted.');
      onDeleted?.(editingErx.id);
      setPages([newPadPage()]);
      setActivePageIdx(0);
    } catch {
      toast.error('Failed to delete prescription.');
    }
  };

  const isSaving = isCreating || isUpdating;
  const hasAnyVitals = Boolean(
    vitalsBp.trim() || vitalsPulse.trim() || vitalsTemp.trim() || vitalsSpo2.trim()
  );
  const hasAnyComplaints = complaints.some((c) => c.trim().length > 0);
  const hasAnyInvestigations = investigations.some((t) => t.test_name.trim().length > 0);

  return (
    <div className="flex h-full min-h-0 flex-col gap-2 print:block print:h-auto">
      {/* Slim Doctor Clinical Control Toolbar (hidden when printing) */}
      <div className="print:hidden shrink-0 mx-auto w-full max-w-[1220px] space-y-1.5 rounded-xl border border-slate-200/90 bg-white px-3 py-1.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant={editingErx ? 'warning' : 'info'} className="px-2 py-0.5 text-[10.5px]">
              {editingErx ? 'Editing E-Rx' : 'New Pad'}
            </Badge>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10.5px] font-semibold text-slate-400">Templates:</span>
              {CLINICAL_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.key}
                  type="button"
                  onClick={() => handleApplyTemplate(tpl)}
                  className="cursor-pointer rounded-full border border-indigo-200/80 bg-indigo-50/70 px-2 py-0.5 text-[10.5px] font-medium text-indigo-700 transition hover:bg-indigo-100 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300"
                >
                  {tpl.label}
                </button>
              ))}
            </div>
            {activePatient && (
              <Badge
                variant={hasRealAllergies ? 'danger' : 'success'}
                className="px-2 py-0.5 text-[10.5px]"
              >
                Allergy: {hasRealAllergies ? rawAllergies : 'None'}
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Multi-Page Switcher Pills */}
            <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800/70">
              {pages.map((pg, pIdx) => {
                const isActive = pIdx === activePageIdx;
                return (
                  <div
                    key={pg.uid}
                    className={`inline-flex items-center rounded-md text-xs font-semibold transition ${
                      isActive
                        ? 'bg-purple-600 text-white shadow-2xs'
                        : 'text-slate-600 hover:bg-white hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-900'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActivePageIdx(pIdx);
                        setCatalogPickerForUid(null);
                        setFocusedMedUid(null);
                      }}
                      className="cursor-pointer px-2 py-1"
                    >
                      Page {pIdx + 1}
                    </button>
                    {pages.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove Page ${pIdx + 1}`}
                        onClick={() => handleRemovePage(pIdx)}
                        className={`mr-1 cursor-pointer rounded p-0.5 transition ${
                          isActive
                            ? 'text-purple-100 hover:bg-purple-500 hover:text-white'
                            : 'text-slate-400 hover:text-rose-600'
                        }`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 border-purple-200 bg-purple-50/70 px-2.5 text-xs font-semibold text-purple-700 hover:bg-purple-100"
              onClick={handleAddNewPage}
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              Add New Page
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 px-2.5 text-xs"
              onClick={() => window.print()}
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF {pages.length > 1 ? `(${pages.length}p)` : ''}
            </Button>
            {editingErx && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isDeleting}
                onClick={handleDeleteErx}
                className="h-8 border-rose-200 px-2.5 text-xs text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isDeleting ? 'Deleting...' : 'Delete'}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              disabled={isSaving}
              onClick={handleSave}
              className="h-8 bg-purple-600 px-3 text-xs font-semibold text-white shadow-sm hover:bg-purple-500"
            >
              <Save className="h-3.5 w-3.5" />
              {isSaving ? 'Saving...' : editingErx ? 'Update Prescription' : 'Save & Issue E-Rx'}
            </Button>
          </div>
        </div>

        {/* Live Clinical Allergy Conflict Alert */}
        {allergyConflicts.length > 0 && (
          <div className="flex items-center gap-2 rounded-lg border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-100">
            <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-rose-600" />
            <p className="truncate">
              <strong>Drug Allergy Conflict Detected:</strong> Prescribed medicines match reported
              patient allergies (<span className="font-semibold">{allergyConflicts.join(', ')}</span>).
            </p>
          </div>
        )}
      </div>

      {/* ============================================================
          AUTHENTIC REAL-PRESCRIPTION A4 PAPER SHEET (INTERACTIVE ON SCREEN)
         ============================================================ */}
      <div className="prescription-pad-sheet print:hidden mx-auto flex w-full max-w-[1220px] flex-1 min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-300/90 bg-white text-slate-900 shadow-[0_16px_40px_-14px_rgba(15,23,42,0.22)]">
        {/* Authentic Double Header Clinical Accent Rule */}
        <div className="h-1.5 w-full shrink-0 bg-gradient-to-r from-indigo-900 via-purple-700 to-teal-500" />
        <div className="h-px w-full shrink-0 bg-teal-400/70" />

        {/* CHAMBER LETTERHEAD & PATIENT DEMOGRAPHICS */}
        <div className="shrink-0 px-5 pt-2.5 pb-2 sm:px-8 print:px-0 print:pt-2 print:pb-2">
          <div className="rx-print-header flex flex-col justify-between gap-3 border-b border-slate-200 pb-2 sm:flex-row sm:items-start print:flex-row print:items-start">
            <div className="flex flex-1 items-start gap-2.5">
              <div className="mt-0.5 hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80 sm:flex print:flex">
                <Stethoscope className="h-4.5 w-4.5" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <input
                  type="text"
                  aria-label="Doctor Name"
                  value={doctorTitle}
                  onChange={(e) => setDoctorTitle(e.target.value)}
                  placeholder="Dr. Md. Mahmudul Islam"
                  className="w-full rounded px-1 py-0 font-display text-lg font-bold tracking-tight text-slate-950 transition-colors hover:bg-slate-50 focus:bg-purple-50/40 focus:outline-none sm:text-xl print:placeholder:text-transparent"
                />
                <textarea
                  aria-label="Doctor Qualifications and Chamber Details"
                  rows={2}
                  value={doctorHeaderLines}
                  onChange={(e) => setDoctorHeaderLines(e.target.value)}
                  placeholder={'MBBS, BCS (Health)\nFCPS (Medicine) — Dhaka Medical College Hospital'}
                  className="print:hidden w-full resize-none rounded px-1 py-0 text-[11.5px] leading-[1.35] text-slate-600 transition-colors hover:bg-slate-50 focus:bg-purple-50/40 focus:outline-none"
                />
                <p className="hidden whitespace-pre-line px-1 text-[11.5px] leading-[1.4] text-slate-600 print:block">
                  {doctorHeaderLines}
                </p>
              </div>
            </div>

            <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50/85 px-3 py-1.5 text-[11.5px] text-slate-700 sm:min-w-[210px]">
              <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
                <span className="font-semibold text-slate-500">Date:</span>
                <input
                  type="text"
                  aria-label="Prescription Date"
                  value={dateText}
                  onChange={(e) => setDateText(e.target.value)}
                  className="w-full min-w-0 rounded px-1 py-0 text-right font-medium text-slate-900 transition-colors hover:bg-white focus:bg-white focus:outline-none print:placeholder:text-transparent"
                />
                <span className="font-semibold text-slate-500">Rx Ref:</span>
                <input
                  type="text"
                  aria-label="Prescription Reference"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  className="w-full min-w-0 rounded px-1 py-0 text-right font-mono text-[11.5px] font-bold text-indigo-700 transition-colors hover:bg-white focus:bg-white focus:outline-none print:placeholder:text-transparent"
                />
              </div>
            </div>
          </div>

          {/* RULED REAL-PRESCRIPTION PATIENT DEMOGRAPHICS BAR */}
          <div className="rx-print-patient-bar mt-2 grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/75 px-3 py-1.5 sm:grid-cols-12 print:grid-cols-12">
            <div className="rx-print-patient-name col-span-2 sm:col-span-4 print:col-span-4">
              <div className="flex items-center justify-between gap-1.5">
                <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                  Patient Name
                </span>
                {!editingErx && patients.length > 1 && (
                  <select
                    aria-label="Switch patient"
                    value={selectedPatientId}
                    onChange={(e) => setSelectedPatientId(e.target.value)}
                    className="print:hidden max-w-[130px] cursor-pointer truncate rounded border border-slate-200/90 bg-white px-1.5 py-0 text-[10px] font-medium text-purple-700 focus:border-purple-400 focus:outline-none"
                  >
                    {patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.full_name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <input
                type="text"
                aria-label="Patient Name on Notepad"
                value={patientNameText}
                onChange={(e) => setPatientNameText(e.target.value)}
                placeholder="Full name"
                className="w-full border-b border-slate-200 bg-transparent px-0.5 py-0 text-[13px] font-semibold text-slate-950 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>
            <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Sex
              </span>
              <input
                type="text"
                aria-label="Gender"
                value={patientGenderText}
                onChange={(e) => setPatientGenderText(e.target.value)}
                placeholder="Male"
                className="w-full border-b border-slate-200 bg-transparent px-0.5 py-0 text-[12.5px] font-medium text-slate-800 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>
            <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Age
              </span>
              <input
                type="text"
                aria-label="Age"
                value={patientAgeText}
                onChange={(e) => setPatientAgeText(e.target.value)}
                placeholder="24y"
                className="w-full border-b border-slate-200 bg-transparent px-0.5 py-0 text-[12.5px] font-medium text-slate-800 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>
            <div className="rx-print-patient-col sm:col-span-2 print:col-span-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Weight
              </span>
              <input
                type="text"
                aria-label="Weight"
                value={patientWeightText}
                onChange={(e) => setPatientWeightText(e.target.value)}
                placeholder="65 kg"
                className="w-full border-b border-slate-200 bg-transparent px-0.5 py-0 text-[12.5px] font-medium text-slate-800 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>
            <div className="rx-print-patient-col col-span-2 sm:col-span-2 print:col-span-2">
              <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Blood
              </span>
              <input
                type="text"
                aria-label="Blood Group"
                value={patientBloodText}
                onChange={(e) => setPatientBloodText(e.target.value)}
                placeholder="O+"
                className="w-full border-b border-slate-200 bg-transparent px-0.5 py-0 text-[12.5px] font-semibold text-rose-700 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>
          </div>
        </div>

        {/* MAIN TWO-COLUMN CLINICAL BODY */}
        <div className="rx-print-body flex-1 min-h-0 grid gap-5 overflow-hidden px-5 py-2 sm:px-8 md:grid-cols-12 print:flex print:flex-row print:gap-5 print:px-0 print:py-2 print:overflow-visible">
          {/* LEFT COLUMN: C/C, O/E Vitals, Dx, Ix & Advice */}
          <div className="rx-print-left flex min-h-0 flex-col justify-between gap-1.5 overflow-hidden md:col-span-4 md:border-r md:border-slate-300/80 md:pr-5 print:w-[34%] print:shrink-0 print:justify-start print:gap-3 print:overflow-visible print:border-r print:border-slate-300 print:pr-5">
            {/* C/C (Chief Complaints) */}
            <div className={!hasAnyComplaints ? 'print:hidden' : ''}>
              <div className="mb-1 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-[12px] font-bold text-slate-950">
                  <span className="h-1.5 w-1.5 rounded-full bg-purple-600 print:hidden" />
                  C/C (Chief Complaints):
                </h3>
                <button
                  type="button"
                  onClick={() => setComplaints((prev) => [...prev, ''])}
                  className="print:hidden inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-purple-600 hover:bg-purple-50"
                >
                  <Plus className="h-3 w-3" />
                  Add
                </button>
              </div>
              <ul className="space-y-0.5">
                {complaints.map((line, idx) => (
                  <li
                    key={idx}
                    className={`group flex items-center gap-1.5 ${!line.trim() ? 'print:hidden' : ''}`}
                  >
                    <span className="text-xs leading-none text-slate-500">•</span>
                    <input
                      type="text"
                      value={line}
                      onChange={(e) =>
                        setComplaints((prev) =>
                          prev.map((c, i) => (i === idx ? e.target.value : c))
                        )
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setComplaints((prev) => {
                            const next = [...prev];
                            next.splice(idx + 1, 0, '');
                            return next;
                          });
                        } else if (e.key === 'Backspace' && !line && complaints.length > 1) {
                          e.preventDefault();
                          setComplaints((prev) => prev.filter((_, i) => i !== idx));
                        }
                      }}
                      placeholder="Write complaint..."
                      className="min-w-0 flex-1 border-b border-transparent px-1 py-0 text-[12px] text-slate-800 hover:border-slate-200 focus:border-purple-400 focus:bg-purple-50/30 focus:outline-none print:placeholder:text-transparent"
                    />
                    {complaints.length > 1 && (
                      <button
                        type="button"
                        aria-label="Delete complaint"
                        onClick={() =>
                          setComplaints((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="print:hidden cursor-pointer rounded p-0.5 text-slate-400 opacity-0 transition-opacity hover:text-rose-600 group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="print:hidden mt-1 flex flex-wrap gap-1">
                {COMPLAINT_PRESETS.slice(0, 5).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setComplaints((prev) => {
                        const filled = prev.filter((c) => c.trim().length > 0);
                        if (filled.some((c) => c.toLowerCase() === preset.toLowerCase())) {
                          return prev;
                        }
                        return [...filled, preset];
                      })
                    }
                    className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0 text-[9.5px] font-medium text-slate-600 transition-colors hover:border-purple-300 hover:bg-purple-50 hover:text-purple-700"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <div className={`border-t border-slate-200/70 ${!hasAnyVitals ? 'print:hidden' : ''}`} />

            {/* O/E (On Examination / Vitals) */}
            <div className={!hasAnyVitals ? 'print:hidden' : ''}>
              <h3 className="mb-1 flex items-center gap-1.5 font-display text-[12px] font-bold text-slate-950">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 print:hidden" />
                O/E (Vitals &amp; Exam):
              </h3>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <label className="flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200/70 print:bg-transparent print:ring-0">
                  <span className="font-semibold text-slate-500">BP:</span>
                  <input
                    type="text"
                    value={vitalsBp}
                    onChange={(e) => setVitalsBp(e.target.value)}
                    placeholder="120/80"
                    className="w-full min-w-0 bg-transparent font-mono font-semibold text-slate-900 focus:outline-none print:placeholder:text-transparent"
                  />
                </label>
                <label className="flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200/70 print:bg-transparent print:ring-0">
                  <span className="font-semibold text-slate-500">Pulse:</span>
                  <input
                    type="text"
                    value={vitalsPulse}
                    onChange={(e) => setVitalsPulse(e.target.value)}
                    placeholder="78/min"
                    className="w-full min-w-0 bg-transparent font-mono font-semibold text-slate-900 focus:outline-none print:placeholder:text-transparent"
                  />
                </label>
                <label className="flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200/70 print:bg-transparent print:ring-0">
                  <span className="font-semibold text-slate-500">Temp:</span>
                  <input
                    type="text"
                    value={vitalsTemp}
                    onChange={(e) => setVitalsTemp(e.target.value)}
                    placeholder="98.6°F"
                    className="w-full min-w-0 bg-transparent font-mono font-semibold text-slate-900 focus:outline-none print:placeholder:text-transparent"
                  />
                </label>
                <label className="flex items-center gap-1 rounded-md bg-slate-50 px-2 py-0.5 ring-1 ring-slate-200/70 print:bg-transparent print:ring-0">
                  <span className="font-semibold text-slate-500">SpO₂:</span>
                  <input
                    type="text"
                    value={vitalsSpo2}
                    onChange={(e) => setVitalsSpo2(e.target.value)}
                    placeholder="98%"
                    className="w-full min-w-0 bg-transparent font-mono font-semibold text-slate-900 focus:outline-none print:placeholder:text-transparent"
                  />
                </label>
              </div>
            </div>

            <div className={`border-t border-slate-200/70 ${!diagnosis.trim() ? 'print:hidden' : ''}`} />

            {/* Dx (Diagnosis) */}
            <div className={!diagnosis.trim() ? 'print:hidden' : ''}>
              <label className="flex items-center gap-1.5 font-display text-[12px] font-bold text-slate-950">
                <span className="h-1.5 w-1.5 rounded-full bg-teal-500 print:hidden" />
                Dx (Diagnosis):
              </label>
              <input
                type="text"
                value={diagnosis}
                onChange={(e) => setDiagnosis(e.target.value)}
                placeholder="Write clinical diagnosis..."
                className="mt-0.5 w-full border-b border-slate-200 bg-transparent px-1 py-0.5 text-[12px] font-semibold text-slate-900 hover:bg-slate-50 focus:border-purple-500 focus:bg-white focus:outline-none print:border-transparent print:placeholder:text-transparent"
              />
            </div>

            <div className={`border-t border-slate-200/70 ${!hasAnyInvestigations ? 'print:hidden' : ''}`} />

            {/* Ix (Investigation / Lab Tests) */}
            <div className={!hasAnyInvestigations ? 'print:hidden' : ''}>
              <div className="mb-1 flex items-center justify-between">
                <h3 className="flex items-center gap-1.5 font-display text-[12px] font-bold text-slate-950">
                  <span className="h-1.5 w-1.5 rounded-full bg-indigo-500 print:hidden" />
                  Ix (Investigation):
                </h3>
                <button
                  type="button"
                  onClick={() => setInvestigations((prev) => [...prev, newInvestigationRow()])}
                  className="print:hidden inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-purple-600 hover:bg-purple-50"
                >
                  <Plus className="h-3 w-3" />
                  Add
                </button>
              </div>
              <ul className="space-y-0.5">
                {investigations.map((inv, idx) => (
                  <li
                    key={inv.uid}
                    className={`group flex items-start gap-1.5 ${!inv.test_name.trim() ? 'print:hidden' : ''}`}
                  >
                    <span className="mt-1 text-xs leading-none text-slate-500">•</span>
                    <div className="min-w-0 flex-1">
                      <input
                        type="text"
                        value={inv.test_name}
                        onChange={(e) =>
                          setInvestigations((prev) =>
                            prev.map((row) =>
                              row.uid === inv.uid ? { ...row, test_name: e.target.value } : row
                            )
                          )
                        }
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            setInvestigations((prev) => {
                              const next = [...prev];
                              next.splice(idx + 1, 0, newInvestigationRow());
                              return next;
                            });
                          } else if (
                            e.key === 'Backspace' &&
                            !inv.test_name &&
                            investigations.length > 1
                          ) {
                            e.preventDefault();
                            setInvestigations((prev) => prev.filter((r) => r.uid !== inv.uid));
                          }
                        }}
                        placeholder="e.g. CBC with ESR / Dengue NS1 Ag"
                        className="w-full border-b border-transparent px-1 py-0 text-[12px] text-slate-800 hover:border-slate-200 focus:border-purple-400 focus:bg-purple-50/30 focus:outline-none print:placeholder:text-transparent"
                      />
                      <input
                        type="text"
                        value={inv.instructions}
                        onChange={(e) =>
                          setInvestigations((prev) =>
                            prev.map((row) =>
                              row.uid === inv.uid
                                ? { ...row, instructions: e.target.value }
                                : row
                            )
                          )
                        }
                        placeholder="Note (e.g. Fasting 12h)"
                        className={`w-full px-1 text-[10.5px] text-slate-500 focus:bg-purple-50/30 focus:outline-none print:placeholder:text-transparent ${
                          inv.instructions
                            ? 'block'
                            : 'hidden group-hover:block group-focus-within:block print:hidden'
                        }`}
                      />
                    </div>
                    {investigations.length > 1 && (
                      <button
                        type="button"
                        aria-label="Delete investigation"
                        onClick={() =>
                          setInvestigations((prev) => prev.filter((r) => r.uid !== inv.uid))
                        }
                        className="print:hidden mt-0.5 cursor-pointer rounded p-0.5 text-slate-400 opacity-0 transition-opacity hover:text-rose-600 group-hover:opacity-100"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
              <div className="print:hidden mt-1 flex flex-wrap gap-1">
                {INVESTIGATION_PRESETS.slice(0, 5).map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() =>
                      setInvestigations((prev) => {
                        const filled = prev.filter((t) => t.test_name.trim().length > 0);
                        if (
                          filled.some((t) => t.test_name.toLowerCase() === preset.toLowerCase())
                        ) {
                          return prev;
                        }
                        return [...filled, newInvestigationRow(preset, '')];
                      })
                    }
                    className="cursor-pointer rounded-full border border-slate-200 bg-slate-50 px-1.5 py-0 text-[9.5px] font-medium text-slate-600 transition-colors hover:border-indigo-300 hover:bg-indigo-50 hover:text-indigo-700"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Clinical Advice Card */}
            <div
              className={`space-y-1 rounded-xl border border-slate-200/70 bg-slate-50/60 p-2 print:border-0 print:bg-transparent print:p-0 ${
                !generalAdvice.trim() ? 'print:hidden' : ''
              }`}
            >
              <label className="font-display block text-[11.5px] font-bold text-slate-900">
                Advice / উপদেশ:
              </label>
              <textarea
                rows={2}
                value={generalAdvice}
                onChange={(e) => setGeneralAdvice(e.target.value)}
                placeholder="পূর্ণ বিশ্রাম নিন, প্রচুর পানি খাবেন..."
                className="print:hidden w-full resize-none rounded bg-transparent px-1 py-0 text-[11.5px] leading-snug text-slate-700 hover:bg-white focus:bg-white focus:outline-none"
              />
              <p className="hidden whitespace-pre-line px-1 text-[11.5px] leading-snug text-slate-700 print:block">
                {generalAdvice}
              </p>
              <div className="print:hidden flex flex-wrap gap-1">
                {ADVICE_PRESETS.slice(0, 3).map((adv) => (
                  <button
                    key={adv}
                    type="button"
                    onClick={() =>
                      setGeneralAdvice((prev) => {
                        if (prev.toLowerCase().includes(adv.toLowerCase())) return prev;
                        return prev.trim() ? `${prev.trim()}\n${adv}` : adv;
                      })
                    }
                    className="cursor-pointer rounded-full border border-slate-200 bg-white px-1.5 py-0 text-[9.5px] font-medium text-slate-600 hover:border-teal-300 hover:bg-teal-50 hover:text-teal-800"
                  >
                    + {adv}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Iconic Rx Symbol + Medicine Lines + Quick Search & Add Medicine Row */}
          <div className="rx-print-right flex min-h-0 flex-col overflow-hidden md:col-span-8 print:flex-1 print:min-w-0 print:justify-between print:overflow-visible">
            {/* Sleek Single-Row Rx Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-200 pb-1.5">
              <div className="flex items-center gap-2">
                <svg
                  aria-label="Rx"
                  viewBox="0 0 44 44"
                  fill="none"
                  className="h-7 w-7 text-slate-950"
                >
                  <path
                    d="M9 32V9h10.2c4.4 0 7.3 2.5 7.3 6.3 0 3.3-2.1 5.6-5.6 6.2L35 37M18.2 21.5L35 37M20.5 37L34.5 22.5"
                    stroke="currentColor"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                <span className="print:hidden rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
                  {totalNonEmptyMedsCount} Med(s){pages.length > 1 ? ` · Page ${activePageIdx + 1}` : ''}
                </span>
              </div>
            </div>

            {/* Medicine Lines (expands cleanly; absorbs overflow only if many meds added) */}
            <div className="flex-1 min-h-0 overflow-y-auto pr-1 print:overflow-visible">
              <div className="divide-y divide-dashed divide-slate-200/90">
                {medRows.map((row, idx) => {
                  const rowConflicts =
                    hasRealAllergies && row.medicine_name_text.trim()
                      ? detectAllergyConflicts(rawAllergies, [row.medicine_name_text])
                      : [];

                  return (
                    <div
                      key={row.uid}
                      onFocus={() => setFocusedMedUid(row.uid)}
                      className={`group relative px-1.5 py-2 transition-colors print:px-0 print:py-2 ${
                        !row.medicine_name_text.trim() ? 'print:hidden ' : ''
                      }${
                        rowConflicts.length > 0
                          ? 'rounded-xl bg-rose-50/70 ring-1 ring-rose-200'
                          : 'hover:bg-slate-50/70'
                      }`}
                    >
                      <div className="flex items-start gap-2">
                        <span className="mt-0.5 w-5 shrink-0 text-[14px] font-bold text-slate-900">
                          {medNumberOffset + idx + 1}.
                        </span>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              aria-label={`Medicine ${idx + 1} name`}
                              value={row.medicine_name_text}
                              onChange={(e) =>
                                handleMedicineChange(row.uid, {
                                  medicine_name_text: e.target.value,
                                })
                              }
                              placeholder="Tab. / Cap. Medicine Name Strength (Generic Name)"
                              className="min-w-0 flex-1 rounded px-1 py-0 text-[14.5px] font-bold text-slate-950 hover:bg-white focus:bg-purple-50/40 focus:outline-none print:placeholder:text-transparent"
                            />
                            {rowConflicts.length > 0 && (
                              <Badge variant="danger" className="print:hidden shrink-0 text-[10px]">
                                Allergy Risk
                              </Badge>
                            )}
                            <button
                              type="button"
                              title="Pick from pharmacy catalog"
                              onClick={() => {
                                setCatalogSearch('');
                                setCatalogPickerForUid((prev) =>
                                  prev === row.uid ? null : row.uid
                                );
                              }}
                              className={`print:hidden inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                                row.medicine
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-slate-200 bg-white text-slate-600 hover:border-purple-300 hover:text-purple-700'
                              }`}
                            >
                              <Pill className="h-3 w-3" />
                              {row.medicine ? 'Linked SKU' : 'Catalog'}
                            </button>
                            {medRows.length > 1 && (
                              <button
                                type="button"
                                aria-label={`Delete medicine ${idx + 1}`}
                                onClick={() =>
                                  setMedRows((prev) => prev.filter((r) => r.uid !== row.uid))
                                }
                                className="print:hidden shrink-0 cursor-pointer rounded p-1 text-slate-400 opacity-60 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>

                          {catalogPickerForUid === row.uid && (
                            <div className="print:hidden space-y-1.5 rounded-xl border border-purple-200 bg-purple-50/50 p-2">
                              <input
                                type="text"
                                value={catalogSearch}
                                onChange={(e) => setCatalogSearch(e.target.value)}
                                placeholder="Filter pharmacy medicines by brand or generic..."
                                className="h-7 w-full rounded-lg border border-purple-200 bg-white px-2.5 text-xs text-slate-800 focus:border-purple-500 focus:outline-none"
                              />
                              <div className="grid max-h-32 grid-cols-1 gap-1 overflow-y-auto sm:grid-cols-2">
                                {medicines
                                  .filter((m) => {
                                    const q = catalogSearch.trim().toLowerCase();
                                    if (!q) return true;
                                    return `${m.brand_name} ${m.generic_name} ${m.strength}`
                                      .toLowerCase()
                                      .includes(q);
                                  })
                                  .slice(0, 12)
                                  .map((m) => (
                                    <button
                                      key={m.id}
                                      type="button"
                                      onClick={() => {
                                        handleMedicineChange(row.uid, {
                                          medicine: m.id,
                                          medicine_name_text: `${m.dosage_form ? `${m.dosage_form}. ` : ''}${m.brand_name} ${m.strength} (${m.generic_name})`,
                                        });
                                        setCatalogPickerForUid(null);
                                      }}
                                      className="flex cursor-pointer items-center justify-between rounded-lg border border-transparent bg-white px-2 py-1 text-left text-[11px] text-slate-800 hover:border-purple-300 hover:bg-purple-50"
                                    >
                                      <span className="truncate font-semibold">
                                        {m.brand_name} {m.strength}
                                      </span>
                                      <span className="ml-2 truncate text-[10px] text-slate-500">
                                        {m.generic_name}
                                      </span>
                                    </button>
                                  ))}
                              </div>
                            </div>
                          )}

                          {/* Sub-row: Dosage — Instruction — Duration — Qty */}
                          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-700">
                            <input
                              type="text"
                              aria-label={`Medicine ${idx + 1} schedule`}
                              value={row.dosage_schedule}
                              onChange={(e) =>
                                handleMedicineChange(row.uid, {
                                  dosage_schedule: e.target.value,
                                })
                              }
                              placeholder="1+0+1"
                              className="w-16 rounded-md bg-slate-100/80 px-2 py-0.5 text-center font-mono text-[12px] font-semibold text-slate-900 hover:bg-slate-200/70 focus:bg-purple-50 focus:outline-none print:w-14 print:bg-transparent print:px-0 print:text-left print:font-sans print:font-medium print:placeholder:text-transparent"
                            />
                            <span className="text-slate-300">—</span>
                            <input
                              type="text"
                              aria-label={`Medicine ${idx + 1} instruction`}
                              value={row.meal_instruction}
                              onChange={(e) =>
                                handleMedicineChange(row.uid, {
                                  meal_instruction: e.target.value,
                                })
                              }
                              placeholder="খাওয়ার পরে / After meal"
                              className="min-w-[165px] flex-1 rounded-md bg-slate-100/80 px-2 py-0.5 text-[12.5px] text-slate-700 hover:bg-slate-200/70 focus:bg-purple-50 focus:outline-none print:min-w-0 print:bg-transparent print:px-0 print:placeholder:text-transparent"
                            />
                            <span className="text-slate-300">—</span>
                            <input
                              type="text"
                              aria-label={`Medicine ${idx + 1} duration`}
                              value={row.duration_text}
                              onChange={(e) =>
                                handleMedicineChange(row.uid, {
                                  duration_text: e.target.value,
                                })
                              }
                              placeholder="7 days"
                              className="w-20 rounded-md bg-slate-100/80 px-2 py-0.5 text-center text-[12px] font-medium text-slate-800 hover:bg-slate-200/70 focus:bg-purple-50 focus:outline-none print:w-16 print:bg-transparent print:px-0 print:text-left print:placeholder:text-transparent"
                            />
                            <label className="print:hidden inline-flex items-center gap-1 rounded-md border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] text-slate-500">
                              <span>Qty</span>
                              <input
                                type="number"
                                min={1}
                                value={row.total_quantity}
                                onChange={(e) =>
                                  handleMedicineChange(row.uid, {
                                    total_quantity: Math.max(
                                      1,
                                      Number.parseInt(e.target.value, 10) || 1
                                    ),
                                  })
                                }
                                className="w-9 bg-transparent text-center font-mono font-semibold text-slate-900 focus:outline-none"
                              />
                            </label>
                          </div>

                          {/* Focused Quick Presets */}
                          {focusedMedUid === row.uid && (
                            <div className="print:hidden flex flex-wrap items-center gap-1 pt-0.5">
                              {['1+0+1', '1+1+1', '0+0+1', '1+0+0', '0+1+0', 'SOS'].map(
                                (sched) => (
                                  <button
                                    key={sched}
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() =>
                                      handleMedicineChange(row.uid, { dosage_schedule: sched })
                                    }
                                    className="cursor-pointer rounded bg-purple-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-purple-700 hover:bg-purple-100"
                                  >
                                    {sched}
                                  </button>
                                )
                              )}
                              {[
                                'খাওয়ার ১৫ মিনিট আগে',
                                'খাওয়ার পরে',
                                'রাতে শোয়ার আগে',
                                'After meal',
                              ].map((instr) => (
                                <button
                                  key={instr}
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() =>
                                    handleMedicineChange(row.uid, { meal_instruction: instr })
                                  }
                                  className="cursor-pointer rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-200"
                                >
                                  {instr}
                                </button>
                              ))}
                              {['3 days', '5 days', '7 days', '14 days', '30 days'].map(
                                (dur) => (
                                  <button
                                    key={dur}
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() =>
                                      handleMedicineChange(row.uid, { duration_text: dur })
                                    }
                                    className="cursor-pointer rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-medium text-indigo-700 hover:bg-indigo-100"
                                  >
                                    {dur}
                                  </button>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Quick Search & Add Medicine side-by-side directly underneath the last added medicine */}
              <div className="print:hidden flex items-center gap-2 pt-2.5 pb-1">
                <div className="relative min-w-0 flex-1">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-4 w-4 text-purple-600" />
                  <input
                    type="text"
                    value={quickMedSearch}
                    onChange={(e) => setQuickMedSearch(e.target.value)}
                    placeholder="Quick search & add medicine from stock (e.g. Napa, Sergel, Monas)..."
                    className="h-9 w-full rounded-lg border border-purple-200/80 bg-purple-50/40 pr-8 pl-8 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-purple-500 focus:bg-white focus:outline-none"
                  />
                  {quickMedSearch && (
                    <button
                      type="button"
                      aria-label="Clear quick medicine search"
                      onClick={() => setQuickMedSearch('')}
                      className="absolute top-2.5 right-2.5 cursor-pointer text-slate-400 hover:text-slate-700"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}

                  {quickMedSuggestions.length > 0 && (
                    <div
                      className={`absolute right-0 left-0 z-30 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl ${
                        medRows.length >= 3 ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                      }`}
                    >
                      {quickMedSuggestions.map((m) => {
                        const statusColor =
                          m.stock_status === 'IN_STOCK'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : m.stock_status === 'LOW_STOCK'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200';
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => handleQuickAddMedicine(m)}
                            className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs transition hover:bg-purple-50"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-slate-900">
                                {m.dosage_form ? `${m.dosage_form}. ` : ''}
                                {m.brand_name} {m.strength}
                              </p>
                              <p className="truncate text-[11px] text-slate-500">
                                {m.generic_name} {m.manufacturer ? `· ${m.manufacturer}` : ''}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${statusColor}`}
                            >
                              {m.total_available_qty ?? 0} in stock
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setMedRows((prev) => [...prev, newMedicineRow()])}
                  className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-dashed border-purple-300 bg-purple-50/80 px-3.5 text-xs font-semibold text-purple-700 transition-colors hover:border-purple-400 hover:bg-purple-100"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Medicine
                </button>
              </div>
            </div>

            {/* Follow-up & Verified Doctor Signature + QR Row */}
            <div className="rx-print-sign-row shrink-0 mt-1.5 flex flex-col justify-between gap-3 border-t border-slate-200 pt-2 sm:flex-row sm:items-end print:flex-row print:items-end">
              <div className="space-y-1 rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2 print:border-0 print:bg-transparent print:p-0">
                <div className="flex items-center gap-1.5 text-[12.5px]">
                  <span className="font-display font-bold text-slate-950">
                    Follow-up / পরবর্তী সাক্ষাৎ:
                  </span>
                  <input
                    type="text"
                    aria-label="Follow-up within"
                    value={followUpText}
                    onChange={(e) => setFollowUpText(e.target.value)}
                    placeholder="3 Days"
                    className="w-32 rounded bg-transparent px-1 py-0 text-[12.5px] font-semibold text-indigo-800 hover:bg-white focus:bg-white focus:outline-none print:text-slate-900 print:placeholder:text-transparent"
                  />
                </div>
                <div className="print:hidden flex flex-wrap gap-1">
                  {['3 Days', '7 Days', '14 Days', '1 Month', 'With Lab Reports'].map((fu) => (
                    <button
                      key={fu}
                      type="button"
                      onClick={() => setFollowUpText(fu)}
                      className="cursor-pointer rounded bg-white/90 px-1.5 py-0 text-[9.5px] font-medium text-indigo-700 ring-1 ring-indigo-200/70 hover:bg-indigo-100"
                    >
                      {fu}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-end gap-3 self-end">
                <div className="text-right">
                  <p className="font-serif text-sm italic text-indigo-900/80">
                    {doctorTitle || 'Prescribing Doctor'}
                  </p>
                  <div className="mt-0.5 mb-0.5 ml-auto w-36 border-b border-slate-400" />
                  <p className="font-display text-[11px] font-bold text-slate-900">
                    {doctorTitle || 'Prescribing Doctor'}
                  </p>
                  <p className="text-[9.5px] text-slate-500">Verified Digital Signature</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-white p-1">
                  <QRCodeSVG value={`ERX:${referenceNo || 'DRAFT'}`} size={42} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* BOTTOM FOOTER BAR */}
        <div className="shrink-0 flex items-center justify-between border-t border-slate-200 bg-slate-50/80 px-5 py-1.5 text-[11px] text-slate-600 sm:px-8 print:px-0">
          <input
            type="text"
            aria-label="Prescription Footer Branding"
            value={footerText}
            onChange={(e) => setFooterText(e.target.value)}
            className="w-80 rounded bg-transparent px-1 py-0 text-[11px] font-bold text-slate-900 hover:bg-white focus:bg-white focus:outline-none"
          />
          <span className="font-medium text-slate-500">
            Page {activePageIdx + 1} of {pages.length}
          </span>
        </div>
      </div>

      {/* ============================================================
          DEDICATED MULTI-PAGE A4 PRINT VIEW (ALL PAGES STACKED FOR PRINT)
         ============================================================ */}
      <div className="hidden print:block">
        {pages.map((page, pageIdx) => {
          const pageComplaints = page.complaints.map((c) => c.trim()).filter(Boolean);
          const pageVitals = [
            page.vitalsBp.trim() ? { label: 'BP', val: page.vitalsBp.trim() } : null,
            page.vitalsPulse.trim() ? { label: 'Pulse', val: page.vitalsPulse.trim() } : null,
            page.vitalsTemp.trim() ? { label: 'Temp', val: page.vitalsTemp.trim() } : null,
            page.vitalsSpo2.trim() ? { label: 'SpO₂', val: page.vitalsSpo2.trim() } : null,
          ].filter((v): v is { label: string; val: string } => Boolean(v));
          const pageTests = page.investigations.filter((t) => t.test_name.trim().length > 0);
          const pageMeds = page.medRows.filter((m) => m.medicine_name_text.trim().length > 0);
          const pageMedStart = pages
            .slice(0, pageIdx)
            .reduce(
              (sum, p) => sum + p.medRows.filter((m) => m.medicine_name_text.trim().length > 0).length,
              0
            );
          const hasLeftContent =
            pageComplaints.length > 0 ||
            pageVitals.length > 0 ||
            Boolean(page.diagnosis.trim()) ||
            pageTests.length > 0 ||
            Boolean(page.generalAdvice.trim());

          return (
            <div key={page.uid} className="rx-print-page bg-white text-slate-900">
              <div>
                <div className="h-1.5 w-full bg-gradient-to-r from-indigo-900 via-purple-700 to-teal-500" />
                <div className="h-px w-full bg-teal-400/70" />

                <div className="pt-2.5 pb-2">
                  <div className="rx-print-header border-b border-slate-200 pb-2">
                    <div className="flex flex-1 items-start gap-2.5">
                      <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/80">
                        <Stethoscope className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="px-1 font-display text-xl font-bold tracking-tight text-slate-950">
                          {doctorTitle || 'Prescribing Doctor'}
                        </p>
                        <p className="whitespace-pre-line px-1 text-[11.5px] leading-[1.4] text-slate-600">
                          {doctorHeaderLines}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 rounded-xl border border-slate-200 bg-slate-50/85 px-3 py-1.5 text-[11.5px] text-slate-700 min-w-[210px]">
                      <div className="grid grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
                        <span className="font-semibold text-slate-500">Date:</span>
                        <span className="text-right font-medium text-slate-900">{dateText}</span>
                        <span className="font-semibold text-slate-500">Rx Ref:</span>
                        <span className="text-right font-mono text-[11.5px] font-bold text-indigo-700">
                          {referenceNo}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rx-print-patient-bar mt-2 gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/75 px-3 py-1.5">
                    <div className="rx-print-patient-name">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Patient Name
                      </span>
                      <p className="text-[13px] font-semibold text-slate-950">
                        {patientNameText || '—'}
                      </p>
                    </div>
                    <div className="rx-print-patient-col">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Sex
                      </span>
                      <p className="text-[12.5px] font-medium text-slate-800">
                        {patientGenderText || '—'}
                      </p>
                    </div>
                    <div className="rx-print-patient-col">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Age
                      </span>
                      <p className="text-[12.5px] font-medium text-slate-800">
                        {patientAgeText || '—'}
                      </p>
                    </div>
                    <div className="rx-print-patient-col">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Weight
                      </span>
                      <p className="text-[12.5px] font-medium text-slate-800">
                        {patientWeightText || '—'}
                      </p>
                    </div>
                    <div className="rx-print-patient-col">
                      <span className="block text-[9px] font-bold uppercase tracking-wider text-slate-400">
                        Blood
                      </span>
                      <p className="text-[12.5px] font-semibold text-rose-700">
                        {patientBloodText || '—'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rx-print-body py-2">
                <div className="rx-print-left">
                  {pageComplaints.length > 0 && (
                    <div>
                      <h3 className="mb-1 font-display text-[12px] font-bold text-slate-950">
                        C/C (Chief Complaints):
                      </h3>
                      <ul className="space-y-0.5 text-[12px] text-slate-800">
                        {pageComplaints.map((line, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <span className="text-xs leading-none text-slate-500">•</span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {pageVitals.length > 0 && (
                    <div className="border-t border-slate-200/70 pt-2">
                      <h3 className="mb-1 font-display text-[12px] font-bold text-slate-950">
                        O/E (Vitals &amp; Exam):
                      </h3>
                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        {pageVitals.map((v) => (
                          <div key={v.label} className="px-1 py-0.5">
                            <span className="font-semibold text-slate-500">{v.label}: </span>
                            <span className="font-mono font-semibold text-slate-900">{v.val}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {page.diagnosis.trim() && (
                    <div className="border-t border-slate-200/70 pt-2">
                      <h3 className="font-display text-[12px] font-bold text-slate-950">
                        Dx (Diagnosis):
                      </h3>
                      <p className="mt-0.5 text-[12px] font-semibold text-slate-900">
                        {page.diagnosis}
                      </p>
                    </div>
                  )}

                  {pageTests.length > 0 && (
                    <div className="border-t border-slate-200/70 pt-2">
                      <h3 className="mb-1 font-display text-[12px] font-bold text-slate-950">
                        Ix (Investigation):
                      </h3>
                      <ul className="space-y-0.5 text-[12px] text-slate-800">
                        {pageTests.map((inv) => (
                          <li key={inv.uid} className="flex items-start gap-1.5">
                            <span className="text-xs leading-none text-slate-500">•</span>
                            <div>
                              <span>{inv.test_name}</span>
                              {inv.instructions.trim() && (
                                <p className="text-[10.5px] text-slate-500">{inv.instructions}</p>
                              )}
                            </div>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {page.generalAdvice.trim() && (
                    <div className="border-t border-slate-200/70 pt-2">
                      <h3 className="font-display text-[11.5px] font-bold text-slate-900">
                        Advice / উপদেশ:
                      </h3>
                      <p className="mt-0.5 whitespace-pre-line text-[11.5px] leading-snug text-slate-700">
                        {page.generalAdvice}
                      </p>
                    </div>
                  )}

                  {!hasLeftContent && pageIdx > 0 && (
                    <p className="text-[11px] font-medium italic text-slate-400">
                      Continuation Sheet — Page {pageIdx + 1}
                    </p>
                  )}
                </div>

                <div className="rx-print-right">
                  <div>
                    <div className="border-b border-slate-200 pb-1.5">
                      <svg
                        aria-label="Rx"
                        viewBox="0 0 44 44"
                        fill="none"
                        className="h-7 w-7 text-slate-950"
                      >
                        <path
                          d="M9 32V9h10.2c4.4 0 7.3 2.5 7.3 6.3 0 3.3-2.1 5.6-5.6 6.2L35 37M18.2 21.5L35 37M20.5 37L34.5 22.5"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </div>

                    {pageMeds.length > 0 ? (
                      <div className="divide-y divide-dashed divide-slate-200/90">
                        {pageMeds.map((row, idx) => (
                          <div key={row.uid} className="py-2">
                            <div className="flex items-start gap-2">
                              <span className="mt-0.5 w-5 shrink-0 text-[14px] font-bold text-slate-900">
                                {pageMedStart + idx + 1}.
                              </span>
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <p className="text-[14.5px] font-bold text-slate-950">
                                  {row.medicine_name_text}
                                </p>
                                <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-slate-700">
                                  <span className="font-medium text-slate-900">
                                    {row.dosage_schedule || '1+0+1'}
                                  </span>
                                  {row.meal_instruction.trim() && (
                                    <>
                                      <span className="text-slate-300">—</span>
                                      <span>{row.meal_instruction}</span>
                                    </>
                                  )}
                                  {row.duration_text.trim() && (
                                    <>
                                      <span className="text-slate-300">—</span>
                                      <span className="font-medium text-slate-800">
                                        {row.duration_text}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="py-3 text-xs italic text-slate-400">
                        Continued clinical instructions — Page {pageIdx + 1}
                      </p>
                    )}
                  </div>

                  <div className="rx-print-sign-row mt-2 border-t border-slate-200 pt-2">
                    <div className="flex items-center gap-1.5 text-[12.5px]">
                      <span className="font-display font-bold text-slate-950">
                        Follow-up / পরবর্তী সাক্ষাৎ:
                      </span>
                      <span className="font-semibold text-slate-900">{followUpText}</span>
                    </div>

                    <div className="flex items-end gap-3 self-end">
                      <div className="text-right">
                        <p className="font-serif text-sm italic text-indigo-900/80">
                          {doctorTitle || 'Prescribing Doctor'}
                        </p>
                        <div className="mt-0.5 mb-0.5 ml-auto w-36 border-b border-slate-400" />
                        <p className="font-display text-[11px] font-bold text-slate-900">
                          {doctorTitle || 'Prescribing Doctor'}
                        </p>
                        <p className="text-[9.5px] text-slate-500">Verified Digital Signature</p>
                      </div>
                      <div className="rounded-lg border border-slate-200 bg-white p-1">
                        <QRCodeSVG value={`ERX:${referenceNo || 'DRAFT'}`} size={42} />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50/80 py-1.5 text-[11px] text-slate-600">
                <span className="font-bold text-slate-900">{footerText}</span>
                <span className="font-medium text-slate-500">
                  Page {pageIdx + 1} of {pages.length}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
