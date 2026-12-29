// Rule test: each converted screen has a layout, every layout keeps its pattern's order rules, a nested part
// brings only what its host lacks, a part shown only while rows are selected has a capture that selects, and
// every registry part a layout names exists in the registry.
// check:changed scans components/{ui,shared}/**/*.tsx
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Glob } from 'bun';
import { fieldRecordLayout } from '../drift/field-record-layout';
import { KI_LAYOUTS, KI_PANEL_LAYOUT } from '../drift/ki-layouts';
import {
  LAYOUTS,
  layoutProblems,
  namedComponents,
  needsSelectedCapture,
  readLayout,
  type Layout,
  type Nested,
} from '../drift/layouts';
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

test('a page file’s layout is held to the same types as a layout in code', () => {
  const bulkBarInForm = { pattern: 'form', rows: ['fields'], nested: { fields: BULK_BAR } } as const;
  const twoLevels: Layout = { ...DIALOG, 375: { rows: ['header', 'body'], nested: { body: bulkBarInForm } } };
  for (const layout of [LIST, DIALOG, twoLevels, ...Object.values(LAYOUTS)]) {
    const text = JSON.stringify(layout);
    expect(JSON.stringify(readLayout(JSON.parse(text)))).toHaveLength(text.length);
  }
  const page = { rows: ['header', 'fields', 'actions'] };
  const form = (narrow: object): object => ({ pattern: 'form', 375: { ...page, ...narrow }, 1280: page });
  expect(() => readLayout(form({}))).not.toThrow();
  for (const fault of [
    { rows: ['results'] },
    { docked: ['composer'] },
    { inside: { main: ['fields'] } },
    { row: [] },
  ])
    expect(() => readLayout(form(fault)), JSON.stringify(fault)).toThrow();
  const nested = {
    fields: { pattern: 'form', rows: ['fields', 'actions'], detailBeside: ['fields', 'actions'] },
  };
  expect(() => readLayout(form({ nested }))).toThrow();
  expect(() => readLayout({ pattern: 'form', 375: page })).toThrow();
});

