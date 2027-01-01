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
import { createContext, type ReactNode } from 'react';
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
  week: 'gap-px px-2 py-1.5 2xl:px-2.5 2xl:pb-2',
};
// Only the week grid sets it. Outside, the personal phone day uses the board placeholder.
export const WeekVisitContext = createContext(false);

const WEEK_TITLE = 'h-lh leading-tight 2xl:text-action';

export function visitPlace(week: boolean) {
  return week ? 'h-lh text-2xs leading-tight 2xl:text-xs' : 'h-4';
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

function visitSkeleton(week: boolean) {
  return (
    <div
      data-loading-visit={week ? 'week' : 'day'}
      className={cn(
        VISIT_LAYOUT[week ? 'week' : 'board'],
        'flex h-full flex-col rounded-sm border bg-card text-xs',
      )}
    >
      <div className={cn(TITLE, week && WEEK_TITLE)}>
        <Skeleton className={ICON} />
        <Skeleton className={cn('w-2/3', week ? 'h-full' : 'h-4')} />
      </div>
      <Skeleton className={cn('w-3/4', week ? visitPlace(week) : 'my-1 h-2')} />
      <Skeleton className={cn('w-1/2', week ? 'h-3.5 2xl:h-4' : 'h-4')} />
    </div>
  );
}

/** A day without a visit keeps a visit's place and says why it is empty. */
export function CalendarFreeRow({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center gap-2 rounded-sm border px-3 text-action text-muted-foreground">
      {children}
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
  week: boolean;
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
      className={cn(TITLE, week && WEEK_TITLE, markedDay && 'flex-wrap', number && compact && 'w-20 grow')}
    >
      <Icon className={cn(ICON, day && 'size-3', !inactive && !note && VISITS[family].ink)} aria-hidden />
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
  layout: 'phone' | 'entry' | 'week',
) {
  const week = layout === 'week';
  return (
    <span
      className={figureClass(
        layout === 'phone' ? 'row' : layout,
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
