import { createHash } from 'node:crypto';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { readFieldArtifact } from '@/lib/work-artifacts/field-artifact-read';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { logError } from '@/lib/logging';
import { uuidSchema } from '@/lib/validation/uuid';
import { FORBIDDEN, INVALID, UNAVAILABLE, type FieldSyncVerdict } from '@werkflow/contracts/outcomes';
import { fieldArtifactSchema } from '@werkflow/contracts/field-artifact';
import { NextResponse } from 'next/server';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

function refuse(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: PRIVATE_HEADERS });
}

export async function GET(
  request: Request,
  route: { params: Promise<{ jobId: string; artifactId: string }> },
): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  return withReadRequest(request, async () => {
    try {
      const caller = await resolveFieldSyncContext(request);
      if (!caller.success) return refuse(caller.extra.status, caller.extra.verdict);
      const organization = request.headers.get('x-werkflow-organization');
      if (organization !== null && organization.toLowerCase() !== caller.context.orgId)
        return refuse(403, FORBIDDEN);
      const params = await route.params;
      const jobId = uuidSchema.safeParse(params.jobId);
      const artifactId = uuidSchema.safeParse(params.artifactId);
      if (!jobId.success || !artifactId.success) return refuse(400, INVALID);

      const read = await readFieldArtifact(
        caller.context,
        jobId.data.toLowerCase(),
        artifactId.data.toLowerCase(),
      );
      if (!read.success) {
        if (read.error === 'office_changed')
          return refuse(409, { outcome: 'conflict', code: 'office_changed' });
        return read.error === 'forbidden' ? refuse(403, FORBIDDEN) : refuse(503, UNAVAILABLE);
      }

      const artifact = fieldArtifactSchema.parse(read.artifact);
      const version = createHash('sha256').update(JSON.stringify(artifact)).digest('base64url');
      const headers = { ...PRIVATE_HEADERS, ETag: `W/"${version}"` };
      if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
        return new NextResponse(null, { status: 304, headers });
      return NextResponse.json(artifact, { headers });
    } catch (error) {
      if (!(error instanceof AuthUnavailableError)) logError('field-sync artifact: request failed', error);
      return refuse(503, UNAVAILABLE);
    }
  });
}

export async function HEAD(): Promise<NextResponse> {
  return new NextResponse(null, { status: 405, headers: { ...PRIVATE_HEADERS, Allow: 'GET' } });
}
