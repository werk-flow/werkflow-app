import { SKELETON_ROUND_PARTS } from '../skeleton-geometry/rounds';
// check:changed scans tests/**/*.spec.ts
// check:changed scans {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
// Rule test: every inventoried page and tab has a skeleton geometry case for its allowed role.
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import { getTestGroups } from '../selection/test-groups';
import { SURFACE_GROUPS, surfaceTargets } from '../selection/surface-groups';
import {
  skeletonGeometryCases,
  skeletonGeometryRoundCases,
} from '../../../tests/audit/support/skeleton-geometry-cases';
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
        ![
          '/kennzahlen',
          '/rechnungen/freigabe',
          '/einstellungen/grosshaendler',
          '/einstellungen/datenexport',
          '/einstellungen/abonnement-abrechnung',
        ].includes(target.route)
      ) {
        expect(
          cases.filter((capture) => capture.route === target.route && capture.role === 'buero'),
        ).toHaveLength(own.length);
      } else if (target.role === 'admin') {
        expect(
          cases.filter((capture) => capture.route === target.route && capture.role === 'buero'),
        ).toHaveLength(0);
      }
    }
  }
});

test('the actual geometry baseline registry refuses new geometry and move exceptions; removals pass', () => {
  const list = SHRINK_ONLY_LISTS.find((list) => list.file === 'lib/testing/skeleton-geometry/baseline.json');
  if (!list) throw new Error('Register the skeleton geometry baseline with the publication growth gate.');
  const existing = 'admin|/auftraege|page|375|light|geometry:content:0';
  const base = listEntries(list, JSON.stringify({ keys: [existing], mayAppear: [] }));
  for (const added of [
    'employee|/dashboard|page|375|light|geometry:content:0',
    'admin|/zeiterfassung|tab:overview|375|dark|move:content:1',
  ]) {
    const current = listEntries(list, JSON.stringify({ keys: [existing, added], mayAppear: [] }));
    if (!base || !current) throw new Error('The geometry baseline must be a readable JSON array.');
    expect(growthProblems(list, base, current)).toHaveLength(1);
    expect(growthProblems(list, current, base)).toEqual([]);
  }
});

test('new may-appear flags fail the actual publication gate; removing a flag tightens it', () => {
  const list = SHRINK_ONLY_LISTS.find((entry) => entry.id === 'optional server skeleton frames');
  if (!list) throw new Error('Register the optional server-frame subset with the publication gate.');
  const key = 'employee|/zeiterfassung|page|1280|dark|geometry:content:0';
  const exact = listEntries(list, JSON.stringify({ keys: [key], mayAppear: [] }));
  const optional = listEntries(list, JSON.stringify({ keys: [key], mayAppear: [key] }));
  if (!exact || !optional) throw new Error('The optional frame subset must be readable.');
  expect(growthProblems(list, exact, optional)).toHaveLength(1);
  expect(growthProblems(list, optional, exact)).toEqual([]);
});

test('bounded area rounds cover every geometry case exactly once', () => {
  const registered = getTestGroups(resolve(import.meta.dir, '../../..'));
  for (const group of SURFACE_GROUPS) {
    const parts = SKELETON_ROUND_PARTS[group] ?? 1;
    const rounds = Array.from({ length: parts }, (_, part) => {
      const id = `audit:layout:skeletons:${group}${part ? `-${part + 1}` : ''}`;
      expect(registered.some((entry) => entry.id === id)).toBe(skeletonGeometryCases(group).length > 0);
      return skeletonGeometryRoundCases(group, part);
    });
    expect(rounds.flat()).toEqual(skeletonGeometryCases(group));
    for (const round of rounds) expect(round.length).toBeLessThanOrEqual(group === 'time' ? 4 : 8);
  }
});
