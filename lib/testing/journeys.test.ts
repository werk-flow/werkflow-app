// Rule test: every journey a role repeats is covered by an instrument that exists.
// check:changed scans tests/audit/lab/*.spec.ts lib/testing/journey-clicks.json
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'bun:test';

import coverageMap from './selection/coverage-map.json';
import journeyClicks from './journey-clicks.json';
import { JOURNEYS } from './journeys';
import { LAB_STEPS, LAB_SPEC_DIRECTORY } from './lab-steps';
import { MEASURED_SCENARIOS } from './measured-scenarios';
import { measuredTestSource } from './measured-test-source';
import { flowProblems, measuredJourneys, type MeasuredJourneys } from './journey-successors';
import {
  committedFileText,
  publicationBase,
  SHRINK_ONLY_LISTS,
  shrinkOnlyProblems,
} from './publication/shrink-only-lists';

const repositoryRoot = resolve(import.meta.dir, '../..');
const SLUG = /^[a-z]+(\.[a-z]+(-[a-z]+)*)+$/;

test('journey ids are unique slugs, and both the field and the office have journeys', () => {
  const ids = JOURNEYS.map((journey) => journey.id);
  expect(ids.filter((id) => !SLUG.test(id))).toEqual([]);
  expect(new Set(ids).size).toBe(ids.length);
  const roles = new Set(JOURNEYS.map((journey) => journey.role));
  expect(roles.has('employee')).toBe(true);
  expect(roles.has('buero') || roles.has('admin')).toBe(true);
});

test('every journey has a lab step, and every named instrument exists', () => {
  const missing = JOURNEYS.flatMap((journey) => [
    ...(journey.labSteps.length ? [] : [`${journey.id}: no lab step`]),
    ...journey.labSteps
      .filter((id) => !LAB_STEPS.some((step) => step.id === id))
      .map((id) => `${journey.id}: unknown lab step ${id}`),
    ...journey.measuredScenarios
      .filter((id) => !MEASURED_SCENARIOS.some((scenario) => scenario.id === id))
      .map((id) => `${journey.id}: unknown measured scenario ${id}`),
  ]);
  expect(missing).toEqual([]);
});

test('every journey names flows of the user-flow catalog', () => {
  const catalog = new Set(Object.keys(coverageMap.catalogHashes));
  const unknown = JOURNEYS.flatMap((journey) => [
    ...(journey.catalogFlows.length ? [] : [`${journey.id}: no catalog flow`]),
    ...journey.catalogFlows.filter((id) => !catalog.has(id)).map((id) => `${journey.id}: ${id}`),
  ]);
  expect(unknown).toEqual([]);
});

test('every lab step belongs to exactly one journey of its role', () => {
  const wrong = LAB_STEPS.flatMap((step) => {
    const owners = JOURNEYS.filter((journey) => journey.labSteps.includes(step.id));
    if (owners.length !== 1) return [`${step.id}: named by ${owners.length} journeys`];
    const [owner] = owners;
    if (!owner || owner.id !== step.journey) return [`${step.id}: registered under ${step.journey}`];
    return owner.role === step.role ? [] : [`${step.id}: role ${step.role}, journey role ${owner.role}`];
  });
  expect(wrong).toEqual([]);
});

test('lab step ids are unique slugs, recorded by a test of a lab spec', () => {
  const ids = LAB_STEPS.map((step) => step.id);
  expect(new Set(ids).size).toBe(ids.length);
  const wrong = LAB_STEPS.flatMap((step) => {
    if (!/^lab\.[a-z]+\.[a-z]+(-[a-z]+)*$/.test(step.id)) return [`${step.id}: not a lab slug`];
    if (!step.file.startsWith(LAB_SPEC_DIRECTORY)) return [`${step.id}: ${step.file} is not a lab spec`];
    try {
      measuredTestSource(step.file, readFileSync(resolve(repositoryRoot, step.file), 'utf8'), step.id);
      return [];
    } catch (error) {
      return [`${step.id}: ${error instanceof Error ? error.message : String(error)}`];
    }
  });
  expect(wrong).toEqual([]);
});

test('a save step budgets one route render, and the idle step budgets no work at all', () => {
  const wrong = LAB_STEPS.flatMap((step) => {
    if (
      step.kind === 'mutation' &&
      step.journey !== 'office.calendar.move' &&
      step.budgets.routeRenders !== 1
    )
      return [`${step.id}: a save renders the route once`];
    const idleWork = ['requests', 'routeRenders', 'reactCommits', 'domMutations', 'longTasks'] as const;
    if (step.kind === 'idle' && idleWork.some((metric) => step.budgets[metric] !== 0))
      return [`${step.id}: an idle step allows no request, render, commit, mutation or long task`];
    return [];
  });
  expect(wrong).toEqual([]);
});

test('every journey has one click reference, a count of at least one click', () => {
  const ids = JOURNEYS.map((journey) => journey.id);
  const counts = Object.entries(references);
  expect(counts.map(([id]) => id).toSorted()).toEqual(ids.toSorted());
  expect(counts.filter(([, clicks]) => !Number.isInteger(clicks) || clicks < 1)).toEqual([]);
});

