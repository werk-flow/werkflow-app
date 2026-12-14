// Rule test: a forbidden action is not offered. Every Server Action the server refuses by a role rule is derived from its refusal branches, and every view that imports one asks the rule's predicate.
// check:changed scans {app,components,hooks,lib}/**/*.{ts,tsx}
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import baseline from '@/lib/ui/forbidden-action-baseline.json';
import { exportedActions } from '@/lib/testing/server-action-inventory';
import { ROLE_PREDICATE_SAMPLES } from '@/lib/testing/fixtures/role-predicate-samples';
import { ROLE_PRECHECKS, type RolePrecheck } from '@/lib/ui/role-prechecks';
import type { RepositoryText } from './action-prechecks-scan';
import { listProductSources, repositoryRoot } from './product-sources';
import {
  analyzeRoleRules,
  breachesByView,
  findRawRoleRefusals,
  findRolePrecheckTableProblems,
  findUnpairedRoleViews,
} from './role-prechecks-scan';

// Tier 2 for O24 (werkflow-design, "No silent failures"; AGENTS.md virtue 1):
// the role rules are pure predicates (lib/<domain>/can-*.ts) that the server
// refuses by and the views ask. lib/ui/forbidden-action-baseline.json holds
// the views that still offer a guarded action without its predicate; it only
// shrinks (lib/testing/publication/shrink-only-lists.ts).

const repository: RepositoryText = new Map(
  listProductSources().map((path) => [path, readFileSync(resolve(repositoryRoot, path), 'utf8')]),
);
const facts = analyzeRoleRules(repository, ROLE_PRECHECKS, exportedActions);

test('every role rule has its pure predicate, and the action context computes its field with it', () => {
  expect(findRolePrecheckTableProblems(repository, ROLE_PRECHECKS, facts)).toEqual([]);
});

test('no refusal compares a role with a literal: it asks the rule’s predicate', () => {
  expect(
    findRawRoleRefusals(repository),
    'ask canDoOfficeWork or canAdminister, so the server and the view share the rule',
  ).toEqual([]);
});

test('every sample the predicate fixture drives is guarded by its rule', () => {
  const unguarded = ROLE_PREDICATE_SAMPLES.filter(
    (sample) =>
      !(facts.guarded.get(sample.rule) ?? []).some(
        (action) => action.module === sample.module && action.exportName === sample.exportName,
      ),
  ).map((sample) => `${sample.rule}: ${sample.module}#${sample.exportName}`);
  expect(unguarded).toEqual([]);
});

test('every view that offers a guarded action asks its predicate, or sits in the shrink-only baseline', () => {
  const breaches = breachesByView(findUnpairedRoleViews(repository, ROLE_PRECHECKS, facts));
  expect(
    breaches,
    'hide the control for the refused role with the predicate (or a listed prop); remove a fixed entry from lib/ui/forbidden-action-baseline.json',
  ).toEqual(baseline);
});

