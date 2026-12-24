'use client';

import * as React from 'react';
import { flushSync } from 'react-dom';
import { buildDateFromSegments } from '@/lib/ui/date-segments';
import { toLocalDateString } from '@/lib/utils';

type Segment = 'day' | 'month' | 'year';

interface DateSegments {
  day: number;
  month: number;
  year: number;
}

const SEGMENT_ORDER: Segment[] = ['day', 'month', 'year'];

const MAX_VALUES: Record<Segment, number> = {
  day: 31,
  month: 12,
  year: 9999,
};

const SEGMENT_LENGTHS: Record<Segment, number> = {
  day: 2,
  month: 2,
  year: 4,
};

interface DateSegmentKeyContext {
  disabled: boolean;
  activeSegment: Segment | null;
  day: number | undefined;
  month: number | undefined;
  year: number | undefined;
  inputBuffer: string;
  applySegmentValue: (segment: Segment, val: number) => void;
  advanceSegment: () => void;
  retreatSegment: () => void;
  clearBuffer: () => void;
  setActiveSegment: (segment: Segment | null) => void;
  setInputBuffer: (buffer: string) => void;
  resetBufferTimer: (onExpire?: () => void) => void;
}

function stepDateSegment(delta: 1 | -1, activeSegment: Segment, context: DateSegmentKeyContext): void {
  const { day, month, year, applySegmentValue } = context;
  const curDay = day ?? 1;
  const curMonth = month ?? 1;
  const curYear = year ?? new Date().getFullYear();

  if (activeSegment === 'day') {
    const maxDay = new Date(curYear, curMonth, 0).getDate();
    const newDay = ((curDay - 1 + delta + maxDay) % maxDay) + 1;
    applySegmentValue('day', newDay);
  } else if (activeSegment === 'month') {
    const newMonth = ((curMonth - 1 + delta + 12) % 12) + 1;
    applySegmentValue('month', newMonth);
  } else {
    applySegmentValue('year', Math.max(1, curYear + delta));
  }
}

function handleDateSegmentTab(
  e: React.KeyboardEvent,
  activeSegment: Segment,
  context: DateSegmentKeyContext,
): void {
  const { advanceSegment, retreatSegment, clearBuffer } = context;
  if (!e.shiftKey && activeSegment !== 'year') {
    e.preventDefault();
    advanceSegment();
    return;
  }
  if (e.shiftKey && activeSegment !== 'day') {
    e.preventDefault();
    retreatSegment();
    return;
  }
  context.setActiveSegment(null);
  clearBuffer();
}

function typeDateSegmentDigit(digit: string, activeSegment: Segment, context: DateSegmentKeyContext): void {
  const { inputBuffer, applySegmentValue, advanceSegment } = context;
  const newBuffer = inputBuffer + digit;
  const maxLen = SEGMENT_LENGTHS[activeSegment];
  const maxVal = MAX_VALUES[activeSegment];

  const numericVal = parseInt(newBuffer, 10);

  if (newBuffer.length >= maxLen) {
    const clamped = Math.min(numericVal, maxVal);
    if (clamped > 0) applySegmentValue(activeSegment, clamped);
    advanceSegment();
    return;
  }

  if (activeSegment === 'day' && numericVal > 3) {
    const clamped = Math.min(numericVal, maxVal);
    if (clamped > 0) applySegmentValue(activeSegment, clamped);
    advanceSegment();
    return;
  }

  if (activeSegment === 'month' && numericVal > 1) {
    const clamped = Math.min(numericVal, maxVal);
    if (clamped > 0) applySegmentValue(activeSegment, clamped);
    advanceSegment();
    return;
  }

  context.setInputBuffer(newBuffer);
  context.resetBufferTimer(
    activeSegment === 'year' ? () => applySegmentValue('year', numericVal) : undefined,
  );
  if (activeSegment === 'year') return;
  if (numericVal > 0) applySegmentValue(activeSegment, numericVal);
}

/** Commits a year that is still being typed. Days and months commit with every digit. */
function commitTypedYear({
  activeSegment,
  inputBuffer,
  applySegmentValue,
}: Pick<DateSegmentKeyContext, 'activeSegment' | 'inputBuffer' | 'applySegmentValue'>): void {
  if (activeSegment !== 'year' || !inputBuffer) return;
  const typedYear = Number(inputBuffer);
  if (typedYear > 0) applySegmentValue('year', typedYear);
}

/**
 * Enter submits like in a native text field: through the form's default button, and not at all while
 * that button is disabled. The calendar and its button keep their own Enter.
 */
function submitDateSegments(e: React.KeyboardEvent, context: DateSegmentKeyContext): void {
  if (e.target !== e.currentTarget) return;
  const form = e.currentTarget.closest('form');
  if (!form) return;
  e.preventDefault();
  // The submit handler reads the owner's state, so the typed year has to be in it first.
  flushSync(() => {
    commitTypedYear(context);
    context.clearBuffer();
  });
  const defaultButton = [...form.elements].find(
    (element): element is HTMLButtonElement =>
      element instanceof HTMLButtonElement && element.type === 'submit',
  );
  if (defaultButton && !defaultButton.disabled) form.requestSubmit(defaultButton);
}