test("every journey's clicks are counted by the lab test that records its steps", () => {
  const uncounted = JOURNEYS.flatMap((journey) => {
    const step = LAB_STEPS.find((candidate) => candidate.id === journey.labSteps[0]);
    if (!step) return [`${journey.id}: no lab step`];
    const measured = measuredTestSource(
      step.file,
      readFileSync(resolve(repositoryRoot, step.file), 'utf8'),
      step.id,
    );
    // The measured source spaces every token.
    const compact = measured.replace(/\s+/g, '');
    return compact.includes(`countJourneyClicks(lab.page,'${journey.id}')`) &&
      compact.includes('clicks.finish()')
      ? []
      : [`${journey.id}: ${step.file} counts no clicks in the test of ${step.id}`];
  });
  expect(uncounted).toEqual([]);
});

test('a click reference only falls, and a new journey joins with its first count', () => {
  const list = SHRINK_ONLY_LISTS.find((entry) => entry.file === 'lib/testing/journey-clicks.json');
  if (!list) throw new Error('The click references must stay registered with the publication gate.');
  const problems = (current: Record<string, unknown>): string[] =>
    shrinkOnlyProblems(
      () => JSON.stringify({ 'office.job.open': 3 }),
      () => JSON.stringify(current),
      { renamed: new Map() },
      [list],
    );
  expect(problems({ 'office.job.open': 4 })).toEqual([expect.stringContaining('raised "office.job.open"')]);
  expect(problems({ 'office.job.open': '9' })).toEqual([expect.stringContaining('cannot compare')]);
  expect(problems({ 'office.job.open': 3, 'office.planted.open': 9 })).toEqual([]);
  expect(problems({ 'office.job.open': 2 })).toEqual([]);
});

const catalog = new Set(Object.keys(coverageMap.catalogHashes));
const references: Readonly<Record<string, number>> = journeyClicks;
const today: MeasuredJourneys = new Map(
  JOURNEYS.map(({ id, role, catalogFlows }) => [
    id,
    { clicks: references[id] ?? NaN, role, flows: catalogFlows },
  ]),
);

test('no flow that a role measures on main loses its journey or needs more clicks', () => {
  const base = publicationBase(repositoryRoot);
  const atBase = (file: string): string => {
    const text = committedFileText(repositoryRoot, base, file);
    if (text === null) throw new Error(`${file} is missing at the publication base ${base}.`);
    return text;
  };
  const files = ['lib/testing/journeys.ts', 'lib/testing/journey-clicks.json'] as const;
  const [journeys, clicks] = files.map((file) => readFileSync(resolve(repositoryRoot, file), 'utf8'));
  expect(measuredJourneys(journeys ?? '', clicks ?? '')).toEqual(today);
  expect(
    flowProblems(measuredJourneys(atBase(files[0]), atBase(files[1])), today, catalog),
    `Restore the role's journey for the flow, or cut its clicks (base ${base}). To keep the journey's id alone is not enough.`,
  ).toEqual([]);
});

type Planted = Readonly<Record<string, readonly [clicks: number, ...flows: string[]]>>;
/** Planted journeys take the area of their id as their role. */
const planted = (journeys: Planted): MeasuredJourneys =>
  new Map(
    Object.entries(journeys).map(([id, [clicks, ...flows]]) => [
      id,
      { clicks, role: id.replace(/\..*/, ''), flows },
    ]),
  );

