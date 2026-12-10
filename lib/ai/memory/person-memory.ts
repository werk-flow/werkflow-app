import 'server-only';

import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Reads of a person's note for WerkFlow KI (werk-flow/werkflow-planning#538).
// The turn and `merken` read it as the server, for the caller the harness
// resolved; the page reads it as the person, through the author-only policy.
// A note's text never reaches a log.

type Admin = ReturnType<typeof createSupabaseAdminClient>;

/** A note and the version a write must name; an unwritten note is empty at version 0. */
export type PersonMemory = { content: string; version: number };

/** One kept version of the note, newest first on the page. */
export type PersonMemoryVersion = {
  version: number;
  content: string;
  source: 'person' | 'revert' | 'ki';
  createdAt: string;
};

const SOURCES = new Set<string>(['person', 'revert', 'ki']);
/** Whether a stored version's source is one the pages name. */
export const isSource = (value: string): value is PersonMemoryVersion['source'] => SOURCES.has(value);

/** The note of the member in the organization, read as the server. */
export async function readPersonMemory(
  admin: Admin,
  member: { organizationId: string; userId: string },
  signal?: AbortSignal,
): Promise<PersonMemory | 'load_failed'> {
  let query = admin
    .from('ai_memories')
    .select('content, version')
    .eq('organization_id', member.organizationId)
    .eq('document', 'person')
    .eq('user_id', member.userId);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query.maybeSingle();
  if (error) {
    logError('readPersonMemory: note read failed', error);
    return 'load_failed';
  }
  return data ?? { content: '', version: 0 };
}

/** The caller's own note with its kept versions, through their author-only read. */
export async function readOwnPersonMemory(
  ctx: ActionContext,
): Promise<(PersonMemory & { versions: PersonMemoryVersion[] }) | 'load_failed'> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .from('ai_memories')
    .select('content, version, ai_memory_versions (version, content, source, created_at)')
    .eq('organization_id', ctx.orgId)
    .eq('document', 'person')
    .eq('user_id', ctx.userId)
    .maybeSingle();
  if (error) {
    logError('readOwnPersonMemory: note read failed', error);
    return 'load_failed';
  }
  if (!data) return { content: '', version: 0, versions: [] };
  const versions = data.ai_memory_versions
    .flatMap((kept) =>
      isSource(kept.source)
        ? [{ version: kept.version, content: kept.content, source: kept.source, createdAt: kept.created_at }]
        : [],
    )
    .toSorted((left, right) => right.version - left.version);
  return { content: data.content, version: data.version, versions };
}
