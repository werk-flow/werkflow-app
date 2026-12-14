import 'server-only';

import type { ActionResult } from '@/lib/action-result';
import { resolveActionContext, type ActionContext } from '@/lib/org/action-context';
import { logError } from '@/lib/logging';
import { readProfileReferences } from '@/lib/profile-reference';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readAllRows, readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type {
  StoredSecret,
  SupplierOption,
  WholesalerAccessFlag,
  WholesalerConnectionView,
} from './connection-input';
import { listKnownWholesalers, wholesalerNeedsPassword } from './known-wholesalers';
import { canAdminister } from '@/lib/org/can-administer';

// The readers of the stored wholesaler logins. None of them selects a
// ciphertext column: only lib/wholesaler-access/connection-open.ts reads one,
// to make a call in the same request.

/** Every non-secret column; a reader never asks for more. */
const CONNECTION_COLUMNS =
  'id, updated_at, wholesaler_key, supplier_id, user_name, customer_number, password_set_at, password_set_by, client_secret_set_at, client_secret_set_by';

/** An organization holds at most one connection per offered wholesaler. */
const CONNECTION_ROW_CAP = 200;
/** Above this, the supplier choice says so instead of offering a partial list, as the article dialog's does. */
const SUPPLIER_ROW_CAP = 1_000;

type ConnectionRow = {
  id: string;
  updated_at: string;
  wholesaler_key: string;
  supplier_id: string;
  user_name: string;
  customer_number: string | null;
  password_set_at: string | null;
  password_set_by: string | null;
  client_secret_set_at: string | null;
  client_secret_set_by: string | null;
};

async function readConnectionRows(organizationId: string): Promise<ConnectionRow[]> {
  const { data, error } = await readCompleteRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('inventory_supplier_connections')
        .select(CONNECTION_COLUMNS)
        .eq('organization_id', organizationId)
        .order('wholesaler_key')
        .order('id')
        .range(from, to),
    CONNECTION_ROW_CAP,
  );
  if (error) {
    logError('readConnectionRows: connections read failed', error);
    throw new Error('load_failed');
  }
  return data;
}

/** The supplier named like the wholesaler, which „Neu anlegen“ takes when it exists; null when none does. */
export async function readSupplierNamed(organizationId: string, name: string): Promise<string | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_suppliers')
    .select('id')
    .eq('organization_id', organizationId)
    .ilike(
      'name',
      name.replace(/[\\%_]/g, (character) => `\\${character}`),
    )
    .maybeSingle();
  if (error) {
    logError('readSupplierNamed: supplier read failed', error);
    throw new Error('load_failed');
  }
  return data?.id ?? null;
}

/** The stored connection of one wholesaler, without its secrets; null when none is stored. */
export async function readStoredConnection(
  organizationId: string,
  wholesalerKey: string,
): Promise<{ id: string; supplierId: string } | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .select('id, supplier_id')
    .eq('organization_id', organizationId)
    .eq('wholesaler_key', wholesalerKey)
    .maybeSingle();
  if (error) {
    logError('readStoredConnection: connection read failed', error);
    throw new Error('load_failed');
  }
  return data ? { id: data.id, supplierId: data.supplier_id } : null;
}

/** Büro's and Admin's view: per offered wholesaler only whether a login is stored. */
export async function readWholesalerAccessFlags(context: ActionContext): Promise<WholesalerAccessFlag[]> {
  if (!context.isManagerOrAbove) throw new Error('not_authorized');
  const connected = new Set((await readConnectionRows(context.orgId)).map((row) => row.wholesaler_key));
  return listKnownWholesalers().map((wholesaler) => ({
    key: wholesaler.key,
    name: wholesaler.name,
    connected: connected.has(wholesaler.key),
  }));
}

/**
 * „Im Shop bestellen“'s choice for Admin and Büro of the active organization:
 * each offered wholesaler and whether a login is stored, read when the dialog opens.
 */
export async function readShopChoices(): Promise<
  ActionResult<
    { wholesalers: WholesalerAccessFlag[] },
    'not_authenticated' | 'no_active_org' | 'not_authorized' | 'load_failed'
  >
