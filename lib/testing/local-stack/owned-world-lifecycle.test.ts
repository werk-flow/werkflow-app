import { expect, test } from 'bun:test';
import { finishOwnedWorldCleanup } from './owned-world-lifecycle';

test('an archive failure preserves ownership and both cleanup errors', async () => {
  const cleanupFailure = new Error('Partial cleanup');
  const archiveFailure = new Error('Archive unavailable');
  let retained = false;
  const result = await finishOwnedWorldCleanup({
    destroy: async () => {
      throw cleanupFailure;
    },
    recordCleaned: () => {},
    retain: () => {
      retained = true;
    },
    archive: () => {
      throw archiveFailure;
    },
  }).catch((error: unknown) => error);
  expect(retained).toBe(true);
  expect(result).toBeInstanceOf(AggregateError);
  expect(result).toMatchObject({ errors: [cleanupFailure, archiveFailure] });
});

test('a failed cleanup journal stops the run without reclaiming a deleted world', async () => {
  const events: string[] = [];
  await expect(
    finishOwnedWorldCleanup({
      destroy: async () => {
        events.push('destroy');
      },
      recordCleaned: () => {
        events.push('journal');
        throw new Error('Journal unavailable');
      },
      retain: () => events.push('retained'),
      archive: () => events.push('archive'),
    }),
  ).rejects.toThrow('Ownership remains uncertain');
  expect(events).toEqual(['destroy', 'journal']);
});
