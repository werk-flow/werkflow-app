import 'server-only';

import { recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { foundLine, namedDoing } from '@/lib/ai/tools/tool-lines';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { readArticlePricesAs } from '@/lib/inventory/article-prices';
import { loadJobEntityOptions } from '@/lib/jobs/option-server';
import { jobOptionRequestSchema } from '@/lib/jobs/option-types';
import { readLeistungPage } from '@/lib/price-catalog/reads';
import { z } from '@/lib/zod';

/** The Leistungen and the articles one call returns at most, each of its page's first. */
const RESULT_LIMIT = 10;

/** „12,50 € je 1“, or null without a price today. */
function priceText(amount: { amountCents: number; priceQuantity: number } | null | undefined): string | null {
  return amount ? `${formatEuroCents(amount.amountCents)} je ${amount.priceQuantity}` : null;
}

/**
 * Today's net list prices of Leistungen and articles through the reader of
 * `/angebote/leistungen`, the offer editor's article picker and the price reader of offers, with
 * the ids positionen_entwerfen takes. A Position's price comes from the same
 * reader, with the offer customer's conditions. `defineTool` refuses every
 * role but Admin and Büro first, as both pages do.
 */
export const preiseLesen = defineTool({
  name: 'preise_lesen',
  label: 'Preise',
  doing: (input) => namedDoing(input.suche, (suche) => `Sucht Preise zu „${suche}“`, 'Liest die Preise'),
  description:
    'Findet Leistungen und Artikel nach Name oder Nummer mit id, Einheit und heutigem Netto-Listenpreis.',
  input: z.strictObject({
    suche: z.string().trim().min(1).max(100).describe('Name oder Nummer'),
  }),
  roles: ['admin', 'buero'],
  control: 'read',
  audit: 'ledger',
  idempotency: 'not_needed',
  dataClasses: ['price', 'article'],
  writesMemory: false,
  async execute(input, ctx) {
    const today = getBusinessTodayIso();
    // Articles as the offer editor's article picker finds them: active ones only, searched in the database.
    const [leistungen, articles] = await Promise.all([
      readLeistungPage(ctx.orgId, { view: 'aktiv', search: input.suche, page: 1 }, today),
      loadJobEntityOptions(
        ctx,
        jobOptionRequestSchema.parse({
          organizationId: ctx.orgId,
          kind: 'inventory-items',
          query: input.suche,
        }),
      ),
    ]);
    if (!articles.success) return { status: articles.error === 'not_authorized' ? 'refused' : 'failed' };
    const items = articles.options.slice(0, RESULT_LIMIT);
    const prices = await readArticlePricesAs(
      ctx,
      items.map((item) => item.value),
      today,
    );
    if (!prices.success) return { status: prices.error === 'not_authorized' ? 'refused' : 'failed' };
    const salePrices = new Map(prices.prices.map((price) => [price.articleId, price.salePrice]));
    return {
      status: 'ok',
      value: {
        leistungen: leistungen.entries.slice(0, RESULT_LIMIT).map((entry) => {
          // A Leistung's price is per one unit; the list names the version that applies today.
          const current = entry.versions.find((version) => version.id === entry.currentVersionId);
          return {
            id: entry.id,
            nummer: recordText(entry.leistungNumber),
            name: recordText(entry.name),
            einheit: entry.unit,
            preis: priceText(current && { amountCents: current.salePriceCents, priceQuantity: 1 }),
          };
        }),
        artikel: items.map((item) => ({
          id: item.value,
          nummer: recordText(item.description ?? null),
          name: recordText(item.label),
          einheit: recordText(item.unit ?? null),
          preis: priceText(salePrices.get(item.value)),
        })),
        // Each list stops at ten; these say there are more, so the model narrows its search.
        leistungenGesamt: leistungen.total,
        weitereArtikel: articles.hasMore || articles.options.length > RESULT_LIMIT,
      },
      // The picker knows its page, but the article total can be larger.
      shown: foundLine(leistungen.total + articles.options.length, 'Preis', 'Preise', {
        ...input,
        more: articles.hasMore,
      }),
    };
  },
});
