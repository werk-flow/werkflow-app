'use client';

import { useMemo } from 'react';
import { CalendarMonthWeek } from '@/components/shared/calendar-month';
import { isStartedOccurrence } from '@/lib/calendar/board';
import { packLanes, type BoardSpanItem } from '@/lib/calendar/board-layout';
import { absenceItems, type BoardAbsenceItem } from '@/lib/calendar/board-model';
import { isMultiDay, type MonthCellItem } from '@/lib/calendar/month-cell-items';
import { MONTH_MAX_VISIBLE_ITEMS } from '@/lib/calendar/month-layout';
import { BarSegment } from '../surface/bar-segment';
import { CalendarCard } from '../surface/calendar-card';
import { MonthDayCell, type MonthDayCellProps } from './month-day-cell';
import type { MonthViewProps } from './month-view';
import type { MonthGridCell } from './use-month-keyboard';

export type MonthBar = BoardAbsenceItem | (BoardSpanItem & Extract<MonthCellItem, { kind: 'job' }>);

type MonthWeekProps = Pick<
  MonthDayCellProps,
  'desktop' | 'itemFor' | 'openMore' | 'onOpenMore' | 'onOpenDay' | 'canAdd' | 'onAdd' | 'touch'
> & {
  week: MonthGridCell[];
  nowTick: number;
  labels: ReadonlyMap<string, string>;
  bars: MonthBar[];
  conflicts: ReadonlySet<string>;
  itemsByDate: ReadonlyMap<string, MonthCellItem[]>;
  onOpenCard: MonthViewProps['actions']['onOpenCard'];
};

/** Build the spans once for the month. Each week clips them to its own columns. */
export function monthBars({
  vacation,
  sickness,
  school,
  jobs,
}: Pick<MonthViewProps, 'vacation' | 'sickness' | 'school' | 'jobs'>): MonthBar[] {
  const bars: MonthBar[] = absenceItems({ vacation, sickness, school, employeeRecordId: null });
  for (const job of jobs) {
    if (!job.plannedDate || !job.endDateExclusive || !isMultiDay(job)) continue;
    bars.push({
      kind: 'job',
      key: `job:${job.id}`,
      startDate: job.plannedDate,
      endDateExclusive: job.endDateExclusive,
      sortMinutes: 0,
      job,
    });
  }
  return bars;
}

/** Keep each bar continuous once it appears. Only the days before a lane frees up go into overflow. */
function monthLanes(bars: MonthBar[], week: MonthGridCell[]) {
  const { lanes, laneCount } = packLanes(bars, week);
  if (laneCount <= MONTH_MAX_VISIBLE_ITEMS) return lanes;

  // packLanes orders spans by first column. Give waiting spans the first free lane before later arrivals.
  const freeAt = Array.from({ length: MONTH_MAX_VISIBLE_ITEMS }, () => 0);
  return lanes.flatMap(({ item, column, span }) => {
    const end = column + span;
    const start = Math.max(column, Math.min(...freeAt));
    const hidden = { item, column, span: Math.min(start, end) - column, lane: MONTH_MAX_VISIBLE_ITEMS };
    if (start >= end) return [hidden];
    const lane = freeAt.findIndex((next) => next <= start);
    freeAt[lane] = end;
    const visible = { item, column: start, span: end - start, lane };
    return start === column ? [visible] : [hidden, visible];
  });
}

export function MonthWeek({
  week,
  nowTick,
  labels,
  bars,
  conflicts,
  itemsByDate,
  onOpenCard,
  ...day
}: MonthWeekProps): React.JSX.Element {
  const lanes = useMemo(() => monthLanes(bars, week), [bars, week]);
  const barFor = (item: MonthBar, full = false) =>
    item.kind === 'job' ? (
      <CalendarCard
        key={item.key}
        job={item.job}
        conflict={conflicts.has(item.job.id)}
        size="month"
        compact={!full}
        locked={isStartedOccurrence(item.job, nowTick)}
        className="w-full"
        onOpen={(element) => onOpenCard(item.job, element, null)}
      />
    ) : (
      <BarSegment
        key={item.key}
        tone={item.pending ? 'absence-pending' : 'absence'}
        edge="single"
        label={item.label}
        startDate={item.startDate}
        className="h-6"
      />
    );

  return (
    <CalendarMonthWeek desktop={day.desktop}>
      {week.map((cell, index) => (
        <MonthDayCell
          {...day}
          key={cell.date}
          cell={cell}
          index={index}
          label={labels.get(cell.date)}
          items={itemsByDate.get(cell.date) ?? []}
          bars={lanes.filter(({ column, span }) => column <= index && index < column + span)}
          barFor={barFor}
        />
      ))}
      {day.desktop &&
        lanes.map(
          ({ item, column, span, lane }) =>
            lane < MONTH_MAX_VISIBLE_ITEMS && (
              <div
                key={item.key}
                role="gridcell"
                aria-colspan={span}
                className="relative min-w-0 px-1.5"
                style={{ gridColumn: `${column + 1} / span ${span}`, gridRow: lane + 2 }}
              >
                {barFor(item)}
              </div>
            ),
        )}
    </CalendarMonthWeek>
  );
}
