'use client';

import { Marker } from '@/components/ui/marker';
import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';
import { WEEKDAY_SHORT, type BoardColumn } from '@/lib/calendar/board-layout';
import {
  absenceItems,
  type BoardAbsenceItem,
  type BoardRowModel,
  type SchoolCalendarEntry,
} from '@/lib/calendar/board-model';
import { formatRefusalDate } from '@/lib/calendar/messages';
import type { CalendarJob } from '@/lib/jobs/types';
import type { SicknessCalendarEntry } from '@/lib/sickness/actions';
import type { VacationCalendarEntry } from '@/lib/vacation/calendar-actions';
import { useBoardAbsences } from '../board-absences-context';
import { BarSegment } from '../surface/bar-segment';
import { CalendarCard, visitDetails, unavailableAssigneeWarnings } from '../surface/calendar-card';
import { PHONE_DAY_CLASS } from './board-parts';

import type { RowOverlaps } from '@/lib/calendar/visit-overlaps';
import { dispatchStateFor, isStartedOccurrence } from '@/lib/calendar/board';
import type { DispatchRecipientDerivedState } from '@/lib/dispatch/types';
import type { CalendarSurfaceActions } from './types';
type Signals = {
  overlaps: ReadonlyMap<string, RowOverlaps>;
  running: ReadonlyMap<string, string>;
  nowMs: number;
  compact: boolean;
};

type DispatchByRecipient = ReadonlyMap<string, DispatchRecipientDerivedState>;

/** The Plantafel at phone width: one list per day instead of a cropped grid. */
export function PhoneBoard({
  columns,
  rowModels,
  jobsByRow,
  vacation,
  sickness,
  school,
  dispatch,
  overlaps,
  running,
  nowMs,
  compact,
  materialDemandJobIds,
  actions,
  headerLabels,
}: Signals & {
  columns: BoardColumn[];
  rowModels: BoardRowModel[];
  jobsByRow: ReadonlyMap<string, CalendarJob[]>;
  vacation: readonly VacationCalendarEntry[];
  sickness: readonly SicknessCalendarEntry[];
  school: readonly SchoolCalendarEntry[];
  dispatch: DispatchByRecipient;
  materialDemandJobIds: ReadonlySet<string>;
  actions: CalendarSurfaceActions;
  headerLabels: ReadonlyMap<string, string>;
}): React.JSX.Element {
  // The visible people's absences; each label already names the person.
  const absences = rowModels.flatMap((model) =>
    model.kind === 'person'
      ? absenceItems({ vacation, sickness, school, employeeRecordId: model.row.employeeRecordId })
      : [],
  );
  return (
    <div data-plantafel="" data-layout="list" className="divide-y" aria-label="Woche">
      {columns.map((column) => (
        <PhoneBoardDay
          key={column.date}
          column={column}
          label={headerLabels.get(column.date)}
          absences={absences.filter(
            (absence) => column.date >= absence.startDate && column.date < absence.endDateExclusive,
          )}
          visits={rowModels.flatMap((model) =>
            (jobsByRow.get(model.key) ?? [])
              .filter(
                (job) =>
                  job.plannedDate &&
                  column.date >= job.plannedDate &&
                  column.date < (job.endDateExclusive ?? `${job.plannedDate}!`),
              )
              .map((job) => ({ job, model })),
          )}
          // A manager's phone list carries the person's name on each card.
          showNames={rowModels.length > 1}
          overlaps={overlaps}
          running={running}
          nowMs={nowMs}
          compact={compact}
          dispatch={dispatch}
          materialDemandJobIds={materialDemandJobIds}
          actions={actions}
        />
      ))}
    </div>
  );
}

const NO_VISITS = <EmptyState size="compact" title="Keine Termine." reason="Der Tag ist frei." done />;

type PhoneBoardDayProps = Signals & {
  column: BoardColumn;
  label: string | undefined;
  absences: BoardAbsenceItem[];
  visits: { job: CalendarJob; model: BoardRowModel }[];
  showNames: boolean;
  dispatch: DispatchByRecipient;
  materialDemandJobIds: ReadonlySet<string>;
  actions: CalendarSurfaceActions;
};

/** One day of the phone list: its absences, then every row's visits in time order. */
function PhoneBoardDay({
  column,
  label,
  absences,
  visits,
  showNames,
  dispatch,
  overlaps,
  running,
  nowMs,
  compact,
  materialDemandJobIds,
  actions,
}: PhoneBoardDayProps): React.JSX.Element {
  const { people } = useBoardAbsences();
  return (
    <section
      data-calendar-day={column.date}
      tabIndex={-1}
      className={cn(PHONE_DAY_CLASS, 'focus-surface', column.isToday && 'border-y border-primary-text')}
      aria-label={`${WEEKDAY_SHORT[column.weekday]} ${formatRefusalDate(column.date)}`}
    >
      <h2 className="flex items-baseline gap-2 text-sm">
        <span className={cn('font-medium', column.isToday && 'text-primary-text')}>
          {WEEKDAY_SHORT[column.weekday]} {formatRefusalDate(column.date)}
        </span>
        {label && <span className="text-xs text-muted-foreground">{label}</span>}
      </h2>
      {absences.map(phoneAbsence)}
      {visits.length === 0
        ? NO_VISITS
        : visits.map(({ job, model }) => {
            const conflict = overlaps.get(model.key)?.visits.get(job.id)?.has(column.date) ?? false;
            const recordId = model.row?.employeeRecordId ?? null;
            const details = visitDetails(
              job,
              dispatchStateFor(dispatch, job.occurrenceId, recordId),
              materialDemandJobIds.has(job.jobId ?? ''),
            );
            return (
              <CalendarCard
                key={`${model.key}:${job.id}`}
                job={job}
                size="board"
                compact={compact}
                locked={isStartedOccurrence(job, nowMs)}
                {...unavailableAssigneeWarnings(job, people)}
                details={details}
                running={running.get(model.key) === job.id && column.isToday}
                conflict={conflict}
                className="min-h-11 w-full"
                onOpen={(element) => actions.onOpenCard(job, element, model.row, details)}
              >
                {conflict && (
                  <span className="self-end">
                    <Marker name="conflict" secondary>
                      Konflikt
                    </Marker>
                  </span>
                )}
                {showNames && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {model.row?.displayName ?? 'Ohne Zuweisung'}
                  </span>
                )}
              </CalendarCard>
            );
          })}
    </section>
  );
}

function phoneAbsence(absence: BoardAbsenceItem) {
  return (
    <BarSegment
      key={absence.key}
      tone={absence.pending ? 'absence-pending' : 'absence'}
      edge="single"
      school={absence.kind === 'school'}
      label={absence.label}
      startDate={absence.startDate}
      className={absence.kind === 'school' ? 'h-11' : 'h-6'}
    />
  );
}
