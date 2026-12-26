import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { correctionSourceId, type TimeCorrectionSource } from './types';

/** What each revision of the requests replaces, by `<request id>:<revision>`; null when the read is not complete. */
export async function readCorrectionSources(
  admin: SupabaseClient<Database>,
  organizationId: string,
  requestIds: readonly string[],
): Promise<Map<string, TimeCorrectionSource[]> | null> {
  const sources = await readInBatches(requestIds, (batch) =>
    readCompleteRows(
      (from, to) =>
        admin
          .from('time_correction_request_sources')
          .select('*')
          .eq('organization_id', organizationId)
          .in('request_id', [...batch])
          .order('request_id')
          .order('revision')
          .order('ordinal')
          .range(from, to),
      LIST_ROW_CAP,
    ),
  );
  if (sources.error || sources.data.length > LIST_ROW_CAP) return null;
  const byRevision = new Map<string, TimeCorrectionSource[]>();
  for (const source of sources.data) {
    const id = correctionSourceId(source);
    if (!id) return null;
    const key = `${source.request_id}:${source.revision}`;
    const list = byRevision.get(key) ?? [];
    list.push({ kind: source.source_kind, id, version: source.source_version });
    byRevision.set(key, list);
  }
  return byRevision;
}
