// Rule test: route exclusions cover all roles and tabs and the publication gate refuses growth.
import { expect, test } from 'bun:test';
import baseline from './baseline.json';
import excludedRoutes from './excluded-routes.json';
import { skeletonGeometryExcluded } from './exclusions';
import { growthProblems, listEntries, SHRINK_ONLY_LISTS } from '../publication/shrink-only-lists';
import { SURFACE_GROUPS } from '../selection/surface-groups';
import { skeletonGeometryCases } from '../../../tests/audit/support/skeleton-geometry-cases';

test('Zeiterfassung is excluded for every inventoried role and tab, without excluding child routes', () => {
  const cases = SURFACE_GROUPS.flatMap(skeletonGeometryCases);
  for (const route of excludedRoutes) {
    const excluded = cases.filter((capture) => capture.route === route);
    expect(new Set(excluded.map((capture) => capture.role))).toEqual(new Set(['admin', 'buero', 'employee']));
    expect(excluded.some((capture) => capture.view.kind === 'tab')).toBe(true);
    for (const capture of excluded) expect(skeletonGeometryExcluded(capture.route)).toBe(true);
    expect(baseline.some((key) => key.split('|')[1] === route)).toBe(false);
  }
  expect(skeletonGeometryExcluded('/zeiterfassung/zeitkonto')).toBe(false);
  expect(skeletonGeometryExcluded('/mitarbeiter')).toBe(false);
});

test('the actual exclusion registry refuses another route and permits only removal', () => {
  const list = SHRINK_ONLY_LISTS.find(
    (entry) => entry.file === 'lib/testing/skeleton-geometry/excluded-routes.json',
  );
  if (!list) throw new Error('Register skeleton route exclusions with the publication growth gate.');
  const base = listEntries(list, JSON.stringify(excludedRoutes));
  const current = listEntries(list, JSON.stringify([...excludedRoutes, '/mitarbeiter']));
  if (!base || !current) throw new Error('Route exclusions must be a readable JSON array.');
  expect(growthProblems(list, base, current)).toHaveLength(1);
  expect(growthProblems(list, current, base)).toEqual([]);
});
