import { appendFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  countsSql,
  clockedOutSql,
  removalSql,
  timeSql,
  workSql,
} from '../../../lib/testing/load/company-seed';
import { arrivals, ROUNDS, shapeOf, surplus, type Pattern } from '../../../lib/testing/load/replay-plan';
import { isDecided } from '../../../lib/testing/load/join-verdict';
import { ALL_TABLES, BLOCKS } from '../../../lib/testing/load/live-channel-plan';
import { berlinDateAtOffset } from '../../golden/support/date-ownership';
import { currentRunKey, runDirectory } from '../../golden/support/run-state';
import { loadWorld, type TestUser, type TestWorld } from '../../golden/support/world';
import { expect, test } from '../support/fixtures';
import { measureGroup, type ChannelMachine, type GroupResult } from '../support/morning/channel-groups';
import { channelTable } from '../support/morning/channel-report';
import {
  changeSettings,
  databaseLog,
  gatewayLog,
  joinStatements,
  limitDatabase,
  MICRO,
  onBoatMachine,
  psql,
  realtimeIsQuiet,
  realtimeLog,
  requireBoatMachine,
  restoreStack,
  setRealtimePool,
  stackVersions,
  startApp,
  stopRealtime,
  watchMachine,
  type AppProcesses,
  type Limits,
} from '../support/morning/machine';
import {
  accessToken,
  createPeople,
  expireSession,
  fieldPeople,
  signInAll,
  type CookieJar,
  type Person,
} from '../support/morning/people';
import { openOfficePages, type OfficePages } from '../support/morning/office-pages';
import { logInstant, nowMs, pace } from '../support/morning/pace';
import { recordJourney, type Recording } from '../support/morning/recording';
import { startReplay, type Journey, type Replay } from '../support/morning/replay';
import { playCrowd, playInTurn, type Crowd } from '../support/morning/crowd';
import { reportTable } from '../support/morning/report';
import { recordRound, type PatternResult, type Sessions } from '../support/morning/rounds';
import { parted, sideValue, there } from '../support/morning/side-values';

// What happens when 35 people clock in at 7:00 on a database as small as production's
// (werk-flow/werkflow-planning#1225). A measurement on a branch that never merges: it limits the
// stack's database to Supabase's Micro size and loads it, so it runs on a Boat machine only.
//
// Not measured: production itself. App, load and database share one machine, so the numbers compare
// the patterns of this run and are no production times.

/**
 * The seed check proves the company, the limits and one person's journey before a full run is paid for.
 * `channels` measures only how many pages get their live channel (werk-flow/werkflow-planning#1286).
 */
const scope = (): 'seed-check' | 'full' | 'channels' => 'full';
const APP_PROCESSES = 4;
/** People measured one after another in the pattern "alone", so a round holds more than one value. */
const ALONE = 3;
/** From the start of a pattern: with what stands around it, a round stays below the 240 s of a test. */
const JOURNEY_LIMIT_MS = 120_000;
/**
 * More rounds of 35 within 5 s after the nine: each one without a miss lowers the chance that is left.
 * They end once the rule has decided.
 * A round that would begin later than this is left out, so that the machine is used for an hour at most.
 */
const MORE_BURSTS = 5;
const MORE_UNTIL_MS = 35 * 60_000;
/** Realtime counts timeouts for 30 s: the next round starts without those of a failed one. */
const FORGOTTEN_MS = 33_000;
/** People of the warm-up whose journey may go wrong before the replay itself counts as wrong. */
const TOLERATED = 3;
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
  startedAt: number;
  results: PatternResult[];
  /** Rounds that could not begin, with the reason. */
  notRun: string[];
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
  startedAt: nowMs(),
  results: [],
  notRun: [],
};

function present<Value>(value: Value | null | undefined, name: string): Value {
  if (value === null || value === undefined) throw new Error(`An earlier test did not prepare: ${name}.`);
  return value;
}

const evidencePath = (name: string): string => resolve(runDirectory(currentRunKey()), name);

