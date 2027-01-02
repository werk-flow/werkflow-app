'use client';

import * as React from 'react';
import { segmentClassName } from '@/components/ui/clicked-segment';
import { formControlClass, useFieldContext } from '@/components/ui/field';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import {
  editTime,
  type TimeSelection,
  handleTimeSegmentKeyDown,
  padTimeSegment,
  parseTimeInputValue,
  type TimeSegment as Segment,
} from '@/components/ui/time-input-keys';
import { cn } from '@/lib/utils';

interface TimeInputProps extends Omit<React.ComponentProps<'div'>, 'onChange' | 'defaultValue' | 'value'> {
  value: string; // Format: "HH:MM"
  onChange: (value: string) => void;
  disabled?: boolean;
}

function EmptySegmentLine() {
  return <span aria-hidden className="inline-block h-px w-4 rounded-full bg-muted-foreground align-middle" />;
}

function TimeInputSegment({
  segment,
  activeSegment,
  hasValue,
  amount,
}: {
  segment: Segment;
  activeSegment: Segment | null;
  hasValue: boolean;
  amount: number;
}) {
  return (
    <span
      aria-hidden
      data-segment={segment}
      className={cn(segmentClassName(activeSegment === segment), 'px-1.5')}
    >
      {!hasValue && activeSegment !== segment ? <EmptySegmentLine /> : padTimeSegment(amount)}
    </span>
  );
}

function TimeInputSegments({
  activeSegment,
  hasValue,
  hours,
  minutes,
}: {
  activeSegment: Segment | null;
  hasValue: boolean;
  hours: number;
  minutes: number;
}) {
  return (
    <>
      <TimeInputSegment segment="hours" activeSegment={activeSegment} hasValue={hasValue} amount={hours} />

      <span aria-hidden className="text-muted-foreground select-none">
        :
      </span>

      <TimeInputSegment
        segment="minutes"
        activeSegment={activeSegment}
        hasValue={hasValue}
        amount={minutes}
      />
    </>
  );
}

function timeInputClassName(
  disabled: boolean | undefined,
  field: ReturnType<typeof useFieldContext>,
  className: string | undefined,
) {
  return cn(
    'relative inline-flex h-9 w-full items-center gap-0.5 rounded-md border border-input bg-background px-3 py-1 text-base transition-[color,box-shadow] outline-none md:text-sm',
    'focus-field',
    FIELD_WORKER_TARGET_CLASS,
    field?.invalid && 'border-destructive',
    field?.form && ['h-11 md:h-9', formControlClass(disabled, field.invalid)],
    disabled && ['pointer-events-none cursor-not-allowed', !field?.form && 'opacity-50'],
    className,
  );
}

/** The separator divides the two full-height tap targets, even in a field with a leading icon. */
function segmentAt(event: React.MouseEvent<HTMLInputElement>): Segment {
  const minutes = event.currentTarget.parentElement?.querySelector('[data-segment="minutes"]');
  return minutes && event.clientX >= minutes.getBoundingClientRect().left ? 'minutes' : 'hours';
}

/** Deletion can reach the textbox without a Backspace key, just like inserted text. */
function insertedText(event: React.ChangeEvent<HTMLInputElement>): string | null {
  const source = event.nativeEvent;
  if (source instanceof InputEvent) {
    if (source.inputType.startsWith('delete')) return null;
    if (source.data !== null) return source.data;
  }
  return event.currentTarget.value;
}

/** The editable value and the two highlighted parts share one tab stop. */
export const TimeInput = React.forwardRef<HTMLDivElement, TimeInputProps>(
  (
    {
      className,
      value,
      onChange,
      disabled,
      id,
      onBlur,
      onFocus,
      onKeyDown,
      'aria-label': ariaLabel,
      'aria-labelledby': labelledBy,
      'aria-describedby': describedBy,
      'aria-invalid': invalid,
      'aria-required': required,
      ...props
    },
    ref,
  ) => {
    const field = useFieldContext();
    const [selection, select] = React.useState<TimeSelection | null>(null);
    const edit = selection && { selection, select, value, onChange };
    const ariaInvalid = invalid ?? (field?.invalid || undefined);

    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Enter uses the frame's data-form, and Tab and the arrow keys navigate the two parts of one textbox
      <div
        ref={ref}
        role="group"
        data-active={selection ? true : undefined}
        data-invalid={ariaInvalid}
        className={timeInputClassName(disabled, field, className)}
        onFocus={(event) => {
          select({ segment: 'hours' });
          onFocus?.(event);
        }}
        onBlur={(event) => {
          select(null);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          if (!event.defaultPrevented && !disabled && edit) handleTimeSegmentKeyDown(event, edit);
        }}
        {...props}
      >
        <input
          type="text"
          id={id ?? field?.controlId}
          inputMode="numeric"
          autoComplete="off"
          className={cn(
            'absolute inset-0 size-full cursor-pointer bg-transparent text-transparent caret-transparent outline-none [&::selection]:bg-transparent! [&::selection]:text-transparent!',
            FIELD_WORKER_TARGET_CLASS,
          )}
          disabled={disabled}
          aria-label={ariaLabel ?? (field ? undefined : 'Uhrzeit')}
          aria-labelledby={labelledBy ?? (ariaLabel ? undefined : field?.labelId)}
          aria-describedby={
            describedBy ??
            ([field?.describedBy, field?.requiredDescriptionId].filter(Boolean).join(' ') || undefined)
          }
          aria-invalid={ariaInvalid}
          aria-required={required ?? (field?.required || undefined)}
          value={value}
          onClick={(event) => {
            // Leave text before the caret for keyboards that delete without a Backspace key.
            event.currentTarget.setSelectionRange(value.length, value.length);
            select({ segment: segmentAt(event) });
          }}
          onChange={(event) => {
            if (edit && !disabled) editTime(edit, insertedText(event));
          }}
        />
        <TimeInputSegments activeSegment={selection?.segment ?? null} {...parseTimeInputValue(value)} />
      </div>
    );
  },
);

TimeInput.displayName = 'TimeInput';
