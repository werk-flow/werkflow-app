import { expect, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';

import {
  readCompleteRows,
  BATCH_CONCURRENCY,
  ID_BATCH_SIZE,
  LIST_ROW_CAP,
  readAllRows,
  readInBatches,
  inFilterLength,
  ROW_PAGE_SIZE,
  TEXT_BATCH_LENGTH,
} from './query-batches';

test("ids are deduplicated and chunked below the gateway's query-string limit", async () => {
  const chunks: Array<readonly string[]> = [];
  const read = async (batch: readonly string[]) => {
    chunks.push(batch);
    return { data: [], error: null };
  };
  await readInBatches(
    Array.from({ length: 360 }, (_, index) => `id-${index % 250}`),
    read,
  );
  expect(chunks).toHaveLength(3);
  expect(chunks.flat()).toHaveLength(250);
  expect(chunks.every((chunk) => chunk.length <= ID_BATCH_SIZE)).toBe(true);
  await readInBatches([], read);
  expect(chunks).toHaveLength(3);
  await expect(readInBatches(['a'], read, 0)).rejects.toThrow();
});

test('free text is batched by its encoded length, so 100 article numbers of 100 characters never form one long query', async () => {
  const values = Array.from(
    { length: 100 },
    (_, index) => `${String(index).padStart(3, '0')}/Ä,(${'x'.repeat(93)}`,
  );
  const batches: string[][] = [];
  const result = await readInBatches(
    [...values, values[0] ?? ''],
    async (batch) => {
      batches.push([...batch]);
      return { data: [...batch], error: null };
    },
    'text',
  );

  expect(result.data).toEqual(values);
  expect(batches.length).toBeGreaterThan(1);
  for (const batch of batches) {
    expect(batch.reduce((length, value) => length + inFilterLength(value), 0)).toBeLessThanOrEqual(
      TEXT_BATCH_LENGTH,
    );
  }
});

test('a free-text batch stays within its budget as postgrest-js serializes the in filter', async () => {
  const urls: URL[] = [];
  const request: typeof fetch = Object.assign(
    async (input: Parameters<typeof fetch>[0]): Promise<Response> => {
      urls.push(new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url));
      return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => {} },
  );
  const client = createClient<Database, 'public'>('http://127.0.0.1:54321', 'isolated-test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: request },
  });
  // Parentheses are one character each in encodeURIComponent and three in URLSearchParams.
  const values = Array.from(
    { length: 100 },
    (_, index) => `${String(index).padStart(3, '0')}${'('.repeat(97)}`,
  );

  const result = await readInBatches(
    values,
    (batch) => client.from('inventory_item_suppliers').select('id').in('supplier_article_number', batch),
    'text',
  );

  expect(result.error).toBeNull();
  expect(urls.length).toBeGreaterThan(1);
  for (const url of urls) {
    const filter = url.search
      .slice(1)
      .split('&')
      .find((part) => part.startsWith('supplier_article_number='));
    expect(filter?.slice('supplier_article_number='.length).length).toBeLessThanOrEqual(
      TEXT_BATCH_LENGTH + 'in.%28%29'.length,
    );
  }
});

test('free text with a quote or backslash comes alone, since an in list does not escape it', async () => {
  const batches: string[][] = [];
  await readInBatches(
    ['NR-1', 'A,"B', 'NR-2', 'C\\D'],
    async (batch) => {
      batches.push([...batch]);
      return { data: [], error: null };
    },
    'text',
  );

  expect(batches).toEqual([['A,"B'], ['C\\D'], ['NR-1', 'NR-2']]);
});

test('batched reads concatenate rows and keep the first error', async () => {
  const calls: number[] = [];
  const ok = await readInBatches(
    Array.from({ length: 205 }, (_, index) => `id-${index}`),
    async (batch) => {
      calls.push(batch.length);
      return { data: batch.map((id) => ({ id })), error: null };
    },
  );
  expect(calls).toEqual([100, 100, 5]);
  expect(ok.data).toHaveLength(205);
  expect(ok.error).toBeNull();

  const failed = await readInBatches(
    ['a', 'b'],
    async (batch) =>
      batch[0] === 'b'
        ? { data: null, error: { message: 'URI too long' } }
        : { data: [{ id: 'a' }], error: null },
    1,
  );
  expect(failed).toEqual({ data: [], error: { message: 'URI too long' } });
});

test('a batch that fills the response limit fails instead of losing the rows behind it', async () => {
  const batches: string[] = [];
  const cut = await readInBatches(
    ['short', 'full', 'later'],
    async ([id = '']) => {
      batches.push(id);
      return { data: Array.from({ length: id === 'full' ? ROW_PAGE_SIZE : 1 }, () => ({ id })), error: null };
    },
    1,
  );
  expect(batches).toEqual(['short', 'full', 'later']);
  expect(cut.data).toEqual([]);
  expect(cut.error).toMatchObject({ code: 'row_overflow' });

  const longest = await readInBatches(['a'], async () => ({
    data: Array.from({ length: ROW_PAGE_SIZE - 1 }, (_, index) => ({ index })),
    error: null,
  }));
  expect(longest.error).toBeNull();
  expect(longest.data).toHaveLength(ROW_PAGE_SIZE - 1);
});

