// A vendor's inline threads and review-body findings become rows with the author's disposition
// (lib/review-mining/vendor-findings.ts). Every text here is made up.
import { describe, expect, test } from 'bun:test';

import type { FindingRow } from './finding';
import * as vendor from './vendor-findings';

const CONTEXT = { pr: 7, prState: 'merged' } as const;
const RABBIT = 'coderabbitai[bot]';
const finding = (headline: string): string => `**Minor** · **Correctness**\n\n**${headline}**\n\nWhy.`;
/** A row as one line: every field but the PR context. */
const asLine = (row: FindingRow): string =>
  `${row.source} ${row.findingId} ${row.severity} ${row.file}:${row.line} ${row.disposition} ` +
  `${row.threadResolved} ${row.fixCommit} ${row.url} | ${row.claim}`;

function comment(
  id: number,
  author: string,
  body: string,
  inReplyToId: number | null = null,
): vendor.ReviewComment {
  const createdAt = `2026-11-20T10:00:${String(id).padStart(2, '0')}Z`;
  return { id, inReplyToId, author, body, path: 'lib/a.ts', line: 12, url: `c/${id}`, createdAt };
}

const inline = (comments: vendor.ReviewComment[], resolved: Array<[number, boolean]>): string[] =>
  vendor.inlineVendorFindings(CONTEXT, comments, new Map(resolved)).map(asLine);

describe('vendorOf', () => {
  test('names the two review vendors and nobody else', () => {
    const accounts = ['coderabbitai[bot]', 'greptile-apps[bot]', 'github-actions[bot]', 'someone'];
    expect(accounts.map(vendor.vendorOf)).toEqual(['coderabbit', 'greptile', null, null]);
  });
});

describe('inlineVendorFindings', () => {
  test('takes the last answer that reads, with the commit it names', () => {
    const thread = [
      comment(1, RABBIT, finding('The save drops the revision.')),
      comment(2, 'someone', 'Fixed in 1a2b3c4d5.', 1),
      comment(3, RABBIT, 'Declined? No, thanks for the fix.', 1),
      comment(4, 'someone', 'Thanks, the PR body lists the test.', 1),
    ];
    expect(inline(thread, [[1, true]])).toEqual([
      'coderabbit coderabbit-1 minor lib/a.ts:12 fixed true 1a2b3c4d5 c/1 | The save drops the revision.',
    ]);
  });

  test('reads the vendor mark when no person answered', () => {
    const marked = comment(5, RABBIT, `${finding('X.')}\n\n✅ Addressed in commits 9f8e7d6c5 to 1a2b3c4d5`);
    const [line] = inline([marked], [[5, true]]);
    expect(line).toBe('coderabbit coderabbit-5 minor lib/a.ts:12 fixed true 9f8e7d6c5 c/5 | X.');
  });

  test('an unanswered thread is open while unresolved, unknown once resolved; people and other bots start none', () => {
    const comments = [
      comment(6, RABBIT, finding('A.')),
      comment(7, RABBIT, finding('B.')),
      comment(8, 'someone', 'A note.'),
      comment(9, 'github-actions[bot]', 'x'),
    ];
    const lines = inline(comments, [
      [6, false],
      [7, true],
    ]);
    expect(lines.map((line) => line.split(' ')[4])).toEqual(['open', 'unknown']);
  });
});

describe('bodyVendorFindings', () => {
  const body = [
    '## Actionable comments',
    '<li><a href="https://example.test/blob/lib/a.ts#L1">An inline finding, listed again.</a></li>',
    '<details>',
    '<summary>Additional comments: 2</summary><blockquote>',
    '<details>',
    '<summary>app/(app)/jobs/[id]/b.tsx-64-64: 1</summary><blockquote>',
    '',
    '`64-64`: **Minor** · **Accessibility**',
    '',
    '**The field is not marked required.**',
    '',
    '</blockquote></details>',
    '<details>',
    '<summary>lib/c.ts (1)</summary><blockquote>',
    '`10-14`: **Trivial** · **Style**',
    '**Name the constant.**',
    '</blockquote></details>',
    '</blockquote></details>',
    '- Line 73: a prompt line that is no finding',
  ].join('\n');

  test('reads each body finding with its file and first line, once across reviews; a person writes none', () => {
    const review = { id: 40, author: RABBIT, body, url: 'r/40' };
    const rows = vendor.bodyVendorFindings(CONTEXT, [review, { ...review, id: 41 }]);
    expect(rows.map(asLine)).toEqual([
      'coderabbit coderabbit-review-40-1 minor app/(app)/jobs/[id]/b.tsx:64 unknown null null r/40 | The field is not marked required.',
      'coderabbit coderabbit-review-40-2 trivial lib/c.ts:10 unknown null null r/40 | Name the constant.',
    ]);
    expect(vendor.unreadVendorBodies([review])).toEqual([]);
    expect(vendor.bodyVendorFindings(CONTEXT, [{ ...review, author: 'someone' }])).toEqual([]);
  });

  test("reads Greptile's numbered findings and flags a body that announces more", () => {
    const greptile = [
      '<details open><summary><h3>Additional Comments (3)</h3></summary>',
      '',
      '1. `lib/a.ts`, line 43-55 ([link](/blob/lib/a.ts#L43))',
      '',
      '   **logic:** the loop skips the last page',
      '',
      '2. `lib/b.ts`, line 7 ([link](/blob/lib/b.ts#L7))',
      '   **style:** trailing blank lines',
      '3. `lib/b.ts`, line 7 ([link](/blob/lib/b.ts#L7))',
      '   **style:** trailing blank lines',
      '</details>',
    ].join('\n');
    const review = { id: 50, author: 'greptile-apps[bot]', body: greptile, url: 'r' };
    const rows = vendor.bodyVendorFindings(CONTEXT, [review]);
    expect(rows.map((row) => `${row.file}:${row.line} ${row.claim}`)).toEqual([
      'lib/a.ts:43 logic: the loop skips the last page',
      'lib/b.ts:7 style: trailing blank lines',
      'lib/b.ts:7 style: trailing blank lines',
    ]);
    const announcesFour = { ...review, body: greptile.replace('(3)', '(4)'), url: 'r2' };
    expect(vendor.unreadVendorBodies([review, announcesFour])).toEqual(['r2']);
  });
});
