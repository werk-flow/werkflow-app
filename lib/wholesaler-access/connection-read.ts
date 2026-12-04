import 'server-only';

import type { ActionContext } from '@/lib/org/action-context';
import { logError } from '@/lib/logging';
import { formatProfileName } from '@/lib/members/profile-name';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { readCompleteRows, readInBatches } from '@/lib/supabase/query-batches';
import type {
  StoredSecret,
  SupplierOption,
  WholesalerAccessFlag,
  WholesalerConnectionView,
} from './connection-input';
import { listKnownWholesalers } from './known-wholesalers';

// The readers of the stored wholesaler logins. None of them selects a
// ciphertext column: only lib/wholesaler-access/connection-open.ts reads one,
// to make a call in the same request.

/** Every non-secret column; a reader never asks for more. */
const CONNECTION_COLUMNS =
  'wholesaler_key, supplier_id, user_name, customer_number, password_set_at, password_set_by, client_secret_set_at, client_secret_set_by';

/** An organization holds at most one connection per offered wholesaler. */
const CONNECTION_ROW_CAP = 200;
/** Above this, the supplier choice reports an overflow instead of a partial list. */
const SUPPLIER_ROW_CAP = 2_000;

type ConnectionRow = {
  wholesaler_key: string;
  supplier_id: string;
  user_name: string;
  customer_number: string | null;
  password_set_at: string;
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

/** The stored connection of one wholesaler, without its secrets; null when none is stored. */
export async function readStoredConnection(
  organizationId: string,
  wholesalerKey: string,
): Promise<{ supplierId: string } | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .select('supplier_id')
    .eq('organization_id', organizationId)
    .eq('wholesaler_key', wholesalerKey)
    .maybeSingle();
  if (error) {
    logError('readStoredConnection: connection read failed', error);
    throw new Error('load_failed');
  }
  return data ? { supplierId: data.supplier_id } : null;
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

async function readSuppliers(organizationId: string): Promise<SupplierOption[]> {
  const { data, error } = await readCompleteRows(
    (from, to) =>
      createSupabaseAdminClient()
        .from('inventory_suppliers')
        .select('id, name')
        .eq('organization_id', organizationId)
        .order('name')
        .order('id')
        .range(from, to),
    SUPPLIER_ROW_CAP,
  );
  if (error) {
    logError('readSuppliers: suppliers read failed', error);
    throw new Error('load_failed');
  }
  return data;
}

async function readNames(userIds: readonly string[]): Promise<Map<string, string>> {
  if (userIds.length === 0) return new Map();
  const { data, error } = await readInBatches([...new Set(userIds)], (batch) =>
    createSupabaseAdminClient()
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('id', [...batch]),
  );
  if (error) {
    logError('readNames: profiles read failed', error);
    throw new Error('load_failed');
  }
  return new Map(data.map((profile) => [profile.id, formatProfileName(profile)]));
}

/** The Admin's settings: each offered wholesaler with its stored connection, and the supplier choice. */
export async function readWholesalerConnectionSettings(
  context: ActionContext,
): Promise<{ wholesalers: WholesalerConnectionView[]; suppliers: SupplierOption[] }> {
  if (context.role !== 'admin') throw new Error('not_authorized');
  const [rows, suppliers] = await Promise.all([
    readConnectionRows(context.orgId),
    readSuppliers(context.orgId),
  ]);
  const names = await readNames(
    rows.flatMap((row) => [row.password_set_by, row.client_secret_set_by]).filter((id) => id !== null),
  );
  const stored = (setAt: string, setBy: string | null): StoredSecret => ({
    setAt,
    setByName: (setBy && names.get(setBy)) ?? 'ehemaliges Mitglied',
  });
  const supplierNames = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  const byKey = new Map(rows.map((row) => [row.wholesaler_key, row]));
  const wholesalers = listKnownWholesalers().map((wholesaler): WholesalerConnectionView => {
    const row = byKey.get(wholesaler.key);
    return {
      key: wholesaler.key,
      name: wholesaler.name,
      connection: row
        ? {
            supplierName: supplierNames.get(row.supplier_id) ?? wholesaler.name,
            userName: row.user_name,
            customerNumber: row.customer_number,
            password: stored(row.password_set_at, row.password_set_by),
            clientSecret: row.client_secret_set_at
              ? stored(row.client_secret_set_at, row.client_secret_set_by)
              : null,
          }
        : null,
    };
  });
  return { wholesalers, suppliers };
}
