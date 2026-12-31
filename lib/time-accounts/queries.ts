import 'server-only';

import { addLocalDays, formatBerlinLocalDate, getBusinessTodayIso } from '@werkflow/domain/berlin';
import {
  findEffectiveResponsibilityHolder,
  loadResponsibilityRuntimeState,
} from '@/lib/responsibilities/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { Tables } from '@werkflow/database-types';
import { jsonRecordOrEmpty } from '@/lib/supabase/json';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { readTimeAccountManagement, requireAuth } from './access';
import {
  type PendingAdjustment,
  readDecidableRecordIds,
  readLatestFindingDecisions,
  readPendingAdjustments,
} from './decision-reads';
import { type ClosedMonth, type MonthDifference, readMonthDifferences } from './closed-month-differences';
import { canCorrectOpeningDate } from './opening-dates';
import { type OpeningDateCorrection, type OpeningDateFacts, readOpeningDateFacts } from './opening-reads';
import { payrollCodesByKey } from './payroll-mapping';
import { type CurrentPayrollMapping, readCurrentPayrollMapping } from './payroll-mapping-server';
import { periodCloseState } from './period-finding-groups';
import { type PeriodResultRow, toPeriodResultRows } from './period-results';
import { readPeriodSchoolMinutes } from './period-school-minutes';
import { describePolicyVersions, type PolicyVersionLine } from './policy-versions';
import { getBerlinInstant, PERIOD_SOURCE_ROW_CAP, requirePeriodRows } from './period-sources';
import type {
  PayrollExportState,
  TimeFindingDecision,
  TimeFindingKind,
  TimePeriodState,
} from './presentation';
import {
  byEmployeeName,
  mapEmployeeNames,
  type NamedEmployee,
  type NamedProfile,
  readEmployeeNames,
  readProfiles,
  readRegion,
  requireRead,
  type ReaderContext,
  type TimeAccountRead,
} from './read-support';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

type SupabaseAdmin = ReturnType<typeof createSupabaseAdminClient>;

export type TimePeriodListItem = {
  id: string;
  startDate: string;
  endDate: string;
  state: TimePeriodState;
  calculationVersion: number | null;
  employeeCount: number;
  findingCount: number;
  blockingCount: number;
  closeVersion: number | null;
};

/** A time session without an end that started before the end of a period. */
export type OpenPeriodSession = {
  employeeRecordId: string;
  employeeName: string;
  startedAt: string;
  status: 'open' | 'recovery_required';
};

export type TimePeriodDetail = {
  canClose: boolean;
  /** A ready file from an earlier close is still downloadable in the history. */
  readyExportId: string | null;
  period: { id: string; startDate: string; endDate: string; state: TimePeriodState };
  calculation: {
    id: string;
    version: number;
    sourceFingerprint: string;
  } | null;
  /** Sorted by name; a person the preparation could not calculate carries causes, no minutes. */
  results: PeriodResultRow[];
  findings: Array<{
    id: string;
    employeeRecordId: string | null;
    employeeName: string | null;
    kind: TimeFindingKind;
    severity: string;
    explanation: Record<string, unknown>;
    decision: TimeFindingDecision | null;
    /** The caller may decide it: an organization-wide finding, or a person in their approval scope. */
    canApprove: boolean;
  }>;
  /** Live, not from the calculation: the database refuses the close while one exists. */
  openSessions: OpenPeriodSession[];
  /**
   * Live, sorted by name: whose days a closed month still counts as before, and what changed on
   * them. Admin and Büro only; absent means the caller's role is not told, and the page then says
   * nothing.
   */
  monthDifferences?: Array<MonthDifference & { employeeName: string }>;
  exports: Array<{
    id: string;
    version: number;
    state: PayrollExportState;
    documentId: string | null;
    createdAt: string;
  }>;
};

