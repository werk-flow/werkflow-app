import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { Database } from '@werkflow/database-types';
import { jsonRecordOrEmpty } from '@/lib/supabase/json';
import { constrainedValue } from '@/lib/validation/constrained-value';

// ============================================
// Database Row Aliases
// ============================================

export type EmployeeRecordRow = Database['public']['Tables']['employee_records']['Row'];
export type EmploymentConditionRow = Database['public']['Tables']['employment_conditions']['Row'];
export type EmployeeRecordEventRow = Database['public']['Tables']['employee_record_events']['Row'];

// employment_type is a text column with a CHECK constraint; keep this union in
// sync with the database constraint (migration add_employee_records_and_conditions).
export type EmploymentType = 'vollzeit' | 'teilzeit' | 'ausbildung' | 'minijob' | 'sonstiges';

export const EMPLOYMENT_TYPES: EmploymentType[] = [
  'vollzeit',
  'teilzeit',
  'ausbildung',
  'minijob',
  'sonstiges',
];

export function toEmploymentType(value: string): EmploymentType {
  return constrainedValue(EMPLOYMENT_TYPES, value, 'employment_type');
}

// ============================================
// Application-Level Types (camelCase)
// ============================================

export type EmployeeRecord = {
  id: string;
  organizationId: string;
  userId: string | null;
  inviteId: string | null;
  employeeNumber: string | null;
  firstName: string | null;
  lastName: string | null;
  phone: string | null;
  privateEmail: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  entryDate: string | null;
  exitDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EmploymentCondition = {
  id: string;
  organizationId: string;
  employeeRecordId: string;
  validFrom: string;
  employmentType: EmploymentType;
  weeklyHours: number | null;
  vacationDaysPerYear: number | null;
  note: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EmployeeRecordEvent = {
  id: string;
  organizationId: string;
  employeeRecordId: string;
  eventType: string;
  eventPayload: Record<string, unknown>;
  createdBy: string | null;
  createdAt: string;
};

export function toEmployeeRecord(row: EmployeeRecordRow): EmployeeRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    userId: row.user_id,
    inviteId: row.invite_id,
    employeeNumber: row.employee_number,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    privateEmail: row.private_email,
    street: row.street,
    postalCode: row.postal_code,
    city: row.city,
    emergencyContactName: row.emergency_contact_name,
    emergencyContactPhone: row.emergency_contact_phone,
    entryDate: row.entry_date,
    exitDate: row.exit_date,
    notes: row.notes,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toEmploymentCondition(row: EmploymentConditionRow): EmploymentCondition {
  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeRecordId: row.employee_record_id,
    validFrom: row.valid_from,
    employmentType: toEmploymentType(row.employment_type),
    weeklyHours: row.weekly_hours,
    vacationDaysPerYear: row.vacation_days_per_year,
    note: row.note,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function toEmployeeRecordEvent(row: EmployeeRecordEventRow): EmployeeRecordEvent {
  return {
    id: row.id,
    organizationId: row.organization_id,
    employeeRecordId: row.employee_record_id,
    eventType: row.event_type,
    eventPayload: jsonRecordOrEmpty(row.event_payload),
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

// ============================================
// Derived States (owner-approved vocabulary, P1-03)
// ============================================

// Employment dimension: derived from entry/exit dates, never stored, so the
// state can not drift out of sync with the dates that define it.
export type EmploymentState = 'aktiv' | 'geplant' | 'ausgeschieden';

// Access dimension: whether the person can sign in to WerkFlow. Orthogonal to
// the employment dimension (an exited person may still have a login until
// offboarding, P1-33, revokes it).
export type AccessState = 'mit_zugang' | 'eingeladen' | 'ohne_zugang';

export const EMPLOYMENT_STATE_LABELS: Record<EmploymentState, string> = {
  aktiv: 'Aktiv',
  geplant: 'Geplant',
  ausgeschieden: 'Ausgeschieden',
};

// The chip says whether a login exists, never whether access is open: an
// exited person whose organization access ended keeps the login.
export const ACCESS_STATE_LABELS: Record<AccessState, string> = {
  mit_zugang: 'Mit Login',
  eingeladen: 'Eingeladen',
  ohne_zugang: 'Ohne Login',
};

export const EMPLOYMENT_TYPE_LABELS: Readonly<Record<EmploymentType, string>> = {
  vollzeit: 'Vollzeit',
  teilzeit: 'Teilzeit',
  ausbildung: 'Ausbildung',
  minijob: 'Minijob',
  sonstiges: 'Sonstiges',
};

/** The label of an employment type read from free text (a history payload); never the raw value. */
export function employmentTypeLabel(value: string): string {
  const employmentType = EMPLOYMENT_TYPES.find((candidate) => candidate === value);
  return employmentType ? EMPLOYMENT_TYPE_LABELS[employmentType] : 'Beschäftigungsart unbekannt';
}

/**
 * Shift an ISO business date by whole days. Product code calls addLocalDays
 * (lib/date-time/berlin.ts); this name stays for the measurement digest
 * inputs that import it (tests/audit/performance/calendar.spec.ts,
 * tests/audit/support/performance-profile.ts), whose content must not change
 * outside a measured release.
 */
export function shiftIsoDateByDays(dateIso: string, days: number): string {
  return addLocalDays(dateIso, days);
}

export function getEmploymentState(
  record: Pick<EmployeeRecord, 'entryDate' | 'exitDate'>,
  today: Date = new Date(),
): EmploymentState {
  const todayIso = formatBerlinLocalDate(today);
  // A person counts as exited from their exit date on — a member removed today
  // must immediately read as ausgeschieden, not tomorrow.
  if (record.exitDate && record.exitDate <= todayIso) return 'ausgeschieden';
  if (record.entryDate && record.entryDate > todayIso) return 'geplant';
  return 'aktiv';
}

export function getAccessState(
  record: Pick<EmployeeRecord, 'userId' | 'inviteId'>,
  hasPendingInvite: boolean,
  loginDeleted: boolean,
): AccessState {
  if (record.userId) return loginDeleted ? 'ohne_zugang' : 'mit_zugang';
  if (record.inviteId && hasPendingInvite) return 'eingeladen';
  return 'ohne_zugang';
}

// The condition effective on a date is the version with the greatest
// valid_from on or before that date (see the time-tracking contract: historical
// time must use the conditions effective on that date; P1-04 is the first consumer).
export function getEffectiveCondition(
  conditions: EmploymentCondition[],
  onDate: Date = new Date(),
): EmploymentCondition | null {
  const dateIso = formatBerlinLocalDate(onDate);
  const applicable = conditions
    .filter((condition) => condition.validFrom <= dateIso)
    .sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  return applicable[0] ?? null;
}

export function formatEmployeeRecordName(
  record: Pick<EmployeeRecord, 'firstName' | 'lastName'>,
  profileName?: string | null,
): string {
  if (profileName) return profileName;
  return [record.firstName, record.lastName].filter(Boolean).join(' ') || 'Unbekannt';
}

/**
 * Whether a record's embedded invite is pending. supabase-js types an embedded to-one relation
 * inconsistently, so both the object and the single-element-array shape are read.
 */
export function hasPendingInviteEmbed(embed: unknown): boolean {
  const invite: unknown = Array.isArray(embed) ? embed[0] : embed;
  return typeof invite === 'object' && invite !== null && 'status' in invite && invite.status === 'pending';
}
