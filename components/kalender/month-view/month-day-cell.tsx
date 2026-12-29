'use client';

import {
  CalendarMonthDate,
  CalendarMonthMark,
  CalendarMonthOverflow,
} from '@/components/shared/calendar-month';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { isNoteEntry } from '@/lib/calendar/board';
import type { BoardLaneItem } from '@/lib/calendar/board-layout';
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

function markTone(item: MonthCellItem | MonthBar) {
  if (item.kind === 'job') return isNoteEntry(item.job) ? 'note' : 'visit';
  if (item.kind === 'block') return pendingBlock(item.block) ? 'pendingWork' : 'work';
  return item.pending ? 'pendingAbsence' : 'absence';
}

/** The marks belong to the day button. No second set of cards or drag sources on a phone. */
function phoneMarks({ bars, items }: MonthDayCellProps) {
  const marks = [...bars.map(({ item }) => item), ...items].slice(0, MONTH_MAX_VISIBLE_ITEMS);
  const hidden = bars.length + items.length - marks.length;
  return (
    <>
      {marks.map((item) => (
        <CalendarMonthMark key={item.key} tone={markTone(item)} />
      ))}
      {hidden > 0 && <span className="text-2xs font-medium text-muted-foreground">+{hidden}</span>}
    </>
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
    <>
      {visible}
      {hidden > 0 && (
        <Popover open={openMore === cell.date} onOpenChange={(open) => onOpenMore(open ? cell.date : null)}>
          <CalendarMonthOverflow
            Trigger={PopoverTrigger}
            Content={PopoverContent}
            date={cell.date}
            hidden={hidden}
          >
            {bars.map(({ item }) => barFor(item, true))}
            {items.map((item) => itemFor(item, true))}
          </CalendarMonthOverflow>
        </Popover>
      )}
    </>
  );
}

export function MonthDayCell(props: MonthDayCellProps): React.JSX.Element {
  const { cell, index, label, items, bars, onOpenDay, desktop, touch, canAdd, onAdd } = props;
  return (
    <CalendarMonthDate
      cell={cell}
      index={index}
      tabStop={cell.tabStop}
      desktop={desktop}
      touch={touch}
      label={label}
      count={items.length + bars.length}
      onOpen={() => onOpenDay(new Date(`${cell.date}T12:00:00`))}
      onPlan={canAdd ? () => onAdd(cell.date) : undefined}
    >
      {desktop ? dayEntries(props) : phoneMarks(props)}
    </CalendarMonthDate>
  );
}
