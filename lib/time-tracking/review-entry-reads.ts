import 'server-only';
import type { ActionFailure } from '@/lib/action-result';
import { logReadFailure } from '@/lib/data/read-request-cache';
import type { AdminClient } from '@/lib/supabase/admin';
import { readInBatches } from '@/lib/supabase/query-batches';
import type { Tables } from '@werkflow/database-types';
import type { ReviewStamp } from './types';

// The entries reviewEntries (review-actions.ts) decides on, read only inside
// the caller's verified organization. The action then verifies the
// time_approval responsibility for each person, and only then their review
// state, before it writes.

export type ReviewEntry = Pick<
  Tables<'time_entries'>,
  'id' | 'user_id' | 'status' | 'entry_type' | 'timestamp' | 'updated_at'
>;

/**
 * Every requested entry of the organization; otherwise the refusal. An entry of
 * another organization is never read, so it is refused like an unknown id.
 */
export async function readEntriesForReview(
  admin: AdminClient,
  organizationId: string,
  ids: readonly string[],
): Promise<{ success: true; entries: ReviewEntry[] } | ActionFailure> {
  const { data: entries, error: entriesError } = await readInBatches(ids, (batch) =>
    admin
      .from('time_entries')
      .select('id, user_id, status, entry_type, timestamp, updated_at')
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (entriesError) {
    logReadFailure('reviewEntries: entries failed', entriesError);
    return { success: false, error: 'fetch_failed' };
  }
  if (entries.length !== ids.length) return { success: false, error: 'entry_not_found' };
  return { success: true, entries };
}

/**
 * The `updated_at` a saved review wrote on its first entry, which names the
 * review's Realtime echo (lib/time-tracking/review-save-echo.ts). A failed read
 * answers null: the review is saved, and the view then reads on its echo as it
 * would without a stamp.
 */
export async function readReviewStamp(
  admin: AdminClient,
  organizationId: string,
  entryId: string,
): Promise<ReviewStamp | null> {
  try {
    const { data, error } = await admin
      .from('time_entries')
      .select('id, updated_at')
      .eq('organization_id', organizationId)
      .eq('id', entryId)
      .maybeSingle();
    if (error) logReadFailure('reviewEntries: review stamp failed', error);
    return data ? { entryId: data.id, updatedAt: data.updated_at } : null;
  } catch (error) {
    // Never a failure: the review has already saved.
    logReadFailure('reviewEntries: review stamp failed', error);
    return null;
  }
}
