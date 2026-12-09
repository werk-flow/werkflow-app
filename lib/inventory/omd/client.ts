import 'server-only';
import type { ActionFailure, ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { isJsonRecord } from '@/lib/supabase/json';
import { parseOmdProduct, type OmdFailureCode } from './product';
import { stageOmdProduct } from './staged-line';

/** Filled by the server's known-wholesaler list, never by an action input or an Admin URL. */
export type OmdWholesaler = {
  key: string;
  omd: {
    tokenUrl: string;
    productUrl: string;
    release: string;
    packageEncoding: 'joined' | 'repeated';
    loginVariant: 'user_name' | 'customer_number' | 'both';
    scope: string;
  } | null;
};

/** Decrypted only by the authorized caller; the client retains and logs none of it. */
export type OmdLogin = {
  userName: string;
  password: string;
  customerNumber?: string | null;
  clientId: string;
  clientSecret?: string | null;
};

const STATUS_ERRORS: Readonly<Record<number, OmdFailureCode>> = {
  401: 'access_denied',
  403: 'access_denied',
  404: 'not_found',
  429: 'throttled',
  503: 'throttled',
  950: 'alternative_product',
  951: 'successor_product',
  952: 'ambiguous_product',
  960: 'inactive_product',
};

function safeEndpoint(value: string): URL | null {
  try {
    const url = new URL(value);
    const testLoopback =
      process.env.NODE_ENV === 'test' && url.protocol === 'http:' && url.hostname === '127.0.0.1';
    if (
      (url.protocol !== 'https:' && !testLoopback) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

function tokenForm(login: OmdLogin, omd: NonNullable<OmdWholesaler['omd']>): URLSearchParams | null {
  if (
    (omd.loginVariant !== 'customer_number' && !login.userName) ||
    !login.password ||
    !login.clientId ||
    (omd.loginVariant !== 'user_name' && !login.customerNumber)
  )
    return null;
  const userName =
    omd.loginVariant === 'customer_number'
      ? (login.customerNumber ?? '')
      : omd.loginVariant === 'both'
        ? `${login.userName}\t${login.customerNumber}`
        : login.userName;
  const form = new URLSearchParams({
    grant_type: 'password',
    username: userName,
    password: login.password,
    client_id: login.clientId,
    scope: omd.scope,
  });
  if (login.clientSecret) form.set('client_secret', login.clientSecret);
  return form;
}

/** Bound decoded bytes, including chunked and compressed responses, before parsing JSON. */
async function readOmdBody(response: Response): Promise<ActionResult<{ text: string }, OmdFailureCode>> {
  if (!response.body) return { success: true, text: '' };
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 1024 * 1024) {
        await reader.cancel();
        return { success: false, error: 'response_too_large' };
      }
      text += decoder.decode(part.value, { stream: true });
    }
    return { success: true, text: text + decoder.decode() };
  } finally {
    reader.releaseLock();
  }
}

/** Includes the body read in the deadline. Fetch never follows a redirect with credentials. */
async function requestOmd(
  url: URL,
  init: RequestInit,
  deadlineMs: number,
  transport: typeof fetch,
): Promise<
  ActionResult<
    {
      text: string;
    },
    OmdFailureCode
  > & { httpStatus?: number }
> {
  const signal = AbortSignal.timeout(deadlineMs);
  try {
    const response = await transport(url, { ...init, signal, redirect: 'manual', cache: 'no-store' });
    if (response.status !== 200) {
      await response.body?.cancel();
      return {
        success: false,
        error:
          STATUS_ERRORS[response.status] ??
          (response.status >= 300 && response.status < 400 ? 'redirect_refused' : 'provider_error'),
        httpStatus: response.status,
      };
    }
    const body = await readOmdBody(response);
    if (!body.success) return { ...body, httpStatus: 200 };
    return body.text.trim() ? body : { success: false, error: 'empty_response', httpStatus: 200 };
  } catch {
    return { success: false, error: signal.aborted ? 'timeout' : 'network_error' };
  }
}

function readJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function obtainOmdToken(
  url: URL,
  form: URLSearchParams,
  deadlineMs: number,
  transport: typeof fetch,
): Promise<ActionResult<{ token: string }, OmdFailureCode> & { httpStatus?: number }> {
  const tokenReply = await requestOmd(url, { method: 'POST', body: form }, deadlineMs, transport);
  if (!tokenReply.success) return tokenReply;
  const token = readJson(tokenReply.text);
  if (
    !isJsonRecord(token) ||
    typeof token.access_token !== 'string' ||
    !/^[\x21-\x7e]+$/.test(token.access_token) ||
    token.access_token.length > 16384 ||
    typeof token.token_type !== 'string' ||
    token.token_type.toLowerCase() !== 'bearer'
  )
    return { success: false, error: 'invalid_token', httpStatus: 200 };
  return { success: true, token: token.access_token };
}

/**
 * One login and one article read, no retry, token cache or persistent state.
 * C21c must authorize organization, supplier and manager role before reading the
 * login and passing its server-owned known-wholesaler list to this helper.
 * The caller supplies its transport explicitly; no mutable global is read here.
 */
export async function fetchOmdArticle(input: {
  wholesalerKey: string;
  knownWholesalers: readonly OmdWholesaler[];
  login: OmdLogin;
  articleNumber: string;
  transport: typeof fetch;
  deadlineMs?: number;
}): Promise<ReturnType<typeof stageOmdProduct>> {
  const wholesaler = input.knownWholesalers.find((entry) => entry.key === input.wholesalerKey);
  const omd = wholesaler?.omd;
  if (!omd) return { success: false, error: 'connection_unavailable' };
  const fail = (
    failure: ActionFailure<OmdFailureCode> & { httpStatus?: number },
  ): ActionFailure<OmdFailureCode> => {
    // Wholesaler keys come only from the server list; no caller or provider text in the label.
    logError('omd: request failed', {
      code: failure.error,
      name: wholesaler.key,
      ...(failure.httpStatus !== undefined ? { status: failure.httpStatus } : {}),
    });
    return { success: false, error: failure.error };
  };
  if (omd.release !== '1.1.0' || omd.packageEncoding !== 'joined')
    return fail({ success: false, error: 'unsupported_version' });
  const tokenUrl = safeEndpoint(omd.tokenUrl);
  const productUrl = safeEndpoint(omd.productUrl);
  if (!tokenUrl || !productUrl) return fail({ success: false, error: 'unsafe_endpoint' });
  const deadlineMs = input.deadlineMs ?? 8000;
  const form = tokenForm(input.login, omd);
  if (
    !form ||
    !input.articleNumber.trim() ||
    input.articleNumber.length > 200 ||
    !Number.isInteger(deadlineMs) ||
    deadlineMs <= 0 ||
    deadlineMs > 8000
  )
    return fail({ success: false, error: 'invalid_input' });
  const tokenReply = await obtainOmdToken(tokenUrl, form, deadlineMs, input.transport);
  if (!tokenReply.success) return fail(tokenReply);
  productUrl.pathname = `${productUrl.pathname.replace(/\/$/, '')}/bySupplierPID`;
  productUrl.searchParams.set('supplierPid', input.articleNumber);
  productUrl.searchParams.set('datapackage', 'basic|prices|descriptions');
  // C21c must keep customer numbers in request URLs out of traces before wiring
  // this caller if tracing is enabled. Today instrumentation.ts sets only TZ.
  if (input.login.customerNumber) productUrl.searchParams.set('customerId', input.login.customerNumber);
  const reply = await requestOmd(
    productUrl,
    { headers: { Authorization: `Bearer ${tokenReply.token}`, Accept: 'application/json' } },
    deadlineMs,
    input.transport,
  );
  if (!reply.success) return fail(reply);
  const parsed = parseOmdProduct(readJson(reply.text));
  if (!parsed.success) return fail({ ...parsed, httpStatus: 200 });
  if (parsed.product.supplierPid !== input.articleNumber)
    return fail({ success: false, error: 'article_mismatch', httpStatus: 200 });
  const staged = stageOmdProduct(parsed.product);
  return staged.success ? staged : fail({ ...staged, httpStatus: 200 });
}
