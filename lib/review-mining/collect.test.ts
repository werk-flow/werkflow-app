// The collector over a fake GitHub: rows from every source, the summary's counts and unread
// ledgers, and the refusal to spend the shared REST budget (lib/review-mining/collect.ts).
import { describe, expect, test } from 'bun:test';

import { collectFindings, windowEnding } from './collect';
import type { ClosedPull, ReviewSourceReader } from './github';

const RABBIT = 'coderabbitai[bot]';

function pull(number: number, body: string): ClosedPull {
  return {
    number,
    state: 'merged',
    closedAt: '2026-11-20T00:00:00.000Z',
    body,
    url: `https://example.test/pull/${number}`,
  };
}

function fakeReader(pulls: ClosedPull[], remaining = 5000): ReviewSourceReader & { threadReads: number[] } {
  const threadReads: number[] = [];
  return {
    threadReads,
    closedPulls: () => Promise.resolve(pulls),
    reviewComments: (pr) =>
      Promise.resolve(
        pr === 1
          ? [
              {
                id: 10,
                inReplyToId: null,
                author: RABBIT,
                body: '**Major** · **Correctness**\n\n**The reader drops a page.**',
                path: 'lib/a.ts',
                line: 3,
                url: 'https://example.test/c/10',
                createdAt: '2026-11-19T00:00:00Z',
              },
              {
                id: 11,
                inReplyToId: 10,
                author: 'someone',
                body: 'Declined: the list has one page.',
                path: 'lib/a.ts',
                line: 3,
                url: 'https://example.test/c/11',
                createdAt: '2026-11-19T01:00:00Z',
              },
            ]
          : [],
      ),
    reviews: () => Promise.resolve([]),
    issueComments: (pr) =>
      Promise.resolve(
        pr === 2
          ? [
              { author: 'someone', body: 'S2 [nit] fixed: renamed.', createdAt: '2026-11-19T00:00:00Z' },
              {
                author: 'github-actions[bot]',
                body: 'S3 [nit] fixed: a bot line.',
                createdAt: '2026-11-19T00:00:00Z',
              },
            ]
          : [],
      ),
    resolvedRoots: (pr) => {
      threadReads.push(pr);
      return Promise.resolve(new Map([[10, true]]));
    },
    restBudget: () => Promise.resolve({ remaining, resetsAt: '2026-11-20T01:00:00.000Z' }),
  };
}

const WINDOW = windowEnding('2026-12-04', 30);

describe('windowEnding', () => {
  test('ends at the start of the day, UTC, and reaches back the given days', () => {
    expect(WINDOW.until.toISOString()).toBe('2026-12-04T00:00:00.000Z');
    expect(WINDOW.since.toISOString()).toBe('2026-11-04T00:00:00.000Z');
  });

  test('refuses a date or a day count it cannot read', () => {
    expect(() => windowEnding('04.12.2026', 30)).toThrow('Not a date');
    expect(() => windowEnding('2026-12-04', 0)).toThrow('Not a number of days');
  });
});

describe('collectFindings', () => {
  const pulls = [
    pull(1, 'Review level: 1, because tests.'),
    pull(2, 'Reviewed with sol-loop: 1 round with a model.\n\n- S1 [should] fixed in 1a2b3c4d5: the guard.'),
    pull(3, 'Reviewed with sol-loop: 2 rounds with a model. Round 1 found two nits, both fixed.'),
    pull(4, 'Reviewed with sol-loop: 1 round with a model. Sol verdict: approved (no findings).'),
  ];

  test('reads every source, counts by disposition and lists ledgers no rule read', async () => {
    const reader = fakeReader(pulls);
    const { rows, summary } = await collectFindings(reader, WINDOW);
    expect(
      rows.map(({ pr, source, findingId, disposition }) => `${pr} ${source} ${findingId} ${disposition}`),
    ).toEqual(['1 coderabbit coderabbit-10 declined', '2 sol S1 fixed', '2 sol S2 fixed']);
    expect(summary).toMatchObject({
      pulls: 4,
      findings: 3,
      kept: 2,
      solLedgersUnread: [3],
      bySource: { coderabbit: { declined: 1 }, sol: { fixed: 2 } },
    });
    expect(reader.threadReads).toEqual([1]);
  });

  test('refuses to start when the run would leave too little REST budget', async () => {
    const reader = fakeReader(pulls, 400);
    await expect(collectFindings(reader, WINDOW)).rejects.toThrow(
      'start again after 2026-11-20T01:00:00.000Z',
    );
  });
});
