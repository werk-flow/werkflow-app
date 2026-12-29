import type { FieldSyncToday, FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { ClockStateContextValue } from '@/components/clock-state-context';
import { jobDetailHref } from '@/lib/jobs/routes';
import { phoneHref, routeHref } from '@/lib/ui/contact-links';
import { formatBerlin } from '@/lib/utils';

export type StartClock = Pick<
  ClockStateContextValue,
  'state' | 'confirmed' | 'isReady' | 'statusError' | 'marker' | 'isPending'
>;

/** Only the server's own clock state, never a local echo, can identify the current job. */
export function currentAssignment(clock: StartClock, day: FieldSyncToday, today: string) {
  const { state, confirmed } = clock;
  if (
    !clock.isReady ||
    clock.statusError ||
    clock.marker ||
    clock.isPending ||
    !state ||
    state !== confirmed ||
    state.organizationId !== day.organizationId ||
    day.berlinDate !== today ||
    formatBerlinLocalDate(state.fetchedAt) !== today ||
    !state.isClockedIn ||
    state.isOnBreak ||
    state.status !== 'working' ||
    state.currentActivity?.kind !== 'work' ||
    state.currentActivity.jobId !== state.activeJobId
  )
    return null;
  return day.assignments.find(({ jobId }) => jobId === state.activeJobId) ?? null;
}

export function visitTime({ startAt, endAt }: FieldSyncTodayAssignment['visits'][number]) {
  if (!startAt) return { start: null, end: null };
  const style =
    endAt && formatBerlinLocalDate(startAt) !== formatBerlinLocalDate(endAt) ? 'dayMonthTime' : 'time';
  return { start: formatBerlin(startAt, style), end: endAt ? formatBerlin(endAt, style) : null };
}

export function workerStartRow(assignment: FieldSyncTodayAssignment) {
  const { instructions, project } = assignment;
  return {
    href: `${jobDetailHref(
      { id: assignment.jobId, jobNumber: assignment.jobNumber },
      project ? { id: project.projectNumber, projectNumber: project.projectNumber } : null,
    )}?von=heute`,
    place: assignment.siteAddress ?? assignment.siteName,
    nextStep: instructions.find((instruction) => !instruction.done)?.content ?? null,
    instructionsDone: instructions.length > 0 && instructions.every((instruction) => instruction.done),
  };
}

export function currentVisitDetails(assignment: FieldSyncTodayAssignment) {
  const phone = [assignment.contactPhone, assignment.customerPhone].find(
    (value) => value && /\d/.test(value),
  );
  const only = assignment.visits.length === 1 && assignment.visits[0];
  const time = only && visitTime(only);
  return {
    window: time && time.start && time.end ? `${time.start}–${time.end}` : null,
    route: assignment.siteAddress?.trim() ? routeHref(assignment.siteAddress) : null,
    call: phone ? phoneHref(phone) : null,
  };
}