/** Kept in the run's folder: what a test prints stays on the Boat machine. */
const note = (text: string): void => appendFileSync(evidencePath('morning-notes.log'), `${text}\n`);

function save(): void {
  const { results, notRun, limits, counts, recording } = state;
  writeFileSync(
    evidencePath('morning-clock-in.json'),
    JSON.stringify(
      { scope: scope(), micro: MICRO, limits, counts, plan: planOutline(recording), results, notRun },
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

function journeyOf(world: TestWorld, person: Person, nextOrigin: () => string): Replay {
  return startReplay({
    recording: present(state.recording, 'the recording'),
    from: present(state.field[0], 'the recorded person'),
    to: person,
    organizationId: world.orgId,
    nextOrigin,
  });
}

const failures = (journey: Journey): string[] =>
  journey.outcomes.flatMap(({ shape, failure }) => (failure ? [`${shape}: ${failure}`] : []));

/** The gateway's requests between the two, as method and path without ids. */
async function backendRequests(since: string, until: string): Promise<string[]> {
  return (await gatewayLog(since, until)).flatMap((line) => {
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
async function clockedInOnce(world: TestWorld, people: readonly Person[]): Promise<Sessions> {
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

/** Everybody's journey and live channel: each person after their own offset, or one after another. */
function play(
  world: TestWorld,
  people: readonly Person[],
  offsets: readonly number[] | 'one after another',
): Promise<Crowd> {
  const nextOrigin = originPicker();
  const start = (person: number): Replay =>
    journeyOf(world, present(people[person], 'a person of the round'), nextOrigin);
  return offsets === 'one after another'
    ? playInTurn({ people: people.length, start, journeyLimitMs: JOURNEY_LIMIT_MS / people.length })
    : playCrowd({ offsets, start, journeyLimitMs: JOURNEY_LIMIT_MS });
}

async function measure(world: TestWorld, round: number, pattern: Pattern): Promise<void> {
  const turn = [...state.field.keys()].map((index) => (index + round * 11) % state.field.length);
  const order = turn.map((index) => present(state.field[index], 'a field worker'));
  const people = pattern === 'alone' ? order.slice(0, ALONE) : order;
  const officePages = present(state.officePages, 'the office pages');
  const prepared = await sideValue(async () => {
    await startOver(world, people);
    // Clocking everybody out made these pages read too; those reads belong to no pattern.
    const { quiet } = await officePages.finish(20_000);
    return { quiet, stop: await watchMachine(present(state.app, 'the app').pids) };
  }, 45_000);
  if ('missing' in prepared) {
    // Without everybody clocked out there is nothing to measure; the next round may start again.
    state.notRun.push(`round ${round}, ${pattern}: ${prepared.missing}`);
    save();
    return;
  }
  const { quiet, stop } = prepared.value;
  officePages.begin();
  const startedAt = logInstant();
  const crowd = await play(
    world,
    people,
    pattern === 'alone' ? 'one after another' : arrivals(people.length, pattern === 'burst' ? 5_000 : 60_000),
  );
  await recordRound({
    ...{ round, pattern, crowd, officePages, stop },
    users: people.map((person) => person.userId),
    jobs: jobsToday(),
    quietBefore: quiet,
    sessions: () => clockedInOnce(world, people),
    joins: joinStatements,
    databaseLog: () => databaseLog(startedAt),
    realtimeLog: () => realtimeLog(startedAt),
    keep: (result) => {
      if (!state.results.includes(result)) state.results.push(result);
      save();
    },
  });
  if (crowd.channels.some(({ facts }) => facts.reasons.length > 0)) await pace(FORGOTTEN_MS);
}

test.describe('LOAD-MORNING 35 people clock in at seven @AUDIT-PERFORMANCE-MORNING', () => {
  if (scope() === 'channels') return;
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
    state.startedAt = nowMs();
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
    const browserRequests = await backendRequests(since, state.recording.endedAt);
    save();

    const person = present(compared, 'the compared person');
    await startOver(world, [person]);
    since = logInstant();
    const alone = await playCrowd({
      offsets: [0],
      start: () => journeyOf(world, person, () => origin),
      journeyLimitMs: 60_000,
    });
    const replayRequests = await backendRequests(since, logInstant());
    const journey = there(present(alone.journeys[0], 'the compared journey'));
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
      JSON.stringify({ difference, journey, channels: alone.channels }, null, 1),
    );
    expect(failures(journey), 'every answer is the one the browser got').toEqual([]);
    expect(alone.channels[0]?.facts.readyMs, 'the live channel is there').toEqual(expect.any(Number));
    const differing = Math.abs(replayRequests.length - browserRequests.length);
    // A restart of Realtime makes a page read everything once more; that is no fault of the replay.
    const allowed = journey.catchUps === 1 ? 0.05 : 1;
    expect(differing, 'the app asks Supabase as often for both').toBeLessThanOrEqual(
      Math.ceil(browserRequests.length * allowed),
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
    const warmUp = await play(world, people, arrivals(people.length, people.length * 1_500));
    const journeys = parted(warmUp.journeys);
    const failed = journeys.values.flatMap(failures);
    const wrong = journeys.values.filter(({ outcomes }) => outcomes.some((outcome) => outcome.wrong)).length;
    const channels = warmUp.channels.map(({ facts }) => facts);
    note(`warm-up: ${JSON.stringify({ failed, wrong, broken: journeys.reasons, channels })}`);
    const sessions = await sideValue(() => clockedInOnce(world, people));
    const { quiet } = await officePages.finish();
    const jobs = jobsToday();
    const shown = await sideValue(() =>
      officePages.shown(
        people.map((person) => person.userId),
        jobs,
      ),
    );
    note(
      `after the warm-up ${JSON.stringify({ sessions, quiet, shown })}, of ${people.length} people and ${jobs.length} jobs`,
    );
    // What the load breaks is a result; only a replay that asks for the wrong thing ends the run here.
    expect(wrong, 'people who got an answer that is not theirs').toBeLessThanOrEqual(TOLERATED);
    if ('value' in sessions)
      expect(sessions.value.clockedIn, 'people clocked in exactly once').toBeGreaterThanOrEqual(
        people.length - TOLERATED,
      );
  });

  const rounds = scope() === 'full' ? ROUNDS : [['alone'] as const];
  for (const [round, patterns] of rounds.entries())
    for (const pattern of patterns)
      test(`round ${round + 1}, ${pattern}`, async ({ world }) => {
        requireBoatMachine();
        await measure(world, round + 1, pattern);
      });

  if (scope() === 'full')
    for (let more = 1; more <= MORE_BURSTS; more += 1)
      test(`round ${ROUNDS.length + more}, burst`, async ({ world }) => {
        requireBoatMachine();
        const verdicts = state.results.flatMap(({ verdict }) => ('value' in verdict ? [verdict.value] : []));
        const reason = isDecided(verdicts)
          ? 'the rule has decided'
          : nowMs() - state.startedAt >= MORE_UNTIL_MS
            ? "the machine's hour would not hold it"
            : null;
        if (reason) {
          state.notRun.push(`round ${ROUNDS.length + more}, burst: ${reason}`);
          save();
        } else await measure(world, ROUNDS.length + more, 'burst');
      });

  test('the numbers stand in the run', async ({}, testInfo) => {
    requireBoatMachine();
    const table = reportTable(state.results, present(state.limits, 'the limits'), state.notRun);
    note(`${table}`);
    writeFileSync(evidencePath('morning-clock-in.md'), table);
    await testInfo.attach('morning-clock-in.md', { body: table, contentType: 'text/markdown' });
    await testInfo.attach('morning-clock-in.json', {
      path: evidencePath('morning-clock-in.json'),
      contentType: 'application/json',
    });
  });
});

/** One machine for less than an hour: a group that would begin later is left out and named. */
const CHANNELS_LIMIT_MS = 52 * 60_000;
const channels: { startedAt: number; tokens: string[]; results: GroupResult[]; notes: string[] } = {
  startedAt: nowMs(),
  tokens: [],
  results: [],
  notes: [],
};

function saveChannels(): void {
  const { results, notes } = channels;
  writeFileSync(
    evidencePath('live-channels.json'),
    JSON.stringify({ micro: MICRO, limits: state.limits, blocks: BLOCKS, results, notes }, null, 1),
  );
  writeFileSync(evidencePath('live-channels.md'), channelTable(results, notes));
}

const CHANNEL_MACHINE: ChannelMachine = {
  watch: () => watchMachine([]),
  joinStatements,
  realtimeLog,
  change: changeSettings,
  isQuiet: realtimeIsQuiet,
};

test.describe('LOAD-CHANNELS 35 pages want their live channel at once @AUDIT-PERFORMANCE-MORNING', () => {
  if (scope() !== 'channels') return;
  // One limited database and one Realtime: two groups at once would measure each other.
  test.describe.configure({ mode: 'serial' });

  test.afterEach(({}, testInfo) => {
    note(`${testInfo.title}: ${Math.round(testInfo.duration / 1000)} s, ${testInfo.status}`);
  });

  test.afterAll(async () => {
    if (onBoatMachine()) await restoreStack();
  });

  test("40 people have their own sign-ins and the database has Micro's size", async ({ world }) => {
    requireBoatMachine();
    channels.startedAt = nowMs();
    note(`stack ${JSON.stringify(await stackVersions())}`);
    state.users = await createPeople(world, berlinDateAtOffset(-365));
    state.limits = await limitDatabase();
    saveChannels();
  });

  for (const [number, { name, pool, groups }] of BLOCKS.entries()) {
    test(`${number + 1}. ${name}: Realtime has ${pool} connections for new subscriptions`, async ({
      world,
    }) => {
      requireBoatMachine();
      const { office, field } = present(state.users, 'the people');
      const stored = await sideValue(() => setRealtimePool(pool), 120_000);
      // A session lasts an hour, and so may the run.
      const jars = await signInAll([...field, ...office], world.orgId);
      channels.tokens = await Promise.all(jars.map(accessToken));
      // The first join after a start also starts Realtime's connections, which no page should pay for.
      const first = await measureGroup({
        ...{ block: 'warm-up', pool, tokens: channels.tokens, organizationId: world.orgId },
        group: { pages: 1, withinMs: 0, joiner: 'once', tables: ALL_TABLES },
        machine: CHANNEL_MACHINE,
      });
      const connections =
        'value' in first.machine ? first.machine.value.database.livePoolConnections : 'not read';
      channels.notes.push(
        `${name}: pool ${pool}, stored ${JSON.stringify(stored)}, connections seen ${connections}, first page ${JSON.stringify(first.pages[0]?.facts)}`,
      );
      saveChannels();
    });

    for (const [index, group] of groups.entries())
      test(`${number + 1}.${index + 1} ${group.pages} within ${group.withinMs / 1_000} s, ${group.joiner}, ${group.tables} tables, pool ${pool}`, async ({
        world,
      }) => {
        requireBoatMachine();
        const measured =
          nowMs() - channels.startedAt > CHANNELS_LIMIT_MS
            ? { missing: 'the hour of the machine was used up' }
            : await sideValue(
                () =>
                  measureGroup({
                    ...{ block: name, pool, group, machine: CHANNEL_MACHINE },
                    ...{ tokens: channels.tokens, organizationId: world.orgId },
                  }),
                230_000,
              );
        if ('value' in measured) channels.results.push(measured.value);
        else channels.notes.push(`not measured: ${name}, group ${index + 1}: ${measured.missing}`);
        saveChannels();
      });
  }

  test('the numbers of the live channels stand in the run', async ({}, testInfo) => {
    requireBoatMachine();
    saveChannels();
    for (const [file, contentType] of [
      ['live-channels.md', 'text/markdown'],
      ['live-channels.json', 'application/json'],
    ] as const)
      await testInfo.attach(file, { path: evidencePath(file), contentType });
    expect(channels.results.length, 'groups that gave numbers').toBeGreaterThan(0);
  });
});
