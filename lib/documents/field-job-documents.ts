import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import type { ActionContext } from '@/lib/org/action-context';
import { createSignedDownloadUrl } from '@/lib/storage/r2';
import { boundWorkPackList, type FieldJobDocuments } from '@werkflow/contracts/work-pack';
import { readJobDocuments } from './job-read';

const FIELD_JOB_DOCUMENT_URL_EXPIRES_SECONDS = 60;

/** Sign the same bounded list the v1 work pack shows, using its assignee permissions for every role. */
export async function readFieldJobDocumentDownloads(
  context: ActionContext,
  jobId: string,
): Promise<ActionResult<{ downloads: FieldJobDocuments }, 'forbidden' | 'unavailable'>> {
  const read = await readJobDocuments({ ...context, isManagerOrAbove: false }, jobId);
  if (!read.success) {
    return {
      success: false,
      error: read.error === 'job_not_found' || read.error === 'not_authorized' ? 'forbidden' : 'unavailable',
    };
  }

  const { items, overflow } = boundWorkPackList(read.documents);
  const downloads = await Promise.all(
    items.map(async (document) => ({
      id: document.id,
      name: document.displayName,
      signedUrl: await createSignedDownloadUrl({
        organizationId: context.orgId,
        path: document.storagePath,
        disposition: 'attachment',
        downloadFileName: document.displayName,
        expiresInSeconds: FIELD_JOB_DOCUMENT_URL_EXPIRES_SECONDS,
      }),
    })),
  );
  return { success: true, downloads: { items: downloads, overflow } };
}
