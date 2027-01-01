import 'server-only';

import { addLocalDays } from '@werkflow/domain/berlin';
import { loggedRead } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@werkflow/database-types';
import { readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { getBerlinInstant, PERIOD_SOURCE_ROW_CAP, requirePeriodRows } from './period-sources';
import {
  standbyAllowancePaysWithin,
  toStandbyAllowanceRules,
  type OnCallCoverage,
} from './standby-allowance';
import type { PayrollValueKind } from './types';

// The closed-period rows a payroll export is built from. generatePayrollExport
// authorizes the caller and passes the admin client and its organization in.
// Every list is read completely; a failed or overflowing read stops the export.

/** Account events that the payroll export carries as value rows. */
export const PAYROLL_ACCOUNT_EVENT_KINDS = [
  'opening_balance',
  'manual_adjustment',
  'expiry',
  'payout',
] as const satisfies readonly PayrollValueKind[];

export type PayrollExportSources = {
  calculation: Tables<'time_period_calculations'>;
  closeVersion: Tables<'time_period_close_versions'>;
  mappingVersion: Tables<'payroll_mapping_versions'>;
  employeeMappings: Tables<'payroll_employee_mappings'>[];
  codeMappings: Tables<'payroll_code_mappings'>[];
  employeeResults: Tables<'time_period_employee_results'>[];
  employeeIds: string[];
  dailyResults: Tables<'time_period_daily_results'>[];
  resultSources: Tables<'time_period_result_sources'>[];
  accountEvents: Tables<'time_account_events'>[];
  correctionRequests: Pick<Tables<'time_correction_requests'>, 'id' | 'subject_employee_record_id'>[];
  correctionApplications: Pick<
    Tables<'time_correction_applications'>,
    'id' | 'request_id' | 'revision' | 'source_fingerprint' | 'before_snapshot' | 'applied_snapshot'
  >[];
  standbyAllowanceRules: Tables<'standby_allowance_rules'>[];
  /** The on-call shifts of the period as their history recorded them at the close. */
  onCallCoverage: OnCallCoverage[];
};

type PayrollExportSourceInput = {
  admin: AdminClient;
  context: { orgId: string };
  calculationId: string;
  closeVersionId: string;
  mappingVersionId: string;
  periodStartDate: string;
  periodEndDate: string;
};

export async function loadPayrollExportSources(
  input: PayrollExportSourceInput,
): Promise<PayrollExportSources> {
  const { calculation, closeVersion, mappingVersion, employeeMappings, codeMappings, employeeResults } =
    await readPayrollCalculationSources(input);
  const employeeResultIds = (employeeResults ?? []).map((result) => result.id);
  const employeeIds = (employeeResults ?? []).map((result) => result.employee_record_id);
  const { dailyResults, resultSources, accountEvents, correctionRequests } = await readPayrollEmployeeSources(
    input,
    employeeResultIds,
    employeeIds,
  );
  const correctionRequestIds = (correctionRequests ?? []).map((request) => request.id);
  const [correctionApplications, { standbyAllowanceRules, onCallCoverage }] = await Promise.all([
    readPayrollCorrectionApplications(input, correctionRequestIds),
    readStandbyAllowanceSources(input, closeVersion.closed_at),
  ]);
  return {
    calculation,
    closeVersion,
    mappingVersion,
    employeeMappings,
    codeMappings,
    employeeResults,
    employeeIds,
    dailyResults,
    resultSources,
    accountEvents,
    correctionRequests,
    correctionApplications,
    standbyAllowanceRules,
    onCallCoverage,
  };
}

// The Bereitschaftspauschale's setting history (at most 500 rows, which
// save_standby_allowance_rule enforces) and the period's on-call shifts as of
// the close: a shift written after the close never changes what this close
// version pays. A closed period's dates keep their amount, since a setting
// change may not start in or before it.
async function readStandbyAllowanceSources(
  input: PayrollExportSourceInput,
  closedAt: string,
): Promise<Pick<PayrollExportSources, 'standbyAllowanceRules' | 'onCallCoverage'>> {
  const { admin, context, periodStartDate, periodEndDate } = input;
  const { data: standbyAllowanceRules, error: rulesError } = await loggedRead(
    'generatePayrollExport: standby_allowance_rules read failed',
    admin
      .from('standby_allowance_rules')
      .select('*')
      .eq('organization_id', context.orgId)
      .order('effective_from')
      .order('recorded_at')
      .order('id'),
  );
  if (rulesError) throw new Error('load_failed');
  // Without a Pauschale in force on a date of the period, no shift can earn anything.
  if (
    !standbyAllowancePaysWithin(
      toStandbyAllowanceRules(standbyAllowanceRules),
      periodStartDate,
      periodEndDate,
    )
  )
    return { standbyAllowanceRules, onCallCoverage: [] };
  const { data: coverage } = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_on_call_coverage', {
          p_organization_id: context.orgId,
          p_from: getBerlinInstant(`${periodStartDate}T00:00`),
          p_until: getBerlinInstant(`${addLocalDays(periodEndDate, 1)}T00:00`),
          p_as_of: closedAt,
        })
        .range(from, to),
    PERIOD_SOURCE_ROW_CAP,
  ).then(requirePeriodRows);
  return {
    standbyAllowanceRules,
    onCallCoverage: coverage.map((shift) => ({
      shiftId: shift.shift_id,
      startsAt: shift.starts_at,
      endsAt: shift.ends_at,
      memberIds: shift.member_ids,
    })),
  };
}

