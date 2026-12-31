'use client';

import { type CSSProperties, type ReactNode, useContext, useId, useLayoutEffect, useRef } from 'react';
import { CalendarPhoneQueueSlot, CalendarQueueContext } from '@/components/shared/calendar-page';
import { PlainButton } from '@/components/ui/plain-button';
import { ScrollRegion } from '@/components/ui/scroll-region';
import type { BoardRowModel } from '@/lib/calendar/board-model';
import { Skeleton, skeletonProps } from '@/components/ui/skeleton';
import { WEEKDAY_SHORT, type BoardColumn } from '@/lib/calendar/board-layout';
import { formatRefusalDate } from '@/lib/calendar/messages';
import { calendarWeekPeriod } from '@/lib/calendar/header-labels';
import { inlineScrollDelta } from '@/lib/ui/tab-strip-scroll';
import { cn } from '@/lib/utils';
import { getLocalWeekday } from '@werkflow/domain/berlin';
import { CALENDAR_LAYER_CLASS } from '../surface/layers';

export type PhoneSelection = { date: string; select: (date: string) => void };
export const PHONE_DAY_CLASS = 'px-4 pb-4';
export const PHONE_NAME_CLASS = 'min-w-0 wrap-anywhere font-semibold';
export const UNASSIGNED_HEADING = 'Ohne Zuweisung';
const GROUP = 'mt-4 flex min-w-0 flex-col gap-1.5';
const HEADING = 'flex min-w-0 items-center gap-2 text-action';
const VISIBLE_DAYS = 5;
const DATE_STYLE = { height: 52, minWidth: `max(44px, calc((100% - 24px) / ${VISIBLE_DAYS}))` };
const DATE_STRIP = cn('sticky top-0 bg-background px-4 pt-1 pb-2.5', CALENDAR_LAYER_CLASS.sticky);
// The strip clips its content, so it keeps 4 px on every side for a date's focus outline.
const DATE_SCROLLER = '-mx-1 -my-1 flex gap-1.5 p-1 [scrollbar-width:none]';
const DATE_SCROLL_STYLE = { scrollPaddingInline: 4 };
export const PHONE_DAY_OFFSET = DATE_STYLE.height + 14;
// Keep a centered queue control clear of the strip even in a short Start pane.
// Sticky inset percentages resolve against the calendar scrollport.
const QUEUE_STRIP = { top: `min(0px, 100% - ${3 * PHONE_DAY_OFFSET}px)` };

export function phoneWeekPeriod(date: string, today: string, anchor: Date, weeks: number) {
  return (
    <div className="text-xs">
      <div data-week-date="" className="text-sm leading-normal font-bold text-foreground">
        {WEEKDAY_SHORT[getLocalWeekday(date)]} {formatRefusalDate(date)}
      </div>
      {calendarWeekPeriod(anchor, weeks).label} ·{' '}
      {`heute ${WEEKDAY_SHORT[getLocalWeekday(today)]} ${formatRefusalDate(today)}`}
    </div>
  );
}

export function PhoneGroup({ heading, children }: { heading: ReactNode; children: ReactNode }) {
  const id = useId();
  if (!heading) return <div className={GROUP}>{children}</div>;
  return (
    <div className={GROUP} role="group" aria-labelledby={id}>
      <div id={id} data-week-part="" className={HEADING}>
        {heading}
      </div>
      {children}
    </div>
  );
}

function dateButtonClass(active: boolean, today: boolean) {
  return cn(
    'flex flex-1 flex-col items-center justify-center gap-0.5 rounded-md border text-xs leading-normal',
    active
      ? 'border-transparent bg-foreground text-background'
      : today
        ? 'border-primary-text bg-card text-primary-text'
        : 'bg-card text-muted-foreground',
  );
}

type DatesProps = { columns: readonly BoardColumn[] } & (
  | { id?: string; selection: PhoneSelection; loading?: never; selectedDate?: never }
  | {
      id?: never;
      selection?: never;
      loading: 'rows' | 'preview';
      selectedDate?: string | undefined;
    }
);

