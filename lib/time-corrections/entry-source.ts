import type { TimeEntry, TimeSegmentKind } from '@/lib/time-tracking/types';
import { correctionFactIdOf } from './types';

type EntrySource = { kind: NonNullable<TimeEntry['sourceKind']>; id: string };

// The source a correction changes: the canonical segment, the applied
// correction, or the entry itself.
export function correctionSource(entry: TimeEntry | undefined): EntrySource | null {
  if (!entry) return null;
  const kind = entry.correctionApplicationId ? 'correction_application' : entry.sourceKind;
  const id = entry.correctionApplicationId ?? entry.canonicalSegmentId ?? entry.id;
  return kind && id ? { kind, id } : null;
}

/**
 * The source a correction of one entry changes, and for an approved
 * correction the applied fact whose interval it changes. Null when an entry
 * of an approved correction does not name its fact.
 */
export function entryCorrectionTarget(
  entry: TimeEntry | undefined,
): (EntrySource & { factId?: string }) | null {
  const source = correctionSource(entry);
  if (!entry || source?.kind !== 'correction_application') return source;
  const factId = correctionFactIdOf(entry);
  return factId ? { ...source, factId } : null;
}

/**
 * Whether the entry list corrects only the entry's time, with no choice of
 * kind: a break start or end of an approved correction. Its break end also
 * starts the activity after the break, which any other kind would change
 * (`mergeApplicationCorrection`).
 */
export function correctsTimeOnly(entry: TimeEntry): boolean {
  return (
    entry.correctionApplicationId !== undefined &&
    (entry.entryType === 'break_start' || entry.entryType === 'break_end')
  );
}

/**
 * Whether the Verlauf's row of one activity corrects only its time: a Pause
 * of an approved correction. The server refuses any other change of a break
 * itself, while an activity after a break, which starts at a break end, keeps
 * every kind.
 */
export function activityCorrectsTimeOnly(kind: TimeSegmentKind, entry: TimeEntry): boolean {
  return kind === 'break' && correctsTimeOnly(entry);
}
