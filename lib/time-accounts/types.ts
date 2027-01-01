import type { StandbyRuleVersion } from '@/lib/time-tracking/standby-rule';
import type { TimeStandbyContext, TimeTravelRole, TimeTravelRoute } from '@werkflow/contracts/time-activity';
import type { TimeSegmentKind } from '@/lib/time-tracking/types';

export type TimeCreditPercentage = 0 | 50 | 100;
type TimeAbsenceTreatment = 'paid' | 'unpaid' | 'informational';
export type TimeSupplementKind = 'night' | 'sunday' | 'public_holiday';
type TimeFindingSeverity = 'informational' | 'approval_required' | 'close_blocked';
type TimeWarningKind =
  | 'break_duration'
  | 'daily_duration'
  | 'rest_duration'
  | 'night_work'
  | 'sunday_work'
  | 'public_holiday_work';

export type TimeCreditRule =
  | {
      activityKind: Exclude<TimeSegmentKind, 'travel' | 'standby'>;
      percentage: TimeCreditPercentage;
    }
  | {
      activityKind: 'travel';
      travelRoute: TimeTravelRoute;
      travelRole: TimeTravelRole;
      percentage: TimeCreditPercentage;
    }
  | {
      activityKind: 'standby';
      standbyContext: TimeStandbyContext;
      percentage: TimeCreditPercentage;
    };

type TimeSupplementRule = {
  supplementKind: TimeSupplementKind;
  eligibleActivityKinds: readonly TimeSegmentKind[];
  enabled: boolean;
};

export type TimeAccountPolicy = {
  id: string;
  version: number;
  effectiveFrom: string;
  creditRules: readonly TimeCreditRule[];
  supplementRules: readonly TimeSupplementRule[];
  nightWindow: { start: string; end: string } | null;
  vacationTreatment: TimeAbsenceTreatment;
  sicknessTreatment: TimeAbsenceTreatment;
  warningRules: readonly {
    warningKind: TimeWarningKind;
    enabled: boolean;
    severity: TimeFindingSeverity;
    thresholdMinutes: number | null;
  }[];
};

export type TimeActivityContext = {
  activityKind: TimeSegmentKind;
  travelRoute?: TimeTravelRoute | undefined;
  travelRole?: TimeTravelRole | undefined;
  standbyContext?: TimeStandbyContext | undefined;
};

export type TimeActivityInterval = TimeActivityContext & {
  sourceId: string;
  startedAt: string;
  endedAt: string;
  allocationKind?: string;
  jobId?: string | undefined;
  jobNumber?: string;
  projectId?: string | undefined;
  projectNumber?: string;
};

export type DailyTargetInput = {
  localDate: string;
  targetMinutes: number;
  source: 'schedule' | 'employment_condition' | 'default';
  vacationMinutes: number;
  sicknessMinutes: number;
  /** The normal target a Berufsschule day credits; shown in the period review, not stored. */
  schoolMinutes: number;
};

export type RoundedTimeBucket = TimeActivityContext & {
  localDate: string;
  sourceSeconds: number;
  sourceMinutes: number;
  creditedSeconds: number;
  creditedMinutes: number;
  roundingDeltaSeconds: number;
  percentage: TimeCreditPercentage;
  sourceIds: readonly string[];
};

export type SupplementBucket = {
  localDate: string;
  supplementKind: TimeSupplementKind;
  sourceSeconds: number;
  minutes: number;
  roundingDeltaSeconds: number;
  sourceIds: readonly string[];
};

type AccountEventInput = {
  id: string;
  kind: 'opening_balance' | 'manual_adjustment' | 'expiry' | 'payout';
  effectiveDate: string;
  minutes: number;
};

