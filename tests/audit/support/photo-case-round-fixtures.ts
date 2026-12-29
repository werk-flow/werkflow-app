import { expectDefined } from '../../../lib/testing/spec-support/expect-defined';
import { seedFurtherRequest } from '../../golden/support/db/photo-case-rounds';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';

/** Lets the sent case at this address wait for its customer again, unless it already does. */
export async function ensureFurtherRequest(world: TestWorld, route: string): Promise<void> {
  const caseId = expectDefined(route.split('/').at(-1), 'the case in the address');
  const { data: open } = await createAdminClient()
    .from('photo_case_rounds')
    .select('id')
    .eq('organization_id', world.orgId)
    .eq('case_id', caseId)
    .is('ended_at', null)
    .is('answered_at', null)
    .throwOnError();
  if (open.length === 0)
    await seedFurtherRequest(world, caseId, { wanted: 'Ein Foto vom Typenschild der Heizung.' });
}
