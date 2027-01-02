'use client';

import { INLINE_FILTER_ICON } from '@/components/shared/list-filter-buttons';
import { plainButtonClassName } from '@/components/ui/plain-button';
import {
  FIELD_WORKER_TARGET_CLASS,
  FIELD_WORKER_AUTO_HEIGHT_CLASS,
} from '@/components/ui/field-worker-targets';

import { CalendarIcon } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { focusLayerRetry } from '@/lib/ui/focus-on-mount';
import { moduleDownload } from '@/lib/ui/module-download';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { Spinner } from '@/components/ui/spinner';
import { clickedSegment, segmentClassName } from '@/components/ui/clicked-segment';
import { formControlClass, useFieldContext } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDatePickerSegments } from '@/components/ui/use-date-picker-segments';

const DATE_SEGMENTS = ['day', 'month', 'year'] as const;

type DatePickerProps = {
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  // Lets a form Label point at the picker (htmlFor/id) and gives the group a
  // field-specific accessible name instead of the generic "Datum".
  id?: string;
  /** The id of the form this field belongs to when it stands outside it, such as in a table cell. */
  form?: string;
} & (
  | { size?: 'list-filter'; ariaLabel?: string }
  // An inline filter shows its accessible name inside the frame, beside the editable date.
  | { size: 'inline-filter'; ariaLabel: string }
);

type DateSegment = (typeof DATE_SEGMENTS)[number];

function datePickerClassName(
  disabled: boolean,
  size: DatePickerProps['size'],
  field: ReturnType<typeof useFieldContext>,
): string {
  return cn(
    'inline-flex h-9 w-full items-center gap-0.5 rounded-md border border-input bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none md:text-sm',
    'focus-field',
    FIELD_WORKER_TARGET_CLASS,
    FIELD_WORKER_AUTO_HEIGHT_CLASS,
    field?.invalid && 'border-destructive',
    field?.form && ['h-11 md:h-9', formControlClass(disabled, field.invalid)],
    size === 'list-filter' && 'h-11 px-0 py-0 md:h-9',
    size === 'inline-filter' && 'gap-0 px-2.5 pl-1 py-0 font-semibold md:text-action',
    disabled && ['pointer-events-none cursor-not-allowed', !field?.form && 'opacity-50'],
  );
}

// Lists and their prefetched detail forms both use the segmented date field. Only a
// press on the calendar needs the day grid and its locale.
const calendar = moduleDownload(() => import('@/components/ui/calendar'));

type DateSelection = {
  value: Date | undefined;
  onSelect: (date: Date | undefined) => void;
};

// DayPicker gives just one day a Tab stop, the selection or today's date.
function calendarDay(popup: HTMLElement) {
  return popup.querySelector<HTMLButtonElement>('button[data-day][tabindex="0"]');
}

function DateGrid({ value, onSelect, popup }: DateSelection & { popup: RefObject<HTMLDivElement | null> }) {
  // Seven employee targets need 308 px. Keep their size and leave room for both borders.
  const narrow = useMediaQuery('(width < 21rem)');
  const [today] = useState(() => new Date());
  const month = value ?? today;
  const download = calendar.useDownload();
  useEffect(() => {
    // Radix focused the loading panel. A late download must leave a new focus alone.
    const panel = popup.current;
    if (download.status === 'loaded' && panel && panel === document.activeElement) {
      calendarDay(panel)?.focus({ preventScroll: true });
    }
  }, [download.status, popup]);
  if (download.status === 'failed') {
    return (
      <SectionError
        title="Kalender konnte nicht geladen werden"
        retryRef={focusLayerRetry}
        onRetry={calendar.preload}
      />
    );
  }
  if (download.status !== 'loaded') {
    // Reserve the caption, weekday labels and the actual number of weeks at the role's target size.
    const last = new Date(month);
    last.setMonth(last.getMonth() + 1, 0);
    // The German calendar ends each row on Sunday. Count the trailing days without leaving the month.
    const weeks = Math.ceil((last.getDate() + ((7 - last.getDay()) % 7)) / 7);
    const cell = cn('size-8', FIELD_WORKER_TARGET_CLASS);
    return (
      <div className={cn('relative w-fit p-3', narrow && 'px-1')}>
        <div className="invisible flex flex-col gap-2" aria-hidden="true">
          <div className="flex">
            {Array.from({ length: 7 }, (_, column) => (
              <div key={column} className={cell} />
            ))}
          </div>
          <div className="mt-2 h-4" />
          {Array.from({ length: weeks }, (_, week) => (
            <div key={week} className={cell} />
          ))}
        </div>
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner label="Kalender wird geladen" />
        </div>
      </div>
    );
  }
  return (
    <download.module.Calendar
      mode="single"
      {...(narrow && { className: 'px-1' })}
      selected={value}
      defaultMonth={month}
      onSelect={onSelect}
    />
  );
}

