'use client';

import { type CSSProperties, useId } from 'react';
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
  phonePreviewSpace,
  UNASSIGNED_HEADING,
  PHONE_NAME_CLASS,
  PhoneDates,
  PhoneGroup,
  PHONE_DAY_CLASS,
  PHONE_DAY_OFFSET,
  revealSelectedPhoneDate,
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
function phoneWeekRow(
  { model: { jobsByRow, days, planned }, vacation, sickness, school }: PhoneProps,
  person: BoardRowModel,
  dates: string[] | null,
) {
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
}

type PhoneRow = ReturnType<typeof phoneWeekRow>;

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

function coversDate(date: string) {
  return (item: { startDate: string; endDateExclusive: string }) =>
    item.startDate <= date && date < item.endDateExclusive;
}

function phoneGroupDay(props: PhoneProps, group: PhoneRow, date: string) {
  const { person, visits, absences } = group;
  const covers = coversDate(date);
  const jobs = visits.filter(covers);
  const away = absences.filter(covers);
  if (!person.row && !jobs.length && props.model.rowModels.length > 1) return null;
  return { jobs, away };
}

function phonePersonDay(props: PhoneProps, group: PhoneRow, column: BoardColumn) {
  const { person } = group;
  const { date } = column;
  const items = phoneGroupDay(props, group, date);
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
      <b data-week-date="" className={cn('text-sm leading-normal', column.isToday && 'text-primary-text')}>
        {WEEKDAY_SHORT[column.weekday]} {formatRefusalDate(column.date)}
      </b>
      {label && <span className="text-xs text-muted-foreground">{label}</span>}
    </div>
  );
}

function previewVisit(props: PhoneProps, key: string, job: CalendarJob, date: string) {
  return {
    conflict: hasConflict(props.model, key, job, date),
    details: props.preferences.density === 'comfortable' && job.entryKind !== 'internal',
  };
}

// After the cap, only count blocks on this date. Unassigned is always first,
// so every remaining row has a person heading and at least one block.
function remainingPeople(props: PhoneProps, start: number, date: string) {
  const { model, vacation, sickness, school } = props;
  if (start >= model.rowModels.length) return;
  const absences = new Map<string, number>();
  for (const entries of [vacation, sickness, school]) {
    for (const { employeeRecordId, startDate, endDate } of entries) {
      if (startDate <= date && date <= endDate)
        absences.set(employeeRecordId, (absences.get(employeeRecordId) ?? 0) + 1);
    }
  }
  const space = phonePreviewSpace();
  const covers = coversDate(date);
  for (let i = start; i < model.rowModels.length; i++) {
    const person = model.rowModels[i];
    if (!person) continue;
    let hasVisit = false;
    for (const job of model.jobsByRow.get(person.key) ?? []) {
      const span = occurrenceSpan(job);
      if (!span || !covers(span)) continue;
      space.visit(previewVisit(props, person.key, job, date));
      hasVisit = true;
    }
    space.person(absences.get(person.key) ?? (hasVisit ? 0 : 1));
  }
  return space.height();
}

// Build week rows only as far as the first paint needs them. Beyond the cap,
// reserve space on the last date without sorting or rendering more groups.
const PREVIEW_BLOCKS = 10;
export function phoneWeekPreview(props: PhoneProps) {
  const { model, phoneSelection, headerLabels } = props;
  const { isManager } = props.actions;
  const rows: PhoneRow[] = [];
  const days = [];
  let remaining = PREVIEW_BLOCKS;
  // Count both headings and cards. A search reset takes the space of three parts.
  let partsLeft = model.searchHidesVisits ? 4 : 7;
  for (const column of model.columns) {
    const groups = [];
    for (const [index, person] of model.rowModels.entries()) {
      const group = (rows[index] ??= phoneWeekRow(props, person, null));
      const items = phoneGroupDay(props, group, column.date);
      if (!items) continue;
      const away = Math.min(items.away.length, remaining);
      const visits = items.jobs
        .slice(0, remaining - away)
        .map(({ job }) => previewVisit(props, person.key, job, column.date));
      const blocks = Math.max(1, away + visits.length);
      partsLeft -= blocks + (isManager ? 1 : 0);
      remaining -= blocks;
      let style: CSSProperties | undefined;
      if (!remaining && isManager) {
        const space = phonePreviewSpace(items.away.length - away);
        for (let i = visits.length; i < items.jobs.length; i++) {
          const item = items.jobs[i];
          if (item) space.visit(previewVisit(props, person.key, item.job, column.date));
        }
        // Padding completes the last group. Margin reserves the rest of the date.
        style = {
          paddingBottom: space.height(),
          marginBottom: remainingPeople(props, index + 1, column.date),
        };
      }
      groups.push(loadingPhoneGroup(person, isManager, away, visits, style));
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
  const dates = model.columns.map((column) => column.date);
  const rows = model.rowModels.map((person) => phoneWeekRow(props, person, dates));
  return (
    <div
      data-plantafel=""
      data-layout="list"
      aria-label="Woche"
      onFocus={(event) => {
        // A second Heute jump focuses the same day without changing the selection.
        if (event.target.id === id + phoneSelection.date) revealSelectedPhoneDate(event.currentTarget);
      }}
    >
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
