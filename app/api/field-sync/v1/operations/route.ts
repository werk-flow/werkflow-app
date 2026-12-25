import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { fieldSyncBatchSchema } from '@werkflow/contracts/operations';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { runFieldSyncOperations } from '@/lib/field-sync/operations';
import { logError } from '@/lib/logging';

// POST /api/field-sync/v1/operations: a batch of operations a phone recorded,
// possibly without signal (decision record 0010). The body is
// `{ operations: [envelope, ...] }`; the answer is `{ results: [...] }`, one
// `{ operationId, outcome, code }` per operation in the sent order. A request
// that fails as a whole answers `{ outcome, code }` with its HTTP status.

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function POST(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  try {
    const caller = await resolveFieldSyncContext(request);
    if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
    const body: unknown = await request.json().catch(() => null);
    const batch = fieldSyncBatchSchema.safeParse(body);
    if (!batch.success) return refuse(400, { outcome: 'rejected', code: 'invalid' });
    const results = await runFieldSyncOperations(caller.context, batch.data.operations);
    return NextResponse.json({ results }, { headers: PRIVATE_HEADERS });
  } catch (error) {
    if (!(error instanceof AuthUnavailableError)) logError('field-sync operations: request failed', error);
    return refuse(503, { outcome: 'retry', code: 'unavailable' });
  }
}
