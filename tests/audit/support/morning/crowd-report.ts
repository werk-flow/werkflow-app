import { missStillPossible, runAnswer } from '../../../../lib/testing/load/join-verdict';
import { ALL_TABLES, counted, WINDOW_MS } from '../../../../lib/testing/load/live-channel-plan';
import { summarize } from '../../../../lib/testing/load/replay-plan';
import type { PatternResult } from './rounds';

// Whether each page got its live channel while everybody opened the app and clocked in, and which
// reason the verdict rule (lib/testing/load/join-verdict.ts) names for those that did not.

const seconds = (ms: number): string => (ms / 1_000).toFixed(1);
const percent = (share: number): string => `${(share * 100).toFixed(1)} %`;
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;

const COLUMNS = [
  ...[
    'Round',
    'Pattern',
    'Rebalancing',
    'Confirmed within 60 s',
    'After s, median / slowest tenth / slowest',
  ],
  ...['Joins accepted / confirmed / written', 'Failed joins: refused / given up / other'],
  ...['One join ms, mean / longest seen', 'Connections for joins, open least / most, busy at most'],
  ...['Times all were busy', "Realtime's connections", 'Waits for connections', 'The 5 s limit adds'],
];

const inTime = ({ channels }: PatternResult): number =>
  channels.filter(({ facts }) => facts.readyMs !== null && facts.readyMs <= WINDOW_MS).length;

function roundRow(result: PatternResult, names: Record<PatternResult['pattern'], string>): string {
  const { round, pattern, people, channels, verdict, joins, machine } = result;
  const ready = summarize(channels.flatMap(({ facts }) => (facts.readyMs === null ? [] : [facts.readyMs])));
  const head = [
    ...[round, names[pattern]],
    'value' in verdict ? (verdict.value.rebalanced ? 'yes' : 'no') : 'not read',
    `${inTime(result)} of ${people}`,
    ready ? [ready.median, ready.p90, ready.max].map(seconds).join(' / ') : 'none',
  ];
  if ('missing' in verdict)
    return row([...head, verdict.missing, ...Array.from({ length: 7 }, () => 'not read')]);
  const { waits, limitAdds, failed, written, confirmed } = verdict.value;
  const accepted = channels.reduce((sum, { facts }) => sum + facts.joins, 0);
  const failures = (['refused after timeouts', 'given up', 'other'] as const).map(
    (how) => failed.filter((join) => join.how === how).length,
  );
  const mean = 'value' in joins && joins.value.meanMs !== null ? joins.value.meanMs * ALL_TABLES : null;
  const database = 'value' in machine ? machine.value.database : null;
  const pool = database?.livePool ?? [];
  const full = pool.filter(({ connections, busy }) => connections > 0 && busy >= connections).length;
  return row([
    ...head,
    `${accepted} / ${confirmed} / ${written}`,
    failures.join(' / '),
    `${mean === null ? 'none' : Math.round(mean)} / ${database?.livePoolJoinMs ?? 'not read'}`,
    pool.length
      ? `${Math.min(...pool.map(({ connections }) => connections))} / ${database?.livePoolConnections}, ${database?.livePoolBusy}`
      : 'not read',
    pool.length ? percent(full / pool.length) : 'not read',
    database?.realtimeConnections ?? 'not read',
    waits,
    limitAdds,
  ]);
}

/** What a row of rounds without a miss leaves possible, for pages and for whole rounds. */
function coverLine(name: string, results: readonly PatternResult[]): string {
  const pages = results.reduce((sum, { people }) => sum + people, 0);
  const missed = pages - results.reduce((sum, result) => sum + inTime(result), 0);
  const broken = results.filter((result) => inTime(result) < result.people).length;
  const again = results.flatMap(({ channels }) => channels).filter(({ facts }) => facts.reasons.length > 0);
  const start = `- ${name}: ${results.length} rounds, ${pages} pages, ${again.length} with a failed join`;
  if (!results.length) return `- ${name}: no round`;
  if (missed) return `${start}; ${missed} pages in ${broken} rounds had no live channel within 60 s.`;
  return `${start}, none without its live channel. At 95 % confidence a page still misses it with at most ${percent(missStillPossible(pages))}, if pages miss it independently; a round has a miss with at most ${percent(missStillPossible(results.length))}.`;
}

export function crowdTable(
  results: readonly PatternResult[],
  names: Record<PatternResult['pattern'], string>,
): string[] {
  const rebalanced = (result: PatternResult): boolean =>
    'value' in result.verdict && result.verdict.value.rebalanced;
  const steady = results.filter((result) => 'value' in result.verdict && !rebalanced(result));
  const verdicts = results.flatMap(({ verdict }) => ('value' in verdict ? [verdict.value] : []));
  const unread = results.length - steady.length - results.filter(rebalanced).length;
  const failures = results.flatMap((result) =>
    'value' in result.verdict
      ? counted(
          result.verdict.value.failed.map(({ how, text }) => `${how}: ${text.replaceAll('|', '/')}`),
        ).map(([text, count]) => `- Round ${result.round}, ${names[result.pattern]}: ${count} x ${text}`)
      : [],
  );
  return [
    'The live channel of each page, while everybody opens the app and clocks in:',
    '',
    row(COLUMNS),
    row(COLUMNS.map(() => '---')),
    ...results.map((result) => roundRow(result, names)),
    '',
    `All rounds together: joins wait for connections: ${runAnswer(verdicts, 'waits')}. The 5 s limit adds to it: ${runAnswer(verdicts, 'limitAdds')}.`,
    '',
    'Failed joins as the pages saw them:',
    '',
    ...(failures.length ? failures : ['- none']),
    '',
    'What the rounds cover:',
    '',
    coverLine(
      '35 within 5 s, without a rebalancing line',
      steady.filter(({ pattern }) => pattern === 'burst'),
    ),
    coverLine('all patterns, without a rebalancing line', steady),
    coverLine('rounds with a rebalancing line', results.filter(rebalanced)),
    ...(unread ? [`- ${unread} rounds have no verdict, because one of its readings is missing.`] : []),
  ];
}
