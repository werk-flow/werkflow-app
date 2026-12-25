// Only a text-only pull request may jump the merge queue: a jump restarts every running entry.
import { expect, test } from 'bun:test';
import { jumpRefusal, type QueueCandidate } from './queue-text';

const scans = (file: string): boolean => file.startsWith('components/');
const pull = (files: QueueCandidate['files'], change: Partial<QueueCandidate> = {}): QueueCandidate => ({
  state: 'OPEN',
  isDraft: false,
  labels: [],
  changedFiles: files.length,
  files,
  ...change,
});
const NOT_TEXT = 'its diff is not text alone; queue it with gh pr merge <n> --squash --auto';
const doc = { filename: 'docs/technical/testing.md' };

test('a ready pull request of text alone may jump', () => {
  expect(jumpRefusal(pull([doc, { filename: '.claude/skills/run-epic/SKILL.md' }]), scans)).toBeUndefined();
});

test.each([
  ['code beside text', pull([doc, { filename: 'lib/time/clock.ts' }])],
  ['code renamed to text', pull([{ filename: 'README.md', previous_filename: 'lib/time/clock.ts' }])],
  ['Markdown that Tailwind scans', pull([{ filename: 'components/README.md' }])],
  ['no file', pull([])],
])('%s may not jump', (_name, candidate) => {
  expect(jumpRefusal(candidate, scans)).toBe(NOT_TEXT);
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

test('a pull request that ci-alert holds may not jump', () => {
  expect(jumpRefusal(pull([doc], { labels: [{ name: 'ci-budget-held' }] }), scans)).toBe(
    'ci-alert holds it and queues it when its turn comes',
  );
});
