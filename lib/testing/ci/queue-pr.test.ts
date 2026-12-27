import { expect, test } from 'bun:test';
import { queueDecision, type QueueCandidate } from './queue-pr';

const scans = (file: string): boolean => file.startsWith('components/');
const pull = (files: QueueCandidate['files'], change: Partial<QueueCandidate> = {}): QueueCandidate => ({
  state: 'OPEN',
  isDraft: false,
  baseRefName: 'main',
  stacked: false,
  changedFiles: files.length,
  queuePosition: undefined,
  files,
  ...change,
});

const doc = { filename: 'docs/technical/testing.md' };
const code = { filename: 'lib/time/clock.ts' };
const agents = { filename: 'AGENTS.md' };
const ownerMerge = 'the owner merges a change to AGENTS.md';

test.each([
  ['text alone', pull([doc, { filename: '.claude/skills/run-epic/SKILL.md' }]), 'front'],
  ['text waiting further back', pull([doc], { queuePosition: 2 }), 'front'],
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