export type TimeAccountSettingsData = {
  policies: Array<{
    id: string;
    name: string;
    isDefault: boolean;
    /** The highest version number, the one a new assignment names. */
    version: number;
    /** Every version, latest start first, with its span and its state today. */
    versions: PolicyVersionLine[];
  }>;
  employeeCount: number;
  openAccountCount: number;
  /** The current payroll mapping version; null before the first confirmation. */
  payrollMapping: { version: number; confirmedAt: string } | null;
  /** The code per mapping row: the current version's, or the proposal before the first one. */
  payrollCodes: Record<string, string>;
  /** The first day of the oldest month without a closed period: the proposed rule and account start. */
  suggestedStartDate: string;
  /** A period covers a person from the entry date to the exit date, each when recorded. */
  missingAccounts: Array<{
    employeeRecordId: string;
    employeeName: string;
    entryDate: string | null;
    exitDate: string | null;
  }>;
  employees: Array<{
    employeeRecordId: string;
    employeeName: string;
    assignedPolicyId: string | null;
  }>;
  accounts: Array<{
    id: string;
    employeeRecordId: string;
    employeeName: string;
    currentBalanceMinutes: number;
    version: number;
    openedOn: string;
    /** No closed period ends on or after the opening date, so it may still be corrected. */
    canCorrectOpenedOn: boolean;
    openingCorrections: OpeningDateCorrection[];
  }>;
  pendingAdjustments: Array<Omit<PendingAdjustment, 'employeeRecordId'> & { employeeName: string }>;
};

async function readOpenSessionRows(admin: SupabaseAdmin, organizationId: string, periodEndDate: string) {
  const endInstant = getBerlinInstant(`${addLocalDays(periodEndDate, 1)}T00:00`);
  // One open session per employee (unique index), so the organization bounds the rows.
  const { data: sessions } = requirePeriodRows(
    await readCompleteRows(
      (from, to) =>
        admin
          .from('time_sessions')
          .select('id, employee_record_id, status, started_at')
          .eq('organization_id', organizationId)
          .is('ended_at', null)
          .lt('started_at', endInstant)
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ),
  );
  return sessions;
}

/**
 * Every session of the organization without an end that started before the
 * end of the period, with the employee's name. A failed read throws.
 */
export async function readOpenPeriodSessions(
  admin: SupabaseAdmin,
  organizationId: string,
  periodEndDate: string,
): Promise<OpenPeriodSession[]> {
  const sessions = await readOpenSessionRows(admin, organizationId, periodEndDate);
  if (sessions.length === 0) return [];
  const names = await readEmployeeNames(
    admin,
    organizationId,
    sessions.map((session) => session.employee_record_id),
  );
  return sessions
    .map((session) => ({
      employeeRecordId: session.employee_record_id,
      employeeName: names.get(session.employee_record_id) ?? 'Unbekannt',
      startedAt: session.started_at,
      status: session.status === 'recovery_required' ? ('recovery_required' as const) : ('open' as const),
    }))
    .sort((left, right) => left.employeeName.localeCompare(right.employeeName, 'de'));
}

export async function getTimePeriods(): Promise<TimeAccountRead<TimePeriodListItem[]>> {
  const context = await requireAuth();
  const management = await readTimeAccountManagement(context);
  if (!management.success) return { success: false, error: 'read_failed' };
  if (!management.canManage) return { success: true, data: [] };
  return readRegion('getTimePeriods: period list failed', () => readTimePeriodList(context));
}

async function readListFindings(admin: SupabaseAdmin, orgId: string, calculationIds: string[]) {
  // Same latest decision as readLatestFindingDecisions, without a request per batch of finding ids.
  const { data } = await readInBatches(calculationIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_period_findings')
          .select(
            'calculation_id, severity, finding_kind, employee_record_id, session_start:explanation->>startedAt, decisions:time_period_finding_decisions(decision)',
          )
          .eq('organization_id', orgId)
          .in('calculation_id', [...batch])
          .order('decided_at', { referencedTable: 'decisions', ascending: false })
          .order('id', { referencedTable: 'decisions' })
          .limit(1, { referencedTable: 'decisions' })
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ),
  ).then(requirePeriodRows);
  return Map.groupBy(data, (finding) => finding.calculation_id);
}

