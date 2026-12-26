import type { OwnTime } from '@werkflow/contracts/own-time';

// Alone in its module and without the app's own imports, so that lib/conventions/phone-time-correction.test.ts
// can hold it against the server's schema.

/** The new time of an entry, and why. */
export type Correction = { factId: string; timestamp: string; reason: string };
type CorrectedEntry = Pick<OwnTime['entries'][number], 'correctionSource' | 'entryType' | 'jobId'> & {
  activityKind?: string | undefined;
};

/** The payload of `time.correction_request` that moves one entry, as the web's „Zeit ändern“ sends it. */
export const correctionPayload = (
  { correctionSource, entryType, jobId, activityKind = 'work' }: CorrectedEntry,
  employeeRecordId: string,
  { factId, timestamp, reason }: Correction,
) => ({
  subjectEmployeeRecordId: employeeRecordId,
  kind: 'edit',
  reason,
  source: correctionSource,
  proposedFacts: [{ factId, employeeRecordId, entryType, timestamp, jobId, activityKind }],
});
