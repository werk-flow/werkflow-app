'use server';

import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import {
  fetchArticle,
  openOmdAccess,
  openOmdBatch,
  stageLines,
  stagedLine,
  type ArticleAnswer,
} from './omd-access';
import { fetchInGroups } from './omd/part-stop';
import {
  OMD_FAILURE_REASONS,
  OMD_REFRESH_PART_ARTICLES,
  omdArticleInputSchema,
  omdRefreshInputSchema,
  omdRefreshPartInputSchema,
  type OmdArticleInput,
  type OmdPartOutcome,
  type OmdRefreshInput,
  type OmdRefreshPartInput,
} from './omd-schemas';

// The OMD price fetch's Server Actions (werk-flow/werkflow-planning#770).
// Only Admin and Büro fetch, through the shared OMD access
// (lib/inventory/omd-access.ts). The browser then runs the existing preview
// and confirm (lib/inventory/wholesaler-import-actions.ts). A refused answer
// stages no article line, so it changes no catalog row and no price. Nothing
// is scheduled, and nothing retries by itself.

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
