import { appendFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  countsSql,
  clockedOutSql,
  removalSql,
  timeSql,
  workSql,
} from '../../../lib/testing/load/company-seed';
import {
  arrivals,
  lockWaits,
  ROUNDS,
  shapeOf,
  surplus,
  type Pattern,
} from '../../../lib/testing/load/replay-plan';
import { berlinDateAtOffset } from '../../golden/support/date-ownership';
import { currentRunKey, runDirectory } from '../../golden/support/run-state';
import { loadWorld, type TestUser, type TestWorld } from '../../golden/support/world';
import { expect, test } from '../support/fixtures';
import {
  databaseLog,
  gatewayLog,
  limitDatabase,
  MICRO,
  onBoatMachine,
  psql,
  requireBoatMachine,
  restoreStack,
  stackVersions,
  startApp,
  stopRealtime,
  watchMachine,
  type AppProcesses,
  type Limits,
} from '../support/morning/machine';
import {
  createPeople,
  expireSession,
  fieldPeople,
  signInAll,
  type CookieJar,
  type Person,
} from '../support/morning/people';
import { openOfficePages, type OfficePages } from '../support/morning/office-pages';
import { logInstant, pace } from '../support/morning/pace';
import { recordJourney, type Recording } from '../support/morning/recording';
import { replayJourney, type Journey } from '../support/morning/replay';
import { reportTable, type PatternResult } from '../support/morning/report';

// What happens when 35 people clock in at 7:00 on a database as small as production's
// (werk-flow/werkflow-planning#1225). A measurement on a branch that never merges: it limits the
// stack's database to Supabase's Micro size and loads it, so it runs on a Boat machine only.
//
// Not measured: production itself. App, load and database share one machine, so the numbers compare
// the patterns of this run and are no production times.

/** The seed check proves the company, the limits and one person's journey before a full run is paid for. */
const scope = (): 'seed-check' | 'full' => 'full';
const APP_PROCESSES = 4;
/** People measured one after another in the pattern "alone", so a round holds more than one value. */
const ALONE = 3;
/** Start pages of Admin and Büro that stay open all along, each in a real browser. */
const officePageCount = (): number => (scope() === 'full' ? 5 : 1);

// A trace of the open office pages would load the processors the measurement needs.
test.use({ trace: scope() === 'full' ? 'off' : 'retain-on-failure' });

const state: {
  users: { office: TestUser[]; field: TestUser[] } | null;
  office: CookieJar[];
  field: Person[];
  limits: Limits | null;
  app: AppProcesses | null;
  officePages: OfficePages | null;
  recording: Recording | null;
  since: string;
  counts: string;
  results: PatternResult[];
} = {
  users: null,
  office: [],
  field: [],
  limits: null,
  app: null,
  officePages: null,
  recording: null,
  since: '',
  counts: '',
  results: [],
};

function present<Value>(value: Value | null | undefined, name: string): Value {
  if (value === null || value === undefined) throw new Error(`An earlier test did not prepare: ${name}.`);
  return value;
}

const evidencePath = (name: string): string => resolve(runDirectory(currentRunKey()), name);

/** Kept in the run's folder: what a test prints stays on the Boat machine. */
const note = (text: string): void => appendFileSync(evidencePath('morning-notes.log'), `${text}\n`);

function save(): void {
  const { results, limits, counts, recording } = state;
  writeFileSync(
    evidencePath('morning-clock-in.json'),
    JSON.stringify(
      { scope: scope(), micro: MICRO, limits, counts, plan: planOutline(recording), results },
      null,
      1,
    ),
  );
}

/** The journey's requests without their headers or bodies, which hold sessions. */
function planOutline(recording: Recording | null) {
  return recording?.plan.requests.map(({ step, shape, status, startedAt, endedAt, trigger }) => ({
    step,
    shape,
    status,
    ms: endedAt - startedAt,
    trigger,
  }));
}

function originPicker(): () => string {
  const { origins } = present(state.app, 'the app');
  let sent = 0;
  return () => {
    const origin = present(origins[sent % origins.length], 'an app process');
    sent += 1;
    return origin;
  };
}

/** Everybody is clocked out, and the given people's sessions ran out overnight. */
async function startOver(world: TestWorld, people: readonly Person[]): Promise<void> {
  await psql(clockedOutSql(world.orgId, state.since));
  for (const person of people) await expireSession(person.cookies);
}

function journeyOf(world: TestWorld, person: Person, nextOrigin: () => string): Promise<Journey> {
  return replayJourney({
    recording: present(state.recording, 'the recording'),
    from: present(state.field[0], 'the recorded person'),
    to: person,
    organizationId: world.orgId,
    nextOrigin,
  });
}

const failures = (journey: Journey): string[] =>
  journey.outcomes.flatMap(({ shape, failure }) => (failure ? [`${shape}: ${failure}`] : []));

/** The gateway's requests since then, as method and path without ids. */
async function backendRequests(since: string): Promise<string[]> {
  return (await gatewayLog(since)).flatMap((line) => {
    const match = /"([A-Z]+) (\/[^ "]*) HTTP/.exec(line);
    return match?.[1] && match[2] ? [shapeOf(match[1], match[2].split('?')[0] ?? '')] : [];
  });
}

