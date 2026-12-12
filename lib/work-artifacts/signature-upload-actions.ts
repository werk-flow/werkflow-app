'use server';

import { createDocumentUploadTicket } from '@/lib/documents/upload-actions';
import { uploadFileSchema } from '@/lib/documents/action-schemas';
import type { DocumentUploadTicketResult } from '@/lib/documents/types';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { uuidSchema } from '@/lib/validation/uuid';
import { z } from '@/lib/zod';
import { reserveSignatureUpload, readSignatureUploadTarget } from './signature-upload';

// The signature upload of an Arbeitsnachweis. It lives apart from actions.ts,
// which the work-evidence fixtures load without the document actions.

const signatureUploadTicketSchema = z.object({ artifactId: uuidSchema }).and(uploadFileSchema);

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
  const ticket = await createDocumentUploadTicket({ ...target.target, ...file });
  if (!ticket.success) return ticket;
  const reserved = await reserveSignatureUpload(auth.context, {
    artifactId,
    documentId: ticket.ticket.documentId,
  });
  return reserved.success ? ticket : reserved;
}