function handleDateSegmentKeyDown(e: React.KeyboardEvent, context: DateSegmentKeyContext): void {
  const { disabled, activeSegment, inputBuffer } = context;
  const { applySegmentValue, advanceSegment, retreatSegment, clearBuffer } = context;
  if (disabled || !activeSegment) return;

  if (e.key === 'Enter') {
    submitDateSegments(e, context);
    return;
  }

  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    stepDateSegment(e.key === 'ArrowUp' ? 1 : -1, activeSegment, context);
    clearBuffer();
    return;
  }

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    retreatSegment();
    return;
  }

  if (e.key === 'ArrowRight') {
    e.preventDefault();
    advanceSegment();
    return;
  }

  if (e.key === 'Tab') {
    handleDateSegmentTab(e, activeSegment, context);
    return;
  }

  if (/^[0-9]$/.test(e.key)) {
    e.preventDefault();
    typeDateSegmentDigit(e.key, activeSegment, context);
    return;
  }

  if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    if (inputBuffer.length > 0) {
      clearBuffer();
      return;
    }
    if (activeSegment === 'day') applySegmentValue('day', 1);
    else if (activeSegment === 'month') applySegmentValue('month', 1);
    else applySegmentValue('year', new Date().getFullYear());
    return;
  }
}

type SetState<T> = React.Dispatch<React.SetStateAction<T>>;

/** The draft segments a picker starts from: the value's, else the 1st of January this year. */
function draftSegmentsFor(date: Date | undefined): DateSegments {
  return {
    day: date?.getDate() ?? 1,
    month: date ? date.getMonth() + 1 : 1,
    year: date?.getFullYear() ?? new Date().getFullYear(),
  };
}

/** Hook-named so it may take the timer ref; it calls no React hook. */
function useDateSegmentBuffer(
  setInputBuffer: SetState<string>,
  bufferTimerRef: React.RefObject<ReturnType<typeof setTimeout> | null>,
) {
  const clearBuffer = () => {
    setInputBuffer('');
    if (bufferTimerRef.current) {
      clearTimeout(bufferTimerRef.current);
      bufferTimerRef.current = null;
    }
  };

  const resetBufferTimer = (onExpire?: () => void) => {
    if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
    bufferTimerRef.current = setTimeout(() => {
      bufferTimerRef.current = null;
      onExpire?.();
      setInputBuffer('');
    }, 1000);
  };

  return { clearBuffer, resetBufferTimer };
}

function createDateSegmentNavigation(
  activeSegment: Segment | null,
  setActiveSegment: (segment: Segment | null) => void,
  clearBuffer: () => void,
) {
  const advanceSegment = () => {
    const idx = activeSegment ? SEGMENT_ORDER.indexOf(activeSegment) : -1;
    const nextSegment = SEGMENT_ORDER[idx + 1];
    if (nextSegment !== undefined) {
      setActiveSegment(nextSegment);
    }
    clearBuffer();
  };

  const retreatSegment = () => {
    const idx = activeSegment ? SEGMENT_ORDER.indexOf(activeSegment) : -1;
    const previousSegment = idx > 0 ? SEGMENT_ORDER[idx - 1] : undefined;
    if (previousSegment !== undefined) {
      setActiveSegment(previousSegment);
    }
    clearBuffer();
  };

  return { advanceSegment, retreatSegment };
}

interface DateSegmentFocusContext {
  disabled: boolean;
  open: boolean;
  activeSegment: Segment | null;
  inputBuffer: string;
  containerRef: React.RefObject<HTMLDivElement | null>;
  valueRef: React.RefObject<Date | undefined>;
  draftSegmentsRef: React.RefObject<DateSegments>;
  reportedDaysRef: React.RefObject<string[]>;
  setActiveSegment: SetState<Segment | null>;
  setIsFocused: SetState<boolean>;
  clearBuffer: () => void;
  applySegmentValue: (segment: Segment, val: number) => void;
}

/** Hook-named so it may take the refs; it calls no React hook. */
function useDateSegmentFocusHandlers(context: DateSegmentFocusContext) {
  const { disabled, open, activeSegment, inputBuffer, containerRef } = context;
  const {
    valueRef,
    draftSegmentsRef,
    reportedDaysRef,
    setActiveSegment,
    setIsFocused,
    clearBuffer,
    applySegmentValue,
  } = context;

  const handleSegmentClick = (segment: Segment) => {
    if (disabled) return;
    setActiveSegment(segment);
    setIsFocused(true);
    clearBuffer();
  };

  const handleFocus = () => {
    if (disabled) return;
    draftSegmentsRef.current = draftSegmentsFor(valueRef.current);
    reportedDaysRef.current = [];
    setIsFocused(true);
    if (!activeSegment) setActiveSegment('day');
  };

  const handleBlur = (e: React.FocusEvent) => {
    if (e.relatedTarget instanceof Node && containerRef.current?.contains(e.relatedTarget)) return;
    if (open) return;
    commitTypedYear({ activeSegment, inputBuffer, applySegmentValue });
    setIsFocused(false);
    setActiveSegment(null);
    clearBuffer();
  };

  return { handleSegmentClick, handleFocus, handleBlur };
}

