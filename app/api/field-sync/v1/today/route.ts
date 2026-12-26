import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { readFieldSyncToday } from '@/lib/field-sync/today';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';

// GET /api/field-sync/v1/today: the caller's own job visits on the current
// Berlin day, which a phone keeps to read without signal (decision record
// 0010, "Device data"). The answer is the snapshot of
// packages/contracts/src/today.ts with its version as the ETag; a request
// whose `If-None-Match` names the current version gets `304`. The optional
// `organizationId` query value is a hint: one that differs from the caller's
// active organization is refused, never switched to. A request that fails
// answers `{ outcome, code }` with its HTTP status.

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function GET(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  try {
    const caller = await resolveFieldSyncContext(request);
    if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
    const { context } = caller;
    const hint = new URL(request.url).searchParams.get('organizationId');
    if (hint !== null && !uuidSchema.safeParse(hint).success)
      return refuse(400, { outcome: 'rejected', code: 'invalid' });
    if (hint !== null && hint !== context.orgId)
      return refuse(403, { outcome: 'rejected', code: 'organization_mismatch' });
    const read = await readFieldSyncToday({
      userId: context.userId,
      organizationId: context.orgId,
    });
    if (!read.success) return refuse(503, { outcome: 'retry', code: 'unavailable' });
    const etag = `"${read.today.version}"`;
    const headers = { ...PRIVATE_HEADERS, ETag: etag };
    if (matchesIfNoneMatch(request.headers.get('if-none-match'), etag))
      return new NextResponse(null, { status: 304, headers });
    return NextResponse.json(read.today, { headers });
  } catch (error) {
    if (!(error instanceof AuthUnavailableError)) logError('field-sync today: request failed', error);
    return refuse(503, { outcome: 'retry', code: 'unavailable' });
  }
}
