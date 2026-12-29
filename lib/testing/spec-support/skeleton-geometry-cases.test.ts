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
import { skeletonGeometryExcluded } from '../skeleton-geometry/exclusions';
import type { CaptureSpec } from '../../../tests/audit/support/acceptance-rounds';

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

test('the actual geometry baseline registry refuses new geometry and missing-skeleton exceptions; removals pass', () => {
  const list = SHRINK_ONLY_LISTS.find((list) => list.file === 'lib/testing/skeleton-geometry/baseline.json');
  if (!list) throw new Error('Register the skeleton geometry baseline with the publication growth gate.');
  const existing = 'admin|/auftraege|page|375|light|geometry:content:0';
  const base = listEntries(list, JSON.stringify([existing]));
  for (const added of [
    'employee|/dashboard|page|375|light|geometry:content:0',
    'admin|/auftraege|page|1280|dark|loading:missing-page-skeleton',
  ]) {
    const current = listEntries(list, JSON.stringify([existing, added]));
    if (!base || !current) throw new Error('The geometry baseline must be a readable JSON array.');
    expect(growthProblems(list, base, current)).toHaveLength(1);
    expect(growthProblems(list, current, base)).toEqual([]);
  }
});

test('bounded area rounds cover every measured geometry case exactly once, and only those', () => {
  const registered = getTestGroups(resolve(import.meta.dir, '../../..'));
  for (const group of SURFACE_GROUPS) {
    const cases = skeletonGeometryCases(group);
    const measured = (capture: CaptureSpec): boolean => !skeletonGeometryExcluded(capture.route);
    const rounds = registered.filter((entry) =>
      new RegExp(`^audit:layout:skeletons:${group}(-\\d+)?$`).test(entry.id),
    );
    const parts = SKELETON_ROUND_PARTS[group] ?? 1;
    if (cases.length && !cases.some(measured)) {
      // Every case is excluded: a round would spend CI minutes and measure nothing.
      if (parts !== 0 || rounds.length)
        throw new Error(`Every ${group} case is excluded: set its rounds to 0 and remove its groups.`);
      continue;
    }
    if (parts === 0)
      throw new Error(`${group} has measured cases again: restore its rounds, groups and spec files.`);
    const parted = Array.from({ length: parts }, (_, part) => {
      const id = `audit:layout:skeletons:${group}${part ? `-${part + 1}` : ''}`;
      expect(registered.some((entry) => entry.id === id)).toBe(cases.length > 0);
      return skeletonGeometryRoundCases(group, part);
    });
    expect(rounds).toHaveLength(cases.length ? parts : 0);
    expect(parted.flat()).toEqual(cases);
    for (const round of parted) {
      if (cases.length && !round.length)
        throw new Error(
          `A ${group} round has no case left: lower its number of rounds and remove the last one.`,
        );
      expect(round.length).toBeLessThanOrEqual(group === 'time' ? 4 : 8);
      if (round.length && !round.some(measured))
        throw new Error(`A ${group} round holds only excluded cases; regroup the area's rounds.`);
    }
  }
});
