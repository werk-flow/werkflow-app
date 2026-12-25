import {
  ALL_TABLES,
  counted,
  WINDOW_MS,
  type ChannelGroup,
} from '../../../../lib/testing/load/live-channel-plan';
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
  'Not confirmed within 60 s',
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
    `${facts.filter((fact) => fact.readyMs === null || fact.readyMs > WINDOW_MS).length} of ${facts.length}`,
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

const CHANGE_COLUMNS = [
  ...['Block', 'Group', 'Pool', 'Change', 'Confirmed pages', 'Got it'],
  ...['Median / slowest tenth / slowest ms', 'Pages without it, and the log of those seconds'],
];

function changeRows({ block, group, pool, log, deliveries }: GroupResult): string[] {
  return deliveries.map((side, index) => {
    const head = [block, groupName(group), pool, index === 0 ? 'at once' : 'later'];
    if ('missing' in side) return row([...head, 'not read', 'not read', 'not read', side.missing]);
    const { confirmed, delaysMs, lost } = side.value;
    const delays = summarize(delaysMs);
    const reasons = lost.map(
      ({ page, reason }) => `page ${page}: ${'value' in log ? reason : 'log not read'}`,
    );
    return row([
      ...[...head, confirmed, delaysMs.length],
      delays ? `${delays.median} / ${delays.p90} / ${delays.max}` : 'none',
      reasons.join('; ') || 'none',
    ]);
  });
}

function repeatLines(results: readonly GroupResult[]): string[] {
  const lines = results.flatMap(({ block, group, pool, repeats }) => {
    const name = `${block}, ${groupName(group)}, pool ${pool}`;
    if ('missing' in repeats) return [`- ${name}: not read (${repeats.missing})`];
    return repeats.value.map(
      ({ page, atMs, afterMs, reason }) =>
        `- ${name}: page ${page} at ${seconds(atMs)} s, ${seconds(afterMs)} s after the confirmation before; ${reason}`,
    );
  });
  return lines.length ? lines : ['- none'];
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
    '',
    "A change of the company's settings, right after the last confirmation and five seconds later: how long from its commit until it reached a page.",
    '',
    row(CHANGE_COLUMNS),
    row(CHANGE_COLUMNS.map(() => '---')),
    ...results.flatMap(changeRows),
    '',
    'Pages confirmed again on the same channel, and what Realtime logged in the ten seconds before:',
    '',
    ...repeatLines(results),
    ...(notes.length ? ['', ...notes.map((note) => `- ${note}`)] : []),
  ].join('\n')}\n`;
}

const NO_GROUP: ChannelGroup = { pages: 0, withinMs: 0, joiner: 'once', tables: 0 };
