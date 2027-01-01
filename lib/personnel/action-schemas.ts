import { boundedText, nullableBoundedText } from '@/lib/validation/text';
import { z } from '@/lib/zod';

// Boundary schemas: types, ids and bounds. The value rules in actions.ts
// keep their own error codes for the forms.
export const createPersonnelRecordSchema = z.object({
  firstName: boundedText(200).optional(),
  lastName: boundedText(200),
  employeeNumber: boundedText(100).optional(),
  entryDate: boundedText(10).optional(),
  notes: boundedText(5000).optional(),
});
export const masterDataPatchSchema = z.strictObject({
  employeeNumber: nullableBoundedText(100),
  firstName: nullableBoundedText(200),
  lastName: nullableBoundedText(200),
  phone: nullableBoundedText(100),
  privateEmail: nullableBoundedText(320),
  street: nullableBoundedText(300),
  postalCode: nullableBoundedText(20),
  city: nullableBoundedText(200),
  emergencyContactName: nullableBoundedText(200),
  emergencyContactPhone: nullableBoundedText(100),
  entryDate: nullableBoundedText(10),
  exitDate: nullableBoundedText(10),
  notes: nullableBoundedText(5000),
});
// A stored value can predate today's length limits. Only the field names and types must match.
export const openedMasterDataSchema = z
  .partialRecord(masterDataPatchSchema.keyof(), z.string().nullable())
  .optional();
export const employmentConditionSchema = z.object({
  validFrom: boundedText(10),
  employmentType: z.enum(['vollzeit', 'teilzeit', 'ausbildung', 'minijob', 'sonstiges']),
  weeklyHours: z.number().nullable().default(null),
  vacationDaysPerYear: z.number().nullable().default(null),
  note: boundedText(2000).nullable().default(null),
});
export const workScheduleSchema = z.object({
  validFrom: boundedText(10),
  dayMinutes: z.array(z.number()).max(7),
  note: boundedText(2000).nullable().default(null),
});
/** What a form opened with. A stored note can be longer than a new one may be, and the server only compares it. */
const shownNote = { note: z.string().nullable().default(null) };
export const shownEmploymentConditionSchema = employmentConditionSchema.extend(shownNote);
export const shownWorkScheduleSchema = workScheduleSchema.extend(shownNote);
export const inviteEmailSchema = z.string().trim().toLowerCase().pipe(z.email().max(320));
export const inviteRoleInputSchema = z.enum(['buero', 'employee']);
