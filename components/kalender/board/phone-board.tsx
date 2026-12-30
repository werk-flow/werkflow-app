'use client';

import { useId } from 'react';
import { cardProps } from '@/components/ui/card';
import { InitialsStack } from '@/components/ui/avatar';
import { getNameInitials } from '@/lib/members/profile-name';
import {
  boardDayKey,
  describePlannedHours,
  plannedHoursTotal,
  dispatchStateFor,
  isStartedOccurrence,
  absenceMark,
} from '@/lib/calendar/board';
import { WEEKDAY_SHORT, type BoardColumn } from '@/lib/calendar/board-layout';
import {
  absenceItems,
  occurrenceSpan,
  unavailabilityLabel,
  type BoardRowModel,
} from '@/lib/calendar/board-model';
import { formatRefusalDate } from '@/lib/calendar/messages';
import type { CalendarJob } from '@/lib/jobs/types';
import { unavailabilityOn } from '@/lib/planning/availability';
import { cn } from '@/lib/utils';
import { useBoardAbsences } from '../board-absences-context';
import { BarSegment } from '../surface/bar-segment';
import { CalendarCard, unavailableAssigneeWarnings, visitDetails } from '../surface/calendar-card';
import type { PlantafelProps } from './plantafel';
import type { PlantafelModel } from './use-plantafel-model';
import {
  loadingPhoneGroup,
  UNASSIGNED_HEADING,
  PHONE_NAME_CLASS,
  PhoneDates,
  PhoneGroup,
  PHONE_DAY_CLASS,
  PHONE_DAY_OFFSET,
} from './phone-week-parts';

type PhoneProps = Pick<
  PlantafelProps,
  'preferences' | 'vacation' | 'sickness' | 'school' | 'actions' | 'phoneSelection'
> & {
  model: PlantafelModel;
  nowMs: number;
  headerLabels: ReadonlyMap<string, string>;
};

/** Resolve each person's week once, including visits that continue past midnight. */
function phoneWeekRows(
  { model: { columns, rowModels, jobsByRow, days, planned }, vacation, sickness, school }: PhoneProps,
  mode: 'preview' | 'ready',
) {
  const preview = mode === 'preview';
  const dates = preview ? null : columns.map((c) => c.date);
  // The unassigned row may be absent from an individual day.
  const visible = preview ? rowModels.slice(0, PREVIEW_BLOCKS + 1) : rowModels;
  return visible.map((person) => {
    const row = person.row;
    const total = dates && row ? plannedHoursTotal(row.employeeRecordId, dates, days, planned) : null;
    const visits = (jobsByRow.get(person.key) ?? []).flatMap((job) => {
      const span = occurrenceSpan(job);
      return span ? [{ job, ...span }] : [];
    });
    visits.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.sortMinutes - b.sortMinutes);
    const absences = row
      ? absenceItems({
          employeeRecordId: row.employeeRecordId,
          vacation,
          sickness,
          school,
          omitPersonName: true,
        })
      : [];
    return { person, total, visits, absences };
  });
}

type PhoneRow = ReturnType<typeof phoneWeekRows>[number];

function phoneHeading({ person, total }: PhoneRow) {
  const row = person.row;
  if (!row) return UNASSIGNED_HEADING;
  const hours = total && describePlannedHours(total);
  return (
    <>
      <span aria-hidden="true" className="flex">
        <InitialsStack people={[{ name: row.displayName, initials: getNameInitials(row.displayName) }]} />
      </span>
      <span className={PHONE_NAME_CLASS}>{row.displayName}</span>
      {hours && total && (
        <span
          title={hours.description}
          className={cn(
            'ml-auto shrink-0 text-xs tabular-nums text-muted-foreground',
            total.overbooked && 'font-semibold text-destructive',
          )}
        >
          {hours.label.replace('/', ' von ')}
        </span>
      )}
    </>
  );
}

/** A missing or filtered schedule is no evidence for a free day. */
function dayNotice({ model, preferences, headerLabels }: PhoneProps, { row }: BoardRowModel, date: string) {
  if (!row) return 'Keine Termine ohne Zuweisung.';
  const unavailable = unavailabilityOn(row, date);
  if (unavailable) return unavailabilityLabel(unavailable);
  const key = boardDayKey(row.employeeRecordId, date);
  const day = model.days.get(key);
  if (!day) return 'Keine Angaben zur Arbeitszeit.';
  const reason = absenceMark(day);
  if (reason) return reason;
  if (day.reason !== 'working' || !day.targetMinutes || headerLabels.has(date)) return 'Kein Arbeitstag';
  if (!preferences.showJobs) return 'Termine ausgeblendet';
  if (
    preferences.memberUserIds !== null ||
    preferences.teamIds.length ||
    preferences.search.trim() ||
    preferences.dispatchStates.length ||
    preferences.onlyConflicts ||
    model.workDays.has(key)
  )
    return 'Keine Termine für diese Auswahl.';
  if (row.userId && model.actual?.has(`${row.userId}:${date}`)) return 'Arbeitszeit erfasst';
  return null;
}

function hasConflict(model: PlantafelModel, key: string, job: CalendarJob, date: string) {
  return model.overlaps.rows.get(key)?.visits.get(job.id)?.has(date) ?? false;
}

