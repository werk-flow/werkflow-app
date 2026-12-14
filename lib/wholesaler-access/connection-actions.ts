'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { idsLoginTooLong } from '@/lib/ids/open-shop';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import {
  removeWholesalerConnectionInputSchema,
  saveWholesalerConnectionInputSchema,
  type SaveWholesalerConnectionInput,
} from './connection-input';
import { readStoredConnection, readSupplierNamed } from './connection-read';
import { findKnownWholesaler, wholesalerNeedsPassword, type KnownWholesaler } from './known-wholesalers';
import { hasWholesalerAccessKey, sealSecret, type SealedSecret, type SecretField } from './secret-box';
import { canAdminister } from '@/lib/org/can-administer';

const SETTINGS_PATH = '/einstellungen/grosshaendler';

/** Refusals the save function raises by name. */
const SAVE_REFUSALS = [
  'not_authorized',
  'invalid_input',
  'supplier_exists',
  'supplier_connected',
  'supplier_not_found',
  'supplier_fixed',
  'connection_changed',
  'password_required',
] as const;
type SaveRefusal = (typeof SAVE_REFUSALS)[number];

function saveRefusal(message: string): SaveRefusal | null {
  return SAVE_REFUSALS.find((code) => message === code) ?? null;
}

/**
 * The password to store, null to keep none or the stored one, or why the login
 * cannot be stored: a new login to a wholesaler that needs a password brings
 * one, and the shop takes no value it is sent over the IDS length.
 */
function checkedLogin(
  wholesaler: KnownWholesaler,
  isNew: boolean,
  login: { userName: string; customerNumber: string | null; password: string | null },
): { ok: true; password: string | null } | { ok: false; error: 'password_required' | 'login_too_long' } {
  const password = wholesalerNeedsPassword(wholesaler) ? login.password : null;
  if (wholesalerNeedsPassword(wholesaler) && isNew && password === null)
    return { ok: false, error: 'password_required' };
  if (idsLoginTooLong(wholesaler, { ...login, password })) return { ok: false, error: 'login_too_long' };
  return { ok: true, password };
}

/**
 * The stored login of the wholesaler and, for „Neu anlegen“, the supplier already named like
 * it, also one the choice did not list; null when a read fails.
 */
async function readSaveTarget(
  organizationId: string,
  wholesaler: { key: string; name: string },
  newSupplier: boolean,
): Promise<{ stored: { id: string; supplierId: string } | null; namedSupplierId: string | null } | null> {
  try {
    const stored = await readStoredConnection(organizationId, wholesaler.key);
    const namedSupplierId =
      !stored && newSupplier ? await readSupplierNamed(organizationId, wholesaler.name) : null;
    return { stored, namedSupplierId };
  } catch {
    return null;
  }
}

/** The secrets the save sends, sealed against their row; null when the server has no key. */
function sealSecrets(
  row: { organizationId: string; supplierId: string },
  password: string | null,
  clientSecret: { kind: 'keep' } | { kind: 'set'; value: string } | { kind: 'remove' },
): { password: SealedSecret | null; clientSecret: SealedSecret | null } | null {
  const seal = (value: string, field: SecretField) => {
    const result = sealSecret(value, { ...row, field });
    return result.ok ? result.sealed : null;
  };
  const sealedPassword = password === null ? null : seal(password, 'password');
  const sealedClientSecret = clientSecret.kind === 'set' ? seal(clientSecret.value, 'client_secret') : null;
  if ((password !== null && !sealedPassword) || (clientSecret.kind === 'set' && !sealedClientSecret))
    return null;
  return { password: sealedPassword, clientSecret: sealedClientSecret };
}

/**
 * An Admin stores or changes the organization's login for one wholesaler.
 * The password and the client secret are sealed here and never come back. A
 * wholesaler that needs no password keeps none: a sent one is dropped, a
 * stored one cleared (owner, werk-flow/werkflow-planning#15, Owner queue 7).
 */
export async function saveWholesalerConnection(
  input: SaveWholesalerConnectionInput,
): Promise<
  ActionResult<
    object,
    | 'not_authenticated'
    | 'not_a_member'
    | 'not_authorized'
    | 'invalid_input'
    | 'load_failed'
    | 'unknown_wholesaler'
    | 'access_key_missing'
    | SaveRefusal
    | 'login_too_long'
    | 'save_failed'
  >
