import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { reserveJobPhotoUpload, type JobPhotoTicketError } from '@/lib/documents/job-photo-upload';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { jobPhotoUploadTicketRequestSchema, jobPhotoUploadTicketSchema } from '@werkflow/contracts/uploads';

// POST /api/field-sync/v1/uploads: a signed upload URL for a photo of a job the
// caller may document (decision record 0010, the photo upload amendment). The
// body names the device-made document id, the job, the content type and the
// size. A second ticket for the same id renews the URL for the same key. A
// refusal answers `{ outcome, code }` with its HTTP status.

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

export async function POST(request: Request): Promise<NextResponse> {
  try {
    const caller = await resolveFieldSyncContext(request);
    if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
    const body: unknown = await request.json().catch(() => null);
    const parsed = jobPhotoUploadTicketRequestSchema.safeParse(body);
    if (!parsed.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
    const result = await reserveJobPhotoUpload(caller.context, parsed.data);
    if (!result.success) {
      const refusal = REFUSALS[result.error];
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
