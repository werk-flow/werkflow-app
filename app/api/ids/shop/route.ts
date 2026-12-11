import { readCappedBody } from '@/lib/ids/hook-body';
import { hashHookToken, newHookToken } from '@/lib/ids/hook-token';
import { launchPage, shopRefusalPage, type ShopRefusal } from '@/lib/ids/launch-page';
import { hookUrl, launchFields, shopAddress, shopOpeningSchema, type ShopOpening } from '@/lib/ids/open-shop';
import { getSiteUrl } from '@/lib/env/server';
import { logError } from '@/lib/logging';
import { resolveActionContext, type ActionContext } from '@/lib/org/action-context';
import { verifySameOriginFormPost } from '@/lib/security/same-origin';
import { consumeRateLimit, idsShopOpenCheck } from '@/lib/security/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { openWholesalerLogin } from '@/lib/wholesaler-access/connection-open';

// „Im Shop bestellen“ (werk-flow/werkflow-planning#904, design section 2 on
// #736): a WerkFlow page's form posts here in a new window, and the answer is
// a page that posts the login to the wholesaler's shop. The steps run in this
// order, and each refusal is a fixed page: a same-origin form post only; the
// session's caller as Admin or Büro of the active organization, and parsed
// fields; a per-person limit; the decrypted login, which lives only in this
// request and the page; the opening's row with its one-time return address,
// in one database call that checks role, access, connection, supplier and
// target again; the page. Logs carry fixed labels: never the login, the token
// or the return address.

/** Above this the post is not „Im Shop bestellen“'s three short fields. */
const BODY_LIMIT = 4096;

const OPEN_REFUSALS: Readonly<Record<string, ShopRefusal>> = {
  not_authorized: 'not_authorized',
  not_connected: 'not_connected',
  supplier_changed: 'not_connected',
  job_not_found: 'target_not_found',
  project_not_found: 'target_not_found',
  location_not_found: 'target_not_found',
  work_cancelled: 'work_cancelled',
};

async function readOpening(request: Request): Promise<ShopOpening | null> {
  const declared = request.headers.get('content-length');
  if (declared !== null && !(Number(declared) <= BODY_LIMIT)) return null;
  // The declared length may be absent: the read itself stops past the limit.
  const bytes = await readCappedBody(request.body, BODY_LIMIT);
  if (typeof bytes === 'string') return null;
  try {
    const form = await new Response(bytes, {
      headers: { 'content-type': request.headers.get('content-type') ?? '' },
    }).formData();
    const parsed = shopOpeningSchema.safeParse({
      wholesalerKey: form.get('wholesalerKey'),
      targetKind: form.get('targetKind'),
      targetId: form.get('targetId'),
    });
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** The opening's row; null when it is stored, else the refusal. */
async function openBasket(
  context: ActionContext,
  opening: ShopOpening,
  supplierId: string,
  tokenHash: string,
): Promise<ShopRefusal | null> {
  const { error } = await createSupabaseAdminClient().rpc(
    'open_ids_basket',
    rpcArgs('open_ids_basket', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_wholesaler_key: opening.wholesalerKey,
      p_supplier_id: supplierId,
      p_job_id: opening.targetKind === 'job' ? opening.targetId : null,
      p_project_id: opening.targetKind === 'project' ? opening.targetId : null,
      p_location_id: opening.targetKind === 'location' ? opening.targetId : null,
      p_token_hash: tokenHash,
    }),
  );
  if (!error) return null;
  const refusal = OPEN_REFUSALS[error.message];
  if (refusal) return refusal;
  logError('idsShop: opening not stored', error);
  return 'unavailable';
}

async function open(request: Request): Promise<Response> {
  if (!verifySameOriginFormPost(request).allowed) return shopRefusalPage('cross_site');
  const auth = await resolveActionContext();
  if (!auth.success) {
    return shopRefusalPage(auth.error === 'not_authenticated' ? 'not_authenticated' : 'not_authorized');
  }
  const { context } = auth;
  if (!context.isManagerOrAbove) return shopRefusalPage('not_authorized');
  const opening = await readOpening(request);
  if (!opening) return shopRefusalPage('invalid_input');

  const verdict = await consumeRateLimit(idsShopOpenCheck(context.userId));
  if (verdict !== 'allowed') return shopRefusalPage(verdict === 'limited' ? 'limited' : 'unavailable');

  const token = newHookToken();
  const returnAddress = hookUrl(getSiteUrl(), token);
  if (!returnAddress) {
    logError('idsShop: no usable site address', 'hook_url');
    return shopRefusalPage('unavailable');
  }
  const opened = await openWholesalerLogin(context, opening.wholesalerKey, 'shop');
  if (!opened.success) {
    if (opened.error === 'not_authorized' || opened.error === 'not_connected') {
      return shopRefusalPage(opened.error);
    }
    logError('idsShop: login not opened', opened.error);
    return shopRefusalPage('unavailable');
  }
  const { login } = opened;
  const fields = launchFields(login, returnAddress);
  if (!fields.ok) return shopRefusalPage(fields.reason);

  const refused = await openBasket(context, opening, login.supplierId, hashHookToken(token));
  if (refused) return shopRefusalPage(refused);
  return launchPage({
    shopUrl: shopAddress(login.wholesaler),
    shopName: login.wholesaler.name,
    fields: fields.fields,
  });
}

// Every other method gets the fixed refusal under the page's own headers, not
// Next's bare automatic answer, which would carry none (next.config.ts excludes
// this path from the app headers).
export async function GET(): Promise<Response> {
  return shopRefusalPage('method_not_allowed');
}

export async function OPTIONS(): Promise<Response> {
  return shopRefusalPage('method_not_allowed');
}

export async function POST(request: Request): Promise<Response> {
  try {
    return await open(request);
  } catch (error) {
    logError('idsShop: open failed', error);
    return shopRefusalPage('unavailable');
  }
}
