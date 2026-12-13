import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { readIdsBasketLookup } from '@/lib/ids/basket-reads';
import type { ActionContext } from '@/lib/org/action-context';
import { fetchArticle, openOmdAccess, openOmdBatch, stagedLine, type ArticleAnswer } from './omd-access';
import { fetchInGroups } from './omd/part-stop';
import { OMD_FAILURE_REASONS, OMD_REFRESH_PART_ARTICLES, type OmdBasketLookup } from './omd-schemas';

// „Beim Großhandel nachschlagen“ on a received IDS basket
// (werk-flow/werkflow-planning#961). Its route
// (app/api/inventar/warenkoerbe/[basketId]/nachschlagen/route.ts) runs it
// outside the browser's Server Action queue, so a slow wholesaler never holds
// up the takeover. The article numbers come from the stored basket alone.

type Answers = readonly { articleNumber: string; answer: ArticleAnswer }[];

/** The found articles, as „In den Katalog übernehmen“ writes them. */
function foundArticles(answers: Answers): OmdBasketLookup['found'] {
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
 * One part: at most 25 of the sorted article numbers after `after`. Past the
 * last number, it starts over, so a refused number is asked again only after
 * every other one.
 */
function lookupPart(numbers: readonly string[], after: string | null) {
  const sorted = numbers.toSorted();
  const later = sorted.filter((number) => after === null || number > after);
  const pending = later.length > 0 ? later : sorted;
  return { pending, asked: pending.slice(0, OMD_REFRESH_PART_ARTICLES) };
}

/**
 * Where the next press starts: after the last number actually asked, which a
 * stopped part leaves before its planned end. Null once nothing is left.
 */
function continuation(pending: readonly string[], answers: Answers): OmdBasketLookup['next'] {
  const last = answers.at(-1)?.articleNumber;
  if (last === undefined) return null;
  const remaining = pending.length - (pending.indexOf(last) + 1);
  return remaining > 0 ? { after: last, remaining } : null;
}

/**
 * Asks the basket's wholesaler for the next part of its stored lines that
 * match no article and no catalog row, and stages the answers in one new
 * draft OMD batch, whose confirm writes the catalog rows the lines then
 * propose. A refused article is a line of the outcome; a refused login stages
 * nothing; nothing found opens no batch. The caller resolved Admin or Büro.
 */
export async function lookUpBasketArticles(
  context: ActionContext,
  basketId: string,
  after: string | null,
): Promise<ActionResult<{ lookup: OmdBasketLookup }>> {
  const basket = await readIdsBasketLookup(context, basketId);
  if (!basket.success) return basket;
  const { pending, asked } = lookupPart(basket.articleNumbers, after);
  const access = await openOmdAccess(context, basket.supplierId);
  if (!access.success) return access;
  const { answers, stopped } = await fetchInGroups(asked, 0, (articleNumber) =>
    fetchArticle(access.access, articleNumber),
  );
  if (stopped === 'access_denied') return { success: false, error: 'access_denied' };
  const outcome = {
    found: foundArticles(answers),
    surcharged: answers.flatMap(({ articleNumber, answer }) =>
      answer.success && answer.hasRawMaterialSurcharge ? [articleNumber] : [],
    ),
    refused: answers.flatMap(({ articleNumber, answer }) =>
      answer.success ? [] : [{ articleNumber, reason: OMD_FAILURE_REASONS[answer.error] }],
    ),
    stopped,
    next: continuation(pending, answers),
  };
  // Nothing found opens no batch, so no draft waits for a confirm that writes nothing.
  if (outcome.found.length === 0) return { success: true, lookup: { ...outcome, importId: null } };
  const lines = answers.map((entry, index) => stagedLine(entry.articleNumber, entry.answer, index));
  const opened = await openOmdBatch(context, basket.supplierId, access.access.supplierName, lines);
  if (!opened.success) return opened;
  return { success: true, lookup: { ...outcome, importId: opened.importId } };
}
