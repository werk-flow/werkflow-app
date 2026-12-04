// A vendor's inline threads and review-body findings become rows with the author's disposition
// (lib/review-mining/vendor-findings.ts). Every text here is made up.
import { describe, expect, test } from 'bun:test';

import { bodyVendorFindings, inlineVendorFindings, type ReviewComment, vendorOf } from './vendor-findings';

const CONTEXT = { pr: 7, prState: 'merged' } as const;
const RABBIT = 'coderabbitai[bot]';

function comment(
  fields: Partial<ReviewComment> & Pick<ReviewComment, 'id' | 'author' | 'body'>,
): ReviewComment {
  return {
    inReplyToId: null,
    path: 'lib/a.ts',
    line: 12,
    url: `https://example.test/c/${fields.id}`,
    createdAt: `2026-11-20T10:00:${String(fields.id).padStart(2, '0')}Z`,
    ...fields,
  };
}

const finding = (headline: string): string =>
  `**Minor** · **Correctness**\n\n**${headline}**\n\nWhy it matters.`;

describe('vendorOf', () => {
  test('names the two review vendors and nobody else', () => {
    expect(vendorOf(RABBIT)).toBe('coderabbit');
    expect(vendorOf('greptile-apps[bot]')).toBe('greptile');
    expect(vendorOf('github-actions[bot]')).toBeNull();
    expect(vendorOf('someone')).toBeNull();
  });
});

describe('inlineVendorFindings', () => {
  test('takes the last answer that reads, with the commit it names', () => {
    const rows = inlineVendorFindings(
      CONTEXT,
      [
        comment({ id: 1, author: RABBIT, body: finding('The save drops the revision.') }),
        comment({ id: 2, author: 'someone', inReplyToId: 1, body: 'Fixed in 1a2b3c4d5.' }),
        comment({ id: 3, author: RABBIT, inReplyToId: 1, body: 'Declined? No, thanks for the fix.' }),
        comment({ id: 4, author: 'someone', inReplyToId: 1, body: 'Thanks, the PR body lists the test.' }),
      ],
      new Map([[1, true]]),
    );
    expect(rows).toEqual([
      {
        ...CONTEXT,
        source: 'coderabbit',
        findingId: 'coderabbit-1',
        severity: 'minor',
        file: 'lib/a.ts',
        line: 12,
        claim: 'The save drops the revision.',
        disposition: 'fixed',
        threadResolved: true,
        fixCommit: '1a2b3c4d5',
        url: 'https://example.test/c/1',
      },
    ]);
  });

  test('reads the vendor mark when no person answered', () => {
    const [row] = inlineVendorFindings(
      CONTEXT,
      [
        comment({
          id: 5,
          author: RABBIT,
          body: `${finding('X.')}\n\n✅ Addressed in commits 9f8e7d6c5 to 1a2b3c4d5`,
        }),
      ],
      new Map([[5, true]]),
    );
    expect(row).toMatchObject({ disposition: 'fixed', fixCommit: '9f8e7d6c5' });
  });

  test('an unanswered thread is open while unresolved and unknown once resolved', () => {
    const comments = [
      comment({ id: 6, author: RABBIT, body: finding('A.') }),
      comment({ id: 7, author: RABBIT, body: finding('B.') }),
    ];
    const rows = inlineVendorFindings(
      CONTEXT,
      comments,
      new Map([
        [6, false],
        [7, true],
      ]),
    );
    expect(rows.map((row) => row.disposition)).toEqual(['open', 'unknown']);
  });

  test('skips threads a person or another bot started', () => {
    const rows = inlineVendorFindings(
      CONTEXT,
      [
        comment({ id: 8, author: 'someone', body: 'A note.' }),
        comment({ id: 9, author: 'github-actions[bot]', body: 'x' }),
      ],
      new Map(),
    );
    expect(rows).toEqual([]);
  });
});

describe('bodyVendorFindings', () => {
  const body = [
    '## Actionable comments',
    '<li><a href="https://example.test/blob/lib/a.ts#L1">An inline finding, listed again.</a></li>',
    '<details>',
    '<summary>Additional comments: 2</summary><blockquote>',
    '<details>',
    '<summary>components/b.tsx-64-64: 1</summary><blockquote>',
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

  test('reads each body finding with its file and first line, once across reviews', () => {
    const review = { id: 40, author: RABBIT, body, url: 'https://example.test/r/40' };
    const rows = bodyVendorFindings(CONTEXT, [review, { ...review, id: 41 }]);
    expect(
      rows.map(({ findingId, file, line, severity, claim, disposition }) => ({
        findingId,
        file,
        line,
        severity,
        claim,
        disposition,
      })),
    ).toEqual([
      {
        findingId: 'coderabbit-review-40-1',
        file: 'components/b.tsx',
        line: 64,
        severity: 'minor',
        claim: 'The field is not marked required.',
        disposition: 'unknown',
      },
      {
        findingId: 'coderabbit-review-40-2',
        file: 'lib/c.ts',
        line: 10,
        severity: 'trivial',
        claim: 'Name the constant.',
        disposition: 'unknown',
      },
    ]);
  });

  test("ignores a person's review body", () => {
    expect(bodyVendorFindings(CONTEXT, [{ id: 1, author: 'someone', body, url: 'u' }])).toEqual([]);
  });
});