> {
  const parsed = saveWholesalerConnectionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  const { context } = auth;
  if (!canAdminister(context.role)) return { success: false, error: 'not_authorized' };
  const {
    wholesalerKey,
    supplier,
    expectedConnectionId,
    expectedRevision,
    userName,
    customerNumber,
    password,
    clientSecret,
  } = parsed.data;
  const wholesaler = findKnownWholesaler(wholesalerKey);
  if (!wholesaler) return { success: false, error: 'unknown_wholesaler' };
  // Without the key no login changes here, not even its user name: the page says saving is unavailable.
  if (!hasWholesalerAccessKey()) return { success: false, error: 'access_key_missing' };

  const target = await readSaveTarget(context.orgId, wholesaler, supplier.kind === 'new');
  if (!target) return { success: false, error: 'load_failed' };
  const { stored, namedSupplierId } = target;
  // A form that saw another state than the stored one never overwrites it.
  if (stored?.id !== expectedConnectionId?.toLowerCase())
    return { success: false, error: 'connection_changed' };
  const checked = checkedLogin(wholesaler, !stored, { userName, customerNumber, password });
  if (!checked.ok) return { success: false, error: checked.error };
  if (!stored && clientSecret.kind === 'remove') return { success: false, error: 'invalid_input' };
  // A stored connection keeps its supplier: its secrets are sealed against it.
  const newSupplier = !stored && supplier.kind === 'new' && namedSupplierId === null;
  const supplierId =
    stored?.supplierId ??
    (supplier.kind === 'existing' ? supplier.supplierId : (namedSupplierId ?? randomUUID()));

  const sealed = sealSecrets({ organizationId: context.orgId, supplierId }, checked.password, clientSecret);
  if (!sealed) return { success: false, error: 'access_key_missing' };
  const { password: sealedPassword, clientSecret: sealedClientSecret } = sealed;

  const { error } = await createSupabaseAdminClient().rpc(
    'save_wholesaler_connection',
    rpcArgs('save_wholesaler_connection', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_wholesaler_key: wholesaler.key,
      p_supplier_id: supplierId,
      p_supplier_name: newSupplier ? wholesaler.name : null,
      p_user_name: userName,
      p_customer_number: customerNumber,
      p_password_required: wholesalerNeedsPassword(wholesaler),
      p_password_ciphertext: sealedPassword?.ciphertext ?? null,
      p_password_key_version: sealedPassword?.keyVersion ?? null,
      p_client_secret: clientSecret.kind,
      p_client_secret_ciphertext: sealedClientSecret?.ciphertext ?? null,
      p_client_secret_key_version: sealedClientSecret?.keyVersion ?? null,
      p_expected_connection_id: expectedConnectionId,
      p_expected_revision: expectedRevision,
    }),
  );
  if (error) {
    const refusal = saveRefusal(error.message);
    if (refusal) return { success: false, error: refusal };
    logError('saveWholesalerConnection: connection write failed', error);
    return { success: false, error: 'save_failed' };
  }
  revalidatePath(SETTINGS_PATH);
  return { success: true };
}

/** An Admin removes the organization's login for one wholesaler; its supplier stays. */
export async function removeWholesalerConnection(input: {
  organizationId: string;
  wholesalerKey: string;
  connectionId: string;
  revision: string;
}): Promise<
  ActionResult<
    object,
    | 'not_authenticated'
    | 'not_a_member'
    | 'not_authorized'
    | 'invalid_input'
    | 'connection_changed'
    | 'remove_failed'
  >
> {
  const parsed = removeWholesalerConnectionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  if (!canAdminister(auth.context.role)) return { success: false, error: 'not_authorized' };
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .delete()
    .eq('organization_id', auth.context.orgId)
    .eq('wholesaler_key', parsed.data.wholesalerKey)
    .eq('id', parsed.data.connectionId)
    .eq('updated_at', parsed.data.revision)
    .select('id');
  if (error) {
    logError('removeWholesalerConnection: connection delete failed', error);
    return { success: false, error: 'remove_failed' };
  }
  // Another Admin removed, replaced or saved it since the confirmation opened; the page reloads.
  // One statement deletes on the exact id and revision, so no newer save is ever removed.
  if (data.length === 0) return { success: false, error: 'connection_changed' };
  revalidatePath(SETTINGS_PATH);
  return { success: true };
}
