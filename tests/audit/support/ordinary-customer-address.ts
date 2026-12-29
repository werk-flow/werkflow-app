import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { requireEnv } from '../../golden/support/env';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import type { TestWorld } from '../../golden/support/world';
import { prepareLayoutDetails } from './layout-fixtures';

/** A usual customer has an address, and the loading page reserves its line. */
export async function addOrdinaryCustomerAddress(world: TestWorld): Promise<void> {
  const { clientId } = await prepareLayoutDetails(world);
  await createClient<Database>(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SECRET_KEY'),
    testSupabaseClientOptions,
  )
    .from('clients')
    .update({ address: 'Marktstraße 211, 51063 Köln' })
    .eq('id', clientId)
    .eq('organization_id', world.orgId)
    .select('id')
    .single()
    .throwOnError();
}
