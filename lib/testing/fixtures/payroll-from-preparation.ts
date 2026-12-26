import type { Tables } from '@werkflow/database-types';
import type { PayrollExportSources } from '@/lib/time-accounts/payroll-export-sources';
import type { TimePeriodPreparationPayload } from '@/lib/time-accounts/period-sources';
import { PAYROLL_CODE_ROWS } from '@/lib/time-accounts/payroll-mapping';
import { z } from '@/lib/zod';

/**
 * The payroll export's sources of one closed month, taken from what the preparation stored for it:
 * the daily rows and their recorded sources, with a payroll reference and a code for everything.
 */

const CREATED = '2026-12-01T00:00:00Z';
const ORG = 'org-1';

const dailySchema = z.object({
  id: z.string(),
  employee_result_id: z.string(),
  employee_record_id: z.string(),
  local_date: z.string(),
  activity_kind: z.enum(['work', 'travel', 'break', 'standby', 'callout', 'internal_activity']),
  credit_percentage: z.number(),
  credited_minutes: z.number(),
  credited_seconds: z.number(),
  source_minutes: z.number(),
  source_seconds: z.number(),
});
const sourceSchema = z.object({
  daily_result_id: z.string(),
  employee_result_id: z.string(),
  source_kind: z.enum(['time_segment', 'correction_application', 'legacy_entry']),
  source_id: z.string().nullable(),
  source_key: z.string().nullable(),
  source_snapshot: z.record(z.string(), z.json()),
});

const CALCULATION: PayrollExportSources['calculation'] = {
  absence_minutes: 0,
  account_event_minutes: 0,
  calculation_schema_version: 1,
  credited_minutes: 0,
  generated_at: CREATED,
  generated_by: 'office',
  id: 'calculation',
  organization_id: ORG,
  overtime_minutes: 0,
  period_id: 'period',
  source_fingerprint: 'fingerprint',
  source_seconds: 0,
  target_minutes: 0,
  version: 1,
};

const CLOSE_VERSION: PayrollExportSources['closeVersion'] = {
  calculation_id: 'calculation',
  closed_at: CREATED,
  closed_by: 'office',
  closing_balance_total_minutes: 0,
  id: 'close',
  opening_balance_total_minutes: 0,
  organization_id: ORG,
  period_delta_total_minutes: 0,
  period_id: 'period',
  source_fingerprint: 'fingerprint',
  supersedes_close_version_id: null,
  version: 1,
};

const MAPPING_VERSION: PayrollExportSources['mappingVersion'] = {
  confirmed_at: CREATED,
  confirmed_by: 'office',
  generator_compatibility_version: 'p1-23-v1',
  id: 'mapping',
  operation_id: 'operation',
  organization_id: ORG,
  profile_id: 'profile',
  request_hash: 'hash',
  version: 1,
};

const employeeResult = ([employee, id]: [string, string]): Tables<'time_period_employee_results'> => ({
  account_event_minutes: 0,
  authoritative_targets: true,
  calculation_id: 'calculation',
  closing_balance_minutes: 0,
  created_at: CREATED,
  credited_minutes: 0,
  employee_record_id: employee,
  id,
  organization_id: ORG,
  overtime_candidate_minutes: 0,
  period_delta_minutes: 0,
  policy_version_id: 'policy',
  previous_balance_minutes: 0,
  sickness_minutes: 0,
  source_minutes: 0,
  source_seconds: 0,
  target_minutes: 0,
  vacation_minutes: 0,
});

export function payrollSourcesOf(prepared: TimePeriodPreparationPayload): PayrollExportSources {
  const dailies = z.array(dailySchema).parse(prepared.dailyPayload);
  const results = new Map(dailies.map((daily) => [daily.employee_record_id, daily.employee_result_id]));
  return {
    calculation: CALCULATION,
    closeVersion: CLOSE_VERSION,
    mappingVersion: MAPPING_VERSION,
    employeeMappings: [...results.keys()].map((employee) => ({
      created_at: CREATED,
      employee_record_id: employee,
      external_employee_reference: `PN-${employee}`,
      id: `mapping-${employee}`,
      mapping_version_id: 'mapping',
      organization_id: ORG,
    })),
    codeMappings: PAYROLL_CODE_ROWS.map((codeRow, index) => ({
      activity_kind: codeRow.activityKind,
      created_at: CREATED,
      id: `code-${index}`,
      mapping_version_id: 'mapping',
      organization_id: ORG,
      output_code: `code-${index}`,
      value_kind: codeRow.valueKind,
    })),
    employeeResults: [...results].map(employeeResult),
    employeeIds: [...results.keys()],
    dailyResults: dailies.map((daily) => ({
      ...daily,
      created_at: CREATED,
      night_minutes: 0,
      organization_id: ORG,
      public_holiday_minutes: 0,
      rounding_delta_seconds: 0,
      sickness_minutes: 0,
      standby_context: null,
      sunday_minutes: 0,
      target_minutes: 0,
      travel_role: null,
      travel_route: null,
      vacation_minutes: 0,
    })),
    resultSources: z
      .array(sourceSchema)
      .parse(prepared.sourcePayload)
      .map((source, index) => ({
        ...source,
        created_at: CREATED,
        id: `source-${index}`,
        organization_id: ORG,
        source_fingerprint: 'fingerprint',
      })),
    accountEvents: [],
    correctionRequests: [],
    correctionApplications: [],
    standbyAllowanceRules: [],
    onCallCoverage: [],
  };
}
