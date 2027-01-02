// A minimal in-memory stand-in for the service-role client: it evaluates the
// filters a query really sends, so a write that omits an ownership filter
// changes the rows it would change in Postgres. Only the builder calls the
// boundary fixtures use are implemented.
import { isJsonRecord } from '@/lib/supabase/json';
import { addLocalDays, resolveBerlinWallTime } from '@werkflow/domain/berlin';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';

type Row = Record<string, unknown>;
export type InMemoryTables = Record<string, Row[]>;
type QueryResult = { data: unknown; error: { code: string; message?: string } | null; count: number | null };
/**
 * Runs right before an update or delete selects its rows, so a test can
 * change or remove a row between an action's read and its write. An error it
 * returns is the database's refusal: nothing is written and the write answers it.
 */
export type BeforeWrite = (table: string) => QueryResult['error'] | void;

const comparators: Readonly<Record<string, (left: number | string, right: number | string) => boolean>> = {
  eq: (left, right) => left === right,
  neq: (left, right) => left !== right,
  gt: (left, right) => left > right,
  gte: (left, right) => left >= right,
  lt: (left, right) => left < right,
  lte: (left, right) => left <= right,
};

/** Numbers compare as numbers, everything else as text, as PostgREST filter values arrive. */
function comparable(value: unknown, filterValue: string): [number | string, number | string] {
  const number = Number(filterValue);
  return typeof value === 'number' && filterValue.trim() !== '' && Number.isFinite(number)
    ? [value, number]
    : [String(value ?? ''), filterValue];
}

/**
 * Postgres `->>` on a top-level key: the value as text, null for a missing key, a JSON null or a
 * column that is no object. A nested object or array would need jsonb's own text form, which this
 * fake does not render, so it refuses one rather than answer differently from Postgres.
 */
function jsonKeyText(value: unknown, key: string): string | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || !Object.hasOwn(value, key))
    return null;
  const field: unknown = Reflect.get(value, key);
  if (field === null) return null;
  if (typeof field === 'string') return field;
  if (typeof field === 'number' || typeof field === 'boolean') return String(field);
  throw new Error(`in-memory admin: ->> on the nested value of ${key} is not modeled`);
}

/** A row test on one column; on `column->>key`, on that key's text, which fails every test when null, as in SQL. */
function fieldTest(column: string, test: (field: unknown) => boolean): (row: Row) => boolean {
  const arrow = column.indexOf('->>');
  if (arrow === -1) return (row) => test(row[column]);
  const json = column.slice(0, arrow);
  const key = column.slice(arrow + 3);
  return (row) => {
    const text = jsonKeyText(row[json], key);
    return text !== null && test(text);
  };
}

const isEmptyEmbed = (embed: unknown): boolean =>
  (embed ?? null) === null || (Array.isArray(embed) && embed.length === 0);

/** An embed under filters that keep, narrow or refuse one row: a list loses refused items, a single row reads null (PostgREST). */
function narrowEmbed(embed: unknown, narrow: (row: Row) => Row | null): unknown {
  if (Array.isArray(embed)) return embed.flatMap((item: Row) => narrow(item) ?? []);
  return isJsonRecord(embed) ? narrow(embed) : embed;
}

/**
 * One embedded row under a filter on `field`. A deeper `embed.column` filters only the inner embed; the row
 * itself goes only when that one is `!inner` and ends up empty. A seed may also carry the dotted name flat.
 */
function narrowRow(
  row: Row,
  field: string,
  test: (value: unknown) => boolean,
  inner: ReadonlySet<string>,
): Row | null {
  const dot = field.split('->>', 1)[0]?.indexOf('.') ?? -1;
  if (dot === -1 || field in row) return fieldTest(field, test)(row) ? row : null;
  const name = field.slice(0, dot);
  const embed = narrowEmbed(row[name], (item) => narrowRow(item, field.slice(dot + 1), test, inner));
  return inner.has(name) && isEmptyEmbed(embed) ? null : { ...row, [name]: embed };
}

