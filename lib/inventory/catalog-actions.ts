'use server';

import type { Json } from '@werkflow/database-types';
import type { ActionResult } from '@/lib/action-result';
import { logReadErrors } from '@/lib/data/read-request-cache';
import { authenticateAndAuthorize } from '@/lib/jobs/auth';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { openedColumns } from '@/lib/supabase/opened-columns';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import { writeRefusalFor } from '@/lib/supabase/write-refusal';
import { uuidSchema } from '@/lib/validation/uuid';
import {
  addArticlePriceSchema,
  removeArticleSupplierSchema,
  saveArticleSupplierSchema,
  createInventoryItemSchema,
  updateInventoryItemSchema,
  type UpdateInventoryItemInput,
  type AddArticlePriceInput,
  type RemoveArticleSupplierInput,
  type SaveArticleSupplierInput,
} from './action-schemas';
import type { ArticleTermsPage } from './article-price-terms';
import {
  loadActiveInventoryLocations,
  loadArticleTermsPage,
  loadInventoryMovementPage,
} from './catalog-reads';
import { inventoryPageQuerySchema } from './list-page';
import { readInventoryOverview } from './overview-read';
import type { CreateInventoryItemInput } from './action-inputs';
import type { InventoryItem, InventoryLocation, InventoryMovementPage, InventoryOverview } from './types';
import { toInventoryItem } from './types';
import { normalizeInventoryUnitInput } from './units';
import {
  cleanText,
  invalidateInventory,
  inventoryWriteFailure,
  normalizePrice,
  normalizeQuantity,
} from './write-support';

// The office's catalog Server Actions: the inventory page, its movement
// history, the storage locations of the work-template editor, an item's save,
// and its supplier references and dated prices. Each one is for managers only.

// The article dialog shares these refusals across supplier and price writes.
const articleTermsRefusal = writeRefusalFor(
  new Set([
    'not_authorized',
    'invalid_input',
    'item_not_found',
    'supplier_not_found',
    'supplier_required',
    'supplier_reference_changed',
    'supplier_reference_not_found',
    'supplier_reference_taken',
    'unit_changed',
  ]),
);

function supplierRefusal(error: { message: string } | null, label: string) {
  // A stale dialog stays open while the answer refreshes the list behind it.
  if (error?.message === 'supplier_reference_changed' || error?.message === 'supplier_reference_not_found') {
    invalidateInventory();
  }
  return articleTermsRefusal(error, 'save_failed', label);
}

export async function getInventoryOverview(
  input: unknown = {},
): Promise<ActionResult<{ overview: InventoryOverview }>> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const parsedQuery = inventoryPageQuerySchema.safeParse(input);
  if (!parsedQuery.success) return { success: false, error: 'inventory_failed' };
  const admin = createSupabaseAdminClient();
  const overview = await readInventoryOverview(admin, auth.context.orgId, parsedQuery.data);
  if (overview === 'inventory_failed') return { success: false, error: 'inventory_failed' };
  return { success: true, overview };
}

/** One article's supplier references and prices, for its open dialog once the listed page no longer holds it. */
export async function getArticleTerms(itemId: string): Promise<ActionResult<{ terms: ArticleTermsPage }>> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const parsedId = uuidSchema.safeParse(itemId);
  if (!parsedId.success) return { success: false, error: 'invalid_input' };
  const terms = await loadArticleTermsPage(createSupabaseAdminClient(), auth.context.orgId, [parsedId.data]);
  return terms.status === 'loaded' ? { success: true, terms } : { success: false, error: 'load_failed' };
}

/**
 * One page of the movement history of `/inventar` for the URL state `input`.
 * A Lager filter must name a Lager of the caller's organization.
 */
export async function getInventoryMovementHistory(
  input: unknown = {},
): Promise<ActionResult<{ history: InventoryMovementPage }>> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const parsedQuery = inventoryPageQuerySchema.safeParse(input);
  if (!parsedQuery.success) return { success: false, error: 'invalid_input' };
  const query = parsedQuery.data;
  const admin = createSupabaseAdminClient();
  const { orgId } = auth.context;
  if (query.location !== 'all') {
    const { data, error } = await admin
      .from('inventory_locations')
      .select('id')
      .eq('organization_id', orgId)
      .eq('id', query.location)
      .maybeSingle();
    if (error) {
      logReadErrors('getInventoryMovementHistory: location read failed', error);
      return { success: true, history: { status: 'failed' } };
    }
    if (!data) return { success: false, error: 'location_not_found' };
  }
  return { success: true, history: await loadInventoryMovementPage(admin, orgId, query) };
}

/**
 * The active storage locations for the work-template editor. A company holds
 * a handful of locations, so they come complete; the material picker searches
 * the catalog on the server (`'entity-options'`, kind `inventory-items`).
 */
