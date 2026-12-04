// The closed-PR list reads to the first page that ends before the window and fails past its page
// cap instead of returning a partial list (lib/review-mining/github.ts).
import { describe, expect, test } from 'bun:test';

import { ghReader } from './github';

const SINCE = new Date('2026-11-04T00:00:00Z');
const UNTIL = new Date('2026-12-04T00:00:00Z');

const ITEM = { body: null, html_url: 'u' };
/** A closed-list item; `closedAt` null is an open PR. */
function closed(number: number, closedAt: string | null, updatedAt: string, mergedAt?: string): unknown {
  return { ...ITEM, number, merged_at: mergedAt ?? null, closed_at: closedAt, updated_at: updatedAt };
}

type Reader = ReturnType<typeof ghReader>;

/** A reader whose `gh api` answers the closed list's pages; it records the pages asked for. */
function readerOver(pageAt: (page: number) => unknown[]): { reader: Reader; asked: number[] } {
  const asked: number[] = [];
  const reader = ghReader('owner/name', (args) => {
    const page = Number(/[?&]page=(\d+)/.exec(args[0] ?? '')?.[1]);
    asked.push(page);
    return Promise.resolve(pageAt(page));
  });
  return { reader, asked };
}

describe('closedPulls', () => {
  test('keeps PRs closed inside the window and stops after the page that ends before it', async () => {
    const pages: unknown[][] = [
      [
        closed(5, '2026-12-04T00:00:00Z', '2026-12-04T01:00:00Z'),
        closed(4, '2026-12-01T00:00:00Z', '2026-12-03T00:00:00Z', '2026-12-01T00:00:00Z'),
      ],
      [
        closed(3, '2026-11-04T00:00:00Z', '2026-11-05T00:00:00Z'),
        closed(2, '2026-10-01T00:00:00Z', '2026-11-03T00:00:00Z'),
      ],
      [closed(1, '2026-11-10T00:00:00Z', '2026-11-10T00:00:00Z')],
    ];
    const { reader, asked } = readerOver((page) => pages[page - 1] ?? []);
    const pulls = await reader.closedPulls(SINCE, UNTIL);
    expect(pulls.map(({ number, state }) => `${number} ${state}`)).toEqual(['4 merged', '3 closed']);
    expect(asked).toEqual([1, 2, 1, 2]);
  });

  test('stops on an empty page', async () => {
    expect(await readerOver(() => []).reader.closedPulls(SINCE, UNTIL)).toEqual([]);
  });

  test('reads again until two passes agree, past a shift that repeats a PR or one that skips it', async () => {
    const recent = (number: number): unknown =>
      closed(number, '2026-11-20T00:00:00Z', '2026-12-02T00:00:00Z');
    const old = closed(2, '2026-10-01T00:00:00Z', '2026-11-01T00:00:00Z');
    const passes: unknown[][][] = [
      [
        [recent(5), recent(4)],
        [recent(4), old],
      ], // PR 4 read twice: the pass is void
      [[recent(5)], [old]], // PR 3 reopened during the pass and was skipped
      [[recent(5), recent(3)], [old]],
      [[recent(3), recent(5)], [old]],
    ];
    const { reader } = readerOver((page) => {
      const answer = passes[0]?.[page - 1] ?? [];
      if (page === passes[0]?.length) passes.shift();
      return answer;
    });
    expect((await reader.closedPulls(SINCE, UNTIL)).map((pull) => pull.number)).toEqual([3, 5]);
  });

  test('fails at the page cap instead of returning what it read', async () => {
    const { reader } = readerOver((page) => [closed(page, '2026-11-20T00:00:00Z', '2026-12-01T00:00:00Z')]);
    await expect(reader.closedPulls(SINCE, UNTIL)).rejects.toThrow('shorten the window');
  });
});