/** SQL `ilike` with `%` as its only wildcard: case-insensitive, anchored at both ends. */
function ilikeMatcher(pattern: string): (text: string) => boolean {
  const escaped = pattern
    .split('%')
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  const expression = new RegExp(`^${escaped}$`, 'isu');
  return (text) => expression.test(text);
}

/** One `column.operator.value` term of a PostgREST `or` filter; `is` takes `null` only. */
function orTerm(term: string): (row: Row) => boolean {
  const [column = '', operator = '', ...rest] = term.split('.');
  const value = rest.join('.');
  if (operator === 'is' && value === 'null') return (row) => (row[column] ?? null) === null;
  if (operator === 'not' && value === 'is.null') return fieldTest(column, (field) => field != null);
  if (operator === 'ilike') {
    const matches = ilikeMatcher(value);
    return (row) => typeof row[column] === 'string' && matches(row[column]);
  }
  const compare = comparators[operator];
  if (!compare) throw new Error(`The in-memory admin does not implement the "${operator}" or-filter.`);
  return (row) => row[column] != null && compare(...comparable(row[column], value));
}

/** The comma-separated terms of a PostgREST filter list, keeping each `and(…)` group whole. */
function topLevelTerms(filter: string): string[] {
  const terms: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < filter.length; index++) {
    const character = filter[index];
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      terms.push(filter.slice(start, index));
      start = index + 1;
    }
  }
  terms.push(filter.slice(start));
  return terms;
}

/** One term of an `or` filter: a comparison, or an `and(…)` group whose every comparison holds. */
function orGroupTerm(term: string): (row: Row) => boolean {
  const group = /^and\((.*)\)$/.exec(term);
  if (!group) return orTerm(term);
  const terms = topLevelTerms(group[1] ?? '').map(orTerm);
  return (row) => terms.every((test) => test(row));
}

type OrderKey = { column: string; ascending: boolean };

function orderedRows(items: Row[], keys: OrderKey[]): Row[] {
  return items.toSorted((left: Row, right: Row) => {
    for (const { column, ascending } of keys) {
      const a = left[column] ?? null;
      const b = right[column] ?? null;
      if (a === b) continue;
      const direction = ascending ? 1 : -1;
      if (a === null || b === null) return a === null ? direction : -direction;
      const [x, y] = comparable(a, String(b));
      if (x !== y) return x < y ? -direction : direction;
    }
    return 0;
  });
}

const sortedTables = new WeakSet<Row[]>();

/** A table whose lists follow the order the read asks for, so a fixture can prove that order. */
export function sortedTable(rows: Row[]): Row[] {
  sortedTables.add(rows);
  return rows;
}

class InMemoryQuery implements PromiseLike<QueryResult> {
  private operation: 'select' | 'update' | 'delete' | 'insert' | 'upsert' | null = null;
  private payload: Row | Row[] = {};
  private conflictColumns: string[] = [];
  /** `on conflict do nothing`: a matching row stays as it is and is not returned. */
  private keepExisting = false;
  private predicates: Array<(row: Row) => boolean> = [];
  private cardinality: 'many' | 'single' | 'maybeSingle' = 'many';
  private headOnly = false;
  private exactCount = false;
  private countJobVisits = false;
  private page: { from: number; to: number } | null = null;
  /** Embeds the select joins with `!inner`, by alias or table name. */
  private readonly innerEmbeds = new Set<string>();
  /** Embeds the select names without `!inner`: a filter on one never drops its parent row (PostgREST). */
  private readonly outerEmbeds = new Set<string>();
  /** Filters on a seeded embed: they drop or narrow its rows, never its parent row (PostgREST). */
  private readonly embedFilters = new Map<string, Array<(item: Row) => Row | null>>();
  private readonly embedOrders = new Map<string, OrderKey[]>();
  private readonly rowOrders: OrderKey[] = [];
  /** Limits on embedded arrays, by embed name. */
  private readonly embedLimits = new Map<string, number>();

