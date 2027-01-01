// Rule test: a change selects the groups that can expose its failure.
// check:changed scans tests/{ui-contracts,golden}/**/*.spec.ts {lib,packages}/**/*.test.{ts,tsx,mjs} apps/mobile/src/**/*.test.{ts,tsx}
import { expect, test } from 'bun:test';
import { resolve } from 'node:path';
import {
  CORE_SELECTION,
  changedTestTier,
  groupSelections,
  measuredGroupsForChange,
  passedSinceSelection,
  selectionBaseline,
} from './group-selection';
import { testExecutionClosure } from '../evidence/group-qualification';
import type { ChangeTrigger } from './change-triggers';
import { getTestGroups } from './test-groups';

const browser = (id: string, trigger: ChangeTrigger, scopes: string[], executionInputs: string[] = []) => ({
  id,
  kind: id.startsWith('golden:') ? 'golden' : 'audit',
  scopes,
  executionInputs,
  trigger,
});
const groups = [
  { id: 'static:docs', kind: 'static' },
  { id: 'static:dependencies', kind: 'static' },
  { id: 'unit:all', kind: 'unit' },
  { id: 'ui:contracts', kind: 'ui' },
  { id: 'sql:p1-21', kind: 'sql' },
  browser(
    'golden:gg-00',
    'critical',
    ['*'],
    [
      'tests/golden/gg-00.spec.ts',
      'tests/golden/support/steps/shared.ts',
      'tests/golden/support/fixtures.ts',
    ],
  ),
  browser('golden:p1-21', 'critical', ['time', 'work'], ['tests/golden/p1-21.spec.ts']),
  browser(
    'golden:p1-24a',
    'scope',
    ['planning', 'time'],
    ['tests/golden/p1-24a.spec.ts', 'tests/golden/support/steps/shared.ts'],
  ),
  browser('audit:wave-3:p1-24a', 'scope', ['planning', 'time'], ['tests/audit/wave-3/p1-24a.spec.ts']),
  browser('audit:wave-2:p1-13', 'scope', ['work', 'inventory'], ['tests/audit/wave-2/p1-13.spec.ts']),
  browser(
    'audit:wave-1:a1-kunden',
    'own-test',
    ['customers', 'work'],
    ['tests/audit/wave-1/a1-kunden.spec.ts', 'tests/audit/support/customers.ts'],
  ),
  browser('audit:layout', 'release-only', ['*'], ['tests/audit/layout/mobile-viewport.spec.ts']),
  browser(
    'audit:layout:work',
    'release-only',
    ['work', 'customers'],
    ['tests/audit/layout/surfaces-work.spec.ts'],
  ),
  browser('audit:security:account', 'scope', ['*'], ['tests/audit/security/account.spec.ts']),
  browser(
    'audit:security:caller-identity',
    'own-test',
    ['*'],
    ['tests/audit/security/caller-identity.spec.ts'],
  ),
  browser(
    'audit:performance:calendar',
    'release-only',
    ['planning'],
    ['tests/audit/performance/calendar.spec.ts'],
  ),
  browser('audit:visual', 'release-only', ['*'], ['tests/audit/visual/references.spec.ts']),
  browser(
    'audit:visual:acceptance:sets',
    'release-only',
    ['*'],
    ['tests/audit/visual/acceptance-sets.spec.ts', 'tests/audit/support/acceptance-sets.ts'],
  ),
];
const CRITICAL = ['golden:gg-00', 'golden:p1-21'];
const VISUAL = 'audit:visual';
const CHEAP = ['static:docs', 'unit:all', 'ui:contracts', 'sql:p1-21'];
function select(
  changedFiles: string[],
  unresolvedGroupIds: string[] = [],
  mode: 'change' | 'release' = 'change',
): string[] {
  return [...groupSelections({ mode, groups, changedFiles, unresolvedGroupIds }).keys()];
}
const browserOnly = (ids: string[]): string[] => ids.filter((id) => /^(golden|audit):/.test(id));

