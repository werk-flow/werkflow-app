import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getInventoryUnitLabel } from '../../../lib/inventory/types';
import { rpcArgs } from '../../../lib/supabase/rpc-args';
import { getWaitingIdsBasket } from '../../golden/support/db/ids-baskets';
import { getPurchaseOrderByNumber } from '../../golden/support/db/inventory-orders';
import { createAdminClient, type Persisted } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';

// Constant texts: the visual references compare them across runs, and each world is its own organization.
const AUDIT_ORDER_NUMBER = 'NR-4711';
// Not „Großhandel Nordrohr“: the Großhändler settings reference shows that wholesaler with no supplier of its name yet.
const AUDIT_SUPPLIER = 'Rohrhandel Weserland';
export const AUDIT_ORDER_TITLE = `Bestellung bei ${AUDIT_SUPPLIER}`;
export const AUDIT_BASKET_TITLE = `Warenkorb von ${AUDIT_SUPPLIER}`;

/**
 * One order of the audit world for its Lager, recorded once per world through
 * the database function the office's dialog calls: a synthetic wholesaler and
 * the world's article in its own unit.
 */
export async function ensureAuditOrder(world: TestWorld): Promise<Persisted<{ id: string }>> {
  const existing = await getPurchaseOrderByNumber(world.orgId, AUDIT_ORDER_NUMBER);
  if (existing) return existing;
  await recordAuditOrder(world);
  const recorded = await getPurchaseOrderByNumber(world.orgId, AUDIT_ORDER_NUMBER);
  if (!recorded) throw new Error('The recorded audit order could not be read back.');
  return recorded;
}

async function recordAuditOrder(world: TestWorld): Promise<void> {
  const admin = createAdminClient();
  // A world may already hold this wholesaler, whose name is unique in it.
  const supplierId = await auditSupplierId(world);
  const { data: item, error: itemError } = await admin
    .from('inventory_items')
    .select('unit')
    .eq('organization_id', world.orgId)
    .eq('id', world.inventory.itemId)
    .single();
  if (itemError) throw new Error(`Failed to read the order's article: ${itemError.message}`);
  const { data: orderId, error } = await admin.rpc(
    'create_purchase_order',
    rpcArgs('create_purchase_order', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.admin.id,
      p_operation_id: randomUUID(),
      p_supplier_id: supplierId,
      p_job_id: null,
      p_project_id: null,
      p_location_id: world.inventory.locationId,
      p_state: 'bestellt',
      p_supplier_order_number: AUDIT_ORDER_NUMBER,
      p_kommission: 'Lager auffüllen',
      p_lines: [
        {
          itemId: world.inventory.itemId,
          supplierArticleNumber: 'NR-CU15',
          quantity: 25,
          unit: item.unit,
          unitText: getInventoryUnitLabel(item.unit),
          priceCents: 1290,
          priceQuantity: 10,
        },
      ],
    }),
  );
  if (error || !orderId) throw new Error(`Failed to record the audit order: ${error?.message ?? 'no id'}`);
}

async function auditSupplierId(world: TestWorld): Promise<string> {
  const admin = createAdminClient();
  const { data: existing, error: readError } = await admin
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('name', AUDIT_SUPPLIER)
    .maybeSingle();
  if (readError) throw new Error(`Failed to read the order's supplier: ${readError.message}`);
  if (existing) return existing.id;
  const { data, error } = await admin
    .from('inventory_suppliers')
    .insert({ organization_id: world.orgId, name: AUDIT_SUPPLIER })
    .select('id')
    .single();
  if (error) throw new Error(`Failed to seed the order's supplier: ${error.message}`);
  return data.id;
}

// A wholesaler key no deployment offers: the Großhändler settings and the shop dialog list only
// offered wholesalers, so the login the opening needs changes neither screen's reference.
const AUDIT_SHOP_KEY = 'audit-ids-shop';