test('a batch paged to its end may hold exactly the response limit', async () => {
  const rows = Array.from({ length: ROW_PAGE_SIZE }, (_, index) => ({ index }));
  const paged = await readInBatches(['a'], () =>
    readCompleteRows(
      async (from, to) => ({ data: rows.slice(from, to + 1), error: null }),
      2 * ROW_PAGE_SIZE,
    ),
  );
  expect(paged).toEqual({ data: rows, error: null });
});

test('batched reads keep at most BATCH_CONCURRENCY requests in flight', async () => {
  let inFlight = 0;
  let peak = 0;
  const ids = Array.from({ length: 2_500 }, (_, index) => `id-${index}`);
  const result = await readInBatches(ids, async (batch) => {
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((resolve) => setImmediate(resolve));
    inFlight -= 1;
    return { data: batch.map((id) => ({ id })), error: null };
  });
  expect(result.data.map((row) => row.id)).toEqual(ids);
  expect(peak).toBe(BATCH_CONCURRENCY);
});

test('complete reads page at the response cap and stop at the first short page', async () => {
  const total = 2_500;
  const pages: Array<[number, number]> = [];
  const result = await readAllRows(
    async (from, to) => {
      pages.push([from, to]);
      return {
        data: Array.from({ length: Math.max(0, Math.min(to, total - 1) - from + 1) }, (_, index) => ({
          id: from + index,
        })),
        error: null,
      };
    },
    { cap: 5_000 },
  );
  expect(pages).toEqual([
    [0, 999],
    [1000, 1999],
    [2000, 2999],
  ]);
  expect(result.data).toHaveLength(total);
  expect(result.overflow).toBe(false);
});

test('a complete read reports overflow instead of silently truncating, and keeps the first error', async () => {
  const overflow = await readAllRows(
    async (from) => ({
      data: Array.from({ length: ROW_PAGE_SIZE }, (_, index) => ({ id: from + index })),
      error: null,
    }),
    { cap: 2_000 },
  );
  expect(overflow).toEqual({ data: [], error: null, overflow: true });
  const failed = await readAllRows(async () => ({ data: null, error: { message: 'boom' } }), { cap: 10 });
  expect(failed).toEqual({ data: [], error: { message: 'boom' }, overflow: false });
  await expect(readAllRows(async () => ({ data: [], error: null }), { cap: 0 })).rejects.toThrow();
});

test('a page without rows and without an error fails the read, and an empty list does not', async () => {
  const full = Array.from({ length: ROW_PAGE_SIZE }, (_, id) => ({ id }));
  const missingFrom = (first: number) => async (from: number) => ({
    data: from >= first ? null : full,
    error: null,
  });
  for (const first of [0, ROW_PAGE_SIZE]) {
    const read = await readAllRows(missingFrom(first), { cap: LIST_ROW_CAP });
    expect(read).toMatchObject({ data: [], error: { code: 'missing_page' }, overflow: false });
    const complete = await readCompleteRows(missingFrom(first), LIST_ROW_CAP);
    expect(complete).toMatchObject({ data: [], error: { code: 'missing_page' } });
  }
  expect(await readCompleteRows(async () => ({ data: [], error: null }), LIST_ROW_CAP)).toEqual({
    data: [],
    error: null,
    complete: true,
  });
  const batched = await readInBatches(
    ['a', 'b'],
    async ([id = '']) => ({ data: id === 'b' ? null : [{ id }], error: null }),
    1,
  );
  expect(batched).toMatchObject({ data: [], error: { code: 'missing_page' } });
});

test('supabase-js answers an empty 404 with neither rows nor an error', async () => {
  const request: typeof fetch = Object.assign(async () => new Response('', { status: 404 }), {
    preconnect: () => {},
  });
  const client = createClient<Database, 'public'>('http://127.0.0.1:54321', 'isolated-test-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: request },
  });
  const read = await readCompleteRows(
    (from, to) => client.from('jobs').select('id').order('id').range(from, to),
    LIST_ROW_CAP,
  );
  expect(read).toMatchObject({ data: [], error: { code: 'missing_page' } });
});

test('complete readers expose overflow as failure instead of returning a partial set', async () => {
  const rows = Array.from({ length: 1105 }, (_, id) => ({ id }));
  const read = (from: number, to: number) => Promise.resolve({ data: rows.slice(from, to + 1), error: null });
  const complete = await readCompleteRows(read, 1200);
  expect(complete.data).toHaveLength(1105);
  expect(complete.error).toBeNull();
  const overflow = await readCompleteRows(read, 1000);
  expect(overflow.data).toEqual([]);
  expect(overflow.error).toMatchObject({ code: 'row_overflow' });
});
