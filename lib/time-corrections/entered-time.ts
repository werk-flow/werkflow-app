import type { TimeEntry } from '@/lib/time-tracking/types';
import type { StampedDay } from './added-overlap-read';
import { applyCorrectionFacts, correctedBreaksAsTheyCount, replacedSegmentIds } from './projection';

/** A person's entered time with its approved corrections. */
type EnteredTime = {
  /** Whether an approved correction replaced the recorded entry, so that only a new correction changes its time. */
  isReplaced: (entryId: string) => boolean;
  /** The recorded entries with the approved corrections applied. A break that one made work is still stored as a break. */
  counted: (recorded: readonly TimeEntry[]) => TimeEntry[];
  /** The recorded entries that also start or end a break that a correction made work: a new time of one changes that work. */
  sharedWithCorrectedBreak: (recorded: readonly TimeEntry[]) => ReadonlySet<string>;
};

/**
 * The entered time that counts on the days a direct change touches, read as the week reads it. The
 * day rules of a direct change hold for this time, never for a time that a correction replaced. They
 * read a break that became work as the break it is stored as, so no other one lies in it. A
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
  const counted = (recorded: readonly TimeEntry[]) =>
    applyCorrectionFacts(recorded, applications, organizationId).filter(
      (entry) => entry.userId === userId && !ofClockedTime.has(entry.correctionApplicationId ?? ''),
    );
  return {
    isReplaced: (entryId) => replaced.has(entryId),
    counted,
    sharedWithCorrectedBreak: (recorded) =>
      new Set(
        correctedBreaksAsTheyCount(counted(recorded)).flatMap((entry) =>
          (entry.recorded ?? []).map(({ id }) => id),
        ),
      ),
  };
}
