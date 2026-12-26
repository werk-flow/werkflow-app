import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { reserveJobPhotoUpload, type JobPhotoTicketError } from '@/lib/documents/job-photo-upload';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import {
  createPhoneSignatureUploadTicket,
  type PhoneSignatureTicketError,
} from '@/lib/work-artifacts/signature-upload';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { jobPhotoUploadTicketRequestSchema, jobPhotoUploadTicketSchema } from '@werkflow/contracts/uploads';

// POST /api/field-sync/v1/uploads: a signed upload URL for a photo of a job the
// caller may document (decision record 0010, the photo upload amendment). The
// body names the device-made document id, the job, the content type and the
// size. A second ticket for the same id renews the URL for the same key. A
// body with `signature` asks for a customer's signature on that job's
// Arbeitsnachweis: the id is reserved for the revision first, and a revision
// the caller may not record a decision on gets no ticket. A refusal answers
// `{ outcome, code }` with its HTTP status.

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

const REFUSALS: Record<JobPhotoTicketError, { status: number; verdict: FieldSyncVerdict }> = {
  not_authorized: { status: 403, verdict: { outcome: 'rejected', code: 'forbidden' } },
  job_not_found: { status: 404, verdict: { outcome: 'rejected', code: 'not_found' } },
  // The id names a registered document of the caller: it takes no new bytes.
  already_registered: { status: 409, verdict: { outcome: 'rejected', code: 'idempotency_conflict' } },
  invalid_file: { status: 400, verdict: { outcome: 'rejected', code: 'invalid' } },
  load_failed: { status: 503, verdict: { outcome: 'retry', code: 'unavailable' } },
  ticket_failed: { status: 503, verdict: { outcome: 'retry', code: 'unavailable' } },
};

const OFFICE_CHANGED = { status: 409, verdict: { outcome: 'conflict', code: 'office_changed' } } as const;

const SIGNATURE_REFUSALS: Record<PhoneSignatureTicketError, { status: number; verdict: FieldSyncVerdict }> = {
  ...REFUSALS,
  // Another organization's or job's Arbeitsnachweis, a revision of another one, or work the caller is not on.
  work_artifact_not_found: { status: 404, verdict: { outcome: 'rejected', code: 'not_found' } },
  work_artifact_not_authorized: REFUSALS.not_authorized,
  work_artifact_customer_action_requires_customer_visibility: REFUSALS.not_authorized,
  work_artifact_is_voided: OFFICE_CHANGED,
  work_artifact_action_requires_current_revision: OFFICE_CHANGED,
  work_artifact_customer_decision_recorded: {
    status: 409,
    verdict: { outcome: 'conflict', code: 'version_conflict' },
  },
  // The id names a document, or another person's, artifact's or revision's reservation.
  work_artifact_signature_upload_taken: REFUSALS.already_registered,
  work_artifact_action_failed: REFUSALS.ticket_failed,
};

export async function POST(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  try {
    const caller = await resolveFieldSyncContext(request);
    if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
    const body: unknown = await request.json().catch(() => null);
    const parsed = jobPhotoUploadTicketRequestSchema.safeParse(body);
    if (!parsed.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
    const { signature, ...photo } = parsed.data;
    const result = signature
      ? await createPhoneSignatureUploadTicket(caller.context, { ...photo, signature })
      : await reserveJobPhotoUpload(caller.context, photo);
    if (!result.success) {
      const refusal = SIGNATURE_REFUSALS[result.error];
      return refuse(refusal.status, refusal.verdict);
    }
    const ticket = jobPhotoUploadTicketSchema.parse({
      ...result.ticket,
      contentType: parsed.data.contentType,
    });
    return NextResponse.json(ticket, { headers: PRIVATE_HEADERS });
  } catch (error) {
    if (!(error instanceof AuthUnavailableError)) logError('field-sync upload ticket: request failed', error);
    return refuse(503, { outcome: 'retry', code: 'unavailable' });
  }
}
