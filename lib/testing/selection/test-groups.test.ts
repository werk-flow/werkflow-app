// Rule test: every spec file is a registered group with its scopes.
// check:changed scans tests/**/*.ts {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { describe, expect, test } from 'bun:test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createGroupQualification } from '../evidence/group-qualification';
import { componentAreaOwns, expandGroupAliases } from './component-areas';
import {
  getGroupTimingRequirements,
  getTestGroups,
  isPerformanceSpec,
  listTestFiles,
  validateTestGroupInventory,
  type TestGroup,
} from './test-groups';
import { TEST_SCOPE_PREFIXES } from './test-scope-prefixes';
import { z } from '@/lib/zod';
import { expectDefined } from '../spec-support/expect-defined';
import { labStepsForFiles } from '../lab-steps';
import { groupSelections } from './group-selection';
import { temporaryDirectory } from '../temporary-directory';

function group(id: string, files: string[]): TestGroup {
  return {
    id,
    files,
    kind: 'golden',
    scopes: ['personnel'],
    isolation: 'group-world',
    timing: { requireFreshness: false, requireReadiness: false, exclusive: false },
  };
}

describe('independent group registry', () => {
  test('a new audit file cannot silently escape the executable inventory', () => {
    expect(
      validateTestGroupInventory([group('one', ['known.spec.ts'])], ['known.spec.ts', 'new.spec.ts']),
    ).toEqual(['Unregistered test file: new.spec.ts']);
    expect(
      validateTestGroupInventory([group('one', ['same.spec.ts']), group('two', ['same.spec.ts'])], []),
    ).toContain('Test file has two owners: same.spec.ts (one, two)');
  });

  test('visual references are release-only without enforcing latency deadlines', () => {
    const groups = getTestGroups(resolve(import.meta.dir, '../../..'));
    const visual = expectDefined(
      groups.find((candidate) => candidate.id === 'audit:visual'),
      'the registered visual reference group',
    );
    expect(visual.files).toEqual(['tests/audit/visual/references.spec.ts']);
    expect(visual.changeTrigger).toBe('release-only');
    expect(visual.files.some(isPerformanceSpec)).toBe(false);
    expect(visual.timing.exclusive).toBe(false);
    for (const performance of groups.filter((candidate) => candidate.id.startsWith('audit:performance:')))
      expect([performance.id, performance.changeTrigger]).toEqual([performance.id, 'release-only']);
    const releaseOnly = groups.filter((candidate) => candidate.changeTrigger === 'release-only');
    expect(releaseOnly.every((candidate) => candidate.kind === 'audit')).toBe(true);
    // Every wall-clock measurement, capture and sweep, and no other group (decision 0007, amendments 2026-10-29 and 2026-11-08).
    expect(
      groups
        .filter((candidate) => /^audit:(performance|visual|layout)(:|$)/.test(candidate.id))
        .map((candidate) => candidate.id),
    ).toEqual(releaseOnly.map((candidate) => candidate.id));
    // The runner passes the same flag. A shared control and the global styles leave the other release-only
    // groups out of a change plan, and select the visual references and drift checks (decision 0007, amendment 2026-11-27).
    const plan = groupSelections({
      mode: 'change',
      groups: groups.map((candidate) => ({ ...candidate, trigger: candidate.changeTrigger })),
      changedFiles: ['components/ui/button.tsx', 'app/globals.css'],
      unresolvedGroupIds: [],
    });
    const everyProductChange = ['audit:visual', 'audit:visual:drift:admin', 'audit:visual:drift:team'];
    for (const candidate of releaseOnly)
      expect([candidate.id, plan.has(candidate.id)]).toEqual([
        candidate.id,
        everyProductChange.includes(candidate.id),
      ]);
    expect(plan.get('audit:visual')).toEqual({
      reason: 'Audited surface changed',
      changedFiles: ['components/ui/button.tsx', 'app/globals.css'],
    });
  });

  test('a golden slice takes the scopes of its audit definition in any wave', () => {
    const groups = getTestGroups(resolve(import.meta.dir, '../../..'));
    const scopesOf = (id: string): readonly string[] | undefined =>
      groups.find((candidate) => candidate.id === id)?.scopes;
    expect(scopesOf('golden:p1-24a')).toEqual(scopesOf('audit:wave-3:p1-24a'));
    expect(scopesOf('golden:p1-16')).toEqual(scopesOf('audit:wave-2:p1-16'));
    expect(scopesOf('golden:p1-24a')).not.toEqual(['*']);
  });

  test('current browser groups own their files without a cross-file producer', () => {
    const groups = getTestGroups(resolve(import.meta.dir, '../../..'));
    const auditFiles = groups
      .filter((entry) => entry.kind === 'audit')
      .flatMap((entry) => entry.files)
      .sort();
    expect(auditFiles).toEqual(
      listTestFiles(resolve(import.meta.dir, '../../..'), 'tests/audit', /\.spec\.ts$/),
    );
    expect(
      groups.filter((entry) => entry.kind === 'audit').every((entry) => entry.isolation === 'group-world'),
    ).toBe(true);
    const schedules = expectDefined(groups.find((entry) => entry.id === 'golden:p1-04'));
    expect(schedules.files).toEqual(['tests/golden/p1-04.spec.ts']);
  });

  test('audit P1-22 cannot run concurrently when its readiness measurement lives in a helper', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root);
    const audit = expectDefined(groups.find((entry) => entry.id === 'audit:wave-2:p1-22'));
    expect(audit.timing).toEqual({
      requireFreshness: false,
      requireReadiness: true,
      requiredScenarios: [],
      requiredLabSteps: [],
      exclusive: true,
    });
    // Clearing incidental caller metadata cannot erase the required helper contract.
    expect(
      getGroupTimingRequirements(
        { ...audit, timing: { requireFreshness: false, requireReadiness: false, exclusive: false } },
        root,
      ),
    ).toEqual({
      requireFreshness: false,
      requireReadiness: true,
      requiredScenarios: [],
      requiredLabSteps: [],
      exclusive: true,
    });
    expect(
      getGroupTimingRequirements(expectDefined(groups.find((entry) => entry.id === 'golden:p1-22')), root)
        .requireReadiness,
    ).toBe(true);
    expect(groups.some((entry) => entry.id === 'golden:integrated')).toBe(false);
  });

  test('the registry follows imports through company helpers and directory-loaded acceptance sets', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root).filter((entry) => entry.isolation === 'group-world');
    const files = listTestFiles(root, 'tests', /\.ts$/);
    const qualification = createGroupQualification(root, groups, {
      version: 1,
      environment: 'local',
      files: Object.fromEntries(files.map((file) => [file, 'fixture'])),
    });
    const qualified = groups.map((entry) => ({ ...entry, ...qualification.qualify(entry) }));
    const ki = qualified.filter((entry) => entry.sharedFixtures.includes('tests/golden/support/db/ki.ts'));
    expect(ki.map((entry) => entry.id).sort()).toEqual([
      'audit:visual:acceptance:company',
      'audit:visual:acceptance:sets',
      'audit:visual:drift:admin',
      'audit:visual:drift:team',
      'golden:e5',
    ]);
    const reports = qualified.filter((entry) =>
      entry.sharedFixtures.includes('tests/golden/support/db/problem-reports.ts'),
    );
    // Every part of the loading view sweep shares the helper that seeds a report for „Meine Meldungen“.
    const sweep = groups
      .map((entry) => entry.id)
      .filter((id) => id.startsWith('audit:layout:skeletons:'))
      .sort();
    expect(sweep).toContain('audit:layout:skeletons:settings-4');
    expect(reports.map((entry) => entry.id).sort()).toEqual([
      ...sweep,
      'audit:layout:standalone',
      'audit:problem-reports:report',
      'audit:problem-reports:support',
      'audit:visual',
      'audit:visual:acceptance:company',
      'audit:visual:acceptance:sets',
      'audit:visual:acceptance:standalone',
      'audit:visual:drift:admin',
      'audit:visual:drift:team',
    ]);
    for (const entry of ki) expect(getGroupTimingRequirements(entry, root).exclusive, entry.id).toBe(false);
  });

  test('a lab group runs alone, a change plan selects it for any product change or its own spec, and it must record each of its steps', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root);
    const plan = (changedFiles: string[]): string[] =>
      [
        ...groupSelections({
          mode: 'change',
          // The runner passes each group's spec files among its execution inputs.
          groups: groups.map((candidate) => ({
            ...candidate,
            executionInputs: candidate.files,
            trigger: candidate.changeTrigger,
          })),
          changedFiles,
          unresolvedGroupIds: [],
        }).keys(),
      ].filter((id) => id.startsWith('audit:lab:'));
    expect(plan(['lib/attention/actions.ts'])).toEqual(['audit:lab:field', 'audit:lab:office']);
    expect(plan(['supabase/migrations/20261108090000_attention.sql'])).toEqual([
      'audit:lab:field',
      'audit:lab:office',
    ]);
    expect(plan(['docs/technical/performance.md', 'tests/audit/lab/office.spec.ts'])).toEqual([
      'audit:lab:office',
    ]);
    expect(groups.filter((entry) => entry.changeTrigger === 'product').map((entry) => entry.id)).toEqual([
      'audit:lab:field',
      'audit:lab:office',
    ]);
    for (const id of ['audit:lab:field', 'audit:lab:office']) {
      const group = expectDefined(groups.find((entry) => entry.id === id));
      const timing = getGroupTimingRequirements(group, root);
      expect(timing.exclusive).toBe(true);
      expect(timing.requiredLabSteps).toEqual(labStepsForFiles(group.files).map((step) => step.id));
      expect(timing.requiredLabSteps?.length).toBeGreaterThan(0);
    }
  });

  test('the actual Plantafel freshness measurement is exclusive even without caller metadata', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root);
    const plantafel = groups.find((entry) => entry.id === 'golden:p1-24a');
    if (!plantafel) throw new Error('Plantafel group is missing');
    const timing = getGroupTimingRequirements(
      { ...plantafel, timing: { requireFreshness: false, requireReadiness: false, exclusive: false } },
      root,
    );
    expect(timing.requireFreshness).toBe(true);
    expect(timing.exclusive).toBe(true);
  });

  test('new freshness calls, aliases and namespace calls reserve exclusive time without a title tag', () => {
    const root = temporaryDirectory('werkflow-timing-');
    const file = 'tests/golden/new.spec.ts';
    mkdirSync(resolve(root, 'tests/golden'), { recursive: true });
    const entry = group('new', [file]);
    for (const source of [
      `import { expectLiveWithin } from './support/freshness'; await expectLiveWithin(page, check);`,
      `import { expectLiveWithin as measure } from './support/freshness'; async function helper() { await measure(page, check); }`,
      `import * as timing from './support/freshness'; await timing.expectLiveWithin(page, check);`,
    ]) {
      writeFileSync(resolve(root, file), source);
      expect(getGroupTimingRequirements(entry, root)).toMatchObject({
        requireFreshness: true,
        exclusive: true,
      });
    }
    writeFileSync(resolve(root, file), `// expectLiveWithin(page, check)\nconst text = 'expectLiveWithin';`);
    expect(getGroupTimingRequirements(entry, root)).toMatchObject({
      requireFreshness: false,
      exclusive: false,
    });
  });

  test('all declared freshness scopes reserve exclusive measurement time', () => {
    const groups = getTestGroups(resolve(import.meta.dir, '../../..'));
    const measured = groups.filter((entry) => entry.timing.requireFreshness);
    expect(measured.map((entry) => entry.id)).toContain('golden:p1-24a');
    expect(measured.every((entry) => entry.timing.exclusive)).toBe(true);
  });

  test('measured scenarios pin their spec, force exclusive scheduling, and cannot drift from source', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root);
    const performance = expectDefined(groups.find((entry) => entry.id === 'audit:performance:calendar'));
    expect(performance.timing.exclusive).toBe(true);
    expect(performance.timing.requiredScenarios).toContain('calendar.board-to-day.covered');
    const planning = getGroupTimingRequirements(
      expectDefined(groups.find((entry) => entry.id === 'golden:p1-11')),
      root,
    );
    expect(planning.requireFreshness).toBe(true);
    expect(planning.requireReadiness).toBe(true);
    expect(planning.requiredScenarios).toEqual([]);
    const benchmark = getGroupTimingRequirements(
      expectDefined(groups.find((entry) => entry.id === 'audit:performance:planning')),
      root,
    );
    expect(benchmark.exclusive).toBe(true);
    expect(benchmark.requiredScenarios).toEqual([
      'planning.occurrence.cross-session',
      'calendar.month.employee-open-to-event',
      'calendar.month.admin-open-to-legacy-event',
    ]);
    const untimed = expectDefined(groups.find((entry) => entry.id === 'audit:wave-1:a2-anfragen'));
    expect(getGroupTimingRequirements(untimed, root).requiredScenarios).toEqual([]);
  });

  test('every static gate runs a package script, and the formatter gate is in every change plan', () => {
    const root = resolve(import.meta.dir, '../../..');
    const groups = getTestGroups(root);
    const packageScripts = z
      .object({ scripts: z.record(z.string(), z.string()) })
      .parse(JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))).scripts;
    const staticGroups = groups.filter((entry) => entry.kind === 'static');
    expect(
      staticGroups.filter((entry) => !entry.script || !packageScripts[entry.script]).map((entry) => entry.id),
    ).toEqual([]);
    const format = expectDefined(groups.find((entry) => entry.id === 'static:format'));
    expect(format.script).toBe('format:check');
    expect(packageScripts['format:check']).toBe('bun scripts/check-format.ts');
    // The unused gate runs the production pass, where a unit test is no consumer of an export.
    const unused = expectDefined(groups.find((entry) => entry.id === 'static:unused'));
    expect(unused.script).toBe('unused:check');
    expect(packageScripts['unused:check']).toContain('bun run unused:production');
    expect(packageScripts['unused:production']).toMatch(/^knip --production\b/);
    // A static gate is selected without changed files, so every change plan and every CI run includes it.
    const plan = groupSelections({ mode: 'change', groups, changedFiles: [], unresolvedGroupIds: [] });
    expect(plan.get('static:format')).toEqual({ reason: 'Current policy check', changedFiles: [] });
  });
});

