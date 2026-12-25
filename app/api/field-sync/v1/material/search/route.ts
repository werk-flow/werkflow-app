import type { NextResponse } from 'next/server';
import { AuthUnavailableError } from '@/lib/auth/identity-errors';
import { withReadRequest } from '@/lib/data/read-request-cache';
import { refuseOutdatedApp } from '@/lib/field-sync/app-version';
import { resolveFieldSyncContext } from '@/lib/field-sync/caller';
import { readFieldMaterialSearch } from '@/lib/inventory/field-material-read';
import { logError } from '@/lib/logging';
import { materialSearchQuerySchema, materialSearchSchema } from '@werkflow/contracts/material';
import { FORBIDDEN, INVALID } from '@werkflow/contracts/outcomes';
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
      const query = new URL(request.url).searchParams;
      const parsed = materialSearchQuerySchema.safeParse({
        q: query.getAll('q').length === 1 ? query.get('q') : null,
        cursor: query.getAll('cursor').length > 1 ? null : (query.get('cursor') ?? undefined),
      });
      if (!parsed.success) return refuseFieldMaterialRead(400, INVALID);
      const result = await readFieldMaterialSearch(caller.context, parsed.data);
      if (result.success)
        return fieldMaterialReadResponse(request, caller.context, materialSearchSchema.parse(result.page));
    } catch (error) {
      if (!(error instanceof AuthUnavailableError))
        logError('field-sync material search: request failed', error);
    }
    return refuseFieldMaterialRead(503, { outcome: 'retry', code: 'unavailable' });
  });
}

export async function HEAD(): Promise<NextResponse> {
  return fieldMaterialHeadNotAllowed();
}
