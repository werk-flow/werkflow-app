import type { FieldSyncTodayAssignment } from '@werkflow/contracts/today';
import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';
import type { LiveClockState } from '@werkflow/domain/clock-state';
import type { StoredReport } from '@/reports/report-store';
import type { DayState } from '@/store/day';

// What „Heute“ shows of one of today's visits. The order is the server's: by the first start.

/** „07:12“ in Berlin. */
export const timeOf = (instant: string): string => formatBerlinLocalDateTime(instant).slice(11, 16);

/** „07:30–12:00 Uhr“, each planned window of the day in turn, or „Ganztägig“. */
export const visitTimes = ({ visits }: Pick<FieldSyncTodayAssignment, 'visits'>): string =>
  visits
    .map(({ startAt, endAt }) => (startAt && endAt ? `${timeOf(startAt)}–${timeOf(endAt)} Uhr` : 'Ganztägig'))
    .join(', ');

/**
 * What the person's clock runs on this job, or null. The day names no state of a job, so nothing else is
 * said about it.
 */
export function visitState(jobId: string, clock: LiveClockState | null): 'work' | 'travel' | 'break' | null {
  if (!clock?.isClockedIn) return null;
  const { currentActivity, resumeActivity } = clock;
  if (currentActivity?.kind === 'break') return resumeActivity?.jobId === jobId ? 'break' : null;
  if (currentActivity?.jobId !== jobId) return null;
  return currentActivity.kind === 'travel' ? 'travel' : 'work';
}

type Call = { name: string | null; number: string; url: string };
/** What the phone dials: the digits, and a plus only in front. */
function callTo(name: string | null, number: string | null): Call | null {
  const digits = number?.replace(/\D/g, '');
  if (!number || !digits) return null;
  return { name, number, url: `tel:${number.trim().startsWith('+') ? '+' : ''}${digits}` };
}
/** Whom „Anrufen“ calls: the contact on site, else the customer; null without a number. */
export const callOf = ({
  contactName,
  contactPhone,
  customerName,
  customerPhone,
}: Pick<
  FieldSyncTodayAssignment,
  'contactName' | 'contactPhone' | 'customerName' | 'customerPhone'
>): Call | null => callTo(contactName, contactPhone) ?? callTo(customerName, customerPhone);

/** The address in the phone's maps: Android asks with any map app, an iPhone starts the route in Apple's. */
export const routeUrl = (os: string, address: string): string =>
  `${os === 'ios' ? 'https://maps.apple.com/?daddr=' : 'geo:0,0?q='}${encodeURIComponent(address)}`;

/**
 * The drafts no visit of today leads to, so nobody forgets them on the phone. None while the day may
 * still come: then nobody knows whose Einsatz shows its own.
 */
export const draftsElsewhere = <Report extends Pick<StoredReport, 'jobId' | 'form' | 'state'>>(
  reports: readonly Report[] | null,
  { day, noAnswer }: Pick<DayState, 'day' | 'noAnswer'>,
): Report[] =>
  !reports || (!day && !noAnswer)
    ? []
    : reports.filter(
        ({ jobId, form, state }) =>
          state === 'draft' && form && !day?.assignments.some((visit) => visit.jobId === jobId),
      );