export async function getInventoryLocationOptions(): Promise<
  ActionResult<{ locations: InventoryLocation[] }>
> {
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const admin = createSupabaseAdminClient();
  return loadActiveInventoryLocations(admin, auth.context.orgId);
}

export async function createInventoryItem(
  rawInput: CreateInventoryItemInput,
): Promise<ActionResult<{ item: InventoryItem }>> {
  const parsedInput = createInventoryItemSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const name = cleanText(input.name);
  if (!name) return { success: false, error: 'name_required' };
  const unit = normalizeInventoryUnitInput(input.unit);
  if (!unit) return { success: false, error: input.unit.trim() ? 'unit_unknown' : 'unit_required' };

  const initialQuantity = normalizeQuantity(input.initialQuantity ?? 0);
  const requestedInitialLocationId = input.initialLocationId ?? null;
  if (initialQuantity > 0 && !requestedInitialLocationId) {
    return { success: false, error: 'location_required_for_initial_stock' };
  }

  const admin = createSupabaseAdminClient();
  const item = {
    item_type: input.itemType,
    name,
    description: cleanText(input.description),
    category_id: cleanText(input.categoryId),
    unit,
    internal_sku: cleanText(input.internalSku),
    manufacturer: cleanText(input.manufacturer),
    supplier_id: cleanText(input.supplierId),
    supplier_article_number: cleanText(input.supplierArticleNumber),
    purchase_price_cents: normalizePrice(input.purchasePriceCents),
    sale_price_cents: normalizePrice(input.salePriceCents),
    is_billable: input.isBillable,
    global_minimum_stock: normalizeQuantity(input.globalMinimumStock ?? 0),
    global_target_stock:
      input.globalTargetStock === null || input.globalTargetStock === undefined
        ? null
        : normalizeQuantity(input.globalTargetStock),
    track_quantity: input.trackQuantity ?? true,
    track_individual_assets: input.trackIndividualAssets ?? ['asset', 'tool'].includes(input.itemType),
    notes: cleanText(input.notes),
  };

  // The item, its primary barcode and its first count commit together or not at all.
  const values = {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_item: item,
    p_supplier_name: cleanText(input.supplierName),
    p_barcode: cleanText(input.barcode),
    p_initial_location_id: requestedInitialLocationId,
    p_initial_quantity: initialQuantity,
  };
  // A create with a key happens once: its repeat answers the saved article.
  const createKey = input.attemptKey;
  const save = createKey ? 'create_inventory_item_once' : 'save_inventory_item';
  const { data, error } = createKey
    ? await admin.rpc(
        'create_inventory_item_once',
        rpcArgs('create_inventory_item_once', { ...values, p_attempt_key: createKey }),
      )
    : await admin.rpc('save_inventory_item', rpcArgs('save_inventory_item', { ...values, p_item_id: null }));
  if (error) return inventoryWriteFailure(`createInventoryItem: ${save} failed`, error, 'save_failed');

  invalidateInventory();
  return { success: true, item: toInventoryItem(data) };
}

export async function updateInventoryItem(
  rawInput: UpdateInventoryItemInput,
): Promise<ActionResult<{ item: InventoryItem }>> {
  const parsed = updateInventoryItemSchema.safeParse(rawInput);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const input = parsed.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const changes: Record<string, Json> = {};
  if (input.name !== undefined) {
    const name = cleanText(input.name);
    if (!name) return { success: false, error: 'name_required' };
    changes.name = name;
  }
  if (input.unit !== undefined) {
    const unit = normalizeInventoryUnitInput(input.unit);
    if (!unit) return { success: false, error: input.unit.trim() ? 'unit_unknown' : 'unit_required' };
    changes.unit = unit;
  }
  if (input.itemType !== undefined) changes.item_type = input.itemType;
  if (input.description !== undefined) changes.description = cleanText(input.description);
  if (input.categoryId !== undefined) changes.category_id = cleanText(input.categoryId);
  if (input.internalSku !== undefined) changes.internal_sku = cleanText(input.internalSku);
  if (input.manufacturer !== undefined) changes.manufacturer = cleanText(input.manufacturer);
  if (input.isBillable !== undefined) changes.is_billable = input.isBillable;
  if (input.globalMinimumStock !== undefined)
    changes.global_minimum_stock = normalizeQuantity(input.globalMinimumStock);
  if (input.globalTargetStock !== undefined) {
    changes.global_target_stock =
      input.globalTargetStock === null ? null : normalizeQuantity(input.globalTargetStock);
  }
  if (input.trackIndividualAssets !== undefined)
    changes.track_individual_assets = input.trackIndividualAssets;
  if (input.notes !== undefined) changes.notes = cleanText(input.notes);

  const barcode = cleanText(input.primaryBarcode);
  if (!barcode && Object.keys(changes).length === 0) return { success: false, error: 'no_changes' };

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc(
    'save_inventory_item',
    rpcArgs('save_inventory_item', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_item_id: input.id,
      p_item: { ...changes, _expected: openedColumns(input.expected) },
      p_supplier_name: null,
      p_barcode: barcode,
      p_initial_location_id: null,
      p_initial_quantity: 0,
    }),
  );
  if (error) {
    if (error.message === 'item_changed') invalidateInventory();
    return inventoryWriteFailure('updateInventoryItem: save_inventory_item failed', error, 'save_failed');
  }
  invalidateInventory();
  return { success: true, item: toInventoryItem(data) };
}