function PhoneVisit({
  props,
  person,
  column,
  job,
}: {
  props: PhoneProps;
  person: BoardRowModel;
  column: BoardColumn;
  job: CalendarJob;
}) {
  const { model, nowMs, actions, preferences } = props;
  const { people } = useBoardAbsences();
  const { row, key } = person;
  const details = visitDetails(
    job,
    dispatchStateFor(model.dispatch, job.occurrenceId, row?.employeeRecordId ?? null),
    model.materialDemandJobIds.has(job.jobId ?? ''),
  );
  return (
    <CalendarCard
      job={job}
      size="phone"
      compact={preferences.density === 'compact'}
      locked={isStartedOccurrence(job, nowMs)}
      {...unavailableAssigneeWarnings(job, people)}
      details={details}
      running={model.running.get(key) === job.id && column.isToday}
      conflict={hasConflict(model, key, job, column.date)}
      onOpen={(element) => actions.onOpenCard(job, element, row, details)}
    />
  );
}

function personDay(props: PhoneProps, group: PhoneRow, date: string) {
  const { person, visits, absences } = group;
  const covers = (item: { startDate: string; endDateExclusive: string }) =>
    item.startDate <= date && date < item.endDateExclusive;
  const jobs = visits.filter(covers);
  const away = absences.filter(covers);
  if (!person.row && !jobs.length && props.model.rowModels.length > 1) return null;
  return { jobs, away };
}

function phonePersonDay(props: PhoneProps, group: PhoneRow, column: BoardColumn) {
  const { person } = group;
  const { date } = column;
  const items = personDay(props, group, date);
  if (!items) return null;
  const { jobs, away } = items;
  const empty = !jobs.length && !away.length;
  return (
    <PhoneGroup key={person.key} heading={props.actions.isManager && phoneHeading(group)}>
      {away.map((item) => (
        <BarSegment
          key={item.key}
          tone={item.pending ? 'absence-pending' : 'absence'}
          school={item.kind === 'school'}
          phone
          edge="single"
          label={item.label}
          startDate={item.startDate}
          className="min-h-11 h-auto px-3 py-2"
        />
      ))}
      {jobs.map(({ job }) => (
        <PhoneVisit key={job.id} {...{ props, person, column, job }} />
      ))}
      {empty && (
        <div
          {...cardProps(
            'min-h-11 flex-row items-center gap-2 rounded-sm bg-transparent px-3 py-0 text-action text-muted-foreground',
          )}
        >
          {dayNotice(props, person, date) ?? (
            <>
              <span className="w-24 font-semibold">frei</span>Ganzer Tag frei
            </>
          )}
        </div>
      )}
    </PhoneGroup>
  );
}

function phoneDayTitle(column: BoardColumn, label: string | undefined) {
  return (
    <div data-week-part="" className="flex flex-wrap items-baseline gap-2">
      <span data-week-date="" className={cn('font-semibold', column.isToday && 'text-primary-text')}>
        {WEEKDAY_SHORT[column.weekday]} {formatRefusalDate(column.date)}
      </span>
      {label && <span className="text-xs text-muted-foreground">{label}</span>}
    </div>
  );
}

// The first paint has room for a few groups below the queue. Complete the
// last date, but bound both the roster work and the markup on large boards.
const PREVIEW_BLOCKS = 10;
export function phoneWeekPreview(props: PhoneProps) {
  const { model, phoneSelection, headerLabels } = props;
  const rows = phoneWeekRows(props, 'preview');
  const days = [];
  let remaining = PREVIEW_BLOCKS;
  // Count both headings and cards. A search reset takes the space of three parts.
  let partsLeft = model.searchHidesVisits ? 4 : 7;
  for (const column of model.columns) {
    const groups = [];
    for (const group of rows) {
      const items = personDay(props, group, column.date);
      if (!items) continue;
      const away = Math.min(items.away.length, remaining);
      const visits = items.jobs.slice(0, remaining - away).map(({ job }) => ({
        conflict: hasConflict(model, group.person.key, job, column.date),
        details: props.preferences.density === 'comfortable' && job.entryKind !== 'internal',
      }));
      groups.push(loadingPhoneGroup(group.person, away, visits));
      const blocks = Math.max(1, away + visits.length);
      partsLeft -= 1 + blocks;
      remaining -= blocks;
      if (!remaining) break;
    }
    days.push(
      <section key={column.date} aria-hidden className={PHONE_DAY_CLASS}>
        {phoneDayTitle(column, headerLabels.get(column.date))}
        {groups}
      </section>,
    );
    if (!remaining || partsLeft <= 0) break;
  }
  return (
    <div className={model.searchHidesVisits ? 'order-last sm:hidden' : 'sm:hidden'}>
      <PhoneDates columns={model.columns} loading="preview" selectedDate={phoneSelection.date} />
      {days}
    </div>
  );
}

export function PhoneBoard(props: PhoneProps) {
  const { model, headerLabels, phoneSelection } = props;
  const id = useId();
  const rows = phoneWeekRows(props, 'ready');
  return (
    <div data-plantafel="" data-layout="list" aria-label="Woche">
      <PhoneDates columns={model.columns} id={id} selection={phoneSelection} />
      {model.columns.map((column) => {
        const label = headerLabels.get(column.date);
        return (
          <section
            key={column.date}
            id={id + column.date}
            data-calendar-day={column.date}
            tabIndex={-1}
            className={cn(PHONE_DAY_CLASS, 'focus-surface')}
            style={{ scrollMarginTop: PHONE_DAY_OFFSET }}
            aria-label={`${WEEKDAY_SHORT[column.weekday]} ${formatRefusalDate(column.date)}`}
          >
            {phoneDayTitle(column, label)}
            {rows.map((row) => phonePersonDay(props, row, column))}
          </section>
        );
      })}
    </div>
  );
}
