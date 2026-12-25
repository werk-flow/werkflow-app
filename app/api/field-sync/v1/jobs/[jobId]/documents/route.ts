import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { readFieldJobDocumentDownloads } from '@/lib/documents/field-job-documents';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { fieldJobDocumentsSchema } from '@werkflow/contracts/work-pack';
import { NextResponse } from 'next/server';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function GET(
  request: Request,
  route: { params: Promise<{ jobId: string }> },
): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  return withReadRequest(request, async () => {
    try {
      const caller = await resolveFieldSyncContext(request);
      if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
      const jobId = uuidSchema.safeParse((await route.params).jobId);
      if (!jobId.success) return refuse(400, INVALID);

      const read = await readFieldJobDocumentDownloads(caller.context, jobId.data);
      if (!read.success)
        return read.error === 'forbidden' ? refuse(403, FORBIDDEN) : refuse(503, UNAVAILABLE);

      return NextResponse.json(fieldJobDocumentsSchema.parse(read.downloads), { headers: PRIVATE_HEADERS });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError))
        logError('field-sync job documents: request failed', error);
      return refuse(503, UNAVAILABLE);
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
