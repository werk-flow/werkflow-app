'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';

import { isValidIsoDate } from '@/lib/calendar/date-range';
import { loggedRead } from '@/lib/data/read-request-cache';
import { logError } from '@/lib/logging';
import { addLocalDays, getBusinessTodayIso } from '@werkflow/domain/berlin';
import { putStorageObject, discardStorageObjects, createSignedDownloadUrl } from '@/lib/storage/r2';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { Constants } from '@werkflow/database-types';
import { toJson } from '@/lib/supabase/json';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { readTimeAccountManagement, requireAuth } from './access';
import { failureCode, parseStrictInteger, refuseNonManager } from './action-support';
import { parseSignedHoursMinutes } from './balance-input';
import { DEFAULT_CREDIT_RULES, DEFAULT_SUPPLEMENT_RULES, DEFAULT_WARNING_RULES } from './defaults';
import type { buildPayrollExportPackage } from './export';
import { type ClosePeriodResult, isTimeAccountFailureCode, type TimeAccountActionResult } from './messages';
import {
  buildReservedPayrollExportPackage,
  failReservedExportOnError,
  reservePayrollExport,
} from './payroll-export-server';
import { toPayrollCodeMappings } from './payroll-mapping';
import { savePayrollMappingVersion } from './payroll-mapping-server';
import { buildTimePeriodPreparation } from './period-preparation';
import { earliestOpeningDate, OPENING_BATCH_LIMIT } from './opening-dates';
import { getBerlinInstant, hashPayload } from './period-sources';
import { readOpenPeriodSessions } from './queries';
import { isValidOptionalIsoDateRange } from './validation';
import { z } from '@/lib/zod';
import { uuidSchema } from '@/lib/validation/uuid';
import { optionalFormText, parseFormData } from '@/lib/validation/form-data';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { canAdminister } from '@/lib/org/can-administer';

// Boundary schemas of the form actions: ids and bounded text. The value rules
// below keep their own error codes.
const id = uuidSchema.optional();
const text = optionalFormText;
const createStarterTimePolicyFormSchema = z.object({
  effectiveFrom: text(10),
  name: text(200),
  policyKind: text(40),
});
const assignEmployeeTimePolicyFormSchema = z.object({
  employeeRecordId: id,
  policyId: id,
  validFrom: text(10),
  validUntil: text(10),
  reason: text(2000),
});
// The people the Admin confirmed, each with the balance as typed (`balance-input.ts`).
const openTimeAccountsInputSchema = z.object({
  openedOn: z.string().max(10),
  reason: z.string().max(2000),
  openings: z
    .array(z.object({ employeeRecordId: uuidSchema, openingBalance: z.string().max(20) }))
    .min(1)
    .max(OPENING_BATCH_LIMIT),
});
const savePayrollMappingInputSchema = z.object({
  codes: z.record(z.string().max(80), z.string().max(200)),
  // The mapping version the table showed; null before the first one.
  basedOnVersion: z.number().int().positive().nullable(),
});
const correctTimeAccountOpeningDateFormSchema = z.object({
  accountId: id,
  openedOn: text(10),
  reason: text(2000),
});
const submitTimeAccountAdjustmentFormSchema = z.object({
  accountId: id,
  expectedVersion: text(12),
  adjustmentKind: text(40),
  // „±HH:MM“ as typed (`balance-input.ts`).
  hours: text(20),
  effectiveDate: text(10),
  reason: text(2000),
});
const prepareTimePeriodFormSchema = z.object({ month: text(7) });
const closeTimePeriodFormSchema = z.object({ periodId: id });
const reopenTimePeriodFormSchema = z.object({ periodId: id, reason: text(2000) });
const generatePayrollExportFormSchema = z.object({ periodId: id });
const downloadPayrollExportFormSchema = z.object({ exportId: id });
const adjustmentKindSchema = z.enum(Constants.public.Enums.time_account_adjustment_kind);

