// Rule test: each converted screen has a layout, every layout keeps its pattern's order rules, a nested part
// brings only what its host lacks, and a part shown only while rows are selected has a capture that selects.
import { expect, test } from 'bun:test';
import { KI_LAYOUTS, KI_PANEL_LAYOUT } from '../drift/ki-layouts';
import { LAYOUTS, layoutProblems, needsSelectedCapture, type Layout } from '../drift/layouts';
import { CONVERTED_SCREENS, SCREEN_TABLE } from '../drift/screen-table';

const BULK_BAR = {
  pattern: 'bulk-bar',
  floats: true,
  when: 'selected',
  rows: [['count', 'actions', 'clear']],
} as const;

/** A list page as #998 builds it: the primary in the header on the desktop, last on the phone. */
const LIST = {
  pattern: 'list-page',
  375: { rows: ['header', 'tools', 'tabs', 'results', 'primary'], nested: { results: BULK_BAR } },
  1280: {
    rows: ['header', ['tabs', 'tools'], 'results'],
    inside: { header: ['primary'] },
    nested: { results: BULK_BAR },
  },
} as const satisfies Layout;

const DIALOG = {
  pattern: 'dialog',
  scope: 'layer',
  375: {
    rows: ['header', 'body'],
    nested: { body: { pattern: 'form', rows: ['fields', 'actions'], docked: ['actions'] } },
  },
  1280: {
    rows: ['header', 'body'],
    nested: { body: { pattern: 'form', rows: ['fields', 'actions'], docked: ['actions'] } },
  },
} as const satisfies Layout;

/** The screens whose layout shows a part only while rows are selected, without a capture that selects. */
function uncapturedSelections(
  layouts: Readonly<Partial<Record<string, Layout>>>,
  table: Readonly<Record<string, { selected?: true }>>,
): string[] {
  const entries = Object.entries(layouts);
  return entries.flatMap(([id, layout]) =>
    layout &&
    needsSelectedCapture(layout) &&
    !entries.some(([other, same]) => same === layout && table[other]?.selected)
      ? [id]
      : [],
  );
}

test('each converted screen has a layout of its own pattern, and only table screens have one', () => {
  expect(CONVERTED_SCREENS.filter((id) => !LAYOUTS[id])).toEqual([]);
  expect(Object.keys(LAYOUTS).filter((id) => !SCREEN_TABLE[id])).toEqual([]);
  const strays = Object.entries(LAYOUTS).filter(
    ([id, layout]) =>
      layout && (layout.scope ?? 'main') === 'main' && layout.pattern !== SCREEN_TABLE[id]?.pattern,
  );
  expect(strays.map(([id]) => id)).toEqual([]);
});

test('every layout keeps its pattern’s order rules', () => {
  const broken = Object.entries(LAYOUTS).flatMap(([id, layout]) =>
    layout ? layoutProblems(layout).map((problem) => `${id}: ${problem}`) : [],
  );
  expect(broken).toEqual([]);
});

test('a part shown only while rows are selected has a capture that selects them', () => {
  expect(uncapturedSelections(LAYOUTS, SCREEN_TABLE)).toEqual([]);
  expect(uncapturedSelections({ 'admin-auftraege': LIST }, { 'admin-auftraege': {} })).toEqual([
    'admin-auftraege',
  ]);
  expect(uncapturedSelections({ a: LIST, b: LIST }, { a: {}, b: { selected: true } })).toEqual([]);
});

test('the order rules accept #998’s list page and a dialog whose form brings the actions', () => {
  expect(layoutProblems(LIST)).toEqual([]);
  expect(layoutProblems(DIALOG)).toEqual([]);
});

test('the order rules refuse a list page with its primary out of place', () => {
  const desktopRow: Layout = { ...LIST, 1280: { rows: ['header', 'results', 'primary'] } };
  const phoneFirst: Layout = { ...LIST, 375: { rows: ['header', 'primary', 'results'] } };
  expect(layoutProblems(desktopRow)).toContain(
    '1280 px: primary sits in the header, not in a row of its own',
  );
  expect(layoutProblems(phoneFirst)).toContain('375 px: primary is the last row');
});

test('a nested form shows no header, and a dialog whose form brings the actions shows none of its own', () => {
  const formWithHeader: Layout = {
    ...DIALOG,
    1280: {
      rows: ['header', 'body'],
      nested: { body: { pattern: 'form', rows: ['header', 'fields', 'actions'] } },
    },
  };
  const twoActions: Layout = { ...DIALOG, 1280: { ...DIALOG[1280], rows: ['header', 'body', 'actions'] } };
  expect(layoutProblems(formWithHeader)).toContain(
    '1280 px: the form nested in body shows no header of its own',
  );
  expect(layoutProblems(twoActions)).toContain(
    '1280 px: the dialog shows no actions of its own: the form nested in body brings them',
  );
});

test('a part nests only in a region the layout shows', () => {
  const nowhere: Layout = { ...LIST, 1280: { ...LIST[1280], rows: ['header', 'tools'] } };
  expect(layoutProblems(nowhere)).toContain(
    '1280 px: bulk-bar is nested in results, which the layout does not show',
  );
});

test('the job capture checks the same open KI panel as its component contract', () => {
  expect(LAYOUTS['admin-ki-auftrag']).toBe(KI_PANEL_LAYOUT);
  expect(KI_PANEL_LAYOUT.scope).toBe('layer');
});

test('on the phone the recent chats stand in the conversation, never in an aside, and the composer docks', () => {
  const start: Layout = KI_LAYOUTS['admin-ki-start'];
  const outerAside: Layout = {
    ...start,
    375: { ...start[375], rows: ['chats', 'conversation'], inside: { conversation: ['header', 'composer'] } },
  };
  const belowComposer: Layout = {
    ...start,
    375: { ...start[375], inside: { conversation: ['header', 'composer', 'chats'] } },
  };
  const undocked: Layout = { ...start, 375: { ...start[375], docked: [] } };
  expect(layoutProblems(start)).toEqual([]);
  expect(layoutProblems(outerAside)).toContain(
    '375 px: chats stands only in conversation, between header and composer',
  );
  expect(layoutProblems(belowComposer)).toContain(
    '375 px: chats stands only in conversation, between header and composer',
  );
  expect(layoutProblems(undocked)).toContain('375 px: composer is docked');
});
