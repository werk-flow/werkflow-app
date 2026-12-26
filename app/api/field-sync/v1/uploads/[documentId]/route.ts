import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { readJobPhotoUploadState } from '@/lib/documents/job-photo-upload';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { uploadStateSchema } from '@werkflow/contracts/uploads';

// GET /api/field-sync/v1/uploads/{documentId}: where the caller's photo upload
// of a device-made document id stands, `none`, `reserved`, `uploaded` or
// `registered` (decision record 0010, the photo upload amendment). Another
// person's id answers `forbidden`.

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function GET(
  request: Request,
  route: { params: Promise<{ documentId: string }> },
): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  return withReadRequest(request, async () => {
    try {
      const caller = await resolveFieldSyncContext(request);
      if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
      const parsed = uuidSchema.safeParse((await route.params).documentId);
      if (!parsed.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
      const documentId = parsed.data.toLowerCase();
      const read = await readJobPhotoUploadState(caller.context, documentId);
      if (!read.success)
        return read.error === 'not_authorized'
          ? refuse(403, { outcome: 'rejected', code: 'forbidden' })
          : refuse(503, { outcome: 'retry', code: 'unavailable' });
      return NextResponse.json(uploadStateSchema.parse({ documentId, state: read.state }), {
        headers: PRIVATE_HEADERS,
      });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError))
        logError('field-sync upload state: request failed', error);
      return refuse(503, { outcome: 'retry', code: 'unavailable' });
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
