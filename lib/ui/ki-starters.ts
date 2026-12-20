import { addLocalDays, formatBerlinLocalDate } from '@werkflow/domain/berlin';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';
import { formatBerlin } from '@/lib/utils';

// The cards of WerkFlow KI's start (werk-flow/werkflow-planning#862): what
// each asks, what a tap sends and its line of figures. The server reads the
// figures (lib/ai/starters.ts); the page words them at its own clock.

/** A question from the person's own work, with the figure it is about. */
export type KiStarter =
  | { kind: 'ohne_termin' | 'geparkt'; count: number }
  | { kind: 'kunde'; customer: string; count: number; number: string }
  | { kind: 'anfrage'; number: string; customer: string | null; receivedAt: string };

/**
 * A number WerkFlow generates for a job, project or Anfrage, such as „AUF-2026-012“. A card's message
 * carries only such a number, never record text: the message is the person's own, while a name or
 * title is data that WerkFlow KI reads only through its tools (marked as record text).
 */
export const GENERATED_NUMBER = /^(?:AUF|PRJ|ANF)-\d{4}-\d{3,}$/;

/** The start's questions as the server read them; `failed` when a read failed and its card is missing. */
export type KiStarterRead = { starters: KiStarter[]; failed: boolean };

export type KiStarterCard = {
  /** The card's question. */
  question: string;
  /** What a tap sends: a fixed question, with a `GENERATED_NUMBER` where a tool must find the record. */
  message: string;
  meta: string;
};

/**
 * The cards the start usually shows the role, as the lines of each question, which its loading view
 * keeps room for. The office gets all four, the first two of two lines; an employee usually only the
 * customer of their own work, since assigned work has a date and is rarely parked.
 */
export function usualKiStarterLines(role: OrgRole): readonly number[] {
  return canDoOfficeWork(role) ? [2, 2, 1, 1] : [1];
}

const auftraege = (count: number): string => (count === 1 ? '1 Auftrag' : `${count} Aufträge`);

/** „heute, 08:14“, „gestern, 17:02“, else the date: „12.12., 09:30“, with its year when earlier. */
function requestReceivedLabel(receivedAt: string, now: Date): string {
  const today = formatBerlinLocalDate(now);
  const day = formatBerlinLocalDate(receivedAt);
  const time = formatBerlin(receivedAt, 'time');
  // A clock a little ahead counts as today, never as a later day.
  if (day >= today) return `heute, ${time}`;
  if (day === addLocalDays(today, -1)) return `gestern, ${time}`;
  const [year, month, date] = day.split('-');
  return `${date}.${month}.${year === today.slice(0, 4) ? '' : year}, ${time}`;
}

export function kiStarterCard(starter: KiStarter, now: Date): KiStarterCard {
  switch (starter.kind) {
    case 'ohne_termin': {
      const question = 'Welche Aufträge haben noch keinen Termin?';
      return { question, message: question, meta: auftraege(starter.count) };
    }
    case 'geparkt': {
      const question = 'Welche Aufträge sind geparkt?';
      return { question, message: question, meta: auftraege(starter.count) };
    }
    case 'kunde':
      return {
        question: `Was ist bei ${starter.customer} offen?`,
        message: `Was ist beim Kunden von ${starter.number} offen?`,
        meta: auftraege(starter.count),
      };
    case 'anfrage': {
      const message = `Fasse die Anfrage ${starter.number} zusammen`;
      return {
        question: starter.customer ? `Fasse die Anfrage von ${starter.customer} zusammen` : message,
        message,
        meta: requestReceivedLabel(starter.receivedAt, now),
      };
    }
  }
}