// Planted defects: small in-memory repositories, one that must fail next to one that must pass.
const OFFICE: RolePrecheck = {
  rule: 'office-work',
  predicate: { module: 'lib/org/can-do-office-work.ts', exportName: 'canDoOfficeWork' },
  contextField: 'isManagerOrAbove',
  refusedRoles: ['employee'],
  props: ['isAdminOrManager'],
  exempt: {},
};
const PLANTED_LIB: ReadonlyMap<string, string> = new Map([
  [
    'lib/org/can-do-office-work.ts',
    "import type { OrgRole } from '@/lib/roles';\nexport function canDoOfficeWork(role: OrgRole) { return role !== 'employee'; }",
  ],
  [
    'lib/org/action-context.ts',
    "import { canDoOfficeWork } from './can-do-office-work';\nconst c = { isManagerOrAbove: canDoOfficeWork(role) };",
  ],
  [
    'lib/planted/guard.ts',
    "export async function requireOffice() {\n  const auth = await resolveActionContext();\n  if (!auth.success || !auth.context.isManagerOrAbove) return { success: false, error: 'not_authorized' };\n  return auth;\n}\nexport async function officeManager() {\n  const auth = await resolveActionContext();\n  if (!auth.success) return { error: auth.error };\n  return auth.context.isManagerOrAbove ? { context: auth.context } : { error: 'not_authorized' };\n}",
  ],
  [
    'lib/planted/actions.ts',
    [
      "'use server';",
      "import { officeManager, requireOffice } from './guard';",
      "import { canDoOfficeWork, canDoOfficeWork as mayDoOfficeWork } from '@/lib/org/can-do-office-work';",
      'export async function archiveJob() {\n  const office = await requireOffice();\n  if (!office.success) return office;\n}',
      "export async function readJob(own: boolean) {\n  const caller = await resolveActionContext();\n  if (!canDoOfficeWork(caller.role) && !own) return { success: false, error: 'not_authorized' };\n}",
      'export async function countTasks(all: boolean) {\n  const office = all ? await requireOffice() : null;\n}',
      "export async function noteJob() {\n  const caller = await resolveActionContext();\n  if (!caller.isManagerOrAbove) {\n    const own = await readOwn();\n    if (!own) return { success: false, error: 'not_authorized' };\n  }\n}",
      "export async function closeJob() {\n  const caller = await resolveActionContext();\n  if (!mayDoOfficeWork(caller.role)) return { success: false, error: 'not_authorized' };\n}",
      "export async function tagJob() {\n  const caller = await resolveActionContext();\n  if (!caller.isManagerOrAbove) return fail('not_authorized');\n}",
      "export async function keepJob() {\n  const manager = await officeManager();\n  if ('error' in manager) return manager;\n}",
      "export async function viewJob(own: boolean) {\n  const caller = await resolveActionContext();\n  if (own) return { success: true, job: null };\n  if (!canDoOfficeWork(caller.role)) return { success: false, error: 'not_authorized' };\n}",
      "export async function peekJob(own: boolean) {\n  const caller = await resolveActionContext();\n  return own || caller.isManagerOrAbove ? { success: true } : { success: false, error: 'not_authorized' };\n}",
    ].join('\n'),
  ],
  ['lib/planted/open.ts', 'export async function readOpen() {\n  return { success: true };\n}'],
  [
    'lib/planted/lookalike.ts',
    "'use server';\nfunction canDoOfficeWork(role) { return true; }\nexport async function shareJob(role) {\n  if (!canDoOfficeWork(role)) return { success: false, error: 'not_authorized' };\n}",
  ],
]);
const ACTION_IMPORT = "import { archiveJob } from '@/lib/planted/actions';";

function planted(files: Record<string, string>): RepositoryText {
  return new Map([...PLANTED_LIB, ...Object.entries(files)]);
}

test('planted: only a refusal on every path by the imported predicate, as a guard clause, a failure helper or a returned choice, guards an action; an own-record rule, an early own-record success, a branch, a nested check and a same-named local function do not', () => {
  const { guarded } = analyzeRoleRules(planted({}), [OFFICE], exportedActions);
  expect(guarded.get('office-work')).toEqual([
    { module: 'lib/planted/actions.ts', exportName: 'archiveJob' },
    { module: 'lib/planted/actions.ts', exportName: 'closeJob' },
    { module: 'lib/planted/actions.ts', exportName: 'tagJob' },
    { module: 'lib/planted/actions.ts', exportName: 'keepJob' },
  ]);
});

