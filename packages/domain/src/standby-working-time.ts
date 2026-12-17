import type { TimeActivitySelection, TimeStandbyContext } from '@werkflow/contracts/time-activity';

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

/** Whether a running activity is standby that is no working time under the day's rule. */
export function isUncountedStandby(
  activity: TimeActivitySelection | null | undefined,
  ruleCountsStandby: boolean,
): boolean {
  return activity?.kind === 'standby' && !standbyIsWorkingTime(activity.standbyContext, ruleCountsStandby);
}
