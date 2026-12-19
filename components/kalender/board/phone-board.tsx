'use client';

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
import { CalendarCard, unavailableAssigneeWarnings } from '../surface/calendar-card';
import { PHONE_DAY_CLASS } from './board-parts';
import { boardCardChips } from './board-row-card';
import type { CalendarSurfaceActions } from './types';

type DispatchByRecipient = ReadonlyMap<
  string,
  'ausstehend' | 'bestaetigt' | 'uebernommen' | 'rueckfrage' | 'nicht_moeglich'
>;

/** The Plantafel at phone width: one list per day instead of a cropped grid. */
export function PhoneBoard({
  columns,
  rowModels,
  jobsByRow,
  vacation,
  sickness,
  school,
  dispatch,
  materialDemandJobIds,
  actions,
  headerLabels,
}: {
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
          dispatch={dispatch}
          materialDemandJobIds={materialDemandJobIds}
          actions={actions}
        />
      ))}
    </div>
  );
}

const NO_VISITS = <EmptyState size="compact" title="Keine Termine." reason="Der Tag ist frei." done />;

/** One day of the phone list: its absences, then every row's visits in time order. */
function PhoneBoardDay({
  column,
  label,
  absences,
  visits,
  showNames,
  dispatch,
  materialDemandJobIds,
  actions,
}: {
  column: BoardColumn;
  label: string | undefined;
  absences: BoardAbsenceItem[];
  visits: { job: CalendarJob; model: BoardRowModel }[];
  showNames: boolean;
  dispatch: DispatchByRecipient;
  materialDemandJobIds: ReadonlySet<string>;
  actions: CalendarSurfaceActions;
}): React.JSX.Element {
  const { people } = useBoardAbsences();
  return (
    <section
      className={cn(PHONE_DAY_CLASS, column.isToday && 'border-y border-primary-text')}
      aria-label={`${WEEKDAY_SHORT[column.weekday]} ${formatRefusalDate(column.date)}`}
    >
      <h2 className="flex items-baseline gap-2 text-sm">
        {/* The design draws the day in the text font's 700, which the heading font does not hold. */}
        <span className={cn('font-sans tracking-normal font-bold', column.isToday && 'text-primary-text')}>
          {WEEKDAY_SHORT[column.weekday]} {formatRefusalDate(column.date)}
        </span>
        {label && <span className="text-xs text-muted-foreground">{label}</span>}
      </h2>
      {absences.map((absence) => (
        <BarSegment
          key={absence.key}
          tone={absence.pending ? 'absence-pending' : 'absence'}
          edge="single"
          label={absence.label}
          startDate={absence.startDate}
          className="h-6"
        />
      ))}
      {visits.length === 0
        ? NO_VISITS
        : visits.map(({ job, model }) => {
            const recordId = model.kind === 'person' ? model.row.employeeRecordId : null;
            const warnings = unavailableAssigneeWarnings(job, people);
            return (
              <CalendarCard
                key={`${model.key}:${job.id}`}
                job={job}
                size="board"
                chips={boardCardChips(job, {
                  unavailable: warnings.chips,
                  dispatchState: dispatch.get(`${job.occurrenceId}:${recordId}`) ?? 'nicht_gesendet',
                  materialDemand: materialDemandJobIds.has(job.jobId ?? ''),
                })}
                alert={warnings.alert}
                className="min-h-11 w-full"
                onOpen={(element) =>
                  actions.onOpenCard(job, element, model.kind === 'person' ? model.row : null)
                }
              >
                {showNames && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {model.kind === 'person' ? model.row.displayName : 'Ohne Zuweisung'}
                  </span>
                )}
              </CalendarCard>
            );
          })}
    </section>
  );
}