/** Everybody's jobs of today, once each. */
const jobsToday = (): string[] => [...new Set(state.field.flatMap((person) => person.jobIds))];

/**
 * How many of `people` have exactly one open session with one open work segment, and how many open
 * sessions the company has. "Arbeit starten" names no job, so a segment with one would be another act.
 */
async function clockedInOnce(
  world: TestWorld,
  people: readonly Person[],
): Promise<{ clockedIn: number; openSessions: number }> {
  const answer = await psql(`
    with open_sessions as (
      select session.user_id, (select count(*) from public.time_segments segment
        where segment.session_id = session.id and segment.employee_record_id = session.employee_record_id
          and segment.ended_at is null and segment.kind = 'work' and segment.job_id is null) as segments
      from public.time_sessions session where session.organization_id = '${world.orgId}' and session.ended_at is null)
    select (select count(*) from (select user_id from open_sessions
        where user_id in (${people.map((person) => `'${person.userId}'`).join(', ')})
        group by user_id having count(*) = 1 and sum(segments) = 1) once),
      (select count(*) from open_sessions);`);
  const [clockedIn, openSessions] = answer.split('|').map(Number);
  return { clockedIn: clockedIn ?? 0, openSessions: openSessions ?? 0 };
}

async function measure(world: TestWorld, round: number, pattern: Pattern): Promise<void> {
  const turn = [...state.field.keys()].map((index) => (index + round * 11) % state.field.length);
  const order = turn.map((index) => present(state.field[index], 'a field worker'));
  const people = pattern === 'alone' ? order.slice(0, ALONE) : order;
  await startOver(world, people);
  const officePages = present(state.officePages, 'the office pages');
  // Clocking everybody out made these pages read too; those reads belong to no pattern.
  await officePages.finish();
  const stop = await watchMachine(present(state.app, 'the app').pids);
  officePages.begin();
  const nextOrigin = originPicker();
  const journeys: Journey[] = [];
  if (pattern === 'alone') {
    for (const person of people) journeys.push(await journeyOf(world, person, nextOrigin));
  } else {
    const offsets = arrivals(people.length, pattern === 'burst' ? 5_000 : 60_000);
    journeys.push(
      ...(await Promise.all(
        people.map(async (person, index) => {
          await pace(offsets[index] ?? 0);
          return journeyOf(world, person, nextOrigin);
        }),
      )),
    );
  }
  const officeReads = await officePages.finish();
  const machine = await stop();
  const shown = await officePages.shown(
    people.map((person) => person.userId),
    jobsToday(),
  );
  const { clockedIn, openSessions } = await clockedInOnce(world, people);
  state.results.push({
    round,
    pattern,
    people: people.length,
    clockedIn,
    openSessions,
    journeys,
    office: { pages: officePages.count, reads: officeReads, shown, jobsToday: jobsToday().length },
    machine,
    lockWaits: lockWaits(await databaseLog(machine.since)),
  });
  save();
}

