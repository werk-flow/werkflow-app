import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@werkflow/database-types';
import { ROW_PAGE_SIZE } from '@/lib/supabase/query-batches';
import * as admin from '@/lib/supabase/admin';
import { readJobById, readJobByNumber } from './job-detail-reads';
import { isWorkAbsent } from './work-absence';

const employee = { orgId: 'company', userId: 'worker', isManagerOrAbove: false };
const job = {
  id: 'job',
  organization_id: employee.orgId,
  job_number: 'A-1',
  project_id: 'project',
  client_id: 'direct',
  site_id: 'site',
  contact_id: 'contact',
};
const member = {
  id: 'member',
  job_id: job.id,
  organization_id: employee.orgId,
  user_id: employee.userId,
  assigned_at: '2026-01-01',
  assigned_by: 'office',
};
const team = [member];
const rows: Record<string, Record<string, unknown>[]> = {
  jobs: [job, { ...job, id: 'foreign', organization_id: 'other' }],
  job_assignments: team,
  profiles: [{ id: employee.userId, first_name: 'Kim', email: 'office@example.test' }],
  projects: [{ id: 'project', client_id: 'customer', organization_id: employee.orgId }],
  clients: [{ id: 'customer', organization_id: employee.orgId, name: 'Kunde' }],
  client_sites: [{ id: 'site', organization_id: employee.orgId }],
  client_contacts: [{ id: 'contact', organization_id: employee.orgId }],
  planning_occurrences: [],
};
const failing = new Set<string>();
const requested: string[] = [];
const rounds = new Map<string, number>();
let round = 0;
let embed: unknown;
let visitCount: unknown;
let jobQuery: URLSearchParams;
let failPage = false;

// Run the reader through PostgREST's real builder, including the tenant and job filters.
async function respond(input: RequestInfo | URL) {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const table = url.pathname.split('/').at(-1) ?? '';
  requested.push(table);
  rounds.set(table, round);
  // Let all starts in this turn reach fetch before any response is available.
  await new Promise<void>((resolve) => setImmediate(resolve));
  round++;
  const query = url.searchParams;
  const select = query.get('select') ?? '';
  const embedded = table === 'jobs' && select.includes('detail_team:job_assignments(*)');
  if (embedded) jobQuery = query;
  if (
    failing.has(table) ||
    (embedded && failing.has('job_assignments')) ||
    (embedded && select.includes('planning_occurrences') && failing.has('planning_occurrences')) ||
    (table === 'job_assignments' && failPage)
  )
    return Response.json({ code: '08006', message: 'connection failed' }, { status: 400 });
  const result = (rows[table] ?? []).filter((row) =>
    [...url.searchParams].every(
      ([key, value]) => key.includes('.') || !value.startsWith('eq.') || row[key] === value.slice(3),
    ),
  );
  const offset = Number(query.get('offset'));
  const page = result.slice(offset, offset + ROW_PAGE_SIZE);
  return Response.json(
    embedded ? page.map((row) => ({ ...row, detail_team: embed, scheduled_visits: visitCount })) : page,
  );
}

const client = createClient<Database>('http://127.0.0.1:54321', 'synthetic-key', {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: Object.assign(respond, { preconnect: fetch.preconnect }) },
});
const createAdmin = spyOn(admin, 'createSupabaseAdminClient').mockReturnValue(client);
const logged = spyOn(console, 'error').mockImplementation(() => undefined);
beforeEach(() => {
  failing.clear();
  embed = team;
  visitCount = [{ count: 1 }];
  jobQuery = new URLSearchParams();
  failPage = false;
  rounds.clear();
  round = 0;
  requested.length = 0;
  rows.job_assignments = team;
  logged.mockClear();
});
afterAll(() => {
  createAdmin.mockRestore();
  logged.mockRestore();
});

const read = () => readJobByNumber(employee, job.job_number, 'detail');

test('the job lookup counts scheduled visits by job, never by legacy source or a separate request', async () => {
  expect((await read()).success).toBe(true);
  expect(requested).not.toContain('planning_occurrences');
  expect(jobQuery.get('select')).toContain(
    'scheduled_visits:planning_occurrences!planning_occurrences_job_id_fkey(count)',
  );
  expect(jobQuery.get('scheduled_visits.organization_id')).toBe(`eq.${employee.orgId}`);
  expect(jobQuery.get('scheduled_visits.status')).toBe('eq.scheduled');
});

