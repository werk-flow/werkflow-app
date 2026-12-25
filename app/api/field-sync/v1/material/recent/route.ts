import type { NextResponse } from 'next/server';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { readFieldMaterialRecent } from '@/lib/inventory/field-material-recent-read';
import { logError } from '@/lib/logging';
import { FORBIDDEN } from '@werkflow/contracts/outcomes';
import { materialRecentSchema } from '@werkflow/contracts/material';
import {
  fieldMaterialHeadNotAllowed,
  fieldMaterialReadResponse,
  refuseFieldMaterialRead,
} from '../read-response';

export async function GET(request: Request): Promise<NextResponse> {
  const outdated = refuseOutdatedApp(request);
  if (outdated) return outdated;
  return withReadRequest(request, async () => {
    try {
      const caller = await resolveFieldSyncContext(request);
      if (!caller.success) return refuseFieldMaterialRead(caller.extra.status, caller.extra.verdict);
      const organization = request.headers.get('x-werkflow-organization');
      if (organization !== null && organization.toLowerCase() !== caller.context.orgId)
        return refuseFieldMaterialRead(403, FORBIDDEN);
      const result = await readFieldMaterialRecent(caller.context);
      if (result.success)
        return fieldMaterialReadResponse(request, caller.context, materialRecentSchema.parse(result.recent));
    } catch (error) {
      if (!(error instanceof AuthUnavailableError))
        logError('field-sync recent material: request failed', error);
    }
    return refuseFieldMaterialRead(503, { outcome: 'retry', code: 'unavailable' });
  });
}

export async function HEAD(): Promise<NextResponse> {
  return fieldMaterialHeadNotAllowed();
}
