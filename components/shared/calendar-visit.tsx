import {
  Activity,
  CircleAlert,
  CalendarDays,
  GraduationCap,
  Hourglass,
  Lock,
  Repeat2,
  StickyNote,
  TriangleAlert,
  UserX,
} from 'lucide-react';
import { createContext } from 'react';
import { statusMarkColor, type StatusFamily } from '@/components/auftraege/status-classes';
import { figureClass } from '@/components/ui/figure';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';

const VISITS = {
  planned: {
    label: 'Geplant',
    icon: CalendarDays,
    frame: 'border-calendar-planning-border bg-calendar-planning',
    ink: 'text-info-soft-foreground',
  },
  running: {
    label: 'In Ausführung',
    icon: Activity,
    frame: cn('border-ongoing-line', statusMarkColor('currentVisit', 'running')),
    ink: 'text-ongoing',
  },
  waiting: {
    label: 'Wartet',
    icon: Hourglass,
    frame: 'border-warning-line bg-warning-soft',
    ink: 'text-warning-soft-foreground',
  },
  problem: {
    label: 'Konflikt',
    icon: TriangleAlert,
    frame: 'border-destructive-line bg-destructive-soft',
    ink: 'text-destructive-soft-foreground',
  },
} satisfies Partial<Record<StatusFamily, unknown>>;

export type VisitFamily = keyof typeof VISITS;
export const ABSENCE_FILL =
  'bg-calendar-absence text-calendar-absence-foreground bg-[repeating-linear-gradient(-45deg,transparent,transparent_6px,var(--calendar-grid)_6px,var(--calendar-grid)_7px)]';

export function VisitLegend() {
  return (
    <div className="sticky left-0 flex flex-wrap gap-4.5 pb-2.5 text-xs text-muted-foreground">
      {[
        VISITS.planned,
        VISITS.running,
        VISITS.waiting,
        { label: 'Abwesend', frame: ABSENCE_FILL },
        VISITS.problem,
      ].map(({ label, frame }) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span aria-hidden className={cn('size-4.5 h-3 rounded-xs border', frame)} />
          {label}
        </span>
      ))}
    </div>
  );
}

export function SchoolMark() {
  return <GraduationCap aria-hidden className="mr-1 size-3.5 shrink-0" />;
}

const TITLE = 'flex min-w-0 items-center gap-x-1 font-semibold';
const ICON = 'size-3.5 shrink-0';
const VISIT_LAYOUT = {
  phone: 'min-h-11 w-full justify-center px-3 py-2.5',
  line: 'h-6 justify-center px-1.5',
  day: 'px-1.5 py-1 leading-tight',
  board: 'px-2 py-1.5 leading-4',
  desktop: 'gap-px px-2 py-1.5 pt-1.25',
  wide: 'gap-px px-2.5 pt-1.5 pb-1.75',
};
export type WeekVisitSize = 'desktop' | 'wide';
// The grid owns one breakpoint listener. Outside it the personal phone day uses the board placeholder.
export const WeekVisitContext = createContext<WeekVisitSize | undefined>(undefined);

const WEEK_ICON = 'mr-px size-3.25 shrink-0';
const WEEK_LINE = 'h-lh leading-[1.3]';

function weekTitle(week: WeekVisitSize) {
  return cn(week === 'wide' && 'text-action', WEEK_LINE);
}

export function visitPlace(week: WeekVisitSize | undefined) {
  return week ? cn(week === 'desktop' && 'text-2xs', WEEK_LINE) : 'h-4';
}

export function visitFrame(
  family: VisitFamily,
  layout: keyof typeof VISIT_LAYOUT,
  note: boolean,
  inactive: boolean,
) {
  return cn(
    'group/card relative flex min-w-0 flex-col overflow-hidden rounded-sm border text-left text-xs transition-colors',
    inactive
      ? 'border-border bg-muted text-muted-foreground'
      : note
        ? 'border-dashed border-calendar-note-border bg-calendar-note text-calendar-note-foreground'
        : VISITS[family].frame,
    VISIT_LAYOUT[layout],
  );
}

