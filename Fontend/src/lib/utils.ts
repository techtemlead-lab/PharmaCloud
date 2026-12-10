import { clsx, type ClassValue } from 'clsx';
import { differenceInDays, format, parseISO } from 'date-fns';
import Papa from 'papaparse';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number | string, currency = 'BDT'): string {
  const numeric = typeof amount === 'string' ? Number.parseFloat(amount) : amount;
  if (Number.isNaN(numeric)) return `${currency} 0.00`;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function formatDate(value: string | Date | null | undefined, pattern = 'dd MMM yyyy'): string {
  if (!value) return '—';
  const dateObj = typeof value === 'string' ? parseISO(value) : value;
  if (Number.isNaN(dateObj.getTime())) return '—';
  return format(dateObj, pattern);
}

export function daysUntilExpiry(expiryDate: string): number {
  const parsed = parseISO(expiryDate);
  if (Number.isNaN(parsed.getTime())) return 0;
  return differenceInDays(parsed, new Date());
}

export function exportToCsv<T extends object>(filename: string, rows: T[]): void {
  const csv = Papa.unparse(rows as Record<string, unknown>[]);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.setAttribute('download', filename.endsWith('.csv') ? filename : `${filename}.csv`);
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export const IGNORED_ALLERGY_TOKENS = new Set([
  'none',
  'none known',
  'no known allergies',
  'no known drug allergies',
  'n/a',
  'na',
  'nil',
]);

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

export function getDefaultDoseSlot(): 'MORNING' | 'AFTERNOON' | 'EVENING' | 'NIGHT' {
  const hour = new Date().getHours();
  if (hour < 12) return 'MORNING';
  if (hour < 17) return 'AFTERNOON';
  if (hour < 21) return 'EVENING';
  return 'NIGHT';
}
