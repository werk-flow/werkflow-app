import { seedPhotoCases } from '../../golden/support/db/photo-cases';
import type { TestWorld } from '../../golden/support/world';
import { surfaceFixture } from './surface-fixtures';

/** The audit organization with the automations and customers in every stage, seeded once per world. */
export async function ensurePhotoCases(world: TestWorld): Promise<void> {
  await surfaceFixture(world, 'settings.photo-cases', async () => {
    await seedPhotoCases(world);
    return 'seeded';
  });
}
