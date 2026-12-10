import { z } from 'zod';

export const tenantFormSchema = z.object({
  pharmacy_name: z.string().min(2, 'Pharmacy name is required'),
  slug_subdomain: z
    .string()
    .min(2, 'Subdomain slug is required')
    .regex(/^[a-z0-9-]+$/, 'Lowercase letters, numbers, and hyphens only'),
  owner_name: z.string().min(2, 'Owner name is required'),
  owner_email: z.string().email('Valid email address is required'),
  owner_phone: z.string().min(7, 'Phone number is required'),
  drug_license_no: z.string(),
  account_status: z.enum(['PENDING', 'TRIAL', 'ACTIVE', 'SUSPENDED', 'CANCELLED']),
});

export type TenantFormValues = z.infer<typeof tenantFormSchema>;

export const stockBatchFormSchema = z
  .object({
    medicine: z.string().min(1, 'Select a medicine'),
    rack: z.string().min(1, 'Select a rack location'),
    supplier: z.string().min(1, 'Select a supplier'),
    batch_number: z.string().min(2, 'Batch number is required'),
    initial_qty: z.number().int().min(1, 'Initial qty must be at least 1'),
    available_qty: z.number().int().min(0, 'Available qty cannot be negative'),
    purchase_price: z.number().min(0, 'Purchase price must be >= 0'),
    selling_price: z.number().min(0, 'Selling price must be >= 0'),
    mfg_date: z.string(),
    expiry_date: z.string().min(1, 'Expiry date is required'),
  })
  .refine((data) => data.available_qty <= data.initial_qty, {
    message: 'Available quantity cannot exceed initial quantity',
    path: ['available_qty'],
  })
  .refine(
    (data) => !data.mfg_date || new Date(data.expiry_date) > new Date(data.mfg_date),
    {
      message: 'Expiry date must be after manufacturing date',
      path: ['expiry_date'],
    }
  );

export type StockBatchFormValues = z.infer<typeof stockBatchFormSchema>;

export const patientFormSchema = z.object({
  full_name: z.string().min(2, 'Patient full name is required'),
  phone: z.string().min(7, 'Phone number is required'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER', '']),
  date_of_birth: z.string(),
  blood_group: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-', '']),
  address: z.string(),
  drug_allergies: z.string(),
  chronic_conditions: z.string(),
  current_medications: z.string(),
  emergency_notes: z.string(),
});

export type PatientFormValues = z.infer<typeof patientFormSchema>;

export const ePrescriptionItemSchema = z.object({
  medicine: z.string(),
  medicine_name_text: z.string().min(1, 'Medicine name is required'),
  dosage_schedule: z.string().min(1, 'Dosage schedule is required (e.g. 1+0+1)'),
  duration_days: z.number().int().min(1, 'Duration must be at least 1 day'),
  total_quantity: z.number().int().min(1, 'Total quantity must be at least 1'),
  meal_instruction: z.string(),
});

export const ePrescriptionTestSchema = z.object({
  test_name: z.string().min(1, 'Test name is required'),
  instructions: z.string(),
});

export const ePrescriptionFormSchema = z.object({
  appointment: z.string(),
  patient: z.string().min(1, 'Select a patient'),
  doctor_user: z.string().min(1, 'Select a doctor'),
  chief_complaints: z.string(),
  diagnosis: z.string().min(2, 'Diagnosis is required'),
  general_advice: z.string(),
  next_visit_date: z.string(),
  items: z.array(ePrescriptionItemSchema).min(1, 'Add at least one prescribed medicine'),
  tests: z.array(ePrescriptionTestSchema).optional(),
});

export type EPrescriptionFormValues = z.infer<typeof ePrescriptionFormSchema>;