// The basket's lines, constant like the order's.
const AUDIT_BASKET_LINES = [
  {
    kind: null,
    articleNumber: 'NR-CU15',
    gtin: null,
    quantity: '25',
    unitCode: 'MTR',
    shortText: 'Kupferrohr 15 mm',
    netPrice: '107.50',
    priceBasis: '1',
    notice: null,
    errorCode: null,
    errorText: null,
    technicalClarification: false,
    hasRawMaterialSurcharge: true,
  },
  {
    kind: null,
    articleNumber: 'NR-RS15',
    gtin: null,
    quantity: '10',
    unitCode: 'PCE',
    shortText: 'Rohrschelle 15 mm',
    netPrice: '12.90',
    priceBasis: '1',
    notice: null,
    errorCode: null,
    errorText: null,
    technicalClarification: false,
    hasRawMaterialSurcharge: false,
  },
];
const AUDIT_BASKET_HEADER = {
  supplierOrderNumber: 'NR-4712',
  kommission: 'Lager auffüllen',
  deliveryDate: null,
  deliveryWeek: null,
  deliveryYear: null,
  modeOfShipment: null,
  driverNote: null,
};

type BasketTarget = { kind: 'location' | 'job'; id: string };

/**
 * One received IDS basket of the audit world for its Lager, opened and
 * received once per world through the two database functions the shop round
 * trip calls, under the seeded wholesaler's login. Its target is the Lager, so
 * no Auftrag's material section shows it.
 */
export async function ensureAuditBasket(world: TestWorld): Promise<Persisted<{ id: string }>> {
  return ensureBasketFor(world, { kind: 'location', id: world.inventory.locationId });
}

/** The same basket for one Auftrag, which its material section names as waiting. */
export async function ensureJobBasket(world: TestWorld, jobId: string): Promise<Persisted<{ id: string }>> {
  return ensureBasketFor(world, { kind: 'job', id: jobId });
}

async function ensureBasketFor(world: TestWorld, target: BasketTarget): Promise<Persisted<{ id: string }>> {
  const waiting = await getWaitingIdsBasket(world.orgId, target);
  if (waiting) return waiting;

  const admin = createAdminClient();
  const supplierId = await connectAuditShop(world);
  const tokenHash = createHash('sha256').update(randomBytes(32)).digest('hex');
  const opened = await admin.rpc(
    'open_ids_basket',
    rpcArgs('open_ids_basket', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.admin.id,
      p_wholesaler_key: AUDIT_SHOP_KEY,
      p_supplier_id: supplierId,
      p_job_id: target.kind === 'job' ? target.id : null,
      p_project_id: null,
      p_location_id: target.kind === 'location' ? target.id : null,
      p_token_hash: tokenHash,
    }),
  );
  if (opened.error || !opened.data)
    throw new Error(`Failed to open the audit basket: ${opened.error?.message ?? 'no id'}`);
  const received = await admin.rpc(
    'receive_ids_basket',
    rpcArgs('receive_ids_basket', {
      p_token_hash: tokenHash,
      p_return_kind: 'bestellt',
      p_return_flag_missing: false,
      p_header: AUDIT_BASKET_HEADER,
      p_lines: AUDIT_BASKET_LINES,
      p_failure: null,
    }),
  );
  if (received.error) throw new Error(`Failed to receive the audit basket: ${received.error.message}`);
  const recorded = await getWaitingIdsBasket(world.orgId, target);
  if (!recorded) throw new Error('The received audit basket could not be read back.');
  return recorded;
}

/** The audit shop's login for „Rohrhandel Weserland“, stored once per world through the one save function. */
async function connectAuditShop(world: TestWorld): Promise<string> {
  const admin = createAdminClient();
  const supplierId = await auditSupplierId(world);
  const stored = await admin
    .from('inventory_supplier_connections')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('wholesaler_key', AUDIT_SHOP_KEY)
    .maybeSingle();
  if (stored.error) throw new Error(`Failed to read the audit shop login: ${stored.error.message}`);
  if (stored.data) return supplierId;
  const { error } = await admin.rpc(
    'save_inventory_supplier_connection',
    rpcArgs('save_inventory_supplier_connection', {
      p_organization_id: world.orgId,
      p_actor_id: world.users.admin.id,
      p_wholesaler_key: AUDIT_SHOP_KEY,
      p_supplier_id: supplierId,
      p_supplier_name: null,
      p_user_name: 'audit',
      p_customer_number: null,
      // A placeholder: the audit never opens the login.
      p_password_ciphertext: 'cGxhY2Vob2xkZXI=',
      p_password_key_version: 1,
      p_client_secret: 'keep',
      p_client_secret_ciphertext: null,
      p_client_secret_key_version: null,
      p_expected_connection_id: null,
      p_expected_revision: null,
    }),
  );
  if (error) throw new Error(`Failed to store the audit shop login: ${error.message}`);
  return supplierId;
}