function revealPhoneDate(tab: HTMLElement) {
  const strip = tab.parentElement;
  if (!strip) return;
  const view = strip.getBoundingClientRect();
  // The strip's own padding: a focused date keeps room for its outline.
  const inset = 4;
  strip.scrollLeft += inlineScrollDelta(
    { left: view.left + inset, right: view.right - inset },
    tab.getBoundingClientRect(),
  );
}

export function revealSelectedPhoneDate(root: HTMLElement | null) {
  const tab = root?.querySelector<HTMLElement>('[data-week-date][aria-pressed=true]');
  if (tab) revealPhoneDate(tab);
}

/** A turned phone or a resized pane moves the date again. Keyboard focus on another date goes first. */
function keepPhoneDateInView(strip: HTMLElement) {
  let width = strip.clientWidth;
  const observer = new ResizeObserver(() => {
    if (strip.clientWidth === width) return;
    width = strip.clientWidth;
    const focused = strip.querySelector<HTMLElement>('[data-week-date]:focus');
    if (focused) revealPhoneDate(focused);
    else revealSelectedPhoneDate(strip);
  });
  observer.observe(strip);
  return () => observer.disconnect();
}

/** Only the strip scrolls sideways. With a loaded list, focus its day. Without one, the caller opens that day directly. */
export function PhoneDates(props: DatesProps) {
  const { columns, id, selection, loading } = props;
  const queue = useContext(CalendarQueueContext);
  const selected = selection?.date ?? props.selectedDate ?? columns[0]?.date;
  const strip = useRef<HTMLDivElement>(null);
  // Retry replaces the strip without changing the selection. Measure when the queue
  // reattaches, since reading layout before then can clamp the calendar's scrollTop.
  useLayoutEffect(() => {
    const node = strip.current;
    if (!node) return;
    revealSelectedPhoneDate(node);
    return keepPhoneDateInView(node);
  }, [selected, columns, queue?.target]);
  if (queue?.inert && !loading) return null;
  // A prefetched week opens on Monday. Only the live strip needs the rest of the horizon.
  const days = loading === 'preview' ? columns.slice(0, VISIBLE_DAYS) : columns;
  return (
    <>
      <div
        data-week-part=""
        className={DATE_STRIP}
        style={queue?.phone ? QUEUE_STRIP : undefined}
        aria-hidden={loading ? true : undefined}
        inert={Boolean(loading)}
      >
        <ScrollRegion name="tab-strip" ref={strip} className={DATE_SCROLLER} style={DATE_SCROLL_STYLE}>
          {columns.length === 0 &&
            Array.from({ length: VISIBLE_DAYS }, (_, slot) => <Skeleton key={slot} style={DATE_STYLE} />)}
          {days.map(({ weekday, date, isToday }) => {
            const active = date === selected;
            const content = (
              <>
                {WEEKDAY_SHORT[weekday]}
                <b className={cn('text-sm leading-normal', !active && !isToday && 'text-foreground')}>
                  {Number(date.slice(8))}
                </b>
              </>
            );
            const dateClass = dateButtonClass(active, isToday);
            if (loading === 'preview')
              return (
                <div key={date} style={DATE_STYLE} className={dateClass}>
                  {content}
                </div>
              );
            const label = `${WEEKDAY_SHORT[weekday]} ${formatRefusalDate(date)}`;
            return (
              <PlainButton
                data-week-date=""
                key={date}
                style={DATE_STYLE}
                className={dateClass}
                aria-label={isToday ? `Heute, ${label}` : label}
                aria-current={isToday ? 'date' : undefined}
                aria-pressed={active}
                aria-controls={id && id + date}
                disabled={Boolean(loading)}
                onClick={() => {
                  selection?.select(date);
                  const section = id && document.getElementById(id + date);
                  if (section) {
                    section.focus({ preventScroll: true });
                    section.scrollIntoView({ block: 'start', inline: 'nearest' });
                  }
                }}
              >
                {content}
              </PlainButton>
            );
          })}
        </ScrollRegion>
      </div>
      <CalendarPhoneQueueSlot />
    </>
  );
}

