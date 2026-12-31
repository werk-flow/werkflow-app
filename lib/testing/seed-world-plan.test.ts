import { describe, expect, test } from 'bun:test';
import { assertWorldSeedComplete, planTestWorld, seedOwnedWorld } from './seed-world-plan';
import { expectDefined } from './spec-support/expect-defined';

describe('owned seed initialization', () => {
  test('no run id starts like a phone number or an IBAN, which the report scrubber would replace', () => {
    const runIds = Array.from({ length: 200 }, () => planTestWorld().runId);
    expect(runIds.filter((runId) => !/^[a-f]\d/.test(runId))).toEqual([]);
  });

  test('failed ownership recording prevents the first resource write', async () => {
    let writes = 0;
    const world = planTestWorld();
    await expect(
      seedOwnedWorld({
        world,
        recordOwnership: async () => {
          throw new Error('archive unavailable');
        },
        createResources: async () => {
          writes += 1;
        },
      }),
    ).rejects.toThrow('archive unavailable');
    expect(writes).toBe(0);
    expect(world.seedStatus).toBe('seeding');
  });

  test('failure after a resource write leaves every reserved cleanup identity recorded', async () => {
    const world = planTestWorld();
    let recorded = '';
    let createdUserId: string | undefined;
    await expect(
      seedOwnedWorld({
        world,
        recordOwnership: (planned) => {
          recorded = JSON.stringify(planned);
        },
        createResources: async (planned) => {
          expect(recorded).toContain(planned.users.admin.id);
          expect(recorded).toContain(planned.outsider.orgId);
          createdUserId = planned.users.admin.id;
          throw new Error('response lost after auth insert');
        },
      }),
    ).rejects.toThrow('response lost after auth insert');
    expect(recorded).toContain(expectDefined(createdUserId));
    expect(world.seedStatus).toBe('seeding');
    expect(() => assertWorldSeedComplete(world)).toThrow('incomplete seed');
  });
});
