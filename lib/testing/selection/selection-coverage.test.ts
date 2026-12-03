import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { prepareRepositoryPlan } from './repository-plan';
import { selectionCoverageProblems } from './selection-coverage';
import type { TestGroup } from './test-groups';

const repository = resolve(import.meta.dir, '../../..');
const unitSpec = 'lib/testing/selection/selection-coverage.test.ts';
const wallClockSpec = 'tests/audit/performance/calendar.spec.ts';
const mapped = 'scripts/check-test-coverage.ts';
const unmapped = 'scripts/unmapped-source.ts';
const groups: TestGroup[] = [
  {
    id: 'unit:all',
    kind: 'unit',
    files: [unitSpec],
    scopes: ['*'],
    isolation: 'process',
    timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
  },
  {
    id: 'audit:unselectable',
    kind: 'audit',
    files: [wallClockSpec],
    scopes: ['planning'],
    isolation: 'group-world',
    timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
    changeTrigger: 'release-only',
  },
];
const paths = [unitSpec, wallClockSpec, 'next.config.ts', mapped, unmapped];
const plan = await prepareRepositoryPlan(repository, groups, paths);

test('an unmapped source fails even though the unit suite is always scheduled', () => {
  expect(plan({ files: [unmapped] }).fast.unit).toContain('unit:all');
  expect(plan({ files: [mapped] }).fast.pathSelections.has('unit:all')).toBe(true);
  expect(
    selectionCoverageProblems({ paths, groups, plan }).filter((problem) =>
      problem.startsWith('No test group selects'),
    ),
  ).toEqual([
    `No test group selects ${unmapped}. Add a group input or change trigger that covers this path, or document a generated or vendored input in SELECTION_EXCEPTIONS.`,
  ]);
});

test('a group reached only in a full run requires an explicit exception', () => {
  expect(plan({ files: [] }, 'Nightly run').plan.browser.map((group) => group.id)).toContain(
    'audit:unselectable',
  );
  expect(selectionCoverageProblems({ paths, groups, plan })).toContain(
    'Test group audit:unselectable is unreachable. Add a tracked input or change trigger that selects it, or document its full-run trigger in SELECTION_EXCEPTIONS.',
  );
});
