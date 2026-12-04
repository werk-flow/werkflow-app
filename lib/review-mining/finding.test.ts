// How the collector reads an answer's disposition, a fix commit, and a vendor finding's severity
// and headline (lib/review-mining/finding.ts). Every text here is made up.
import { describe, expect, test } from 'bun:test';

import { commitNamedIn, type Disposition, dispositionOf, vendorClaim, vendorSeverity } from './finding';

describe('dispositionOf', () => {
  test.each<[string, Disposition]>([
    ['Fixed in 1a2b3c4d5. The form now sends its revision.', 'fixed'],
    ['> [!NOTE]\n> 🤖 **An agent responding on behalf of someone**\n\nFixed in 1a2b3c4d5.', 'fixed'],
    ['fixed: one write per action', 'fixed'],
    ['S3 [nit], declined: the path never takes a query.', 'declined'],
    ['Declined, with a reason. The table is small.', 'declined'],
    ['Not a bug: the lock is taken by the caller.', 'declined'],
    ['Not accepted: this is a false positive.', 'declined'],
    ['S2 and S4 resolved at Tier 2.', 'accepted'],
    ['partly: the cap stays with the lead', 'accepted'],
    ['blocker: fixed in 1a2b3c4d5 with a boundary test', 'fixed'],
    ['round 2 found it again; disputed with the lead', 'declined'],
    ['The cap was not fixed here; it is out of scope', 'declined'],
  ])('%s reads as %s', (text, expected) => {
    expect(dispositionOf(text)).toBe(expected);
  });

  test('an answer without an outcome word reads as nothing', () => {
    expect(dispositionOf('The message now says to recount.')).toBeNull();
    expect(dispositionOf('Still open: the fixed column defaults to null.')).toBeNull();
  });
});

describe('commitNamedIn', () => {
  test('takes the first hash with letters and digits', () => {
    expect(commitNamedIn('Fixed in `1A2B3C4D5`, then 9f8e7d6c5.')).toBe('1a2b3c4d5');
  });

  test('ignores plain numbers, words and hashes inside paths', () => {
    expect(commitNamedIn('Took 1234567 ms; see deadbeef and runs/1a2b3c4d5e')).toBeNull();
  });
});

describe('vendor finding text', () => {
  const finding = [
    '<!-- vendor-generated -->',
    '',
    '**<picture><img src="x.svg" alt=""></picture> Major** · **Functional Correctness** · **Quick win**',
    '',
    '<picture><img src="warn.svg"></picture> **Unverified finding**',
    '',
    '**A stale form can overwrite a newer save.**',
    '',
    'Details that explain the claim.',
    '<details><summary>Prompt</summary>Fix it.</details>',
  ].join('\n');

  test('reads the severity label', () => {
    expect(vendorSeverity(finding)).toBe('major');
    expect(vendorSeverity('**P1** A badge on the first line')).toBe('p1');
    expect(vendorSeverity('No label at all.')).toBeNull();
  });

  test('takes the bold headline, not the severity line or a label', () => {
    expect(vendorClaim(finding)).toBe('A stale form can overwrite a newer save.');
  });

  test('skips a security category above its reachability block', () => {
    const security =
      '**Major** · **Security**\n\n**Credential Exposure**\n\n**Reachability:** Internal\n**CWE:** x\n\n**A child process can send the token elsewhere.**';
    expect(vendorClaim(security)).toBe('A child process can send the token elsewhere.');
  });

  test('falls back to the first ordinary line', () => {
    expect(vendorClaim('<!-- x -->\nThe reader drops a page.\nMore.')).toBe('The reader drops a page.');
  });
});
