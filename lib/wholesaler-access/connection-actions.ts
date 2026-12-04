'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import type { ActionResult } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import { resolveActionContextFor } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { rpcArgs } from '@/lib/supabase/rpc-args';
import {
  removeWholesalerConnectionInputSchema,
  saveWholesalerConnectionInputSchema,
  type SaveWholesalerConnectionInput,
} from './connection-input';
import { readStoredConnection } from './connection-read';
import { findKnownWholesaler } from './known-wholesalers';
import { sealSecret, type SealedSecret, type SecretField } from './secret-box';

const SETTINGS_PATH = '/einstellungen/grosshaendler';

/** Refusals the save function raises by name. */
const SAVE_REFUSALS = [
  'not_authorized',
  'invalid_input',
  'supplier_exists',
  'supplier_connected',
  'supplier_not_found',
  'supplier_fixed',
] as const;
type SaveRefusal = (typeof SAVE_REFUSALS)[number];

function saveRefusal(message: string): SaveRefusal | null {
  return SAVE_REFUSALS.find((code) => message === code) ?? null;
}

/**
 * An Admin stores or changes the organization's login for one wholesaler.
 * The password and the client secret are sealed here and never come back.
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
    | 'password_required'
    | 'access_key_missing'
    | SaveRefusal
    | 'save_failed'
  >
> {
  const parsed = saveWholesalerConnectionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  const { context } = auth;
  if (context.role !== 'admin') return { success: false, error: 'not_authorized' };
  const { wholesalerKey, supplier, userName, customerNumber, password, clientSecret } = parsed.data;
  const wholesaler = findKnownWholesaler(wholesalerKey);
  if (!wholesaler) return { success: false, error: 'unknown_wholesaler' };

  let stored: { supplierId: string } | null;
  try {
    stored = await readStoredConnection(context.orgId, wholesaler.key);
  } catch {
    return { success: false, error: 'load_failed' };
  }
  if (!stored && password === null) return { success: false, error: 'password_required' };
  if (!stored && clientSecret.kind === 'remove') return { success: false, error: 'invalid_input' };
  // A stored connection keeps its supplier: its secrets are sealed against it.
  const newSupplier = !stored && supplier.kind === 'new';
  const supplierId =
    stored?.supplierId ?? (supplier.kind === 'existing' ? supplier.supplierId : randomUUID());

  const seal = (value: string, field: SecretField) =>
    sealSecret(value, { organizationId: context.orgId, supplierId, field });
  let sealedPassword: SealedSecret | null = null;
  if (password !== null) {
    const sealed = seal(password, 'password');
    if (!sealed.ok) return { success: false, error: sealed.error };
    sealedPassword = sealed.sealed;
  }
  let sealedClientSecret: SealedSecret | null = null;
  if (clientSecret.kind === 'set') {
    const sealed = seal(clientSecret.value, 'client_secret');
    if (!sealed.ok) return { success: false, error: sealed.error };
    sealedClientSecret = sealed.sealed;
  }

  const { error } = await createSupabaseAdminClient().rpc(
    'save_inventory_supplier_connection',
    rpcArgs('save_inventory_supplier_connection', {
      p_organization_id: context.orgId,
      p_actor_id: context.userId,
      p_wholesaler_key: wholesaler.key,
      p_supplier_id: supplierId,
      p_supplier_name: newSupplier ? wholesaler.name : null,
      p_user_name: userName,
      p_customer_number: customerNumber,
      p_password_ciphertext: sealedPassword?.ciphertext ?? null,
      p_password_key_version: sealedPassword?.keyVersion ?? null,
      p_client_secret: clientSecret.kind,
      p_client_secret_ciphertext: sealedClientSecret?.ciphertext ?? null,
      p_client_secret_key_version: sealedClientSecret?.keyVersion ?? null,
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
}): Promise<
  ActionResult<
    object,
    'not_authenticated' | 'not_a_member' | 'not_authorized' | 'invalid_input' | 'remove_failed'
  >
> {
  const parsed = removeWholesalerConnectionInputSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: 'invalid_input' };
  const auth = await resolveActionContextFor(parsed.data.organizationId);
  if (!auth.success) return auth;
  if (auth.context.role !== 'admin') return { success: false, error: 'not_authorized' };
  const { error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .delete()
    .eq('organization_id', auth.context.orgId)
    .eq('wholesaler_key', parsed.data.wholesalerKey);
  if (error) {
    logError('removeWholesalerConnection: connection delete failed', error);
    return { success: false, error: 'remove_failed' };
  }
  revalidatePath(SETTINGS_PATH);
  return { success: true };
}
