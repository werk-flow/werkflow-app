import { isJsonRecord, jsonRecordOrEmpty } from '@/lib/supabase/json';
import { entryBusinessDate } from '@/lib/time-tracking/closed-period-dates';
import { distributeCreditedMinutes } from './export';
import { PAYROLL_ACCOUNT_EVENT_KINDS, type PayrollExportSources } from './payroll-export-sources';
import { countStandbyAllowance, toStandbyAllowanceRules } from './standby-allowance';
import type { Json } from '@werkflow/database-types';
import type {
  PayrollExportAllowanceRow,
  PayrollExportAllocationRow,
  PayrollExportCorrectionRow,
  PayrollExportValueRow,
  PayrollValueKind,
} from './types';
import { requireJsonRecord, requirePresent } from './validation';

// The value, allocation and correction rows of a payroll export, built from
// its loaded sources. A missing employee mapping or an invalid source snapshot
// stops the export with its named error.

type PayrollEmployeeResult = PayrollExportSources['employeeResults'][number];
type PayrollExternalReferences = Map<
  string,
  PayrollExportSources['employeeMappings'][number]['external_employee_reference']
>;

export type PayrollExportRows = {
  valueRows: PayrollExportValueRow[];
  allocationRows: PayrollExportAllocationRow[];
  correctionRows: PayrollExportCorrectionRow[];
  allowanceRows: PayrollExportAllowanceRow[];
};

function isPayrollAccountEventKind(kind: string): kind is (typeof PAYROLL_ACCOUNT_EVENT_KINDS)[number] {
  return PAYROLL_ACCOUNT_EVENT_KINDS.some((payrollKind) => payrollKind === kind);
}

/** The policy versions each employee's days followed when the month was prepared, by employee and date. */
type PreparedPolicies = ReadonlyMap<string, ReadonlyMap<string, { id: string } | null>>;

/**
 * Every row of the export, each list sorted by row id. Without `preparedPolicies`, a day without
 * recorded time names the version of the month's last day.
 */
export function buildPayrollExportRows(
  sources: PayrollExportSources,
  period: { period_start_date: string; period_end_date: string },
  preparedPolicies: PreparedPolicies = new Map(),
): PayrollExportRows {
  const { calculation, employeeMappings, codeMappings, employeeResults, employeeIds } = sources;
  const { dailyResults, resultSources, accountEvents, correctionRequests, correctionApplications } = sources;
  const externalByEmployee = new Map(
    (employeeMappings ?? []).map((mapping) => [
      mapping.employee_record_id,
      mapping.external_employee_reference,
    ]),
  );
  for (const employeeId of employeeIds) {
    if (!externalByEmployee.get(employeeId)?.trim()) throw new Error('payroll_employee_mapping_missing');
  }
  const codeByKey = new Map(
    (codeMappings ?? []).map((mapping) => [
      `${mapping.value_kind}|${mapping.activity_kind ?? ''}`,
      mapping.output_code,
    ]),
  );
  const resultById = new Map((employeeResults ?? []).map((result) => [result.id, result]));
  const resultByEmployeeRecordId = new Map(
    (employeeResults ?? []).map((result) => [result.employee_record_id, result]),
  );
  const dailyById = new Map((dailyResults ?? []).map((daily) => [daily.id, daily]));
  const requestEmployeeById = new Map(
    (correctionRequests ?? []).map((request) => [request.id, request.subject_employee_record_id]),
  );
  const outputCodeFor = (valueKind: string, activityKind = ''): string =>
    codeByKey.get(`${valueKind}|${activityKind}`) ?? codeByKey.get(`${valueKind}|`) ?? '';
  const valueRows = buildPayrollValueRows({
    calculation,
    period,
    dailyResults,
    employeeResults,
    accountEvents,
    policyVersionOf: dailyPolicyVersions(sources, period, preparedPolicies),
    resultById,
    resultByEmployeeRecordId,
    externalByEmployee,
    outputCodeFor,
  });
  const allocationRows = buildPayrollAllocationRows({
    resultSources,
    dailyById,
    resultById,
    externalByEmployee,
  });
  const correctionRows = buildPayrollCorrectionRows({
    correctionApplications,
    resultSources,
    requestEmployeeById,
    period,
  });
  const allowanceRows = buildPayrollAllowanceRows({
    sources,
    period,
    externalByEmployee,
    outputCode: codeByKey.get('standby_allowance|'),
  });
  valueRows.sort((left, right) => left.rowId.localeCompare(right.rowId));
  allocationRows.sort((left, right) => left.rowId.localeCompare(right.rowId));
  correctionRows.sort((left, right) => left.rowId.localeCompare(right.rowId));
  return { valueRows, allocationRows, correctionRows, allowanceRows };
}

