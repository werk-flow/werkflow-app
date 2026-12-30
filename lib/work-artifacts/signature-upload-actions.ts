'use server';

import { randomUUID } from 'crypto';
import { normalizeUploadTarget } from '@/lib/documents/access';
import { uploadFileSchema } from '@/lib/documents/action-schemas';
import type { DocumentUploadTicketResult } from '@/lib/documents/types';
import { authorizeDocumentTicket, documentUploadPath } from '@/lib/documents/upload-core';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { logError } from '@/lib/logging';
import { signReservedUploadUrl } from '@/lib/storage/r2';
import { uuidSchema } from '@/lib/validation/uuid';
import type { z } from '@/lib/zod';
import { readSignatureUploadTarget, reserveSignatureUpload } from './signature-upload';

// The signature upload of an Arbeitsnachweis. It lives apart from actions.ts,
// which the work-evidence fixtures load without the document actions.

// The pad and reserve_work_artifact_signature_upload agree on this exact file name.
const signatureUploadTicketSchema = uploadFileSchema.extend({
  artifactId: uuidSchema,
  fileName: uploadFileSchema.shape.fileName.refine((name) => name === 'Unterschrift.png'),
});

/**
 * The upload ticket of a customer signature. The server reserves the issued
 * document id for the artifact, so only this upload can later be discarded
 * as an unused signature.
 */
export async function createWorkArtifactSignatureUploadTicket(
  rawInput: z.input<typeof signatureUploadTicketSchema>,
): Promise<DocumentUploadTicketResult> {
  const parsed = signatureUploadTicketSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const { artifactId, ...file } = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return auth;
  const target = await readSignatureUploadTarget(auth.context, artifactId);
  if (!target.success) return target;
  const access = await authorizeDocumentTicket(auth.context, {
    target: normalizeUploadTarget(target.target),
    fileSizeBytes: file.fileSizeBytes,
  });
  if (!access.success) return access;

  const documentId = randomUUID();
  const storagePath = documentUploadPath(auth.context, documentId, file.fileName);
  let uploadUrl;
  try {
    uploadUrl = await signReservedUploadUrl({
      organizationId: auth.context.orgId,
      path: storagePath,
      contentType: file.mimeType || 'application/octet-stream',
    });
  } catch (error) {
    logError('Failed to sign a signature upload', error);
    return { success: false, error: 'ticket_failed' };
  }
  const reserved = await reserveSignatureUpload(auth.context, { artifactId, documentId });
  return reserved.success ? { success: true, ticket: { documentId, storagePath, uploadUrl } } : reserved;
}
