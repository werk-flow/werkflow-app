import {
  PATTERNS,
  summarize,
  type LockWait,
  type Pattern,
  type Summary,
} from '../../../../lib/testing/load/replay-plan';
import { DATABASE, type Limits, type MachineReport } from './machine';
import type { OfficeView } from '../../../../lib/testing/load/own-answer';
import type { OfficeRead } from './office-pages';
import type { Journey, Outcome } from './replay';

// What the morning clock-in measured, per pattern and step. Only patterns of one run compare.

export type PatternResult = {
  round: number;
  pattern: Pattern;
  people: number;
  /** People the database holds clocked in exactly once afterwards, and every open session of the company. */
  clockedIn: number;
  openSessions: number;
  journeys: Journey[];
  office: { pages: number; reads: OfficeRead[]; shown: (OfficeView | null)[]; jobsToday: number };
  machine: MachineReport;
  lockWaits: LockWait[];
};

const PATTERN_NAMES: Record<Pattern, string> = {
  alone: 'one person alone',
  minute: '35 within 60 s',
  burst: '35 within 5 s',
};

const own =
  (matches: (outcome: Outcome) => boolean) =>
  (journey: Journey): number[] => {
    const outcome = journey.outcomes.find(matches);
    return outcome ? [outcome.ms] : [];
  };

const CLOCK_IN = ({ step, shape }: Outcome): boolean => step === 'clock-in' && shape.startsWith('POST ');

/** The steps of the issue, then how long each act of the person took to its last request. */
const MEASURES: readonly (readonly [string, (journey: Journey) => number[]])[] = [
  ['start page', own(({ step, shape }) => step === 'open' && shape === 'GET /dashboard')],
  ['clock state', own(({ shape }) => shape.startsWith('GET /api/time-tracking-state?kind=clock'))],
  ["today's jobs", own(({ shape }) => shape.startsWith('GET /api/field-sync/v1/today'))],
  ['clock-in', own(CLOCK_IN)],
  ['tap to "clocked in"', ({ outcomes }) => outcomes.filter(CLOCK_IN).map((outcome) => outcome.sinceStepMs)],
  [
    'job page',
    ({ outcomes }) => {
      const pages = outcomes.filter(
        ({ step, shape }) => step === 'job' && shape === 'GET /auftraege/:number',
      );
      return pages.length ? [Math.max(...pages.map((outcome) => outcome.sinceStepMs))] : [];
    },
  ],
  ['live channel ready', ({ channelReadyMs }) => (channelReadyMs === null ? [] : [channelReadyMs])],
  ['opening the app, to its last request', ({ stepMs }) => [stepMs.open]],
  ['clocking in, to its last request', ({ stepMs }) => [stepMs['clock-in']]],
  ['opening the job, to its last request', ({ stepMs }) => [stepMs.job]],
];

/** What the open office pages read again, apart from the field workers' steps. */
function officeTable(results: readonly PatternResult[]): string[] {
  const shapes = [...new Set(results.flatMap(({ office }) => office.reads.map((read) => read.shape)))].sort();
  return [
    `The ${results[0]?.office.pages ?? 0} open office start pages, per round:`,
    '',
    '| Round | Pattern | Read | Requests | Median / slowest tenth / slowest ms | Replaced by a newer read | Failures |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...results.flatMap(({ round, pattern, office }) =>
      shapes.map((shape) => {
        const reads = office.reads.filter((read) => read.shape === shape);
        const answered = reads.filter((read) => !read.replaced);
        const failures = answered.flatMap((read) => (read.failure ? [read.failure] : []));
        return `| ${[
          round,
          PATTERN_NAMES[pattern],
          shape,
          reads.length,
          cell(summarize(answered.map((read) => read.ms))),
          reads.length - answered.length,
          failures.length ? `${failures.length} (${[...new Set(failures)].join(', ')})` : 'none',
        ].join(' | ')} |`;
      }),
    ),
    '',
    'What the newest calendar of each page showed after the round: people at work of those clocked in, jobs of the day.',
    '',
    ...results.map(
      ({ round, pattern, people, office }) =>
        `- Round ${round}, ${PATTERN_NAMES[pattern]}: ${office.shown
          .map((view) =>
            view ? `${view.running}/${people} and ${view.jobs}/${office.jobsToday}` : 'no read',
          )
          .join('; ')}`,
    ),
  ];
}

