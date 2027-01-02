import { formatBerlin } from './berlin-labels';

// The start pages and WerkFlow KI greet by the Berlin hour. Morning from 05:00, day from
// 11:00, evening from 18:00 and through the night: a field worker opening the app at 04:30 is still in the
// evening before, not in a "night" the mockup never draws.

/** Each day part from its first Berlin hour, latest first. */
const DAY_PARTS = [
  { from: 18, words: 'Guten Abend' },
  { from: 11, words: 'Guten Tag' },
  { from: 5, words: 'Guten Morgen' },
] as const;

export type GreetingWords = (typeof DAY_PARTS)[number]['words'];

/** The longest words. They hold the greeting's room while the hour is unknown. */
export const LONGEST_GREETING: GreetingWords = 'Guten Morgen';

/** „Guten Morgen“ by the Berlin hour of `now`, the same on the server and in every browser. */
export function greetingWords(now: Date | string): GreetingWords {
  const hour = Number(formatBerlin(now, 'time').slice(0, 2));
  return DAY_PARTS.find(({ from }) => hour >= from)?.words ?? 'Guten Abend';
}

/** „Guten Morgen, Tobias“ as a page's title, without a full stop; without a first name „Guten Morgen“. */
export function greetByName(words: GreetingWords, firstName: string | null): string {
  const name = firstName?.trim();
  return name ? `${words}, ${name}` : words;
}

/** The same greeting as a sentence: „Guten Morgen, Tobias.“ */
export function greeting(now: Date | string, firstName: string | null): string {
  return `${greetByName(greetingWords(now), firstName)}.`;
}
