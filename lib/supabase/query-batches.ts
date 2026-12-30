import type { PostgrestError } from '@supabase/supabase-js';

/**
 * Bounded id-list reads. PostgREST receives `.in('id', ids)`
 * as a GET query string; the API gateway rejects long ones ("URI too long"),
 * which a typical calendar window reaches. A batch of 100 UUIDs is about
 * 3.7 KB and stays under that limit. The batching tests build their
 * boundary inputs from this constant.
 * @internal
 */
export const ID_BATCH_SIZE = 100;

function chunkIds(ids: readonly string[], size = ID_BATCH_SIZE): string[][] {
  if (!Number.isInteger(size) || size < 1) throw new Error('A batch size must be a positive integer.');
  const unique = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let index = 0; index < unique.length; index += size) {
    chunks.push(unique.slice(index, index + size));
  }
  return chunks;
}

/**
 * Batches in flight at once; 2,500 ids are 25 batches, not 25 parallel connections.
 * The unit test measures the peak against this constant.
 * @internal
 */
export const BATCH_CONCURRENCY = 8;

/**
 * Maps the items, at most `BATCH_CONCURRENCY` at a time, and returns the
 * results in item order. After a window that holds a failed result it starts
 * no further window, so the results end there.
 */
export async function mapInWindows<Item, Result>(
  items: readonly Item[],
  map: (item: Item) => PromiseLike<Result>,
  failed: (result: Result) => boolean,
): Promise<Result[]> {
  const results: Result[] = [];
  for (let index = 0; index < items.length; index += BATCH_CONCURRENCY) {
    const window = await Promise.all(items.slice(index, index + BATCH_CONCURRENCY).map(map));
    results.push(...window);
    if (window.some(failed)) break;
  }
  return results;
}

/**
 * The query-string length one batch of `ID_BATCH_SIZE` uuids takes, which the
 * gateway accepts: the budget of a batch of free text.
 * @internal
 */
export const TEXT_BATCH_LENGTH = 3_700;

/**
 * A value's worst-case length in an `.in()` filter: quoted, with its separator, and encoded
 * as postgrest-js sends it, through `URLSearchParams`, which expands more than `encodeURIComponent`.
 * @internal
 */
export function inFilterLength(value: string): number {
  return new URLSearchParams({ v: `${JSON.stringify(value)},` }).toString().length - 'v='.length;
}

