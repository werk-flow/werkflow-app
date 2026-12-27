import { NextResponse } from 'next/server';

import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { discardPhoneSignature } from '@/lib/work-artifacts/signature-upload';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { discardSignatureRequestSchema } from '@werkflow/contracts/uploads';

function answer(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export async function POST(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  try {
    const caller = await resolveFieldSyncContext(request);
    if (!caller.success) return answer(caller.extra.status, caller.extra.verdict);
    const body: unknown = await request.json().catch(() => null);
    const parsed = discardSignatureRequestSchema.safeParse(body);
    if (!parsed.success) return answer(400, INVALID);
    const result = await discardPhoneSignature(caller.context, parsed.data.documentId);
    if (result.success)
      return answer(
        200,
        result.replayed
          ? { outcome: 'replayed', code: 'replayed' }
          : { outcome: 'accepted', code: 'accepted' },
      );
    if (result.error === 'not_authorized') return answer(403, FORBIDDEN);
    if (result.error === 'document_retained')
      return answer(409, { outcome: 'conflict', code: 'office_changed' });
    if (result.error === 'work_artifact_signature_in_use')
      return answer(409, { outcome: 'conflict', code: 'version_conflict' });
    return answer(503, UNAVAILABLE);
  } catch (error) {
    if (!(error instanceof AuthUnavailableError))
      logError('field-sync signature discard: request failed', error);
    return answer(503, UNAVAILABLE);
  }
}