// The Bereitschaftspauschale per person and setting version, sorted by person
// and version. A mapping from before the Pauschale has no code for it; an
// export that carries one then stops as standby_allowance_code_missing.
function buildPayrollAllowanceRows(input: {
  sources: Pick<PayrollExportSources, 'standbyAllowanceRules' | 'onCallCoverage'>;
  period: { period_start_date: string; period_end_date: string };
  externalByEmployee: PayrollExternalReferences;
  outputCode: string | undefined;
}): PayrollExportAllowanceRow[] {
  const { sources, period, externalByEmployee, outputCode } = input;
  const counts = countStandbyAllowance({
    rules: toStandbyAllowanceRules(sources.standbyAllowanceRules),
    shifts: sources.onCallCoverage,
    periodStartDate: period.period_start_date,
    periodEndDate: period.period_end_date,
  });
  if (counts.length === 0) return [];
  if (!outputCode?.trim()) throw new Error('standby_allowance_code_missing');
  return counts.map((allowance) => {
    const externalEmployeeReference = externalByEmployee.get(allowance.employeeRecordId);
    // An on-call person outside the mapping stops the export, as a workforce member does.
    if (!externalEmployeeReference?.trim()) throw new Error('payroll_employee_mapping_missing');
    return {
      rowId: `${allowance.ruleId}:${allowance.employeeRecordId}`,
      employeeRecordId: allowance.employeeRecordId,
      externalEmployeeReference,
      localDate: period.period_end_date,
      valueKind: 'standby_allowance',
      outputCode,
      unit: allowance.unit,
      count: allowance.count,
      amountPerUnitCents: allowance.amountPerUnitCents,
      amountCents: allowance.amountCents,
      settingVersionId: allowance.ruleId,
    };
  });
}

type PayrollValueInput = {
  rowId: string;
  employeeRecordId: string;
  localDate: string;
  valueKind: PayrollValueKind;
  activityKind?: string;
  sourceSeconds?: number;
  minutes: number;
  roundingDeltaSeconds?: number;
  policyVersionId: string;
};

type AppendPayrollValue = (input: PayrollValueInput) => void;

type PayrollDailyResult = PayrollExportSources['dailyResults'][number];

/**
 * The policy version that calculated a daily row. Recorded time stores it with its sources. A day
 * without any takes it from the policies as of the preparation, as long as those agree with every
 * version the month stored for the employee. Otherwise it is unknown, and the row keeps the
 * version of the month's last day.
 */
