import 'server-only';

import { getAuthorizedDocument, type AuthorizedDocumentContext } from '@/lib/documents/access';
import { readStorageObject } from '@/lib/storage/r2';
import type { CaseOriginal } from './case-pdf';
import { cleanJpeg } from './clean-jpeg';

/** Check again at the document boundary. An original replaced since the case read must never print its successor. */
export async function readCaseOriginal(
  context: AuthorizedDocumentContext,
  documentId: string,
  abortSignal: AbortSignal,
): Promise<CaseOriginal> {
  const access = await getAuthorizedDocument(context, documentId);
  if (!access.success || access.document.current_version_number !== 1)
    throw new Error('case_original_unavailable');
  const { size_bytes: size, storage_path: path } = access.document;
  return {
    size,
    read: async () => {
      const bytes = await readStorageObject({ organizationId: context.orgId, path, abortSignal });
      const jpeg = cleanJpeg(bytes);
      if (!jpeg || jpeg.length !== size) throw new Error('case_photo_invalid');
      return jpeg;
    },
  };
}
