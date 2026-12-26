import type { TimeEntry } from '@/lib/time-tracking/types';
import type { StampedDay } from './added-overlap-read';
import { applyApprovedTimeCorrections, replacedSegmentIds } from './projection';

/** A person's entered time as it counts. */
type EnteredTime = {
  /** Whether an approved correction replaced the recorded entry, so that only a new correction changes its time. */
  isReplaced: (entryId: string) => boolean;
  /** The recorded entries with the approved corrections applied. */
  counted: (recorded: readonly TimeEntry[]) => TimeEntry[];
};

/**
 * The entered time that counts on the days a direct change touches, read as the week reads it. The
 * day rules of a direct change hold for this time, never for a time that a correction replaced. A
 * correction of clocked time counts with the clocked time (`addsWorkOnStampedTime`), so its facts
 * are left out here.
 */
export function enteredTimeThatCounts(
  { organizationId, userId }: { organizationId: string; userId: string },
  days: readonly StampedDay[],
): EnteredTime {
  const byId = new Map(
    days.flatMap(({ applications }) =>
      applications.map((application) => [application.applicationId, application] as const),
    ),
  );
  const applications = [...byId.values()];
  const replaced = new Set(applications.flatMap(({ sources }) => sources.map(({ id }) => id)));
  const ofClockedTime = new Set(
    applications
      .filter((application) => replacedSegmentIds(application, byId).length > 0)
      .map(({ applicationId }) => applicationId),
  );
  return {
    isReplaced: (entryId) => replaced.has(entryId),
    counted: (recorded) =>
      applyApprovedTimeCorrections(recorded, applications, organizationId).filter(
        (entry) => entry.userId === userId && !ofClockedTime.has(entry.correctionApplicationId ?? ''),
      ),
  };
}
