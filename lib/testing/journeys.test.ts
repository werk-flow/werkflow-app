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
import { measuredJourneys, successorProblems, type MeasuredJourneys } from './journey-successors';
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
  const references = Object.entries(journeyClicks);
  expect(references.map(([id]) => id).toSorted()).toEqual(ids.toSorted());
  expect(references.filter(([, clicks]) => !Number.isInteger(clicks) || clicks < 1)).toEqual([]);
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
const today: MeasuredJourneys = new Map(
  JOURNEYS.map(({ id, catalogFlows }) => [
    id,
    { clicks: Object.entries(journeyClicks).find(([name]) => name === id)?.[1] ?? NaN, flows: catalogFlows },
  ]),
);

test('a journey that takes the place of one of main counts no more clicks', () => {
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
    successorProblems(measuredJourneys(atBase(files[0]), atBase(files[1])), today, catalog),
    `A renamed, split or replaced journey keeps the click count it had (base ${base}). Cut its clicks, or keep its id.`,
  ).toEqual([]);
});

test('a renamed journey cannot raise its count, in one pull request or in two', () => {
  const before: MeasuredJourneys = new Map([
    ['office.job.open', { clicks: 3, flows: ['F1', 'F2'] }],
    ['office.job.create', { clicks: 5, flows: ['F3'] }],
  ]);
  const flows = new Set(['F1', 'F2', 'F3', 'F4']);
  const create = ['office.job.create', { clicks: 5, flows: ['F3'] }] as const;
  const after = (...entries: (readonly [string, { clicks: number; flows: readonly string[] }])[]): string[] =>
    successorProblems(before, new Map(entries), flows);
  const renamed = (clicks: number) => ['office.order.open', { clicks, flows: ['F1', 'F2'] }] as const;

  expect(after(create, renamed(3))).toEqual([]);
  expect(after(create, renamed(4))).toEqual([
    'office.order.open takes over F1 from office.job.open with 4 clicks instead of 3',
    'office.order.open takes over F2 from office.job.open with 4 clicks instead of 3',
  ]);
  // A cheap new journey beside it pays for nothing.
  expect(after(create, renamed(4), ['office.home.open', { clicks: 1, flows: ['F4'] }])).toHaveLength(2);
  // The old name stays with a smaller task, the old task takes a new name.
  expect(
    after(
      create,
      ['office.job.open', { clicks: 1, flows: ['F2'] }],
      ['office.order.open', { clicks: 9, flows: ['F1'] }],
    ),
  ).toEqual(['office.order.open takes over F1 from office.job.open with 9 clicks instead of 3']);
  // The first of two pull requests: the journey leaves, so that a later one could join as new.
  expect(after(create)).toEqual([
    'office.job.open left, but the catalog still holds its flow F1 and no new journey measures it',
    'office.job.open left, but the catalog still holds its flow F2 and no new journey measures it',
  ]);
  // A journey that exists already is no successor: its own count says nothing about the lost one.
  expect(after(['office.job.create', { clicks: 2, flows: ['F1', 'F2', 'F3'] }])).toHaveLength(2);
  // The product no longer has the flows, or an additional journey measures one that stays measured.
  expect(successorProblems(before, new Map([create]), new Set(['F3']))).toEqual([]);
  expect(
    successorProblems(
      before,
      new Map([...before, ['office.job.print', { clicks: 9, flows: ['F1'] }]]),
      flows,
    ),
  ).toEqual([]);
});

test('journeys that cannot be read fail instead of measuring nothing', () => {
  expect(() => measuredJourneys('export const JOURNEYS = load();', '{}')).toThrow('cannot be read');
  expect(() =>
    measuredJourneys("export const JOURNEYS = [{ id: 'a.b', catalogFlows: ['F1'] }];", '{}'),
  ).toThrow('a.b has no click reference');
});
