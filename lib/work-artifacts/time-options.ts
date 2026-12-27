import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatBerlinDateTime } from '@/lib/utils';
import type { WorkArtifactTimeSourceOption } from './types';

/** Corrections and job change markers have synthetic IDs that evidence cannot link to. */
export function workArtifactTimeOptions(
  entries: readonly TimeEntry[],
  { jobId, jobTitle }: { jobId: string; jobTitle?: string },
): WorkArtifactTimeSourceOption[] {
  const prefix = jobTitle === undefined ? '' : `${jobTitle} · `;
  const options: WorkArtifactTimeSourceOption[] = [];
  for (const entry of entries) {
    if (entry.jobId !== jobId || entry.entryType !== 'clock_in' || entry.correctionApplicationId) continue;
    options.push({
      id: entry.canonicalSegmentId ?? entry.id,
      sourceType: entry.canonicalSegmentId ? 'time_segment' : 'time_entry',
      label: prefix + formatBerlinDateTime(entry.timestamp),
    });
  }
  return options;
}
