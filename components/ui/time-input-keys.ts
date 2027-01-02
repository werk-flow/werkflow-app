import type * as React from 'react';
import { submitOnEnter } from '@/components/ui/submit-on-enter';

export type TimeSegment = 'hours' | 'minutes';
export type TimeSelection = { segment: TimeSegment; first?: string };

const limits = { hours: 24, minutes: 60 };

/** Splits an HH:MM value into hours and minutes. An empty field starts at midnight. */
export function parseTimeInputValue(value: string) {
  const valid = /^\d{2}:\d{2}$/.test(value);
  return {
    hasValue: valid,
    hours: valid ? Number(value.slice(0, 2)) : 0,
    minutes: valid ? Number(value.slice(3)) : 0,
  };
}

export function padTimeSegment(n: number): string {
  return String(n).padStart(2, '0');
}

interface TimeEdit {
  selection: TimeSelection;
  value: string;
  select: (selection: TimeSelection) => void;
  onChange: (value: string) => void;
}

/** Preview a whole insertion without committing provisional keyboard text. */
export function timeAfterEdit(edit: TimeEdit, text: string | null) {
  const parts = parseTimeInputValue(edit.value);
  let { segment, first } = edit.selection;
  if (text === null) {
    parts[segment] = 0;
    first = undefined;
  } else {
    const digits = text
      .trim()
      .replace(/^(\d):([0-5]\d)$/, '0$1$2')
      .replace(/\D/g, '');
    if (!digits) return;
    // A whole pasted time replaces both parts, even midway through another edit.
    if (digits.length === 4) {
      segment = 'hours';
      first = undefined;
    }
    for (const digit of digits) {
      const typed = Number((first ?? '') + digit);
      parts[segment] = typed < limits[segment] ? typed : Number(digit);
      if (first === undefined && Number(digit) * 10 < limits[segment]) {
        first = digit;
      } else {
        segment = 'minutes';
        first = undefined;
      }
    }
  }
  return {
    selection: first === undefined ? { segment } : { segment, first },
    value: `${padTimeSegment(parts.hours)}:${padTimeSegment(parts.minutes)}`,
  };
}

export function editTime(edit: TimeEdit, text: string | null, tapped?: TimeSelection | null) {
  const next = timeAfterEdit(edit, text);
  if (!next) return;
  edit.select(tapped ?? next.selection);
  edit.onChange(next.value);
}

/** Digits arrive through the input event, including those from a physical keyboard. */
export function handleTimeSegmentKeyDown(e: React.KeyboardEvent<HTMLDivElement>, edit: TimeEdit) {
  const { segment } = edit.selection;
  if (e.key === 'Enter') {
    submitOnEnter(e);
    return;
  }
  if (e.key === 'Tab') {
    if (e.shiftKey ? segment === 'hours' : segment === 'minutes') return;
    e.preventDefault();
    edit.select({ segment: e.shiftKey ? 'hours' : 'minutes' });
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault();
    edit.select({ segment: e.key === 'ArrowLeft' ? 'hours' : 'minutes' });
  } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    const parts = parseTimeInputValue(edit.value);
    const limit = limits[segment];
    const delta = e.key === 'ArrowUp' ? 1 : -1;
    parts[segment] = (parts[segment] + delta + limit) % limit;
    edit.select({ segment });
    edit.onChange(`${padTimeSegment(parts.hours)}:${padTimeSegment(parts.minutes)}`);
  } else if (e.key === 'Backspace' || e.key === 'Delete') {
    e.preventDefault();
    editTime(edit, null);
  }
}
