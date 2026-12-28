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
  packs: Pick<ReturnType<typeof createPacks>, 'reload' | 'refuse' | 'documentAccess' | 'dayVersion'>;
  openAddress: (address: string) => Promise<unknown>;
}) {
  return async (
    jobId: string,
    documentId: string,
    isShown: () => boolean,
  ): Promise<DocumentFailure | null> => {
    const binding = session.binding();
    const access = packs.documentAccess(jobId);
    if (!binding || !access || session.isOutdated()) return null;
    const version = packs.dayVersion();
    const path = `/api/field-sync/v1/jobs/${jobId}/documents` as const;
    const answer = await request(
      binding,
      {
        path,
        onForbidden: () => void packs.refuse(jobId, version, access),
      },
      fieldJobDocumentsSchema,
    );
    // Whoever left meanwhile gets no file of the former person.
    if (answer.kind === 'ended' || !session.isLive(binding) || session.isOutdated()) return null;
    if (packs.documentAccess(jobId) !== access) return 'gone';
    // Who went back no longer waits for this document, also when the job is open again.
    if (!isShown()) return null;
    if (answer.kind === 'refused') {
      if (answer.verdict.code !== FORBIDDEN.code) return 'failed';
      await packs.refuse(jobId, version);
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
