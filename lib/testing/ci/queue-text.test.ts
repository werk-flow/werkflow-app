// Only a text-only pull request, or one with a stated reason, may jump the merge queue: a jump restarts every running entry.
import { expect, test } from 'bun:test';
import { jumpRefusal, type QueueCandidate } from './queue-text';

const scans = (file: string): boolean => file.startsWith('components/');
const pull = (files: QueueCandidate['files'], change: Partial<QueueCandidate> = {}): QueueCandidate => ({
  state: 'OPEN',
  isDraft: false,
  changedFiles: files.length,
  queuePosition: undefined,
  files,
  ...change,
});
const NOT_TEXT =
  'its diff is not text alone; queue it the ordinary way, or let the CI lead move it with --reason';
const doc = { filename: 'docs/technical/testing.md' };

test('a ready pull request of text alone may jump', () => {
  expect(jumpRefusal(pull([doc, { filename: '.claude/skills/run-epic/SKILL.md' }]), scans)).toBeUndefined();
});

test('a pull request that waits in the queue may jump, the first one has nothing to gain', () => {
  expect(jumpRefusal(pull([doc], { queuePosition: 2 }), scans)).toBeUndefined();
  expect(jumpRefusal(pull([doc], { queuePosition: 1 }), scans)).toBe('it is first already');
});

test.each([
  ['code beside text', pull([doc, { filename: 'lib/time/clock.ts' }])],
  ['code renamed to text', pull([{ filename: 'README.md', previous_filename: 'lib/time/clock.ts' }])],
  ['Markdown that Tailwind scans', pull([{ filename: 'components/README.md' }])],
  ['no file', pull([])],
])('%s may not jump', (_name, candidate) => {
  expect(jumpRefusal(candidate, scans)).toBe(NOT_TEXT);
});

test('a stated reason lets code jump, and lifts no other refusal', () => {
  const code = [{ filename: 'lib/time/clock.ts' }];
  expect(jumpRefusal(pull(code), scans, 'It repairs main, run 1.')).toBeUndefined();
  expect(jumpRefusal(pull(code), scans, ' ')).toBe(NOT_TEXT);
  expect(jumpRefusal(pull(code, { isDraft: true }), scans, 'It repairs main.')).toBe(
    'it is not open and ready for review',
  );
  expect(jumpRefusal(pull([{ filename: 'AGENTS.md' }]), scans, 'It repairs main.')).toBe(
    'the owner merges a change to AGENTS.md',
  );
});

test('an unknown Tailwind scan, a cut file list, a draft and a closed pull request may not jump', () => {
  expect(jumpRefusal(pull([doc]), undefined)).toBe(NOT_TEXT);
  expect(jumpRefusal(pull([doc], { changedFiles: 2 }), scans)).toBe('GitHub lists 1 of its 2 files');
  expect(jumpRefusal(pull([doc], { isDraft: true }), scans)).toBe('it is not open and ready for review');
  expect(jumpRefusal(pull([doc], { state: 'MERGED' }), scans)).toBe('it is not open and ready for review');
});

test.each([
  ['alone', [{ filename: 'AGENTS.md' }]],
  ['beside code', [{ filename: 'AGENTS.md' }, { filename: 'lib/time/clock.ts' }]],
])("a change to AGENTS.md %s stays the owner's merge, without a command to queue it", (_name, files) => {
  expect(jumpRefusal(pull(files), scans)).toBe('the owner merges a change to AGENTS.md');
});