function closedMonths(
  periods: ReadonlyArray<Pick<Tables<'time_periods'>, 'period_start_date' | 'period_end_date' | 'state'>>,
): ClosedMonth[] {
  return periods
    .filter(({ state }) => state === 'closed')
    .map(({ period_start_date, period_end_date }) => ({ start: period_start_date, end: period_end_date }));
}

async function readTimePeriodList(
  context: ReaderContext & { isManagerOrAbove: boolean },
): Promise<TimePeriodListItem[]> {
  const admin = createSupabaseAdminClient();
  const { data: periods } = await readCompleteRows(
    (from, to) =>
      admin
        .from('time_periods')
        .select(
          `
          id, period_start_date, period_end_date, state,
          calculation:time_period_calculations!time_periods_current_calculation_org_fkey(
            id, version, results:time_period_employee_results(count)
          ),
          close:time_period_close_versions!time_periods_current_close_org_fkey(version)
        `,
        )
        .eq('organization_id', context.orgId)
        .order('period_start_date', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  ).then(requirePeriodRows);
  const calculationIds = periods.flatMap(({ calculation }) => (calculation ? [calculation.id] : []));
  const latestOpen = periods.find((period) => period.state !== 'closed');
  const [byCalculation, sessions, differencesByMonth] = await Promise.all([
    readListFindings(admin, context.orgId, calculationIds),
    latestOpen ? readOpenSessionRows(admin, context.orgId, latestOpen.period_end_date) : [],
    readMonthDifferences(admin, context.orgId, context.isManagerOrAbove ? closedMonths(periods) : []),
  ]);
  const clocks = sessions.map((session) => ({
    employeeRecordId: session.employee_record_id,
    startedAt: session.started_at,
    startedOn: formatBerlinLocalDate(session.started_at),
  }));
  return periods.map((period) => {
    const { calculation } = period;
    const findings = (calculation ? (byCalculation.get(calculation.id) ?? []) : []).map((finding) => ({
      kind: finding.finding_kind,
      employeeRecordId: finding.employee_record_id,
      explanation: { startedAt: finding.session_start },
      severity: finding.severity,
      decision: finding.decisions[0]?.decision ?? null,
    }));
    const { blockedCount, unresolvedApprovalCount, liveSessions } = periodCloseState({
      findings,
      openSessions:
        period.state === 'closed' ? [] : clocks.filter((clock) => clock.startedOn <= period.period_end_date),
    });
    return {
      id: period.id,
      startDate: period.period_start_date,
      endDate: period.period_end_date,
      state: period.state,
      calculationVersion: calculation?.version ?? null,
      employeeCount: calculation?.results[0]?.count ?? 0,
      findingCount:
        findings.length +
        liveSessions.length +
        (differencesByMonth.get(period.period_start_date)?.length ?? 0),
      blockingCount: blockedCount + unresolvedApprovalCount,
      closeVersion: period.close?.version ?? null,
    };
  });
}

/** `data: null` means no such period for this caller: the page answers 404. */
export async function getTimePeriodDetail(
  periodIdInput: string,
): Promise<TimeAccountRead<TimePeriodDetail | null>> {
  const parsedPeriodId = uuidSchema.safeParse(periodIdInput);
  if (!parsedPeriodId.success) return { success: true, data: null };
  const periodId = parsedPeriodId.data;
  const context = await requireAuth();
  const management = await readTimeAccountManagement(context);
  if (!management.success) return { success: false, error: 'read_failed' };
  if (!management.canManage) return { success: true, data: null };
  return readRegion('getTimePeriodDetail: period detail failed', () =>
    readTimePeriodDetail(context, periodId),
  );
}

type PeriodDetailRow = Pick<
  Tables<'time_periods'>,
  | 'id'
  | 'period_start_date'
  | 'period_end_date'
  | 'state'
  | 'current_calculation_id'
  | 'current_close_version_id'
>;
type PeriodDetailCalculation = Pick<
  Tables<'time_period_calculations'>,
  'id' | 'version' | 'source_fingerprint'
>;
type PeriodDetailRows = {
  results: Tables<'time_period_employee_results'>[];
  findings: Tables<'time_period_findings'>[];
  exports: Pick<
    Tables<'payroll_exports'>,
    'id' | 'version' | 'state' | 'document_id' | 'created_at' | 'close_version_id'
  >[];
  openSessions: OpenPeriodSession[];
};

async function readTimePeriodDetail(
  context: ReaderContext & { isManagerOrAbove: boolean },
  periodId: string,
): Promise<TimePeriodDetail | null> {
  const admin = createSupabaseAdminClient();
  const period = requireRead(
    await admin
      .from('time_periods')
      .select(
        'id, period_start_date, period_end_date, state, current_calculation_id, current_close_version_id',
      )
      .eq('organization_id', context.orgId)
      .eq('id', periodId)
      .maybeSingle(),
  );
  if (!period) return null;
  const calculation = period.current_calculation_id
    ? requireRead(
        await admin
          .from('time_period_calculations')
          .select('id, version, source_fingerprint')
          .eq('organization_id', context.orgId)
          .eq('id', period.current_calculation_id)
          .single(),
      )
    : null;
  const [rows, differencesByMonth, responsibility] = await Promise.all([
    readPeriodDetailRows(admin, context, { periodId, period, calculation }),
    context.isManagerOrAbove ? readMonthDifferences(admin, context.orgId, closedMonths([period])) : null,
    period.state === 'closed' ? null : loadResponsibilityRuntimeState(context.orgId),
  ]);
  if (period.state !== 'closed' && !responsibility) throw new Error('responsibility_load_failed');
  const canClose = Boolean(
    responsibility &&
      findEffectiveResponsibilityHolder(responsibility, {
        responsibility: 'time_approval',
        actorUserId: context.userId,
      }),
  );
  const differences = differencesByMonth && (differencesByMonth.get(period.period_start_date) ?? []);
  const findingRecordIds = [
    ...new Set(
      rows.findings.flatMap((finding) => (finding.employee_record_id ? [finding.employee_record_id] : [])),
    ),
  ];
  const [nameByEmployee, decisionByFinding, decidableRecordIds, schoolMinutesByEmployee] = await Promise.all([
    readEmployeeNames(admin, context.orgId, [
      ...rows.results.map((result) => result.employee_record_id),
      ...findingRecordIds,
      ...(differences ?? []).map(({ employeeRecordId }) => employeeRecordId),
    ]),
    readLatestFindingDecisions(
      admin,
      context.orgId,
      rows.findings.map((finding) => finding.id),
    ),
    readDecidableRecordIds(context, findingRecordIds),
    // School days are personal data that only Admin, Büro and the apprentice
    // read (werk-flow/werkflow-planning#165). A time-approval holder outside
    // the office sees the period without them, so no event their RLS
    // withholds can leave a note stale.
    context.isManagerOrAbove
      ? readPeriodSchoolMinutes(
          admin,
          context.orgId,
          { start: period.period_start_date, end: period.period_end_date },
          rows.results.map((result) => result.employee_record_id),
        )
      : new Map<string, number>(),
  ]);
  return toTimePeriodDetail({
    canClose,
    period,
    calculation,
    rows,
    nameByEmployee,
    schoolMinutesByEmployee,
    decisionByFinding,
    decidableRecordIds,
    differences,
  });
}

// The results, findings and exports of the period, and its live open sessions.
async function readPeriodDetailRows(
  admin: SupabaseAdmin,
  context: ReaderContext,
  target: { periodId: string; period: PeriodDetailRow; calculation: PeriodDetailCalculation | null },
): Promise<PeriodDetailRows> {
  const { periodId, period, calculation } = target;
  const [{ data: results }, { data: findings }, { data: exports }, openSessions] = await Promise.all([
    calculation
      ? readCompleteRows(
          (from, to) =>
            admin
              .from('time_period_employee_results')
              .select('*')
              .eq('organization_id', context.orgId)
              .eq('calculation_id', calculation.id)
              .order('id')
              .range(from, to),
          PERIOD_SOURCE_ROW_CAP,
        ).then(requirePeriodRows)
      : Promise.resolve({ data: [] }),
    calculation
      ? readCompleteRows(
          (from, to) =>
            admin
              .from('time_period_findings')
              .select('*')
              .eq('organization_id', context.orgId)
              .eq('calculation_id', calculation.id)
              .order('id')
              .range(from, to),
          PERIOD_SOURCE_ROW_CAP,
        ).then(requirePeriodRows)
      : Promise.resolve({ data: [] }),
    readCompleteRows(
      (from, to) =>
        admin
          .from('payroll_exports')
          .select('id, version, state, document_id, created_at, close_version_id')
          .eq('organization_id', context.orgId)
          .eq('period_id', periodId)
          .order('version', { ascending: false })
          .order('id')
          .range(from, to),
      PERIOD_SOURCE_ROW_CAP,
    ).then(requirePeriodRows),
    period.state === 'closed'
      ? Promise.resolve([])
      : readOpenPeriodSessions(admin, context.orgId, period.period_end_date),
  ]);
  return { results, findings, exports, openSessions };
}

function toTimePeriodDetail(input: {
  canClose: boolean;
  period: PeriodDetailRow;
  calculation: PeriodDetailCalculation | null;
  rows: PeriodDetailRows;
  nameByEmployee: Map<string, string>;
  schoolMinutesByEmployee: ReadonlyMap<string, number>;
  decisionByFinding: Map<string, TimeFindingDecision>;
  decidableRecordIds: Set<string>;
  differences: MonthDifference[] | null;
}): TimePeriodDetail {
  const { period, calculation, rows, nameByEmployee, decisionByFinding, decidableRecordIds } = input;
  const nameOf = (employeeRecordId: string) => nameByEmployee.get(employeeRecordId) ?? 'Unbekannt';
  return {
    canClose: input.canClose,
    readyExportId:
      period.state === 'closed' && period.current_close_version_id
        ? (rows.exports.find(
            (item) => item.state === 'ready' && item.close_version_id === period.current_close_version_id,
          )?.id ?? null)
        : null,
    period: {
      id: period.id,
      startDate: period.period_start_date,
      endDate: period.period_end_date,
      state: period.state,
    },
    calculation: calculation
      ? {
          id: calculation.id,
          version: calculation.version,
          sourceFingerprint: calculation.source_fingerprint,
        }
      : null,
    results: toPeriodResultRows(rows.results, rows.findings, nameByEmployee, input.schoolMinutesByEmployee),
    findings: rows.findings.map((finding) => ({
      id: finding.id,
      employeeRecordId: finding.employee_record_id,
      employeeName: finding.employee_record_id ? nameOf(finding.employee_record_id) : null,
      kind: finding.finding_kind,
      severity: finding.severity,
      explanation: jsonRecordOrEmpty(finding.explanation),
      decision: decisionByFinding.get(finding.id) ?? null,
      canApprove: finding.employee_record_id === null || decidableRecordIds.has(finding.employee_record_id),
    })),
    openSessions: rows.openSessions,
    ...(input.differences
      ? {
          monthDifferences: byEmployeeName(
            input.differences,
            ({ employeeRecordId }) => employeeRecordId,
            nameOf,
          ).map((difference) => ({ ...difference, employeeName: nameOf(difference.employeeRecordId) })),
        }
      : {}),
    exports: rows.exports.map((item) => ({
      id: item.id,
      version: item.version,
      state: item.state,
      documentId: item.document_id,
      createdAt: item.created_at,
    })),
  };
}

const EMPTY_TIME_ACCOUNT_SETTINGS: Omit<TimeAccountSettingsData, 'suggestedStartDate'> = {
  policies: [],
  employeeCount: 0,
  openAccountCount: 0,
  payrollMapping: null,
  payrollCodes: {},
  missingAccounts: [],
  employees: [],
  accounts: [],
  pendingAdjustments: [],
};

export async function getTimeAccountSettings(): Promise<TimeAccountRead<TimeAccountSettingsData>> {
  const context = await requireAuth();
  if (!canDoOfficeWork(context.role))
    return {
      success: true,
      data: { ...EMPTY_TIME_ACCOUNT_SETTINGS, suggestedStartDate: getBusinessTodayIso() },
    };
  return readRegion('getTimeAccountSettings: settings failed', () => readTimeAccountSettings(context));
}

type SettingsRows = {
  policies: Pick<Tables<'time_account_policies'>, 'id' | 'name' | 'is_default' | 'version'>[];
  employees: Array<NamedEmployee & Pick<Tables<'employee_records'>, 'entry_date' | 'exit_date'>>;
  accounts: Pick<
    Tables<'time_accounts'>,
    'id' | 'employee_record_id' | 'current_balance_minutes' | 'version' | 'opened_on'
  >[];
  mapping: Pick<Tables<'payroll_mapping_profiles'>, 'current_version_id'> | null;
  assignments: Pick<
    Tables<'time_account_policy_assignments'>,
    'employee_record_id' | 'policy_id' | 'valid_from' | 'valid_until'
  >[];
  pending: PendingAdjustment[];
};
type SettingsDetails = {
  profiles: NamedProfile[];
  versions: Pick<Tables<'time_account_policy_versions'>, 'policy_id' | 'effective_from' | 'version'>[];
  mapping: CurrentPayrollMapping | null;
  today: string;
  openingDates: OpeningDateFacts;
};

async function readTimeAccountSettings(context: ReaderContext): Promise<TimeAccountSettingsData> {
  const admin = createSupabaseAdminClient();
  const today = getBusinessTodayIso();
  const rows = await readSettingsRows(admin, context, today);
  const [profiles, { data: versions }, mapping, openingDates] = await Promise.all([
    readProfiles(admin, rows.employees),
    readInBatches(
      rows.policies.map((policy) => policy.id),
      (batch) =>
        readCompleteRows(
          (from, to) =>
            admin
              .from('time_account_policy_versions')
              .select('policy_id, effective_from, version')
              .eq('organization_id', context.orgId)
              .in('policy_id', [...batch])
              .order('version', { ascending: false })
              .order('id')
              .range(from, to),
          PERIOD_SOURCE_ROW_CAP,
        ),
    ).then(requirePeriodRows),
    readCurrentPayrollMapping(admin, context.orgId, rows.mapping?.current_version_id ?? null),
    readOpeningDateFacts(admin, context, today),
  ]);
  return toTimeAccountSettings(rows, { profiles, versions, mapping, openingDates, today });
}

// The organization's policies, employees, accounts, mapping profile, today's
// policy assignments and pending adjustments.
async function readSettingsRows(
  admin: SupabaseAdmin,
  context: ReaderContext,
  today: string,
): Promise<SettingsRows> {
  const [policies, { data: employees }, { data: accounts }, mapping, { data: assignments }, pending] =
    await Promise.all([
      admin
        .from('time_account_policies')
        .select('id, name, is_default, version')
        .eq('organization_id', context.orgId)
        .order('created_at')
        .then(requireRead),
      readCompleteRows(
        (from, to) =>
          admin
            .from('employee_records')
            .select('id, user_id, first_name, last_name, entry_date, exit_date')
            .eq('organization_id', context.orgId)
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ).then(requirePeriodRows),
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_accounts')
            .select('id, employee_record_id, current_balance_minutes, version, opened_on')
            .eq('organization_id', context.orgId)
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ).then(requirePeriodRows),
      admin
        .from('payroll_mapping_profiles')
        .select('current_version_id')
        .eq('organization_id', context.orgId)
        .maybeSingle()
        .then(requireRead),
      readCompleteRows(
        (from, to) =>
          admin
            .from('time_account_policy_assignments')
            .select('employee_record_id, policy_id, valid_from, valid_until')
            .eq('organization_id', context.orgId)
            .lte('valid_from', today)
            .or(`valid_until.is.null,valid_until.gte.${today}`)
            .order('valid_from', { ascending: false })
            .order('id')
            .range(from, to),
        PERIOD_SOURCE_ROW_CAP,
      ).then(requirePeriodRows),
      readPendingAdjustments(admin, context),
    ]);
  return { policies, employees, accounts, mapping, assignments, pending };
}