test.describe('LOAD-MORNING 35 people clock in at seven @AUDIT-PERFORMANCE-MORNING', () => {
  // One company, one limited database: a step without the one before it measures nothing.
  test.describe.configure({ mode: 'serial' });

  test.afterEach(({}, testInfo) => {
    note(`${testInfo.title}: ${Math.round(testInfo.duration / 1000)} s, ${testInfo.status}`);
  });

  // After a failure too: five years of rows on a database of Micro's size would hold up the world's
  // cleanup while the machine is paid for. Each act runs whatever the one before it did.
  test.afterAll(async () => {
    if (!onBoatMachine()) return;
    const failed: unknown[] = [];
    for (const act of [
      async () => state.officePages?.close(),
      async () => state.app?.stop(),
      restoreStack,
      async () => psql(removalSql(loadWorld().orgId)),
    ])
      await act().catch((error: unknown) => failed.push(error));
    if (failed.length) throw new AggregateError(failed, 'The measurement did not clean up after itself.');
  });

  test('the company has 40 people with their own sign-ins', async ({ world }) => {
    requireBoatMachine();
    // Before the seed: a run on another stack than the one it was cleared for proves nothing.
    note(`stack ${JSON.stringify(await stackVersions())}`);
    state.users = await createPeople(world, berlinDateAtOffset(-5 * 365 - 1));
    expect(state.users.office.length + state.users.field.length).toBe(40);
  });

  test('five years of work stand in the database', async ({ world }) => {
    requireBoatMachine();
    await stopRealtime();
    await psql(workSql(world.orgId, world.users.admin.id, world.users.employee.id));
  });

  test('five years of recorded time stand in the database', async ({ world }) => {
    requireBoatMachine();
    await psql(timeSql(world.orgId, world.users.admin.id, world.users.employee.id));
    state.counts = await psql(countsSql(world.orgId));
    note(`rows and megabytes per table\n${state.counts}`);
    save();
  });

  test("the database has Micro's size and the stack is healthy", async ({ world }) => {
    requireBoatMachine();
    const users = present(state.users, 'the people');
    state.limits = await limitDatabase();
    note(`limits ${JSON.stringify(state.limits)}`);
    state.app = await startApp(APP_PROCESSES);
    const numbers = await psql(
      `select job_number, id from public.jobs where organization_id = '${world.orgId}' and job_number ~ '^AUF-\\d{1,2}$';`,
    );
    const ids = new Map(
      numbers.split('\n').map((line): [string, string] => {
        const [number = '', id = ''] = line.split('|');
        return [number, id];
      }),
    );
    state.field = await fieldPeople(world, users.field, (number) =>
      present(ids.get(`AUF-${number}`), 'a job'),
    );
    state.office = await signInAll(users.office, world.orgId);
    state.since = await psql(
      'select to_char(now() at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\');',
    );
    save();
  });

  test('the replay sends what a real browser sends', async ({ browser, world }) => {
    requireBoatMachine();
    const { origins } = present(state.app, 'the app');
    const origin = present(origins[0], 'an app process');
    // The third person has another tour: the second shares the recorded person's jobs.
    const [recorded, warmUp, compared] = state.field;
    const record = async (person: Person): Promise<Recording> => {
      await startOver(world, [person]);
      return recordJourney({ browser, origin, person, organizationId: world.orgId });
    };
    // The first journey fills the app's five-minute caches of the company; the second is the plan.
    await record(present(warmUp, 'a warm-up person'));
    let since = logInstant();
    state.recording = await record(present(recorded, 'the recorded person'));
    const browserRequests = await backendRequests(since);
    save();

    const person = present(compared, 'the compared person');
    await startOver(world, [person]);
    since = logInstant();
    const journey = await journeyOf(world, person, () => origin);
    const replayRequests = await backendRequests(since);
    const difference = {
      browser: browserRequests.length,
      replay: replayRequests.length,
      onlyBrowser: surplus(browserRequests, replayRequests),
      onlyReplay: surplus(replayRequests, browserRequests),
      unknownRsc: state.recording.unknownRsc,
      lostAnswers: state.recording.lostAnswers,
    };
    note(`browser and replay at the gateway ${JSON.stringify(difference, null, 1)}`);
    writeFileSync(
      evidencePath('morning-replay-check.json'),
      JSON.stringify({ difference, journey }, null, 1),
    );
    expect(failures(journey), 'every answer is the one the browser got').toEqual([]);
    expect(journey.channelReadyMs).not.toBeNull();
    const differing = Math.abs(replayRequests.length - browserRequests.length);
    expect(differing, 'the app asks Supabase as often for both').toBeLessThanOrEqual(
      Math.ceil(browserRequests.length * 0.05),
    );
  });

  test('the office has its start pages open', async ({ browser }) => {
    requireBoatMachine();
    state.officePages = await openOfficePages({
      browser,
      origins: present(state.app, 'the app').origins,
      jars: state.office.slice(0, officePageCount()),
    });
    expect(state.officePages.count).toBe(officePageCount());
  });

  test('every app process and every cache is warm', async ({ world }) => {
    requireBoatMachine();
    const people = scope() === 'full' ? state.field : state.field.slice(3, 7);
    await startOver(world, people);
    const officePages = present(state.officePages, 'the office pages');
    await officePages.finish();
    officePages.begin();
    const nextOrigin = originPicker();
    const offsets = arrivals(people.length, people.length * 1_500);
    const journeys = await Promise.all(
      people.map(async (person, index) => {
        await pace(offsets[index] ?? 0);
        return journeyOf(world, person, nextOrigin);
      }),
    );
    expect(journeys.flatMap(failures)).toEqual([]);
    expect(await clockedInOnce(world, people)).toEqual({
      clockedIn: people.length,
      openSessions: people.length,
    });
    // Before the first round, so that a page without its rows is never measured.
    await officePages.finish();
    const jobs = jobsToday();
    const shown = await officePages.shown(
      people.map((person) => person.userId),
      jobs,
    );
    note(
      `office calendars after the warm-up ${JSON.stringify(shown)}, of ${people.length} people and ${jobs.length} jobs`,
    );
    expect(shown).toEqual(shown.map(() => ({ running: people.length, jobs: jobs.length })));
  });

  const rounds = scope() === 'full' ? ROUNDS : [['alone'] as const];
  for (const [round, patterns] of rounds.entries())
    for (const pattern of patterns)
      test(`round ${round + 1}, ${pattern}`, async ({ world }) => {
        requireBoatMachine();
        await measure(world, round + 1, pattern);
      });

  test('the numbers stand in the run', async ({}, testInfo) => {
    requireBoatMachine();
    const table = reportTable(state.results, present(state.limits, 'the limits'));
    note(`${table}`);
    writeFileSync(evidencePath('morning-clock-in.md'), table);
    await testInfo.attach('morning-clock-in.md', { body: table, contentType: 'text/markdown' });
    await testInfo.attach('morning-clock-in.json', {
      path: evidencePath('morning-clock-in.json'),
      contentType: 'application/json',
    });
  });
});
