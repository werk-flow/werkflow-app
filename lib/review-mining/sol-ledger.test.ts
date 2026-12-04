// The sol-loop ledger reader: tables with differing columns, list lines, grouped lists and round
// comments (lib/review-mining/sol-ledger.ts). Every text here is made up.
import { describe, expect, test } from 'bun:test';

import { namesSolFindings, solFindings } from './sol-ledger';

const CONTEXT = { pr: 9, prState: 'merged' } as const;
const URL = 'https://example.test/pull/9';

const read = (...texts: string[]): Array<Record<string, unknown>> =>
  solFindings(CONTEXT, URL, texts).map(({ findingId, severity, claim, disposition, fixCommit }) => ({
    findingId,
    severity,
    claim,
    disposition,
    fixCommit,
  }));

describe('solFindings', () => {
  test('reads a table whose finding has its own column', () => {
    const body = [
      '| Id | Round | Severity | Finding | Outcome |',
      '| --- | --- | --- | --- | --- |',
      '| S1 | 1 | blocker | A stale form wins | Fixed in 1a2b3c4d5: compared under the lock |',
      '| S2 | 2 | nit | Unused field | Declined: the issue names it |',
    ].join('\n');
    expect(read(body)).toEqual([
      {
        findingId: 'S1',
        severity: 'blocker',
        claim: 'A stale form wins',
        disposition: 'fixed',
        fixCommit: '1a2b3c4d5',
      },
      { findingId: 'S2', severity: 'nit', claim: 'Unused field', disposition: 'declined', fixCommit: null },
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
      {
        findingId: 'S1',
        severity: 'should',
        claim: 'a capture passes before its image decoded',
        disposition: 'fixed',
        fixCommit: null,
      },
      {
        findingId: 'S3',
        severity: 'blocker',
        claim: 'fixed: two actions, one write each',
        disposition: 'fixed',
        fixCommit: null,
      },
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

  test('reads list lines, several ids on one line, and bold ids', () => {
    const body = [
      '- S1 [nit], declined: a read could start before the delete.',
      '- S3 blocker (a migration breaks the old build): fixed by deferring the check.',
      '- S2 and S4 resolved at Tier 2.',
      '**S5:** a broken link after a rename.',
    ].join('\n');
    expect(
      read(body).map(({ findingId, severity, disposition }) => ({ findingId, severity, disposition })),
    ).toEqual([
      { findingId: 'S1', severity: 'nit', disposition: 'declined' },
      { findingId: 'S2', severity: null, disposition: 'accepted' },
      { findingId: 'S3', severity: 'blocker', disposition: 'fixed' },
      { findingId: 'S4', severity: null, disposition: 'accepted' },
      { findingId: 'S5', severity: null, disposition: 'unknown' },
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
    expect(read(body).map(({ findingId, disposition }) => ({ findingId, disposition }))).toEqual([
      { findingId: 'S1', disposition: 'fixed' },
      { findingId: 'S2', disposition: 'fixed' },
      { findingId: 'S3', disposition: 'declined' },
      { findingId: 'S4', disposition: 'declined' },
      { findingId: 'S5', disposition: 'unknown' },
    ]);
  });

  test('a table row wins over a list line, and a comment fills an id the body lacks', () => {
    const body = [
      '| Id | Severity | Outcome |',
      '| --- | --- | --- |',
      '| S1 | should | Fixed in 1a2b3c4d5 |',
    ].join('\n');
    const comment = 'S1 [should] declined: wrong.\nS2 [nit] fixed: renamed the helper.';
    expect(
      read(body, comment).map(({ findingId, severity, disposition }) => ({
        findingId,
        severity,
        disposition,
      })),
    ).toEqual([
      { findingId: 'S1', severity: 'should', disposition: 'fixed' },
      { findingId: 'S2', severity: 'nit', disposition: 'fixed' },
    ]);
  });
});

describe('namesSolFindings', () => {
  test('needs the sol-loop line and a finding', () => {
    expect(namesSolFindings('Reviewed with sol-loop: 2 rounds with a model.\n\n- S1 fixed.')).toBe(true);
    expect(
      namesSolFindings('Reviewed with sol-loop: 2 rounds with a model. Round 1 found two nits, both fixed.'),
    ).toBe(true);
    expect(
      namesSolFindings('Reviewed with sol-loop: 1 round with a model. Sol verdict: approved (no findings).'),
    ).toBe(false);
    expect(namesSolFindings('Reviewed with sol-loop: 0 rounds. S1 is a name.')).toBe(false);
    expect(namesSolFindings('Review level: 0, because docs. Two nits.')).toBe(false);
  });
});
