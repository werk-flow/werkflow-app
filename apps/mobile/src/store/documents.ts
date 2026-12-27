import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { fieldJobDocumentsSchema } from '@werkflow/contracts/work-pack';
import type { createFieldSyncClient } from '@/api/field-sync-client';
import type { NoAnswer } from '@/session/auth';
import type { AppSession } from '@/session/session';
import type { createPacks } from '@/store/packs';

/** Why a document did not open. `gone`: the server no longer has it for this person. */
export type DocumentFailure = NoAnswer | 'gone';

/**
 * Opens a job's document in the phone's browser, only with signal: each tap asks for its address, which
 * works for a minute. The phone keeps neither the address nor the file (decision 0013). Returns why it
 * did not open, or null.
 */
export function createDocumentOpener({
  session,
  request,
  packs,
  openAddress,
}: {
  session: AppSession;
  request: ReturnType<typeof createFieldSyncClient>['request'];
  packs: Pick<ReturnType<typeof createPacks>, 'reload' | 'refuse'>;
  openAddress: (address: string) => Promise<unknown>;
}) {
  return async (jobId: string, documentId: string): Promise<DocumentFailure | null> => {
    const binding = session.binding();
    if (!binding) return null;
    const path = `/api/field-sync/v1/jobs/${jobId}/documents` as const;
    const answer = await request(binding, { path }, fieldJobDocumentsSchema);
    // Whoever left meanwhile gets no file of the former person.
    if (answer.kind === 'ended' || !session.isLive(binding)) return null;
    if (answer.kind === 'refused') {
      if (answer.verdict.code !== FORBIDDEN.code) return 'failed';
      await packs.refuse(jobId);
      return 'gone';
    }
    if (answer.kind !== 'ok') return answer.kind;
    const document = answer.value.items.find(({ id }) => id === documentId);
    if (!document) {
      // The shown list is older than the server's.
      await packs.reload(jobId);
      return 'gone';
    }
    return openAddress(document.signedUrl).then(
      () => null,
      () => 'failed' as const,
    );
  };
}
