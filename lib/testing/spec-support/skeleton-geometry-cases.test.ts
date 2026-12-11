// Rule test: every inventoried page and tab has a skeleton geometry case for its allowed role.
import { expect, test } from 'bun:test';
import { SURFACE_GROUPS, surfaceTargets } from '../selection/surface-groups';
import { skeletonGeometryCases } from '../../../tests/audit/support/skeleton-geometry-cases';
import { growthProblems, listEntries, SHRINK_ONLY_LISTS } from '../publication/shrink-only-lists';

test('route and tab inventory changes automatically reach geometry capture rounds', () => {
  for (const group of SURFACE_GROUPS) {
    const cases = skeletonGeometryCases(group);
    expect(new Set(cases.map((capture) => capture.id)).size).toBe(cases.length);
    for (const target of surfaceTargets(group)) {
      const own = cases.filter((capture) => capture.route === target.route && capture.role === target.role);
      expect(own.filter((capture) => capture.view.kind === 'page')).toHaveLength(1);
      expect(own.flatMap((capture) => (capture.view.kind === 'tab' ? [capture.view.value] : []))).toEqual([
        ...target.tabs,
      ]);
      for (const capture of own) {
        expect(capture.widths).toEqual([1280, 375]);
        expect(capture.schemes).toEqual(['light', 'dark']);
      }
      if (
        target.role === 'admin' &&
        !['/kennzahlen', '/einstellungen/grosshaendler'].includes(target.route)
      ) {
        expect(
          cases.filter((capture) => capture.route === target.route && capture.role === 'buero'),
        ).toHaveLength(own.length);
      }
    }
  }
});

test('the actual geometry baseline registry refuses a new exception', () => {
  const list = SHRINK_ONLY_LISTS.find((list) => list.file === 'lib/testing/skeleton-geometry/baseline.json');
  if (!list) throw new Error('Register the skeleton geometry baseline with the publication growth gate.');
  const base = listEntries(list, '["admin|/auftraege|page|375|light|geometry:content:0"]');
  const current = listEntries(
    list,
    '["admin|/auftraege|page|375|light|geometry:content:0", "employee|/dashboard|page|375|light|geometry:content:0"]',
  );
  if (!base || !current) throw new Error('The geometry baseline must be a readable JSON array.');
  expect(growthProblems(list, base, current)).toHaveLength(1);
  expect(growthProblems(list, current, base)).toEqual([]);
});
