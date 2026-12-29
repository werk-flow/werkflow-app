'use client';

import { useMemo } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { SectionTitle } from '@/components/shared/section-title';
import { cn, formatBerlin } from '@/lib/utils';
import { formatDuration } from '@/lib/time-tracking/helpers';
import { sumTargetMinutes, type DailyTarget } from '@/lib/personnel/targets';
import type { DayData } from '@/hooks/use-weekly-time-data';
import type { TimeBreakdown } from '@/lib/time-tracking/settings';

interface WeekChartProps {
  weekData: DayData[];
  todayIndex: number;
  /**
   * Today with the running activity, split as the view's own totals show it
   * (`computeDayBreakdown`): the bar repeats those numbers, never its own.
   */
  liveToday?: { presenceMinutes: number; breakdown: TimeBreakdown } | undefined;
  weekLabel: { dateRange: string; kw: string };
  /** Monday-first resolved daily targets (P1-04) for the shown week. */
  weekTargets?: DailyTarget[] | undefined;
  /** Inside a card that has its own title: the week is a quiet line, and the chart draws no panel. */
  embedded?: boolean;
}

const GRID_HOURS = [0, 2, 4, 6, 8, 10, 12];
// The value axis always reaches at least eight hours, however short the week.
const MIN_AXIS_CEILING_MINUTES = 8 * 60;
const BAR_HEIGHT = 180;
const LABEL_AREA = 24;
/** The room for the axis labels left of the bars. */
const AXIS_WIDTH = 28;
/** The page shows between two parts of a bar (`gap-0.5`): their colours are equally light. */
const PART_GAP = 2;

const PARTS = [
  { label: 'Arbeitszeit', minutes: 'workMinutes', color: 'bg-success-mid' },
  { label: 'Pause', minutes: 'breakMinutes', color: 'bg-warning-mid' },
  { label: 'Überstunden', minutes: 'overtimeMinutes', color: 'bg-info-mid' },
] as const;

/** Hour labels and grid lines behind the bars; the line at zero carries them. */
function WeekGrid({
  gridLines,
  minutesToPx,
}: {
  gridLines: number[];
  minutesToPx: (mins: number) => number;
}) {
  return gridLines.map((hours) => {
    const bottom = LABEL_AREA + minutesToPx(hours * 60);
    return (
      <div key={hours}>
        <span
          className="absolute left-0 translate-y-1/2 text-xs leading-none tabular-nums text-muted-foreground"
          style={{ bottom }}
        >
          {hours}h
        </span>
        <div
          className={cn('absolute right-0 border-t', hours === 0 && 'border-input')}
          style={{ bottom, left: AXIS_WIDTH }}
        />
      </div>
    );
  });
}

function WeekDay({
  day,
  isToday,
  minutesToPx,
}: {
  day: DayData;
  isToday: boolean;
  minutesToPx: (mins: number) => number;
}) {
  const detailsLabel =
    `${day.label}: Anwesenheit ${formatDuration(day.totalMinutes)}, ` +
    PARTS.map(({ label, minutes }) => `${label} ${formatDuration(day[minutes])}`).join(', ');
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
      <div
        role="img"
        aria-label={detailsLabel}
        title={detailsLabel}
        className="flex min-h-0 w-full flex-1 flex-col items-center justify-end"
      >
        <div className="flex w-full max-w-16 flex-col-reverse gap-0.5 overflow-hidden rounded-t-sm">
          {PARTS.map(({ label, minutes, color }) => {
            const height = minutesToPx(day[minutes]);
            return height > 0 ? (
              <div key={label} className={cn('w-full shrink-0', color)} style={{ height }} />
            ) : null;
          })}
        </div>
      </div>
      <span
        data-week-chart-day=""
        aria-current={isToday ? 'date' : undefined}
        className="shrink-0 pt-1.5 text-xs leading-none not-aria-[current=date]:text-muted-foreground aria-[current=date]:font-semibold"
        style={{ height: LABEL_AREA }}
      >
        {day.label}
      </span>
    </div>
  );
}

function WeekLegend() {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {PARTS.map(({ label, color }) => (
        <li key={label} className="flex items-center gap-1.5">
          <span className={cn('size-2.5', color)} />
          {label}
        </li>
      ))}
    </ul>
  );
}

