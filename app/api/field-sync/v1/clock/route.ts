import { withReadRequest } from '@/lib/data/read-request-cache';
import { ownClockSchema } from '@werkflow/contracts/own-clock';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { readOwnClock } from '@/lib/time-tracking/own-clock-read';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { NextResponse } from 'next/server';

// GET /api/field-sync/v1/clock: the caller's own clock in the chosen
// organization, as the web's clock reads it (decision record 0010). Admin and
// Büro read only their own clock here too. The answer names its organization.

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
      const read = await readOwnClock(caller.context);
      if (!read.success) return refuse(503, { outcome: 'retry', code: 'unavailable' });
      const clock = ownClockSchema.parse(read.clock);
      const headers = { ...PRIVATE_HEADERS, ETag: `W/"${clock.version}"` };
      if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
        return new NextResponse(null, { status: 304, headers });
      return NextResponse.json(clock, { headers });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) logError('field-sync own clock: request failed', error);
      return refuse(503, { outcome: 'retry', code: 'unavailable' });
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
