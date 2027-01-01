import { cn } from '@/lib/utils';
export function pointHeader(record?: boolean) {
  return cn('mb-1 flex min-h-9 items-center justify-between gap-x-2', !record && 'flex-wrap');
}

export const NO_BLOCKERS = {
  title: 'Keine offenen Blocker.',
  reason: 'Nichts hält diese Arbeit gerade auf.',
};

export const NO_DEPENDENCIES = {
  title: 'Keine zusätzlichen Voraussetzungen.',
  reason: 'Diese Arbeit wartet auf keine andere.',
  nextStep: (label: string) => `Muss vorher etwas fertig sein, trag es über „${label}“ ein.`,
};

/** The next step always keeps the lines these words need, so its schedule never moves the page. */
export const SCHEDULE_PLACEHOLDER = 'Termin und eingeteiltes Team';

export const PROJECT_READINESS =
  'Projektweite Einsatzbereitschaft wird aus den einzelnen Aufträgen beurteilt.';