test('the cheap gates are always in a change plan, the advisory check only for changed dependency inputs', () => {
  expect(select([])).toEqual(CHEAP);
  // A file of a kind no rule knows selects the visual references: they fail open.
  expect(select(['docs-free/script.ts'])).toEqual([...CHEAP, VISUAL]);
  expect(select(['docs/README.md', 'scripts/check-docs.ts', 'vercel.json'])).toEqual(CHEAP);
  const reason = (changedFiles: string[], unresolved: string[] = []) =>
    groupSelections({ mode: 'change', groups, changedFiles, unresolvedGroupIds: unresolved }).get(
      'static:dependencies',
    );
  expect(reason(['bun.lock'])).toEqual({ reason: 'Dependency inputs changed', changedFiles: ['bun.lock'] });
  expect(reason([], ['static:dependencies'])?.reason).toBe('Unresolved result');
  // An advisory published overnight stops no change that did not bring it in.
  expect(reason(['app/(app)/kalender/page.tsx'])).toBeUndefined();
  expect(select([], [], 'release')).toContain('static:dependencies');
});

test('a product file selects the critical journeys and the permission groups that declare its scope', () => {
  expect(browserOnly(select(['components/kalender/board/board-row.tsx']))).toEqual([
    ...CRITICAL,
    'golden:p1-24a',
    'audit:wave-3:p1-24a',
    VISUAL,
  ]);
  expect(browserOnly(select(['lib/inventory/actions.ts']))).toEqual([
    ...CRITICAL,
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
  // A deleted or new file under an owned directory is owned by its path; nothing widens.
  expect(browserOnly(select(['lib/inventory/removed-module.ts']))).toEqual([
    ...CRITICAL,
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
  // A group without a permission test waits for the nightly run, even when its scope owns the file.
  expect(browserOnly(select(['lib/clients/actions.ts']))).toEqual([...CRITICAL, VISUAL]);
  const selection = groupSelections({
    mode: 'change',
    groups,
    changedFiles: ['lib/calendar/a.ts', 'lib/inventory/b.ts', 'lib/time-tracking/c.ts'],
    unresolvedGroupIds: [],
  });
  expect(selection.get('golden:p1-24a')).toEqual({
    reason: 'Permission test, declared scope: planning',
    changedFiles: ['lib/calendar/a.ts', 'lib/time-tracking/c.ts'],
  });
  expect(selection.get('golden:p1-21')).toEqual({
    reason: 'Critical journey: product code changed',
    changedFiles: ['lib/calendar/a.ts', 'lib/inventory/b.ts', 'lib/time-tracking/c.ts'],
  });
});

test('a group outside the critical set and the permission groups runs only when its own test code changed', () => {
  expect(browserOnly(select(['tests/audit/wave-1/a1-kunden.spec.ts']))).toEqual(['audit:wave-1:a1-kunden']);
  // Shared support also selects the critical journeys, which may import it later.
  expect(browserOnly(select(['tests/audit/support/customers.ts']))).toEqual([
    ...CRITICAL,
    'audit:wave-1:a1-kunden',
  ]);
  // Test code no browser group executes selects no browser group.
  expect(browserOnly(select(['tests/audit/support/unused-helper.ts']))).toEqual([]);
  expect(browserOnly(select(['docs/technical/testing.md', 'README.md']))).toEqual([]);
});

test('the critical journeys, the core table and the visual references are the whole answer for product code no scope owns', () => {
  const account = 'audit:security:account';
  const caller = 'audit:security:caller-identity';
  const all = [...CRITICAL, VISUAL];
  const expectations: readonly (readonly [string, string[]])[] = [
    // Shared controls and tokens leave the layout sweeps to full runs (decision 0007, amendment 2026-10-29).
    ['components/ui/button.tsx', all],
    ['components/ui/dialog.tsx', all],
    ['components/shared/area-nav.tsx', all],
    ['app/globals.css', all],
    ['fonts/text.woff2', all],
    ['postcss.config.mjs', all],
    ['patches/@supabase%2Fssr@0.7.0.patch', [...CRITICAL, account, caller, VISUAL]],
    ['proxy.ts', [...CRITICAL, account, VISUAL]],
    ['lib/auth/actions.ts', [...CRITICAL, account, VISUAL]],
    ['lib/auth/identity-errors.ts', [...CRITICAL, account, caller, VISUAL]],
    ['lib/supabase/server.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/supabase/session-guard.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/supabase/admin.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/security/same-origin.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/org/action-context.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/org/page-context.ts', [...CRITICAL, caller, VISUAL]],
    ['lib/field-sync/caller.ts', [...CRITICAL, caller, VISUAL]],
    ['app/(auth)/login/page.tsx', [...CRITICAL, account, VISUAL]],
    ['lib/data/cached.ts', [...CRITICAL, account, caller, VISUAL]],
    ['package.json', [...CRITICAL, account, caller, VISUAL]],
    ['<environment>', [...CRITICAL, account, caller, VISUAL]],
    ['hooks/use-live-view.ts', all],
    ['lib/data/background-reads.ts', all],
    ['packages/database-types/database.types.ts', all],
    ['supabase/migrations/20261001000000_new.sql', all],
    ['app/(app)/layout.tsx', all],
    ['lib/removed-unmapped-module.ts', all],
  ];
  for (const [file, expected] of expectations)
    expect([file, browserOnly(select([file]))]).toEqual([file, expected]);
  // The table names registered groups only, so a renamed group cannot silently leave the core set.
  const registered = new Set(getTestGroups(resolve(import.meta.dir, '../../..')).map((group) => group.id));
  expect(CORE_SELECTION.flatMap((row) => row.groups).filter((id) => !registered.has(id))).toEqual([]);
});

test('test code selects the groups that execute it; scripts, documentation tooling and unit tests select no browser group', () => {
  expect(browserOnly(select(['tests/golden/p1-24a.spec.ts']))).toEqual(['golden:p1-24a']);
  expect(browserOnly(select(['tests/golden/support/steps/shared.ts']))).toEqual([
    ...CRITICAL,
    'golden:p1-24a',
  ]);
  for (const file of [
    'scripts/check-docs.ts',
    'lib/testing/selection/group-selection.test.ts',
    'lib/calendar/window.test.ts',
    'eslint.config.mjs',
    'lib/docs/check.ts',
    'supabase/tests/p1_21_time_segments.sql',
  ]) {
    expect([file, browserOnly(select([file]))]).toEqual([file, []]);
  }
});

test('a shared fixture runs the integration pilots and the critical journeys', () => {
  expect(browserOnly(select(['tests/golden/support/fixtures.ts']))).toEqual([
    ...CRITICAL,
    'golden:p1-24a',
    'audit:wave-3:p1-24a',
  ]);
});

test('a runner change runs both integration pilots', () => {
  for (const file of [
    'lib/testing/selection/group-selection.ts',
    'lib/testing/selection/test-groups.ts',
    'lib/testing/selection/test-scope-prefixes.ts',
    'lib/testing/runner/playwright-discovery.ts',
    'scripts/realtime-probe.ts',
    'scripts/verify.ts',
  ]) {
    expect(browserOnly(select([file]))).toEqual(['golden:p1-24a', 'audit:wave-3:p1-24a']);
  }
});

test('repair mode selects the failed or blocked browser groups, whatever product code the repair touched', () => {
  const repair = [
    'components/ui/button.tsx',
    'lib/calendar/a.ts',
    'lib/inventory/b.ts',
    'lib/testing/selection/group-selection.ts',
  ];
  // The visual references still run on the product code: a repair absorbs it into the baseline.
  expect(select(repair, ['audit:wave-2:p1-13'])).toEqual([...CHEAP, 'audit:wave-2:p1-13', VISUAL]);
  // A group's own test code changed during the repair runs too: it would otherwise become baseline unrun.
  // The critical journeys that do not execute it wait, like any group the repair's product code would select.
  const withTestCode = select([...repair, 'tests/golden/support/steps/shared.ts'], ['audit:wave-2:p1-13']);
  expect(browserOnly(withTestCode)).toEqual(['golden:gg-00', 'golden:p1-24a', 'audit:wave-2:p1-13', VISUAL]);
  expect(select([], ['audit:wave-2:p1-13', 'golden:gg-00'])).toEqual([
    ...CHEAP,
    'golden:gg-00',
    'audit:wave-2:p1-13',
  ]);
  // An unresolved cheap gate or a release-only group does not start repair mode.
  expect(
    browserOnly(select(['lib/inventory/b.ts'], ['unit:all', 'audit:performance:calendar', 'retired:group'])),
  ).toEqual([...CRITICAL, 'audit:wave-2:p1-13', VISUAL]);
});

test('performance groups run in release mode only; release selects every group', () => {
  for (const changed of [
    ['lib/calendar/a.ts'],
    ['tests/audit/performance/calendar.spec.ts'],
    ['app/globals.css'],
  ]) {
    expect(select(changed)).not.toContain('audit:performance:calendar');
  }
  expect(select([], ['audit:performance:calendar'])).not.toContain('audit:performance:calendar');
  expect(select([], [], 'release')).toEqual(groups.map((group) => group.id));
});

test('visual references run on a product or dependency change, and a failed visual run starts no repair mode', () => {
  for (const changed of [
    ['components/ui/button.tsx'],
    ['app/globals.css'],
    ['app/(app)/kunden/(page)/page.tsx'],
    ['package.json'],
  ]) {
    expect(select(changed)).toContain(VISUAL);
  }
  expect(select(['docs/technical/testing.md', 'tests/golden/p1-24a.spec.ts'])).not.toContain(VISUAL);
  // Its repair runs with --group or with the next product change; the other groups keep their selection.
  expect(browserOnly(select(['lib/inventory/b.ts'], [VISUAL]))).toEqual([
    ...CRITICAL,
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
  expect(select([], [], 'release')).toContain('audit:visual');
});

test('a set file selects the group that loads its directory, also when the change deletes it', () => {
  // No import names a set file, so a deleted one is in no group's execution inputs.
  const closed = 'tests/audit/support/acceptance-sets/closed-set-2026-10-01.ts';
  expect(select([closed])).toContain('audit:visual:acceptance:sets');
  expect(select([closed])).not.toContain('audit:visual');
});

test('a page file of the drift guard selects a group that reads its layout, a new or deleted one too', () => {
  const page = 'lib/testing/drift/converted/admin-anlagen.json';
  const references = browser(VISUAL, 'release-only', ['*'], ['lib/testing/drift/converted.ts']);
  const input = { mode: 'change', changedFiles: [page], unresolvedGroupIds: [] } as const;
  expect(groupSelections({ ...input, groups: [references] }).get(VISUAL)).toEqual({
    reason: 'Test execution dependency changed',
    changedFiles: [page],
  });
});

test('a browser pass counts only when it ran on the current content of the files that selected it', () => {
  const then = { 'lib/calendar/a.ts': '1', 'lib/inventory/b.ts': '1', 'tests/golden/p1-24a.spec.ts': '1' };
  const selection = { reason: 'Declared scope: planning', changedFiles: ['lib/calendar/a.ts'] };
  expect(passedSinceSelection({ then, now: then, selection })).toBe(true);
  expect(passedSinceSelection({ then, now: { ...then, 'lib/inventory/b.ts': '2' }, selection })).toBe(true);
  expect(passedSinceSelection({ then, now: { ...then, 'lib/calendar/a.ts': '2' }, selection })).toBe(false);
  expect(passedSinceSelection({ then: { 'lib/inventory/b.ts': '1' }, now: then, selection })).toBe(false);
  // The environment is part of the fingerprint, not of the snapshot's files.
  expect(
    passedSinceSelection({
      then,
      now: then,
      selection: { reason: 'Core set', changedFiles: ['<environment>'] },
    }),
  ).toBe(true);
  // Release mode and explicit groups name no selecting file: every product file must match, test code need not.
  expect(
    passedSinceSelection({
      then,
      now: { ...then, 'tests/golden/p1-24a.spec.ts': '2' },
      selection: undefined,
    }),
  ).toBe(true);
  expect(
    passedSinceSelection({ then, now: { ...then, 'lib/inventory/b.ts': '2' }, selection: undefined }),
  ).toBe(false);
  // A changed font or dependency patch is such a product file: an older pass no longer counts.
  for (const file of ['fonts/text.woff2', 'patches/@supabase%2Fssr@0.7.0.patch'])
    expect([
      file,
      passedSinceSelection({
        then: { ...then, [file]: '1' },
        now: { ...then, [file]: '2' },
        selection: undefined,
      }),
    ]).toEqual([file, false]);
  expect(
    passedSinceSelection({
      then,
      now: { ...then, 'lib/new.ts': '1' },
      selection: { reason: 'Release coverage', changedFiles: [] },
    }),
  ).toBe(false);
});

test('a pilot’s pass from before a registry row changed does not count, whatever else selects the pilot', () => {
  const row = 'lib/testing/selection/dialog-inventory.ts';
  const pilot = 'golden:p1-24a';
  for (const [other, reason] of [
    ['scripts/verify.ts', 'Runner integration pilot'],
    ['tests/golden/p1-24a.spec.ts', 'Test execution dependency changed'],
    ['lib/calendar/a.ts', 'Permission test, declared scope: planning'],
  ] as const) {
    const selection = groupSelections({
      groups,
      mode: 'change',
      changedFiles: [row, other],
      rowChanges: [row],
      unresolvedGroupIds: [],
    }).get(pilot);
    expect(selection).toEqual({ reason, changedFiles: [other, row] });
    const then = { [row]: '1', [other]: '1' };
    expect(passedSinceSelection({ then, now: then, selection })).toBe(true);
    expect(passedSinceSelection({ then, now: { ...then, [row]: '2' }, selection })).toBe(false);
  }
});

const report = (
  id: string,
  scope: 'selected-groups' | 'all-required-groups',
  results: Record<string, 'passed' | 'failed' | 'blocked'>,
  selected = Object.keys(results),
  mergeBase: string | undefined = 'base',
) => ({
  id,
  mergeBase,
  scope,
  selected,
  status:
    Object.values(results).every((status) => status === 'passed') &&
    selected.every((group) => group in results)
      ? ('passed' as const)
      : ('failed' as const),
  results: Object.entries(results).map(([groupId, status]) => ({ groupId, status })),
});

test('the baseline is the latest passing automatic plan, or the explicit run that resolved its last failure', () => {
  const first = report('first', 'all-required-groups', { a: 'passed', b: 'passed' });
  const failed = report('failed', 'all-required-groups', { a: 'passed', b: 'failed', c: 'blocked' });
  expect(selectionBaseline([], 'base')).toBeUndefined();
  expect(selectionBaseline([first, failed], 'base')?.id).toBe('first');
  // An explicit pass of one failed group is not yet a verified repair.
  expect(
    selectionBaseline([first, failed, report('b', 'selected-groups', { b: 'passed' })], 'base')?.id,
  ).toBe('first');
  expect(
    selectionBaseline(
      [
        first,
        failed,
        report('b', 'selected-groups', { b: 'passed' }),
        report('c', 'selected-groups', { c: 'passed' }),
      ],
      'base',
    )?.id,
  ).toBe('c');
  // The repair-mode run is an automatic plan: its pass is the new baseline.
  expect(
    selectionBaseline(
      [first, failed, report('repair', 'all-required-groups', { b: 'passed', c: 'passed' })],
      'base',
    )?.id,
  ).toBe('repair');
  // An explicit run without an open failure never moves the baseline, and an aborted plan leaves its unrecorded groups open.
  expect(selectionBaseline([first, report('explicit', 'selected-groups', { a: 'passed' })], 'base')?.id).toBe(
    'first',
  );
  const aborted = report('aborted', 'all-required-groups', { a: 'passed' }, ['a', 'b']);
  expect(
    selectionBaseline([first, aborted, report('a-again', 'selected-groups', { a: 'passed' })], 'base')?.id,
  ).toBe('first');
});

test('after a merge of main the change is compared with the new merge base, not with a report from before it', () => {
  const passed = report('before', 'all-required-groups', { a: 'passed' }, ['a'], 'old');
  const own = ['lib/inventory/actions.ts'];
  const fromMain = ['components/kalender/board/board-row.tsx', 'lib/time-tracking/c.ts'];
  // As verify.ts compares: a baseline from before the merge also counts main's files, the merge base only the branch's.
  const plan = (history: ReturnType<typeof report>[], mergeBase: string) =>
    browserOnly(select(selectionBaseline(history, mergeBase) ? [...own, ...fromMain] : own));
  expect(plan([passed], 'new')).toEqual([...CRITICAL, 'audit:wave-2:p1-13', VISUAL]);
  // Probe: compared with the report, main's calendar files would select their permission group.
  expect(plan([passed], 'old')).toContain('golden:p1-24a');

  // On an unchanged base a repair still compares with the last passing plan.
  const failed = report('failed', 'all-required-groups', { a: 'failed' }, ['a'], 'old');
  expect(selectionBaseline([passed, failed], 'old')?.id).toBe('before');
  // An explicit pass on the new base completes no plan of the old one: the rest of that plan never ran here.
  const explicit = report('explicit', 'selected-groups', { a: 'passed' }, ['a'], 'new');
  expect(selectionBaseline([passed, failed, explicit], 'new')).toBeUndefined();
  // A report written before reports named their merge base is no baseline; the merge base is.
  expect(selectionBaseline([{ ...passed, mergeBase: undefined }], 'new')).toBeUndefined();
  // Without origin/main no merge base is known: the last passing plan covers more than the edits since HEAD.
  expect(selectionBaseline([passed], undefined)?.id).toBe('before');
});

test('on a new merge base an unresolved group runs beside the groups of the change, not instead of them', () => {
  const request = {
    mode: 'change' as const,
    groups,
    changedFiles: ['lib/calendar/a.ts'],
    unresolvedGroupIds: ['audit:wave-2:p1-13'],
  };
  expect(browserOnly([...groupSelections({ ...request, newBase: true }).keys()])).toEqual([
    ...CRITICAL,
    'golden:p1-24a',
    'audit:wave-3:p1-24a',
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
  expect(browserOnly([...groupSelections({ ...request, newBase: false }).keys()])).toEqual([
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
});

test('the plan names a wall-clock group whose scope owns a changed product file, without selecting it', () => {
  const changedFiles = [
    'components/kalender/board/board-row.tsx',
    'lib/inventory/actions.ts',
    'tests/a.spec.ts',
  ];
  expect(measuredGroupsForChange(groups, changedFiles)).toEqual([
    { id: 'audit:performance:calendar', changedFiles: ['components/kalender/board/board-row.tsx'] },
  ]);
  expect(select(changedFiles)).not.toContain('audit:performance:calendar');
  expect(measuredGroupsForChange(groups, ['lib/inventory/actions.ts', 'tests/golden/gg-00.spec.ts'])).toEqual(
    [],
  );
});

test('a release-only group other than the visual references runs in a change plan only when its own spec or test support changed', () => {
  const plan = (changedFiles: string[], unresolvedGroupIds: string[] = []): Map<string, unknown> =>
    groupSelections({ mode: 'change', groups, changedFiles, unresolvedGroupIds });
  // Its scope owns the file, yet the layout groups wait for a full run.
  const owned = plan([
    'components/kalender/board/board-row.tsx',
    'lib/work/actions.ts',
    'components/ui/button.tsx',
  ]);
  for (const id of ['audit:layout', 'audit:layout:work']) expect([id, owned.has(id)]).toEqual([id, false]);
  expect(browserOnly([...plan(['tests/audit/layout/surfaces-work.spec.ts']).keys()])).toEqual([
    'audit:layout:work',
  ]);
  expect(browserOnly([...plan(['tests/audit/visual/references.spec.ts']).keys()])).toEqual(['audit:visual']);
  // A wall-clock group runs on a quiet machine with --group only, even when its own spec changed.
  expect(plan(['tests/audit/performance/calendar.spec.ts']).has('audit:performance:calendar')).toBe(false);
  // A failed release-only group is passed again with --group; it starts no repair mode.
  expect(browserOnly([...plan(['lib/inventory/b.ts'], ['audit:layout:work']).keys()])).toEqual([
    ...CRITICAL,
    'audit:wave-2:p1-13',
    VISUAL,
  ]);
});

test('every product, migration or dependency change runs both lab groups; a docs or test change runs them only for their own test code and gate', () => {
  const labs = [
    browser('audit:lab:office', 'product', ['work', 'planning'], ['tests/audit/lab/office.spec.ts']),
    browser(
      'audit:lab:field',
      'product',
      ['time'],
      [
        'tests/audit/lab/field.spec.ts',
        'tests/audit/support/lab-journeys.ts',
        'tests/audit/support/fixtures.ts',
        'tests/golden/support/fixtures.ts',
        'lib/testing/lab-steps.ts',
      ],
    ),
  ];
  const plan = (changedFiles: string[]): [string, unknown][] =>
    [
      ...groupSelections({
        mode: 'change',
        groups: [...groups, ...labs],
        changedFiles,
        unresolvedGroupIds: [],
      }).entries(),
    ].filter(([id]) => id.startsWith('audit:lab:'));
  const both = (reason: string, file: string): [string, unknown][] =>
    labs.map((lab) => [lab.id, { reason, changedFiles: [file] }]);
  // No scope of either lab group owns these files.
  for (const file of ['lib/inventory/stock.ts', 'components/ui/button.tsx', 'app/globals.css'])
    expect([file, plan([file])]).toEqual([file, both('Lab counts: product code changed', file)]);
  // Build inputs outside the app folders render too: the fonts app/layout.tsx loads and the CSS toolchain.
  for (const file of ['fonts/text.woff2', 'fonts/heading.woff2', 'postcss.config.mjs'])
    expect([file, plan([file])]).toEqual([file, both('Lab counts: product code changed', file)]);
  // A patch rewrites a dependency, here the auth library, as a lockfile change does.
  const patch = 'patches/@supabase%2Fssr@0.7.0.patch';
  expect(plan([patch])).toEqual(both('Lab counts: Dependencies or backend environment changed', patch));
  const migration = 'supabase/migrations/20261108090000_stock_reservations.sql';
  expect(plan([migration])).toEqual(both('Lab counts: product code changed', migration));
  expect(plan(['bun.lock'])).toEqual(
    both('Lab counts: Dependencies or backend environment changed', 'bun.lock'),
  );
  // The gate and its references judge both groups, whichever one imports the file.
  for (const file of [
    'lib/testing/lab-counts.ts',
    'lib/testing/lab-count-references.json',
    'lib/testing/lab-steps.ts',
  ])
    expect([file, plan([file])]).toEqual([file, both('Lab counts: their gate changed', file)]);
  // Docs, other groups' tests, shared test support and the runner select no lab group.
  for (const file of [
    'docs/technical/performance.md',
    'AGENTS.md',
    'tests/golden/gg-00.spec.ts',
    'tests/golden/support/steps/shared.ts',
    'supabase/tests/p1_21_time.sql',
    'lib/inventory/stock.test.ts',
    'lib/testing/runner/run-policy.ts',
    'lib/testing/lab-counts.test.ts',
  ])
    expect([file, plan([file])]).toEqual([file, []]);
  // A shared fixture the runner owns still selects the lab group that imports it.
  for (const fixture of ['tests/audit/support/fixtures.ts', 'tests/golden/support/fixtures.ts'])
    expect([fixture, plan([fixture])]).toEqual([
      fixture,
      [['audit:lab:field', { reason: 'Test execution dependency changed', changedFiles: [fixture] }]],
    ]);
  expect(plan(['tests/audit/support/lab-journeys.ts'])).toEqual([
    [
      'audit:lab:field',
      { reason: 'Test execution dependency changed', changedFiles: ['tests/audit/support/lab-journeys.ts'] },
    ],
  ]);
  // A failed lab group is repaired like any group a change plan runs.
  const repair = groupSelections({
    mode: 'change',
    groups: [...groups, ...labs],
    changedFiles: ['lib/inventory/stock.ts'],
    unresolvedGroupIds: ['audit:lab:office'],
  });
  expect(browserOnly([...repair.keys()])).toEqual([VISUAL, 'audit:lab:office']);
});

test('changed-spec-first: a group whose own spec or test support changed is tier 0; harness and product changes decide no order', () => {
  const inputs = [
    'tests/golden/p1-13.spec.ts',
    'tests/golden/support/steps/work-lifecycle.ts',
    'lib/testing/runner/run-policy.ts',
  ];
  expect(changedTestTier(inputs, ['tests/golden/support/steps/work-lifecycle.ts'])).toBe(0);
  expect(changedTestTier(inputs, ['tests/golden/p1-13.spec.ts', 'components/ui/dialog.tsx'])).toBe(0);
  expect(changedTestTier(inputs, ['lib/testing/runner/run-policy.ts'])).toBe(1);
  expect(changedTestTier(inputs, ['components/ui/dialog.tsx'])).toBe(1);
  expect(changedTestTier(undefined, ['tests/golden/p1-13.spec.ts'])).toBe(1);
});

test('a layout sweep runs when a product file its audited surfaces render changed, never for docs or tests', () => {
  const sweep = {
    ...browser('audit:layout:job', 'release-only', ['work'], ['tests/audit/layout/surfaces-job.spec.ts']),
    renderedFiles: ['components/auftraege/job-detail/job-detail-header.tsx'],
  };
  const plan = (changedFiles: string[]) =>
    groupSelections({ mode: 'change', groups: [sweep], changedFiles, unresolvedGroupIds: [] });
  // #393 changed the job header and its edit dialog; its plan ran no layout sweep.
  expect(
    plan(['components/auftraege/job-detail/job-detail-header.tsx', 'docs/README.md']).get(sweep.id),
  ).toEqual({
    reason: 'Audited surface changed',
    changedFiles: ['components/auftraege/job-detail/job-detail-header.tsx'],
  });
  expect(
    plan(['components/ui/button.tsx', 'docs/README.md', 'tests/golden/p1-01.spec.ts']).has(sweep.id),
  ).toBe(false);
  // With its own test changed too, the test reason stays, and a pass still counts only on the current component.
  const both = plan([
    'tests/audit/layout/surfaces-job.spec.ts',
    'components/auftraege/job-detail/job-detail-header.tsx',
  ]);
  expect(both.get(sweep.id)).toEqual({
    reason: 'Test execution dependency changed',
    changedFiles: [
      'tests/audit/layout/surfaces-job.spec.ts',
      'components/auftraege/job-detail/job-detail-header.tsx',
    ],
  });
  const spec = { 'tests/audit/layout/surfaces-job.spec.ts': 'spec' };
  expect(
    passedSinceSelection({
      then: { ...spec, 'components/auftraege/job-detail/job-detail-header.tsx': 'focus on the title' },
      now: { ...spec, 'components/auftraege/job-detail/job-detail-header.tsx': 'focus on the first control' },
      selection: both.get(sweep.id),
    }),
  ).toBe(false);
});

test('the visual references and the drift checks run on any product change and on a changed reference, never for docs or other tests', () => {
  const spec = 'tests/audit/visual/references.spec.ts';
  const visual = browser('audit:visual', 'release-only', [], [spec]);
  const drift = ['admin', 'team'].map((part) =>
    browser(`audit:visual:drift:${part}`, 'release-only', [], [`tests/audit/visual/drift-${part}.spec.ts`]),
  );
  const plan = (changedFiles: string[]) =>
    groupSelections({ mode: 'change', groups: [visual], changedFiles, unresolvedGroupIds: [] }).get(
      visual.id,
    );
  // #694 changed the offer header through its page and reader; its queue run selected no visual reference.
  const offer = [
    'app/(app)/angebote/[offerId]/page.tsx',
    'components/angebote/offer-revisions.tsx',
    'lib/offers/reads.ts',
    'supabase/migrations/20270701090000_start_the_next_revision_of_a_sent_offer.sql',
  ];
  expect(plan([...offer, 'tests/ui-contracts/offers.spec.ts', 'docs/README.md'])).toEqual({
    reason: 'Audited surface changed',
    changedFiles: offer,
  });
  // The drift checks run on the same product change, each part of them.
  const parts = groupSelections({
    mode: 'change',
    groups: drift,
    changedFiles: offer,
    unresolvedGroupIds: [],
  });
  expect([...parts.keys()]).toEqual(drift.map((group) => group.id));
  // Another family, a shared control, a deleted layout, an asset loaded by URL, the CSS toolchain and an
  // unknown kind of input each can move references too.
  for (const file of [
    'components/zeiterfassung/zeiterfassung-dashboard-hero.tsx',
    'components/ui/button.tsx',
    'app/(app)/layout.tsx',
    'public/logo-text-light.svg',
    'postcss.config.mjs',
    'messages/de.json',
  ])
    expect(plan([file])?.changedFiles, file).toEqual([file]);
  expect(plan(['docs/README.md', 'tests/golden/p1-01.spec.ts', 'lib/testing/selection/fast-tier.ts'])).toBe(
    undefined,
  );
  // A reference image or text is loaded by path: changing one selects the group and moves its proof.
  const reference = 'tests/audit/visual/references.spec.ts-snapshots/angebot-desktop-light-linux.txt';
  expect(plan([reference])).toEqual({
    reason: 'Test execution dependency changed',
    changedFiles: [reference],
  });
  expect([...testExecutionClosure(new Map(), [spec, reference], [spec])]).toContain(reference);
});
