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

/** The kinds of record WerkFlow KI drafts into. */
type AiDraftObject = 'offer';

/**
 * The version of the record WerkFlow KI's latest draft at or below `shown`
 * wrote, or null when none did: the draft that wrote what a page shows, not
 * one that committed after the page read the record. A failed read throws; it
 * never becomes „no draft“.
 */
export async function readLatestAiDraftVersion(
  organizationId: string,
  objectType: AiDraftObject,
  objectId: string,
  shown: number,
): Promise<number | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('ai_drafts')
    .select('object_version')
    .eq('organization_id', organizationId)
    .eq('object_type', objectType)
    .eq('object_id', objectId)
    .lte('object_version', shown)
    .order('object_version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('ai_draft_read_failed');
  return data?.object_version ?? null;
}

/**
 * The newest draft of this thread into the record: the version it wrote and
 * its tool call's row, or null. A failed read throws; it never becomes „none“.
 */
export async function readThreadDraft(
  organizationId: string,
  threadId: string,
  objectType: AiDraftObject,
  objectId: string,
): Promise<{ version: number; itemKey: string } | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('ai_drafts')
    .select('object_version, item_key')
    .eq('organization_id', organizationId)
    .eq('thread_id', threadId)
    .eq('object_type', objectType)
    .eq('object_id', objectId)
    .order('object_version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error('ai_draft_read_failed');
  return data && { version: data.object_version, itemKey: data.item_key };
}
