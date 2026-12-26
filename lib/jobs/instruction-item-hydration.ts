import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { loggedRead, logReadFailure } from '@/lib/data/read-request-cache';
import { readProfileReferences, type ProfileReference } from '@/lib/profile-reference';
import type { AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import {
  toJobInstructionItem,
  type JobInstructionItemRow,
  type JobInstructionItemWithDetails,
} from './types';

/** Who created the rows and who last changed their state. */
function peopleOf(rows: ReadonlyArray<Pick<JobInstructionItemRow, 'created_by' | 'last_status_changed_by'>>) {
  return Array.from(
    new Set(
      rows
        .flatMap((row) => [row.created_by, row.last_status_changed_by])
        .filter((value): value is string => Boolean(value)),
    ),
  );
}

/**
 * The row with its provenance, evidence and predecessors. Predecessors saved
 * together have no order of their own, so they are sorted here, by label: the
 * list and the saved item then name them in the same order.
 */
function toHydratedItem(
  row: JobInstructionItemRow,
  references: ReadonlyMap<string, ProfileReference>,
  details: Pick<JobInstructionItemWithDetails, 'evidenceRequirements' | 'predecessors'>,
): JobInstructionItemWithDetails {
  const actorReference = (userId: string | null) => (userId ? references.get(userId) : null) ?? null;
  return {
    ...toJobInstructionItem(row),
    creator: actorReference(row.created_by),
    lastStatusChangedByProfile: actorReference(row.last_status_changed_by),
    evidenceRequirements: details.evidenceRequirements,
    predecessors: details.predecessors.toSorted((left, right) =>
      left.content.localeCompare(right.content, 'de', { numeric: true }),
    ),
  };
}

const UNNAMED_PREDECESSOR = 'Früherer Schritt';

/**
 * The people, which of them are still members, the evidence requirements and
 * the predecessors of the rows; null after a logged failed read.
 */
async function readInstructionItemMetadata(admin: AdminClient, orgId: string, rows: JobInstructionItemRow[]) {
  const itemIds = rows.map((row) => row.id);

  // Each batch holds whole items, so the per-item `sort_order` survives batching.
  const [referencesResult, evidenceResult, dependencyResult] = await Promise.all([
    readProfileReferences(admin, orgId, peopleOf(rows)),
    readInBatches(itemIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('job_instruction_item_evidence_requirements')
            .select('id, instruction_item_id, description, document_category')
            .eq('organization_id', orgId)
            .in('instruction_item_id', [...batch])
            .order('sort_order')
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
    readInBatches(itemIds, (batch) =>
      readCompleteRows(
        (from, to) =>
          admin
            .from('job_instruction_item_dependencies')
            .select('dependent_item_id, predecessor_item_id')
            .eq('organization_id', orgId)
            .in('dependent_item_id', [...batch])
            .order('id')
            .range(from, to),
        LIST_ROW_CAP,
      ),
    ),
  ]);
  const metadataError = referencesResult.error ?? evidenceResult.error ?? dependencyResult.error;
  if (metadataError) {
    logReadFailure('hydrateInstructionItems: metadata read failed', { code: metadataError.code });
    return null;
  }
  return {
    references: referencesResult.data,
    evidence: evidenceResult.data,
    dependencies: dependencyResult.data,
  };
}

/** The live fulfillments of the requirements and the predecessors outside the rows; null after a logged failed read. */
async function readInstructionItemFulfillments(
  admin: AdminClient,
  orgId: string,
  requirementIds: string[],
  missingPredecessorIds: string[],
) {
  const [fulfillmentResult, predecessorResult] = await Promise.all([
    readInBatches(requirementIds, (batch) =>
      admin
        .from('job_instruction_item_evidence_fulfillments')
        .select('id, evidence_requirement_id, document_id, artifact_revision_id, version')
        .eq('organization_id', orgId)
        .in('evidence_requirement_id', [...batch])
        .is('removed_at', null),
    ),
    readInBatches(missingPredecessorIds, (batch) =>
      admin
        .from('job_instruction_items')
        .select('id, content')
        .eq('organization_id', orgId)
        .in('id', [...batch]),
    ),
  ]);
  const detailError = fulfillmentResult.error ?? predecessorResult.error;
  if (detailError) {
    logReadFailure('hydrateInstructionItems: fulfillment or predecessor read failed', {
      code: detailError.code,
    });
    return null;
  }
  return { fulfillments: fulfillmentResult.data, predecessors: predecessorResult.data };
}

/**
 * Adds provenance, evidence and predecessors to the rows. Returns null when any
 * of these reads fails, so no caller shows an item without its requirements.
 */
export async function hydrateInstructionItems(
  admin: AdminClient,
  orgId: string,
  rows: JobInstructionItemRow[],
): Promise<JobInstructionItemWithDetails[] | null> {
  const metadata = await readInstructionItemMetadata(admin, orgId, rows);
  if (!metadata) return null;
  const requirementIds = metadata.evidence.map((requirement) => requirement.id);
  const contentById = new Map(rows.map((row) => [row.id, row.content]));
  // A dependency can name an item outside the rows, which still needs its label.
  const missingPredecessorIds = metadata.dependencies
    .map((dependency) => dependency.predecessor_item_id)
    .filter((predecessorId) => !contentById.has(predecessorId));
  const details = await readInstructionItemFulfillments(admin, orgId, requirementIds, missingPredecessorIds);
  if (!details) return null;
  for (const predecessor of details.predecessors) contentById.set(predecessor.id, predecessor.content);
  // Grouped once, in read order, so each item keeps its requirements in `sort_order`.
  const evidenceByItemId = Map.groupBy(metadata.evidence, (requirement) => requirement.instruction_item_id);
  const dependenciesByItemId = Map.groupBy(
    metadata.dependencies,
    (dependency) => dependency.dependent_item_id,
  );
  const fulfillmentByRequirementId = new Map(
    details.fulfillments.map((fulfillment) => [
      fulfillment.evidence_requirement_id,
      {
        id: fulfillment.id,
        documentId: fulfillment.document_id,
        artifactRevisionId: fulfillment.artifact_revision_id,
        version: fulfillment.version,
      },
    ]),
  );
  return rows.map((row) =>
    toHydratedItem(row, metadata.references, {
      evidenceRequirements: (evidenceByItemId.get(row.id) ?? []).map((item) => ({
        id: item.id,
        description: item.description,
        documentCategory: item.document_category,
        fulfillment: fulfillmentByRequirementId.get(item.id) ?? null,
      })),
      predecessors: (dependenciesByItemId.get(row.id) ?? []).map((item) => ({
        id: item.predecessor_item_id,
        content: contentById.get(item.predecessor_item_id) ?? UNNAMED_PREDECESSOR,
      })),
    }),
  );
}

/**
 * The saved item after a write, with its evidence and predecessors in one read
 * and its people beside it; a failed read is `fetch_failed`, never
 * `item_not_found`. `expectedPeople` names who the write leaves on the item.
 * When somebody else changed the state in between, the people are read again.
 */
export async function readSavedInstructionItem(
  admin: AdminClient,
  orgId: string,
  itemId: string,
  expectedPeople: ReadonlyArray<string | null>,
): Promise<ActionResult<{ item: JobInstructionItemWithDetails }>> {
  const expected = expectedPeople.filter((userId) => userId !== null);
  const [{ data: saved, error }, expectedReferences] = await Promise.all([
    loggedRead(
      'readSavedInstructionItem: job_instruction_items read failed',
      admin
        .from('job_instruction_items')
        .select(
          `*,
          evidence:job_instruction_item_evidence_requirements(id, description, document_category,
            fulfillments:job_instruction_item_evidence_fulfillments(id, document_id, artifact_revision_id, version)),
          dependencies:job_instruction_item_dependencies!job_instruction_item_dependencies_dependent_item_id_fkey(
            predecessor_item_id,
            predecessor:job_instruction_items!job_instruction_item_dependencies_predecessor_item_id_fkey(content))`,
        )
        .eq('organization_id', orgId)
        .eq('id', itemId)
        .eq('evidence.organization_id', orgId)
        .order('sort_order', { referencedTable: 'evidence' })
        .eq('evidence.fulfillments.organization_id', orgId)
        .is('evidence.fulfillments.removed_at', null)
        .eq('dependencies.organization_id', orgId)
        .eq('dependencies.predecessor.organization_id', orgId)
        .maybeSingle(),
    ),
    readProfileReferences(admin, orgId, expected),
  ]);
  if (error) return { success: false, error: 'fetch_failed' };
  if (!saved) return { success: false, error: 'item_not_found' };
  const { evidence, dependencies, ...row } = saved;
  const people = peopleOf([row]);
  const answered = expectedReferences.error || people.every((userId) => expected.includes(userId));
  const references = answered ? expectedReferences : await readProfileReferences(admin, orgId, people);
  if (references.error) {
    logReadFailure('readSavedInstructionItem: people read failed', { code: references.error.code });
    return { success: false, error: 'fetch_failed' };
  }
  return {
    success: true,
    item: toHydratedItem(row, references.data, {
      evidenceRequirements: evidence.map(({ fulfillments: [live], ...item }) => ({
        id: item.id,
        description: item.description,
        documentCategory: item.document_category,
        // A unique index keeps one live fulfillment per requirement.
        fulfillment: live
          ? {
              id: live.id,
              documentId: live.document_id,
              artifactRevisionId: live.artifact_revision_id,
              version: live.version,
            }
          : null,
      })),
      predecessors: dependencies.map((item) => ({
        id: item.predecessor_item_id,
        content: item.predecessor?.content ?? UNNAMED_PREDECESSOR,
      })),
    }),
  };
}