type PreviewVisit = { conflict: boolean; details: boolean };

function loadingPhoneVisit({ conflict, details }: PreviewVisit, index: number) {
  // The time, title and conflict marker wrap on the same line as the phone card.
  return (
    <div key={index} {...skeletonProps('rounded-sm border border-transparent py-2.5 px-3')}>
      {conflict ? (
        <div className="flex flex-wrap gap-x-2.5 gap-y-1">
          <div className="w-24" />
          <div className="w-28 h-9" />
          <div className="w-20 h-5" />
        </div>
      ) : (
        <div className="h-9" />
      )}
      {details && <div className="h-5.5" />}
    </div>
  );
}

// Sum the spacing units of GROUP, its one-line heading and the blocks below.
// Keep the two border pixels separate so the estimate scales with the font.
export function phonePreviewSpace(away = 0) {
  const gap = 1.5;
  const notice = gap + 11;
  let units = away * notice;
  let borders = 0;
  let conflicts = 0;
  return {
    person(notices: number) {
      units += 4 + 6.5 + notices * notice;
    },
    visit({ conflict, details }: PreviewVisit) {
      units += gap + 2 * 2.5 + 9 + (details ? 5.5 : 0);
      borders += 2;
      if (conflict) conflicts++;
    },
    height() {
      if (!units) return;
      // The marker needs its own line when the three columns, gaps and padding don't fit.
      const line = 24 + 28 + 20 + 2 * 2.5 + 2 * 3;
      const wrap = conflicts
        ? ` + max(0, sign(var(--spacing) * ${line} + 2px - 100%)) * var(--spacing) * ${conflicts * (1 + 5)}`
        : '';
      return `calc(var(--spacing) * ${units} + ${borders}px${wrap})`;
    },
  };
}

export function loadingPhoneGroup(
  { row, key }: BoardRowModel,
  named: boolean,
  away: number,
  visits: PreviewVisit[],
  style?: CSSProperties,
) {
  return (
    <div key={key} className={GROUP} style={style}>
      {named && (
        <div className={HEADING}>
          {row && <div {...skeletonProps('size-6.5 shrink-0 rounded-full')} />}
          <div {...skeletonProps(PHONE_NAME_CLASS)}>
            <span className="invisible">{row?.displayName ?? UNASSIGNED_HEADING}</span>
          </div>
          {row && <div className="w-20 shrink-0" />}
        </div>
      )}
      {Array.from({ length: visits.length ? away : Math.max(1, away) }, (_, index) => (
        <div key={index} {...skeletonProps('rounded-sm h-11')} />
      ))}
      {visits.map(loadingPhoneVisit)}
    </div>
  );
}

export function loadingPhoneWeek(
  days: readonly BoardColumn[],
  people: number,
  selectedDate: string | undefined,
) {
  return (
    <div className="sm:hidden">
      <PhoneDates columns={days} loading="rows" selectedDate={selectedDate} />
      <div className={PHONE_DAY_CLASS} aria-hidden>
        <div data-week-part="">
          <Skeleton className="h-5 w-16" />
        </div>
        {[38, 30, 42, 34, 38, 30].slice(0, people).map((width, index) => (
          <div key={index} className={GROUP}>
            {people > 1 && (
              <div data-week-part="" className={HEADING}>
                <Skeleton className="size-6.5 rounded-full" />
                <Skeleton className="h-3.5" style={{ width: width + '%' }} />
                <Skeleton className="ml-auto h-3 w-20" />
              </div>
            )}
            <Skeleton
              data-loading-visit={index === 4 ? 'free' : 'planned'}
              className="rounded-sm"
              style={{ height: index === 4 ? 44 : 62 }}
            />
          </div>
        ))}
      </div>
    </div>
  );
}
