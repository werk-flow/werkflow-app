// The in-memory admin answers like PostgREST: a filter on a dotted column of a
// seeded embedded array drops that embed's items, never its parent row, and
// `column->>key` compares the text of a top-level JSON key.
import { expect, test } from 'bun:test';
import { createInMemoryAdmin, type InMemoryTables } from '@/lib/testing/fixtures/in-memory-admin';

const DAY_START = '2026-10-26T23:00:00.000Z';
const DAY_END = '2026-10-27T22:59:59.999Z';

function sessions(): InMemoryTables {
  return {
    time_sessions: [
      {
        id: 'session',
        time_segments: [
          { id: 'yesterday', started_at: '2026-10-26T21:00:00.000Z', ended_at: '2026-10-26T22:30:00.000Z' },
          { id: 'overnight', started_at: '2026-10-26T22:30:00.000Z', ended_at: '2026-10-26T23:30:00.000Z' },
          { id: 'today', started_at: '2026-10-27T08:00:00.000Z', ended_at: '2026-10-27T09:00:00.000Z' },
          { id: 'running', started_at: '2026-10-27T09:00:00.000Z', ended_at: null },
          { id: 'tomorrow', started_at: '2026-10-28T07:00:00.000Z', ended_at: '2026-10-28T08:00:00.000Z' },
        ],
      },
    ],
  };
}

test('range and referenced-table or filters keep only the embedded items of the day', async () => {
  const { data } = await createInMemoryAdmin(sessions())
    .from('time_sessions')
    .select('id, time_segments(*)')
    .lte('time_segments.started_at', DAY_END)
    .or(`ended_at.is.null,ended_at.gte.${DAY_START}`, { referencedTable: 'time_segments' });

  expect(Array.isArray(data) ? data.map((row) => row.id) : data).toEqual(['session']);
  const segments: unknown = Array.isArray(data) ? data[0]?.time_segments : undefined;
  expect(Array.isArray(segments) ? segments.map((segment: { id: string }) => segment.id) : segments).toEqual([
    'overnight',
    'today',
    'running',
  ]);
});

test('an embedded filter leaves the seeded rows untouched', async () => {
  const tables = sessions();
  await createInMemoryAdmin(tables)
    .from('time_sessions')
    .select('id, time_segments(*)')
    .gte('time_segments.started_at', DAY_START);

  const seeded = tables.time_sessions?.[0]?.time_segments;
  expect(Array.isArray(seeded) ? seeded.length : seeded).toBe(5);
});

test('a !inner embed keeps its parent only while an embedded row passes every filter', async () => {
  const admin = createInMemoryAdmin(sessions());
  const cutoff = await admin
    .from('time_sessions')
    .select('id, time_segments!inner(*)')
    .gte('time_segments.started_at', '2026-10-29T00:00:00.000Z')
    .or('ended_at.is.null', { referencedTable: 'time_segments' });
  expect(cutoff.data).toEqual([]);

  const matching = await admin
    .from('time_sessions')
    .select('id, time_segments!inner(*)')
    .eq('time_segments.id', 'today');
  const segments: unknown = Array.isArray(matching.data) ? matching.data[0]?.time_segments : undefined;
  expect(Array.isArray(segments) ? segments.map((segment: { id: string }) => segment.id) : segments).toEqual([
    'today',
  ]);
});

test('an or filter of and-groups keeps a row when every comparison of one group holds', async () => {
  const tables: InMemoryTables = {
    planning_occurrences: [
      { id: 'timed-inside', start_at: '2026-11-04T08:00:00.000Z', end_at: '2026-11-04T10:00:00.000Z' },
      { id: 'timed-outside', start_at: '2026-11-06T08:00:00.000Z', end_at: '2026-11-06T10:00:00.000Z' },
      { id: 'all-day-inside', start_date: '2026-11-04', end_date_exclusive: '2026-11-05' },
    ],
  };
  const { data } = await createInMemoryAdmin(tables)
    .from('planning_occurrences')
    .select('id')
    .or(
      'and(start_at.lt.2026-11-05T00:00:00.000Z,end_at.gt.2026-11-04T00:00:00.000Z),and(start_date.lte.2026-11-04,end_date_exclusive.gt.2026-11-04)',
    );
  expect(data).toEqual([
    expect.objectContaining({ id: 'timed-inside' }),
    expect.objectContaining({ id: 'all-day-inside' }),
  ]);
});

