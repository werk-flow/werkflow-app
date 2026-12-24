'use client';

import * as React from 'react';
import { useRefusedEarlyYear } from '@/components/ui/use-refused-early-year';
import { buildDateFromSegments, yearFromTypedDigits } from '@/lib/ui/date-segments';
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
  resetBufferTimer: () => void;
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
  // A year waits for its next digit until the person moves on (`commitTypedYear`).
  if (activeSegment === 'year') return;
  context.resetBufferTimer();
  if (numericVal > 0) applySegmentValue(activeSegment, numericVal);
}

/**
 * Completes a year that is still being typed, and tells whether there was one. Days and months commit
 * with every digit.
 */
function commitTypedYear({
  activeSegment,
  inputBuffer,
  applySegmentValue,
}: Pick<DateSegmentKeyContext, 'activeSegment' | 'inputBuffer' | 'applySegmentValue'>): boolean {
  if (activeSegment !== 'year' || !inputBuffer) return false;
  const year = yearFromTypedDigits(inputBuffer, new Date().getFullYear());
  if (year !== undefined) applySegmentValue('year', year);
  return true;
}

/**
 * Enter submits like in a native text field: through the form's button, and not at all while that
 * button is disabled. A form with several submit buttons gets none of them picked for the person.
 * While a year is being typed, Enter only completes it, so the person sees the year before it is sent,
 * also when they hold the key. The calendar and its button keep their own Enter.
 */
