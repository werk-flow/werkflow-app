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
const agents = { filename: 'AGENTS.md' };
const ownerMerge = 'the owner merges a change to AGENTS.md';

test.each([
  ['text alone', pull([doc, { filename: '.claude/skills/run-epic/SKILL.md' }]), 'front'],
  ['text waiting further back', pull([doc], { queuePosition: 7 }), 'front'],
  ['text with its build started at once', pull([doc], { entriesAhead: 5 }), 'ordinary'],
  ['queued text with its build running', pull([doc], { queuePosition: 6, entriesAhead: 5 }), 'unchanged'],
  ['text already first', pull([doc], { queuePosition: 1 }), 'unchanged'],
  ['code already first', pull([code], { queuePosition: 1 }), 'unchanged'],
  ['code waiting further back', pull([code], { queuePosition: 2 }), 'unchanged'],
  ['code beside text', pull([doc, code]), 'ordinary'],
  ['code renamed to text', pull([{ filename: 'README.md', previous_filename: code.filename }]), 'ordinary'],
  ['Markdown that Tailwind scans', pull([{ filename: 'components/README.md' }]), 'ordinary'],
  ['no files', pull([]), 'ordinary'],
  ['stacked text', pull([doc], { stacked: true }), 'ordinary'],
  ['stacked text waiting further back', pull([doc], { stacked: true, queuePosition: 2 }), 'unchanged'],
])('%s takes the expected queue position', (_name, candidate, kind) => {
  expect(queueDecision(candidate, scans)).toMatchObject({ kind });
});

test('an unknown Tailwind scan gives text the ordinary place', () => {
  expect(queueDecision(pull([doc]), undefined)).toEqual({ kind: 'ordinary' });
});

test('only a stated reason moves code to the front, and only if it is not first', () => {
  expect(queueDecision(pull([code]), scans, ' ')).toEqual({ kind: 'ordinary' });
  expect(queueDecision(pull([code]), scans, 'Repairs main')).toEqual({
    kind: 'front',
    reason: 'Repairs main',
  });
  expect(queueDecision(pull([code], { queuePosition: 1 }), scans, 'Repairs main')).toEqual({
    kind: 'unchanged',
    message: 'already first',
  });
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
  ['AGENTS.md alone', pull([agents]), ownerMerge],
  ['AGENTS.md beside code', pull([agents, code]), ownerMerge],
  ['AGENTS.md renamed away', pull([{ ...doc, previous_filename: agents.filename }]), ownerMerge],
])('%s is refused even with a reason', (_name, candidate, message) => {
  for (const reason of [undefined, 'Repairs main']) {
    expect(queueDecision(candidate, scans, reason)).toEqual({
      kind: 'refuse',
      message,
    });
  }
});

test.each([undefined, 3])('a reason never takes a stacked PR out of place %p', (queuePosition) => {
  expect(queueDecision(pull([code], { stacked: true, queuePosition }), scans, 'Repairs main')).toEqual({
    kind: 'refuse',
    message: 'GitHub cannot move a stacked PR to the front: dissolve its stack first',
  });
});

const NOW = new Date('2026-12-27T03:00:00Z');
beforeAll(() => void setSystemTime(NOW));
afterAll(() => void setSystemTime());

type Reading = Awaited<ReturnType<Parameters<typeof waitForCheapJump>[0]>>;
const reading = (kind: 'front' | 'ordinary', buildMinutes?: number): Reading => ({
  decision: { kind },
  headRefOid: 'checked',
  frontBuildStartedAt:
    buildMinutes === undefined ? undefined : new Date(NOW.getTime() - buildMinutes * 60_000).toISOString(),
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

test.each([
  ['a young build', reading('front', 9)],
  ['no running build', reading('front')],
  ['an old build and an ordinary place', reading('ordinary', 25)],
])('%s starts no wait', async (_name, only) => {
  expect(await wait(only)).toEqual({ waits: 0, result: only });
});

test('a jump waits for a young build and acts on the last reading', async () => {
  const last = reading('front', 1);
  expect(await wait(reading('front', 11), reading('front', 12), last)).toEqual({ waits: 2, result: last });
});

test('a PR that changes during the wait gets its new decision at once', async () => {
  const last = reading('ordinary', 12);
  expect(await wait(reading('front', 11), last)).toEqual({ waits: 1, result: last });
});

test('a push during the wait stops the command', async () => {
  const pushed = { ...reading('front', 1), headRefOid: 'unchecked' };
  await expect(wait(reading('front', 11), pushed)).rejects.toThrow('Check the merge gate');
});

test('a jump goes ahead after 20 minutes without a young build', async () => {
  expect((await wait(reading('front', 25))).waits).toBe(20);
});
