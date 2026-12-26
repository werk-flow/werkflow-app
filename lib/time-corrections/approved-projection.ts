import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { LIST_ROW_CAP, readCompleteRows } from '@/lib/supabase/query-batches';
import { readCorrectionSources } from './correction-sources';
import { isTimeCorrectionSnapshot, type TimeCorrectionApplicationProjection } from './types';

/** Server-internal organization history. Callers authorize first and filter effective facts before returning data.
 * Subject filtering here loses corrections reassigned to another employee. */
export async function loadApprovedCorrectionProjection(
  admin: SupabaseClient<Database>,
  input: { organizationId: string; userIds?: string[]; from?: string; to?: string },
): Promise<TimeCorrectionApplicationProjection[]> {
  const applications = await readCompleteRows(
    (from, to) =>
      admin
        .rpc('read_time_correction_applications', {
          p_organization_id: input.organizationId,
          ...(input.userIds ? { p_user_ids: input.userIds } : {}),
          ...(input.from ? { p_from: input.from } : {}),
          ...(input.to ? { p_to: input.to } : {}),
        })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (applications.error) throw new Error('Approved time correction history could not be read completely.');
  if (!applications.data.length) return [];
  const sourcesByRevision = await readCorrectionSources(
    admin,
    input.organizationId,
    applications.data.map((application) => application.request_id),
  );
  if (!sourcesByRevision) throw new Error('Approved time correction history could not be read completely.');
  return applications.data.map((application) => {
    if (!isTimeCorrectionSnapshot(application.applied_snapshot))
      throw new Error('Approved time correction snapshot is invalid.');
    return {
      applicationId: application.id,
      requestId: application.request_id,
      appliedAt: application.applied_at,
      appliedBy: application.applied_by,
      sourceFingerprint: application.source_fingerprint,
      snapshot: application.applied_snapshot,
      sources: sourcesByRevision.get(`${application.request_id}:${application.revision}`) ?? [],
      ...(isTimeCorrectionSnapshot(application.before_snapshot)
        ? { before: application.before_snapshot }
        : {}),
    };
  });
}
