import { withReadRequest } from '@/lib/data/read-request-cache';
import { ownTimeRangeSchema, ownTimeSchema } from '@werkflow/contracts/own-time';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { readOwnTime } from '@/lib/time-tracking/own-time-read';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { NextResponse } from 'next/server';

// GET /api/field-sync/v1/time?from=&to=: the caller's own time entries of a
// bounded Berlin date range and their own Zeitkonto (decision record 0010).
// Admin and Büro read only their own time here too. A range that is not two
// Berlin dates in order within the contract's bound is `invalid`.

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
      const query = new URL(request.url).searchParams;
      // Each date exactly once: a repeated value is ambiguous, never its first occurrence.
      const single = (name: string) => (query.getAll(name).length === 1 ? query.get(name) : null);
      const range = ownTimeRangeSchema.safeParse({ from: single('from'), to: single('to') });
      if (!range.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
      const read = await readOwnTime(caller.context, range.data);
      if (!read.success)
        return read.error === 'invalid_range'
          ? refuse(400, { outcome: 'rejected', code: 'invalid' })
          : refuse(503, { outcome: 'retry', code: 'unavailable' });
      const time = ownTimeSchema.parse(read.time);
      const headers = { ...PRIVATE_HEADERS, ETag: `W/"${time.version}"` };
      if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
        return new NextResponse(null, { status: 304, headers });
      return NextResponse.json(time, { headers });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) logError('field-sync own time: request failed', error);
      return refuse(503, { outcome: 'retry', code: 'unavailable' });
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
