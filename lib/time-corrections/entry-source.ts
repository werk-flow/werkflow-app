import type { TimeEntry } from '@/lib/time-tracking/types';
import { correctionFactIdOf, type TimeCorrectionKind } from './types';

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

const ENTRY_CORRECTION_KINDS: TimeCorrectionKind[] = [
  'edit',
  'delete',
  'split',
  'reclassify',
  'reallocate',
  'reassign',
];

/**
 * The kinds a correction of one entry offers. Only Admin and Büro move time
 * to another person. A boundary corrected on its own offers its time only: a
 * break end of an approved correction also starts the activity after the
 * break, which any other kind would change (`mergeApplicationCorrection`).
 */
export function entryCorrectionKinds(input: { isOffice: boolean; timeOnly: boolean }): TimeCorrectionKind[] {
  if (input.timeOnly) return ['edit'];
  return ENTRY_CORRECTION_KINDS.filter((kind) => kind !== 'reassign' || input.isOffice);
}

/** Whether the entry list corrects only the entry's time: a break start or end of an approved correction. */
export function correctsTimeOnly(entry: TimeEntry): boolean {
  return (
    entry.correctionApplicationId !== undefined &&
    (entry.entryType === 'break_start' || entry.entryType === 'break_end')
  );
}
