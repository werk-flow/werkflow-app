import 'server-only';

import {
  ORGANIZATION_DOCUMENTS,
  type OrganizationMemoryDocument,
  personMemoryChange,
} from '@/lib/ai/memory/note';
import { type PersonMemory, type PersonMemoryVersion, isSource } from '@/lib/ai/memory/person-memory';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import type { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { createSupabaseServerClient } from '@/lib/supabase/server';

// Reads of the organization's memory for WerkFlow KI (werk-flow/werkflow-planning#539):
// `betrieb.md` and `regeln.md`, and the changes WerkFlow KI proposed to them.
// The turn and `betrieb_merken` read it as the server for the caller's
// organization; the settings page reads it as the person, through the
// policies that let only Admin and Büro read it. No text reaches a log.

type Admin = ReturnType<typeof createSupabaseAdminClient>;

/** Both documents' text; an unwritten document is empty. */
export type OrganizationMemory = Record<OrganizationMemoryDocument, string>;

/** A change WerkFlow KI proposed, waiting for an Admin's or Büro member's review until it expires. */
export type OrganizationMemoryProposal = {
  id: string;
  document: OrganizationMemoryDocument;
  /** The line it removes or replaces, or null when it adds one. */
  alt: string | null;
  /** The line it adds, or null when it removes one. */
  neu: string | null;
  expiresAt: string;
};

/** What the settings page shows: each document with its kept versions, and the waiting proposals. */
export type OrganizationMemoryPage = {
  documents: Record<OrganizationMemoryDocument, PersonMemory & { versions: PersonMemoryVersion[] }>;
  proposals: OrganizationMemoryProposal[];
};

/** Proposals that can wait at once: ten per document (public.propose_organization_memory). */
const MAX_PROPOSALS = 10 * ORGANIZATION_DOCUMENTS.length;

const isDocument = (value: string): value is OrganizationMemoryDocument =>
  ORGANIZATION_DOCUMENTS.some((document) => document === value);

/** The organization's documents, read as the server for a turn or a proposal. */
export async function readOrganizationMemory(
  admin: Admin,
  organizationId: string,
  signal?: AbortSignal,
): Promise<OrganizationMemory | 'load_failed'> {
  let query = admin
    .from('ai_memories')
    .select('document, content')
    .eq('organization_id', organizationId)
    .in('document', [...ORGANIZATION_DOCUMENTS])
    .limit(ORGANIZATION_DOCUMENTS.length);
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  if (error) {
    logError('readOrganizationMemory: memory read failed', error);
    return 'load_failed';
  }
  const memory: OrganizationMemory = { betrieb: '', regeln: '' };
  for (const row of data) if (isDocument(row.document)) memory[row.document] = row.content;
  return memory;
}

/** The settings page's read, as the caller: the policies return nothing to an employee. */
export async function readOrganizationMemoryPage(
  ctx: ActionContext,
): Promise<OrganizationMemoryPage | 'load_failed'> {
  const supabase = await createSupabaseServerClient();
  const [memories, proposals] = await Promise.all([
    supabase
      .from('ai_memories')
      .select('document, content, version, ai_memory_versions (version, content, source, created_at)')
      .eq('organization_id', ctx.orgId)
      .in('document', [...ORGANIZATION_DOCUMENTS])
      .limit(ORGANIZATION_DOCUMENTS.length),
    supabase
      .from('ai_memory_proposals')
      .select('id, document, change, expires_at')
      .eq('organization_id', ctx.orgId)
      .gt('expires_at', new Date().toISOString())
      .order('expires_at')
      .order('id')
      .limit(MAX_PROPOSALS + 1),
  ]);
  if (memories.error || proposals.error || proposals.data.length > MAX_PROPOSALS) {
    logError(
      'readOrganizationMemoryPage: memory read failed',
      memories.error ?? proposals.error ?? 'overflow',
    );
    return 'load_failed';
  }
  const empty = { content: '', version: 0, versions: [] };
  const documents: OrganizationMemoryPage['documents'] = { betrieb: empty, regeln: empty };
  for (const row of memories.data) {
    if (!isDocument(row.document)) continue;
    const versions = row.ai_memory_versions
      .flatMap((kept) =>
        isSource(kept.source)
          ? [
              {
                version: kept.version,
                content: kept.content,
                source: kept.source,
                createdAt: kept.created_at,
              },
            ]
          : [],
      )
      .toSorted((left, right) => right.version - left.version);
    documents[row.document] = { content: row.content, version: row.version, versions };
  }
  const waiting: OrganizationMemoryProposal[] = [];
  for (const row of proposals.data) {
    const change = personMemoryChange.safeParse(row.change);
    // A stored change the tool's rule no longer reads is a failed read, never a shorter list.
    if (!change.success || !isDocument(row.document)) {
      logError('readOrganizationMemoryPage: proposal unreadable', row.id);
      return 'load_failed';
    }
    waiting.push({
      id: row.id,
      document: row.document,
      alt: change.data.alt ?? null,
      neu: change.data.neu ?? null,
      expiresAt: row.expires_at,
    });
  }
  return { documents, proposals: waiting };
}
