// Rule test: only a focused update run rewrites a visual reference, and an update run is no attempt.
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { directGroupRetryProblem } from '../evidence/group-qualification';
import { focusedIterationAttemptsSinceLastPass } from './run-policy';
import {
  isVisualReferenceUpdateRun,
  VISUAL_REFERENCE_UPDATE_ENV,
  visualReferenceUpdateCommand,
  visualReferenceUpdateMode,
} from './visual-reference-updates';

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

const visualTitles = ['@AUDIT-VISUAL rendered references of every page family › dashboard'];
function iterationRun(runKey: string, command: string, status: string) {
  return {
    runKey,
    lane: 'iteration' as const,
    suite: 'audit' as const,
    target: 'local' as const,
    command,
    status,
    selectedTestIds: visualTitles,
    classification: 'harness' as const,
    classifiedAt: '2026-10-03T15:00:00.000Z',
  };
}
