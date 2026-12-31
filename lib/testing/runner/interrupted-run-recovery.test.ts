import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  assertInterruptedRecoveryOwnership,
  archiveRecoveryActiveState,
  interruptedRecoveryPatch,
  recoverInterruptedEvidence,
  INTERRUPTED_RECOVERY_OPERATION,
} from './interrupted-run-recovery';
import { withWorkspaceTestLock } from './workspace-test-lock';
import type { RunManifest } from '../../../tests/golden/support/run-state';
import { temporaryDirectory } from '../temporary-directory';

const unfinished = {
  runKey: 'orphaned-run',
  status: 'running' as const,
  startedAt: '2026-09-05T06:00:00Z',
  completedAt: null,
  world: { runId: 'owned-world', organizationIds: ['primary', 'outsider'], userIds: [] },
  retainedAt: null,
  cleanedAt: null,
  failures: [],
  passed: 41,
  failed: 0,
  skipped: 0,
  outcomes: [{ id: 'completed-business-stage', status: 'passed' as const, durationMilliseconds: 1_200 }],
  currentTestId: 'stage-in-progress',
  campaignId: 'campaign',
  rerunGrantId: 'consumed-grant',
};

type RecoveryFixture = Pick<
  RunManifest,
  | 'runKey'
  | 'status'
  | 'startedAt'
  | 'completedAt'
  | 'world'
  | 'retainedAt'
  | 'cleanedAt'
  | 'failures'
  | 'interruptionRecovery'
  | 'passed'
  | 'failed'
  | 'outcomes'
  | 'rerunGrantId'
>;

/** The persisted manifest; every read and write is a copy, as a manifest file's would be. */
function manifestStore(): {
  read: () => RecoveryFixture;
  persist: (patch: Partial<RunManifest>) => RecoveryFixture;
} {
  let persisted: RecoveryFixture = structuredClone(unfinished);
  const read = (): RecoveryFixture => structuredClone(persisted);
  return {
    read,
    persist: (patch) => {
      const next = { ...read(), ...patch };
      persisted = structuredClone(next);
      return next;
    },
  };
}

describe('explicit interrupted-run recovery', () => {

  test('rejects completed runs, weak explanations and invalid completion times', () => {
    expect(() =>
      interruptedRecoveryPatch(
        { ...unfinished, status: 'passed', completedAt: '2026-09-05T06:10:00Z' },
        'Operator observed a terminated process tree.',
      ),
    ).toThrow('unfinished');
    expect(() => interruptedRecoveryPatch(unfinished, 'retry')).toThrow('concrete');
    expect(() =>
      interruptedRecoveryPatch(
        unfinished,
        'Operator observed a terminated process tree.',
        '2026-09-05T05:00:00Z',
      ),
    ).toThrow('no earlier');
  });

  test.each(['archive copy failed', 'missing archived world', 'world identity mismatch'])(
    'durably retains ownership before evidence failure: %s',
    (failure) => {
      const directory = temporaryDirectory('werkflow-recovery-evidence-');
      const store = manifestStore();
      const artifact = join(directory, 'original-output.log');
      writeFileSync(artifact, 'original forensic output');
      expect(() =>
        recoverInterruptedEvidence({
          manifest: store.read(),
          reason: 'Host terminated the runner before normal teardown completed.',
          recoveredAt: '2026-09-05T06:30:00Z',
          persist: store.persist,
          archiveAndVerify: () => {
            expect(store.read()).toMatchObject({
              status: 'interrupted',
              retainedAt: '2026-09-05T06:30:00Z',
              cleanedAt: null,
            });
            throw new Error(failure);
          },
        }),
      ).toThrow('retry recover-interrupted');
      expect(store.read()).toMatchObject({
        status: 'interrupted',
        retainedAt: '2026-09-05T06:30:00Z',
        cleanedAt: null,
        passed: 41,
        failed: 0,
        interruptionRecovery: { archive: { status: 'failed', error: failure } },
      });
      expect(readFileSync(artifact, 'utf8')).toBe('original forensic output');
    },
  );
});
