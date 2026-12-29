import { formatBerlinLocalDateTime, parseBerlinDateTimeInput } from '@werkflow/domain/berlin';

// Days and times as a person types them on the number pad, which has no point and no colon on every phone.

/** `YYYY-MM-DD` of a typed day such as 24.12.2026, 24.12.26 or 24122026; null when it is none. */
export function typedDay(typed: string): string | null {
  const [, day = '', month = '', year = ''] =
    /^(\d{1,2})\D(\d{1,2})\D(\d{4}|\d{2})$/.exec(typed.trim()) ??
    /^(\d{2})(\d{2})(\d{4}|\d{2})$/.exec(typed.trim()) ??
    [];
  const date = `${year.padStart(4, '20')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const read = new Date(`${date}T00:00:00.000Z`);
  // A 31.02. would roll into March.
  return Number.isNaN(read.getTime()) || read.toISOString().slice(0, 10) !== date ? null : date;
}

/** `HH:MM` of a typed time such as 7:30, 07.30 or 730; null when it is none. */
function typedTime(typed: string): string | null {
  const [, hours = '', minutes = ''] = /^(\d{1,2})\D?(\d{2})$/.exec(typed.trim()) ?? [];
  if (!hours || Number(hours) > 23 || Number(minutes) > 59) return null;
  return `${hours.padStart(2, '0')}:${minutes}`;
}

/** The instant of a typed day and time in Berlin; null when they name none. */
export function typedInstant(day: string, time: string): string | null {
  const [date, clock] = [typedDay(day), typedTime(time)];
  return (date && clock && parseBerlinDateTimeInput(`${date}T${clock}`)?.toISOString()) || null;
}

/** An instant as the two fields show it. */
export function shownMoment(instant: Date | string): { day: string; time: string } {
  const [date = '', time = ''] = formatBerlinLocalDateTime(instant).split('T');
  return { day: date.split('-').toReversed().join('.'), time };
}