test('an assigned worker gets the project customer, visits and field-only team details', async () => {
  expect(await read()).toMatchObject({
    success: true,
    job: {
      id: job.id,
      client: { id: 'customer', name: 'Kunde' },
      scheduledVisitCount: 1,
      assignments: [{ firstName: 'Kim', email: null }],
    },
  });
});

test('another organization and a missing job stay absent even with a failing project read', async () => {
  failing.add('projects');
  for (const id of ['foreign', 'missing']) {
    // A field worker hears what a job of others answers; only the office hears that it is missing.
    for (const [caller, error] of [
      [employee, 'not_authorized'],
      [{ ...employee, isManagerOrAbove: true }, 'job_not_found'],
    ] as const) {
      const result = await readJobById(caller, id, 'detail');
      expect(result).toEqual({ success: false, error });
      expect(!result.success && isWorkAbsent(result.error)).toBe(true);
    }
  }
  expect(logged).not.toHaveBeenCalled();
});

test('only the team grants access and visit count and project failures stay private on denial', async () => {
  rows.job_assignments = [
    { ...member, user_id: 'coworker' },
    { ...member, organization_id: 'other' },
    { ...member, job_id: 'another' },
  ];
  embed = [{ ...member, user_id: 'coworker' }];
  expect(await read()).toEqual({ success: false, error: 'not_authorized' });
  visitCount = undefined;
  expect(await read()).toEqual({ success: false, error: 'not_authorized' });
  visitCount = [{ count: 1 }];
  failing.add('projects');
  const denied = await read();
  expect(denied).toEqual({ success: false, error: 'not_authorized' });
  expect(!denied.success && isWorkAbsent(denied.error)).toBe(true);
  expect(requested).toContain('projects');
  expect(logged).not.toHaveBeenCalled();
});

for (const table of Object.keys(rows)) {
  test(`a failed ${table} read logs a failure and never reports absence`, async () => {
    failing.add(table);
    const result = await read();
    expect(result).toEqual({ success: false, error: 'load_failed' });
    expect(!result.success && isWorkAbsent(result.error)).toBe(false);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged).toHaveBeenCalledWith(expect.any(String), { code: '08006' });
  });
}

test('the office gets the exact visit total by id, including zero and more than a page', async () => {
  for (const count of [0, ROW_PAGE_SIZE + 1]) {
    visitCount = [{ count }];
    const result = await readJobById({ ...employee, isManagerOrAbove: true }, job.id, 'detail');
    expect(result).toMatchObject({ success: true, job: { scheduledVisitCount: count } });
  }
  expect(requested).not.toContain('planning_occurrences');
});

test('a missing or malformed visit count fails the read instead of allowing a schedule edit', async () => {
  for (visitCount of [
    undefined,
    null,
    [],
    [null],
    [{}],
    [{ count: '0' }],
    [{ count: -1 }],
    [{ count: 0.5 }],
    [{ count: 0 }, { count: 1 }],
  ]) {
    expect(await read()).toEqual({ success: false, error: 'load_failed' });
    expect(logged).toHaveBeenCalledWith(expect.any(String), { code: 'malformed_result' });
    logged.mockClear();
  }
});

test('customer, team names and relations start together after the job and project', async () => {
  expect((await read()).success).toBe(true);
  expect(requested).not.toContain('job_assignments');
  for (const table of ['clients', 'client_sites', 'client_contacts'])
    expect(rounds.get(table)).toBe(rounds.get('profiles'));
});

test('a missing or malformed team fails closed before a profile is read', async () => {
  for (embed of [
    undefined,
    null,
    {},
    [null],
    [{ user_id: employee.userId }],
    [{ ...member, organization_id: 'other' }],
  ]) {
    expect(await read()).toEqual({ success: false, error: 'load_failed' });
  }
  expect(requested).not.toContain('profiles');
  expect(logged).toHaveBeenCalledTimes(6);
});

test('only the complete team decides access when the caller falls beyond the embed', async () => {
  const coworkers = Array.from({ length: ROW_PAGE_SIZE }, (_, i) => ({
    ...member,
    id: String(i),
    user_id: String(i),
  }));
  embed = coworkers;
  rows.job_assignments = [...coworkers, member];
  const result = await read();
  expect(result.success && result.job.assignments).toHaveLength(ROW_PAGE_SIZE + 1);
  // While the complete team cannot be read, only a caller the job read names hears of the failure.
  failPage = true;
  expect(await read()).toEqual({ success: false, error: 'not_authorized' });
  embed = [member, ...coworkers.slice(1)];
  expect(await read()).toEqual({ success: false, error: 'load_failed' });
  expect(logged).toHaveBeenCalledTimes(2);
});
