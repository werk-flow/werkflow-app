// The sol-loop ledger reader: tables with differing columns, list lines, grouped lists and round
// comments (lib/review-mining/sol-ledger.ts). Every text here is made up.
import { describe, expect, test } from 'bun:test';

import { namesSolRounds, solFindings, solLedgerUnread } from './sol-ledger';

const CONTEXT = { pr: 9, prState: 'merged' } as const;

/** Each row as `<id> <severity> <disposition> <fix commit> | <claim>`. */
const read = (...texts: string[]): string[] =>
  solFindings(CONTEXT, 'https://example.test/pull/9', texts).map(
    (row) => `${row.findingId} ${row.severity} ${row.disposition} ${row.fixCommit} | ${row.claim}`,
  );
const heads = (...texts: string[]): string[] => read(...texts).map((row) => row.split(' | ')[0] ?? '');

describe('solFindings', () => {
  test('reads a table whose finding has its own column', () => {
    const body = [
      '| Id | Round | Severity | Finding | Outcome |',
      '| --- | --- | --- | --- | --- |',
      '| S1 | 1 | blocker | A stale form wins | Fixed in 1a2b3c4d5: compared under the lock |',
      '| S2 | 2 | nit | Unused field | Declined: the issue names it |',
    ].join('\n');
    expect(read(body)).toEqual([
      'S1 blocker fixed 1a2b3c4d5 | A stale form wins',
      'S2 nit declined null | Unused field',
    ]);
  });

  test('reads a table whose id cell carries the claim, or none', () => {
    const body = [
      '| Finding | Severity | Outcome |',
      '| --- | --- | --- |',
      '| S1: a capture passes before its image decoded | should | Fixed: the opener waits |',
      '',
      '| Id | Severity | Outcome |',
      '| --- | --- | --- |',
      '| S3 | blocker | fixed: two actions, one write each |',
    ].join('\n');
    expect(read(body)).toEqual([
      'S1 should fixed null | a capture passes before its image decoded',
      'S3 blocker fixed null | fixed: two actions, one write each',
    ]);
  });

  test('skips a table whose rows carry no Sol id', () => {
    const body = [
      '| Thread | Finding | Disposition |',
      '| --- | --- | --- |',
      '| `a.ts:5` | X | Fixed |',
    ].join('\n');
    expect(read(body)).toEqual([]);
  });

  test('reads list lines, several ids on one line, a leading severity and bold ids', () => {
    const body = [
      '- S1 [nit], declined: a read could start before the delete.',
      '- S3 blocker (a migration breaks the old build): fixed by deferring the check.',
      '- S2 and S4 resolved at Tier 2.',
      '**S5:** a broken link after a rename.',
    ].join('\n');
    expect(heads(body)).toEqual([
      'S1 nit declined null',
      'S2 null accepted null',
      'S3 blocker fixed null',
      'S4 null accepted null',
      'S5 null unknown null',
    ]);
  });

  test('a group heading gives its outcome to its own line and to nested lines', () => {
    const body = [
      '- **Fixed:**',
      '  - S1: a moved job hid its items.',
      '  - S2: no refresh before the first item.',
      '- **Disputed, for the lead:**',
      '  - S3: the old build refuses new columns.',
      '- **Declined:** S4, second half. One refresh follows the save.',
      'A closing paragraph.',
      '  - S5: an unrelated nested line.',
    ].join('\n');
    expect(heads(body)).toEqual([
      'S1 null fixed null',
      'S2 null fixed null',
      'S3 null declined null',
      'S4 null declined null',
      'S5 null unknown null',
    ]);
  });

  test('a later stated outcome replaces an earlier one, and a comment fills an id the body lacks', () => {
    const body = [
      '| Id | Severity | Outcome |',
      '| --- | --- | --- |',
      '| S1 | should | Fixed in 1a2b3c4d5 |',
    ].join('\n');
    const comment = 'S1 [should] declined: wrong.\nS2 [nit] fixed: renamed the helper.';
    expect(heads(body, comment)).toEqual(['S1 should declined null', 'S2 nit fixed null']);
    expect(heads('S1 fixed in 1a2b3c4d5\nS1 still open: the same path still fails')).toEqual([
      'S1 null unknown null',
    ]);
    const stillOpen = [
      '| Id | Severity | Outcome |',
      '| --- | --- | --- |',
      '| S1 | should | Still open |',
    ].join('\n');
    expect(heads(stillOpen, 'S1 fixed in 1a2b3c4d5')).toEqual(['S1 should fixed 1a2b3c4d5']);
  });

  test('a later line settles a finding without replacing its claim, severity or place', () => {
    const [row] = solFindings(CONTEXT, 'u', [
      'S1 [should] lib/a.ts:42 the guard is missing.',
      'S1 fixed: added the guard',
    ]);
    expect(row).toMatchObject({ severity: 'should', file: 'lib/a.ts', line: 42, disposition: 'fixed' });
    expect(row?.claim).toBe('lib/a.ts:42 the guard is missing.');
  });
});

describe('solLedgerUnread', () => {
  test('flags an id the parser missed, or a count of findings in prose', () => {
    expect(solLedgerUnread(['S1 fixed, and S2 (a stale read) too.'], new Set(['S1']))).toBe(true);
    expect(solLedgerUnread(['- S1 fixed.', 'Round 2 found two nits, both fixed.'], new Set(['S1']))).toBe(
      true,
    );
    expect(
      solLedgerUnread(['- S1 fixed.', 'Round 2 raised a nit about the fallback.'], new Set(['S1'])),
    ).toBe(true);
    expect(solLedgerUnread(['| 2 | WF-01: a scope differed | fixed |'], new Set())).toBe(true);
    expect(solLedgerUnread(['- S1 fixed.'], new Set(['S1']))).toBe(false);
    expect(solLedgerUnread(['Sol verdict: approved (no findings).'], new Set())).toBe(false);
    expect(namesSolRounds('Reviewed with sol-loop: 2 rounds with a model.')).toBe(true);
    expect(namesSolRounds('## Review (sol-loop, level 2)')).toBe(true);
    expect(namesSolRounds('Reviewed with sol-loop: 0 rounds.')).toBe(false);
  });

  test('reads the review line under the new name astra-loop too', () => {
    expect(namesSolRounds('Reviewed with astra-loop: 2 rounds with a model.')).toBe(true);
    expect(namesSolRounds('## Review (astra-loop, level 2)')).toBe(true);
    expect(namesSolRounds('Reviewed with astra-loop: 0 rounds.')).toBe(false);
  });
});
