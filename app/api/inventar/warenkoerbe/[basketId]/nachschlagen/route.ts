import { lookUpBasketArticles } from '@/lib/inventory/omd-basket-lookup';
import { omdBasketLookupInputSchema } from '@/lib/inventory/omd-schemas';
import { logError } from '@/lib/logging';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { verifySameOriginJsonRequest } from '@/lib/security/same-origin';
import { uuidSchema } from '@/lib/validation/uuid';

// „Beim Großhandel nachschlagen“ (werk-flow/werkflow-planning#961) as a route
// handler, not a Server Action: a browser runs its Server Actions one after
// another, so a slow wholesaler would hold up „Bestellung übernehmen“.

const privateHeaders = { 'Cache-Control': 'private, no-store' };

const STATUS: Readonly<Record<string, number>> = {
  invalid_input: 400,
  not_authenticated: 401,
  basket_not_found: 404,
  basket_closed: 409,
  nothing_to_look_up: 409,
  load_failed: 503,
  save_failed: 503,
  unavailable: 503,
};
const AUTH_REFUSALS = new Set(['no_active_org', 'not_a_member', 'not_authorized', 'forbidden_origin']);

function refuse(error: string): Response {
  const status = STATUS[error] ?? (AUTH_REFUSALS.has(error) ? 403 : 422);
  return Response.json({ error }, { status, headers: privateHeaders });
}

/** Asks the basket's wholesaler for the next part of its unknown lines; the body names only where the part starts. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ basketId: string }> },
): Promise<Response> {
  if (!verifySameOriginJsonRequest(request).allowed) return refuse('forbidden_origin');
  const basketId = uuidSchema.safeParse((await params).basketId);
  const body: unknown = await request.json().catch(() => null);
  const parsed = omdBasketLookupInputSchema.safeParse(body);
  if (!basketId.success || !parsed.success) return refuse('invalid_input');

  try {
    const auth = await resolveManagerContext();
    if (!auth.success) return refuse(auth.error);
    const looked = await lookUpBasketArticles(auth.context, basketId.data, parsed.data.after);
    if (!looked.success) return refuse(looked.error);
    return Response.json({ lookup: looked.lookup }, { headers: privateHeaders });
  } catch (error) {
    logError('basketLookupRoute: lookup failed', error);
    return refuse('unavailable');
  }
}