function dailyPolicyVersions(
  { dailyResults, employeeResults, resultSources }: PayrollExportSources,
  period: { period_end_date: string },
  preparedPolicies: PreparedPolicies,
): (daily: PayrollDailyResult, result: PayrollEmployeeResult) => string {
  const storedByDaily = new Map<string, string>();
  for (const { daily_result_id: dailyId, source_snapshot: snapshot } of resultSources) {
    const { policyVersionId } = requireJsonRecord(snapshot, 'period_source_snapshot_invalid');
    if (dailyId && typeof policyVersionId === 'string') storedByDaily.set(dailyId, policyVersionId);
  }
  const preparedOn = (employeeId: string, date: string) => preparedPolicies.get(employeeId)?.get(date)?.id;
  const storedVersions = [
    ...employeeResults.map((result) => ({
      employeeId: result.employee_record_id,
      date: period.period_end_date,
      version: result.policy_version_id ?? undefined,
    })),
    ...dailyResults
      .filter(({ id }) => storedByDaily.has(id))
      .map((daily) => ({
        employeeId: daily.employee_record_id,
        date: daily.local_date,
        version: storedByDaily.get(daily.id),
      })),
  ];
  const contradicted = new Set(
    storedVersions
      .filter(({ employeeId, date, version }) => preparedOn(employeeId, date) !== version)
      .map(({ employeeId }) => employeeId),
  );
  return (daily, result) => {
    const prepared = contradicted.has(daily.employee_record_id)
      ? undefined
      : preparedOn(daily.employee_record_id, daily.local_date);
    return storedByDaily.get(daily.id) ?? prepared ?? result.policy_version_id ?? '';
  };
}

/** What rounding recorded seconds to whole minutes added, to the millisecond the database stores. */
const roundingDeltaOf = (minutes: number, seconds: number): number =>
  (minutes * 60_000 - Math.round(seconds * 1_000)) / 1_000;

function buildPayrollValueRows(input: {
  calculation: { version: number };
  period: { period_end_date: string };
  dailyResults: PayrollExportSources['dailyResults'];
  employeeResults: PayrollExportSources['employeeResults'];
  accountEvents: PayrollExportSources['accountEvents'];
  policyVersionOf: ReturnType<typeof dailyPolicyVersions>;
  resultById: Map<string, PayrollEmployeeResult>;
  resultByEmployeeRecordId: Map<string, PayrollEmployeeResult>;
  externalByEmployee: PayrollExternalReferences;
  outputCodeFor: (valueKind: string, activityKind?: string) => string;
}): PayrollExportValueRow[] {
  const { calculation, period, dailyResults, employeeResults, accountEvents } = input;
  const { policyVersionOf, resultById, resultByEmployeeRecordId, externalByEmployee, outputCodeFor } = input;
  const valueRows: PayrollExportValueRow[] = [];
  const appendValue: AppendPayrollValue = (input) => {
    if (input.minutes === 0 && (input.sourceSeconds ?? 0) === 0) return;
    valueRows.push({
      rowId: input.rowId,
      employeeRecordId: input.employeeRecordId,
      externalEmployeeReference: requirePresent(
        externalByEmployee.get(input.employeeRecordId),
        'payroll_employee_mapping_missing',
      ),
      localDate: input.localDate,
      valueKind: input.valueKind,
      outputCode: outputCodeFor(input.valueKind, input.activityKind),
      sourceSeconds: input.sourceSeconds ?? 0,
      minutes: input.minutes,
      roundingDeltaSeconds: input.roundingDeltaSeconds ?? 0,
      policyVersionId: input.policyVersionId,
      calculationVersion: calculation.version,
    });
  };
  appendDailyValues(dailyResults, resultById, policyVersionOf, appendValue);
  appendEmployeeResultValues(employeeResults, period, appendValue);
  appendAccountEventValues(accountEvents, resultByEmployeeRecordId, appendValue);
  return valueRows;
}

