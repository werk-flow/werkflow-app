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
  | { kind: 'kunde'; customer: string; count: number }
  | { kind: 'anfrage'; number: string; customer: string | null; receivedAt: string };

/** The start's questions as the server read them; `failed` when a read failed and its card is missing. */
export type KiStarterRead = { starters: KiStarter[]; failed: boolean };

export type KiStarterCard = {
  /** The card's question. */
  question: string;
  /** What a tap sends: the question, with what the tool needs to find its record. */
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
    case 'kunde': {
      const question = `Was ist bei ${starter.customer} offen?`;
      return { question, message: question, meta: auftraege(starter.count) };
    }
    case 'anfrage': {
      const from = starter.customer ? ` von ${starter.customer}` : '';
      return {
        question: starter.customer
          ? `Fasse die Anfrage${from} zusammen`
          : `Fasse die Anfrage ${starter.number} zusammen`,
        // anfrage_lesen finds an Anfrage by its number only.
        message: `Fasse die Anfrage ${starter.number}${from} zusammen`,
        meta: requestReceivedLabel(starter.receivedAt, now),
      };
    }
  }
}
