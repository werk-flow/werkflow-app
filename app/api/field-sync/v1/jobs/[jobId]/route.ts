import { withReadRequest } from '@/lib/data/read-request-cache';
import { fieldWorkPackSchema } from '@werkflow/contracts/work-pack';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { readFieldWorkPack } from '@/lib/jobs/field-work-pack-read';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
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
      const parsed = uuidSchema.safeParse((await route.params).jobId);
      if (!parsed.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
      const read = await readFieldWorkPack(caller.context, parsed.data);
      if (!read.success)
        return read.error === 'forbidden'
          ? refuse(403, { outcome: 'rejected', code: 'forbidden' })
          : refuse(503, { outcome: 'retry', code: 'unavailable' });
      const pack = fieldWorkPackSchema.parse(read.pack);
      const headers = { ...PRIVATE_HEADERS, ETag: `W/"${pack.version}"` };
      if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
        return new NextResponse(null, { status: 304, headers });
      return NextResponse.json(pack, { headers });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) logError('field-sync work pack: request failed', error);
      return refuse(503, { outcome: 'retry', code: 'unavailable' });
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