> {
  const auth = await resolveActionContext();
  if (!auth.success) return auth;
  if (!auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  try {
    return { success: true, wholesalers: await readWholesalerAccessFlags(auth.context) };
  } catch {
    return { success: false, error: 'load_failed' };
  }
}

/** The organization's suppliers for the choice, or null when there are more than the choice lists. */
async function readSuppliers(organizationId: string): Promise<SupplierOption[] | null> {
  const { data, error, overflow } = await readAllRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('inventory_suppliers')
        .select('id, name')
        .eq('organization_id', organizationId)
        .order('name')
        .order('id')
        .range(from, to),
    { cap: SUPPLIER_ROW_CAP },
  );
  if (error) {
    logError('readSuppliers: suppliers read failed', error);
    throw new Error('load_failed');
  }
  return overflow ? null : data;
}

/** The names of the connections' suppliers, read by id, so they show whatever the choice lists. */
async function readSupplierNames(
  organizationId: string,
  ids: readonly string[],
): Promise<Map<string, string>> {
  const { data, error } = await readInBatches([...new Set(ids)], (batch) =>
    createSupabaseAdminClient()
      .from('inventory_suppliers')
      .select('id, name')
      .eq('organization_id', organizationId)
      .in('id', [...batch]),
  );
  if (error) {
    logError('readSupplierNames: suppliers read failed', error);
    throw new Error('load_failed');
  }
  return new Map(data.map((supplier) => [supplier.id, supplier.name]));
}

/**
 * Who stored each secret, through the organization-scoped profile reader: a
 * former member keeps their name but never shows their current email.
 */
async function readSetterNames(
  organizationId: string,
  userIds: readonly string[],
): Promise<Map<string, string>> {
  const { data, error } = await readProfileReferences(createSupabaseAdminClient(), organizationId, [
    ...new Set(userIds),
  ]);
  if (error) {
    logError('readSetterNames: profile references read failed', error);
    throw new Error('load_failed');
  }
  const names = new Map<string, string>();
  for (const [id, person] of data) {
    const name = [person.firstName, person.lastName].filter(Boolean).join(' ') || person.email;
    if (name) names.set(id, name);
  }
  return names;
}

/** The Admin's settings: each offered wholesaler with its stored connection, and the supplier choice. */
export async function readWholesalerConnectionSettings(
  context: ActionContext,
): Promise<{ wholesalers: WholesalerConnectionView[]; suppliers: SupplierOption[] | null }> {
  if (!canAdminister(context.role)) throw new Error('not_authorized');
  const [rows, suppliers] = await Promise.all([
    readConnectionRows(context.orgId),
    readSuppliers(context.orgId),
  ]);
  const [names, supplierNames] = await Promise.all([
    readSetterNames(
      context.orgId,
      rows.flatMap((row) => [row.password_set_by, row.client_secret_set_by]).filter((id) => id !== null),
    ),
    readSupplierNames(
      context.orgId,
      rows.map((row) => row.supplier_id),
    ),
  ]);
  const stored = (setAt: string, setBy: string | null): StoredSecret => ({
    setAt,
    setByName: (setBy && names.get(setBy)) ?? 'ehemaliges Mitglied',
  });
  const byKey = new Map(rows.map((row) => [row.wholesaler_key, row]));
  const wholesalers = listKnownWholesalers().map((wholesaler): WholesalerConnectionView => {
    const row = byKey.get(wholesaler.key);
    return {
      key: wholesaler.key,
      name: wholesaler.name,
      passwordNeeded: wholesalerNeedsPassword(wholesaler),
      connection: row
        ? {
            id: row.id,
            revision: row.updated_at,
            supplierName: supplierNames.get(row.supplier_id) ?? wholesaler.name,
            userName: row.user_name,
            customerNumber: row.customer_number,
            password: row.password_set_at ? stored(row.password_set_at, row.password_set_by) : null,
            clientSecret: row.client_secret_set_at
              ? stored(row.client_secret_set_at, row.client_secret_set_by)
              : null,
          }
        : null,
    };
  });
  return { wholesalers, suppliers };
}