test('a limit keeps the first selected rows in table order, and a limit on an embed keeps every row', async () => {
  const tables = { exports: [{ id: 'first' }, { id: 'second' }, { id: 'third' }] };
  const ids = (data: unknown) => (Array.isArray(data) ? data.map((row: { id: string }) => row.id) : data);
  const limited = await createInMemoryAdmin(tables).from('exports').select('id').limit(2);
  const embedLimited = await createInMemoryAdmin(tables)
    .from('exports')
    .select('id')
    .limit(1, { referencedTable: 'parts' });

  expect(ids(limited.data)).toEqual(['first', 'second']);
  expect(ids(embedLimited.data)).toEqual(['first', 'second', 'third']);
});

test('embedded order uses each key before the limit and preserves the seed and parent order', async () => {
  const parts = [
    { rank: 2, id: 'c' },
    { rank: 10, id: 'b' },
    { rank: 10, id: 'a' },
  ];
  const admin = createInMemoryAdmin({
    exports: [
      { id: 'second', parts },
      { id: 'first', parts: [] },
    ],
  });
  const { data } = await admin
    .from('exports')
    .select('id, parts(*)')
    .order('id')
    .order('rank', { referencedTable: 'parts', ascending: false })
    .order('id', { referencedTable: 'parts' })
    .limit(1, { referencedTable: 'parts' });
  expect(data).toEqual([
    { id: 'second', parts: [{ rank: 10, id: 'a' }] },
    { id: 'first', parts: [] },
  ]);
  expect(parts.map((part) => part.id)).toEqual(['c', 'b', 'a']);
});

test('an exact-count range beyond the selected rows answers PGRST103; page one remains valid when empty', async () => {
  const admin = createInMemoryAdmin({ plans: [{ id: 'one' }] });
  expect((await admin.from('plans').select('*', { count: 'exact' }).range(50, 99)).error?.code).toBe(
    'PGRST103',
  );
  expect(await admin.from('plans').select('*', { count: 'exact' }).range(1, 50)).toEqual({
    data: [],
    error: null,
    count: 1,
  });
  expect((await admin.from('empty').select('*', { count: 'exact' }).range(0, 49)).data).toEqual([]);
});

test('a ->> filter compares the text of a top-level JSON key: a missing key or JSON null never matches, a number matches as text', async () => {
  const tables: InMemoryTables = {
    document_audit_events: [
      { id: 'text', event_payload: { documentId: 'doc-1' } },
      { id: 'missing', event_payload: { displayName: 'doc-1' } },
      { id: 'json-null', event_payload: { documentId: null } },
      { id: 'number', event_payload: { documentId: 7 } },
      { id: 'array', event_payload: ['doc-1'] },
      { id: 'no-json', event_payload: null },
    ],
  };
  const ids = async (value: unknown) => {
    const { data } = await createInMemoryAdmin(tables)
      .from('document_audit_events')
      .select('id')
      .eq('event_payload->>documentId', value);
    return Array.isArray(data) ? data.map((row) => row.id) : data;
  };
  expect(await ids('doc-1')).toEqual(['text']);
  expect(await ids('7')).toEqual(['number']);
  expect(await ids(7)).toEqual([]);
  expect(await ids(null)).toEqual([]);
});

test('a ->> filter on a nested value is refused instead of answered differently from Postgres', async () => {
  const query = createInMemoryAdmin({
    events: [{ id: 'nested', event_payload: { documentId: { id: 'doc-1' } } }],
  })
    .from('events')
    .select('id')
    .eq('event_payload->>documentId', 'doc-1');
  await expect(Promise.resolve(query)).rejects.toThrow('not modeled');
});

