import { seedFurtherRequest, seedPhotoCases } from '../../golden/support/db/photo-cases';
import { expectDefined } from '../../../lib/testing/spec-support/expect-defined';
import { createAdminClient } from '../../golden/support/db/shared';
import type { TestWorld } from '../../golden/support/world';
import { surfaceFixture } from './surface-fixtures';

/** The audit organization with the automations and customers in every stage, seeded once per world. */
export async function ensurePhotoCases(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'settings.photo-cases', async () => {
    await seedPhotoCases(world);
    return 'seeded';
  });
}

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