export function loadingVisit() {
  return <WeekVisitContext.Consumer>{visitSkeleton}</WeekVisitContext.Consumer>;
}

function visitSkeleton(week: WeekVisitSize | undefined) {
  return (
    <div
      data-loading-visit={week ? 'week' : undefined}
      className={cn(VISIT_LAYOUT[week ?? 'board'], 'flex h-full flex-col rounded-sm border bg-card text-xs')}
    >
      <div className={cn(TITLE, week && weekTitle(week))}>
        <Skeleton className={week ? WEEK_ICON : ICON} />
        <Skeleton className={cn('w-2/3', week ? 'h-full' : 'h-4')} />
      </div>
      <Skeleton className={cn('w-3/4', week ? visitPlace(week) : 'my-1 h-2')} />
      <Skeleton className={cn('w-1/2', week === 'desktop' ? 'h-3.5' : 'h-4')} />
    </div>
  );
}

type VisitProps = {
  family: VisitFamily;
  title: string;
  note: boolean;
  series: boolean;
  locked: boolean;
  inactive: string | undefined;
  alert: string | undefined;
  day: boolean;
  week: WeekVisitSize | undefined;
  number: string | null;
  compact: boolean;
};

export const SERIES_MARK = <Repeat2 className="size-3 shrink-0" role="img" aria-label="Serientermin" />;

export function calendarVisitTitle({
  family,
  title,
  note,
  series,
  locked,
  inactive,
  alert,
  day,
  week,
  number,
  compact,
}: VisitProps) {
  const Icon = note ? StickyNote : VISITS[family].icon;
  const markedDay = day && Boolean(inactive || locked || alert || series);
  const Warning = day ? UserX : CircleAlert;
  const marks = (
    <>
      {alert && (
        <Warning className={cn('ml-auto size-3 shrink-0 text-warning-text', day && 'mr-3')} aria-hidden>
          <title>{alert}</title>
        </Warning>
      )}
      {locked && <Lock className={cn('size-3 shrink-0', !(week && alert) && 'ml-auto')} aria-hidden />}
      {series && SERIES_MARK}
      {inactive && (
        <span className="truncate" title={inactive}>
          {inactive}
        </span>
      )}
    </>
  );
  const line = (
    <span
      className={cn(
        TITLE,
        week && weekTitle(week),
        markedDay && 'flex-wrap',
        number && compact && 'w-20 grow',
      )}
    >
      <Icon
        className={cn(week ? WEEK_ICON : ICON, day && 'size-3', !inactive && !note && VISITS[family].ink)}
        aria-hidden
      />
      <span
        className={cn('min-w-0 truncate', markedDay && 'w-8 grow', inactive && 'line-through')}
        title={title}
      >
        {family === 'running' && 'Läuft · '}
        {title}
      </span>
      {markedDay ? <span className="ml-auto flex max-w-full items-center gap-1">{marks}</span> : marks}
    </span>
  );
  if (!number) return line;
  return (
    <span className={cn('flex min-w-0 items-center gap-1', compact && 'h-4 flex-wrap overflow-hidden')}>
      {line}
      <span
        className={cn(
          'ml-auto shrink-0 whitespace-nowrap tabular-nums text-xs text-muted-foreground',
          compact && 'hidden xl:block',
        )}
      >
        {number}
      </span>
    </span>
  );
}

export function calendarVisitTime(
  family: VisitFamily,
  value: string,
  muted: boolean,
  layout: 'phone' | 'entry' | WeekVisitSize,
) {
  const week = layout === 'wide' || layout === 'desktop';
  return (
    <span
      className={figureClass(
        layout === 'phone' || layout === 'wide' ? 'row' : 'entry',
        cn(
          'shrink-0',
          week ? 'wrap-anywhere leading-none' : 'truncate',
          muted ? 'text-muted-foreground' : VISITS[family].ink,
        ),
      )}
    >
      {week ? value.replace('–', '\u202f–\u202f') : value}
    </span>
  );
}