/**
 * The caller's time-account rights. `managementReadFailed` marks a failed
 * responsibility read; `canManage` is then false, and the surface shows the
 * failure with a retry instead of treating it as "not responsible".
 */
export async function getTimeAccountAccess(): Promise<
  { success: true } & {
    canManage: boolean;
    managementReadFailed: boolean;
    isAdmin: boolean;
    /** Admin or Büro: the roles that edit a person's Arbeitszeitmodell. */
    isOffice: boolean;
    canProposeAdjustments: boolean;
    canExportPayroll: boolean;
  }
> {
  const context = await requireAuth();
  const management = await readTimeAccountManagement(context);
  return {
    success: true,
    canManage: management.success && management.canManage,
    managementReadFailed: !management.success,
    isAdmin: canAdminister(context.role),
    isOffice: context.isManagerOrAbove,
    canProposeAdjustments: canDoOfficeWork(context.role),
    canExportPayroll: context.isManagerOrAbove,
  };
}

// `month` is a validated `YYYY-MM` (prepareTimePeriod checks it).
function monthBounds(month: string): {
  start: string;
  end: string;
  endExclusive: string;
} {
  const start = `${month}-01`;
  const nextMonth = new Date(`${start}T12:00:00.000Z`);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const endExclusive = nextMonth.toISOString().slice(0, 10);
  return { start, end: addLocalDays(endExclusive, -1), endExclusive };
}