// The calculation, close and mapping versions with their mapping and result
// rows. A missing version stops the export as export_context_missing, a failed
// read with its own error, so the log names the cause.
async function readPayrollCalculationSources(
  input: PayrollExportSourceInput,
): Promise<
  Pick<
    PayrollExportSources,
    | 'calculation'
    | 'closeVersion'
    | 'mappingVersion'
    | 'employeeMappings'
    | 'codeMappings'
    | 'employeeResults'
  >
> {
  const { admin, context, calculationId, closeVersionId, mappingVersionId } = input;
  const [
    { data: calculation, error: calculationError },
    { data: closeVersion, error: closeVersionError },
    { data: mappingVersion, error: mappingVersionError },
    { data: employeeMappings },
    { data: codeMappings },
    { data: employeeResults },
  ] = await Promise.all([
    admin
      .from('time_period_calculations')
      .select('*')
      .eq('organization_id', context.orgId)
      .eq('id', calculationId)
      .maybeSingle(),
    admin
      .from('time_period_close_versions')
      .select('*')
      .eq('organization_id', context.orgId)
      .eq('id', closeVersionId)
      .maybeSingle(),
    admin
      .from('payroll_mapping_versions')
      .select('*')
      .eq('organization_id', context.orgId)
      .eq('id', mappingVersionId)
      .maybeSingle(),
    readCompleteRows(
      (from, to) =>
        admin
          .from('payroll_employee_mappings')
          .select('*')
          .eq('organization_id', context.orgId)
          .eq('mapping_version_id', mappingVersionId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('payroll_code_mappings')
          .select('*')
          .eq('organization_id', context.orgId)
          .eq('mapping_version_id', mappingVersionId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_period_employee_results')
          .select('*')
          .eq('organization_id', context.orgId)
          .eq('calculation_id', calculationId)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
  ]);
  const readError = calculationError ?? closeVersionError ?? mappingVersionError;
  if (readError) throw readError;
  if (!calculation || !closeVersion || !mappingVersion) throw new Error('export_context_missing');
  return { calculation, closeVersion, mappingVersion, employeeMappings, codeMappings, employeeResults };
}

// The daily results, result sources, account events and correction requests
// of the period's employee results.
async function readPayrollEmployeeSources(
  input: PayrollExportSourceInput,
  employeeResultIds: readonly string[],
  employeeIds: readonly string[],
): Promise<
  Pick<PayrollExportSources, 'dailyResults' | 'resultSources' | 'accountEvents' | 'correctionRequests'>
> {
  const { admin, context, periodStartDate, periodEndDate } = input;
  const [
    { data: dailyResults },
    { data: resultSources },
    { data: accountEvents },
    { data: correctionRequests },
  ] = await Promise.all([
    readInBatches(employeeResultIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_period_daily_results')
            .select('*')
            .eq('organization_id', context.orgId)
            .in('employee_result_id', [...batch])
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ),
    ).then(requirePeriodRows),
    readInBatches(employeeResultIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_period_result_sources')
            .select('*')
            .eq('organization_id', context.orgId)
            .in('employee_result_id', [...batch])
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ),
    ).then(requirePeriodRows),
    readInBatches(employeeIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_account_events')
            .select('*')
            .eq('organization_id', context.orgId)
            .in('employee_record_id', [...batch])
            .gte('effective_date', periodStartDate)
            .lte('effective_date', periodEndDate)
            .in('event_kind', [...PAYROLL_ACCOUNT_EVENT_KINDS])
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ),
    ).then(requirePeriodRows),
    readInBatches(employeeIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_correction_requests')
            .select('id, subject_employee_record_id')
            .eq('organization_id', context.orgId)
            .in('subject_employee_record_id', [...batch])
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ),
    ).then(requirePeriodRows),
  ]);
  return { dailyResults, resultSources, accountEvents, correctionRequests };
}

async function readPayrollCorrectionApplications(
  input: PayrollExportSourceInput,
  correctionRequestIds: readonly string[],
): Promise<PayrollExportSources['correctionApplications']> {
  const { admin, context } = input;
  const { data: correctionApplications } = await readInBatches(correctionRequestIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_applications')
          .select('id, request_id, revision, source_fingerprint, before_snapshot, applied_snapshot')
          .eq('organization_id', context.orgId)
          .in('request_id', [...batch])
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ),
  ).then(requirePeriodRows);
  return correctionApplications;
}
