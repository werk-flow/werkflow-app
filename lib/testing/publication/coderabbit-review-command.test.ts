import { describe, expect, test } from 'bun:test';
import {
  buildCodeRabbitReviewArguments,
  codeRabbitBinary,
  isCodeRabbitAuthenticated,
  isStoredReviewCommand,
} from './coderabbit-review-command';

describe('CodeRabbit review command', () => {
  test('uses the repository defaults for an uncommitted agent review', () => {
    expect(buildCodeRabbitReviewArguments([])).toEqual([
      'review',
      '--agent',
      '--uncommitted',
      '--include-untracked',
      '--context',
      'AGENTS.md',
    ]);
  });

  test("accepts explicit local scope under the owner's standing authorization", () => {
    expect(buildCodeRabbitReviewArguments(['--type=uncommitted', '--include-untracked'])).toEqual([
      'review',
      '--agent',
      '--context',
      'AGENTS.md',
      '--uncommitted',
      '--include-untracked',
    ]);
    expect(buildCodeRabbitReviewArguments(['--approve-uncommitted'])).toEqual(
      buildCodeRabbitReviewArguments([]),
    );
  });

  test('keeps an explicit scope and config file beside the default context', () => {
    expect(
      buildCodeRabbitReviewArguments([
        '--',
        '--type',
        'committed',
        '--base-commit',
        'abc123',
        '-c',
        '.coderabbit.yaml',
      ]),
    ).toEqual([
      'review',
      '--agent',
      '--context',
      'AGENTS.md',
      '--committed',
      '--base-commit',
      'abc123',
      '-c',
      '.coderabbit.yaml',
    ]);
  });

  // An explicit config file makes the CLI skip `.coderabbit.yaml` with our path rules.
  test('names no config file of its own', () => {
    for (const scope of [[], ['--committed'], ['--base', 'main']])
      expect(buildCodeRabbitReviewArguments(scope)).not.toContain('-c');
  });

  test('keeps current committed and base scopes without adding local changes', () => {
    for (const scope of [['--committed'], ['--base', 'main'], ['--base-commit=abc123']]) {
      const argumentsForReview = buildCodeRabbitReviewArguments(scope);
      expect(argumentsForReview).toEqual(['review', '--agent', '--context', 'AGENTS.md', ...scope]);
      expect(argumentsForReview).not.toContain('--uncommitted');
      expect(argumentsForReview).not.toContain('--include-untracked');
    }
  });

  test('includes new files for current and legacy local scopes without duplicating flags', () => {
    expect(buildCodeRabbitReviewArguments(['--uncommitted'])).toEqual([
      'review',
      '--agent',
      '--include-untracked',
      '--context',
      'AGENTS.md',
      '--uncommitted',
    ]);
    expect(buildCodeRabbitReviewArguments(['-t', 'uncommitted', '--include-untracked'])).toEqual([
      'review',
      '--agent',
      '--context',
      'AGENTS.md',
      '--uncommitted',
      '--include-untracked',
    ]);
    expect(buildCodeRabbitReviewArguments(['--include-untracked'])).toEqual([
      'review',
      '--agent',
      '--uncommitted',
      '--context',
      'AGENTS.md',
      '--include-untracked',
    ]);
    expect(buildCodeRabbitReviewArguments(['-t=committed'])).toEqual([
      'review',
      '--agent',
      '--context',
      'AGENTS.md',
      '--committed',
    ]);
  });

  test('rejects missing or unsupported legacy scopes before sending code', () => {
    for (const scope of [
      ['--type'],
      ['--type='],
      ['-t', '--base', 'main'],
      ['--type=invalid'],
      ['--type', 'all'],
    ]) {
      expect(() => buildCodeRabbitReviewArguments(scope)).toThrow('Legacy --type/-t requires');
    }
  });

  test('refuses a second --dir, because CodeRabbit reviews only the last one', () => {
    expect(() => buildCodeRabbitReviewArguments(['--dir', 'lib', '--dir', 'app'])).toThrow(
      'one directory per pass',
    );
    expect(() => buildCodeRabbitReviewArguments(['--dir=lib', '--dir', 'app'])).toThrow(
      'one directory per pass',
    );
    expect(buildCodeRabbitReviewArguments(['--dir', 'lib'])).toContain('lib');
  });

  test('passes help through without configuring a review', () => {
    expect(buildCodeRabbitReviewArguments(['--', '--help'])).toEqual(['review', '--help']);
    expect(buildCodeRabbitReviewArguments(['--show-prompts'])).toEqual(['review', '--show-prompts']);
  });

  test('replays stored findings without review-only defaults', () => {
    expect(buildCodeRabbitReviewArguments(['findings'])).toEqual(['review', 'findings']);
  });

  test("runs the CLI the installer put into the developer's own account", () => {
    expect(codeRabbitBinary('/home/someone')).toBe('/home/someone/.local/bin/coderabbit');
  });

  test('a review starts only after the agent status line reports an authenticated CLI', () => {
    expect(
      isCodeRabbitAuthenticated(
        '{"type":"status","phase":"auth","status":"authenticated","authenticated":true}\n',
      ),
    ).toBe(true);
    expect(
      isCodeRabbitAuthenticated(
        'Checking\n{"type":"status","phase":"auth","status":"not_authenticated","authenticated":false}',
      ),
    ).toBe(false);
    expect(isCodeRabbitAuthenticated('')).toBe(false);
  });
});

test('only a new review leaves a review record; reading stored findings or help does not', () => {
  for (const stored of [
    ['findings'],
    ['--', 'findings', '--severity', 'major'],
    ['--show-prompts'],
    ['--help'],
    ['-h'],
  ])
    expect(isStoredReviewCommand(stored)).toBe(true);
  for (const review of [[], ['--committed'], ['--base-commit', 'abc123'], ['--dir', 'lib']])
    expect(isStoredReviewCommand(review)).toBe(false);
});