export async function createStarterTimePolicy(
  formInput: FormData,
): Promise<TimeAccountActionResult<'createPolicy'>> {
  const formData = parseFormData(formInput, createStarterTimePolicyFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const effectiveFrom = String(formData.get('effectiveFrom') ?? '');
  const name = String(formData.get('name') ?? 'Standard-Arbeitszeit');
  const createAsException = formData.get('policyKind') === 'exception';
  const operationId = randomUUID();
  if (!name.trim()) return { success: false, error: 'invalid_policy_name' };
  if (!isValidIsoDate(effectiveFrom)) return { success: false, error: 'invalid_input' };
  const payload = {
    effectiveFrom,
    name,
    createAsException,
    credit: DEFAULT_CREDIT_RULES,
    supplements: DEFAULT_SUPPLEMENT_RULES,
    warnings: DEFAULT_WARNING_RULES,
  };
  const admin = createSupabaseAdminClient();
  const { data: currentPolicy, error: currentPolicyError } = await loggedRead(
    'createStarterTimePolicy: time_account_policies read failed',
    admin
      .from('time_account_policies')
      .select('id')
      .eq('organization_id', context.orgId)
      .eq('is_default', true)
      .is('retired_at', null)
      .maybeSingle(),
  );
  // A null policy id creates a new default policy; a failed read must not fork it.
  if (currentPolicyError) return { success: false, error: 'policy_save_failed' };
  const { error } = await admin.rpc(
    'create_time_account_policy_version',
    rpcArgs('create_time_account_policy_version', {
      p_organization_id: context.orgId,
      p_policy_id: createAsException ? null : (currentPolicy?.id ?? null),
      p_name: name,
      p_is_default: !createAsException,
      p_effective_from: effectiveFrom,
      p_vacation_treatment: 'paid',
      p_sickness_treatment: 'paid',
      p_night_window_start: null,
      p_night_window_end: null,
      p_credit_rules: toJson(DEFAULT_CREDIT_RULES),
      p_supplement_rules: toJson(DEFAULT_SUPPLEMENT_RULES),
      p_warning_rules: toJson(DEFAULT_WARNING_RULES),
      p_actor_id: context.userId,
      p_operation_id: operationId,
      p_request_hash: hashPayload(payload),
    }),
  );
  if (error)
    return {
      success: false,
      error: failureCode(
        'createPolicy',
        'policy_save_failed',
        'createStarterTimePolicy: create_time_account_policy_version failed',
        error,
      ),
    };
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  return { success: true };
}

export async function assignEmployeeTimePolicy(
  formInput: FormData,
): Promise<TimeAccountActionResult<'assignPolicy'>> {
  const formData = parseFormData(formInput, assignEmployeeTimePolicyFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const employeeRecordId = String(formData.get('employeeRecordId') ?? '');
  const policyId = String(formData.get('policyId') ?? '');
  const validFrom = String(formData.get('validFrom') ?? '');
  const validUntilValue = String(formData.get('validUntil') ?? '');
  const reason = String(formData.get('reason') ?? 'Individuelle Arbeitszeitregel');
  if (
    !employeeRecordId ||
    !policyId ||
    !isValidOptionalIsoDateRange(validFrom, validUntilValue) ||
    !reason.trim()
  )
    return { success: false, error: 'invalid_input' };
  const operationId = randomUUID();
  const payload = {
    employeeRecordId,
    policyId,
    validFrom,
    validUntil: validUntilValue || null,
    reason,
  };
  const { error } = await createSupabaseAdminClient().rpc(
    'assign_time_account_policy',
    rpcArgs('assign_time_account_policy', {
      p_organization_id: context.orgId,
      p_employee_record_id: employeeRecordId,
      p_policy_id: policyId,
      p_valid_from: validFrom,
      p_valid_until: validUntilValue || null,
      p_reason: reason,
      p_actor_id: context.userId,
      p_operation_id: operationId,
      p_request_hash: hashPayload(payload),
    }),
  );
  if (error)
    return {
      success: false,
      error: failureCode(
        'assignPolicy',
        'assignment_failed',
        'assignEmployeeTimePolicy: assign_time_account_policy failed',
        error,
      ),
    };
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  return { success: true };
}

/**
 * Opens the accounts of the people the Admin confirmed, with one shared
 * opening date and reason: one person from their row, or everyone listed
 * through „Alle eröffnen“. One database call opens all of them or none, and
 * records one account and one opening event per person with their balance.
 */
export async function openTimeAccounts(input: unknown): Promise<TimeAccountActionResult<'openAccount'>> {
  const parsed = openTimeAccountsInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const { openedOn, reason, openings } = parsed.data;
  if (!isValidIsoDate(openedOn)) return { success: false, error: 'invalid_input' };
  if (openedOn < earliestOpeningDate(getBusinessTodayIso()))
    return { success: false, error: 'opening_date_too_old' };
  if (!reason.trim()) return { success: false, error: 'reason_required' };
  const minutesByPerson: Array<{ employee_record_id: string; opening_minutes: number }> = [];
  for (const opening of openings) {
    const minutes = parseSignedHoursMinutes(opening.openingBalance);
    if (minutes === null) return { success: false, error: 'invalid_balance' };
    minutesByPerson.push({ employee_record_id: opening.employeeRecordId, opening_minutes: minutes });
  }
  const { error } = await createSupabaseAdminClient().rpc(
    'open_time_accounts',
    rpcArgs('open_time_accounts', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_openings: toJson(minutesByPerson),
      p_opened_on: openedOn,
      p_reason: reason,
      p_request_hash: hashPayload({ openedOn, reason, openings: minutesByPerson }),
    }),
  );
  if (error)
    return {
      success: false,
      error: failureCode('openAccount', 'open_failed', 'openTimeAccounts: open_time_accounts failed', error),
    };
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  revalidatePath('/zeiterfassung/zeitkonto');
  return { success: true };
}

/**
 * Moves an account's opening date. The database function books the move as a
 * reversal and a new opening with the old date, new date and reason, and
 * refuses it while a closed period depends on either date.
 */
export async function correctTimeAccountOpeningDate(
  formInput: FormData,
): Promise<TimeAccountActionResult<'correctOpening'>> {
  const formData = parseFormData(formInput, correctTimeAccountOpeningDateFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const accountId = String(formData.get('accountId') ?? '');
  const openedOn = String(formData.get('openedOn') ?? '');
  const reason = String(formData.get('reason') ?? '');
  if (!accountId || !isValidIsoDate(openedOn)) return { success: false, error: 'invalid_input' };
  if (!reason.trim()) return { success: false, error: 'reason_required' };
  const operationId = randomUUID();
  const { error } = await createSupabaseAdminClient().rpc('correct_time_account_opening_date', {
    p_organization_id: context.orgId,
    p_account_id: accountId,
    p_opened_on: openedOn,
    p_reason: reason,
    p_actor_id: context.userId,
    p_operation_id: operationId,
    p_request_hash: hashPayload({ accountId, openedOn, reason }),
  });
  if (error)
    return {
      success: false,
      error: failureCode(
        'correctOpening',
        'correction_failed',
        'correctTimeAccountOpeningDate: correct_time_account_opening_date failed',
        error,
      ),
    };
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  revalidatePath('/zeiterfassung/zeitkonto');
  revalidatePath('/zeiterfassung/perioden');
  return { success: true };
}

// reviewed-set: compared-out-of-sight — submit_time_account_adjustment compares p_expected_account_version; parseFormData reads it from the form, and the scan follows only parse and safeParse.
export async function submitTimeAccountAdjustment(
  formInput: FormData,
): Promise<TimeAccountActionResult<'submitAdjustment'>> {
  const formData = parseFormData(formInput, submitTimeAccountAdjustmentFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canDoOfficeWork(context.role)) return { success: false, error: 'forbidden' };
  const accountId = String(formData.get('accountId') ?? '');
  const expectedVersion = parseStrictInteger(formData.get('expectedVersion'));
  const adjustmentKind = String(formData.get('adjustmentKind') ?? '');
  const parsedAdjustmentKind = adjustmentKindSchema.safeParse(adjustmentKind);
  const minutes = parseSignedHoursMinutes(String(formData.get('hours') ?? ''));
  const effectiveDate = String(formData.get('effectiveDate') ?? '');
  const reason = String(formData.get('reason') ?? '');
  if (minutes === null) return { success: false, error: 'invalid_hours' };
  if (
    !accountId ||
    expectedVersion === null ||
    minutes === 0 ||
    !parsedAdjustmentKind.success ||
    !isValidIsoDate(effectiveDate) ||
    !reason.trim()
  )
    return { success: false, error: 'invalid_adjustment' };
  const operationId = randomUUID();
  const payload = {
    accountId,
    expectedVersion,
    adjustmentKind,
    minutes,
    effectiveDate,
    reason,
  };
  const { error } = await createSupabaseAdminClient().rpc('submit_time_account_adjustment', {
    p_organization_id: context.orgId,
    p_account_id: accountId,
    p_expected_account_version: expectedVersion,
    p_adjustment_kind: parsedAdjustmentKind.data,
    p_minutes: minutes,
    p_effective_date: effectiveDate,
    p_reason: reason,
    p_actor_id: context.userId,
    p_operation_id: operationId,
    p_request_hash: hashPayload(payload),
  });
  if (error)
    return {
      success: false,
      error: failureCode(
        'submitAdjustment',
        'adjustment_failed',
        'submitTimeAccountAdjustment: submit_time_account_adjustment failed',
        error,
      ),
    };
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  revalidatePath('/zeiterfassung/zeitkonto');
  return { success: true };
}

/** Prepares a month; the success names the period, so the form opens its detail. */
export async function prepareTimePeriod(
  formInput: FormData,
): Promise<TimeAccountActionResult<'prepare', { periodId: string | null }>> {
  const formData = parseFormData(formInput, prepareTimePeriodFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  const refusal = await refuseNonManager(context);
  if (refusal) return refusal;
  const month = String(formData.get('month') ?? '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { success: false, error: 'invalid_input' };
  const bounds = monthBounds(month);
  const admin = createSupabaseAdminClient();
  try {
    const startInstant = getBerlinInstant(`${bounds.start}T00:00`);
    const endInstant = getBerlinInstant(`${bounds.endExclusive}T00:00`);
    // Fingerprint first: prepare_time_period refuses one that changed since,
    // so every source the fingerprint covers is also in the findings below.
    const fingerprint = await admin.rpc('get_time_period_source_fingerprint', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_period_start_date: bounds.start,
      p_period_end_date: bounds.end,
    });
    const sourceFingerprint = fingerprint.data;
    if (fingerprint.error) throw fingerprint.error;
    if (!sourceFingerprint) throw new Error('fingerprint_failed');
    const { employeePayload, dailyPayload, sourcePayload, findingPayload } = await buildTimePeriodPreparation(
      { admin, context, bounds, startInstant, endInstant },
    );
    const operationId = randomUUID();
    const payload = { organizationId: context.orgId, bounds, sourceFingerprint };
    const { data: calculationId, error } = await admin.rpc('prepare_time_period', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_period_start_date: bounds.start,
      p_period_end_date: bounds.end,
      p_source_fingerprint: sourceFingerprint,
      p_employee_results: toJson(employeePayload),
      p_daily_results: toJson(dailyPayload),
      p_sources: toJson(sourcePayload),
      p_findings: toJson(findingPayload),
      p_operation_id: operationId,
      p_request_hash: hashPayload(payload),
    });
    if (error) throw error;
    const { data: calculationRow } = await loggedRead(
      'prepareTimePeriod: time_period_calculations read failed',
      admin
        .from('time_period_calculations')
        .select('period_id')
        .eq('organization_id', context.orgId)
        .eq('id', calculationId)
        .single(),
      true,
    );
    revalidatePath('/zeiterfassung/perioden');
    revalidatePath('/zeiterfassung/zeitkonto');
    return { success: true, periodId: calculationRow?.period_id ?? null };
  } catch (error) {
    return {
      success: false,
      error: failureCode('prepare', 'prepare_failed', 'prepareTimePeriod failed', error),
    };
  }
}

// The names of the employees whose session blocks the close. A failed read
// keeps the refusal and drops only the names.
async function readBlockingSessionNames(
  admin: ReturnType<typeof createSupabaseAdminClient>,
  organizationId: string,
  periodId: string,
): Promise<string[]> {
  try {
    const { data: period, error } = await admin
      .from('time_periods')
      .select('period_end_date')
      .eq('organization_id', organizationId)
      .eq('id', periodId)
      .single();
    if (error) throw error;
    const sessions = await readOpenPeriodSessions(admin, organizationId, period.period_end_date);
    return [...new Set(sessions.map((session) => session.employeeName))];
  } catch (error) {
    // best-effort: the close is still refused; only the names in the refusal are missing.
    logError('closeTimePeriod: open session names failed', error);
    return [];
  }
}

export async function closeTimePeriod(formInput: FormData): Promise<ClosePeriodResult> {
  const formData = parseFormData(formInput, closeTimePeriodFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  const refusal = await refuseNonManager(context);
  if (refusal) return refusal;
  const periodId = String(formData.get('periodId') ?? '');
  if (!periodId) return { success: false, error: 'invalid_input' };
  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc('close_time_period', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_period_id: periodId,
    p_operation_id: randomUUID(),
    p_request_hash: hashPayload({ periodId }),
  });
  if (error) {
    if (error.message === 'period_open_sessions')
      return {
        success: false,
        error: 'period_open_sessions',
        employeeNames: await readBlockingSessionNames(admin, context.orgId, periodId),
      };
    if (isTimeAccountFailureCode('close', error.message)) return { success: false, error: error.message };
    logError('closeTimePeriod: close_time_period failed', error);
    return { success: false, error: 'close_failed' };
  }
  revalidatePath('/zeiterfassung/perioden');
  revalidatePath(`/zeiterfassung/perioden/${periodId}`);
  revalidatePath('/zeiterfassung/zeitkonto');
  return { success: true };
}

export async function reopenTimePeriod(formInput: FormData): Promise<TimeAccountActionResult<'reopen'>> {
  const formData = parseFormData(formInput, reopenTimePeriodFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const periodId = String(formData.get('periodId') ?? '');
  if (!periodId) return { success: false, error: 'invalid_input' };
  const reason = String(formData.get('reason') ?? 'Korrektur erforderlich');
  const operationId = randomUUID();
  const { error } = await createSupabaseAdminClient().rpc('reopen_time_period', {
    p_actor_id: context.userId,
    p_organization_id: context.orgId,
    p_period_id: periodId,
    p_reason: reason,
    p_operation_id: operationId,
    p_request_hash: hashPayload({ periodId, reason }),
  });
  if (error)
    return {
      success: false,
      error: failureCode('reopen', 'reopen_failed', 'reopenTimePeriod: reopen_time_period failed', error),
    };
  revalidatePath('/zeiterfassung/perioden');
  revalidatePath(`/zeiterfassung/perioden/${periodId}`);
  revalidatePath('/zeiterfassung/zeitkonto');
  return { success: true };
}

/**
 * Saves the Admin's Lohnart codes as a new mapping version, with every
 * person's current Personalnummer. An earlier version stays as it was, and
 * every export keeps the version it was built from. A table read from a
 * version that is no longer current is refused as stale.
 */
export async function savePayrollMapping(
  input: unknown,
): Promise<TimeAccountActionResult<'createMapping', { version: number }>> {
  const parsed = savePayrollMappingInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!canAdminister(context.role)) return { success: false, error: 'forbidden' };
  const codeMappings = toPayrollCodeMappings(parsed.data.codes);
  if (!codeMappings) return { success: false, error: 'invalid_code' };
  let version: number;
  try {
    version = await savePayrollMappingVersion(
      createSupabaseAdminClient(),
      context,
      codeMappings,
      parsed.data.basedOnVersion,
    );
  } catch (error) {
    return {
      success: false,
      error: failureCode('createMapping', 'mapping_failed', 'savePayrollMapping failed', error),
    };
  }
  revalidatePath('/zeiterfassung/einstellungen');
  revalidatePath('/einstellungen/zeiterfassung');
  return { success: true, version };
}

// Stores the package, records its document, and finalizes the export; any
// failure removes the document row, discards the stored object, and rethrows.
async function storePayrollExportPackage(input: {
  admin: ReturnType<typeof createSupabaseAdminClient>;
  context: { orgId: string; userId: string };
  period: { period_start_date: string };
  exportId: string;
  packageResult: ReturnType<typeof buildPayrollExportPackage>;
}): Promise<void> {
  const { admin, context, period, exportId, packageResult } = input;
  const storagePath = `${context.orgId}/lohnexporte/${period.period_start_date}/${exportId}.zip`;
  let stored = false;
  let documentId: string | null = null;
  try {
    await putStorageObject({
      organizationId: context.orgId,
      path: storagePath,
      body: packageResult.bytes,
      contentType: 'application/zip',
    });
    stored = true;
    const newDocumentId = randomUUID();
    const fileName = `Lohnexport-${period.period_start_date}.zip`;
    const { error: documentError } = await admin.from('documents').insert({
      id: newDocumentId,
      organization_id: context.orgId,
      storage_path: storagePath,
      original_file_name: fileName,
      display_name: fileName,
      mime_type: 'application/zip',
      size_bytes: packageResult.bytes.length,
      uploaded_by: context.userId,
      metadata: {
        kind: 'payroll_export',
        exportId,
        sha256: packageResult.sha256,
      },
    });
    if (documentError) throw documentError;
    documentId = newDocumentId;
    const { error: finalizeError } = await admin.rpc('finalize_payroll_export', {
      p_actor_id: context.userId,
      p_organization_id: context.orgId,
      p_export_id: exportId,
      p_document_id: newDocumentId,
      p_zip_sha256: packageResult.sha256,
      p_size_bytes: packageResult.bytes.length,
      p_operation_id: randomUUID(),
    });
    if (finalizeError) throw finalizeError;
  } catch (error) {
    // Remove the document row first, so no visible document points at a discarded object.
    if (documentId) {
      const { error: documentDeleteError } = await admin
        .from('documents')
        .delete()
        .eq('organization_id', context.orgId)
        .eq('id', documentId);
      if (documentDeleteError)
        logError('generatePayrollExport: documents cleanup failed', documentDeleteError);
    }
    // discardStorageObjects logs its own failure and never throws.
    if (stored) await discardStorageObjects({ organizationId: context.orgId, paths: [storagePath] });
    throw error;
  }
}

// separate-writes: outside-system — reserve_payroll_export reserves the export before its ZIP is stored; after it come the documents row and finalize_payroll_export, which releases the export. When finalizing fails, the action tries to delete the documents row and to mark the export through fail_payroll_export; a failure of either is only logged. An export that stayed reserved is marked failed by a reservation of the same period more than 15 minutes after its last change; its file and documents row stay (werk-flow/werkflow-planning#1514).
export async function generatePayrollExport(
  formInput: FormData,
): Promise<TimeAccountActionResult<'generateExport'>> {
  const formData = parseFormData(formInput, generatePayrollExportFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!context.isManagerOrAbove) return { success: false, error: 'forbidden' };
  const periodId = String(formData.get('periodId') ?? '');
  if (!periodId) return { success: false, error: 'invalid_input' };
  try {
    await buildAndStorePayrollExport(context, periodId);
  } catch (error) {
    return {
      success: false,
      error: failureCode('generateExport', 'export_failed', 'generatePayrollExport failed', error),
    };
  }
  revalidatePath(`/zeiterfassung/perioden/${periodId}`);
  return { success: true };
}

// Throws a stable code (or a provider error) on every refusal; the action maps it.
async function buildAndStorePayrollExport(
  context: { orgId: string; userId: string },
  periodId: string,
): Promise<void> {
  const admin = createSupabaseAdminClient();
  const reservation = await reservePayrollExport(admin, context, periodId);
  if (!reservation) return;
  const { exportId, period } = reservation;
  await failReservedExportOnError(admin, context, exportId, async () => {
    const packageResult = await buildReservedPayrollExportPackage(admin, context, reservation);
    await storePayrollExportPackage({ admin, context, period, exportId, packageResult });
  });
}

/** A signed download URL for a ready export; the form opens it as a file download. */
export async function downloadPayrollExport(
  formInput: FormData,
): Promise<TimeAccountActionResult<'downloadExport', { url: string }>> {
  const formData = parseFormData(formInput, downloadPayrollExportFormSchema);
  if (!formData) return { success: false, error: 'invalid_input' };
  const context = await requireAuth();
  if (!context.isManagerOrAbove) return { success: false, error: 'forbidden' };
  const exportId = String(formData.get('exportId') ?? '');
  if (!exportId) return { success: false, error: 'invalid_input' };
  try {
    return { success: true, url: await createPayrollExportDownloadUrl(context, exportId) };
  } catch (error) {
    return {
      success: false,
      error: failureCode('downloadExport', 'download_failed', 'downloadPayrollExport failed', error),
    };
  }
}

async function createPayrollExportDownloadUrl(context: { orgId: string }, exportId: string): Promise<string> {
  const admin = createSupabaseAdminClient();
  const { data: exportRow, error: exportError } = await loggedRead(
    'downloadPayrollExport: payroll_exports read failed',
    admin
      .from('payroll_exports')
      .select('document_id')
      .eq('id', exportId)
      .eq('organization_id', context.orgId)
      .eq('state', 'ready')
      .maybeSingle(),
  );
  if (exportError) throw new Error('load_failed');
  if (!exportRow?.document_id) throw new Error('export_not_ready');
  const { data: document, error: documentError } = await loggedRead(
    'downloadPayrollExport: documents read failed',
    admin
      .from('documents')
      .select('storage_path, original_file_name')
      .eq('id', exportRow.document_id)
      .eq('organization_id', context.orgId)
      .maybeSingle(),
  );
  if (documentError) throw new Error('load_failed');
  if (!document) throw new Error('document_not_found');
  return createSignedDownloadUrl({
    path: document.storage_path,
    organizationId: context.orgId,
    disposition: 'attachment',
    downloadFileName: document.original_file_name,
  });
}
