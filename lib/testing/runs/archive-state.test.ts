import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  mirrorOwnedStateFiles,
  readRetainedWorldState,
  restoreRetainedWorkloads,
  validateRetainedWorldIdentity,
} from './archive-state';
import { testWorldSchema } from '../../../tests/golden/support/world';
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
