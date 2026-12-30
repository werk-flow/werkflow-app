import { fieldArtifactSchema, type FieldArtifact } from '@werkflow/contracts/field-artifact';
import { z } from '@werkflow/contracts/zod';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { Binding } from '@/session/session';

type Client = Pick<ReturnType<typeof createFieldSyncClient>, 'request'>;
type Guard = { mayDispatch: () => Promise<boolean>; onForbidden: () => Promise<void> };

export function mayReviewAgain(previous: string, current: FieldArtifact | null) {
  return current !== null && current.decision === null && current.revisionId !== previous;
}

const receipt = z.object({ outcome: z.string(), code: z.string() });

/** Only a final refusal reaches here. Ticket refusals have no proof of registration.
 * The discard itself checks under lock for a decision, retention and other uses. */
export async function discardUnused(client: Client, binding: Binding, guard: Guard, documentId: string) {
  const uploads = '/api/field-sync/v1/uploads';
  const result = await client.request(
    binding,
    {
      path: `${uploads}/discard-signature`,
      onlyOpen: true,
      ...guard,
      method: 'POST',
      body: JSON.stringify({ documentId }),
    },
    receipt,
  );
  if (result.kind === 'refused')
    return (
      result.status === 409 &&
      result.verdict.outcome === 'conflict' &&
      (result.verdict.code === 'version_conflict' || result.verdict.code === 'office_changed')
    );
  return (
    result.kind === 'ok' &&
    result.value.outcome === result.value.code &&
    (result.value.code === 'accepted' || result.value.code === 'replayed')
  );
}

export async function readCurrent(client: Client, binding: Binding, guard: Guard, jobId: string, id: string) {
  const answer = await client.request(
    binding,
    { path: `/api/field-sync/v1/jobs/${jobId}/artifacts/${id}`, onlyOpen: true, ...guard },
    fieldArtifactSchema,
  );
  if (answer.kind === 'ok' && answer.value.artifactId === id) return answer.value;
  if (
    answer.kind === 'refused' &&
    answer.status === 409 &&
    answer.verdict.outcome === 'conflict' &&
    answer.verdict.code === 'office_changed'
  )
    return null;
  return answer.kind === 'offline' ? ('offline' as const) : ('failed' as const);
}
