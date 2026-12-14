import { expect, test } from 'bun:test';
import ts from 'typescript';
import baseline from './create-placement-baseline.json';
import { listProductSources, parseProductSource } from './product-sources';
import { moduleImports, parsedSources, sourceOf } from './server-action-feedback-scan';

// check:changed scans {app,components,hooks,lib,packages}/**/*.{ts,tsx}
//
// Tier 2 for "a create lands in place" (realtime-and-caching.md, "Feedback
// and stability"). Tier 1 is the type: `useOptimisticList` takes a required
// `placement`, and a list declared `no-inserts` offers no `insert`. This test
// holds the rest:
//   1. An insert placement is a named constant, so its position test can
//      import the very value the list uses.
//   2. Every insert placement has a case in lib/ui/create-placement.test.tsx,
//      which shows the shell row at the confirmed row's index and no row
//      moving on confirm.
//   3. A module that renders a shell row (`PendingRow`, `data-pending-row`)
//      draws it from a list with a declared placement: SHELL_ROW_LISTS names
//      that placement. A list that keeps its own pending drafts beside the
//      server rows has none.
// create-placement-baseline.json holds the breaches of today, one entry each,
// with the reason; it only shrinks (lib/testing/publication/shrink-only-lists.ts),
// and an entry that matches no breach fails, so the screen waves empty it.

const POSITION_TESTS = 'lib/ui/create-placement.test.tsx';
const POSITION_ASSERTION = 'expectLandsInPlace';

/** Shell-row renderer -> the placement of the list it draws the shell rows from. */
const SHELL_ROW_LISTS: Readonly<Record<string, string>> = {
  'components/kunden/clients-table.tsx': 'components/kunden/list-placements.ts::CLIENT_PLACEMENT',
  'components/mitarbeiter/invitations-table.tsx':
    'components/mitarbeiter/list-placements.ts::INVITE_PLACEMENT',
  'components/auftraege/list/unified-auftraege-desktop-rows.tsx':
    'components/auftraege/list/use-auftraege-optimistic-list.ts::JOB_PLACEMENT',
};

const BASELINE: Readonly<Record<string, { reason: string }>> = baseline;

type Placements = {
  /** `file::name` of each insert placement a list declares. */
  insert: Set<string>;
  /** `file:line` of each insert placement written inline. */
  inline: string[];
};

function lineOf(source: ts.SourceFile, node: ts.Node): number {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
}

function propertyNamed(literal: ts.ObjectLiteralExpression, name: string): ts.Expression | undefined {
  for (const property of literal.properties) {
    if (ts.isPropertyAssignment(property) && property.name.getText() === name) return property.initializer;
    if (ts.isShorthandPropertyAssignment(property) && property.name.text === name) return property.name;
  }
  return undefined;
}

/** `file::name` of the constant an identifier names: declared in the file, or imported. */
function constantKey(file: string, name: string): string {
  const imported = moduleImports(file, true).find((entry) => entry.local === name);
  return imported ? `${imported.module}::${imported.imported}` : `${file}::${name}`;
}

function isNoInserts(literal: ts.ObjectLiteralExpression): boolean {
  const strategy = propertyNamed(literal, 'strategy');
  return strategy !== undefined && ts.isStringLiteral(strategy) && strategy.text === 'no-inserts';
}

/** The placements the `useOptimisticList` calls of these files declare. */
function declaredPlacements(files: readonly string[]): Placements {
  const placements: Placements = { insert: new Set(), inline: [] };
  for (const file of files) {
    const source = sourceOf(file);
    if (!source.text.includes('useOptimisticList(')) continue;
    ts.forEachChild(source, function visit(node) {
      ts.forEachChild(node, visit);
      if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
      if (node.expression.text !== 'useOptimisticList') return;
      const options = node.arguments[0];
      const placement =
        options && ts.isObjectLiteralExpression(options) && propertyNamed(options, 'placement');
      // A missing placement fails to type-check (Tier 1).
      if (!placement) return;
      if (ts.isIdentifier(placement)) placements.insert.add(constantKey(file, placement.text));
      else if (!ts.isObjectLiteralExpression(placement) || !isNoInserts(placement))
        placements.inline.push(`${file}:${lineOf(source, placement)}`);
    });
  }
  return placements;
}

