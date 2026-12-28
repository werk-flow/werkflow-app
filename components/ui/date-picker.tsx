'use client';

import { plainButtonClassName } from '@/components/ui/plain-button';
import {
  FIELD_WORKER_TARGET_CLASS,
  FIELD_WORKER_AUTO_HEIGHT_CLASS,
} from '@/components/ui/field-worker-targets';

import { CalendarIcon } from 'lucide-react';
import { moduleDownload } from '@/lib/ui/module-download';

import { cn } from '@/lib/utils';
import { SectionError } from '@/components/ui/section-error';
import { Spinner } from '@/components/ui/spinner';
import { clickedSegment, segmentClassName } from '@/components/ui/clicked-segment';
import { formControlClass, useFieldContext } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDatePickerSegments } from '@/components/ui/use-date-picker-segments';

const DATE_SEGMENTS = ['day', 'month', 'year'] as const;

interface DatePickerProps {
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
  placeholder?: string;
  size?: 'list-filter';
  disabled?: boolean;
  // Lets a form Label point at the picker (htmlFor/id) and gives the group a
  // field-specific accessible name instead of the generic "Datum".
  id?: string;
  ariaLabel?: string;
  /** The id of the form this field belongs to when it stands outside it, such as in a table cell. */
  form?: string;
}

type DateSegment = (typeof DATE_SEGMENTS)[number];

function datePickerClassName(
  disabled: boolean,
  filter: boolean,
  field: ReturnType<typeof useFieldContext>,
): string {
  return cn(
    'inline-flex h-9 w-full items-center gap-0.5 rounded-md border border-input bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none md:text-sm',
    'focus-field',
    FIELD_WORKER_TARGET_CLASS,
    FIELD_WORKER_AUTO_HEIGHT_CLASS,
    field?.invalid && 'border-destructive',
    field?.form && ['h-11 md:h-9', formControlClass(disabled, field.invalid)],
    filter && 'h-11 px-0 py-0 md:h-9',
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

function DateGrid({ value, onSelect }: DateSelection) {
  const download = calendar.useDownload();
  if (download.status === 'failed') {
    return <SectionError title="Kalender konnte nicht geladen werden" onRetry={calendar.preload} />;
  }
  if (download.status !== 'loaded') {
    return (
      <div className="flex h-64 w-64 items-center justify-center">
        <Spinner label="Kalender wird geladen" />
      </div>
    );
  }
  return (
    <download.module.Calendar
      mode="single"
      selected={value}
      {...(value && { defaultMonth: value })}
      onSelect={onSelect}
    />
  );
}

function DatePickerCalendarPopover({
  open,
  filter,
  setOpen,
  disabled,
  value,
  onSelect,
}: {
  open: boolean;
  filter: boolean;
  setOpen: (open: boolean) => void;
  disabled: boolean;
} & DateSelection) {
  function changeOpen(next: boolean) {
    if (next) calendar.preload();
    setOpen(next);
  }
  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Kalender öffnen"
          tabIndex={-1}
          disabled={disabled}
          className={plainButtonClassName(
            cn(
              'inline-flex shrink-0 items-center justify-center rounded-md text-muted-foreground hover:text-foreground transition-colors',
              filter ? 'size-11 -my-1.5 md:size-9' : 'mr-1.5',
            ),
          )}
          onPointerEnter={calendar.preload}
          onPointerDown={calendar.preload}
          onFocus={calendar.preload}
          onClick={(e) => {
            e.stopPropagation();
            changeOpen(true);
          }}
        >
          <CalendarIcon className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <DateGrid value={value} onSelect={onSelect} />
      </PopoverContent>
    </Popover>
  );
}

function DatePickerSegments({
  activeSegment,
  displayDay,
  displayMonth,
  displayYear,
}: {
  activeSegment: DateSegment | null;
  displayDay: string;
  displayMonth: string;
  displayYear: string;
}) {
  return (
    <>
      <span data-segment="day" className={cn(segmentClassName(activeSegment === 'day'), 'px-1 tabular-nums')}>
        {displayDay}
      </span>
      <span className="text-muted-foreground select-none">.</span>
      <span
        data-segment="month"
        className={cn(segmentClassName(activeSegment === 'month'), 'px-1 tabular-nums')}
      >
        {displayMonth}
      </span>
      <span className="text-muted-foreground select-none">.</span>
      <span
        data-segment="year"
        className={cn(segmentClassName(activeSegment === 'year'), 'px-1 tabular-nums')}
      >
        {displayYear}
      </span>
    </>
  );
}

export function DatePicker({
  value,
  onChange,
  placeholder = 'Datum wählen',
  disabled = false,
  size,
  id,
  ariaLabel,
  form,
}: DatePickerProps) {
  const field = useFieldContext();
  const {
    open,
    setOpen,
    containerRef,
    activeSegment,
    isFocused,
    inputBuffer,
    day,
    month,
    year,
    handleSegmentClick,
    handleFocus,
    handleBlur,
    handleKeyDown,
    handleCalendarSelect,
  } = useDatePickerSegments(value, onChange, disabled);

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
      data-invalid={field?.invalid || undefined}
      data-active={isFocused || undefined}
      data-form={form}
      tabIndex={disabled ? -1 : 0}
      onFocus={handleFocus}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      onClick={(event) => {
        const segment = clickedSegment(event.target, DATE_SEGMENTS);
        if (segment) handleSegmentClick(segment);
      }}
      className={datePickerClassName(disabled, size === 'list-filter', field)}
    >
      <DatePickerCalendarPopover
        open={open}
        filter={size === 'list-filter'}
        setOpen={setOpen}
        disabled={disabled}
        value={value}
        onSelect={handleCalendarSelect}
      />

      {!hasValue && !isFocused ? (
        <span className="text-muted-foreground select-none">{placeholder}</span>
      ) : (
        <DatePickerSegments
          activeSegment={activeSegment}
          displayDay={displayDay}
          displayMonth={displayMonth}
          displayYear={displayYear}
        />
      )}
    </div>
  );
}