test('planted: a view that offers a guarded action without the predicate, imported or loaded lazily, is a breach; the predicate, a prop or a page leaving when the guarded read refuses pair it', () => {
  const unpaired = planted({
    'components/planted/archive-button.tsx': `${ACTION_IMPORT}\nexport function Archive() {}`,
    'components/planted/archive-dialog.tsx': `${ACTION_IMPORT}\nexport function ArchiveDialog() {}`,
    'app/(app)/planted/page.tsx':
      "import { requireOffice } from '@/lib/planted/guard';\nimport { readOpen } from '@/lib/planted/open';\nimport { ArchiveDialog } from '@/components/planted/archive-dialog';\nconst result = await readOpen();\nif (result.error === 'not_authorized') redirect('/dashboard');",
    'components/planted/archive-sheet.tsx': `${ACTION_IMPORT}\nexport function ArchiveSheet() {}`,
    'app/(app)/planted-negated/page.tsx':
      "import { requireOffice } from '@/lib/planted/guard';\nimport { ArchiveSheet } from '@/components/planted/archive-sheet';\nconst result = await requireOffice();\nif ('error' in result && result.error !== 'not_authorized') redirect('/dashboard');",
    'components/planted/archive-panel.tsx': `${ACTION_IMPORT}\nexport function ArchivePanel() {}`,
    'app/(app)/planted-flagged/page.tsx':
      "import { requireOffice } from '@/lib/planted/guard';\nimport { ArchivePanel } from '@/components/planted/archive-panel';\nconst result = await requireOffice();\nif ('error' in result && result.error === 'not_authorized' && redirectOnRefusal) redirect('/dashboard');",
    'components/planted/archive-drawer.tsx': `${ACTION_IMPORT}\nexport function ArchiveDrawer() {}`,
    'app/(app)/planted-both/page.tsx':
      "import { requireOffice } from '@/lib/planted/guard';\nimport { readOpen } from '@/lib/planted/open';\nimport { ArchiveDrawer } from '@/components/planted/archive-drawer';\nconst office = await requireOffice();\nconst other = await readOpen();\nif (office.error === 'not_authorized' && other.error === 'not_authorized') redirect('/dashboard');",
    'components/planted/close-button.tsx':
      "export async function close() {\n  const { closeJob } = await import('@/lib/planted/actions');\n}",
  });
  expect(
    breachesByView(
      findUnpairedRoleViews(unpaired, [OFFICE], analyzeRoleRules(unpaired, [OFFICE], exportedActions)),
    ),
  ).toEqual({
    'components/planted/archive-button.tsx': ['office-work:archiveJob'],
    'components/planted/archive-dialog.tsx': ['office-work:archiveJob'],
    'components/planted/archive-drawer.tsx': ['office-work:archiveJob'],
    'components/planted/archive-panel.tsx': ['office-work:archiveJob'],
    'components/planted/archive-sheet.tsx': ['office-work:archiveJob'],
    'components/planted/close-button.tsx': [
      'office-work:archiveJob',
      'office-work:closeJob',
      'office-work:keepJob',
      'office-work:tagJob',
    ],
  });

  const paired = planted({
    'components/planted/archive-button.tsx': `${ACTION_IMPORT}\nimport { canDoOfficeWork } from '@/lib/org/can-do-office-work';`,
    'components/planted/archive-menu.tsx': `${ACTION_IMPORT}\ntype Props = { isAdminOrManager: boolean };`,
    'components/planted/archive-dialog.tsx': `${ACTION_IMPORT}\nexport function ArchiveDialog() {}`,
    'app/(app)/planted/page.tsx':
      "import { requireOffice } from '@/lib/planted/guard';\nimport { readOpen } from '@/lib/planted/open';\nimport { ArchiveDialog } from '@/components/planted/archive-dialog';\nconst [open, result] = await Promise.all([readOpen(), requireOffice()]);\nif (!result.success && 'error' in result && result.error === 'not_authorized') redirect('/dashboard');",
  });
  expect(
    findUnpairedRoleViews(paired, [OFFICE], analyzeRoleRules(paired, [OFFICE], exportedActions)),
  ).toEqual([]);
});

test('planted: a literal role refusal in any quotes, an impure predicate and a context field computed without it are problems', () => {
  const repositoryText = planted({
    'lib/planted/raw.ts':
      "export function f(role) {\n  if (role !== 'admin') return { success: false, error: 'not_authorized' };\n}",
    'lib/planted/raw-template.ts':
      "export function g(role) {\n  if (role !== `admin`) return { success: false, error: 'not_authorized' };\n}",
    'lib/planted/raw-double.ts':
      'export function h(role) {\n  if (role === "employee") return { success: false, error: "not_authorized" };\n}',
    'lib/org/can-do-office-work.ts':
      "import { readRole } from '@/lib/roles';\nexport function canDoOfficeWork(role) { return readRole(role); }",
    'lib/org/action-context.ts': "const c = { isManagerOrAbove: role !== 'employee' };",
  });
  expect(findRawRoleRefusals(repositoryText)).toEqual([
    'lib/planted/raw-double.ts:2',
    'lib/planted/raw-template.ts:2',
    'lib/planted/raw.ts:2',
  ]);
  expect(
    findRolePrecheckTableProblems(
      repositoryText,
      [OFFICE],
      analyzeRoleRules(repositoryText, [OFFICE], exportedActions),
    ),
  ).toEqual([
    'lib/org/can-do-office-work.ts: a predicate imports types only, so it stays pure',
    'office-work: lib/org/action-context.ts does not compute isManagerOrAbove with canDoOfficeWork',
  ]);
});
