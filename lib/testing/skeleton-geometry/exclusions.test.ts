// Rule test: route exclusions cover all roles and tabs and the publication gate refuses growth.
import { expect, test } from 'bun:test';
import baseline from './baseline.json';
import excludedRoutes from './excluded-routes.json';
import { skeletonGeometryExcluded } from './exclusions';
import { growthProblems, listEntries, SHRINK_ONLY_LISTS } from '../publication/shrink-only-lists';
import { SURFACE_GROUPS } from '../selection/surface-groups';
import { skeletonGeometryCases } from '../../../tests/audit/support/skeleton-geometry-cases';

test('Zeiterfassung and every route below it are excluded for every inventoried role and tab', () => {
  const cases = SURFACE_GROUPS.flatMap(skeletonGeometryCases);
  const subtree = cases.filter(
    (capture) => capture.route === '/zeiterfassung' || capture.route.startsWith('/zeiterfassung/'),
  );
  expect(new Set(subtree.map((capture) => capture.route))).toEqual(
    new Set([
      '/zeiterfassung',
      '/zeiterfassung/zeitkonto',
      '/zeiterfassung/perioden',
      '/zeiterfassung/perioden/[periodId]',
      '/zeiterfassung/einstellungen',
    ]),
  );
  expect(new Set(subtree.map((capture) => capture.role))).toEqual(new Set(['admin', 'buero', 'employee']));
  expect(subtree.some((capture) => capture.view.kind === 'tab')).toBe(true);
  for (const capture of subtree) expect(skeletonGeometryExcluded(capture.route)).toBe(true);
  expect(baseline.filter((key) => skeletonGeometryExcluded(key.split('|')[1] ?? ''))).toEqual([]);
  for (const route of ['/einstellungen/zeiterfassung', '/zeiterfassungen', '/mitarbeiter'])
    expect(skeletonGeometryExcluded(route)).toBe(false);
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
