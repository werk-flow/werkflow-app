// Stand-in for `@/lib/work-handover/actions` and `@/lib/documents/actions` as
// the handover review writes through them: every write waits in the held-write gate until the spec answers.
import { holdWrite, unexpectedWrite } from './held-write-boundary';

/** The answer `lost` breaks the connection: the call fails and nobody knows what the server did. */
async function holdHandoverWrite(kind: string, input: unknown): Promise<string | null> {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'lost') throw new TypeError('Failed to fetch');
  return refusal;
}

type HandoverActions = typeof import('@/lib/work-handover/actions');
type SaveInput = Parameters<HandoverActions['saveWorkHandoverDraft']>[0];
type PreviewInput = Parameters<HandoverActions['previewWorkHandover']>[0];
type ReleaseInput = Parameters<HandoverActions['releaseWorkHandover']>[0];
type ReopenInput = Parameters<HandoverActions['withdrawWorkHandover']>[0];

export async function saveWorkHandoverDraft(
  input: SaveInput,
): ReturnType<HandoverActions['saveWorkHandoverDraft']> {
  const refusal = await holdHandoverWrite('save-draft', input);
  return refusal === null
    ? { success: true, packageId: input.packageId, packageVersion: input.expectedPackageVersion + 1 }
    : { success: false, error: refusal };
}

export async function previewWorkHandover(
  input: PreviewInput,
): ReturnType<HandoverActions['previewWorkHandover']> {
  const refusal = await holdHandoverWrite('preview', input);
  return refusal === null
    ? { success: true, html: '<p>Übergabepaket</p>', contentHash: 'a'.repeat(64), fileName: 'uebergabe.html' }
    : { success: false, error: refusal };
}

export async function releaseWorkHandover(
  input: ReleaseInput,
): ReturnType<HandoverActions['releaseWorkHandover']> {
  const refusal = await holdHandoverWrite('release', input);
  return refusal === null
    ? { success: true, releaseId: input.releaseId, documentId: input.documentId }
    : { success: false, error: refusal };
}

export async function withdrawWorkHandover(
  input: ReopenInput,
): ReturnType<HandoverActions['withdrawWorkHandover']> {
  const refusal = await holdHandoverWrite('withdraw', input);
  return refusal === null ? { success: true } : { success: false, error: refusal };
}

export async function returnWorkHandoverForCorrection(
  input: ReopenInput,
): ReturnType<HandoverActions['returnWorkHandoverForCorrection']> {
  const refusal = await holdHandoverWrite('correction', input);
  return refusal === null ? { success: true } : { success: false, error: refusal };
}

// The review opens no release document in these contracts.
export const getDocumentSignedUrl = unexpectedWrite;