const cell = (summary: Summary | null): string =>
  summary ? `${summary.median} / ${summary.p90} / ${summary.max}` : 'none';

function failuresOf(journeys: readonly Journey[]): string {
  const counts = new Map<string, number>();
  for (const journey of journeys) {
    for (const { shape, failure } of journey.outcomes)
      if (failure) counts.set(`${shape}: ${failure}`, (counts.get(`${shape}: ${failure}`) ?? 0) + 1);
    if (journey.channelReadyMs === null)
      counts.set('live channel: never ready', (counts.get('live channel: never ready') ?? 0) + 1);
  }
  return [...counts].map(([failure, count]) => `${count} x ${failure}`).join('; ') || 'none';
}

export function reportTable(results: readonly PatternResult[], limits: Limits): string {
  const { lockLogWorks, versions } = limits;
  const patterns = PATTERNS.filter((pattern) => results.some((result) => result.pattern === pattern));
  const of = (pattern: Pattern): PatternResult[] => results.filter((result) => result.pattern === pattern);
  const row = (name: string, values: readonly string[]): string => `| ${[name, ...values].join(' | ')} |`;
  const lines = [
    `Stack: Supabase CLI ${versions.cli}, Postgres ${versions.postgres}, ${versions.images.join(', ')}.`,
    `Auth's pool: ${versions.authPool}.`,
    '',
    'Milliseconds: median / slowest tenth / slowest, over all rounds.',
    '',
    row(
      'Step',
      patterns.map((pattern) => PATTERN_NAMES[pattern]),
    ),
    row(
      '---',
      patterns.map(() => '---'),
    ),
    ...MEASURES.map(([name, measure]) =>
      row(
        name,
        patterns.map((pattern) =>
          cell(summarize(of(pattern).flatMap((result) => result.journeys.flatMap(measure)))),
        ),
      ),
    ),
    row(
      'people clocked in exactly once / tried / open sessions',
      patterns.map(
        (pattern) =>
          `${of(pattern).reduce((sum, result) => sum + result.clockedIn, 0)} / ${of(pattern).reduce((sum, result) => sum + result.people, 0)} / ${of(pattern).reduce((sum, result) => sum + result.openSessions, 0)}`,
      ),
    ),
    row(
      'failures',
      patterns.map((pattern) => failuresOf(of(pattern).flatMap((result) => result.journeys))),
    ),
    '',
    'Every round:',
    '',
    '| Round | Pattern | Clock-in | Connections (Data API, Auth) | Longest lock wait, waits over 20 ms | Database processors, mean / peak | Throttled ms | Blocks read from disk | Machine busy / steal / disk wait % | App processes, processors |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...results.map((result) => {
      const { machine, lockWaits } = result;
      const database = machine.containers[DATABASE];
      const clockIn = MEASURES.find(([name]) => name === 'clock-in');
      const longest = lockWaits.toSorted((left, right) => right.ms - left.ms)[0];
      return row(String(result.round), [
        PATTERN_NAMES[result.pattern],
        cell(summarize(result.journeys.flatMap((journey) => clockIn?.[1](journey) ?? []))),
        `${machine.database.connections} (${machine.database.dataApiConnections}, ${machine.database.authConnections})`,
        !lockLogWorks
          ? `sampled only: ${machine.database.longestSampledWaitMs} ms`
          : longest
            ? `${Math.round(longest.ms)} ms on ${longest.relation ?? longest.lock}, ${lockWaits.length}`
            : 'none',
        `${database?.processors} / ${machine.databasePeakProcessors}`,
        String(database?.throttledMs),
        String(machine.database.blocksRead),
        `${machine.machine.busyPercent} / ${machine.machine.stealPercent} / ${machine.machine.diskWaitPercent}`,
        machine.appProcessors.join(', '),
      ]);
    }),
    '',
    ...officeTable(results),
  ];
  return `${lines.join('\n')}\n`;
}
