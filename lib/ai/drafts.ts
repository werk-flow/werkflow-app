import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';

// Where a record's content came from when WerkFlow KI drafted it
// (supabase/migrations/20271204100000_record_where_a_ki_draft_came_from.sql,
// B19 and B20 of werk-flow/werkflow-planning#20).

/**
 * What a tool call drafted before, by the call's row in its thread: the
 * object and the version it wrote, or null when the call saved none. A failed
 * read throws; it never becomes „none“.
 */
export async function readAiDraftOfCall(
  organizationId: string,
  threadId: string,
  itemKey: string,
): Promise<{ objectId: string; version: number } | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('ai_drafts')
    .select('object_id, object_version')
    .eq('organization_id', organizationId)
    .eq('thread_id', threadId)
    .eq('item_key', itemKey)
    .maybeSingle();
  if (error) throw new Error('ai_draft_read_failed');
  return data && { objectId: data.object_id, version: data.object_version };
}