export type EmployeePeriodCalculationInput = {
  employeeRecordId: string;
  periodStart: string;
  periodEnd: string;
  /** The Zeitkonto's opening date: its opening balance already holds every day before it. */
  accountOpenedOn: string;
  previousBalanceMinutes: number;
  policy: TimeAccountPolicy;
  policyByDate?: ReadonlyMap<string, TimeAccountPolicy>;
  /** The organization's standby rule (`standby-rule.ts`): it credits standby, not the policy. */
  standbyRules: readonly StandbyRuleVersion[];
  activityIntervals: readonly TimeActivityInterval[];
  dailyTargets: readonly DailyTargetInput[];
  accountEvents: readonly AccountEventInput[];
  publicHolidayDates: ReadonlySet<string>;
};

export type EmployeePeriodCalculation = {
  employeeRecordId: string;
  periodStart: string;
  periodEnd: string;
  policyId: string;
  policyVersion: number;
  activityBuckets: readonly RoundedTimeBucket[];
  supplementBuckets: readonly SupplementBucket[];
  targetMinutes: number;
  sourceMinutes: number;
  creditedMinutes: number;
  vacationMinutes: number;
  sicknessMinutes: number;
  accountEventMinutes: number;
  periodDeltaMinutes: number;
  overtimeCandidateMinutes: number;
  previousBalanceMinutes: number;
  closingBalanceMinutes: number;
  hasAuthoritativeTargets: boolean;
};

export type PayrollValueKind =
  | 'target'
  | 'source_attendance'
  | 'effective_attendance'
  | 'credited_activity'
  | 'vacation'
  | 'sickness'
  | 'overtime'
  | 'night_supplement'
  | 'sunday_supplement'
  | 'public_holiday_supplement'
  | 'manual_adjustment'
  | 'expiry'
  | 'payout'
  | 'opening_balance'
  | 'closing_balance'
  | 'standby_allowance';

export type PayrollExportValueRow = {
  rowId: string;
  employeeRecordId: string;
  externalEmployeeReference: string;
  localDate: string;
  valueKind: PayrollValueKind;
  outputCode: string;
  sourceSeconds: number;
  minutes: number;
  roundingDeltaSeconds: number;
  policyVersionId: string;
  calculationVersion: number;
};

export type PayrollExportAllocationRow = {
  rowId: string;
  employeeRecordId: string;
  externalEmployeeReference: string;
  localDate: string;
  activityKind: TimeSegmentKind;
  sourceReference: string;
  sourceSeconds: number;
  creditedMinutes: number;
  allocationKind: string;
  jobNumber: string;
  projectNumber: string;
};

export type PayrollExportCorrectionRow = {
  rowId: string;
  employeeRecordId: string;
  requestId: string;
  revision: number;
  applicationId: string;
  sourceFingerprint: string;
};

/** The Bereitschaftspauschale of one person under one setting version (lib/time-accounts/standby-allowance.ts). */
export type PayrollExportAllowanceRow = {
  rowId: string;
  employeeRecordId: string;
  externalEmployeeReference: string;
  /** The period's last day, as the period's totals carry it. */
  localDate: string;
  valueKind: 'standby_allowance';
  outputCode: string;
  unit: 'week' | 'shift';
  count: number;
  amountPerUnitCents: number;
  amountCents: number;
  /** The `standby_allowance_rules` row the amount comes from. */
  settingVersionId: string;
};

type PayrollExportManifest = {
  schemaVersion: 1;
  exportId: string;
  exportVersion: number;
  supersedesExportId: string | null;
  organizationId: string;
  periodStart: string;
  periodEnd: string;
  closeVersion: number;
  mappingVersion: number;
  generatorVersion: string;
  generatedAt: string;
  scope: 'organization_period';
};

export type PayrollExportInput = {
  manifest: PayrollExportManifest;
  valueRows: readonly PayrollExportValueRow[];
  allocationRows: readonly PayrollExportAllocationRow[];
  correctionRows: readonly PayrollExportCorrectionRow[];
  allowanceRows: readonly PayrollExportAllowanceRow[];
};

export type PayrollExportPackage = {
  bytes: Uint8Array;
  sha256: string;
  files: Readonly<Record<string, Uint8Array>>;
};
