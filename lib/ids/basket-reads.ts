import 'server-only';

import { formatBerlinLocalDate } from '@werkflow/domain/berlin';
import type { ActionResult } from '@/lib/action-result';
import { readArticlePricesAs, type ArticlePrice } from '@/lib/inventory/article-prices';
import { toTarget } from '@/lib/inventory/order-reads';
import { tradeUnitOf } from '@/lib/inventory/trade-unit-codes';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { resolveManagerContext } from '@/lib/org/manager-context';
import { createSupabaseAdminClient, type AdminClient } from '@/lib/supabase/admin';
import { LIST_ROW_CAP, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import { uuidSchema } from '@/lib/validation/uuid';
import { findKnownWholesaler, idsNetPriceReading } from '@/lib/wholesaler-access/known-wholesalers';
import { z } from '@/lib/zod';
import { articlePriceForQuantity, priceDifferencePermille, shopLinePrice } from './basket-price';
import { idsIntegerDigits } from './ids-decimal';
import {
  initialBasketChoice,
  lookupArticleNumbers,
  proposeBasketLine,
  type IdsLineMatches,
} from './basket-proposals';
import {
  storedBasketHeaderSchema,
  storedBasketLineSchema,
  toIdsBasketState,
  type IdsBasketArticle,
  type IdsBasketDetail,
  type IdsBasketLineView,
  type IdsWaitingBaskets,
  type StoredBasketLine,
} from './basket-schemas';

// The reads of received IDS baskets (migrations 20271204110004 and
// 20271204110008). The table is server-only; every reader here is for Admin
// and Büro, and keeps the organization filter as the tenant boundary.

const TARGET_COLUMNS =
  'supplier:inventory_suppliers(name), job:jobs(id, job_number, title), project:projects(id, project_number, name), location:inventory_locations(id, name)';
const BASKET_COLUMNS = `id, state, wholesaler_key, supplier_id, return_kind, return_flag_missing, header, lines, received_at, order_id, ${TARGET_COLUMNS}`;
const WAITING_COLUMNS = `id, return_kind, return_flag_missing, line_count, received_at, ${TARGET_COLUMNS}`;

const returnKindSchema = z.enum(['warenkorb', 'bestellt']);

/**
 * The baskets waiting for the office, newest first: „Empfangene Warenkörbe“
 * above the orders. A failed read fails this list alone.
 */
export async function readWaitingIdsBaskets(context: ActionContext): Promise<IdsWaitingBaskets> {
  if (!context.isManagerOrAbove) return { status: 'loaded', baskets: [] };
  const admin = createSupabaseAdminClient();
  const { data, error } = await readCompleteRows(
    (from, to) =>
      admin
        .from('inventory_ids_baskets')
        .select(WAITING_COLUMNS)
        .eq('organization_id', context.orgId)
        .eq('state', 'empfangen')
        .order('received_at', { ascending: false })
        .order('id')
        .range(from, to),
    LIST_ROW_CAP,
  );
  if (error) {
    logError('readWaitingIdsBaskets: read failed', error);
    return { status: 'failed' };
  }
  const baskets = data.flatMap((row) => {
    const target = toTarget(row);
    const returnKind = returnKindSchema.safeParse(row.return_kind);
    if (!target || !row.supplier || !returnKind.success || row.received_at === null) return [];
    return [
      {
        id: row.id,
        supplierName: row.supplier.name,
        target,
        returnKind: returnKind.data,
        returnFlagMissing: row.return_flag_missing === true,
        lineCount: row.line_count ?? 0,
        receivedAt: row.received_at,
      },
    ];
  });
  if (baskets.length !== data.length) {
    logError('readWaitingIdsBaskets: unexpected row shape');
    return { status: 'failed' };
  }
  return { status: 'loaded', baskets };
}

const referenceRowSchema = z.object({
  supplier_article_number: z.string(),
  purchase_unit: z.string().nullable(),
  item: z.object({ id: z.string(), name: z.string(), unit: z.string() }),
});
const barcodeRowSchema = z.object({
  barcode_value: z.string(),
  item: z.object({ id: z.string(), name: z.string(), unit: z.string() }),
});
const catalogRowSchema = z.object({
  id: z.string(),
  article_number: z.string(),
  name: z.string(),
  name_addition: z.string(),
  unit: z.string(),
});

/** The line's EAN as a barcode stores it: a shop may write it as a number, `4.006381333931E12`. */
function gtinDigits(line: StoredBasketLine): string | null {
  return line.gtin === null ? null : idsIntegerDigits(line.gtin);
}

/** The supplier references, barcodes and catalog rows the lines' article numbers and GTINs name. */
function readMatchRows(
  admin: AdminClient,
  orgId: string,
  supplierId: string,
  lines: readonly StoredBasketLine[],
) {
  const articleNumbers = [...new Set(lines.map((line) => line.articleNumber))];
  const gtins = [...new Set(lines.flatMap((line) => gtinDigits(line) ?? []))];
  return Promise.all([
    // An article number runs to 100 characters: its batches are bounded by length, not count. One
    // with a quote or backslash comes alone and is matched with `.eq`, which escapes it.
    readInBatches(
      articleNumbers,
      (batch) => {
        const query = admin
          .from('inventory_item_suppliers')
          .select('supplier_article_number, purchase_unit, item:inventory_items!inner(id, name, unit)')
          .eq('organization_id', orgId)
          .eq('supplier_id', supplierId)
          .eq('item.is_active', true);
        const [only] = batch;
        return (
          batch.length === 1 && only !== undefined
            ? query.eq('supplier_article_number', only)
            : query.in('supplier_article_number', [...batch])
        ).order('id');
      },
      'text',
    ),
    readInBatches(gtins, (batch) =>
      admin
        .from('inventory_item_barcodes')
        .select('barcode_value, item:inventory_items!inner(id, name, unit)')
        .eq('organization_id', orgId)
        .eq('item.is_active', true)
        .in('barcode_value', [...batch]),
    ),
    readInBatches(
      articleNumbers,
      (batch) => {
        const query = admin
          .from('inventory_supplier_catalog_articles')
          .select('id, article_number, name, name_addition, unit')
          .eq('organization_id', orgId)
          .eq('supplier_id', supplierId);
        const [only] = batch;
        return batch.length === 1 && only !== undefined
          ? query.eq('article_number', only)
          : query.in('article_number', [...batch]);
      },
      'text',
    ),
  ]);
}

/** Per article number and GTIN of the lines, what the organization holds for this supplier. */
async function readLineMatches(
  admin: AdminClient,
  orgId: string,
  supplierId: string,
  lines: readonly StoredBasketLine[],
): Promise<((line: StoredBasketLine) => IdsLineMatches) | null> {
  const [references, barcodes, catalog] = await readMatchRows(admin, orgId, supplierId, lines);
  const referenceRows = z.array(referenceRowSchema).safeParse(references.data);
  const barcodeRows = z.array(barcodeRowSchema).safeParse(barcodes.data);
  const catalogRows = z.array(catalogRowSchema).safeParse(catalog.data);
  if (
    references.error ||
    barcodes.error ||
    catalog.error ||
    !referenceRows.success ||
    !barcodeRows.success ||
    !catalogRows.success
  ) {
    logError('readIdsBasketTakeover: match read failed', references.error ?? barcodes.error ?? catalog.error);
    return null;
  }
  const byNumber = new Map<string, IdsBasketArticle>();
  for (const row of referenceRows.data) {
    // create_purchase_order maps by the first such reference too; the read keeps the first by id.
    if (!byNumber.has(row.supplier_article_number))
      byNumber.set(row.supplier_article_number, { ...row.item, purchaseUnit: row.purchase_unit });
  }
  const byGtin = new Map<string, IdsBasketArticle[]>();
  for (const row of barcodeRows.data) {
    byGtin.set(row.barcode_value, [
      ...(byGtin.get(row.barcode_value) ?? []),
      { ...row.item, purchaseUnit: null },
    ]);
  }
  const catalogByNumber = new Map(
    catalogRows.data.map((row) => [
      row.article_number,
      { id: row.id, name: [row.name, row.name_addition].join(' ').trim(), unit: row.unit },
    ]),
  );
  return (line) => {
    const gtin = gtinDigits(line);
    return {
      reference: byNumber.get(line.articleNumber) ?? null,
      gtinArticles: gtin === null ? [] : (byGtin.get(gtin) ?? []),
      catalogArticle: catalogByNumber.get(line.articleNumber) ?? null,
    };
  };
}

/** The article's purchase price per the shop's price quantity, where both count in the line's unit. */
function comparisonOf(
  view: Pick<IdsBasketLineView, 'unit' | 'shopPrice' | 'proposal'>,
  prices: ReadonlyMap<string, ArticlePrice>,
): IdsBasketLineView['comparison'] {
  if (view.shopPrice === null || (view.proposal.choice !== 'reference' && view.proposal.choice !== 'gtin'))
    return null;
  const price = prices.get(view.proposal.article.id);
  if (!price?.purchaseCost || price.unit === null || price.unit !== view.unit) return null;
  const articleCents = articlePriceForQuantity(price.purchaseCost, view.shopPrice.priceQuantity);
  return { articleCents, differencePermille: priceDifferencePermille(view.shopPrice, price.purchaseCost) };
}

/**
 * One basket of the caller's organization for the takeover screen, with the
 * server's proposal per line, or `basket_not_found` (also for a basket that
 * never arrived).
 */
export async function readIdsBasketTakeover(
  rawBasketId: string,
): Promise<ActionResult<{ basket: IdsBasketDetail }, string>> {
  const basketId = uuidSchema.safeParse(rawBasketId);
  if (!basketId.success) return { success: false, error: 'basket_not_found' };
  const auth = await resolveManagerContext();
  if (!auth.success) return auth;
  const admin = createSupabaseAdminClient();
  const orgId = auth.context.orgId;

  const { data: row, error } = await admin
    .from('inventory_ids_baskets')
    .select(BASKET_COLUMNS)
    .eq('organization_id', orgId)
    .eq('id', basketId.data)
    .maybeSingle();
  if (error) {
    logError('readIdsBasketTakeover: read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const state = row ? toIdsBasketState(row.state) : null;
  if (!row || state === null || state === 'offen' || state === 'fehlgeschlagen')
    return { success: false, error: 'basket_not_found' };

  const target = toTarget(row);
  const returnKind = returnKindSchema.safeParse(row.return_kind);
  const header = storedBasketHeaderSchema.safeParse(row.header);
  const lines = z.array(storedBasketLineSchema).safeParse(row.lines);
  if (
    !target ||
    !row.supplier ||
    !returnKind.success ||
    !header.success ||
    !lines.success ||
    row.received_at === null
  ) {
    logError('readIdsBasketTakeover: unexpected basket shape');
    return { success: false, error: 'load_failed' };
  }
  const detail: Omit<IdsBasketDetail, 'lines' | 'omdLookup'> = {
    id: row.id,
    state,
    supplierName: row.supplier.name,
    target,
    returnKind: returnKind.data,
    returnFlagMissing: row.return_flag_missing === true,
    header: header.data,
    receivedAt: row.received_at,
    orderId: row.order_id,
  };
  // A closed basket shows its outcome, not its lines.
  if (state !== 'empfangen')
    return { success: true, basket: { ...detail, lines: [], omdLookup: { status: 'none' } } };

  const read = await readLineViews(auth.context, admin, row, lines.data);
  if (!read) return { success: false, error: 'load_failed' };
  return { success: true, basket: { ...detail, ...read } };
}

/**
 * Whether the supplier's stored login belongs to an offered wholesaler with
 * OMD, as the lookup opens it (lib/inventory/omd-access.ts); null when the
 * read fails, which fails only the lookup's region.
 */
async function omdLoginStored(
  admin: AdminClient,
  orgId: string,
  supplierId: string,
): Promise<boolean | null> {
  const { data, error } = await admin
    .from('inventory_supplier_connections')
    .select('wholesaler_key')
    .eq('organization_id', orgId)
    .eq('supplier_id', supplierId)
    .maybeSingle();
  if (error) {
    logError('readIdsBasketTakeover: connection read failed', error);
    return null;
  }
  return data !== null && (findKnownWholesaler(data.wholesaler_key)?.omd ?? null) !== null;
}

/**
 * Each stored line with its proposal, unit, shop price and the article's price
 * beside it, and the lines the OMD lookup would ask for; null when a read fails.
 */
async function readLineViews(
  context: ActionContext,
  admin: AdminClient,
  basket: { supplier_id: string; wholesaler_key: string },
  lines: readonly StoredBasketLine[],
): Promise<Pick<IdsBasketDetail, 'lines' | 'omdLookup'> | null> {
  const matchesOf = await readLineMatches(admin, context.orgId, basket.supplier_id, lines);
  if (!matchesOf) return null;
  const reading = idsNetPriceReading(basket.wholesaler_key);
  const drafts = lines.map((line, index) => {
    const matches = matchesOf(line);
    const proposal = proposeBasketLine(matches);
    const { unit, label } = tradeUnitOf(line.unitCode);
    return {
      position: index + 1,
      line,
      unit,
      unitLabel: label,
      shopPrice: shopLinePrice(line, reading),
      proposal,
      initialChoice: initialBasketChoice(line, proposal),
      withoutArticleAllowed: matches.reference === null,
    };
  });
  const articleIds = [
    ...new Set(
      drafts.flatMap((draft) =>
        draft.proposal.choice === 'reference' || draft.proposal.choice === 'gtin'
          ? [draft.proposal.article.id]
          : [],
      ),
    ),
  ];
  const lookup = lookupArticleNumbers(drafts);
  const [prices, omdOffered] = await Promise.all([
    readArticlePricesAs(context, articleIds, formatBerlinLocalDate(new Date())),
    lookup.length > 0 ? omdLoginStored(admin, context.orgId, basket.supplier_id) : false,
  ]);
  if (!prices.success) return null;
  const priceById = new Map(prices.prices.map((price) => [price.articleId, price]));
  return {
    lines: drafts.map((draft) => ({ ...draft, comparison: comparisonOf(draft, priceById) })),
    omdLookup:
      omdOffered === null
        ? { status: 'failed' }
        : omdOffered
          ? { status: 'offered', articles: lookup.length }
          : { status: 'none' },
  };
}

/**
 * What „Beim Großhandel nachschlagen“ asks for, read from the stored basket
 * alone: a received basket of the caller's organization, its supplier, and
 * the article numbers of its lines that match no article and no catalog row.
 */
export async function readIdsBasketLookup(
  context: ActionContext,
  basketId: string,
): Promise<ActionResult<{ supplierId: string; articleNumbers: string[] }>> {
  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin
    .from('inventory_ids_baskets')
    .select('state, supplier_id, lines')
    .eq('organization_id', context.orgId)
    .eq('id', basketId)
    .maybeSingle();
  if (error) {
    logError('readIdsBasketLookup: read failed', error);
    return { success: false, error: 'load_failed' };
  }
  const state = row ? toIdsBasketState(row.state) : null;
  if (!row || state === null || state === 'offen' || state === 'fehlgeschlagen')
    return { success: false, error: 'basket_not_found' };
  if (state !== 'empfangen') return { success: false, error: 'basket_closed' };
  const lines = z.array(storedBasketLineSchema).safeParse(row.lines);
  if (!lines.success) {
    logError('readIdsBasketLookup: unexpected basket shape');
    return { success: false, error: 'load_failed' };
  }
  const matchesOf = await readLineMatches(admin, context.orgId, row.supplier_id, lines.data);
  if (!matchesOf) return { success: false, error: 'load_failed' };
  const articleNumbers = lookupArticleNumbers(
    lines.data.map((line) => ({ line, proposal: proposeBasketLine(matchesOf(line)) })),
  );
  if (articleNumbers.length === 0) return { success: false, error: 'nothing_to_look_up' };
  return { success: true, supplierId: row.supplier_id, articleNumbers };
}
