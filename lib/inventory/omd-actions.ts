'use server';

import { createHash, randomBytes } from 'node:crypto';

import type { ActionResult } from '@/lib/action-result';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { logError } from '@/lib/logging';
import { readIdsBasketLookup } from '@/lib/ids/basket-reads';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import type { KnownWholesaler } from '@/lib/wholesaler-access/known-wholesalers';
import { openWholesalerLogin } from '@/lib/wholesaler-access/connection-open';
import { z } from '@/lib/zod';
import { fetchOmdArticle, type OmdLogin, type OmdWholesaler } from './omd/client';
import { fetchInGroups } from './omd/part-stop';
import {
  OMD_FAILURE_REASONS,
  OMD_REFRESH_PART_ARTICLES,
  omdArticleInputSchema,
  omdRefreshInputSchema,
  omdRefreshPartInputSchema,
  type OmdArticleInput,
  type OmdBasketLookup,
  type OmdPartOutcome,
  type OmdRefreshInput,
  type OmdRefreshPartInput,
} from './omd-schemas';
import type { StagedImportLine } from './wholesaler-import-schemas';

// The OMD price fetch's Server Actions (werk-flow/werkflow-planning#770), and
// a received basket's lookup of its unknown lines (#961).
// Only Admin and Büro fetch, under the organization's stored login
// (lib/wholesaler-access/connection-open.ts), from the server's known
// wholesaler addresses only. Each answer becomes a line of a draft
// wholesaler batch with source 'omd'; the browser then runs the existing
// preview and confirm (lib/inventory/wholesaler-import-actions.ts), which
// write the catalog row and the dated price in one database call. A refused
// answer stages no article line, so it changes no catalog row and no price.
// Nothing is scheduled, and nothing retries by itself.
//
// Tracing: an OMD request URL carries the customer number and the article
// number. No instrumentation in use records an outbound URL;
// lib/inventory/omd/transport-tracing.test.ts fails when one is added.

const refusal = writeRefusalFor(new Set(['not_authorized', 'supplier_not_found', 'import_not_found']));

const omdClientsSchema = z.record(z.string(), z.string().min(1).max(500));

