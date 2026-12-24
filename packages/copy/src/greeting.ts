import { formatBerlinLocalDateTime } from '@werkflow/domain/berlin';

// The KI start page and the phone's „Heute“ greet by the Berlin hour (werk-flow/werkflow-planning#862). Morning
// from 05:00, day from 11:00, evening from 18:00 and through the night: a field worker opening the app at 04:30
// is still in the evening before, not in a "night" the mockup never draws.

/** Each day part from its first Berlin hour, latest first. */
const DAY_PARTS = [
  { from: 18, words: 'Guten Abend' },
  { from: 11, words: 'Guten Tag' },
  { from: 5, words: 'Guten Morgen' },
] as const;

/** „Guten Morgen, Tobias.“ by the Berlin hour of `now`, the same on the server, in every browser and on the phone; without a first name „Guten Morgen.“ */
export function greeting(now: Date | string, firstName: string | null): string {
  const hour = Number(formatBerlinLocalDateTime(now).slice(11, 13));
  const words = DAY_PARTS.find(({ from }) => hour >= from)?.words ?? 'Guten Abend';
  const name = firstName?.trim();
  return name ? `${words}, ${name}.` : `${words}.`;
}
