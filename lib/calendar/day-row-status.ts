import { ABSENCE_LABELS, type CalendarBoardDay } from './board';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { isOrgRole, type OrgRole } from '@/lib/roles';
import type { EffectiveResponsibilityHolder } from '@/lib/responsibilities/resolution';
import { canApproveEntries } from '@/lib/time-tracking/helpers';
import type { CalendarWorkBlock } from '@/lib/time-tracking/calendar-blocks';
import { isEntryInClosedPeriod, type ClosedTimePeriod } from '@/lib/time-tracking/closed-period-dates';

/**
 * A person's day in the day view: why it is not an ordinary working day, and
 * who may change the recorded time on it.
 */

/** The short note beside a person's name: absence first, then holiday or closure, then a day off. */
export function dayRowLabel(boardDay: CalendarBoardDay | undefined): string | null {
  if (!boardDay) return null;
  if (boardDay.absence?.type === 'school') return ABSENCE_LABELS.school;
  if (boardDay.absence)
    return boardDay.absence.type === 'vacation'
      ? boardDay.absence.portion === 'half_day'
        ? 'Urlaub (halber Tag)'
        : 'Urlaub'
      : 'Krank';
  if (boardDay.reason === 'holiday' || boardDay.reason === 'closure')
    return boardDay.label ?? (boardDay.reason === 'holiday' ? 'Feiertag' : 'Betriebsruhe');
  if (boardDay.reason === 'no_work_day' || boardDay.targetMinutes === 0) return 'Kein Arbeitstag';
  return null;
}

/** True when the timeline draws the day as off: a full absence, a non-working reason or no target. */
export function isDayRowOff(boardDay: CalendarBoardDay | undefined): boolean {
  return Boolean(
    boardDay &&
      (boardDay.absence?.portion === 'full' || boardDay.reason !== 'working' || boardDay.targetMinutes === 0),
  );
}

/**
 * Who may move or resize a recorded block, as `submitTimeCorrection` decides it:
 * a manager their own block, and another person's block only through the
 * caller's `time_approval` holder (`canApproveEntries`); employees correct
 * their time under Zeiterfassung.
 */
export function canManageBlock(
  block: CalendarWorkBlock,
  entryUserRole: string | null | undefined,
  viewer: {
    currentUserRole: OrgRole;
    currentUserId: string;
    approvalHolder: EffectiveResponsibilityHolder | null;
    closedPeriods: readonly ClosedTimePeriod[];
  },
): boolean {
  const { currentUserRole, currentUserId, approvalHolder, closedPeriods } = viewer;
  if (!canDoOfficeWork(currentUserRole)) return false;
  for (const entry of block.sourceEntries) {
    if (entry.status === 'pending_delete' || isEntryInClosedPeriod(entry, closedPeriods)) return false;
    // A corrected break shares its boundaries with the work beside it. Only Verlauf can move them.
    if (entry.recorded?.some(({ entryType }) => entryType === 'break_start' || entryType === 'break_end'))
      return false;
  }
  if (block.userId === currentUserId) return true;
  if (!entryUserRole || !isOrgRole(entryUserRole)) return false;
  return canApproveEntries(approvalHolder, block.userId, entryUserRole);
}