function WeekChartHeading({
  weekLabel,
  weekTargets,
  embedded,
}: Pick<WeekChartProps, 'weekLabel' | 'weekTargets' | 'embedded'>) {
  const targetMinutes = weekTargets ? sumTargetMinutes(weekTargets) : null;
  return (
    <div
      className={cn(
        'flex flex-wrap items-baseline justify-between gap-x-3 tabular-nums text-muted-foreground',
        embedded ? 'mb-6 text-xs' : 'mb-2.5 text-action',
      )}
    >
      {embedded ? (
        <span>{weekLabel.dateRange}</span>
      ) : (
        <SectionTitle as="h2" className="text-foreground">
          {weekLabel.dateRange}
        </SectionTitle>
      )}
      <span className="flex gap-3">
        {targetMinutes !== null && <span>{`Soll: ${formatDuration(targetMinutes)}`}</span>}
        <span>{weekLabel.kw}</span>
      </span>
    </div>
  );
}

export function EmbeddedWeekChartSkeleton() {
  return (
    <>
      <Skeleton className="mb-6 h-4 w-full" />
      <Skeleton style={{ height: BAR_HEIGHT + LABEL_AREA }} />
      <Skeleton className="mt-3 h-4 w-64 max-w-full" />
    </>
  );
}

/** The week's hours as bars, one per day, with the week's name and target above. */
export function WeekChart({
  weekData,
  todayIndex,
  liveToday,
  weekLabel,
  weekTargets,
  embedded = false,
}: WeekChartProps) {
  const data = useMemo(
    () =>
      weekData.map((day, index) =>
        index === todayIndex && liveToday
          ? { ...day, ...liveToday.breakdown, totalMinutes: liveToday.presenceMinutes }
          : day,
      ),
    [weekData, todayIndex, liveToday],
  );

  const maxMinutes = useMemo(() => {
    const tallest = Math.max(...data.map((d) => d.totalMinutes), 0);
    const ceil = Math.max(Math.ceil(tallest / 120) * 120, MIN_AXIS_CEILING_MINUTES);
    return Math.min(ceil, 12 * 60);
  }, [data]);

  // Hidden while empty: the page says why there is no week to chart.
  if (!data.length) return null;

  // A full bar leaves room for its two gaps.
  const minutesToPx = (mins: number) => (mins / maxMinutes) * (BAR_HEIGHT - 2 * PART_GAP);

  return (
    <div className="min-w-0">
      <WeekChartHeading weekLabel={weekLabel} weekTargets={weekTargets} embedded={embedded} />
      <div className={cn(!embedded && 'rounded-lg bg-panel p-4')}>
        <div className="relative" style={{ height: BAR_HEIGHT + LABEL_AREA }}>
          <WeekGrid
            gridLines={GRID_HOURS.filter((hours) => hours * 60 <= maxMinutes)}
            minutesToPx={minutesToPx}
          />
          {/* A day longer than the axis ends at its top. */}
          <div
            className="absolute inset-y-0 right-0 flex gap-1 overflow-hidden sm:gap-1.5"
            style={{ left: AXIS_WIDTH }}
          >
            {data.map((day, index) => (
              <WeekDay key={day.date} day={day} isToday={index === todayIndex} minutesToPx={minutesToPx} />
            ))}
          </div>
        </div>
        <WeekLegend />
        <WeekSchoolDays weekTargets={weekTargets} />
      </div>
    </div>
  );
}

/* The week's Berufsschule days: each counts with its normal target (werk-flow/werkflow-planning#165).
   The date's own full stop ends the list. */
function WeekSchoolDays({ weekTargets }: { weekTargets: DailyTarget[] | undefined }) {
  const schoolDays = (weekTargets ?? []).filter((target) => target.absence?.type === 'school');
  // Hidden while empty: a week without Berufsschule needs no note.
  if (schoolDays.length === 0) return null;
  return (
    <p className="mt-2 text-xs text-muted-foreground">
      {`Berufsschule diese Woche: ${schoolDays.map((target) => formatBerlin(`${target.date}T12:00:00Z`, 'weekdayDayMonth')).join(', ')} `}
      An diesen Tagen gilt das normale Tagesziel als erfüllt.
    </p>
  );
}
