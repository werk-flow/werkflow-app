import { expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// Rule test: Tier 2 for visits by period (docs/technical/realtime-and-caching.md). Each refused probe is
// a filter that read every visit since the company started before readVisitsInPeriod replaced it.
const eslint = createProbeLinter();

async function findings(source, filePath) {
  const [result] = await eslint.lintText(source, { filePath });
  const unlinted = result.messages.filter(({ fatal, ruleId }) => fatal || ruleId === null);
  if (unlinted.length > 0)
    throw new Error(`${filePath} was not linted: ${unlinted.map(({ message }) => message).join('; ')}`);
  return result.messages.filter(({ ruleId }) => ruleId === 'planning/no-visit-period-filter');
}

const read = (filter) =>
  `export const read = (admin, a, b, from, to) => admin.from('planning_occurrences').select('id')${filter};`;

const REFUSED = {
  'lib/planning/calendar-entries.ts, lib/planning/server.ts and lib/calendar/board-actions.ts': [
    'lib/planning/probe.ts',
    read(
      '.or(`and(start_at.lt.${b.instant.toISOString()},end_at.gt.${a.instant.toISOString()}),and(start_date.lte.${to},end_date_exclusive.gt.${from})`)',
    ),
  ],
  'lib/calendar/absence-visits.ts, built outside the call': [
    'lib/calendar/probe.ts',
    'export function overlapTerms(window) { return `and(start_at.lt.${window.toInstant},end_at.gt.${window.fromInstant}),and(start_date.lte.${window.to},end_date_exclusive.gt.${window.from})`; }',
  ],
  'lib/time-corrections/planned-visit-reads.ts and lib/field-sync/today.ts, in two pieces': [
    'lib/field-sync/probe.ts',
    read(
      '.or(`and(time_kind.eq.timed,start_at.lt.${b},end_at.gt.${a}),` + `and(time_kind.eq.all_day,start_date.lte.${to},end_date_exclusive.gt.${from})`)',
    ),
  ],
  'one piece per comparison': ['app/probe.ts', read(".or('and(start_at.lt.' + b + ',end_at.gt.' + a + ')')")],
  'a chain of comparisons': [
    'components/probe.ts',
    read(".lt('start_at', b).eq('status', 'scheduled').gt('end_at', a).order('id')"),
  ],
  'a chain of named comparisons': [
    'lib/planning/probe.ts',
    read(".filter('start_at', 'lt', b).filter('end_at', 'gt', a)"),
  ],
  'a chain of dates, the end first': [
    'lib/planning/probe.ts',
    read(".gte('end_date_exclusive', from).lte('start_date', to)"),
  ],
};

for (const [name, [filePath, source]] of Object.entries(REFUSED)) {
  test(`a visit overlap filter is refused: ${name}`, async () => {
    expect(await findings(source, filePath), source).toHaveLength(1);
  });
}

test('a filter that an index bounds, and the overlap of other dates, stay allowed', async () => {
  for (const source of [
    // lib/dispatch/overview.ts: the visits that start in the window.
    read('.or(`and(start_date.gte.${from},start_date.lte.${to}),and(start_at.gte.${a},start_at.lte.${b})`)'),
    // lib/dispatch/readiness-visit.ts: one job's visits that have not ended.
    read(".eq('job_id', a).gte('end_at', from).order('start_at')"),
    "export const read = (admin, from, to) => admin.from('vacation_requests').select('id').lte('start_date', to).gte('end_date', from);",
  ])
    expect(await findings(source, 'lib/planning/probe.ts'), source).toEqual([]);
});