/** Rounds a conversion quantity to the thousandths `numeric(12,3)` keeps. */
function conversionQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * Creates or changes one supplier reference of an article: the supplier, its
 * article number and the purchase unit with its conversion to the base unit.
 * A preferred reference becomes the article's supplier.
 */
export async function saveArticleSupplier(
  rawInput: SaveArticleSupplierInput,
): Promise<ActionResult<{ referenceId: string }>> {
  const parsedInput = saveArticleSupplierSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const supplierName = cleanText(input.supplierName);
  if (!input.supplierId && !supplierName) return { success: false, error: 'supplier_required' };
  const packQuantity = input.purchaseUnit ? conversionQuantity(input.packQuantity) : 1;
  const baseQuantity = input.purchaseUnit ? conversionQuantity(input.baseQuantity) : 1;
  if (packQuantity <= 0 || baseQuantity <= 0) return { success: false, error: 'invalid_conversion' };

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc(
    'save_shown_inventory_item_supplier',
    rpcArgs('save_shown_inventory_item_supplier', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_item_id: input.itemId,
      p_unit: input.unit,
      p_reference_id: input.referenceId,
      p_shown_references: input.shownReferences,
      p_supplier_id: input.supplierId,
      p_supplier_name: input.supplierId ? null : supplierName,
      p_supplier_article_number: cleanText(input.supplierArticleNumber),
      p_purchase_unit: input.purchaseUnit,
      p_pack_quantity: packQuantity,
      p_base_quantity: baseQuantity,
      p_is_preferred: input.isPreferred,
    }),
  );
  if (error || !data) {
    return supplierRefusal(error, 'saveArticleSupplier: save_shown_inventory_item_supplier failed');
  }
  invalidateInventory();
  return { success: true, referenceId: data };
}

/**
 * Removes one supplier reference while it still names the supplier and article
 * number the dialog showed; the oldest remaining one becomes preferred when needed.
 */
export async function removeArticleSupplier(rawInput: RemoveArticleSupplierInput): Promise<ActionResult> {
  const parsedInput = removeArticleSupplierSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const admin = createSupabaseAdminClient();
  const { error } = await admin.rpc(
    'remove_shown_inventory_item_supplier',
    rpcArgs('remove_shown_inventory_item_supplier', {
      p_organization_id: auth.context.orgId,
      p_actor_id: auth.context.userId,
      p_reference_id: parsedInput.data.referenceId,
      p_expected_supplier_id: parsedInput.data.expectedSupplierId,
      p_expected_supplier_article_number: parsedInput.data.expectedSupplierArticleNumber,
    }),
  );
  if (error) {
    return supplierRefusal(error, 'removeArticleSupplier: remove_shown_inventory_item_supplier failed');
  }
  invalidateInventory();
  return { success: true };
}

/** Records a purchase or sale price of an article from its first day on; earlier prices stay. */
export async function addArticlePrice(
  rawInput: AddArticlePriceInput,
): Promise<ActionResult<{ priceId: string }>> {
  const parsedInput = addArticlePriceSchema.safeParse(rawInput);
  if (!parsedInput.success) return { success: false, error: 'invalid_input' };
  const input = parsedInput.data;
  const auth = await authenticateAndAuthorize();
  if (!auth.success) return { success: false, error: auth.error };
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };

  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('add_inventory_item_price', {
    p_organization_id: auth.context.orgId,
    p_actor_id: auth.context.userId,
    p_item_id: input.itemId,
    p_unit: input.unit,
    p_kind: input.kind,
    p_amount_cents: input.amountCents,
    p_price_quantity: input.priceQuantity,
    p_valid_from: input.validFrom,
  });
  if (error || !data) {
    return articleTermsRefusal(error, 'save_failed', 'addArticlePrice: add_inventory_item_price failed');
  }
  invalidateInventory();
  return { success: true, priceId: data };
}
