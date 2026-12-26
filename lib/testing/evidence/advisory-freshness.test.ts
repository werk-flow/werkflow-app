// Rule test: a plan copies a dependency advisory pass only while it is under 24 hours old.
import { expect, test } from 'bun:test';
import { ADVISORY_GROUP_ID, freshAdvisoryPass } from './advisory-freshness';
import type { GroupResult } from './group-evidence';

const now = new Date('2026-10-23T12:00:00.000Z');
const hoursBefore = (hours: number): string => new Date(now.getTime() - hours * 3_600_000).toISOString();
const pass = (completedAt: string): GroupResult => ({
  groupId: ADVISORY_GROUP_ID,
  fingerprint: 'a'.repeat(64),
  status: 'passed',
  startedAt: completedAt,
  completedAt,
  durationMs: 1_000,
  runKey: null,
  buildId: null,
  logPath: 'static-dependencies.log',
  reason: null,
});

test('probe: a plan copies an advisory pass under 24 hours old and asks the registry again after', () => {
  expect(freshAdvisoryPass(pass(hoursBefore(23)), now)?.completedAt).toBe(hoursBefore(23));
  expect(freshAdvisoryPass(pass(hoursBefore(24)), now)).toBeDefined();
  expect(freshAdvisoryPass(pass(hoursBefore(24.01)), now)).toBeUndefined();
  // No reusable pass, an unverified (failed) check, and a completion time in the future are no fresh pass.
  expect(freshAdvisoryPass(undefined, now)).toBeUndefined();
  expect(freshAdvisoryPass({ ...pass(hoursBefore(1)), status: 'failed' }, now)).toBeUndefined();
  expect(freshAdvisoryPass(pass(new Date(now.getTime() + 60_000).toISOString()), now)).toBeUndefined();
});
