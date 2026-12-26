import type { TimeEntry } from '@/lib/time-tracking/types';
import { formatBerlinDateTime } from '@/lib/utils';
import type { WorkArtifactTimeSourceOption } from './types';

/** A correction's synthetic id cannot identify a recorded entry or segment for an evidence link. */
export function workArtifactTimeOptions(
  entries: readonly TimeEntry[],
  scope: { jobId: string } | { jobTitle: string },
): WorkArtifactTimeSourceOption[] {
  const prefix = 'jobTitle' in scope ? `${scope.jobTitle} · ` : '';
  const options: WorkArtifactTimeSourceOption[] = [];
  for (const entry of entries) {
    if (entry.entryType !== 'clock_in' || entry.correctionApplicationId) continue;
    if ('jobId' in scope && entry.jobId !== scope.jobId) continue;
    options.push({
      id: entry.canonicalSegmentId ?? entry.id,
      sourceType: entry.canonicalSegmentId ? 'time_segment' : 'time_entry',
      label: prefix + formatBerlinDateTime(entry.timestamp),
    });
  }
  return options;
}
