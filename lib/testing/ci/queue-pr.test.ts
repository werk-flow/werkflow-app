import { afterAll, beforeAll, expect, setSystemTime, test } from 'bun:test';
import { queueDecision, waitForCheapJump, type QueueCandidate } from './queue-pr';

const scans = (file: string): boolean => file.startsWith('components/');
const pull = (files: QueueCandidate['files'], change: Partial<QueueCandidate> = {}): QueueCandidate => ({
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  stacked: false,
  changedFiles: files.length,
  queuePosition: undefined,
  entriesAhead: 6,
  files,
  ...change,
});

const doc = { filename: 'docs/technical/testing.md' };
const code = { filename: 'lib/time/clock.ts' };

test.each([
  ['text alone', pull([doc, { filename: '.claude/skills/run-epic/SKILL.md' }]), 'front'],
  ['text with its build started at once', pull([doc], { entriesAhead: 5 }), 'ordinary'],
  ['code waiting further back', pull([code], { queuePosition: 2 }), 'unchanged'],
  ['code beside text', pull([doc, code]), 'ordinary'],
  ['stacked text waiting further back', pull([doc], { stacked: true, queuePosition: 7 }), 'unchanged'],
])('%s takes the expected queue position', (_name, candidate, kind) => {
  expect(queueDecision(candidate, scans)).toMatchObject({ kind });
});

test.each([
  ['a draft', pull([doc], { isDraft: true }), 'it is not open and ready for review'],
  ['a closed PR', pull([code], { state: 'CLOSED' }), 'it is not open and ready for review'],
  ['an incomplete list', pull([doc], { changedFiles: 2 }), 'GitHub lists 1 of its 2 files'],
  [
    'a PR on top of another',
    pull([doc], { baseRefName: 'below' }),
    'its base is below: queue the PR below it first',
  ],
])('%s is refused even with a reason', (_name, candidate, message) => {
  for (const reason of [undefined, 'Repairs main']) {
    expect(queueDecision(candidate, scans, reason)).toEqual({
      kind: 'refuse',
      message,
    });
  }
});

test('an unknown Tailwind scan gives text the ordinary place', () => {
  expect(queueDecision(pull([doc]), undefined)).toEqual({ kind: 'ordinary' });
});

test('only a stated reason moves code to the front, and only if it is not first', () => {
  expect(queueDecision(pull([code]), scans, ' ')).toEqual({ kind: 'ordinary' });
  expect(
    queueDecision(pull([code], { queuePosition: 1, entriesAhead: 0 }), scans, 'Repairs main'),
  ).toMatchObject({
    kind: 'unchanged',
  });
});

test('a reason never costs a stacked PR its place', () => {
  // The command would take it out of the queue first, and GitHub then refuses the jump.
  const queued = pull([code], { stacked: true, queuePosition: 3, entriesAhead: 2 });
  expect(queueDecision(queued, scans, 'Repairs main')).toMatchObject({ kind: 'refuse' });
});

const NOW = new Date('2026-12-27T03:00:00Z');
beforeAll(() => void setSystemTime(NOW));
afterAll(() => void setSystemTime());

type Reading = Awaited<ReturnType<Parameters<typeof waitForCheapJump>[0]>>;
const reading = (kind: 'front', buildMinutes: number): Reading => ({
  decision: { kind },
  headRefOid: 'checked',
  frontBuildStartedAt: new Date(NOW.getTime() - buildMinutes * 60_000).toISOString(),
});
/** Answers each read in turn and repeats the last answer. */
async function wait(...readings: [Reading, ...Reading[]]) {
  let waits = 0;
  const result = await waitForCheapJump(
    async () => readings[waits] ?? readings[0],
    async () => void waits++,
  );
  return { waits, result };
}

test('a push during the wait stops the command', async () => {
  const pushed = { ...reading('front', 1), headRefOid: 'unchecked' };
  await expect(wait(reading('front', 11), pushed)).rejects.toThrow('Check the merge gate');
});
