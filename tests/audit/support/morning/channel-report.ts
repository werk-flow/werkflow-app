import { ALL_TABLES, counted, type ChannelGroup } from '../../../../lib/testing/load/live-channel-plan';
import { summarize, type Summary } from '../../../../lib/testing/load/replay-plan';
import type { GroupResult } from './channel-groups';
import { DATABASE } from './machine';

// What the groups of live channels measured. Only groups of one run compare.

const seconds = (ms: number): string => (ms / 1_000).toFixed(1);
const spread = (summary: Summary | null): string =>
  summary ? [summary.median, summary.p90, summary.max].map(seconds).join(' / ') : 'none';
const row = (cells: readonly (string | number)[]): string => `| ${cells.join(' | ')} |`;
const list = (texts: readonly string[]): string =>
  counted(texts)
    .map(([text, count]) => `${count} x ${text.replaceAll('|', '/')}`)
    .join('; ') || 'none';

const JOINERS = { once: 'joined once', app: 'as the app' } as const;
const groupName = ({ pages, withinMs, joiner, tables }: ChannelGroup): string =>
  `${pages} within ${withinMs / 1_000} s, ${JOINERS[joiner]}${tables === ALL_TABLES ? '' : `, ${tables} tables`}`;

const COLUMNS = [
  'Group',
  'Pool',
  'Never confirmed',
  'Confirmed after s',
  'Without live changes s',
  'Joins per page, mean / most',
  'Failures the pages saw',
];

function pagesRow(name: string, results: readonly GroupResult[]): string {
  const facts = results.flatMap(({ pages }) => pages.map((page) => page.facts));
  const joins = facts.map((fact) => fact.joins);
  return row([
    name,
    [...new Set(results.map((result) => result.pool))].join(', '),
    `${facts.filter((fact) => fact.readyMs === null).length} of ${facts.length}`,
    spread(summarize(facts.flatMap((fact) => (fact.readyMs === null ? [] : [fact.readyMs])))),
    spread(summarize(facts.map((fact) => fact.withoutChangesMs))),
    `${(joins.reduce((sum, count) => sum + count, 0) / Math.max(1, joins.length)).toFixed(1)} / ${Math.max(0, ...joins)}`,
    list(facts.flatMap((fact) => fact.reasons)),
  ]);
}

function machineRow(result: GroupResult): string {
  const { group, joins, machine, quietAfter } = result;
  const written =
    'value' in joins
      ? [
          `${(joins.value.calls / group.tables).toFixed(1)} of ${result.pages.reduce((sum, { facts }) => sum + facts.joins, 0)}`,
          `${joins.value.meanMs ?? 0} / ${joins.value.maxMs ?? 0}`,
        ]
      : [joins.missing, 'not read'];
  const read =
    'value' in machine
      ? [
          `${machine.value.database.livePoolBusy} of ${machine.value.database.livePoolConnections}`,
          machine.value.database.connections,
          `${machine.value.containers[DATABASE]?.processors} / ${machine.value.databasePeakProcessors}`,
          `${machine.value.machine.stealPercent} / ${machine.value.machine.diskWaitPercent}`,
        ]
      : [machine.missing, 'not read', 'not read', 'not read'];
  return row([
    result.block,
    groupName(group),
    result.pool,
    ...written,
    ...read,
    'value' in quietAfter ? 'yes' : `no: ${quietAfter.missing}`,
    'value' in result.log ? list(result.log.value) : result.log.missing,
  ]);
}

/** Lines of the run's own report; the raw events stand in the JSON beside it. */
export function channelTable(results: readonly GroupResult[], notes: readonly string[]): string {
  const same = new Map<string, GroupResult[]>();
  for (const result of results) {
    const key = `${groupName(result.group)}|${result.pool}`;
    same.set(key, [...(same.get(key) ?? []), result]);
  }
  return `${[
    'Median / slowest tenth / slowest over all pages of a group and both times it ran. A page counts as without live changes within the first minute after it opened.',
    '',
    row(COLUMNS),
    row(COLUMNS.map(() => '---')),
    ...[...same.values()].map((group) => pagesRow(groupName(group[0]?.group ?? NO_GROUP), group)),
    '',
    'Every group in the order it ran:',
    '',
    row([
      ...['Block', 'Group', 'Pool', 'Joins written / accepted', 'Statement ms, mean / slowest'],
      ...['Pool busy at most', 'Connections', 'Database processors, mean / peak', 'Steal / disk wait %'],
      ...['Quiet afterwards', "Realtime's log"],
    ]),
    row(Array.from({ length: 11 }, () => '---')),
    ...results.map(machineRow),
    ...(notes.length ? ['', ...notes.map((note) => `- ${note}`)] : []),
  ].join('\n')}\n`;
}

const NO_GROUP: ChannelGroup = { pages: 0, withinMs: 0, joiner: 'once', tables: 0 };
