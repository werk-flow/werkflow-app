import { formatBerlin } from '@/lib/utils';

// The KI start page greets by the Berlin hour (werk-flow/werkflow-planning#862). Morning from 05:00, day from
// 11:00, evening from 18:00 and through the night: a field worker opening the app at 04:30 is still in the
// evening before, not in a "night" the mockup never draws.

/** Each day part from its first Berlin hour, latest first. */
const DAY_PARTS = [
  { from: 18, words: 'Guten Abend' },
  { from: 11, words: 'Guten Tag' },
  { from: 5, words: 'Guten Morgen' },
] as const;

/** „Guten Morgen, Tobias.“ by the Berlin hour of `now`, the same on the server and in every browser; without a first name „Guten Morgen.“ */
export function greeting(now: Date | string, firstName: string | null): string {
  const hour = Number(formatBerlin(now, 'time').slice(0, 2));
  const words = DAY_PARTS.find(({ from }) => hour >= from)?.words ?? 'Guten Abend';
  const name = firstName?.trim();
  return name ? `${words}, ${name}.` : `${words}.`;
}