/** `file::name` of every placement a position test asserts. */
function testedPlacements(file: string): Set<string> {
  const tested = new Set<string>();
  ts.forEachChild(sourceOf(file), function visit(node) {
    ts.forEachChild(node, visit);
    if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return;
    if (node.expression.text !== POSITION_ASSERTION) return;
    const placement = node.arguments[0];
    if (placement && ts.isIdentifier(placement)) tested.add(constantKey(file, placement.text));
  });
  return tested;
}

/** Modules that render a shell row: a `PendingRow` element or a `data-pending-row` attribute. */
function shellRowRenderers(files: readonly string[]): string[] {
  const renderers: string[] = [];
  for (const file of files) {
    if (!file.endsWith('.tsx') || file === 'components/ui/pending-row.tsx') continue;
    const source = sourceOf(file);
    if (!source.text.includes('PendingRow') && !source.text.includes('data-pending-row')) continue;
    let renders = false;
    ts.forEachChild(source, function visit(node) {
      if (renders) return;
      if (
        (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
        node.tagName.getText(source) === 'PendingRow'
      )
        renders = true;
      else if (ts.isJsxAttribute(node) && node.name.getText(source) === 'data-pending-row') renders = true;
      else ts.forEachChild(node, visit);
    });
    if (renders) renderers.push(file);
  }
  return renderers;
}

type Breaches = {
  untested: string[];
  inline: string[];
  unplacedShells: string[];
  unknownShellLists: string[];
};

function breaches(files: readonly string[], positionTests: string): Breaches {
  const placements = declaredPlacements(files);
  const tested = testedPlacements(positionTests);
  const renderers = shellRowRenderers(files);
  return {
    untested: [...placements.insert].filter((key) => !tested.has(key)).sort(),
    inline: placements.inline,
    unplacedShells: renderers.filter((file) => !(file in SHELL_ROW_LISTS)),
    unknownShellLists: Object.entries(SHELL_ROW_LISTS)
      .filter(([file, key]) => !renderers.includes(file) || !placements.insert.has(key))
      .map(([file]) => file),
  };
}

const current = breaches(listProductSources(), POSITION_TESTS);

test('an insert placement is a named constant that its position test can import', () => {
  expect(current.inline).toEqual([]);
});

test('every insert placement has a position test, or a baseline entry', () => {
  const unlisted = current.untested.filter((key) => !(key in BASELINE));
  expect(
    unlisted,
    `Add an ${POSITION_ASSERTION} case to ${POSITION_TESTS} for the create flows of each placement.`,
  ).toEqual([]);
});

test('a shell row comes from a list with a declared placement, or has a baseline entry', () => {
  const unlisted = current.unplacedShells.filter((file) => !(file in BASELINE));
  expect(
    unlisted,
    'Show the pending row through useOptimisticList with a placement, and name it in SHELL_ROW_LISTS.',
  ).toEqual([]);
  expect(current.unknownShellLists, 'SHELL_ROW_LISTS names a renderer or placement that is gone').toEqual([]);
});

test('every baseline entry is a breach of today, so the list only describes the code', () => {
  const breaching = new Set([...current.untested, ...current.unplacedShells]);
  expect(Object.keys(BASELINE).filter((key) => !breaching.has(key))).toEqual([]);
});

test('the scan finds a planted list without a position test and a planted hand-rolled shell row', () => {
  const planted = 'components/probe/planted-list.tsx';
  parsedSources.set(
    planted,
    parseProductSource(
      planted,
      `
      import { PendingRow } from '@/components/ui/pending-row';
      import { useOptimisticList } from '@/hooks/use-optimistic-list';
      const ROW_PLACEMENT = { strategy: 'creation-order', newest: 'last' } as const;
      export function Planted({ rows, drafts }) {
        const list = useOptimisticList({ items: rows, getId: (row) => row.id, placement: ROW_PLACEMENT });
        const inline = useOptimisticList({ items: rows, getId: (row) => row.id, placement: { strategy: 'surface-sort' } });
        const none = useOptimisticList({ items: rows, getId: (row) => row.id, placement: { strategy: 'no-inserts' } });
        return drafts.map((draft) => <PendingRow key={draft.id} columns={[]} />);
      }
      `,
    ),
  );
  try {
    expect(breaches([planted], POSITION_TESTS)).toEqual({
      untested: [`${planted}::ROW_PLACEMENT`],
      inline: [`${planted}:7`],
      unplacedShells: [planted],
      unknownShellLists: Object.keys(SHELL_ROW_LISTS),
    });
  } finally {
    parsedSources.delete(planted);
  }
});
