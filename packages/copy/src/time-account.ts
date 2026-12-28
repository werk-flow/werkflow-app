import { formatBerlin } from './berlin-labels';

// The Zeitkonto's figures and states in German, in a package so that the phone app can name them alike.

export function formatMinutes(minutes: number, { showPlus = true } = {}): string {
  const sign = minutes < 0 ? '−' : showPlus && minutes > 0 ? '+' : '';
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60);
  const remainder = absolute % 60;
  return `${sign}${hours}:${String(remainder).padStart(2, '0')} Std.`;
}

/** September 2026: the month a period starting on `startDate` covers. */
export function formatPeriod(startDate: string): string {
  return formatBerlin(startDate, 'monthYear');
}

export const PERIOD_STATE_LABELS = {
  prepared: 'Vorbereitet',
  closed: 'Abgeschlossen',
  reopened: 'Wieder geöffnet',
} as const;

/** Why the preparation could not calculate a person's month: the setup gaps the office has to close. */
export const UNCALCULATED_CAUSE_LABELS = {
  missing_policy: 'Arbeitszeitregel fehlt',
  missing_opening_balance: 'Zeitkonto fehlt',
} as const;