function appendDailyValues(
  dailyResults: PayrollExportSources['dailyResults'],
  resultById: Map<string, PayrollEmployeeResult>,
  policyVersionOf: ReturnType<typeof dailyPolicyVersions>,
  appendValue: AppendPayrollValue,
): void {
  for (const daily of dailyResults ?? []) {
    const result = resultById.get(daily.employee_result_id);
    if (!result) continue;
    const common = {
      employeeRecordId: daily.employee_record_id,
      localDate: daily.local_date,
      policyVersionId: policyVersionOf(daily, result),
    };
    appendValue({
      ...common,
      rowId: `${daily.id}:source`,
      valueKind: 'source_attendance',
      sourceSeconds: Number(daily.source_seconds),
      minutes: daily.source_minutes,
      // The stored difference belongs to the credited time; the recorded time has its own.
      roundingDeltaSeconds: roundingDeltaOf(daily.source_minutes, Number(daily.source_seconds)),
    });
    appendValue({
      ...common,
      rowId: `${daily.id}:effective`,
      valueKind: 'effective_attendance',
      sourceSeconds: Number(daily.credited_seconds),
      minutes: daily.credited_minutes,
      roundingDeltaSeconds: Number(daily.rounding_delta_seconds),
    });
    appendValue({
      ...common,
      rowId: `${daily.id}:credited`,
      valueKind: 'credited_activity',
      activityKind: daily.activity_kind,
      sourceSeconds: Number(daily.source_seconds),
      minutes: daily.credited_minutes,
      roundingDeltaSeconds: Number(daily.rounding_delta_seconds),
    });
    for (const [valueKind, minutes] of [
      ['vacation', daily.vacation_minutes],
      ['sickness', daily.sickness_minutes],
      ['night_supplement', daily.night_minutes],
      ['sunday_supplement', daily.sunday_minutes],
      ['public_holiday_supplement', daily.public_holiday_minutes],
    ] as const)
      appendValue({
        ...common,
        rowId: `${daily.id}:${valueKind}`,
        valueKind,
        minutes,
      });
  }
}

function appendEmployeeResultValues(
  employeeResults: PayrollExportSources['employeeResults'],
  period: { period_end_date: string },
  appendValue: AppendPayrollValue,
): void {
  for (const result of employeeResults ?? []) {
    const common = {
      employeeRecordId: result.employee_record_id,
      localDate: period.period_end_date,
      policyVersionId: result.policy_version_id ?? '',
    };
    appendValue({
      ...common,
      rowId: `${result.id}:target`,
      valueKind: 'target',
      minutes: result.target_minutes,
    });
    appendValue({
      ...common,
      rowId: `${result.id}:overtime`,
      valueKind: 'overtime',
      minutes: result.overtime_candidate_minutes,
    });
    appendValue({
      ...common,
      rowId: `${result.id}:opening`,
      valueKind: 'opening_balance',
      minutes: result.previous_balance_minutes,
    });
    appendValue({
      ...common,
      rowId: `${result.id}:closing`,
      valueKind: 'closing_balance',
      minutes: result.closing_balance_minutes,
    });
  }
}

function appendAccountEventValues(
  accountEvents: PayrollExportSources['accountEvents'],
  resultByEmployeeRecordId: Map<string, PayrollEmployeeResult>,
  appendValue: AppendPayrollValue,
): void {
  for (const event of accountEvents ?? []) {
    if (!isPayrollAccountEventKind(event.event_kind)) continue;
    const result = resultByEmployeeRecordId.get(event.employee_record_id);
    appendValue({
      rowId: `${event.id}:${event.event_kind}`,
      employeeRecordId: event.employee_record_id,
      localDate: event.effective_date,
      valueKind: event.event_kind,
      minutes: event.minutes,
      policyVersionId: result?.policy_version_id ?? '',
    });
  }
}

