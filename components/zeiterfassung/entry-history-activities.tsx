'use client';

import { StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import type { ActivityDay } from '@/lib/time-tracking/activity-days';
import { intervalAnchor, type ActivityInterval } from '@/lib/time-tracking/activity-intervals';
import { intervalDurationLabel, intervalSpanLabel } from '@/lib/time-tracking/activity-interval-labels';
import { TIME_ACTIVITY_LABELS, TIME_ENTRY_STATUS_LABELS, type TimeEntry } from '@/lib/time-tracking/types';
import { isEntryInClosedPeriod } from '@/lib/time-tracking/closed-period-dates';
import { activityCorrectsTimeOnly, type SplitInterval } from '@/lib/time-corrections/entry-source';
import { formatBerlin } from '@/lib/utils';
import { EntryHistoryRowAction, type EntryHistoryRowActionProps } from './entry-history-row-action';

// An employee's Verlauf: their days, newest first, each with one row per
// activity in time order (from, to, duration, job). The office keeps the
// entry table (entry-history.tsx).

export type EntryHistoryActivitiesProps = Omit<EntryHistoryRowActionProps, 'entry' | 'align' | 'interval'> & {
  days: readonly ActivityDay[];
  intervals: ReadonlyMap<string, SplitInterval | null>;
  /** Number and title of each job the activities name, by id. */
  jobLabels: Readonly<Record<string, string>>;
};

/**
 * The entry the row's action works on: one with a correction in review, else
 * the viewer's pending submission, else the activity's start.
 */
function actionEntry(interval: ActivityInterval): TimeEntry {
  const edges = [interval.start, interval.end].filter((edge) => edge !== null);
  return (
    edges.find((edge) => edge.pendingCorrectionRequestId) ??
    edges.find((edge) => edge.status === 'pending' && edge.isManual) ??
    intervalAnchor(interval)
  );
}

/**
 * The end, when a correction of the start leaves it as it is: a legacy
 * clock-out or break start is its own record, and an edit of an applied
 * correction moves only the fact it names, so the row corrects it on its own.
 * A segment's end changes with the segment; a pending or closed-month end
 * shows its state through the row's first action.
 */
function separatelyCorrectedEnd(
  interval: ActivityInterval,
  primary: TimeEntry,
  closedPeriods: EntryHistoryActivitiesProps['closedPeriods'],
): TimeEntry | null {
  const { start, end } = interval;
  if (!start || !end || primary !== start) return null;
  if (end.status !== 'approved' || end.pendingCorrectionRequestId) return null;
  if (isEntryInClosedPeriod(end, closedPeriods)) return null;
  // What an edit moves: the segment, or the entry. An applied correction's entry is one fact, also
  // when it keeps the segment it was recorded in.
  const source = (edge: TimeEntry) =>
    (edge.correctionApplicationId ? undefined : edge.canonicalSegmentId) ?? edge.id;
  return source(end) === source(start) ? null : end;
}

function ActivityRow({
  interval,
  intervals,
  jobLabels,
  ...actionProps
}: Omit<EntryHistoryActivitiesProps, 'days'> & { interval: ActivityInterval }) {
  const entry = actionEntry(interval);
  const end = separatelyCorrectedEnd(interval, entry, actionProps.closedPeriods);
  const jobLabel = interval.jobId ? jobLabels[interval.jobId] : undefined;
  const isManual = interval.start?.isManual === true || interval.end?.isManual === true;
  return (
    <ListRow className="flex-wrap" data-time-entry={entry.id} data-time-entry-status={interval.status}>
      {/* A phone puts the action below the activity, so the job keeps the row's width. */}
      <div className="min-w-0 flex-1 basis-64 space-y-0.5">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{TIME_ACTIVITY_LABELS[interval.kind]}</span>
          <span className="tabular-nums">{intervalSpanLabel(interval)}</span>
          <span className="tabular-nums text-muted-foreground">{intervalDurationLabel(interval)}</span>
        </p>
        {jobLabel ? <p className="break-words text-sm text-muted-foreground">{jobLabel}</p> : null}
        {interval.status !== 'approved' || isManual ? (
          <p className="flex flex-wrap gap-1.5">
            {interval.status !== 'approved' ? (
              <StatusPill domain="timeEntry" state={interval.status} size="sm">
                {TIME_ENTRY_STATUS_LABELS[interval.status]}
              </StatusPill>
            ) : null}
            {isManual ? (
              <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs">Nachgetragen</span>
            ) : null}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <EntryHistoryRowAction
          entry={entry}
          interval={intervals.get(entry.id) ?? undefined}
          timeOnly={activityCorrectsTimeOnly(interval.kind, entry)}
          {...actionProps}
        />
        {end ? (
          <EntryHistoryRowAction entry={end} correctLabel="Ende korrigieren" timeOnly {...actionProps} />
        ) : null}
      </div>
    </ListRow>
  );
}

/** The employee's days with their activities (`activityDays`). */
export function EntryHistoryActivities({ days, ...rowProps }: EntryHistoryActivitiesProps) {
  return (
    <div className="space-y-5">
      {days.map((day) => (
        <section key={day.date} aria-labelledby={`history-day-${day.date}`} className="space-y-2">
          <h3 id={`history-day-${day.date}`} className="text-sm font-medium text-muted-foreground">
            {formatBerlin(day.date, 'longWeekdayDate')}
          </h3>
          {day.intervals.map((interval) => (
            <ActivityRow key={interval.id} interval={interval} {...rowProps} />
          ))}
        </section>
      ))}
    </div>
  );
}
