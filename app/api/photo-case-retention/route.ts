import { connection } from 'next/server';

import { logError } from '@/lib/logging';
import { runPhotoCaseRetention } from '@/lib/photo-cases/retention';
import { cronRequestAccess } from '@/lib/security/shared-secret';

// Vercel Cron calls this daily on production (vercel.json), before the storage purge. It deletes what customers sent
// through photo links once its period has passed (lib/photo-cases/retention.ts). A failed deletion, a failed list or a
// missing CRON_SECRET answers a server error, so the production watcher reports the route. The body holds counts only.
// connection() declares the handler dynamic under cacheComponents.
const NO_STORE = { 'Cache-Control': 'no-store' };

export async function GET(request: Request): Promise<Response> {
  await connection();
  const access = cronRequestAccess(request.headers);
  if (access === 'unconfigured') {
    logError('photo case retention: CRON_SECRET is not configured');
    return new Response(null, { status: 503, headers: NO_STORE });
  }
  if (access === 'refused') return new Response(null, { status: 404, headers: NO_STORE });
  const result = await runPhotoCaseRetention();
  return Response.json(result, { status: result.ok ? 200 : 500, headers: NO_STORE });
}