function buildPayrollAllocationRows(input: {
  resultSources: PayrollExportSources['resultSources'];
  dailyById: Map<string, PayrollExportSources['dailyResults'][number]>;
  resultById: Map<string, PayrollEmployeeResult>;
  externalByEmployee: PayrollExternalReferences;
}): PayrollExportAllocationRow[] {
  const { resultSources, dailyById, resultById, externalByEmployee } = input;
  const allocationMinutesBySourceId = new Map<string, number>();
  const sourcesByDailyResultId = new Map<string, Array<NonNullable<typeof resultSources>[number]>>();
  for (const source of resultSources ?? []) {
    if (!source.daily_result_id) continue;
    const list = sourcesByDailyResultId.get(source.daily_result_id) ?? [];
    list.push(source);
    sourcesByDailyResultId.set(source.daily_result_id, list);
  }
  for (const [dailyResultId, dailySources] of sourcesByDailyResultId) {
    const daily = dailyById.get(dailyResultId);
    if (!daily) continue;
    const distribution = distributeCreditedMinutes(
      dailySources.map((source) => ({
        id: source.id,
        sourceSeconds: Number(
          requireJsonRecord(source.source_snapshot, 'period_source_snapshot_invalid').sourceSeconds ?? 0,
        ),
      })),
      daily.credited_minutes,
    );
    for (const [sourceId, minutes] of distribution) allocationMinutesBySourceId.set(sourceId, minutes);
  }
  const allocationRows: PayrollExportAllocationRow[] = (resultSources ?? []).flatMap((source) => {
    if (!source.daily_result_id) return [];
    const daily = dailyById.get(source.daily_result_id);
    const result = resultById.get(source.employee_result_id);
    if (!daily || !result) return [];
    const snapshot = requireJsonRecord(source.source_snapshot, 'period_source_snapshot_invalid');
    const sourceSeconds = Number(snapshot.sourceSeconds ?? 0);
    const creditedMinutes = allocationMinutesBySourceId.get(source.id) ?? 0;
    return [
      {
        rowId: source.id,
        employeeRecordId: result.employee_record_id,
        externalEmployeeReference: requirePresent(
          externalByEmployee.get(result.employee_record_id),
          'payroll_employee_mapping_missing',
        ),
        localDate: daily.local_date,
        activityKind: daily.activity_kind,
        sourceReference: `${source.source_kind}:${source.source_id ?? source.source_key}`,
        sourceSeconds,
        creditedMinutes,
        allocationKind: String(snapshot.allocationKind ?? 'unallocated'),
        jobNumber: String(snapshot.jobNumber ?? ''),
        projectNumber: String(snapshot.projectNumber ?? ''),
      },
    ];
  });
  return allocationRows;
}

function buildPayrollCorrectionRows(input: {
  correctionApplications: PayrollExportSources['correctionApplications'];
  resultSources: PayrollExportSources['resultSources'];
  requestEmployeeById: Map<
    string,
    PayrollExportSources['correctionRequests'][number]['subject_employee_record_id']
  >;
  period: { period_start_date: string; period_end_date: string };
}): PayrollExportCorrectionRow[] {
  const { correctionApplications, resultSources, requestEmployeeById, period } = input;
  // The month's time can come from a correction without a fact in it: a shift that still ran when it
  // was corrected has no end there. Such a source's key is the application's id, a colon and the fact's id.
  // Months prepared before sources had a key hold the application's id itself.
  const countedApplicationIds = new Set(
    resultSources
      .filter(({ source_kind: kind }) => kind === 'correction_application')
      .map(({ source_id: id, source_key: key }) => id ?? key?.split(':', 1)[0]),
  );
  // A correction belongs to the day of each fact it replaced or set, as its closed-period guard in
  // the database counts it. A removal sets no fact. An end at 00:00 belongs to the day it ends.
  const changesPeriod = (snapshot: Json): boolean => {
    const { facts } = jsonRecordOrEmpty(snapshot);
    return (Array.isArray(facts) ? facts : []).some((fact: unknown) => {
      if (!isJsonRecord(fact) || typeof fact.timestamp !== 'string') return false;
      const isEnd = fact.entryType === 'clock_out' || fact.entryType === 'break_end';
      const date = entryBusinessDate({
        timestamp: fact.timestamp,
        entryType: isEnd ? 'clock_out' : 'clock_in',
      });
      return period.period_start_date <= date && date <= period.period_end_date;
    });
  };
  const correctionRows: PayrollExportCorrectionRow[] = (correctionApplications ?? []).flatMap(
    (application) => {
      const employeeRecordId = requestEmployeeById.get(application.request_id);
      const affectsPeriod =
        countedApplicationIds.has(application.id) ||
        changesPeriod(application.before_snapshot) ||
        changesPeriod(application.applied_snapshot);
      if (!employeeRecordId || !affectsPeriod) return [];
      return [
        {
          rowId: application.id,
          employeeRecordId,
          requestId: application.request_id,
          revision: Number(application.revision),
          applicationId: application.id,
          sourceFingerprint: application.source_fingerprint,
        },
      ];
    },
  );
  return correctionRows;
}