function toTimeAccountSettings(rows: SettingsRows, details: SettingsDetails): TimeAccountSettingsData {
  const { policies, employees, accounts, assignments, pending } = rows;
  const { profiles, versions, mapping, openingDates, today } = details;
  const employeeNameById = mapEmployeeNames(employees, profiles);
  const nameOf = (id: string): string => employeeNameById.get(id) ?? 'Unbekannt';
  const employeesByName = byEmployeeName(employees, (employee) => employee.id, nameOf);
  const accountsByName = byEmployeeName(accounts, (account) => account.employee_record_id, nameOf);
  const openEmployeeIds = new Set(accounts.map((account) => account.employee_record_id));
  const assignedPolicyByEmployee = new Map<string, string>();
  for (const assignment of assignments)
    if (!assignedPolicyByEmployee.has(assignment.employee_record_id))
      assignedPolicyByEmployee.set(assignment.employee_record_id, assignment.policy_id);
  const versionsByPolicy = Map.groupBy(versions, (version) => version.policy_id);
  return {
    policies: policies.map((policy) => {
      const policyVersions = versionsByPolicy.get(policy.id) ?? [];
      return {
        id: policy.id,
        name: policy.name,
        isDefault: policy.is_default,
        // The read orders by version, highest first.
        version: policyVersions[0]?.version ?? policy.version,
        versions: describePolicyVersions(policyVersions, today),
      };
    }),
    employeeCount: employees.length,
    openAccountCount: accounts.length,
    payrollMapping: mapping ? { version: mapping.version, confirmedAt: mapping.confirmedAt } : null,
    payrollCodes: payrollCodesByKey(mapping?.codes ?? null),
    suggestedStartDate: openingDates.suggestedStartDate,
    missingAccounts: employeesByName
      .filter((employee) => !openEmployeeIds.has(employee.id))
      .map((employee) => ({
        employeeRecordId: employee.id,
        employeeName: nameOf(employee.id),
        entryDate: employee.entry_date,
        exitDate: employee.exit_date,
      })),
    employees: employeesByName.map((employee) => ({
      employeeRecordId: employee.id,
      employeeName: nameOf(employee.id),
      assignedPolicyId: assignedPolicyByEmployee.get(employee.id) ?? null,
    })),
    accounts: accountsByName.map((account) => ({
      id: account.id,
      employeeRecordId: account.employee_record_id,
      employeeName: nameOf(account.employee_record_id),
      currentBalanceMinutes: account.current_balance_minutes,
      version: Number(account.version),
      openedOn: account.opened_on,
      canCorrectOpenedOn: canCorrectOpeningDate(account.opened_on, openingDates.latestClosedPeriodEnd),
      openingCorrections: openingDates.correctionsByAccount.get(account.id) ?? [],
    })),
    pendingAdjustments: pending.map(({ employeeRecordId, ...request }) => ({
      ...request,
      employeeName: nameOf(employeeRecordId),
    })),
  };
}
