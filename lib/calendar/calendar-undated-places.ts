import type { UndatedJobs } from './calendar-undated-read';

type Jobs = UndatedJobs['jobs'];

/**
 * The queue after a new read. A job that still shows keeps its place, and the next job takes a
 * freed one, so nothing slides under the user's hand. Fewer jobs than places close the gap with
 * the last job. `count` is how many the layout shows; the rest keep the list's order.
 */
export function keepPlaces(before: Jobs, jobs: Jobs, count: number): Jobs {
  const shown = jobs.slice(0, count);
  const kept = shown.map((_, place) => shown.find(({ id }) => id === before[place]?.id));
  const others = shown.filter((job) => !kept.includes(job));
  return [...kept.flatMap((job) => job ?? others.shift() ?? []), ...jobs.slice(count)];
}
