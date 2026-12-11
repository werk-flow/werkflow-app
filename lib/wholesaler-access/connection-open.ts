import 'server-only';

import type { ActionFailure } from '@/lib/action-result';
import { logError } from '@/lib/logging';
import type { ActionContext } from '@/lib/org/action-context';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { findKnownWholesaler, type KnownWholesaler } from './known-wholesalers';
import { openSecret, type KeyFailure } from './secret-box';

/** A decrypted wholesaler login. It lives only inside the server request that calls the wholesaler. */
export type WholesalerLogin = {
  wholesaler: KnownWholesaler;
  /** The supplier the login belongs to when it was read. */
  supplierId: string;
  userName: string;
  customerNumber: string | null;
  /** Null when the connection keeps none, or for a shop that asks on its own login page. */
  password: string | null;
  /** Null for the shop, which posts no client secret. */
  clientSecret: string | null;
};

/**
 * What the login is opened for. The shop posts no client secret, and the
 * password only where its entry fills it in, so a secret it never sends cannot
 * stop it from opening.
 */
type WholesalerLoginUse = 'shop' | 'price-service';

/**
 * The decrypted login of one wholesaler, for the server code that calls the
 * wholesaler's shop or price service in this same request. Never return it,
 * or anything derived from its secrets, to a client, and never log it.
 * Admin and Büro act under the organization's login (owner decision,
 * werk-flow/werkflow-planning#15, Owner queue 7); employees never do.
 */
export async function openWholesalerLogin(
  context: ActionContext,
  wholesalerKey: string,
  use: WholesalerLoginUse,
): Promise<
  | { success: true; login: WholesalerLogin }
  | ActionFailure<'not_authorized' | 'not_connected' | 'load_failed' | KeyFailure | 'secret_unreadable'>
> {
  if (!context.isManagerOrAbove) return { success: false, error: 'not_authorized' };
  const wholesaler = findKnownWholesaler(wholesalerKey);
  if (!wholesaler) return { success: false, error: 'not_connected' };
  const { data, error } = await createSupabaseAdminClient()
    .from('inventory_supplier_connections')
    .select(
      'supplier_id, user_name, customer_number, password_ciphertext, password_key_version, client_secret_ciphertext, client_secret_key_version',
    )
    .eq('organization_id', context.orgId)
    .eq('wholesaler_key', wholesaler.key)
    .maybeSingle();
  if (error) {
    logError('openWholesalerLogin: connection read failed', error);
    return { success: false, error: 'load_failed' };
  }
  if (!data) return { success: false, error: 'not_connected' };
  const binding = { organizationId: context.orgId, supplierId: data.supplier_id };
  let password: string | null = null;
  // The shop is sent the password only where its entry fills it in; a password it never sends cannot stop it.
  const sendsPassword = use === 'price-service' || wholesaler.ids.postPassword;
  if (sendsPassword && data.password_ciphertext !== null && data.password_key_version !== null) {
    const opened = openSecret(
      { ciphertext: data.password_ciphertext, keyVersion: data.password_key_version },
      { ...binding, field: 'password' },
    );
    if (!opened.ok) return { success: false, error: opened.error };
    password = opened.value;
  }
  let clientSecret: string | null = null;
  if (
    use === 'price-service' &&
    data.client_secret_ciphertext !== null &&
    data.client_secret_key_version !== null
  ) {
    const opened = openSecret(
      { ciphertext: data.client_secret_ciphertext, keyVersion: data.client_secret_key_version },
      { ...binding, field: 'client_secret' },
    );
    if (!opened.ok) return { success: false, error: opened.error };
    clientSecret = opened.value;
  }
  return {
    success: true,
    login: {
      wholesaler,
      supplierId: data.supplier_id,
      userName: data.user_name,
      customerNumber: data.customer_number,
      password,
      clientSecret,
    },
  };
}