function submitDateSegments(e: React.KeyboardEvent, context: DateSegmentKeyContext): void {
  if (e.target !== e.currentTarget) return;
  if (commitTypedYear(context)) {
    e.preventDefault();
    context.clearBuffer();
    return;
  }
  const form = e.currentTarget.closest('form');
  if (!form) return;
  e.preventDefault();
  if (e.repeat) return;
  const [button, otherChoice] = [...form.elements].filter(
    (element) => element instanceof HTMLButtonElement && element.type === 'submit',
  );
  if (button instanceof HTMLButtonElement && !otherChoice && !button.matches(':disabled')) {
    form.requestSubmit(button);
  }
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
    if (!commitTypedYear(context)) stepDateSegment(e.key === 'ArrowUp' ? 1 : -1, activeSegment, context);
    clearBuffer();
    return;
  }

  if (e.key === 'ArrowLeft') {
    e.preventDefault();
    commitTypedYear(context);
    retreatSegment();
    return;
  }

  if (e.key === 'ArrowRight') {
    e.preventDefault();
    commitTypedYear(context);
    advanceSegment();
    return;
  }

  if (e.key === 'Tab') {
    commitTypedYear(context);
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

  const resetBufferTimer = () => {
    if (bufferTimerRef.current) clearTimeout(bufferTimerRef.current);
    bufferTimerRef.current = setTimeout(() => {
      bufferTimerRef.current = null;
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
  resetDraft: () => void;
  setActiveSegment: SetState<Segment | null>;
  setIsFocused: SetState<boolean>;
  clearBuffer: () => void;
  applySegmentValue: (segment: Segment, val: number) => void;
}

/** Hook-named so it may take the refs; it calls no React hook. */
function useDateSegmentFocusHandlers(context: DateSegmentFocusContext) {
  const { disabled, open, activeSegment, inputBuffer, containerRef } = context;
  const { resetDraft, setActiveSegment, setIsFocused, clearBuffer, applySegmentValue } = context;

  const handleSegmentClick = (segment: Segment) => {
    if (disabled) return;
    commitTypedYear({ activeSegment, inputBuffer, applySegmentValue });
    setActiveSegment(segment);
    setIsFocused(true);
    clearBuffer();
  };

  const handleFocus = () => {
    if (disabled) return;
    resetDraft();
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
 * Two kinds of new day answer the field's own keys and leave its draft alone: a day it reported,
 * which may come back late and in order, such as through the URL of a filter, and whatever the owner
 * makes of a report in the same update, such as another time zone's day. Any other new day comes from
 * outside and replaces the draft, so no key mixes two dates. A draft without an edit since the field
 * got the focus follows every new day. Digits still being typed always stay and complete the draft
 * that is current then.
 */
function useDateSegmentDraft(value: Date | undefined, onChange: (date: Date | undefined) => void) {
  const valueRef = React.useRef(value);
  const draftSegmentsRef = React.useRef<DateSegments>(draftSegmentsFor(value));
  const editedRef = React.useRef(false);
  const shownDayRef = React.useRef(reportedDayKey(value));
  const pendingDaysRef = React.useRef<string[]>([]);
  // Each report renders, even when the owner keeps its value, so the answer's update is a known one.
  const [reports, countReport] = React.useReducer((count: number) => count + 1, 0);
  const answeredReportsRef = React.useRef(reports);
  React.useEffect(() => {
    valueRef.current = value;
    const answersReport = answeredReportsRef.current !== reports;
    answeredReportsRef.current = reports;
    const day = reportedDayKey(value);
    if (day === shownDayRef.current) return;
    shownDayRef.current = day;
    const reported = pendingDaysRef.current.indexOf(day);
    pendingDaysRef.current = reported < 0 ? [] : pendingDaysRef.current.slice(reported + 1);
    if (editedRef.current && (reported >= 0 || answersReport)) return;
    draftSegmentsRef.current = draftSegmentsFor(value);
    editedRef.current = false;
  }, [value, reports]);

  const resetDraft = () => {
    draftSegmentsRef.current = draftSegmentsFor(valueRef.current);
    editedRef.current = false;
  };

  const report = (date: Date | undefined) => {
    valueRef.current = date;
    editedRef.current = true;
    const day = reportedDayKey(date);
    // The owner shows no change for a day it already has, so that report gets no answer.
    if (day !== (pendingDaysRef.current.at(-1) ?? shownDayRef.current)) {
      pendingDaysRef.current = [...pendingDaysRef.current, day];
    }
    countReport();
    onChange(date);
  };
  return { draftSegmentsRef, resetDraft, report };
}

/** Hook-named so it may take the refs; it calls no React hook. */
function useDateSegmentDraftWrites({
  draftSegmentsRef,
  containerRef,
  report,
  clearBuffer,
  setOpen,
}: {
  draftSegmentsRef: React.RefObject<DateSegments>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  report: (date: Date | undefined) => void;
  clearBuffer: () => void;
  setOpen: SetState<boolean>;
}) {
  const applySegmentValue = (segment: Segment, val: number) => {
    const nextSegments = { ...draftSegmentsRef.current, [segment]: val };
    draftSegmentsRef.current = nextSegments;
    report(buildDateFromSegments(nextSegments.day, nextSegments.month, nextSegments.year));
  };

  const handleCalendarSelect = (date: Date | undefined) => {
    // The focus comes back first: it starts the draft anew, and the picked day is an edit of that draft.
    containerRef.current?.focus();
    if (date) {
      draftSegmentsRef.current = draftSegmentsFor(date);
    }
    report(date);
    clearBuffer();
    setOpen(false);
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
  const { draftSegmentsRef, resetDraft, report } = useDateSegmentDraft(value, onChange);
  useRefusedEarlyYear(containerRef, value, disabled);

  const day = value ? value.getDate() : undefined;
  const month = value ? value.getMonth() + 1 : undefined;
  const year = value ? value.getFullYear() : undefined;

  const { clearBuffer, resetBufferTimer } = useDateSegmentBuffer(setInputBuffer, bufferTimerRef);

  const { applySegmentValue, handleCalendarSelect } = useDateSegmentDraftWrites({
    draftSegmentsRef,
    containerRef,
    report,
    clearBuffer,
    setOpen,
  });

  const { handleSegmentClick, handleFocus, handleBlur } = useDateSegmentFocusHandlers({
    disabled,
    open,
    activeSegment,
    inputBuffer,
    containerRef,
    resetDraft,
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

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      commitTypedYear({ activeSegment, inputBuffer, applySegmentValue });
      clearBuffer();
    }
    setOpen(nextOpen);
  };

  return {
    open,
    setOpen: handleOpenChange,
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
