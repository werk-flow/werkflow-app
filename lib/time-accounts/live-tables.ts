import type { RealtimeTable } from '@/lib/realtime/tables';

/**
 * The published roots behind the period list. Every period RPC, including a
 * finding decision, bumps `time_periods`; export generation writes
 * `payroll_exports`. The rest are the sources of a person's targets and
 * absences: the hint of a closed month computes them again
 * (lib/time-accounts/closed-month-differences.ts), and so do the Berufsschule
 * minutes of the period review. A new version of a rule bumps its
 * `time_account_policies` row.
 */
export const TIME_PERIOD_LIST_LIVE_TABLES = [
  'time_periods',
  'organization_responsibility_configurations',
  'organization_responsibility_assignments',
  'organization_responsibility_delegations',
  'payroll_exports',
  'vacation_requests',
  'sickness_reports',
  'school_days',
  'work_schedules',
  'employment_conditions',
  'employee_records',
  'organization_settings',
  'organization_closure_days',
  'time_account_policy_assignments',
  'time_account_policies',
] as const satisfies readonly RealtimeTable[];

/**
 * The period detail also shows the sessions that still run in the period,
 * because they block the close: a clock-out elsewhere must lift the block.
 */
export const TIME_PERIOD_DETAIL_LIVE_TABLES = [
  ...TIME_PERIOD_LIST_LIVE_TABLES,
  'time_sessions',
] as const satisfies readonly RealtimeTable[];

/**
 * The published roots behind Zeiterfassung → Regeln & Export. A new policy
 * version bumps its `time_account_policies` row; an opening-date correction
 * and an approved adjustment bump `time_accounts`; a closed period locks
 * opening dates; a linked person's name comes from `profiles`. The payroll
 * mapping is not published: a table saved from an older version is refused
 * with `stale_version`, and a refresh keeps a table with unsaved edits
 * (`followMappingVersion`, werk-flow/werkflow-planning#360). The suggested
 * start date follows the earliest time record; clock events would re-read
 * the page on every punch for a suggestion.
 */
export const TIME_ACCOUNT_SETTINGS_LIVE_TABLES = [
  'time_account_policies',
  'time_account_policy_assignments',
  'time_accounts',
  'time_account_adjustment_requests',
  'time_periods',
  'employee_records',
  'profile_signals',
] as const satisfies readonly RealtimeTable[];
