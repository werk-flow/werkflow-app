import type { Database } from '@werkflow/database-types';
import type { RealtimeChangeEvent } from '@/lib/realtime/events';
import { isUuid } from '@/lib/validation/uuid';

export const ACTIVE_JOB_KINDS = ['work', 'callout'] as const;

/** A new session has no job of its own. Its first qualifying segment signals the job. */
export function isActiveJobEventRelevant(event: RealtimeChangeEvent): boolean {
  if (event.eventType !== 'INSERT' || !event.new) return true;
  if (event.table === 'time_sessions') return !event.new.id;
  if (event.table !== 'time_segments') return true;
  const { kind, job_id: jobId } = event.new;
  if (typeof kind !== 'string' || !kind) return true;
  if (jobId !== null && (typeof jobId !== 'string' || !isUuid(jobId))) return true;
  return jobId !== null && ACTIVE_JOB_KINDS.some((active) => active === kind);
}

type LegacyActivity = Pick<
  Database['public']['Tables']['time_entries']['Row'],
  'user_id' | 'entry_type' | 'job_id'
>;
type OpenSegment = Pick<Database['public']['Tables']['time_segments']['Row'], 'job_id'>;

/** Legacy rows arrive newest first; only each person's latest transition counts. */
export function collectActiveJobIds(
  legacyEntries: readonly LegacyActivity[],
  openSegments: readonly OpenSegment[],
): string[] {
  const jobIds = new Set<string>();
  const seenUsers = new Set<string>();
  for (const entry of legacyEntries) {
    if (seenUsers.has(entry.user_id)) continue;
    seenUsers.add(entry.user_id);
    if ((entry.entry_type === 'clock_in' || entry.entry_type === 'break_end') && entry.job_id)
      jobIds.add(entry.job_id);
  }
  for (const segment of openSegments) if (segment.job_id) jobIds.add(segment.job_id);
  return [...jobIds];
}
