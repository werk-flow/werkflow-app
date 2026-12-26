import type { EffectiveSchedule } from '@/lib/personnel/schedule';
import { z } from '@/lib/zod';

const versionSchema = z.object({
  valid_from: z.iso.date(),
  day_minutes: z.array(z.number().int().nonnegative()).length(7),
});

/** A Wochenplan before its history entry (add_, update_ and delete_work_schedule); null: there was none. */
const entrySchema = z.union([
  z
    .object({ schedule_id: z.string(), before: versionSchema })
    .transform((entry) => [entry.schedule_id, entry.before] as const),
  z
    .object({ schedule_id: z.string(), deleted: versionSchema })
    .transform((entry) => [entry.schedule_id, entry.deleted] as const),
  versionSchema.extend({ schedule_id: z.string() }).transform((entry) => [entry.schedule_id, null] as const),
]);

/**
 * A person's Wochenpläne as they stood before these entries of the history,
 * oldest first: a plan's first entry says what it was. Null when an entry
 * cannot be read, so the plans of that time are unknown.
 */
export function schedulesBefore(
  current: ReadonlyArray<EffectiveSchedule & { id: string }>,
  entries: readonly unknown[],
): EffectiveSchedule[] | null {
  const parsed = z.array(entrySchema).safeParse(entries);
  if (!parsed.success) return null;
  // The last write of a key stays, so the oldest entry comes last.
  const before = new Map(parsed.data.toReversed());
  return [
    ...current.filter(({ id }) => !before.has(id)),
    ...[...before.values()].flatMap((version) =>
      version ? [{ validFrom: version.valid_from, dayMinutes: version.day_minutes }] : [],
    ),
  ];
}
