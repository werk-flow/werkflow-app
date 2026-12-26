'use client';

import { plainButtonClassName } from '@/components/ui/plain-button';
import {
  FIELD_WORKER_TARGET_CLASS,
  FIELD_WORKER_AUTO_HEIGHT_CLASS,
} from '@/components/ui/field-worker-targets';

import { CalendarIcon } from 'lucide-react';
import { de } from 'react-day-picker/locale';

import { cn } from '@/lib/utils';
import { Calendar } from '@/components/ui/calendar';
import { clickedSegment } from '@/components/ui/clicked-segment';
import { formControlClass, useFieldContext } from '@/components/ui/field';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useDatePickerSegments } from '@/components/ui/use-date-picker-segments';

const DATE_SEGMENTS = ['day', 'month', 'year'] as const;

interface DatePickerProps {
  value: Date | undefined;
  onChange: (date: Date | undefined) => void;
  placeholder?: string;
  size?: 'filter';
  disabled?: boolean;
  // Lets a form Label point at the picker (htmlFor/id) and gives the group a
  // field-specific accessible name instead of the generic "Datum".
  id?: string;
  ariaLabel?: string;
  /** The id of the form this field belongs to when it stands outside it, such as in a table cell. */
  form?: string;
}

type DateSegment = (typeof DATE_SEGMENTS)[number];

const segmentBaseClass = 'px-1 py-0.5 rounded-sm cursor-pointer transition-colors select-none tabular-nums';
const segmentActiveClass = 'bg-foreground text-background';
const segmentInactiveClass = 'hover:bg-hover';

function datePickerClassName(
  disabled: boolean,
  filter: boolean,
  field: ReturnType<typeof useFieldContext>,
): string {
  return cn(
    'inline-flex h-9 w-full items-center gap-0.5 rounded-md border border-input bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none md:text-sm',
    'focus-field',
    filter && 'h-11 px-0 py-0 md:h-9',
    FIELD_WORKER_TARGET_CLASS,
    FIELD_WORKER_AUTO_HEIGHT_CLASS,
    field?.form && [
      'h-11 md:h-9',
      formControlClass(disabled, field.invalid),
      field.invalid && 'border-destructive',
    ],
    disabled && ['pointer-events-none cursor-not-allowed', !field?.form && 'opacity-50'],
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
  value: Date | undefined;
  onSelect: (date: Date | undefined) => void;
}) {
  return (
    <Popover open={open} onOpenChange={setOpen}>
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
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
        >
          <CalendarIcon className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value}
          {...(value && { defaultMonth: value })}
          onSelect={onSelect}
          locale={de}
        />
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
      <span
        data-segment="day"
        className={cn(segmentBaseClass, activeSegment === 'day' ? segmentActiveClass : segmentInactiveClass)}
      >
        {displayDay}
      </span>
      <span className="text-muted-foreground select-none">.</span>
      <span
        data-segment="month"
        className={cn(
          segmentBaseClass,
          activeSegment === 'month' ? segmentActiveClass : segmentInactiveClass,
        )}
      >
        {displayMonth}
      </span>
      <span className="text-muted-foreground select-none">.</span>
      <span
        data-segment="year"
        className={cn(segmentBaseClass, activeSegment === 'year' ? segmentActiveClass : segmentInactiveClass)}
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
      className={datePickerClassName(disabled, size === 'filter', field)}
    >
      <DatePickerCalendarPopover
        open={open}
        filter={size === 'filter'}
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
