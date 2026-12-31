import { describe, expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readRetainedWorldState, validateRetainedWorldIdentity } from './archive-state';
import { temporaryDirectory } from '../temporary-directory';

describe('retained state archive ownership', () => {
  test('missing archived state still blocks cleanup', () => {
    const root = temporaryDirectory('werkflow-archive-');
    const retained = { runKey: 'interrupted-copy', retainedAt: '2026-09-05T18:00:00Z', cleanedAt: null };
    expect(() =>
      readRetainedWorldState(
        { ...retained, world: { runId: 'owned', organizationIds: ['primary', 'other'], userIds: [] } },
        join(root, 'missing.json'),
      ),
    ).toThrow('Refusing to omit its owned resources');
  });
  test("an archived file that names a foreign organization is never read as the run's own world", () => {
    const path = join(temporaryDirectory('werkflow-archive-'), 'world.json');
    writeFileSync(path, JSON.stringify({ runId: 'owned', orgId: 'primary', outsider: { orgId: 'foreign' } }));
    const world = { runId: 'owned', organizationIds: ['primary', 'other'], userIds: [] };
    // Cleanup deletes the world this returns.
    expect(() => readRetainedWorldState({ runKey: 'retained', world }, path)).toThrow('do not match');
  });
  test('rejects an archive from a different or already-retired world', () => {
    const world = { runId: 'new-world', orgId: 'primary', outsider: { orgId: 'outsider' } };
    expect(() =>
      validateRetainedWorldIdentity({ runId: 'new-world', organizationIds: ['primary', 'outsider'] }, world),
    ).not.toThrow();
    expect(() => validateRetainedWorldIdentity(null, world)).toThrow('do not match');
    expect(() =>
      validateRetainedWorldIdentity({ runId: 'old-world', organizationIds: ['primary', 'outsider'] }, world),
    ).toThrow('do not match');
    expect(() =>
      validateRetainedWorldIdentity(
        { runId: 'new-world', organizationIds: ['unrelated', 'outsider'] },
        world,
      ),
    ).toThrow('do not match');
  });
});
