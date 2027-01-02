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
  timeAfterEdit,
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
function segmentAt({ currentTarget, clientX, clientY }: React.MouseEvent<HTMLInputElement>): Segment {
  // A label forwards its own click coordinates to the input. Start those edits at hours.
  const { top, right, bottom, left } = currentTarget.getBoundingClientRect();
  if (clientX < left || clientX >= right || clientY < top || clientY >= bottom) return 'hours';
  const minutes = currentTarget.parentElement?.querySelector('[data-segment="minutes"]');
  return minutes && clientX >= minutes.getBoundingClientRect().left ? 'minutes' : 'hours';
}

/** Show a keyboard's provisional digits, but report only the committed time to the form. */
function useTimeEditor(value: string, onChange: TimeInputProps['onChange'], disabled?: boolean) {
  const [selection, select] = React.useState<TimeSelection | null>(null);
  const [composition, setComposition] = React.useState<{
    input: string;
    text: string;
    start: TimeSelection;
  }>();
  // The keyboard may commit after a tap. Edit the original part and keep the new selection.
  const start = composition?.start ?? selection;
  const tapped = selection !== start ? selection : null;
  const edit = start && !disabled ? { selection: start, select, value, onChange } : null;
  const preview = edit && composition && timeAfterEdit(edit, composition.text);
  const activeSegment = tapped?.segment ?? preview?.selection.segment ?? selection?.segment ?? null;

  function change({ nativeEvent, currentTarget }: React.ChangeEvent<HTMLInputElement>) {
    if (!edit) return;
    if (nativeEvent instanceof InputEvent) {
      if (nativeEvent.isComposing) {
        setComposition({ input: currentTarget.value, text: nativeEvent.data ?? '', start: edit.selection });
        return;
      }
      if (nativeEvent.inputType.startsWith('delete')) return editTime(edit, null);
      if (nativeEvent.data !== null) return editTime(edit, nativeEvent.data);
    }
    editTime(edit, currentTarget.value);
  }

  function commit(event: React.CompositionEvent<HTMLInputElement>) {
    setComposition(undefined);
    if (edit) editTime(edit, event.data, tapped);
  }

  return {
    edit,
    select,
    activeSegment,
    display: preview?.value ?? value,
    input: composition?.input ?? value,
    change,
    commit,
  };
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
    const editor = useTimeEditor(value, onChange, disabled);
    const ariaInvalid = invalid ?? (field?.invalid || undefined);

    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Enter uses the frame's data-form, and Tab and the arrow keys navigate the two parts of one textbox
      <div
        ref={ref}
        role="group"
        data-active={editor.edit ? true : undefined}
        data-invalid={ariaInvalid}
        className={timeInputClassName(disabled, field, className)}
        onFocus={(event) => {
          editor.select({ segment: 'hours' });
          onFocus?.(event);
        }}
        onBlur={(event) => {
          editor.select(null);
          onBlur?.(event);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && event.nativeEvent.isComposing) {
            event.stopPropagation();
            return;
          }
          onKeyDown?.(event);
          if (!event.defaultPrevented && !event.nativeEvent.isComposing && editor.edit)
            handleTimeSegmentKeyDown(event, editor.edit);
        }}
        {...props}
      >
        <input
          type="text"
          id={id ?? field?.controlId}
          inputMode="numeric"
          autoComplete="off"
          // Safari paints a blue caret and the global selection colors reveal duplicate digits.
          className={cn(
            'absolute inset-0 size-full cursor-pointer bg-transparent text-base text-transparent caret-transparent outline-none [&::selection]:bg-transparent! [&::selection]:text-transparent!',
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
          value={editor.input}
          onClick={(event) => {
            // Leave text before the caret for keyboards that delete without a Backspace key.
            event.currentTarget.setSelectionRange(value.length, value.length);
            editor.select({ segment: segmentAt(event) });
          }}
          onCompositionEnd={editor.commit}
          onChange={editor.change}
        />
        <TimeInputSegments activeSegment={editor.activeSegment} {...parseTimeInputValue(editor.display)} />
      </div>
    );
  },
);

TimeInput.displayName = 'TimeInput';
