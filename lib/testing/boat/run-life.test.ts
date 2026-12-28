import { expect, test } from 'bun:test';
import { runLife } from './run-machine';

const plan = (groups: readonly string[]) => groups.map((id) => `RUN ${id} | reason`).join('\n');

// werk-flow/werkflow-app: a 55-group verify outlived its machine on 2026-12-18 and lost its results.
test("a run's life adds setup and results to its groups at Boat's pace, and one longer than a new machine's is refused", () => {
  const seconds = (id: string) => (id === 'audit:visual' ? 398 : 100);
  expect(runLife('SKIP audit:visual | unchanged', seconds)).toEqual({ life: 20 * 60 });
  expect(runLife(plan(['audit:visual', 'ui:contracts:work']), seconds)).toEqual({
    life: 20 * 60 + Math.ceil(1.2 * 498),
  });
  const eighty = ['audit:visual', ...Array.from({ length: 79 }, (_, index) => `audit:layout:${index}`)];
  expect(runLife(plan(eighty), seconds)).toHaveProperty(
    'refused',
    'the plan is too long for Boat: its 80 groups need about 3.1 h on one Boat machine, which lives 3 h. Split them with --group into runs of fewer groups.',
  );
  // One group after another, the plan of 2026-12-18 is still too long; four at once, it fits.
  expect(runLife(plan(eighty.slice(0, 55)), seconds, 1)).toHaveProperty('refused');
  expect(runLife(plan(eighty.slice(0, 55)), seconds)).toHaveProperty('life');
});

// werk-flow/werkflow-app#1845: on 2026-12-25 a plan of 40 groups, recorded at 120 minutes together, was
// split in two and paid setup and build twice. Its halves took 91 minutes with both setups.
test('a plan of two recorded hours fits one machine that runs four groups at once', () => {
  const groups = Array.from({ length: 40 }, (_, index) => `golden:${index}`);
  expect(runLife(plan(groups), () => 180)).toEqual({ life: 20 * 60 + Math.ceil(1.2 * 7_200) });
});

// #1251, #1256 and #1259 each split this plan by hand: its 80 SQL groups counted as 102 s each.
test('SQL groups count seconds, so a plan of all of them beside 28 other groups fits one machine', () => {
  const groups = (kind: string, count: number) =>
    Array.from({ length: count }, (_, index) => `${kind}:${index}`);
  expect(runLife(plan([...groups('sql', 80), ...groups('golden', 28)]), () => 102)).toEqual({
    life: 20 * 60 + Math.ceil(1.2 * (80 * 5 + 28 * 102)),
  });
  expect(runLife(plan([...groups('sql', 80), ...groups('golden', 80)]), () => 102)).toHaveProperty('refused');
});
