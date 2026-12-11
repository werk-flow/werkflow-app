import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { matchesIfNoneMatch } from '@/lib/field-sync/if-none-match';
import type { ActionContext } from '@/lib/org/action-context';
import type { MaterialRecent, MaterialSearch } from '@werkflow/contracts/material';
import type { FieldSyncVerdict } from '@werkflow/contracts/outcomes';

const MATERIAL_PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store' };

export function refuseFieldMaterialRead(status: number, verdict: FieldSyncVerdict): NextResponse {
  return NextResponse.json(verdict, { status, headers: MATERIAL_PRIVATE_HEADERS });
}

export function fieldMaterialHeadNotAllowed(): NextResponse {
  return new NextResponse(null, { status: 405, headers: { ...MATERIAL_PRIVATE_HEADERS, Allow: 'GET' } });
}

export function fieldMaterialReadResponse(
  request: Request,
  context: ActionContext,
  data: MaterialRecent | MaterialSearch,
): NextResponse {
  const version = createHash('sha256')
    .update(JSON.stringify([context.orgId, context.userId, context.role, data]))
    .digest('base64url');
  const headers = { ...MATERIAL_PRIVATE_HEADERS, ETag: `W/"${version}"` };
  if (matchesIfNoneMatch(request.headers.get('if-none-match'), headers.ETag))
    return new NextResponse(null, { status: 304, headers });
  return NextResponse.json(data, { headers });
}
