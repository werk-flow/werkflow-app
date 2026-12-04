// The closed-PR list reads to the first page that ends before the window and fails past its page
// cap instead of returning a partial list (lib/review-mining/github.ts).
import { describe, expect, test } from 'bun:test';

import { readClosedPulls } from './github';

const SINCE = new Date('2026-11-04T00:00:00Z');
const UNTIL = new Date('2026-12-04T00:00:00Z');

function closed(
  number: number,
  closedAt: string | null,
  updatedAt: string,
  mergedAt: string | null = null,
): unknown {
  return {
    number,
    merged_at: mergedAt,
    closed_at: closedAt,
    updated_at: updatedAt,
    body: null,
    html_url: `https://example.test/pull/${number}`,
  };
}

describe('readClosedPulls', () => {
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
    const asked: number[] = [];
    const pulls = await readClosedPulls(
      (page) => {
        asked.push(page);
        return Promise.resolve(pages[page - 1] ?? []);
      },
      SINCE,
      UNTIL,
    );
    expect(pulls.map(({ number, state }) => `${number} ${state}`)).toEqual(['4 merged', '3 closed']);
    expect(asked).toEqual([1, 2]);
  });

  test('stops on an empty page', async () => {
    expect(await readClosedPulls(() => Promise.resolve([]), SINCE, UNTIL)).toEqual([]);
  });

  test('fails at the page cap instead of returning what it read', async () => {
    const page = [closed(9, '2026-11-20T00:00:00Z', '2026-12-01T00:00:00Z')];
    await expect(readClosedPulls(() => Promise.resolve(page), SINCE, UNTIL)).rejects.toThrow(
      'shorten the window',
    );
  });
});
