// The job list over the in-memory database: how often it waits in a row, and
// whose customers it names. The file spawns itself: module mocks stay in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import {
  ORGANIZATION_A,
  ORGANIZATION_B,
  installActionWorld,
} from '@/lib/testing/fixtures/action-boundary-world';
import { createInMemoryAdmin } from '@/lib/testing/fixtures/in-memory-admin';

const FIXTURE_FLAG = 'JOB_LIST_SERVER_FIXTURE';
const id = (kind: number, index: number): string => `8c0000${kind}0-0000-4000-8000-00000000000${index}`;
const callerId = id(1, 1);
const customers = { own: id(2, 1), projectOwn: id(2, 2), foreign: id(2, 3) };
const jobs = { named: id(3, 1), withoutCustomer: id(3, 2), foreignCustomer: id(3, 3), foreignJob: id(3, 4) };
const projects = { named: id(4, 1), foreignCustomer: id(4, 2) };

async function runFixture(): Promise<void> {
  // PostgREST embeds the row the foreign key names, whatever its organization.
  const customerRow = (customerId: string | null) =>
    customerId === null
      ? null
      : {
          id: customerId,
          name: `Kunde ${customerId.slice(-1)}`,
          organization_id: customerId === customers.foreign ? ORGANIZATION_B : ORGANIZATION_A,
        };
  const work = (workId: string, customerId: string | null, organizationId = ORGANIZATION_A) => ({
    id: workId,
    organization_id: organizationId,
    client_id: customerId,
    client: customerRow(customerId),
  });
  const world = installActionWorld({
    jobs: [
      work(jobs.named, customers.own),
      work(jobs.withoutCustomer, null),
      work(jobs.foreignCustomer, customers.foreign),
      work(jobs.foreignJob, customers.foreign, ORGANIZATION_B),
    ],
    projects: [work(projects.named, customers.projectOwn), work(projects.foreignCustomer, customers.foreign)],
    job_assignments: [
      { id: id(5, 1), organization_id: ORGANIZATION_A, job_id: jobs.named, user_id: callerId },
      { id: id(5, 2), organization_id: ORGANIZATION_B, job_id: jobs.named, user_id: callerId },
    ],
  });

  const entry = (type: 'standalone-job' | 'project') => (entryId: string) => ({
    id: entryId,
    type,
    jobCount: 0,
    completedJobCount: 0,
    inProgressJobCount: 0,
    parkedJobCount: 0,
    cancelledJobCount: 0,
    interruptedByJobs: false,
    assignedUserIds: [],
  });
  const section = (entries: ReturnType<ReturnType<typeof entry>>[]) => ({
    entries,
    total: entries.length,
    sectionTotal: entries.length,
    statusCounts: { alle: entries.length, not_started: 0, in_progress: 0, interrupted: 0 },
  });
  const pages = {
    active: section([
      ...Object.values(jobs).map(entry('standalone-job')),
      { ...entry('project')(projects.named), jobCount: 3, completedJobCount: 2, cancelledJobCount: 1 },
    ]),
    parked: section([
      {
        ...entry('project')(projects.foreignCustomer),
        jobCount: 3,
        completedJobCount: 1,
        parkedJobCount: 3,
        cancelledJobCount: 1,
      },
    ]),
    archived: section([]),
  };

  /** The requests of each wait in a row; requests that start together are answered together. */
  let rounds: string[][] = [];
  let currentRound: { names: string[]; answered: Promise<void> } | null = null;
  const answered = (name: string): Promise<void> => {
    if (!currentRound) {
      const names: string[] = [];
      rounds.push(names);
      const round = new Promise<void>((resolve) => {
        setImmediate(() => {
          currentRound = null;
          resolve();
        });
      });
      currentRound = { names, answered: round };
    }
    currentRound.names.push(name);
    return currentRound.answered;
  };
  let failing: string | null = null;
  const lost = { data: null, error: { code: '08006', message: 'connection failure' }, count: null };
  mock.module('@/lib/supabase/admin', () => ({
    createSupabaseAdminClient: () => {
      const admin = createInMemoryAdmin(world.tables);
      return {
        from: (table: string) => {
          const query = admin.from(table);
          const read = query.then.bind(query);
          query.then = (onFulfilled, onRejected) =>
            answered(table)
              .then(() => (failing === table ? lost : read((result) => structuredClone(result))))
              .then(onFulfilled, onRejected);
          return query;
        },
        rpc: async (name: string, args: { p_queries: Record<string, { workStates?: boolean }> }) => {
          for (const query of Object.values(args.p_queries)) assert.equal(query.workStates, true);
          await answered(name);
          return failing === name ? lost : { data: pages, error: null };
        },
      };
    },
  }));
  const { countJobListEntries, readJobListPage } = await import('./list-server');
  const { jobListQuery } = await import('./list-page');
  const queries = { active: jobListQuery(), parked: jobListQuery(), archived: jobListQuery() };

  for (const role of ['buero', 'employee'] as const) {
    rounds = [];
    const page = await readJobListPage(
      { userId: callerId, orgId: ORGANIZATION_A, role, isManagerOrAbove: role === 'buero' },
      queries,
    );
    assert.ok(page !== 'load_failed');
    // The page of ids, then everything about them: the names cost no wait of their own.
    assert.deepEqual(
      rounds.map((round) => round.toSorted()),
      [['list_job_entries_page'], ['job_assignments', 'jobs', 'projects']],
    );
    // Work with another organization's customer stays in the list, and that customer stays unnamed.
    assert.deepEqual(
      page.jobs.map((job) => job.id),
      [jobs.named, jobs.withoutCustomer, jobs.foreignCustomer],
    );
    assert.deepEqual(
      page.projects.map((project) => project.id),
      [projects.named, projects.foreignCustomer],
    );
    // The page read counts the cancelled job among the completed and the parked ones; the list counts it once.
    assert.deepEqual(
      page.projects.map((project) => [
        project.jobCount,
        project.completedJobCount,
        project.parkedJobCount,
        project.cancelledJobCount,
      ]),
      [
        [3, 1, 0, 1],
        [3, 0, 2, 1],
      ],
    );
    // The browser gets the counts with the project alone, not once more with every entry of the page.
    assert.deepEqual(
      Object.values(page.pagination.pages).flatMap((shown) => shown.entries),
      [
        ...Object.values(jobs).map((jobId) => ({ id: jobId, type: 'standalone-job', assignedUserIds: [] })),
        { id: projects.named, type: 'project', assignedUserIds: [] },
        { id: projects.foreignCustomer, type: 'project', assignedUserIds: [] },
      ],
    );
    assert.deepEqual(page.clientMap, { [customers.own]: 'Kunde 1', [customers.projectOwn]: 'Kunde 2' });
    assert.deepEqual(page.jobAssignmentMap, { [jobs.named]: [callerId] });
    // The name travels once, in `clientMap`: neither the jobs nor the projects carry the embedded row.
    assert.equal(
      page.jobs.some((job) => 'client' in job),
      false,
    );
    assert.equal(
      page.projects.every((project) => project.client === null),
      true,
    );
  }

  for (const read of ['list_job_entries_page', 'jobs', 'projects', 'job_assignments']) {
    failing = read;
    const context = {
      userId: callerId,
      orgId: ORGANIZATION_A,
      role: 'buero',
      isManagerOrAbove: true,
    } as const;
    assert.equal(
      await readJobListPage(context, queries),
      'load_failed',
      `a failed ${read} read must fail the page`,
    );
  }

  failing = null;
  pages.active.entries = [{ ...entry('project')(projects.named), jobCount: 1, interruptedByJobs: true }];
  const office = { userId: callerId, orgId: ORGANIZATION_A, role: 'buero', isManagerOrAbove: true } as const;
  assert.equal(await countJobListEntries(office, 'active', queries.active), pages.active.total);
  const interrupted = await readJobListPage(office, queries);
  assert.ok(interrupted !== 'load_failed' && interrupted.projects[0]?.interruptedByJobs);
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the job list names its customers without a wait of its own, and never one of another organization', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
