import type { TimeActivitySelection, TimeEntry, TimeStandbyContext, WorkSession } from './types';

/**
 * One switch of the organization's standby rule (werk-flow/werkflow-planning#683):
 * from `effectiveFrom` (a Berlin date) on, standby without a call-out counts as
 * working time or not. A later start wins; on the same start the later recorded one.
 */
export type StandbyRuleVersion = {
  effectiveFrom: string;
  countsAsWorkingTime: boolean;
  recordedAt: string;
  /** The starting value of an organization that existed before the rule, no Admin's switch. */
  carriedOver: boolean;
};

/** The rows of `standby_working_time_rules` the day views and the Zeitkonto read. */
export type StandbyRuleRow = {
  effective_from: string;
  counts_as_working_time: boolean;
  recorded_at: string;
  carried_over: boolean;
};

/**
 * By start date, then by recording instant. The database writes `recorded_at`
 * with as many fractional digits as it needs, so the instants compare as
 * times, not as text. Within one millisecond the sort keeps the readers' order,
 * which the database sets at full precision (start, recording, id).
 */
function byStartThenRecorded(left: StandbyRuleVersion, right: StandbyRuleVersion): number {
  return left.effectiveFrom === right.effectiveFrom
    ? Date.parse(left.recordedAt) - Date.parse(right.recordedAt)
    : left.effectiveFrom.localeCompare(right.effectiveFrom);
}

export function toStandbyRuleVersions(rows: readonly StandbyRuleRow[]): StandbyRuleVersion[] {
  return rows
    .map((row) => ({
      effectiveFrom: row.effective_from,
      countsAsWorkingTime: row.counts_as_working_time,
      recordedAt: row.recorded_at,
      carriedOver: row.carried_over,
    }))
    .sort(byStartThenRecorded);
}

/**
 * The version in force on a Berlin date, or none before the first one. The
 * sort is stable: of two versions with the same start and recording, the later
 * one in the readers' order (by id, as the database orders them) wins.
 */
function standbyRuleOn(
  versions: readonly StandbyRuleVersion[],
  localDate: string,
): StandbyRuleVersion | undefined {
  return [...versions].sort(byStartThenRecorded).findLast((version) => version.effectiveFrom <= localDate);
}

/**
 * Whether standby without a call-out counts as working time on a Berlin date.
 * Without a version it does not: the default of a new organization.
 */
export function standbyCountsOn(versions: readonly StandbyRuleVersion[], localDate: string): boolean {
  return standbyRuleOn(versions, localDate)?.countsAsWorkingTime ?? false;
}

/**
 * The start of the versions carried over for an organization that existed
 * before the rule, reserved for them. A switch must start after it: one
 * before it would lose to the carried-over version from that day on. The
 * database refuses it too (save_standby_working_time_rule).
 */
export const STANDBY_RULE_CARRIED_OVER_FROM = '1970-01-01';

/**
 * Whether the rule decides the Zeitkonto's standby credit on a Berlin date:
 * always for an organization created with the rule, for an older one (a
 * carried-over version) from its first switch's start on. Before it, the
 * credit rules' standby weights stand, so the Zeitkonto moves only through an
 * audited switch.
 *
 * The database checks a stored credit on fewer days: only from the start of
 * an organization's first Admin switch on (app_private.standby_credit_checked_on),
 * so the previous release can still prepare a new organization's months after
 * an Instant Rollback. On every day it checks, this is true as well;
 * `standby-rule.property.test.ts` and supabase/tests/standby_working_time_rules.sql
 * prove the two agree.
 */
export function zeitkontoFollowsStandbyRule(
  versions: readonly StandbyRuleVersion[],
  localDate: string,
): boolean {
  return (
    !versions.some((version) => version.carriedOver) ||
    versions.some((version) => !version.carriedOver && version.effectiveFrom <= localDate)
  );
}

/**
 * The one rule the day, the week, the dashboard and the Zeitkonto share:
 * whether a standby is working time. Standby on site (Bereitschaftsdienst) always
 * is. Standby away from the site or without a place (Rufbereitschaft) is only
 * where the organization's rule counts it; its call-outs are an activity of
 * their own and always count.
 */
export function standbyIsWorkingTime(
  context: TimeStandbyContext | undefined,
  ruleCountsStandby: boolean,
): boolean {
  return context === 'on_site' || ruleCountsStandby;
}

/** The place of the standby an entry starts; undefined for any other activity and a legacy entry. */
function standbyContextOf(
  entry: Pick<TimeEntry, 'standbyContext' | 'activitySelection'>,
): TimeStandbyContext | undefined {
  if (entry.standbyContext) return entry.standbyContext;
  return entry.activitySelection?.kind === 'standby' ? entry.activitySelection.standbyContext : undefined;
}

/** Whether an entry starts standby that is no working time under the day's rule. */
export function startsUncountedStandby(
  entry: Pick<TimeEntry, 'activityKind' | 'standbyContext' | 'activitySelection'> | null,
  ruleCountsStandby: boolean,
): boolean {
  return (
    entry?.activityKind === 'standby' && !standbyIsWorkingTime(standbyContextOf(entry), ruleCountsStandby)
  );
}

/** Whether a running activity is standby that is no working time under the day's rule. */
export function isUncountedStandby(
  activity: TimeActivitySelection | null | undefined,
  ruleCountsStandby: boolean,
): boolean {
  return activity?.kind === 'standby' && !standbyIsWorkingTime(activity.standbyContext, ruleCountsStandby);
}

/** The minutes of the closed standby sessions that are no working time under the day's rule. */
export function uncountedStandbySessionMinutes(
  sessions: readonly WorkSession[],
  ruleCountsStandby: boolean,
): number {
  return sessions.reduce(
    (total, session) =>
      startsUncountedStandby(session.clockIn, ruleCountsStandby)
        ? total + (session.durationMinutes ?? 0)
        : total,
    0,
  );
}
