// Rule test: only a focused update run rewrites a visual reference, and an update passes no verification.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { directGroupRetryProblem } from '../evidence/group-qualification';
import { VISUAL_REFERENCE_UPDATE_ENV, visualReferenceUpdateMode } from './visual-reference-updates';

test('only an explicit focused iteration rewrites visual references', () => {
  expect(
    visualReferenceUpdateMode({ WERKFLOW_TEST_LANE: 'iteration', [VISUAL_REFERENCE_UPDATE_ENV]: '1' }),
  ).toBe('changed');
  // A verification group, a diagnostic replay, or a stray variable compares and fails on a missing reference.
  for (const environment of [
    { WERKFLOW_TEST_LANE: 'group', [VISUAL_REFERENCE_UPDATE_ENV]: '1' },
    { WERKFLOW_TEST_LANE: 'diagnostic', [VISUAL_REFERENCE_UPDATE_ENV]: '1' },
    { WERKFLOW_TEST_LANE: 'iteration', [VISUAL_REFERENCE_UPDATE_ENV]: 'true' },
    { WERKFLOW_TEST_LANE: 'iteration' },
    {},
  ])
    expect([environment, visualReferenceUpdateMode(environment)]).toEqual([environment, 'none']);
});

test('the audit suite takes its snapshot mode from the update policy', () => {
  const config = readFileSync(join(import.meta.dir, '..', '..', '..', 'playwright.audit.config.ts'), 'utf8');
  expect(config).toContain('updateSnapshots: visualReferenceUpdateMode(process.env)');
});

test('an update cannot turn a failed verification green: the verification must pass on its own as a separate attempt', () => {
  const failedVerification = {
    runKey: 'verify-1',
    groupId: 'audit:visual',
    candidateFingerprint: 'references-before',
    target: 'local' as const,
    status: 'failed' as const,
    startedAt: '2026-10-03T15:00:00.000Z',
    retainedAt: '2026-10-03T15:05:00.000Z',
    cleanedAt: '2026-10-03T15:06:00.000Z',
  };
  const retry = (candidateFingerprint: string) =>
    directGroupRetryProblem({
      groupId: 'audit:visual',
      target: 'local',
      candidateFingerprint,
      runs: [failedVerification],
      recoveredRunKeys: [],
    });
  // An update that rewrote nothing leaves the inputs unchanged: the repeat stays refused.
  expect(retry('references-before')).toContain('an unchanged repeat is not a repair');
  // Accepted references are new inputs: the next verification is a first attempt that must pass by itself.
  expect(retry('references-after')).toBeUndefined();
});