// postgrest-js does not escape a quote or backslash inside an `in` list.
const UNLISTABLE = /["\\]/;

function chunkTexts(values: readonly string[]): string[][] {
  const chunks: string[][] = [];
  let current: string[] = [];
  let length = 0;
  for (const value of new Set(values)) {
    if (UNLISTABLE.test(value)) {
      chunks.push([value]);
      continue;
    }
    const valueLength = inFilterLength(value);
    if (current.length > 0 && length + valueLength > TEXT_BATCH_LENGTH) {
      chunks.push(current);
      current = [];
      length = 0;
    }
    current.push(value);
    length += valueLength;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** One batch's answer. `complete` marks rows that were paged to their end, so no row limit cut them. */
interface BatchAnswer<Row, ReadError> {
  data: Row[] | null;
  error: ReadError | null;
  complete?: true;
}

/** A failure that this module finds in an answer PostgREST calls a success. */
function readFailure(name: string, code: string, message: string): PostgrestError {
  return { name, code, message, details: '', hint: '' };
}

type AnsweredRows<Row, ReadError> =
  | { data: Row[]; error: null }
  | { data: null; error: ReadError | PostgrestError };

/**
 * The rows of an answer, or its error. A list read answers `[]` when nothing
 * matches. `data: null` without an error is an empty HTTP 404, as a gateway
 * sends it, and says nothing about the rows.
 */
function answeredRows<Row, ReadError>(answer: {
  data: Row[] | null;
  error: ReadError | null;
}): AnsweredRows<Row, ReadError> {
  if (answer.error) return { data: null, error: answer.error };
  if (answer.data) return { data: answer.data, error: null };
  return {
    data: null,
    error: readFailure('MissingPageError', 'missing_page', 'A list read answered neither rows nor an error.'),
  };
}

/** An unpaged answer of exactly `ROW_PAGE_SIZE` rows may be cut, and PostgREST does not say so. */
function refuseCutAnswer<Row, ReadError>(answer: BatchAnswer<Row, ReadError>): AnsweredRows<Row, ReadError> {
  if (answer.complete || answer.data?.length !== ROW_PAGE_SIZE) return answeredRows(answer);
  return {
    data: null,
    error: readFailure(
      'RowOverflowError',
      'row_overflow',
      'A batch filled the response limit, so rows may be missing.',
    ),
  };
}

/**
 * Runs one query per batch, at most `BATCH_CONCURRENCY` at a time, and
 * concatenates the rows in id order. The first error wins; callers keep their
 * existing error handling. Read one row per id: a batch that fills the response
 * limit fails with `row_overflow`. A read of many rows per id pages each batch
 * through `readCompleteRows`. `size: 'text'` batches free text such as article
 * numbers, whose length varies, by its encoded length instead: each batch
 * stays within `TEXT_BATCH_LENGTH` of query string, and a value with a quote or
 * backslash, which postgrest-js does not escape inside an `in` list, comes
 * alone, so the callback filters a batch of one value with `.eq`.
 */
export async function readInBatches<Row, ReadError extends { message: string }>(
  ids: readonly string[],
  read: (batch: readonly string[]) => PromiseLike<BatchAnswer<Row, ReadError>>,
  size: number | 'text' = ID_BATCH_SIZE,
): Promise<{ data: Row[]; error: ReadError | PostgrestError | null }> {
  const chunks = size === 'text' ? chunkTexts(ids) : chunkIds(ids, size);
  const results = await mapInWindows(
    chunks,
    async (batch) => refuseCutAnswer(await read(batch)),
    (result) => result.error !== null,
  );
  const failed = results.find((result) => result.error);
  if (failed?.error) return { data: [], error: failed.error };
  return { data: results.flatMap((result) => result.data ?? []), error: null };
}

/**
 * PostgREST caps every response at the project's `max_rows` (1,000 on the
 * local stack and on hosted projects by default) and truncates silently, so
 * an unpaged organization read of 2,500 jobs returns 1,000 rows and no error.
 * Page size equals the cap: a shorter page is the true end. The paging tests
 * build their boundary inputs from this constant.
 */
export const ROW_PAGE_SIZE = 1_000;

/**
 * Reads every row through `range` pages until a short page, or reports an
 * overflow once more than `cap` rows exist. A page that answers neither rows
 * nor an error fails the read with `missing_page`. The page builder must apply a
 * deterministic order (end with an `id` tiebreaker) or pages can overlap.
 */
export async function readAllRows<Row, ReadError extends { message: string }>(
  page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: ReadError | null }>,
  options: { cap: number },
): Promise<{ data: Row[]; error: ReadError | PostgrestError | null; overflow: boolean }> {
  if (!Number.isInteger(options.cap) || options.cap < 1)
    throw new Error('A row cap must be a positive integer.');
  const rows: Row[] = [];
  for (let from = 0; ; from += ROW_PAGE_SIZE) {
    const result = answeredRows(await page(from, from + ROW_PAGE_SIZE - 1));
    if (result.data === null) return { data: [], error: result.error, overflow: false };
    rows.push(...result.data);
    if (rows.length > options.cap) return { data: [], error: null, overflow: true };
    if (result.data.length < ROW_PAGE_SIZE) return { data: rows, error: null, overflow: false };
  }
}

/** PostgREST's answer to a range that starts past the last row. */
export const RANGE_NOT_SATISFIABLE = 'PGRST103';

/**
 * Declared bound for whole-organization list pages. Above it a page reports
 * the overflow instead of rendering a partial list; such a list needs a
 * server search or pagination.
 */
export const LIST_ROW_CAP = 10_000;

/** What a complete read of a table answers: every row, or the error that kept it from them. */
export type CompleteRead<Row> = Promise<{ data: Row[]; error: { code?: string; message: string } | null }>;

/** Complete bounded reads whose overflow follows the same failure path as a query error. */
export async function readCompleteRows<Row, ReadError extends { message: string }>(
  page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: ReadError | null }>,
  cap: number,
): Promise<{
  data: Row[];
  error: ReadError | PostgrestError | { code: 'row_overflow'; message: string } | null;
  complete: true;
}> {
  const result = await readAllRows(page, { cap });
  return result.overflow
    ? {
        data: [],
        error: { code: 'row_overflow', message: 'The complete read exceeded its declared row bound.' },
        complete: true,
      }
    : { data: result.data, error: result.error, complete: true };
}
