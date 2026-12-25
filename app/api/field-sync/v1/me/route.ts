import { createHash } from 'node:crypto';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { readFieldSyncMe } from '@/lib/field-sync/me';
import { logError } from '@/lib/logging';
import { fieldSyncMeSchema } from '@werkflow/contracts/me';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { NextResponse } from 'next/server';

// GET /api/field-sync/v1/me: the caller, the selected organization and their
// current memberships (decision record 0010). The phone's access check and its
// choice of an organization both ask here.

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };
function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function GET(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  return withReadRequest(request, async () => {
    try {
      const caller = await resolveFieldSyncContext(request);
      if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
      const me = fieldSyncMeSchema.parse(await readFieldSyncMe(caller.context));
      const version = createHash('sha256').update(JSON.stringify(me)).digest('base64url');
      const headers = { ...PRIVATE_HEADERS, ETag: `W/"${version}"` };
      if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
        return new NextResponse(null, { status: 304, headers });
      return NextResponse.json(me, { headers });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) logError('field-sync me: request failed', error);
      return refuse(503, { outcome: 'retry', code: 'unavailable' });
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
