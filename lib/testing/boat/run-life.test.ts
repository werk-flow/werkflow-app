import { expect, test } from 'bun:test';
import { runLife } from './machine-reuse';

const plan = (groups: readonly string[]) => groups.map((id) => `RUN ${id} | reason`).join('\n');

// werk-flow/werkflow-app: a 55-group verify outlived its kept machine on 2026-12-18 and lost its results.
test("a run's life adds setup and results to its groups at Boat's pace, and one longer than a new machine's is refused", () => {
  const seconds = (id: string) => (id === 'audit:visual' ? 398 : 100);
  expect(runLife('SKIP audit:visual | unchanged', seconds)).toEqual({ life: 20 * 60 });
  expect(runLife(plan(['audit:visual', 'ui:contracts:work']), seconds)).toEqual({
    life: 20 * 60 + Math.ceil(1.7 * 498),
  });
  const fiftyFive = ['audit:visual', ...Array.from({ length: 54 }, (_, index) => `audit:layout:${index}`)];
  expect(runLife(plan(fiftyFive), seconds)).toHaveProperty(
    'refused',
    'the plan is too long for Boat: its 55 groups need about 3.1 h on one Boat machine, which lives 3 h. Split them with --group into runs of fewer groups.',
  );
  expect(runLife(plan(fiftyFive.slice(0, 20)), seconds)).toHaveProperty('life');
});

// #1251, #1256 and #1259 each split this plan by hand: its 80 SQL groups counted as 102 s each.
test('SQL groups count seconds, so a plan of all of them beside 28 other groups fits one machine', () => {
  const groups = (kind: string, count: number) =>
    Array.from({ length: count }, (_, index) => `${kind}:${index}`);
  expect(runLife(plan([...groups('sql', 80), ...groups('golden', 28)]), () => 102)).toEqual({
    life: 20 * 60 + Math.ceil(1.7 * (80 * 5 + 28 * 102)),
  });
  expect(runLife(plan([...groups('sql', 80), ...groups('golden', 60)]), () => 102)).toHaveProperty('refused');
});
