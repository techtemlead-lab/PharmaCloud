import type { MedicationCourse, Patient } from '@/types/schema';

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'P';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

export function calculateAge(dob: string | null | undefined): string {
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

const IGNORED_ALLERGY_TOKENS = new Set([
  'none',
  'none known',
  'no known allergies',
  'no known drug allergies',
  'n/a',
  'na',
  'nil',
]);

export function hasReportedAllergies(allergiesText: string | undefined): boolean {
  if (!allergiesText) return false;
  const normalizedWhole = allergiesText.trim().toLowerCase();
  if (!normalizedWhole || IGNORED_ALLERGY_TOKENS.has(normalizedWhole)) return false;

  const tokens = normalizedWhole
    .split(/[,;/|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0 && !IGNORED_ALLERGY_TOKENS.has(t));
  return tokens.length > 0;
}

export function detectAllergyConflicts(
  allergiesText: string | undefined,
  candidates: string[]
): string[] {
  if (!allergiesText) return [];
  const normalizedWhole = allergiesText.trim().toLowerCase();
  if (!normalizedWhole || IGNORED_ALLERGY_TOKENS.has(normalizedWhole)) return [];

  const tokens = normalizedWhole
    .split(/[,;/|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !IGNORED_ALLERGY_TOKENS.has(t));
  if (tokens.length === 0) return [];

  const matched = new Set<string>();
  const nonEmptyCandidates = candidates.map((c) => c.trim()).filter(Boolean);
  for (const token of tokens) {
    for (const candidate of nonEmptyCandidates) {
      if (candidate.toLowerCase().includes(token)) {
        matched.add(`${token} ↔ ${candidate}`);
      }
    }
  }
  return Array.from(matched);
}

export function getAdherencePct(course: MedicationCourse): number | null {
  if (typeof course.adherence_pct === 'number') return course.adherence_pct;
  const total = course.taken_count + course.missed_count;
  if (total <= 0) return null;
  return Math.round((course.taken_count / total) * 100);
}

function escapeCsvField(value: string | null | undefined): string {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

export function exportPatientsCsv(patients: Patient[]): void {
  const headers = [
    'Name',
    'Phone',
    'Gender',
    'Blood Group',
    'DOB',
    'Address',
    'Drug Allergies',
    'Chronic Conditions',
    'Registered At',
  ];

  const rows = patients.map((p) =>
    [
      p.full_name,
      p.phone,
      p.gender || '',
      p.blood_group || '',
      p.date_of_birth || '',
      p.address || '',
      p.medical_profile?.drug_allergies || '',
      p.medical_profile?.chronic_conditions || '',
      p.registered_at || '',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  const csvContent = [headers.map(escapeCsvField).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'pharmacy-patients.csv';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