function createDateSegmentKeyDown(context: Omit<DateSegmentKeyContext, 'advanceSegment' | 'retreatSegment'>) {
  const { advanceSegment, retreatSegment } = createDateSegmentNavigation(
    context.activeSegment,
    context.setActiveSegment,
    context.clearBuffer,
  );

  return (e: React.KeyboardEvent) =>
    handleDateSegmentKeyDown(e, { ...context, advanceSegment, retreatSegment });
}

const reportedDayKey = (date: Date | undefined): string => (date ? toLocalDateString(date) : '');

/**
 * The draft that keys build on, and how it follows the owner's value while the field has the focus.
 * A day this field reported itself may come back late, such as through the URL of a filter, and
 * leaves the newer draft alone. Any other new day replaces the draft, so no key mixes two dates.
 * Digits still being typed stay in either case and complete the draft that is current then.
 */
function useDateSegmentDraft(value: Date | undefined, onChange: (date: Date | undefined) => void) {
  const valueRef = React.useRef(value);
  const draftSegmentsRef = React.useRef<DateSegments>(draftSegmentsFor(value));
  const shownDayRef = React.useRef(reportedDayKey(value));
  const reportedDaysRef = React.useRef<string[]>([]);
  const onChangeRef = React.useRef(onChange);
  React.useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  React.useEffect(() => {
    valueRef.current = value;
    const day = reportedDayKey(value);
    if (day === shownDayRef.current) return;
    shownDayRef.current = day;
    const reported = reportedDaysRef.current.lastIndexOf(day);
    reportedDaysRef.current = reported < 0 ? [] : reportedDaysRef.current.slice(reported + 1);
    if (reported < 0) draftSegmentsRef.current = draftSegmentsFor(value);
  }, [value]);

  /** Through the owner's latest handler: a typed year commits by timer, up to a second after its key. */
  const report = (date: Date | undefined) => {
    valueRef.current = date;
    reportedDaysRef.current = [...reportedDaysRef.current, reportedDayKey(date)];
    onChangeRef.current(date);
  };
  return { valueRef, draftSegmentsRef, reportedDaysRef, report };
}

/** Hook-named so it may take the refs; it calls no React hook. */
function useDateSegmentDraftWrites({
  draftSegmentsRef,
  containerRef,
  report,
  setOpen,
}: {
  draftSegmentsRef: React.RefObject<DateSegments>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  report: (date: Date | undefined) => void;
  setOpen: SetState<boolean>;
}) {
  const applySegmentValue = (segment: Segment, val: number) => {
    const nextSegments = { ...draftSegmentsRef.current, [segment]: val };
    draftSegmentsRef.current = nextSegments;
    report(buildDateFromSegments(nextSegments.day, nextSegments.month, nextSegments.year));
  };

  const handleCalendarSelect = (date: Date | undefined) => {
    if (date) {
      draftSegmentsRef.current = draftSegmentsFor(date);
    }
    report(date);
    setOpen(false);
    containerRef.current?.focus();
  };

  return { applySegmentValue, handleCalendarSelect };
}

/** Segment focus, typed-digit buffer and calendar popover state of the `DatePicker`. */
export function useDatePickerSegments(
  value: Date | undefined,
  onChange: (date: Date | undefined) => void,
  disabled: boolean,
) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [activeSegment, setActiveSegment] = React.useState<Segment | null>(null);
  const [isFocused, setIsFocused] = React.useState(false);
  const [inputBuffer, setInputBuffer] = React.useState('');
  const bufferTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const { valueRef, draftSegmentsRef, reportedDaysRef, report } = useDateSegmentDraft(value, onChange);
  // A pending year commit must not reach `onChange` after the picker unmounts.
  React.useEffect(
    () => () => {
      if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
    },
    [],
  );

  const day = value ? value.getDate() : undefined;
  const month = value ? value.getMonth() + 1 : undefined;
  const year = value ? value.getFullYear() : undefined;

  const { clearBuffer, resetBufferTimer } = useDateSegmentBuffer(setInputBuffer, bufferTimerRef);

  const { applySegmentValue, handleCalendarSelect } = useDateSegmentDraftWrites({
    draftSegmentsRef,
    containerRef,
    report,
    setOpen,
  });

  const { handleSegmentClick, handleFocus, handleBlur } = useDateSegmentFocusHandlers({
    disabled,
    open,
    activeSegment,
    inputBuffer,
    containerRef,
    valueRef,
    draftSegmentsRef,
    reportedDaysRef,
    setActiveSegment,
    setIsFocused,
    clearBuffer,
    applySegmentValue,
  });

  const handleKeyDown = createDateSegmentKeyDown({
    disabled,
    activeSegment,
    day,
    month,
    year,
    inputBuffer,
    applySegmentValue,
    clearBuffer,
    setActiveSegment,
    setInputBuffer,
    resetBufferTimer,
  });

  return {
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
  };
}
