import 'server-only';

import { recordText } from '@/lib/ai/context';
import { defineTool } from '@/lib/ai/tools/define-tool';
import { getBusinessTodayIso } from '@/lib/date-time/berlin';
import { formatEuroCents } from '@/lib/document-rendering/format';
import { readArticlePricesAs } from '@/lib/inventory/article-prices';
import { inventoryPageQuerySchema } from '@/lib/inventory/list-page';
import { readInventoryOverview } from '@/lib/inventory/overview-read';
import { readLeistungPage } from '@/lib/price-catalog/reads';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { z } from '@/lib/zod';

/** The Leistungen and the articles one call returns at most, each of its page's first. */
const RESULT_LIMIT = 10;

/** „12,50 € je 1“, or null without a price today. */
function priceText(amount: { amountCents: number; priceQuantity: number } | null | undefined): string | null {
  return amount ? `${formatEuroCents(amount.amountCents)} je ${amount.priceQuantity}` : null;
}

/**
 * Today's net list prices of Leistungen and articles through the readers of
 * `/angebote/leistungen` and `/inventar` and the price reader of offers, with
 * the ids positionen_entwerfen takes. A Position's price comes from the same
 * reader, with the offer customer's conditions. `defineTool` refuses every
 * role but Admin and Büro first, as both pages do.
 */
export const preiseLesen = defineTool({
  name: 'preise_lesen',
  label: 'Preise lesen',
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
    const [leistungen, inventory] = await Promise.all([
      readLeistungPage(ctx.orgId, { view: 'aktiv', search: input.suche, page: 1 }, today),
      readInventoryOverview(
        createSupabaseAdminClient(),
        ctx.orgId,
        inventoryPageQuerySchema.parse({ search: input.suche }),
      ),
    ]);
    if (inventory === 'inventory_failed') return { status: 'failed' };
    // An archived article takes no new Position, so only active ones are offered.
    const items = inventory.items.filter((item) => item.isActive).slice(0, RESULT_LIMIT);
    const prices = await readArticlePricesAs(
      ctx,
      items.map((item) => item.id),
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
          id: item.id,
          nummer: recordText(item.internalSku),
          name: recordText(item.name),
          einheit: recordText(item.unit),
          preis: priceText(salePrices.get(item.id)),
        })),
      },
    };
  },
});
