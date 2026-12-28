import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { requireEnv } from '../../golden/support/env';
import { testSupabaseClientOptions } from '../../golden/support/client-options';
import type { TestWorld } from '../../golden/support/world';

/** A usual name and address fill one line each on a phone, and the loading page reserves those lines. */
export async function giveEmployeeOrdinaryName(world: TestWorld): Promise<void> {
  await createClient<Database>(
    requireEnv('NEXT_PUBLIC_SUPABASE_URL'),
    requireEnv('SUPABASE_SECRET_KEY'),
    testSupabaseClientOptions,
  )
    .from('profiles')
    .update({ first_name: 'Emil', last_name: 'Golden', email: 'emil.golden@example.test' })
    .eq('id', world.users.employee.id)
    .select('id')
    .single()
    .throwOnError();
}
