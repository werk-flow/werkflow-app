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
import type { ReactNode } from 'react';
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
const BOARD = 'px-2 py-1.5 leading-4';
const VISIT_LAYOUT = {
  phone: 'min-h-11 w-full justify-center px-3 py-2.5',
  line: 'h-6 justify-center px-1.5',
  day: 'px-1.5 py-1 leading-tight',
  board: BOARD,
  // The wide time uses two more pixels of the same lane. Keep the title aligned to the cell inset.
  desktop: 'gap-px px-2 py-1.5 pt-1.25',
  wide: 'gap-px px-2.5 pt-1.5 pb-1',
};
export type WeekVisitSize = 'desktop' | 'wide';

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
  return (
    <div className={cn(BOARD, 'flex h-full flex-col rounded-sm border bg-card')}>
      <div className={TITLE}>
        <Skeleton className={ICON} />
        <Skeleton className="h-4 w-2/3" />
      </div>
      <Skeleton className="my-1 h-2 w-3/4" />
      <Skeleton className="h-4 w-1/2" />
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
        week === 'wide' && 'text-action leading-4',
        markedDay && 'flex-wrap',
        number && compact && 'w-20 grow',
      )}
    >
      <Icon
        className={cn(
          week ? 'mr-px size-3.25 shrink-0' : ICON,
          day && 'size-3',
          !inactive && !note && VISITS[family].ink,
        )}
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
  value: ReactNode,
  muted: boolean,
  layout: 'phone' | 'entry' | WeekVisitSize,
) {
  return (
    <span
      className={figureClass(
        layout === 'phone' || layout === 'wide' ? 'row' : 'entry',
        cn(
          'shrink-0',
          layout === 'wide' || layout === 'desktop' ? 'wrap-anywhere leading-none' : 'truncate',
          muted ? 'text-muted-foreground' : VISITS[family].ink,
        ),
      )}
    >
      {value}
    </span>
  );
}
