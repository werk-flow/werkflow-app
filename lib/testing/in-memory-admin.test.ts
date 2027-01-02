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

test('a foreign key hint preserves the alias and the difference between outer and inner embeds', async () => {
  const own = { id: 'own', job: { organization_id: 'a' } };
  const admin = createInMemoryAdmin({
    planning_occurrences: [own, { id: 'other', job: { organization_id: 'b' } }],
  });
  const read = (join: '' | '!inner') =>
    admin
      .from('planning_occurrences')
      .select(`id, job:jobs!planning_occurrences_job_id_fkey${join}(organization_id)`)
      .eq('job.organization_id', 'a');
  expect((await read('')).data).toEqual([own, { id: 'other', job: null }]);
  expect((await read('!inner')).data).toEqual([own]);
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
