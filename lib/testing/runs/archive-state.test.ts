import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  mirrorOwnedStateFiles,
  readRetainedWorldState,
  restoreRetainedWorkloads,
  validateRetainedWorldIdentity,
} from './archive-state';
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
  test('older retained worlds keep the users of both organizations for cleanup', () => {
    const path = join(temporaryDirectory('werkflow-archive-'), 'world.json');
    const archived = {
      runId: 'owned',
      orgId: 'primary',
      users: { admin: { id: 'owner' } },
      outsider: { orgId: 'other', admin: { id: 'outsider' } },
    };
    writeFileSync(path, JSON.stringify(archived));
    const world = { runId: 'owned', organizationIds: ['primary', 'other'], userIds: ['owner', 'outsider'] };
    expect(readRetainedWorldState({ runKey: 'older', world }, path)).toEqual(archived);
  });
  test('removes a retired world file instead of leaving prior-group credentials in its archive', () => {
    const root = temporaryDirectory('werkflow-archive-');
    const active = join(root, 'active');
    const archive = join(root, 'archive');
    mkdirSync(active);
    const world = join(active, 'world.json');
    writeFileSync(world, 'old-world');
    mirrorOwnedStateFiles([world], archive);
    expect(readFileSync(join(archive, 'world.json'), 'utf8')).toBe('old-world');
    rmSync(world);
    mirrorOwnedStateFiles([world], archive);
    expect(existsSync(join(archive, 'world.json'))).toBe(false);
  });
  test('a diagnostic gets the workload inputs of its source run, never its results or its manifest', () => {
    const root = temporaryDirectory('werkflow-retained-workload-');
    const source = join(root, 'source');
    const target = join(root, 'diagnostic');
    mkdirSync(source);
    const workloads = ['performance-workload.json', 'planning-benchmark-workload.json'];
    for (const name of [...workloads, 'latency-summary.json', 'manifest.json'])
      writeFileSync(join(source, name), '{}');
    restoreRetainedWorkloads(source, target);
    expect(readdirSync(target).sort()).toEqual(workloads);
    rmSync(join(source, 'planning-benchmark-workload.json'));
    const performance = join(target, 'performance-workload.json');
    writeFileSync(performance, 'left by an earlier diagnostic');
    restoreRetainedWorkloads(source, target);
    expect(readdirSync(target)).toEqual(['performance-workload.json']);
    expect(readFileSync(performance, 'utf8')).toBe('{}');
    rmSync(join(source, 'performance-workload.json'));
    restoreRetainedWorkloads(source, target);
    expect(readdirSync(target)).toEqual([]);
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