type CalendarPopoverProps = {
  trigger: RefObject<HTMLButtonElement | null>;
  picker: Pick<ReturnType<typeof useDatePickerSegments>, 'open' | 'setOpen' | 'handleCalendarSelect'>;
  onEscape: () => void;
  size: DatePickerProps['size'];
  disabled: boolean;
  value: DatePickerProps['value'];
};

function DatePickerCalendarPopover({
  trigger,
  picker,
  onEscape,
  size,
  disabled,
  value,
}: CalendarPopoverProps) {
  const popup = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<'top' | 'bottom'>('bottom');
  const field = useFieldContext();

  function changeOpen(next: boolean) {
    if (next) calendar.preload();
    picker.setOpen(next);
  }
  return (
    <Popover open={picker.open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          type="button"
          aria-label="Kalender öffnen"
          tabIndex={-1}
          disabled={disabled}
          className={plainButtonClassName(
            cn(
              'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-colors',
              !size && 'mr-1.5',
              size === 'list-filter' && 'size-11 -my-1.5 md:size-9',
              size === 'inline-filter' && 'h-9 px-1.5',
            ),
          )}
          onPointerEnter={calendar.preload}
          onPointerDown={calendar.preload}
          onFocus={calendar.preload}
          onClick={(e) => {
            e.stopPropagation();
            // Start on the roomier side so a six-week month can grow into that space.
            const { top, bottom } = e.currentTarget.getBoundingClientRect();
            setSide(top > window.innerHeight - bottom ? 'top' : 'bottom');
            changeOpen(true);
          }}
        >
          <CalendarIcon
            className="size-4"
            style={size === 'inline-filter' ? INLINE_FILTER_ICON : undefined}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent
        ref={popup}
        className="w-auto p-0"
        align="start"
        side={side}
        onOpenAutoFocus={(event) => {
          const panel = popup.current;
          if (!panel) return;
          // During the download keep focus on the panel so the clear button cannot take the first Enter.
          event.preventDefault();
          (calendarDay(panel) ?? panel).focus({ preventScroll: true });
        }}
        // Radix returns the focus only when the closing popup has left the page. A key typed before
        // that would be lost.
        onEscapeKeyDown={onEscape}
      >
        <DateGrid popup={popup} value={value} onSelect={picker.handleCalendarSelect} />
        {value && !field?.required && (
          <Button
            type="button"
            variant="ghost"
            size="touch"
            className="w-full"
            onClick={() => picker.handleCalendarSelect('clear')}
          >
            Datum entfernen
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

function DatePickerSegments({
  compact,
  activeSegment,
  displayDay,
  displayMonth,
  displayYear,
}: {
  compact: boolean;
  activeSegment: DateSegment | null;
  displayDay: string;
  displayMonth: string;
  displayYear: string;
}) {
  const digits = compact ? 'tabular-nums' : 'px-1 tabular-nums';
  const dot = (
    <span className={compact ? 'tabular-nums select-none' : 'text-muted-foreground select-none'}>.</span>
  );
  return (
    <>
      <span data-segment="day" className={cn(segmentClassName(activeSegment === 'day'), digits)}>
        {displayDay}
      </span>
      {dot}
      <span data-segment="month" className={cn(segmentClassName(activeSegment === 'month'), digits)}>
        {displayMonth}
      </span>
      {dot}
      <span data-segment="year" className={cn(segmentClassName(activeSegment === 'year'), digits)}>
        {displayYear}
      </span>
    </>
  );
}

export function DatePicker(props: DatePickerProps) {
  const { value, onChange, placeholder = 'Datum wählen', disabled = false } = props;
  const { size, id, ariaLabel, form } = props;
  const field = useFieldContext();
  const trigger = useRef<HTMLButtonElement>(null);
  const { containerRef, handleFocus, handleBlur, handleSegmentClick, handleKeyDown, ...picker } =
    useDatePickerSegments(value, onChange, disabled);
  const { activeSegment, isFocused, inputBuffer, day, month, year } = picker;

  const pad = (n: number | undefined, len: number) =>
    n !== undefined ? String(n).padStart(len, '0') : '–'.repeat(len);

  const hasValue = value !== undefined;
  const displayDay = hasValue ? pad(day, 2) : '––';
  const displayMonth = hasValue ? pad(month, 2) : '––';
  const displayYear =
    activeSegment === 'year' && inputBuffer ? inputBuffer.padEnd(4, '–') : hasValue ? pad(year, 4) : '––––';

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- one tab stop like a native date field: the group owns the arrow and digit keys of its segments, and a click picks the segment the arrow keys reach
    <div
      ref={containerRef}
      id={id ?? field?.controlId}
      role="group"
      aria-label={ariaLabel ?? (field ? undefined : 'Datum')}
      aria-labelledby={ariaLabel ? undefined : field?.labelId}
      aria-describedby={
        [field?.describedBy, field?.requiredDescriptionId].filter(Boolean).join(' ') || undefined
      }
      aria-disabled={disabled || undefined}
      aria-keyshortcuts={disabled ? undefined : 'Alt+ArrowDown'}
      title={disabled ? undefined : 'Kalender öffnen (Alt + Pfeil nach unten)'}
      data-invalid={field?.invalid || undefined}
      data-active={isFocused || undefined}
      data-form={form}
      tabIndex={disabled ? -1 : 0}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={(event) => {
        // Keys in the portalled grid belong to the calendar, never to the segments. The calendar button
        // can hold the focus after a click, so its keys still edit them.
        if (event.target instanceof Node && !event.currentTarget.contains(event.target)) return;
        if (event.altKey && event.key === 'ArrowDown' && !disabled) {
          event.preventDefault();
          trigger.current?.click();
          return;
        }
        handleKeyDown(event);
      }}
      onClick={(event) => {
        const segment = clickedSegment(event.target, DATE_SEGMENTS);
        if (segment) handleSegmentClick(segment);
      }}
      className={datePickerClassName(disabled, size, field)}
    >
      <DatePickerCalendarPopover
        trigger={trigger}
        picker={picker}
        onEscape={() => containerRef.current?.focus()}
        size={size}
        disabled={disabled}
        value={value}
      />

      {size === 'inline-filter' && (
        <span aria-hidden className="mr-1.5 font-normal text-muted-foreground">
          {ariaLabel}:
        </span>
      )}
      {!hasValue && !isFocused ? (
        <span className="text-muted-foreground select-none">{placeholder}</span>
      ) : (
        <DatePickerSegments
          compact={size === 'inline-filter'}
          activeSegment={activeSegment}
          displayDay={displayDay}
          displayMonth={displayMonth}
          displayYear={displayYear}
        />
      )}
    </div>
  );
}