test('a filter below a single embed empties only the inner embed; `!inner` on the way takes the outer one along', async () => {
  const read = async (select: string, column: string) => {
    const { data } = await createInMemoryAdmin({
      jobs: [
        {
          id: 'job',
          project: {
            id: 'project',
            client: { id: 'client', organization_id: 'other' },
            assigned: [
              { id: 'own', organization_id: 'own' },
              { id: 'foreign', organization_id: 'other' },
            ],
          },
        },
      ],
    })
      .from('jobs')
      .select(select)
      .eq(column, column.startsWith('project.client') ? 'own' : 'none');
    return Array.isArray(data) ? data.map((row) => row.project) : data;
  };
  const client = 'project.client.organization_id';
  const assigned = 'project.assigned.organization_id';

  expect(await read('id, project:projects(id, client:clients(id))', client)).toMatchObject([
    { id: 'project', client: null, assigned: [{ id: 'own' }, { id: 'foreign' }] },
  ]);
  expect(await read('id, project:projects(id, assigned:jobs(id))', assigned)).toMatchObject([
    { id: 'project', client: { id: 'client' }, assigned: [] },
  ]);
  expect(await read('id, project:projects!inner(id, client:clients(id))', client)).toMatchObject([
    { id: 'project', client: null },
  ]);
  expect(await read('id, project:projects(id, client:clients!inner(id))', client)).toEqual([null]);
  expect(await read('id, project:projects(id, assigned:jobs!inner(id))', assigned)).toEqual([null]);
  expect(await read('id, project:projects!inner(id, client:clients!inner(id))', client)).toEqual([]);
});

test('a filter on an embed the select names never drops its parent; an embedded ->> filter tests each item; an embed limit keeps its first items, [] when unseeded', async () => {
  const tables: InMemoryTables = {
    threads: [
      { id: 'unseeded' },
      {
        id: 'seeded',
        items: [
          { id: 'empty', kind: 'assistant_message', body: { text: '' } },
          { id: 'blank', kind: 'assistant_message', body: { text: '\n\n' } },
          { id: 'tool', kind: 'tool_call', body: { text: 'Werkzeug' } },
          { id: 'newest-words', kind: 'user_message', body: { text: 'Hallo' } },
          { id: 'no-text', kind: 'user_message', body: {} },
          { id: 'older-words', kind: 'assistant_message', body: { text: 'Servus' } },
        ],
      },
    ],
  };
  const read = (limit: number) =>
    createInMemoryAdmin(tables)
      .from('threads')
      .select('id, items(body)')
      .in('items.kind', ['user_message', 'assistant_message'])
      .filter('items.body->>text', 'match', '\\S')
      .limit(limit, { referencedTable: 'items' });
  const shape = (data: unknown) =>
    Array.isArray(data)
      ? data.map((row) => [row.id, row.items.map((item: { id: string }) => item.id)])
      : data;

  expect(shape((await read(5)).data)).toEqual([
    ['unseeded', []],
    ['seeded', ['newest-words', 'older-words']],
  ]);
  expect(shape((await read(1)).data)).toEqual([
    ['unseeded', []],
    ['seeded', ['newest-words']],
  ]);
});

test('an ilike filter on an embedded ->> text keeps a !inner parent only while an item holds the pattern, any case', async () => {
  const admin = createInMemoryAdmin({
    ai_threads: [
      {
        id: 'match',
        ai_thread_items: [{ body: { text: 'Der Brenner von VIESSMANN' } }, { body: { text: 'Danke' } }],
      },
      { id: 'other', ai_thread_items: [{ body: { text: 'Heizkörper entlüften' } }] },
    ],
  });
  const { data } = await admin
    .from('ai_threads')
    .select('id, ai_thread_items!inner(body)')
    .filter('ai_thread_items.body->>text', 'ilike', '%viessmann%');
  expect(data).toEqual([{ id: 'match', ai_thread_items: [{ body: { text: 'Der Brenner von VIESSMANN' } }] }]);
});

test('a null column passes no comparison and no negated list, and `not is null` drops it', async () => {
  const from = () =>
    createInMemoryAdmin({
      time_segments: [
        { id: 'ended', ended_at: '2026-10-27T09:00:00.000Z' },
        { id: 'running', ended_at: null },
      ],
    })
      .from('time_segments')
      .select('id');
  const reads = {
    not: from().not('ended_at', 'is', null),
    notIn: from().not('ended_at', 'in', '(other)'),
    neq: from().neq('ended_at', 'other'),
    gt: from().gt('ended_at', DAY_START),
    lt: from().lt('ended_at', '2030'),
    lte: from().lte('ended_at', '2030'),
    or: from().or('ended_at.lt.2030,ended_at.gt.2030'),
  };
  for (const [name, read] of Object.entries(reads)) {
    const { data } = await read;
    expect({ name, data }).toEqual({ name, data: [expect.objectContaining({ id: 'ended' })] });
  }
  expect((await from().not('id', 'in', '(ended,other)')).data).toEqual([
    expect.objectContaining({ id: 'running' }),
  ]);
  expect(() => from().not('id', 'eq', 'ended')).toThrow('not modeled');
});