describe('component contract areas', () => {
  const root = resolve(import.meta.dir, '../../..');
  const areas = getTestGroups(root).filter((entry) => entry.kind === 'ui');

  test('every component contract belongs to exactly one area, and every area has real scopes and specs', () => {
    const contracts = listTestFiles(root, 'tests/ui-contracts', /\.spec\.ts$/);
    for (const contract of contracts)
      expect(
        areas.filter((area) => area.files.includes(contract)).map((area) => area.id),
        `${contract}: add it to one area in componentAreas (test-groups.ts)`,
      ).toHaveLength(1);
    expect(areas.flatMap((area) => area.files).sort()).toEqual(contracts);
    for (const area of areas) {
      expect(area.files.length, area.id).toBeGreaterThan(0);
      expect(area.id).toStartWith('ui:contracts:');
    }
    expect(areas.filter((area) => !area.scopes.includes('*')).length).toBeGreaterThan(areas.length / 2);
    for (const scope of areas.flatMap((area) => area.scopes))
      expect(scope === '*' || scope in TEST_SCOPE_PREFIXES, scope).toBe(true);
  });

  test('an area entry names one spec, or with a trailing dash every spec it starts', () => {
    expect(componentAreaOwns('clock-', 'tests/ui-contracts/clock-unsent.spec.ts')).toBe(true);
    expect(componentAreaOwns('options', 'tests/ui-contracts/options.spec.ts')).toBe(true);
    expect(componentAreaOwns('options', 'tests/ui-contracts/planning-options.spec.ts')).toBe(false);
    expect(componentAreaOwns('problem-report', 'tests/ui-contracts/problem-report-redraw.spec.ts')).toBe(
      false,
    );
    expect(componentAreaOwns('customer-', 'tests/ui-contracts/customer.spec.ts')).toBe(false);
  });

  test('the former group id ui:contracts runs every component area, and other ids stay as given', () => {
    const groups = getTestGroups(root);
    expect(expandGroupAliases(['ui:contracts'], groups)).toEqual(areas.map((area) => area.id));
    expect(expandGroupAliases(['unit:all', 'ui:contracts', 'sql:planning'], groups)).toEqual([
      'unit:all',
      ...areas.map((area) => area.id),
      'sql:planning',
    ]);
    // An inherited name is no alias: it stays as given, so verify refuses it as unknown.
    expect(expandGroupAliases(['constructor', 'toString'], groups)).toEqual(['constructor', 'toString']);
    expect(expandGroupAliases(['ui:contracts:time', 'ui:contracts'], groups)).toEqual([
      'ui:contracts:time',
      ...areas.map((area) => area.id).filter((id) => id !== 'ui:contracts:time'),
    ]);
  });
});