test('every layout keeps its pattern’s order rules', () => {
  const broken = Object.entries(LAYOUTS).flatMap(([id, layout]) =>
    layout ? layoutProblems(layout, id).map((problem) => `${id}: ${problem}`) : [],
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

type WideList = NonNullable<Extract<Layout, { pattern: 'list-page' }>[1920]>;
/** The list page with its preview beside the tabs and the results on a wide screen. */
const wideList = (wide: Partial<WideList>): Layout => ({
  ...LIST,
  1920: { ...LIST[1280], detailBeside: ['tabs', 'results'], ...wide },
});

test('a preview stands beside consecutive rows and may name its parts', () => {
  expect(layoutProblems(wideList({}))).toEqual([]);
  expect(layoutProblems(wideList({ components: { detail: ['section'] } }))).toEqual([]);
});

test('a preview beside rows is a region of the part and stands nowhere else', () => {
  const page = { rows: ['header', 'fields', 'actions'] } as const;
  const wide = { ...page, detailBeside: ['fields', 'actions'] } as const;
  expect(layoutProblems({ pattern: 'form', 375: page, 1280: page, 1920: wide })).toEqual([
    '1920 px: detail is no region of form',
  ]);
  expect(layoutProblems(wideList({ rows: ['header', 'tabs', 'results', 'detail'] }))).toEqual([
    '1920 px: detail is named twice',
  ]);
  expect(layoutProblems(wideList({ inside: { header: ['primary'], results: ['detail'] } }))).toEqual([
    '1920 px: detail is named twice',
  ]);
});

test('a preview stands beside two or more rows that follow each other', () => {
  expect(layoutProblems(wideList({ detailBeside: ['tabs', 'figures'] }))).toEqual([
    '1920 px: detail stands beside figures, which is in no row',
  ]);
  expect(layoutProblems(wideList({ detailBeside: ['results'] }))).toEqual([
    '1920 px: detail stands beside fewer than two rows',
  ]);
  const gap = '1920 px: the rows beside detail do not follow each other';
  expect(layoutProblems(wideList({ detailBeside: ['header', 'results'] }))).toEqual([gap]);
  expect(layoutProblems(wideList({ detailBeside: ['tabs', 'tools'] }))).toEqual([gap]);
  expect(layoutProblems(wideList({ detailBeside: ['results', 'tabs'] }))).toEqual([gap]);
});

test('a nested part shows no preview beside its rows', () => {
  const form = { pattern: 'form', rows: ['fields', 'actions'] } as const satisfies Nested;
  // @ts-expect-error Tier 1 probe: the rules for a preview never read a nested part.
  const withPreview: Nested = { ...form, detailBeside: ['fields', 'actions'] };
  void withPreview;
  expect(layoutProblems(wideList({ nested: { results: form } }))).toEqual([]);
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

/** The parts the registry marks: each `data-slot` its components in components/ui and components/shared set, as an
 * attribute or in props that several elements share. */
function registrySlots(): Set<string> {
  const root = resolve(import.meta.dir, '../../..');
  const files = [...new Glob('components/{ui,shared}/**/*.tsx').scanSync(root)];
  return new Set(
    files.flatMap((file) =>
      [
        ...readFileSync(resolve(root, file), 'utf8').matchAll(
          /data-slot(?:=|':\s*)["']([a-z][a-z0-9-]*)["']/g,
        ),
      ].map(([, slot]) => slot ?? ''),
    ),
  );
}

test('every part a layout names for a region is a registry part', () => {
  const slots = registrySlots();
  // One is an attribute, one stands in shared props.
  expect(slots.has('section-error')).toBe(true);
  expect(slots.has('separator')).toBe(true);
  const strays = Object.entries(LAYOUTS).flatMap(([id, layout]) =>
    layout ? namedComponents(layout).flatMap((slot) => (slots.has(slot) ? [] : [`${id}: ${slot}`])) : [],
  );
  expect(strays).toEqual([]);
});

test('the nesting, order and capture rules read a part nested in a nested part', () => {
  const body = (form: Omit<Extract<Nested, { pattern: 'form' }>, 'pattern'>): Layout => ({
    ...DIALOG,
    1280: { rows: ['header', 'body'], nested: { body: { pattern: 'form', ...form } } },
  });
  const barInFields = body({ rows: ['fields', 'actions'], nested: { fields: BULK_BAR } });
  expect(layoutProblems(barInFields)).toEqual([]);
  expect(needsSelectedCapture(barInFields)).toBe(true);
  expect(needsSelectedCapture(DIALOG)).toBe(false);
  expect(layoutProblems(body({ rows: ['fields'], nested: { actions: BULK_BAR } }))).toEqual([
    '1280 px: bulk-bar is nested in actions, which the layout does not show',
  ]);
  const formInFields = { pattern: 'form', rows: ['actions', 'fields'] } as const;
  expect(layoutProblems(body({ rows: ['fields', 'actions'], nested: { fields: formInFields } }))).toEqual([
    '1280 px: header, fields, feedback and actions stand in this order',
    '1280 px: actions is the last row',
  ]);
});

test('parts are named only for a region a nested part shows, each once, at any depth', () => {
  const deep: Layout = {
    ...DIALOG,
    1280: {
      ...DIALOG[1280],
      nested: {
        body: {
          pattern: 'form',
          rows: ['fields', 'actions'],
          docked: ['actions'],
          nested: { fields: { ...BULK_BAR, components: { count: ['marker', 'marker'] } } },
        },
      },
    },
  };
  expect(layoutProblems(deep)).toContain('1280 px: marker is named twice for count');
});

test('parts are named only for a region the layout shows, each once', () => {
  const misplaced: Layout = {
    ...LIST,
    1280: { ...LIST[1280], components: { figures: ['marker'], results: ['list-row', 'list-row'] } },
  };
  expect(layoutProblems(misplaced)).toEqual([
    '1280 px: parts are named for figures, which the layout does not show',
    '1280 px: list-row is named twice for results',
  ]);
});

const field = fieldRecordLayout('ready');

test('only the two Einsatz records use the field order, including layouts read from a page file', () => {
  const page = readLayout(field);
  for (const screen of ['employee-auftrag', 'employee-projektauftrag']) {
    expect(layoutProblems(page, screen)).toEqual([]);
    expect(layoutProblems({ ...field, scope: 'layer' }, screen)).toContain(
      '375 px: the field record belongs in main',
    );
    expect(layoutProblems({ ...field, 1280: { rows: ['header', ['facts', 'main']] } }, screen)).toContain(
      '1280 px: the field record rows must be ["header",["main","facts"]]',
    );
  }
  for (const screen of ['admin-auftrag', 'buero-anfrage', 'admin-projekt'])
    expect(layoutProblems(page, screen)).toContain('1280 px: facts stands left of main in one row');
});

test('the field layout requires every region, including the second work column at 1920 px', () => {
  const { pattern, 375: phone, 1280: desktop } = field;
  expect(layoutProblems({ pattern, 375: phone, 1280: desktop }, 'employee-auftrag')).toEqual([
    '1920 px: the field record needs both work columns at 1920 px',
  ]);
  for (const width of [375, 1280, 1920] as const) {
    const plan = field[width];
    for (const region of plan.rows.flat()) {
      const rows = plan.rows
        .map((row) => (typeof row === 'string' ? row : row.filter((name) => name !== region)))
        .filter((row) => row !== region);
      expect(layoutProblems({ ...field, [width]: { ...plan, rows } }, 'employee-auftrag')).toContain(
        `${width} px: the field record rows must be ${JSON.stringify(plan.rows)}`,
      );
    }
  }
});

test('quick links precede work on the phone and only the next action docks', () => {
  const problems = (changes: Partial<(typeof field)[375]>) =>
    layoutProblems({ ...field, 375: { ...field[375], ...changes } }, 'employee-auftrag');
  expect(problems({ rows: ['header', 'main', 'quick', 'next'] })).toContain(
    '375 px: the field record rows must be ["header","quick","main","next"]',
  );
  expect(problems({ docked: [] })).toContain('375 px: only next docks on the phone');
  expect(problems({ docked: ['quick', 'next'] })).toContain('375 px: only next docks on the phone');
  expect(problems({ inside: { main: ['next'] } })).toContain('375 px: next is named twice');
  expect(problems({ components: { quick: ['button'] } })).toContain('375 px: next needs a button');
});

test('only wide field records split work under one strip, never into three peers', () => {
  const { fieldTracks, ...wide } = field[1920];
  for (const screen of ['employee-auftrag', 'employee-projektauftrag']) {
    expect(layoutProblems({ ...field, 1920: wide }, screen)).toContain(
      '1920 px: only at 1920 px, main spans steps on the left and side on the right',
    );
    expect(
      layoutProblems({ ...field, 1920: { ...wide, rows: ['header', ['main', 'side', 'facts']] } }, screen),
    ).toContain('1920 px: the field record rows must be ["header",["main","facts"]]');
  }
  expect(() =>
    readLayout({ ...field, 1920: { ...wide, fieldTracks: { left: 'side', right: 'steps' } } }),
  ).toThrow();
  expect(() => readLayout({ ...field, 1280: { ...field[1280], fieldTracks } })).toThrow();
  expect(layoutProblems(field, 'admin-auftrag')).toContain(
    '1920 px: only a field record splits work below main',
  );
});

test('desktop field actions stay in the header and links in facts, with both work tracks before facts', () => {
  const problems = (changes: Partial<(typeof field)[1920]>) =>
    layoutProblems({ ...field, 1920: { ...field[1920], ...changes } }, 'employee-projektauftrag');
  expect(problems({ rows: ['header', ['facts', 'main']] })).toContain(
    '1920 px: the field record rows must be ["header",["main","facts"]]',
  );
  for (const inside of [
    { header: ['next'] },
    { facts: ['quick'] },
    { main: ['next'], facts: ['quick'] },
    { header: ['quick'], facts: ['next'] },
  ] as const)
    expect(problems({ inside })).toContain('1920 px: next belongs in header and quick in facts');
  expect(problems({ components: { quick: ['button'], next: ['button'], side: ['button'] } })).toContain(
    '1920 px: main needs its tab strip',
  );
  expect(problems({ components: field[1280].components ?? {} })).toContain('1920 px: side needs a button');
  expect(problems({ docked: ['next'] })).toContain('1920 px: no field region docks on desktop');
  expect(problems({ components: { next: ['button'] } })).toContain('1920 px: quick needs a button');
  expect(layoutProblems(fieldRecordLayout('no-step'), 'employee-auftrag')).toContain(
    '1280 px: next needs a button',
  );
});

test('the record opens with work on phones and keeps next first in the middle on wide screens', () => {
  const inside = { main: ['next'] } as const;
  const record = {
    pattern: 'record-page',
    375: { rows: ['header', 'quick', 'main', 'facts'], inside },
    1280: { rows: ['header', ['facts', 'main']], inside },
    1920: { rows: ['header', ['facts', 'main', 'side']], inside },
  } as const satisfies Layout;
  expect(layoutProblems(record)).toEqual([]);
  expect(
    layoutProblems({ ...record, 375: { rows: ['header', 'quick', 'facts', 'main'], inside } }),
  ).toContain('375 px: main stands in a row above facts');
  expect(
    layoutProblems({ ...record, 1920: { rows: ['header', ['facts', 'main', 'side'], 'next'] } }),
  ).toContain('1920 px: next opens main');
  // An invoice that went out has no next step.
  expect(layoutProblems({ ...record, 1280: { rows: ['header', ['facts', 'main']] } })).toEqual([]);
  expect(layoutProblems({ ...record, 1280: record[1920] })).toContain('1280 px: side is not shown');
});
test('only comparisons place the original between checks and lines, with the form after it on phones', () => {
  const record = {
    pattern: 'record-page',
    375: { rows: ['header', 'main', 'facts', 'original', 'side', 'history'], inside: { main: ['next'] } },
    1280: { rows: ['header', ['facts', 'main'], 'original', 'side', 'history'] },
    1920: { rows: ['header', ['facts', 'main', 'side'], 'original', 'history'] },
  } as const;
  expect(layoutProblems(readLayout(record))).toEqual([]);
  const form = { pattern: 'form', rows: ['fields', 'actions'] } as const;
  const nested = { facts: form };
  const misplaced = { ...record, 375: { ...record[375], nested } };
  expect(layoutProblems(misplaced)).toContainEqual(expect.stringContaining('375 px: keep the original'));
  expect(
    layoutProblems({
      ...record,
      375: { rows: ['header', 'main', 'original', 'facts', 'side', 'history'], nested },
    }),
  ).toEqual([]);
  expect(
    layoutProblems({ ...record, 1280: { rows: ['header', ['facts', 'main'], 'side', 'original'] } }),
  ).toContainEqual(expect.stringContaining('1280 px: keep the original'));
});
