'use client';

import { monthCellProps } from '@/components/shared/calendar-month';
import { PlainButton } from '@/components/ui/plain-button';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { isNoteEntry } from '@/lib/calendar/board';
import type { BoardLaneItem } from '@/lib/calendar/board-layout';
import { formatRefusalDate } from '@/lib/calendar/messages';
import type { MonthCellItem } from '@/lib/calendar/month-cell-items';
import { MONTH_MAX_VISIBLE_ITEMS } from '@/lib/calendar/month-layout';
import { pendingBlock } from './month-cell-entry';
import type { MonthBar } from './month-week';
import type { MonthGridCell } from './use-month-keyboard';

export type MonthDayCellProps = {
  cell: MonthGridCell;
  index: number;
  desktop: boolean;
  touch: boolean;
  label: string | undefined;
  bars: BoardLaneItem<MonthBar>[];
  barFor: (item: MonthBar, full: boolean) => React.JSX.Element;
  items: MonthCellItem[];
  itemFor: (item: MonthCellItem, full: boolean, lane?: number) => React.JSX.Element;
  openMore: string | null;
  onOpenMore: (dateIso: string | null) => void;
  onOpenDay: (date: Date) => void;
  canAdd: boolean;
  onAdd: (dateIso: string) => void;
};

function markColor(item: MonthCellItem | MonthBar): string {
  if (item.kind === 'job')
    return isNoteEntry(item.job)
      ? 'border border-dashed border-calendar-note-border'
      : 'bg-calendar-planning-strong';
  if (item.kind === 'block') return pendingBlock(item.block) ? 'bg-warning-mid' : 'bg-calendar-actual-border';
  return item.pending ? 'border border-dashed border-calendar-absence-pending-border' : 'bg-muted-foreground';
}

/** The marks belong to the day button. No second set of cards or drag sources on a phone. */
function phoneMarks({ bars, items }: MonthDayCellProps) {
  const marks = [...bars.map(({ item }) => item), ...items].slice(0, MONTH_MAX_VISIBLE_ITEMS);
  const hidden = bars.length + items.length - marks.length;
  return (
    <>
      {marks.map((item) => (
        <span key={item.key} aria-hidden="true" className={cn('h-1 w-5 rounded-full', markColor(item))} />
      ))}
      {hidden > 0 && <span className="text-2xs font-medium text-muted-foreground">+{hidden}</span>}
    </>
  );
}

function dayCellHeader(props: MonthDayCellProps, openDay: () => void): React.JSX.Element {
  const { cell, desktop, label, canAdd, onAdd, touch } = props;
  const date = formatRefusalDate(cell.date);
  const number = (
    <PlainButton
      tabIndex={-1}
      data-month-day-number={cell.date}
      className={cn(
        'flex shrink-0 items-center rounded-sm text-sm tabular-nums hover:bg-hover-ghost',
        desktop ? 'size-6 justify-center' : 'w-full flex-col gap-0.5 pt-1',
        cell.inMonth && 'font-semibold',
        (cell.isPast || !cell.inMonth) && 'text-muted-foreground',
        cell.isToday &&
          (desktop ? 'bg-primary-text text-background hover:bg-primary-text' : 'text-primary-text'),
      )}
      aria-label={`${date} in der Tagesansicht öffnen${!desktop && label ? `, ${label}` : ''}`}
      onClick={openDay}
    >
      <span className={!desktop && label ? 'underline' : undefined}>{Number(cell.date.slice(8))}</span>
      {!desktop && phoneMarks(props)}
    </PlainButton>
  );
  if (!desktop) return number;
  return (
    <div className="flex min-w-0 items-center gap-1 px-1.5">
      {number}
      {label && (
        <span
          data-calendar-holiday=""
          className="truncate text-xs text-calendar-holiday-foreground"
          title={label}
        >
          {label}
        </span>
      )}
      {canAdd && (
        <PlainButton
          data-interaction-owner="components/kalender/month-view/month-day-cell.tsx#plan-entry"
          className={cn(
            'ml-auto size-6 shrink-0 rounded-md text-muted-foreground hover:bg-hover-ghost hover:text-foreground focus-visible:opacity-100 group-hover/cell:opacity-100',
            !touch && 'opacity-0',
          )}
          aria-label={`Termin am ${date} planen`}
          onClick={() => onAdd(cell.date)}
        >
          +
        </PlainButton>
      )}
    </div>
  );
}

/** Spans keep their lane across the week. Single-day entries fill even a gap below a finished span. */
function dayEntries({ cell, items, itemFor, bars, barFor, openMore, onOpenMore }: MonthDayCellProps) {
  const visible = [];
  let next = 0;
  let hidden = items.length + bars.length;
  for (let lane = 0; lane < MONTH_MAX_VISIBLE_ITEMS; lane++) {
    if (bars.some((bar) => bar.lane === lane)) {
      hidden--;
      continue;
    }
    const item = items[next];
    if (item) {
      visible.push(itemFor(item, false, lane));
      next++;
      hidden--;
    }
  }
  return (
    <div
      data-month-day={cell.date}
      className="grid min-w-0 px-1.5"
      style={{ gridRow: '2 / -1', gridTemplateRows: 'subgrid', gridTemplateColumns: 'minmax(0, 1fr)' }}
    >
      {visible}
      {hidden > 0 && (
        <Popover open={openMore === cell.date} onOpenChange={(open) => onOpenMore(open ? cell.date : null)}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="inline"
              className="justify-start text-muted-foreground"
              style={{ gridRow: -2 }}
            >
              +{hidden} mehr
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="space-y-1 p-2" data-month-day-popover={cell.date}>
            <p className="px-1 pb-1 text-sm font-medium">{formatRefusalDate(cell.date)}</p>
            {bars.map(({ item }) => barFor(item, true))}
            {items.map((item) => itemFor(item, true))}
          </PopoverContent>
        </Popover>
      )}
    </div>
  );
}

export function MonthDayCell(props: MonthDayCellProps): React.JSX.Element {
  const { cell, index, label, items, bars, onOpenDay, desktop } = props;
  const count = items.length + bars.length;
  const openDay = () => onOpenDay(new Date(`${cell.date}T12:00:00`));
  return (
    <div
      role="gridcell"
      data-month-cell={cell.date}
      data-in-month={cell.inMonth ? 'true' : 'false'}
      aria-current={cell.isToday ? 'date' : undefined}
      aria-label={`${formatRefusalDate(cell.date)}${label ? `, ${label}` : ''}${count ? `, ${count} ${count === 1 ? 'Eintrag' : 'Einträge'}` : ''}`}
      title={label}
      {...monthCellProps(index, cell.isToday, !!label)}
      tabIndex={cell.tabStop ? 0 : -1}
      onDoubleClick={(event) => {
        if (desktop && event.target instanceof Element && !event.target.closest('button')) openDay();
      }}
    >
      {dayCellHeader(props, openDay)}
      {desktop && dayEntries(props)}
    </div>
  );
}
