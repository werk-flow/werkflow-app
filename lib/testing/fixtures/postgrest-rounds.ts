// A PostgREST stand-in for the fixtures that count how often an action waits.
// A real supabase-js client sends the requests, and the stand-in answers each
// URL from the rows: filters, embeds, `!inner` joins, filters and limits on an embed,
// so a query without its tenant or person filter returns the rows it would
// return in production. All requests that are in flight together are answered
// together: one round is one wait. An embed without a relation below throws,
// as PostgREST refuses it.
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';

type Row = Record<string, unknown>;
type RpcAnswer = { data: unknown } | { error: { code: string; message: string } };
type Embed = { name: string; table: string; inner: boolean; select: Selection };
type Selection = { columns: string[]; embeds: Embed[] };

/** How an embed joins its parent, keyed `parent>table`, with the constraint where two exist. */
const RELATIONS: Readonly<Record<string, { from: string; to: string; one: boolean }>> = {
  'job_instruction_items>jobs': { from: 'job_id', to: 'id', one: true },
  'job_instruction_items>job_instruction_item_evidence_requirements': {
    from: 'id',
    to: 'instruction_item_id',
    one: false,
  },
  'job_instruction_item_evidence_requirements>job_instruction_item_evidence_fulfillments': {
    from: 'id',
    to: 'evidence_requirement_id',
    one: false,
  },
  'job_instruction_items>job_instruction_item_dependencies!job_instruction_item_dependencies_dependent_item_id_fkey':
    { from: 'id', to: 'dependent_item_id', one: false },
  'job_instruction_item_dependencies>job_instruction_items!job_instruction_item_dependencies_predecessor_item_id_fkey':
    { from: 'predecessor_item_id', to: 'id', one: true },
  'jobs>job_assignments': { from: 'id', to: 'job_id', one: false },
  'projects>jobs': { from: 'id', to: 'project_id', one: false },
  'work_artifacts>jobs': { from: 'job_id', to: 'id', one: true },
  'work_artifacts>projects': { from: 'project_id', to: 'id', one: true },
  'work_artifacts>work_artifact_revisions!work_artifacts_current_revision_fkey': {
    from: 'current_revision_id',
    to: 'id',
    one: true,
  },
  'work_artifact_measurement_lines>work_artifact_revisions': { from: 'revision_id', to: 'id', one: true },
  'work_artifact_defect_details>work_artifact_revisions': { from: 'revision_id', to: 'id', one: true },
  'work_artifact_change_details>work_artifact_revisions': { from: 'revision_id', to: 'id', one: true },
  'work_artifact_revision_documents>work_artifact_revisions': { from: 'revision_id', to: 'id', one: true },
  'work_artifact_revision_documents>ordinary_documents': { from: 'document_id', to: 'id', one: true },
  'work_artifact_revision_sources>work_artifact_revisions': { from: 'revision_id', to: 'id', one: true },
  'ordinary_documents>inventory_goods_receipt_originals': { from: 'id', to: 'document_id', one: false },
  'employee_records>personnel_access_lifecycles!personnel_access_lifecycles_employee_org_fkey': {
    from: 'id',
    to: 'employee_record_id',
    one: false,
  },
  'employee_records>personnel_onboarding_requirements!personnel_onboarding_requirements_employee_org_fkey': {
    from: 'id',
    to: 'employee_record_id',
    one: false,
  },
};

/** The comma-separated terms of a select, each embed with its parentheses. */
function selectTerms(select: string): string[] {
  const terms: string[] = [];
  let depth = 0;
  let term = '';
  for (const character of select.replace(/\s/g, '')) {
    if (character === '(') depth += 1;
    if (character === ')') depth -= 1;
    if (character === ',' && depth === 0) {
      terms.push(term);
      term = '';
    } else term += character;
  }
  return [...terms, term];
}

function parseSelect(parent: string, select: string): Selection {
  const selection: Selection = { columns: [], embeds: [] };
  for (const term of selectTerms(select)) {
    const embed = /^(?:(\w+):)?(\w+)((?:!\w+)*)\((.*)\)$/.exec(term);
    if (!embed) {
      selection.columns.push(term);
      continue;
    }
    const [, alias, table = '', hints = '', inside = ''] = embed;
    const relation = `${table}${hints.replace('!inner', '')}`;
    if (!RELATIONS[`${parent}>${relation}`]) throw new Error(`no relation ${parent}>${relation}`);
    selection.embeds.push({
      name: alias ?? table,
      table: relation,
      inner: hints.includes('!inner'),
      select: parseSelect(table, inside),
    });
  }
  return selection;
}

/** The filters of one level: those on its own columns, and with `path`, those on that embed. */
type Filters = ReadonlyArray<readonly [column: string, filter: string]>;
const under = (filters: Filters, path: string): Filters =>
  filters.flatMap(([column, filter]) =>
    column.startsWith(`${path}.`) ? [[column.slice(path.length + 1), filter] as const] : [],
  );

function passes(row: Row, [column, filter]: readonly [string, string]): boolean {
  if (column.includes('.') || column === 'order' || column === 'limit') return true;
  if (filter === 'is.null') return (row[column] ?? null) === null;
  if (filter.startsWith('eq.')) return String(row[column]) === filter.slice(3);
  if (filter.startsWith('gte.')) return String(row[column]) >= filter.slice(4);
  if (filter.startsWith('not.in.(')) return !filter.slice(8, -1).split(',').includes(String(row[column]));
  if (filter.startsWith('in.(')) return filter.slice(4, -1).split(',').includes(String(row[column]));
  throw new Error(`the filter ${column}=${filter} is not modeled`);
}

