import { readBasketXml, type BasketRefusal } from '@/lib/ids/basket-xml';
import { declaresOversizedBody, readHookBody } from '@/lib/ids/hook-body';
import { hookPage, type HookAnswer } from '@/lib/ids/hook-page';
import { hashHookToken, isHookTokenShape } from '@/lib/ids/hook-token';
import { logError } from '@/lib/logging';
import { consumeRateLimit, idsBasketReceiveCheck } from '@/lib/security/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import type { Json } from '@werkflow/database-types';

// The IDS Connect return address (werk-flow/werkflow-planning#736, design
// section 3): a wholesaler's shop posts the basket here, cross-site by design.
// The path's one-time token is the only authority. This handler reads no
// cookie, builds no session client and sets no cookie, and proxy.ts skips the
// path, so another organization's session in the same browser changes
// nothing. Organization, user, wholesaler, supplier and target come from the
// token's row inside receive_ids_basket, never from the post. Logs carry fixed
// labels and codes only: never the token, the body or any basket value.

type Content = {
  p_return_kind: string;
  p_return_flag_missing: boolean;
  p_header: Json;
  p_lines: Json;
};

/**
 * Stores the post's result under the token: its content, or a failure that still uses the token up.
 * A token whose opener lost their role or access answers like an unknown one.
 */
async function receive(
  tokenHash: string,
  content: Content | { failure: 'unlesbar' | 'zu_gross' },
): Promise<'empfangen' | 'leer' | 'abgelehnt' | 'unbekannt' | 'store_failed'> {
  const args =
    'failure' in content
      ? {
          p_token_hash: tokenHash,
          p_failure: content.failure,
          p_return_kind: null,
          p_return_flag_missing: null,
          p_header: null,
          p_lines: null,
        }
      : { p_token_hash: tokenHash, p_failure: null, ...content };
  try {
    // tenant-scope: cross-organization-by-design — the one-time token's row names organization, user and target; a shop's post names no organization
    const { data, error } = await createSupabaseAdminClient().rpc(
      'receive_ids_basket',
      rpcArgs('receive_ids_basket', args),
    );
    if (error) {
      logError('idsHook: store failed', error);
      return 'store_failed';
    }
    const result = typeof data === 'object' && data !== null && !Array.isArray(data) ? data : {};
    if (result.outcome === 'empfangen' || result.outcome === 'unbekannt') return result.outcome;
    if (result.outcome === 'fehlgeschlagen') {
      if (result.failure === 'leer') return 'leer';
      if (result.failure === 'kein_zugriff') return 'unbekannt';
      if (result.failure === 'unlesbar' || result.failure === 'zu_gross') return 'abgelehnt';
    }
    logError('idsHook: unexpected store result', 'invalid_result');
    return 'store_failed';
  } catch (error) {
    logError('idsHook: store threw', error);
    return 'store_failed';
  }
}

/** A refused post uses the token up; an unknown, used or expired token still gets the one answer for all three. */
async function refuse(tokenHash: string, failure: 'unlesbar' | 'zu_gross'): Promise<Response> {
  const stored = await receive(tokenHash, { failure });
  if (stored === 'abgelehnt') return hookPage(failure === 'zu_gross' ? 'too_large' : 'unreadable');
  return hookPage(stored === 'unbekannt' ? 'gone' : 'unconfirmed');
}

const XML_FAILURE: Record<BasketRefusal, 'unlesbar' | 'zu_gross'> = {
  dtd: 'unlesbar',
  malformed: 'unlesbar',
  not_a_basket: 'unlesbar',
  too_deep: 'unlesbar',
  invalid_line: 'unlesbar',
  too_many_lines: 'zu_gross',
};

export async function GET(): Promise<Response> {
  return hookPage('method_not_allowed');
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await params;
  if (!isHookTokenShape(token)) return hookPage('gone');

  const verdict = await consumeRateLimit(idsBasketReceiveCheck(request.headers));
  if (verdict !== 'allowed') return hookPage(verdict === 'limited' ? 'limited' : 'unavailable');

  const tokenHash = hashHookToken(token);
  if (declaresOversizedBody(request.headers)) {
    logError('idsHook: body too large', 'declared');
    return refuse(tokenHash, 'zu_gross');
  }
  const body = await readHookBody(request);
  if (!body.ok) {
    logError(
      body.reason === 'too_large' ? 'idsHook: body too large' : 'idsHook: body unreadable',
      body.reason,
    );
    return refuse(tokenHash, body.reason === 'too_large' ? 'zu_gross' : 'unlesbar');
  }
  const read = readBasketXml(body.xml);
  if (!read.ok) {
    logError('idsHook: xml refused', read.refusal);
    return refuse(tokenHash, XML_FAILURE[read.refusal]);
  }

  const { basket } = read;
  const stored = await receive(tokenHash, {
    p_return_kind: basket.returnKind,
    p_return_flag_missing: basket.returnFlagMissing,
    p_header: basket.header,
    p_lines: basket.lines,
  });
  const answers: Record<typeof stored, HookAnswer> = {
    empfangen: 'received',
    leer: 'empty',
    unbekannt: 'gone',
    // A post with content is never refused by the database; it answers like a failed store.
    abgelehnt: 'unconfirmed',
    store_failed: 'unconfirmed',
  };
  return hookPage(answers[stored]);
}
