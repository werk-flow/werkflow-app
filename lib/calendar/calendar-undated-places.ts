import type { UndatedJobs } from './calendar-undated-read';

type Jobs = UndatedJobs['jobs'];
/** The queue as it stands, and as it stood before the shown jobs last changed. */
export type Places = { order: Jobs; earlier: Jobs };

/**
 * The queue after a new read. A job that still shows keeps its place, and the next job takes a
 * freed one, so nothing slides under the user's hand. Fewer jobs than places close the gap with
 * the last job. When the earlier jobs show again, as after an undo, so does their arrangement.
 * `count` is how many the layout shows; the rest keep the list's order.
 */
export function nextPlaces({ order, earlier }: Places, jobs: Jobs, count: number): Places {
  const shown = jobs.slice(0, count);
  const samePlaces = (places: Jobs) => {
    const ids = places.slice(0, count).map(({ id }) => id);
    return ids.length === shown.length && shown.every(({ id }) => ids.includes(id));
  };
  const unchanged = samePlaces(order);
  const before = !unchanged && samePlaces(earlier) ? earlier : order;
  const kept = shown.map((_, place) => shown.find(({ id }) => id === before[place]?.id));
  const others = shown.filter((job) => !kept.includes(job));
  return {
    order: [...kept.flatMap((job) => job ?? others.shift() ?? []), ...jobs.slice(count)],
    earlier: unchanged ? earlier : order,
  };
}