/** The client id the wholesaler gave WerkFlow (server secret OMD_CLIENTS), or null. */
function omdClientId(wholesalerKey: string): string | null {
  const raw = process.env.OMD_CLIENTS;
  if (!raw) return null;
  try {
    const parsed = omdClientsSchema.safeParse(JSON.parse(raw));
    return parsed.success ? (parsed.data[wholesalerKey] ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * The OMD addresses of a known wholesaler. Under `bun test` only, a made-up
 * wholesaler reaches the local stand-in (lib/testing/omd-stand-in.ts) instead
 * of its reserved `.example` address.
 */
function omdWholesaler(wholesaler: KnownWholesaler): OmdWholesaler {
  const standIn =
    process.env.NODE_ENV === 'test' && wholesaler.testOnly ? process.env.OMD_STAND_IN_URL : undefined;
  if (!standIn || !wholesaler.omd) return { key: wholesaler.key, omd: wholesaler.omd };
  return {
    key: wholesaler.key,
    omd: { ...wholesaler.omd, tokenUrl: `${standIn}/token`, productUrl: `${standIn}/product` },
  };
}

type OpenedOmd = { wholesaler: OmdWholesaler; login: OmdLogin; supplierName: string };

/** The decrypted OMD access of a supplier's connection, for this request only. */
async function openOmdAccess(
  context: ActionContext,
  supplierId: string,
): Promise<ActionResult<{ access: OpenedOmd }>> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .select('wholesaler_key')
    .eq('organization_id', context.orgId)
    .eq('supplier_id', supplierId)
    .maybeSingle();
  if (error) {
    logError('openOmdAccess: connection read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!data) return { success: false, error: 'not_connected' };
  const opened = await openWholesalerLogin(context, data.wholesaler_key, 'price-service');
  if (!opened.success) {
    // A key or secret that does not open is the operator's problem; the office sees "not set up".
    return opened.error === 'not_authorized' || opened.error === 'load_failed'
      ? { success: false, error: opened.error }
      : { success: false, error: 'not_connected' };
  }
  const { login } = opened;
  // The connection may have moved to another supplier since the read above.
  if (login.supplierId !== supplierId) return { success: false, error: 'not_connected' };
  const clientId = omdClientId(login.wholesaler.key);
  if (!login.wholesaler.omd || !clientId) return { success: false, error: 'connection_unavailable' };
  // A wholesaler with OMD always needs a password (wholesalerNeedsPassword); a row without one is not set up.
  if (login.password === null) return { success: false, error: 'not_connected' };
  return {
    success: true,
    access: {
      wholesaler: omdWholesaler(login.wholesaler),
      supplierName: login.wholesaler.name,
      login: {
        userName: login.userName,
        password: login.password,
        customerNumber: login.customerNumber,
        clientId,
        clientSecret: login.clientSecret,
      },
    },
  };
}

type ArticleAnswer = Awaited<ReturnType<typeof fetchOmdArticle>>;

async function fetchArticle(access: OpenedOmd, articleNumber: string): Promise<ArticleAnswer> {
  return fetchOmdArticle({
    wholesalerKey: access.wholesaler.key,
    knownWholesalers: [access.wholesaler],
    login: access.login,
    articleNumber,
    transport: fetch,
  });
}

/** A fetched answer as the staged line a DATANORM delivery would give, or the refusal's line. */
function stagedLine(articleNumber: string, answer: ArticleAnswer, ordinal: number): StagedImportLine {
  const position = { ordinal, file_name: 'OMD', line_number: ordinal + 1 };
  if (answer.success) {
    // The catalog keeps a missing name addition as an empty one, as a delivery does.
    return { ...answer.line, ...position, name_addition: answer.line.name_addition ?? '' };
  }
  return {
    ...position,
    kind: 'rejection',
    article_number: articleNumber,
    name: null,
    name_addition: null,
    unit_text: null,
    price_quantity: null,
    price_kind: null,
    price_cents: null,
    rebate_group: null,
    main_product_group: null,
    product_group: null,
    ean: null,
    matchcode: null,
    reason_code: answer.error,
    reason: OMD_FAILURE_REASONS[answer.error],
  };
}

/**
 * Opens a draft OMD batch for a supplier with its first lines, in one call; its
 * random hash never matches a delivery's, so no repeat warning.
 */
async function openOmdBatch(
  context: ActionContext,
  supplierId: string,
  supplierName: string,
  lines: StagedImportLine[] | null,
): Promise<ActionResult<{ importId: string }>> {
  const { data, error } = await createSupabaseAdminClient().rpc(
    'open_supplier_catalog_batch',
    rpcArgs('open_supplier_catalog_batch', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_supplier_id: supplierId,
      p_file_names: ['OMD'],
      p_content_hash: createHash('sha256').update(randomBytes(32)).digest('hex'),
      // The fetch day is the catalog row's date and the price's first day.
      p_header: {
        format_version: 'OMD',
        supplier_text: supplierName,
        date: getBusinessTodayIso(),
        currency: 'EUR',
      },
      p_rebate_groups: [],
      p_skipped: [],
      p_source: 'omd',
      p_lines: lines,
    }),
  );
  if (error) return refusal(error, 'save_failed', 'openOmdBatch: open failed');
  return { success: true, importId: data };
}

async function stageLines(
  context: ActionContext,
  importId: string,
  lines: StagedImportLine[],
): Promise<ActionResult> {
  if (lines.length === 0) return { success: true };
  const { error } = await createSupabaseAdminClient().rpc(
    'stage_supplier_catalog_import_lines',
    rpcArgs('stage_supplier_catalog_import_lines', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_import_id: importId,
      p_lines: lines,
    }),
  );
  return error ? refusal(error, 'save_failed', 'omd: staging failed') : { success: true };
}

/**
 * Fetches one article's data and price from the wholesaler of its preferred
 * supplier reference and stages it in a new draft batch. A refused answer
 * opens no batch and changes nothing; its code says why.
 */
export async function fetchOmdArticlePrice(
  rawInput: OmdArticleInput,
): Promise<ActionResult<{ importId: string; surcharged: string[] }>> {
  const parsed = omdArticleInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { context } = auth;

  const { data: reference, error } = await createSupabaseAdminClient()
    .from('inventory_item_suppliers')
    .select('supplier_id, supplier_article_number, item:inventory_items!inner(is_active)')
    .eq('organization_id', context.orgId)
    .eq('item_id', parsed.data.itemId)
    .eq('is_preferred', true)
    .eq('item.is_active', true)
    .maybeSingle();
  if (error) {
    logError('fetchOmdArticlePrice: reference read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const articleNumber = reference?.supplier_article_number?.trim();
  if (!reference || !articleNumber) return { success: false, error: 'no_reference' };

  const access = await openOmdAccess(context, reference.supplier_id);
  if (!access.success) return access;
  const answer = await fetchArticle(access.access, articleNumber);
  if (!answer.success) return answer;
  const opened = await openOmdBatch(context, reference.supplier_id, access.access.supplierName, [
    stagedLine(articleNumber, answer, 0),
  ]);
  if (!opened.success) return opened;
  return {
    success: true,
    importId: opened.importId,
    surcharged: answer.hasRawMaterialSurcharge ? [articleNumber] : [],
  };
}

/** The supplier's references the bulk refresh asks for: preferred, with an article number, of an active article. */
function refreshReferences(context: ActionContext, supplierId: string) {
  return createSupabaseAdminClient()
    .from('inventory_item_suppliers')
    .select('supplier_article_number, item:inventory_items!inner(is_active)', {
      count: 'exact',
    })
    .eq('organization_id', context.orgId)
    .eq('supplier_id', supplierId)
    .eq('is_preferred', true)
    .eq('item.is_active', true)
    .not('supplier_article_number', 'is', null);
}

/**
 * Opens the bulk refresh of one wholesaler's own articles: a draft OMD batch
 * and the number of references its parts will read. Fetches nothing yet.
 */
export async function startOmdPriceRefresh(
  rawInput: OmdRefreshInput,
): Promise<ActionResult<{ importId: string; articles: number }>> {
  const parsed = omdRefreshInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { context } = auth;

  const { data: supplier, error: supplierError } = await createSupabaseAdminClient()
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', context.orgId)
    .eq('id', parsed.data.supplierId)
    .maybeSingle();
  if (supplierError) {
    logError('startOmdPriceRefresh: supplier read failed', supplierError);
    return { success: false, error: 'load_failed' };
  }
  if (!supplier) return { success: false, error: 'supplier_not_found' };

  const counted = await refreshReferences(context, supplier.id).limit(1);
  if (counted.error) {
    logError('startOmdPriceRefresh: reference count failed', counted.error);
    return { success: false, error: 'load_failed' };
  }
  const articles = counted.count ?? 0;
  if (articles === 0) return { success: false, error: 'no_articles' };

  // The access must open before a batch exists, so a missing login changes nothing.
  const access = await openOmdAccess(context, supplier.id);
  if (!access.success) return access;
  const opened = await openOmdBatch(context, supplier.id, access.access.supplierName, null);
  return opened.success ? { success: true, importId: opened.importId, articles } : opened;
}

/** What one part of a bulk refresh asked for and got. A stopped part counts only the own articles whose number it asked for. */
function partOutcome(
  rows: readonly { supplier_article_number: string | null }[],
  answers: readonly { articleNumber: string; answer: ArticleAnswer }[],
  end: Pick<OmdPartOutcome, 'next' | 'stopped' | 'timeouts'>,
): OmdPartOutcome {
  const asked = new Set(answers.map((entry) => entry.articleNumber));
  return {
    read: rows.filter((row) => row.supplier_article_number && asked.has(row.supplier_article_number)).length,
    staged: answers.filter((entry) => entry.answer.success).length,
    surcharged: answers.flatMap((entry) =>
      entry.answer.success && entry.answer.hasRawMaterialSurcharge ? [entry.articleNumber] : [],
    ),
    refused: answers.flatMap((entry) =>
      entry.answer.success
        ? []
        : [{ articleNumber: entry.articleNumber, reason: OMD_FAILURE_REASONS[entry.answer.error] }],
    ),
    ...end,
  };
}

/**
 * Fetches the next part of a bulk refresh, at most 25 own articles after the
 * article number `after`, and stages each answer, or its refusal, in the
 * caller's draft OMD batch. Answers the outcome and where the next part starts.
 */
export async function fetchOmdPriceRefreshPart(
  rawInput: OmdRefreshPartInput,
): Promise<ActionResult<{ outcome: OmdPartOutcome }>> {
  const parsed = omdRefreshPartInputSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { context } = auth;
  const admin = createSupabaseAdminClient();

  const { data: batch, error: batchError } = await admin
    .from('inventory_supplier_catalog_imports')
    .select('supplier_id')
    .eq('organization_id', context.orgId)
    .eq('id', parsed.data.importId)
    .eq('created_by', context.userId)
    .eq('status', 'staging')
    .eq('source', 'omd')
    .maybeSingle();
  if (batchError) {
    logError('fetchOmdPriceRefreshPart: batch read failed', batchError);
    return { success: false, error: 'load_failed' };
  }
  if (!batch) return { success: false, error: 'import_not_found' };

  let page = refreshReferences(context, batch.supplier_id);
  if (parsed.data.after !== null) page = page.gt('supplier_article_number', parsed.data.after);
  const { data: rows, error: rowsError } = await page
    .order('supplier_article_number')
    .limit(OMD_REFRESH_PART_ARTICLES);
  if (rowsError) {
    logError('fetchOmdPriceRefreshPart: reference read failed', rowsError);
    return { success: false, error: 'load_failed' };
  }
  // Two own articles may name one wholesaler article; it is asked for once.
  const numbers = [
    ...new Set(rows.flatMap((row) => (row.supplier_article_number ? [row.supplier_article_number] : []))),
  ];
  const last = numbers.at(-1) ?? null;
  const next = rows.length < OMD_REFRESH_PART_ARTICLES ? null : last;

  const { data: lastLine, error: lineError } = await admin
    .from('inventory_supplier_catalog_import_lines')
    .select('ordinal')
    .eq('organization_id', context.orgId)
    .eq('import_id', parsed.data.importId)
    .order('ordinal', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lineError) {
    logError('fetchOmdPriceRefreshPart: line read failed', lineError);
    return { success: false, error: 'load_failed' };
  }
  const firstOrdinal = lastLine ? lastLine.ordinal + 1 : 0;

  const access = await openOmdAccess(context, batch.supplier_id);
  if (!access.success) return access;
  const { answers, stopped, timeoutsInARow } = await fetchInGroups(
    numbers,
    parsed.data.timeouts,
    (articleNumber) => fetchArticle(access.access, articleNumber),
  );
  const staged = await stageLines(
    context,
    parsed.data.importId,
    answers.map((entry, index) => stagedLine(entry.articleNumber, entry.answer, firstOrdinal + index)),
  );
  if (!staged.success) return staged;
  return {
    success: true,
    outcome: partOutcome(rows, answers, {
      next: stopped ? null : next,
      stopped,
      timeouts: timeoutsInARow,
    }),
  };
}

/** The found articles of a basket lookup, as „In den Katalog übernehmen“ writes them. */
function foundArticles(
  answers: readonly { articleNumber: string; answer: ArticleAnswer }[],
): OmdBasketLookup['found'] {
  return answers.flatMap(({ articleNumber, answer }) => {
    if (!answer.success) return [];
    const { line } = answer;
    // A staged article line always carries its unit and price (stagedImportLineSchema).
    if (!line.unit_text || !line.price_kind || !line.price_quantity || line.price_cents === null) return [];
    return [
      {
        articleNumber,
        name: [line.name ?? '', line.name_addition ?? ''].join(' ').trim(),
        unit: line.unit_text,
        priceKind: line.price_kind,
        priceQuantity: line.price_quantity,
        priceCents: line.price_cents,
      },
    ];
  });
}

/**
 * „Beim Großhandel nachschlagen“ on a received IDS basket
 * (werk-flow/werkflow-planning#961): asks the basket's wholesaler for the
 * stored lines that match no article and no catalog row, at most one part of
 * 25, and stages the answers in one new draft OMD batch, whose confirm writes
 * the catalog rows the lines then propose. The browser names only the basket.
 * A refused article is a line of the outcome; a refused login stages nothing.
 */
export async function lookUpIdsBasketArticles(
  rawBasketId: string,
): Promise<ActionResult<{ lookup: OmdBasketLookup }>> {
  const basketId = uuidSchema.safeParse(rawBasketId);
  if (!basketId.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const { context } = auth;

  const basket = await readIdsBasketLookup(context, basketId.data);
  if (!basket.success) return basket;
  const access = await openOmdAccess(context, basket.supplierId);
  if (!access.success) return access;
  const { answers, stopped } = await fetchInGroups(
    basket.articleNumbers.slice(0, OMD_REFRESH_PART_ARTICLES),
    0,
    (articleNumber) => fetchArticle(access.access, articleNumber),
  );
  if (stopped === 'access_denied') return { success: false, error: 'access_denied' };
  const lines = answers.map((entry, index) => stagedLine(entry.articleNumber, entry.answer, index));
  const { surcharged, refused } = partOutcome([], answers, { next: null, stopped, timeouts: 0 });
  const outcome = { found: foundArticles(answers), surcharged, refused, stopped };
  // Nothing found opens no batch, so no draft waits for a confirm that writes nothing.
  if (outcome.found.length === 0) return { success: true, lookup: { ...outcome, importId: null } };
  const opened = await openOmdBatch(context, basket.supplierId, access.access.supplierName, lines);
  if (!opened.success) return opened;
  return { success: true, lookup: { ...outcome, importId: opened.importId } };
}