  constructor(
    private readonly tables: InMemoryTables,
    private readonly table: string,
    private readonly columnDefaults: () => Row,
    private readonly beforeWrite: BeforeWrite = () => {},
  ) {}

  select(columns?: string, options?: { head?: boolean; count?: string }): this {
    this.operation ??= 'select';
    this.exactCount = options?.count === 'exact';
    if (
      this.table === 'jobs' &&
      columns?.includes('scheduled_visits:planning_occurrences!planning_occurrences_job_id_fkey(count)')
    ) {
      this.countJobVisits = true;
      this.outerEmbeds.add('scheduled_visits');
    }
    for (const [, alias, table = '', inner] of columns?.matchAll(
      /(?:(\w+):)?(\w+)(?:!\w+_fkey)?(!inner)?\(/g,
    ) ?? [])
      (inner ? this.innerEmbeds : this.outerEmbeds).add(alias ?? table);
    this.headOnly = options?.head ?? false;
    return this;
  }
  update(payload: Row): this {
    this.operation = 'update';
    this.payload = payload;
    return this;
  }
  delete(): this {
    this.operation = 'delete';
    return this;
  }
  insert(payload: Row | Row[]): this {
    this.operation = 'insert';
    this.payload = payload;
    return this;
  }
  /** Updates the row whose `onConflict` columns match each payload row, or inserts it. */
  upsert(payload: Row | Row[], options: { onConflict: string; ignoreDuplicates?: boolean }): this {
    this.operation = 'upsert';
    this.keepExisting = options.ignoreDuplicates ?? false;
    this.payload = payload;
    this.conflictColumns = options.onConflict.split(',');
    return this;
  }
  private where(predicate: (row: Row) => boolean): this {
    this.predicates.push(predicate);
    return this;
  }
  eq(column: string, value: unknown): this {
    return this.compare(column, (field) => field === value);
  }
  neq(column: string, value: unknown): this {
    return this.compare(column, (field) => field != null && field !== value);
  }
  is(column: string, value: unknown): this {
    return this.where((row) => (row[column] ?? null) === value);
  }
  in(column: string, values: readonly unknown[]): this {
    return this.compare(column, (field) => values.includes(field));
  }
  /** A null column fails this and every other comparison, as in SQL; as text, `null` would sort after every date. */
  gte(column: string, value: string): this {
    return this.compare(column, (field) => field != null && String(field) >= value);
  }
  lte(column: string, value: string): this {
    return this.compare(column, (field) => field != null && String(field) <= value);
  }
  /**
   * A dotted column filters the items of a seeded embedded array; it drops a parent row only when
   * the select does not name that embed, or names it `!inner`. `column->>key` compares the text of
   * a top-level key of a JSON column, on the row or on an embedded item; any other column, the row.
   */
  private compare(column: string, test: (field: unknown) => boolean): this {
    const dot = column.indexOf('.');
    const arrow = column.indexOf('->>');
    if (dot !== -1 && (arrow === -1 || dot < arrow)) {
      const embedded = column.slice(0, dot);
      const field = column.slice(dot + 1);
      this.filterEmbed(embedded, (item) => narrowRow(item, field, test, this.innerEmbeds));
      return this.where(
        (row) =>
          Array.isArray(row[embedded]) ||
          this.outerEmbeds.has(embedded) ||
          (this.innerEmbeds.has(embedded) && isJsonRecord(row[embedded])) ||
          test(row[column]),
      );
    }
    return this.where(fieldTest(column, test));
  }
  private filterEmbed(embedded: string, narrow: (item: Row) => Row | null): void {
    this.embedFilters.set(embedded, [...(this.embedFilters.get(embedded) ?? []), narrow]);
  }
  lt(column: string, value: string): this {
    return this.where((row) => row[column] != null && String(row[column]) < value);
  }
  gt(column: string, value: string): this {
    return this.where((row) => row[column] != null && String(row[column]) > value);
  }
  /**
   * PostgREST's `match`, Postgres `~`, for patterns that read the same in JavaScript, and `ilike` with `%` as
   * its only wildcard; any other operator throws.
   */
  filter(column: string, operator: string, value: string): this {
    if (operator === 'ilike') {
      const matches = ilikeMatcher(value);
      return this.compare(column, (field) => typeof field === 'string' && matches(field));
    }
    if (operator !== 'match') throw new Error(`in-memory admin: filter ${operator} is not modeled`);
    const pattern = new RegExp(value, 'u');
    return this.compare(column, (field) => typeof field === 'string' && pattern.test(field));
  }
  /** SQL `ilike` with `%` as its only wildcard. */
  ilike(column: string, pattern: string): this {
    const matches = ilikeMatcher(pattern);
    return this.where((row) => typeof row[column] === 'string' && matches(row[column]));
  }
  /** SQL `like` with `%` as its only wildcard. */
  like(column: string, pattern: string): this {
    const parts = pattern.split('%');
    return this.where((row) => {
      const text = String(row[column] ?? '');
      if (parts.length === 1) return text === pattern;
      let position = 0;
      return parts.every((part, index) => {
        if (index === 0) {
          position = part.length;
          return text.startsWith(part);
        }
        if (index === parts.length - 1) return text.length - part.length >= position && text.endsWith(part);
        const found = text.indexOf(part, position);
        position = found + part.length;
        return found !== -1;
      });
    });
  }
  order(column: string, options?: { referencedTable?: string; ascending?: boolean }): this {
    const embed = options?.referencedTable;
    const keys = embed ? (this.embedOrders.get(embed) ?? []) : this.rowOrders;
    keys.push({ column, ascending: options?.ascending ?? true });
    if (embed) this.embedOrders.set(embed, keys);
    return this;
  }
  /**
   * Lists keep table order, except a `sortedTable`'s. Single-row reads order before the limit. A limit on an
   * embed keeps its first items after ordering, and makes it a to-many embed: a row that carries none reads `[]`.
   */
  limit(count: number, options?: { referencedTable?: string }): this {
    if (options?.referencedTable) this.embedLimits.set(options.referencedTable, count);
    else this.page = { from: 0, to: count - 1 };
    return this;
  }
  /** One page of the selected rows in table order, as PostgREST pages an ordered read. */
  range(from: number, to: number): this {
    this.page = { from, to };
    return this;
  }
  /** `not … is null`, and `not … in (…)` over plain values, which a null column fails, as in SQL. */
  not(column: string, operator: string, value: string | null): this {
    if (operator === 'is' && value === null) return this.compare(column, (field) => field != null);
    if (operator !== 'in' || !/^\([^"()]*\)$/.test(value ?? ''))
      throw new Error(`in-memory admin: not ${operator} ${value} is not modeled`);
    const excluded = value?.slice(1, -1).split(',') ?? [];
    return this.compare(column, (field) => field != null && !excluded.includes(String(field)));
  }
  /**
   * Comparison terms, `is.null`, `not.is.null` and `and(…)` groups of them
   * (`taken_quantity.gt.0,ended_at.is.null`); anything else throws. A filter on a referenced table filters that embed, never the parent row.
   */
  or(filter: string, options?: { referencedTable?: string }): this {
    const terms = topLevelTerms(filter).map(orGroupTerm);
    if (options?.referencedTable) {
      this.filterEmbed(options.referencedTable, (item) => (terms.some((term) => term(item)) ? item : null));
      return this;
    }
    return this.where((row) => terms.some((term) => term(row)));
  }
  /** An in-memory read answers at once, before any signal can abort it. */
  abortSignal(): this {
    return this;
  }
  single(): this {
    this.cardinality = 'single';
    return this;
  }
  maybeSingle(): this {
    this.cardinality = 'maybeSingle';
    return this;
  }

  /** A row that joins its `person` by `employee_record_id` reads the seeded employee record, unless the row seeds one. */
  private withPerson(row: Row): Row {
    if (!this.innerEmbeds.has('person') || 'person' in row || !('employee_record_id' in row)) return row;
    const person = this.tables.employee_records?.find(({ id }) => id === row.employee_record_id);
    return { ...row, person: person ?? null };
  }

  private run(): QueryResult {
    if (this.operation === 'update' || this.operation === 'delete') {
      const refusal = this.beforeWrite(this.table);
      if (refusal) return { data: null, error: refusal, count: null };
    }
    const stored = this.tables[this.table] ?? [];
    const rows = this.operation === 'select' ? stored.map((row) => this.withPerson(row)) : stored;
    let affected: Row[];
    if (this.operation === 'insert') {
      affected = (Array.isArray(this.payload) ? this.payload : [this.payload]).map((row) => ({
        id: crypto.randomUUID(),
        ...this.columnDefaults(),
        ...row,
      }));
      this.tables[this.table] = [...rows, ...affected];
    } else if (this.operation === 'upsert') {
      affected = (Array.isArray(this.payload) ? this.payload : [this.payload]).flatMap((payload) => {
        const existing = rows.find((row) =>
          this.conflictColumns.every((column) => row[column] === payload[column]),
        );
        if (existing) return this.keepExisting ? [] : [Object.assign(existing, payload)];
        const inserted = { id: crypto.randomUUID(), ...this.columnDefaults(), ...payload };
        rows.push(inserted);
        return [inserted];
      });
      this.tables[this.table] = rows;
    } else {
      affected = rows.filter((row) => this.predicates.every((predicate) => predicate(row)));
      if (this.operation === 'update') for (const row of affected) Object.assign(row, this.payload);
      if (this.operation === 'delete')
        this.tables[this.table] = rows.filter((row) => !affected.includes(row));
    }
    if (
      this.operation === 'select' &&
      (this.countJobVisits ||
        this.embedFilters.size > 0 ||
        this.innerEmbeds.size > 0 ||
        this.embedOrders.size > 0 ||
        this.embedLimits.size > 0)
    )
      affected = affected
        .map((row) => this.withFilteredEmbeds(row))
        .filter((row) => this.keepsInnerEmbeds(row));
    if (this.headOnly) return { data: null, error: null, count: affected.length };
    if (
      this.operation === 'select' &&
      this.exactCount &&
      this.page &&
      this.page.from > 0 &&
      this.page.from > affected.length
    )
      return {
        data: null,
        error: { code: 'PGRST103', message: 'Requested range not satisfiable' },
        count: affected.length,
      };
    // `stored`, not a second look at the table: fixtures count those as reads.
    if (this.operation === 'select' && this.cardinality === 'many' && sortedTables.has(stored))
      affected = orderedRows(affected, this.rowOrders);
    if (this.cardinality === 'many')
      return {
        data: this.operation === 'select' ? this.responseRows(affected) : affected,
        error: null,
        count: affected.length,
      };
    // An ordered single-row read picks its row before PostgREST checks cardinality.
    if (this.page && this.rowOrders.length > 0)
      affected = orderedRows(affected, this.rowOrders).slice(this.page.from, this.page.to + 1);
    if (this.cardinality === 'single' && affected.length !== 1)
      // PostgREST's own answer to a `.single()` that matched no row or several.
      return {
        data: null,
        error: { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' },
        count: null,
      };
    return { data: affected[0] ?? null, error: null, count: null };
  }

  /** The requested page of a read, it and each embedded array cut at `max_rows` without an error, as PostgREST cuts them. */
  private responseRows(rows: Row[]): Row[] {
    const from = this.page?.from ?? 0;
    const page = rows.slice(from, Math.min(this.page ? this.page.to + 1 : rows.length, from + ROW_PAGE_SIZE));
    return page.map((row) => {
      const cut = [...this.innerEmbeds, ...this.outerEmbeds].flatMap((embedded) => {
        const items = row[embedded];
        return Array.isArray(items) && items.length > ROW_PAGE_SIZE
          ? [[embedded, items.slice(0, ROW_PAGE_SIZE)]]
          : [];
      });
      return cut.length > 0 ? { ...row, ...Object.fromEntries(cut) } : row;
    });
  }

  /** A `!inner` embed keeps its parent only while one embedded row passes every filter on it (PostgREST). */
  private keepsInnerEmbeds(row: Row): boolean {
    return [...this.innerEmbeds].every(
      (embedded) => row[embedded] === undefined || !isEmptyEmbed(row[embedded]),
    );
  }

  /**
   * A copy of a selected row whose embedded arrays keep only the items every embed filter keeps, up to each
   * limit. A seeded single embedded row that fails a filter reads as null, as a to-one embed does (PostgREST).
   */
  private withFilteredEmbeds(row: Row): Row {
    const copy: Row = { ...row };
    if (this.countJobVisits)
      copy.scheduled_visits = (this.tables.planning_occurrences ?? []).filter(
        (visit) => visit.job_id === row.id,
      );
    for (const [embedded, filters] of this.embedFilters)
      if (embedded in copy)
        copy[embedded] = narrowEmbed(copy[embedded], (item) =>
          filters.reduce<Row | null>((kept, narrow) => kept && narrow(kept), item),
        );
    // PostgREST counts the filtered relation before applying its row cap.
    if (this.countJobVisits && Array.isArray(copy.scheduled_visits))
      copy.scheduled_visits = [{ count: copy.scheduled_visits.length }];
    for (const [embedded, keys] of this.embedOrders) {
      const items = copy[embedded];
      if (!Array.isArray(items)) continue;
      copy[embedded] = orderedRows(items, keys);
    }
    for (const [embedded, count] of this.embedLimits) {
      const items = copy[embedded] ?? [];
      if (Array.isArray(items)) copy[embedded] = items.slice(0, count);
    }
    return copy;
  }

  then<Fulfilled = QueryResult, Rejected = never>(
    onFulfilled?: ((value: QueryResult) => Fulfilled | PromiseLike<Fulfilled>) | null,
    onRejected?: ((reason: unknown) => Rejected | PromiseLike<Rejected>) | null,
  ): Promise<Fulfilled | Rejected> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onFulfilled, onRejected);
  }
}

// A block save that names an entry an approved correction replaced is stale,
// also when it leaves that entry as it is. In SQL:
// supabase/tests/corrected_entry_direct_changes.sql.
function namesCorrectedEntry(tables: InMemoryTables, args: Row): boolean {
  const entryIds = rowsOf(args.p_versions).map((version) => version.id);
  return (tables.time_correction_applied_sources ?? []).some(
    (source) =>
      source.organization_id === args.p_organization_id &&
      source.source_kind === 'legacy_entry' &&
      entryIds.includes(source.source_id),
  );
}

const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value : []);

/** The named entries as a person who read them now sends them back; an unknown id carries a version of its own. */
export function seenRows(rows: readonly Row[], ids: readonly string[]): { id: string; version: string }[] {
  return ids.map((id) => ({
    id,
    version: String(rows.find((row) => row.id === id)?.updated_at ?? '2026-01-01T00:00:00.000Z'),
  }));
}

// The batched time-entry functions write every named entry of the
// organization. Their refusals run in SQL: supabase/tests/closed_period_writes.sql
// and, for a withdrawal, supabase/tests/pending_entry_withdrawals.sql.
async function runTimeEntryBatch(tables: InMemoryTables, name: string, args: Row): Promise<QueryResult> {
  const query = new InMemoryQuery(tables, 'time_entries', () => ({}));
  const write =
    name === 'review_seen_time_entries'
      ? query.update({
          status: args.p_decision,
          reviewed_by: args.p_actor_id,
          reviewed_at: new Date().toISOString(),
        })
      : query.delete();
  const ids = Array.isArray(args.p_entry_ids)
    ? args.p_entry_ids
    : rowsOf(args.p_versions).map(({ id }) => id);
  const { count } = await write.eq('organization_id', args.p_organization_id).in('id', ids);
  return { data: count, error: null, count: null };
}

// save_time_entry_block applies the changes, removals and new breaks of one
// person's recorded block, unless other time of the organization was written
// since the caller read it. A new break's end takes the job of the work before
// it. Its other refusals, its locks and its audit events run in SQL:
// supabase/tests/time_entry_block_saves.sql.
function saveTimeEntryBlock(tables: InMemoryTables, args: Row): QueryResult {
  const entries = (tables.time_entries ??= []);
  const revision = (tables.time_timeline_revisions ?? []).find(
    (row) => row.organization_id === args.p_organization_id,
  );
  if ((revision?.revision ?? 0) !== args.p_timeline_revision)
    return { data: null, error: { code: 'P0001', message: 'timeline_changed' }, count: null };
  if (namesCorrectedEntry(tables, args))
    return { data: null, error: { code: 'P0001', message: 'stale_version' }, count: null };
  const block = entries.filter(
    (row) => row.organization_id === args.p_organization_id && row.user_id === args.p_user_id,
  );
  for (const { id, ...fields } of rowsOf(args.p_changes)) {
    const row = block.find((candidate) => candidate.id === id);
    if (row) Object.assign(row, fields);
  }
  const removed = Array.isArray(args.p_removed_ids) ? args.p_removed_ids : [];
  tables.time_entries = entries.filter((row) => !(block.includes(row) && removed.includes(row.id)));
  const interruptedJob = (breakEnd: unknown): unknown =>
    block
      .filter(
        (row) =>
          ['clock_in', 'break_end'].includes(String(row.entry_type)) &&
          !removed.includes(row.id) &&
          !['rejected', 'pending_delete'].includes(String(row.status)) &&
          Date.parse(String(row.timestamp)) < Date.parse(String(breakEnd)),
      )
      .sort(
        (left, right) =>
          Date.parse(String(left.timestamp)) - Date.parse(String(right.timestamp)) ||
          Number(left.entry_type === 'clock_in') - Number(right.entry_type === 'clock_in'),
      )
      .at(-1)?.job_id ?? null;
  tables.time_entries.push(
    ...rowsOf(args.p_added).map((added) => ({
      id: crypto.randomUUID(),
      organization_id: args.p_organization_id,
      user_id: args.p_user_id,
      ...added,
      job_id: added.entry_type === 'break_end' ? interruptedJob(added.timestamp) : null,
      is_manual: true,
      status: 'approved',
      reviewed_by: args.p_actor_id,
    })),
  );
  return { data: null, error: null, count: null };
}

// decide_entry_change_request records the decision of a pending request of
// the organization and applies it to the entries. Its refusals and its
// all-or-nothing rule run in SQL: supabase/tests/entry_change_request_decisions.sql.
async function decideEntryChangeRequest(tables: InMemoryTables, args: Row): Promise<QueryResult> {
  const request = (tables.entry_change_requests ?? []).find(
    (row) => row.id === args.p_request_id && row.organization_id === args.p_organization_id,
  );
  if (!request) return { data: null, error: { code: 'P0001', message: 'request_not_found' }, count: null };
  if (request.status !== 'pending')
    return { data: null, error: { code: 'P0001', message: 'request_already_reviewed' }, count: null };
  const approve = args.p_decision === 'approve';
  Object.assign(request, {
    status: approve ? 'approved' : 'rejected',
    reviewed_by: args.p_actor_id,
    reviewed_at: new Date().toISOString(),
  });
  const decided = structuredClone(request);
  const entries = new InMemoryQuery(tables, 'time_entries', () => ({}));
  const pair = [request.entry_id, request.paired_entry_id ?? request.entry_id];
  if (approve && request.change_type === 'delete') {
    await entries.delete().eq('organization_id', args.p_organization_id).in('id', pair);
    tables.entry_change_requests = (tables.entry_change_requests ?? []).filter((row) => row !== request);
  } else if (!approve && request.change_type === 'edit' && request.original_timestamp) {
    await entries
      .update({ timestamp: request.original_timestamp })
      .eq('organization_id', args.p_organization_id)
      .eq('id', request.entry_id);
  } else if (!approve && request.change_type === 'delete') {
    await entries.update({ status: 'approved' }).eq('organization_id', args.p_organization_id).in('id', pair);
  }
  return { data: decided, error: null, count: null };
}

// list_planning_occurrences_in_period reads the visits that overlap the days, for the people their
// seeded `assignments` name. A filter reaches an assignment's person under `person.id`, as in the
// readers' selects. The function itself: supabase/tests/planning_occurrences.sql.
function visitsInPeriod(tables: InMemoryTables, args: Row): InMemoryQuery {
  const midnight = (date: string) => resolveBerlinWallTime(`${date}T00:00`)?.instant.getTime() ?? NaN;
  const periods = [...String(args.p_days).matchAll(/\[([\d-]+),([\d-]+)\]/g)].map(
    ([, from = '', to = '']) => ({
      from,
      to,
    }),
  );
  const people = args.p_employee_record_ids;
  const visits = (tables.planning_occurrences ?? []).filter((visit) => {
    if (visit.organization_id !== args.p_organization_id) return false;
    const assignments: unknown[] = Array.isArray(visit.assignments) ? visit.assignments : [];
    if (
      Array.isArray(people) &&
      !assignments.some(
        (entry) =>
          typeof entry === 'object' &&
          entry !== null &&
          'employee_record_id' in entry &&
          people.includes(entry.employee_record_id),
      )
    )
      return false;
    return periods.some(({ from, to }) =>
      visit.time_kind === 'timed'
        ? Date.parse(String(visit.start_at)) < midnight(addLocalDays(to, 1)) &&
          Date.parse(String(visit.end_at)) > midnight(from)
        : String(visit.start_date) <= to && String(visit.end_date_exclusive) > from,
    );
  });
  const rows = visits.map((visit) => ({
    ...visit,
    assignments: (Array.isArray(visit.assignments) ? visit.assignments : []).map((entry: Row) => ({
      ...entry,
      'person.id': entry.employee_record_id,
    })),
  }));
  return new InMemoryQuery({ planning_occurrences: rows }, 'planning_occurrences', () => ({}));
}

/** `columnDefaults` stands in for database column defaults on insert, per table. */
export function createInMemoryAdmin(
  tables: InMemoryTables,
  columnDefaults: Record<string, () => Row> = {},
  beforeWrite?: BeforeWrite,
): {
  from: (table: string) => InMemoryQuery;
  rpc: (name: string, args?: Row) => PromiseLike<QueryResult>;
  /** The table read behind `list_planning_occurrences_in_period`, for a world that answers its own functions. */
  visitsInPeriod: (args: Row) => InMemoryQuery;
} {
  return {
    from: (table) => new InMemoryQuery(tables, table, columnDefaults[table] ?? (() => ({})), beforeWrite),
    visitsInPeriod: (args) => visitsInPeriod(tables, args),
    rpc: (name, args = {}) => {
      if (name === 'list_planning_occurrences_in_period') return visitsInPeriod(tables, args);
      if (name === 'review_seen_time_entries' || name === 'withdraw_pending_time_entries')
        return runTimeEntryBatch(tables, name, args);
      if (name === 'decide_entry_change_request') return decideEntryChangeRequest(tables, args);
      if (name === 'save_time_entry_block') return Promise.resolve(saveTimeEntryBlock(tables, args));
      // Any other function reads like an unseeded table of its name: no rows, and it
      // chains `order` and `range` as a set-returning function does.
      return new InMemoryQuery(tables, `rpc:${name}`, () => ({})).select();
    },
  };
}