test('a flow stays measured, and its lowest count never rises, through each state on main', () => {
  const open: Planted = { 'office.job.open': [3, 'F1', 'F2'], 'office.job.create': [5, 'F3'] };
  const create: Planted = { 'office.job.create': [5, 'F3'] };
  const clock: Planted = { 'field.clock': [4, 'P1-21-F01', 'P1-21-F04'] };
  const started: Planted = { 'field.clock': [4, 'P1-21-F01'] };
  const change = (flow: string, before: string, now: string): string =>
    `${flow} of ${before.replace(/\..*/, '')} was measured by ${before}, and is now by ${now}`;
  // Each case is a row of states; the problems are those of every step from one state to the next.
  const cases: readonly { name: string; states: readonly Planted[]; problems: readonly string[] }[] = [
    { name: 'renamed', states: [open, { ...create, 'office.order.open': [3, 'F1', 'F2'] }], problems: [] },
    {
      name: 'renamed with more clicks, a cheap new journey beside it',
      states: [open, { ...create, 'office.order.open': [4, 'F1', 'F2'], 'office.home.open': [1, 'F4'] }],
      problems: ['F1', 'F2'].map((flow) =>
        change(flow, 'office.job.open (3 clicks)', 'office.order.open (4 clicks)'),
      ),
    },
    {
      name: 'the old name keeps a small task',
      states: [open, { ...create, 'office.job.open': [1, 'F2'], 'office.order.open': [9, 'F1'] }],
      problems: [change('F1', 'office.job.open (3 clicks)', 'office.order.open (9 clicks)')],
    },
    {
      name: 'the journey leaves, so that a later one could join as new',
      states: [open, create, { ...create, 'office.order.open': [9, 'F1', 'F2'] }],
      problems: ['F1', 'F2'].map((flow) => change(flow, 'office.job.open (3 clicks)', 'no journey')),
    },
    {
      name: 'the journey stays and sheds the flow, and its successor follows later',
      states: [clock, started, { ...started, 'field.clock.stop': [5, 'P1-21-F04'] }],
      problems: [change('P1-21-F04', 'field.clock (4 clicks)', 'no journey')],
    },
    {
      name: 'the same in one step',
      states: [clock, { ...started, 'field.clock.stop': [5, 'P1-21-F04'] }],
      problems: [change('P1-21-F04', 'field.clock (4 clicks)', 'field.clock.stop (5 clicks)')],
    },
    {
      name: 'merged into a cheaper journey',
      states: [open, { 'office.job.create': [2, 'F1', 'F2', 'F3'] }],
      problems: [],
    },
    {
      name: 'merged into a costlier journey',
      states: [open, { 'office.job.create': [5, 'F1', 'F2', 'F3'] }],
      problems: ['F1', 'F2'].map((flow) =>
        change(flow, 'office.job.open (3 clicks)', 'office.job.create (5 clicks)'),
      ),
    },
    {
      name: 'another journey measured the flow all along',
      states: [
        { ...open, 'office.job.print': [9, 'F1', 'F2'] },
        { ...create, 'office.job.print': [9, 'F1', 'F2'] },
      ],
      problems: ['F1', 'F2'].map((flow) =>
        change(
          flow,
          'office.job.open (3 clicks), office.job.print (9 clicks)',
          'office.job.print (9 clicks)',
        ),
      ),
    },
    {
      name: 'a costlier journey joins beside the old one, which sheds the flow later',
      states: [
        clock,
        { ...clock, 'field.clock.stop': [5, 'P1-21-F04'] },
        { ...started, 'field.clock.stop': [5, 'P1-21-F04'] },
      ],
      problems: [
        change(
          'P1-21-F04',
          'field.clock (4 clicks), field.clock.stop (5 clicks)',
          'field.clock.stop (5 clicks)',
        ),
      ],
    },
    {
      name: 'renamed with more clicks, and a cheaper journey of another role takes the flow too',
      states: [
        { ...open, 'field.job.open': [1, 'F4'] },
        { ...create, 'office.order.open': [4, 'F1', 'F2'], 'field.job.open': [1, 'F4', 'F1', 'F2'] },
      ],
      problems: ['F1', 'F2'].map((flow) =>
        change(flow, 'office.job.open (3 clicks)', 'office.order.open (4 clicks)'),
      ),
    },
    {
      name: 'a journey of another role measures the flow too, with more clicks',
      states: [open, { ...open, 'field.job.open': [9, 'F1'] }],
      problems: [],
    },
    { name: 'one journey more', states: [open, { ...open, 'office.job.print': [9, 'F1'] }], problems: [] },
    {
      name: 'the catalog drops the flow',
      states: [{ 'office.job.scan': [3, 'GONE'] }, create],
      problems: [],
    },
  ];
  const flows = new Set(['F1', 'F2', 'F3', 'F4', 'P1-21-F01', 'P1-21-F04']);
  for (const { name, states, problems } of cases)
    expect(
      states
        .slice(1)
        .flatMap((state, index) => flowProblems(planted(states[index] ?? {}), planted(state), flows)),
      name,
    ).toEqual([...problems]);
});

test('journeys are read by property name, and ones that cannot be read fail instead of measuring nothing', () => {
  const read = (entry: string): MeasuredJourneys =>
    measuredJourneys(`export const JOURNEYS = [{ role: 'employee', ${entry} }];`, '{ "a.b": 2 }');
  const expected = new Map([['a.b', { clicks: 2, role: 'employee', flows: ['F1'] }]]);
  expect(read("id: 'a.b', catalogFlows: ['F1'], labSteps: ['F2']")).toEqual(expected);
  expect(read("start: 'x#y', catalogFlows: ['F1'], id: 'a.b'")).toEqual(expected);
  for (const entry of ["id: 'a.b'", "id: 'a.b', catalogFlows: []", "id: 'a.b', catalogFlows: flowsOf('a')"])
    expect(() => read(entry), entry).toThrow('cannot be read');
  const roleless = "export const JOURNEYS = [{ id: 'a.b', catalogFlows: ['F1'] }];";
  expect(() => measuredJourneys(roleless, '{ "a.b": 2 }')).toThrow('cannot be read');
  expect(() => measuredJourneys('export const JOURNEYS = load();', '{}')).toThrow('cannot be read');
  expect(() => read("id: 'a.c', catalogFlows: ['F1']")).toThrow('a.c has no click reference');
});