function tablesOf({ embeds }: Selection): string[] {
  return embeds.flatMap((embed) => [embed.table.replace(/!.*/, ''), ...tablesOf(embed.select)]);
}

function readRows(
  tables: Record<string, Row[]>,
  parent: string,
  candidates: Row[],
  select: Selection,
  filters: Filters,
): Row[] {
  return candidates.flatMap((row) => {
    if (!filters.every((filter) => passes(row, filter))) return [];
    const answer: Row = {};
    for (const column of select.columns) {
      if (column === '*') Object.assign(answer, row);
      else answer[column] = row[column] ?? null;
    }
    for (const embed of select.embeds) {
      const relation = RELATIONS[`${parent}>${embed.table}`];
      if (!relation) throw new Error(`no relation ${parent}>${embed.table}`);
      const table = embed.table.replace(/!.*/, '');
      const joined = (tables[table] ?? []).filter(
        (candidate) => row[relation.from] != null && candidate[relation.to] === row[relation.from],
      );
      const order = filters.find(([key]) => key === `${embed.name}.order`)?.[1].replace(/\.asc$/, '');
      if (order) joined.sort((left, right) => Number(left[order]) - Number(right[order]));
      const inside = readRows(tables, table, joined, embed.select, under(filters, embed.name));
      if (embed.inner && inside.length === 0) return [];
      const limit = filters.find(([key]) => key === `${embed.name}.limit`)?.[1];
      answer[embed.name] = relation.one ? (inside[0] ?? null) : inside.slice(0, Number(limit ?? 1000));
    }
    return [answer];
  });
}

export class RoundCountingDatabase {
  /** The names of the requests of each wait, sorted. */
  rounds: string[][] = [];
  /** The place in the order of requests of the one that loses its connection, from 0. */
  failRequest: number | null = null;
  /** Tables whose every read fails, embedded or not. */
  readonly failingTables = new Set<string>();
  /** Requests this stand-in cannot answer; supabase-js turns a thrown one into a failed read. */
  readonly unmodeled: unknown[] = [];
  private pending: Array<{ name: string; release: () => void }> = [];
  private started = 0;

  constructor(
    public tables: Record<string, Row[]>,
    private readonly rpc: (name: string, args: Row) => RpcAnswer,
  ) {}

  get requests(): string[] {
    if (this.unmodeled.length > 0) throw new AggregateError(this.unmodeled, String(this.unmodeled[0]));
    return this.rounds.flat();
  }

  reset(): void {
    this.rounds = [];
    this.started = 0;
    this.failRequest = null;
    this.failingTables.clear();
  }

  /** Joins the current round and resolves when the round is answered. */
  wait(name: string): Promise<void> {
    return new Promise((release) => {
      this.pending.push({ name, release });
      if (this.pending.length === 1) this.answerWhenIdle(this.pending.length, 0);
    });
  }

  /** Answers the round once no further request joined it over several turns of the event loop. */
  private answerWhenIdle(seen: number, idleTurns: number): void {
    setImmediate(() => {
      if (this.pending.length !== seen) return this.answerWhenIdle(this.pending.length, 0);
      if (idleTurns < 5) return this.answerWhenIdle(seen, idleTurns + 1);
      const round = this.pending;
      this.pending = [];
      this.rounds.push(round.map(({ name }) => name).toSorted());
      for (const { release } of round) release();
    });
  }

  private async respond(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    try {
      return await this.answer(input, init);
    } catch (problem) {
      this.unmodeled.push(problem);
      throw problem;
    }
  }

  private async answer(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const name = url.pathname.replace('/rest/v1/', '');
    const fails = this.started++ === this.failRequest;
    await this.wait(name);
    const lost = () => Response.json({ code: '08006', message: 'connection failure' }, { status: 400 });
    if (fails) return lost();
    if (name.startsWith('rpc/')) {
      const answer = this.rpc(name.slice(4), JSON.parse(String(init?.body ?? '{}')));
      return 'error' in answer
        ? Response.json(answer.error, { status: 400 })
        : Response.json(structuredClone(answer.data) ?? null);
    }
    if ((init?.method ?? 'GET') !== 'GET') throw new Error(`${init?.method} ${name} is not modeled`);
    const query = url.searchParams;
    const select = parseSelect(name, query.get('select') ?? '*');
    if ([name, ...tablesOf(select)].some((table) => this.failingTables.has(table))) return lost();
    const filters = [...query].filter(([key]) => !['select', 'order', 'limit', 'offset'].includes(key));
    const rows = readRows(this.tables, name, this.tables[name] ?? [], select, filters);
    const from = Number(query.get('offset') ?? 0);
    return Response.json(
      structuredClone(rows.slice(from, from + Math.min(Number(query.get('limit') ?? 1000), 1000))),
    );
  }

  client() {
    return createClient<Database>('http://127.0.0.1:54321', 'synthetic-key', {
      auth: { persistSession: false, autoRefreshToken: false },
      global: {
        fetch: Object.assign((input: RequestInfo | URL, init?: RequestInit) => this.respond(input, init), {
          preconnect: fetch.preconnect,
        }),
      },
    });
  }
}
