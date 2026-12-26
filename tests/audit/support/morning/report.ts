import { PATTERNS, summarize, type Pattern, type Summary } from '../../../../lib/testing/load/replay-plan';
import { crowdTable } from './crowd-report';
import { DATABASE, type Limits } from './machine';
import type { Shown } from './office-pages';
import type { Journey, Outcome } from './replay';
import type { PatternResult } from './rounds';
import { parted } from './side-values';

// What the morning clock-in measured, per pattern and step. Only patterns of one run compare.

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
  ['clock button there', ({ buttonMs }) => [buttonMs]],
  [
    'read again after the live channel spoke',
    ({ outcomes }) => outcomes.flatMap((outcome) => (outcome.catchUp ? [outcome.ms] : [])),
  ],
  ['opening the app, to its last request', ({ stepMs }) => [stepMs.open]],
  ['clocking in, to its last request', ({ stepMs }) => [stepMs['clock-in']]],
  ['opening the job, to its last request', ({ stepMs }) => [stepMs.job]],
];

/** What the open office pages read again, apart from the field workers' steps. */
function officeTable(results: readonly PatternResult[]): string[] {
  const readsOf = ({ office }: PatternResult) => ('value' in office.reads ? office.reads.value.reads : []);
  const shapes = [...new Set(results.flatMap((result) => readsOf(result).map((read) => read.shape)))].sort();
  return [
    `The ${results[0]?.office.pages ?? 0} open office start pages, per round:`,
    '',
    '| Round | Pattern | Read | Requests | Median / slowest tenth / slowest ms | Replaced by a newer read | Failures |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...results.flatMap((result) =>
      shapes.map((shape) => {
        const { round, pattern } = result;
        const reads = readsOf(result).filter((read) => read.shape === shape);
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
        `- Round ${round}, ${PATTERN_NAMES[pattern]}: ${
          'value' in office.shown
            ? office.shown.value.map((shown) => shownText(shown, people, office.jobsToday)).join('; ')
            : unread(office.shown.missing)
        }${restText(office)}`,
    ),
  ];
}

const unread = (reason: string): string => `not read (${reason})`;

function shownText({ view, lost }: Shown, people: number, jobs: number): string {
  const seen = view ? `${view.running}/${people} and ${view.jobs}/${jobs}` : 'no calendar read';
  return lost ? `${seen} (a newer one is lost: ${lost})` : seen;
}

function restText({ quietBefore, reads }: PatternResult['office']): string {
  const before = quietBefore ? '' : '; the pages still read from before as the round began';
  if ('missing' in reads) return `${before}; its reads: ${unread(reads.missing)}`;
  return reads.value.quiet ? before : `${before}; never quiet after the round`;
}

const cell = (summary: Summary | null): string =>
  summary ? `${summary.median} / ${summary.p90} / ${summary.max}` : 'none';

function failuresOf(results: readonly PatternResult[]): string {
  const counts = new Map<string, number>();
  const journeys = results.flatMap((result) => result.journeys);
  for (const reason of results.flatMap((result) => result.broken))
    counts.set(`no journey: ${reason}`, (counts.get(`no journey: ${reason}`) ?? 0) + 1);
  for (const journey of journeys) {
    for (const { shape, failure } of journey.outcomes)
      if (failure) counts.set(`${shape}: ${failure}`, (counts.get(`${shape}: ${failure}`) ?? 0) + 1);
  }
  return [...counts].map(([failure, count]) => `${count} x ${failure}`).join('; ') || 'none';
}

export function reportTable(
  results: readonly PatternResult[],
  limits: Limits,
  notRun: readonly string[],
): string {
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
      patterns.map((pattern) => {
        const counted = of(pattern).filter((result) => 'value' in result.sessions);
        const { values } = parted(counted.map((result) => result.sessions));
        const tried = counted.reduce((sum, result) => sum + result.people, 0);
        const uncounted = of(pattern).length - counted.length;
        return `${values.reduce((sum, value) => sum + value.clockedIn, 0)} / ${tried} / ${values.reduce((sum, value) => sum + value.openSessions, 0)}${uncounted ? `, ${uncounted} rounds not counted` : ''}`;
      }),
    ),
    row(
      'failures',
      patterns.map((pattern) => failuresOf(of(pattern))),
    ),
    '',
    'Every round:',
    '',
    '| Round | Pattern | Clock-in | Connections (Data API, Auth) | Longest lock wait, waits over 20 ms | Database processors, mean / peak | Throttled ms | Blocks read from disk | Machine busy / steal / disk wait % | App processes, processors |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...results.map((result) => {
      const clockIn = MEASURES.find(([name]) => name === 'clock-in');
      const head = [
        PATTERN_NAMES[result.pattern],
        cell(summarize(result.journeys.flatMap((journey) => clockIn?.[1](journey) ?? []))),
      ];
      const longest =
        'value' in result.lockWaits
          ? result.lockWaits.value.toSorted((left, right) => right.ms - left.ms)[0]
          : undefined;
      const waits =
        'missing' in result.lockWaits
          ? unread(result.lockWaits.missing)
          : longest
            ? `${Math.round(longest.ms)} ms on ${longest.relation ?? longest.lock}, ${result.lockWaits.value.length}`
            : 'none';
      if ('missing' in result.machine)
        return row(String(result.round), [
          ...head,
          unread(result.machine.missing),
          waits,
          ...Array.from({ length: 5 }, () => 'not read'),
        ]);
      const machine = result.machine.value;
      const database = machine.containers[DATABASE];
      return row(String(result.round), [
        ...head,
        `${machine.database.connections} (${machine.database.dataApiConnections}, ${machine.database.authConnections})`,
        lockLogWorks ? waits : `sampled only: ${machine.database.longestSampledWaitMs} ms`,
        `${database?.processors} / ${machine.databasePeakProcessors}`,
        String(database?.throttledMs),
        String(machine.database.blocksRead),
        `${machine.machine.busyPercent} / ${machine.machine.stealPercent} / ${machine.machine.diskWaitPercent}`,
        machine.appProcessors.join(', '),
      ]);
    }),
    ...(notRun.length
      ? ['', 'Rounds that could not begin:', '', ...notRun.map((reason) => `- ${reason}`)]
      : []),
    '',
    ...crowdTable(results, PATTERN_NAMES),
    '',
    ...officeTable(results),
  ];
  return `${lines.join('\n')}\n`;
}
