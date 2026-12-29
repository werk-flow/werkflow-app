// The picked layout of each converted screen (#848, "No drift", rule 5): which regions of its page part it
// shows at each width, in which rows, nested where, docked where, and which registry parts each region
// draws. lib/testing/drift/layout-measure.ts compares a rendered screen with its entry;
// lib/testing/spec-support/drift-layouts.test.ts holds each entry to its pattern's order rules and to the
// registry. The lead approves every change to an entry.

import { comparisonProblem } from './comparison-layout';
import { z } from '../../zod';
import { CONVERTED_PAGES } from './converted';
import { DIALOG_LAYOUTS } from './dialog-layouts';
import { fieldRecordLayout, fieldRecordProblems } from './field-record-layout';
import { SCREEN_TABLE } from './screen-table';
import { PEOPLE_LAYOUTS } from './people-layouts';
import { KI_LAYOUTS } from './ki-layouts';
import { SUPPORT_LAYOUTS } from './support-layouts';

/** The regions each part marks (`data-pattern-region`), named by #998 in the werkflow-design skill. */
const PATTERN_REGIONS = {
  'list-page': [
    'header',
    'figures',
    'tabs',
    'tools',
    'filters',
    'results',
    'detail',
    'pagination',
    'primary',
  ],
  'record-page': ['header', 'quick', 'next', 'facts', 'main', 'side', 'original', 'history'],
  form: ['header', 'fields', 'feedback', 'actions'],
  'chat-page': ['header', 'chats', 'conversation', 'composer'],
  'chat-panel': ['header', 'conversation', 'composer'],
  dialog: ['header', 'body', 'actions'],
  'bulk-bar': ['count', 'actions', 'clear'],
} as const;

/** A part that lays out a screen or a layer. `section` and `page-tabs` sit inside any region and have no spec. */
type LayoutPattern = keyof typeof PATTERN_REGIONS;
type RegionOf<P extends LayoutPattern> = (typeof PATTERN_REGIONS)[P][number];

/** The parts a spec may nest in a region of another part: nowhere else may one part hold another. */
type NestablePattern = Extract<LayoutPattern, 'form' | 'bulk-bar'>;

/** Top to bottom; a row is one region, or regions side by side, left to right. */
type Rows<R extends string> = readonly (R | readonly R[])[];

export type Arrangement<R extends string> = {
  /** The part's own top-level regions. */
  rows: Rows<R>;
  /** Regions nested in a region of the same part, in the same row form. */
  inside?: Partial<Record<R, Rows<R>>>;
  /**
   * The rows a list's preview (`detail`) stands right of: one region of each, top to bottom. The preview
   * stands in no row itself. No other region can span rows, because the order rules read the rows.
   */
  detailBeside?: readonly R[];
  /** The wide field record's work tracks below main, with photos and proofs in side. */
  fieldTracks?: { left: 'steps'; right: 'side' };
  /** Regions whose bottom edge is the outermost root's bottom: a docked composer or a dialog's actions. */
  docked?: readonly R[];
  /** A part nested in that region. */
  nested?: Partial<Record<R, Nested>>;
  /**
   * The registry parts (`data-slot`) the picked design draws in a region: each renders there, visible, at
   * this width. A region the layout does not place names none.
   */
  components?: Partial<Record<R, readonly string[]>>;
};

type NestedOf<P extends NestablePattern> = Arrangement<RegionOf<P>> & {
  pattern: P;
  /** Only a list page has a preview. */
  detailBeside?: never;
  /** Floats over its region, so it takes no row in the region's stack, such as the bulk bar. */
  floats?: true;
  /** Shown only in this state: absent is fine, present must match. */
  when?: 'selected';
};
export type Nested = { [P in NestablePattern]: NestedOf<P> }[NestablePattern];

export type LayoutWidth = 375 | 1280 | 1920;

type LayoutOf<P extends LayoutPattern> = {
  pattern: P;
  /** Where the root stands: main, or the topmost open dialog (a layer outside main). */
  scope?: 'main' | 'layer';
  375: Arrangement<RegionOf<P>>;
  1280: Arrangement<RegionOf<P>>;
  /** Left out: as at 1280. */
  1920?: Arrangement<RegionOf<P>>;
};
export type Layout = { [P in LayoutPattern]: LayoutOf<P> }[LayoutPattern];

const billingStep = {
  main: {
    pattern: 'form',
    rows: ['fields', 'actions'],
    components: { fields: ['list-row', 'badge'], actions: ['button'] },
  },
} as const;

const listControls = {
  tabs: ['tabs-list', 'tabs-trigger'],
  tools: ['input', 'button'],
  primary: ['button'],
} as const;
const listDesktop = {
  rows: ['header', ['tabs', 'tools'], 'results'],
  inside: { header: ['primary'] },
  components: listControls,
} as const;

const invoiceControls = { tools: ['input', 'button'], primary: ['button'] } as const;
const invoiceDesktop = {
  rows: ['header', ['tools', 'filters'], 'results'],
  inside: { header: ['primary'] },
  components: { ...invoiceControls, filters: ['button'] },
} as const;
const releaseDesktop = {
  ...invoiceDesktop,
  rows: ['header', 'figures', ['tools', 'filters'], 'results'],
} as const;

const ownReports = {
  pattern: 'list-page',
  375: { rows: ['header', 'results'], components: { results: ['list-row', 'badge'] } },
  1280: { rows: ['header', 'results'], components: { results: ['badge'] } },
  1920: { rows: ['header', 'results'], components: { results: ['badge'] } },
} as const;

/** One entry per converted screen, by its screen-table id (lib/testing/drift/screen-table.ts). */
export const CODE_LAYOUTS: Readonly<Partial<Record<string, Layout>>> = {
  ...KI_LAYOUTS,
  ...DIALOG_LAYOUTS,
  ...SUPPORT_LAYOUTS,
  'admin-kunden': {
    pattern: 'list-page',
    375: {
      rows: ['header', 'tools', 'tabs', 'results', 'primary'],
      docked: ['primary'],
      components: { ...listControls, results: ['list-row', 'dropdown-menu-trigger'] },
    },
    1280: listDesktop,
    1920: listDesktop,
  },
  'admin-rechnungen': {
    pattern: 'list-page',
    375: {
      rows: ['header', 'figures', 'tools', 'results', 'primary'],
      docked: ['primary'],
      components: { ...invoiceControls, header: ['button'], results: ['list-row'] },
    },
    1280: releaseDesktop,
    1920: releaseDesktop,
  },
  // Only the admin releases invoices, so the office's list has no line about waiting ones.
  'buero-rechnungen': {
    pattern: 'list-page',
    375: {
      rows: ['header', 'tools', 'results', 'primary'],
      docked: ['primary'],
      components: { ...invoiceControls, header: ['button'], results: ['list-row'] },
    },
    1280: invoiceDesktop,
    1920: invoiceDesktop,
  },
  'buero-abrechnung-auftrag': {
    pattern: 'record-page',
    375: { rows: ['header', 'main', 'facts'], nested: billingStep },
    1280: { rows: ['header', ['facts', 'main']], nested: billingStep },
  },
  'admin-meldungen': ownReports,
  'employee-meldungen': ownReports,
  ...PEOPLE_LAYOUTS,
};

/** The entries above and those of the page files (./converted.ts), which no screen may share. */
export const LAYOUTS: Readonly<Partial<Record<string, Layout>>> = { ...CODE_LAYOUTS, ...pageLayouts() };

/** A layout as a page file holds it, held to the types above: each region is one of its part. */
function layoutSchema() {
  const arrangement = <const R extends readonly [string, ...string[]]>(regions: R) => {
    const region = z.enum(regions);
    const rows = z.array(z.union([region, z.array(region)]));
    return {
      rows,
      inside: z.partialRecord(region, rows).exactOptional(),
      docked: z.array(region).exactOptional(),
      components: z.partialRecord(region, z.array(z.string())).exactOptional(),
      nested: z
        .partialRecord(
          region,
          z.lazy((): z.ZodType<Nested> => nested),
        )
        .exactOptional(),
    };
  };
  const nestable = {
    floats: z.literal(true).exactOptional(),
    when: z.literal('selected').exactOptional(),
  };
  const nested = z.discriminatedUnion('pattern', [
    z.strictObject({ pattern: z.literal('form'), ...arrangement(PATTERN_REGIONS.form), ...nestable }),
    z.strictObject({
      pattern: z.literal('bulk-bar'),
      ...arrangement(PATTERN_REGIONS['bulk-bar']),
      ...nestable,
    }),
  ]);
  const layout = <const P extends LayoutPattern>(pattern: P, regions: (typeof PATTERN_REGIONS)[P]) => {
    const region = z.enum(regions);
    const width = z.strictObject({
      ...arrangement(regions),
      detailBeside: z.array(region).exactOptional(),
    });
    return z.strictObject({
      pattern: z.literal(pattern),
      scope: z.enum(['main', 'layer']).exactOptional(),
      375: width,
      1280: width,
      1920: (pattern === 'record-page'
        ? width.extend({
            fieldTracks: z
              .strictObject({ left: z.literal('steps'), right: z.literal('side') })
              .exactOptional(),
          })
        : width
      ).exactOptional(),
    });
  };
  return z.discriminatedUnion('pattern', [
    layout('list-page', PATTERN_REGIONS['list-page']),
    layout('record-page', PATTERN_REGIONS['record-page']),
    layout('form', PATTERN_REGIONS.form),
    layout('chat-page', PATTERN_REGIONS['chat-page']),
    layout('chat-panel', PATTERN_REGIONS['chat-panel']),
    layout('dialog', PATTERN_REGIONS.dialog),
  ]);
}

/** Reads a page file's layout; one that breaks the types above throws. */
export function readLayout(value: unknown): Layout {
  return layoutSchema().parse(value);
}

/** The layout of each page file (./converted.ts); the screens of one page share the object. */
function pageLayouts(): Record<string, Layout> {
  return Object.fromEntries(
    CONVERTED_PAGES.flatMap(({ screens, layout }) => {
      const read = readLayout(layout);
      return screens.map((screen) => [screen, read]);
    }),
  );
}

/** The arrangement a screen shows at a width. */
export function arrangementAt(layout: Layout, width: LayoutWidth): Arrangement<string> {
  return width === 1920 ? (layout[1920] ?? layout[1280]) : layout[width];
}

/** The widths a layout is held at. */
export function layoutWidths(layout: Layout): LayoutWidth[] {
  return layout[1920] ? [1920, 1280, 375] : [1280, 375];
}

function regionsOf(pattern: LayoutPattern): readonly string[] {
  return PATTERN_REGIONS[pattern];
}

const flat = <R extends string>(rows: Rows<R>): R[] =>
  rows.flatMap((row) => (typeof row === 'string' ? [row] : row));

/** The row a region stands in, or -1. */
const rowOf = <R extends string>(rows: Rows<R>, region: R): number =>
  rows.findIndex((row) => (typeof row === 'string' ? row === region : row.includes(region)));

/** Every region an arrangement names, in reading order, with the region that holds it (null at the top). */
function placedRegions(arrangement: Arrangement<string>): { region: string; parent: string | null }[] {
  const top = [
    ...flat(arrangement.rows),
    ...(arrangement.detailBeside ? ['detail'] : []),
    ...(arrangement.fieldTracks ? [arrangement.fieldTracks.right] : []),
  ].map((region) => ({
    region,
    parent: null,
  }));
  const nested = Object.entries(arrangement.inside ?? {}).flatMap(([parent, rows]) =>
    flat(rows ?? []).map((region) => ({ region, parent })),
  );
  return [...top, ...nested];
}

/** Every part nested in an arrangement, at any depth. */
function nestedParts(arrangement: Arrangement<string>): Nested[] {
  return Object.values(arrangement.nested ?? {}).flatMap((part) =>
    part ? [part, ...nestedParts(part)] : [],
  );
}

type Rule = (arrangement: Arrangement<string>, width: LayoutWidth) => string | null;

const firstRow =
  (region: string): Rule =>
  (arrangement) =>
    arrangement.rows[0] === region || !flat(arrangement.rows).includes(region)
      ? null
      : `${region} is the first row`;
const before =
  (first: string, then: string): Rule =>
  (arrangement) => {
    const a = rowOf(arrangement.rows, first);
    const b = rowOf(arrangement.rows, then);
    return a < 0 || b < 0 || a < b ? null : `${first} stands in a row above ${then}`;
  };
const lastRow =
  (region: string): Rule =>
  (arrangement) => {
    const rows = arrangement.rows;
    return rowOf(rows, region) < 0 || rowOf(rows, region) === rows.length - 1
      ? null
      : `${region} is the last row`;
  };
const oneColumn: Rule = (arrangement) =>
  arrangement.rows.every((row) => typeof row === 'string') ? null : 'one region a row';
/** Wherever the region is shown, it is the first one inside `parent`. A record without a next step shows none. */
const firstInside =
  (parent: string, region: string): Rule =>
  (arrangement) => {
    const shown = placedRegions(arrangement).some((placed) => placed.region === region);
    return !shown || arrangement.inside?.[parent]?.[0] === region ? null : `${region} opens ${parent}`;
  };
const insideHeader =
  (region: string): Rule =>
  (arrangement) =>
    !flat(arrangement.rows).includes(region) ? null : `${region} sits in the header, not in a row of its own`;
const sideBySide =
  (left: string, right: string): Rule =>
  (arrangement) => {
    const row = arrangement.rows.find((entry) => typeof entry !== 'string' && entry.includes(left));
    const both = typeof row !== 'string' && row !== undefined && row.indexOf(left) + 1 === row.indexOf(right);
    return both ? null : `${left} stands left of ${right} in one row`;
  };
/** Wherever the region stands, at the top or inside another region, it is docked. */
const docked =
  (region: string): Rule =>
  (arrangement) =>
    !placedRegions(arrangement).some((placed) => placed.region === region) ||
    arrangement.docked?.includes(region)
      ? null
      : `${region} is docked`;
const absent =
  (region: string): Rule =>
  (arrangement) =>
    placedRegions(arrangement).some((placed) => placed.region === region) ? `${region} is not shown` : null;
/** If shown, the region stands inside `parent` only, below `first` and above `last`. */
const onlyBetween =
  (parent: string, first: string, region: string, last: string): Rule =>
  (arrangement) => {
    const placed = placedRegions(arrangement).find((entry) => entry.region === region);
    const rows = arrangement.inside?.[parent] ?? [];
    const at = rowOf(rows, region);
    return !placed || (placed.parent === parent && rowOf(rows, first) < at && at < rowOf(rows, last))
      ? null
      : `${region} stands only in ${parent}, between ${first} and ${last}`;
  };
const formOrder: Rule = (arrangement) => {
  const order = ['header', 'fields', 'feedback', 'actions'];
  const rows = flat(arrangement.rows);
  return rows.every(
    (region, index) => index === 0 || order.indexOf(rows[index - 1] ?? '') < order.indexOf(region),
  )
    ? null
    : 'header, fields, feedback and actions stand in this order';
};

/** The order rules of each part, per width: the phone at 375, the desktop at 1280 and 1920. */
const ORDER_RULES: Record<LayoutPattern, { phone: Rule[]; desktop: Rule[]; wide?: Rule[] }> = {
  'list-page': {
    phone: [firstRow('header'), before('tools', 'tabs'), before('results', 'primary'), lastRow('primary')],
    desktop: [firstRow('header'), insideHeader('primary')],
  },
  'record-page': {
    phone: [
      firstRow('header'),
      before('quick', 'main'),
      before('main', 'facts'),
      oneColumn,
      firstInside('main', 'next'),
      absent('side'),
    ],
    desktop: [firstRow('header'), sideBySide('facts', 'main'), firstInside('main', 'next'), absent('side')],
    wide: [
      firstRow('header'),
      sideBySide('facts', 'main'),
      sideBySide('main', 'side'),
      firstInside('main', 'next'),
    ],
  },
  form: { phone: [oneColumn, formOrder, lastRow('actions')], desktop: [formOrder, lastRow('actions')] },
  'chat-page': {
    // On the phone the recent chats stand in the conversation, under its header; no aside beside or above it.
    phone: [oneColumn, docked('composer'), onlyBetween('conversation', 'header', 'chats', 'composer')],
    desktop: [sideBySide('chats', 'conversation')],
  },
  'chat-panel': {
    phone: [oneColumn, firstRow('header'), docked('composer')],
    desktop: [firstRow('header'), docked('composer')],
  },
  dialog: {
    phone: [firstRow('header'), docked('actions')],
    desktop: [firstRow('header'), docked('actions')],
  },
  'bulk-bar': { phone: [], desktop: [] },
};

/** Where a layout breaks its pattern's order rules, or its own shape. Empty when it keeps them. */
export function layoutProblems(layout: Layout, screen?: string): string[] {
  const row = screen ? SCREEN_TABLE[screen] : undefined;
  const field =
    row?.pattern === 'record-page' && row.mockup === 'einsatz' ? fieldRecordLayout('ready') : null;
  return layoutWidths(field ?? layout).flatMap((width) => {
    const arrangement = arrangementAt(layout, width);
    const rules = ORDER_RULES[layout.pattern];
    const comparison = layout.pattern === 'record-page' && flat(arrangement.rows).includes('original');
    const own = comparison
      ? [firstInside('main', 'next'), comparisonProblem]
      : width === 375
        ? rules.phone
        : width === 1920
          ? (rules.wide ?? rules.desktop)
          : rules.desktop;
    const parts = nestedParts(arrangement);
    const nested = parts.flatMap((part) =>
      (width === 375 ? ORDER_RULES[part.pattern].phone : ORDER_RULES[part.pattern].desktop).map((rule) =>
        rule(part, width),
      ),
    );
    const nesting = [
      ...nestingProblems(layout.pattern, arrangement),
      ...parts.flatMap((part) => nestingProblems(part.pattern, part)),
    ];
    const named = placedRegions(arrangement).map(({ region }) => region);
    const twice = named
      .filter((region, index) => named.indexOf(region) !== index)
      .map((region) => `${region} is named twice`);
    const strange = named
      .filter((region) => !regionsOf(layout.pattern).includes(region))
      .map((region) => `${region} is no region of ${layout.pattern}`);
    return [
      !field && arrangement.fieldTracks ? 'only a field record splits work below main' : null,
      ...(field
        ? fieldRecordProblems(layout, width, field[width])
        : own.map((rule) => rule(arrangement, width))),
      ...nested,
      ...nesting,
      ...twice,
      ...strange,
      ...besideProblems(arrangement),
      ...componentProblems(arrangement),
    ]
      .filter((problem): problem is string => problem !== null)
      .map((problem) => `${width} px: ${problem}`);
  });
}

/** The preview stands beside two or more rows of the arrangement, each directly below the one before it. */
function besideProblems({ rows, detailBeside: spanned }: Arrangement<string>): string[] {
  if (!spanned) return [];
  const missing = spanned.filter((name) => rowOf(rows, name) < 0);
  if (missing.length > 0) return missing.map((name) => `detail stands beside ${name}, which is in no row`);
  if (spanned.length < 2) return ['detail stands beside fewer than two rows'];
  const first = rowOf(rows, spanned[0] ?? '');
  return spanned.every((name, index) => rowOf(rows, name) === first + index)
    ? []
    : ['the rows beside detail do not follow each other'];
}

/** Parts are named only for a region the arrangement places, each once, here and in every part nested in it. */
function componentProblems(arrangement: Arrangement<string>): string[] {
  const placed = placedRegions(arrangement).map(({ region }) => region);
  return [
    ...Object.entries(arrangement.components ?? {}).flatMap(([region, slots = []]) => [
      ...(placed.includes(region) ? [] : [`parts are named for ${region}, which the layout does not show`]),
      ...slots
        .filter((slot, index) => slots.indexOf(slot) !== index)
        .map((slot) => `${slot} is named twice for ${region}`),
    ]),
    ...Object.values(arrangement.nested ?? {}).flatMap((part) => (part ? componentProblems(part) : [])),
  ];
}

/** Every registry part a layout names, at any width and in any nested part. */
export function namedComponents(layout: Layout): string[] {
  const of = (arrangement: Arrangement<string>): string[] => [
    ...Object.values(arrangement.components ?? {}).flatMap((slots = []) => [...slots]),
    ...Object.values(arrangement.nested ?? {}).flatMap((part) => (part ? of(part) : [])),
  ];
  return [...new Set(layoutWidths(layout).flatMap((width) => of(arrangementAt(layout, width))))];
}

/** A nested part stands in a placed region and brings only what its host lacks. */
function nestingProblems(pattern: LayoutPattern, arrangement: Arrangement<string>): string[] {
  const placed = placedRegions(arrangement).map(({ region }) => region);
  return Object.entries(arrangement.nested ?? {}).flatMap(([region, part]) => {
    if (!part) return [];
    const own = placedRegions(part).map((placed) => placed.region);
    return [
      placed.includes(region)
        ? null
        : `${part.pattern} is nested in ${region}, which the layout does not show`,
      part.pattern === 'form' && own.includes('header')
        ? `the form nested in ${region} shows no header of its own`
        : null,
      pattern === 'dialog' && part.pattern === 'form' && placed.includes('actions')
        ? `the dialog shows no actions of its own: the form nested in ${region} brings them`
        : null,
    ].filter((problem): problem is string => problem !== null);
  });
}

/** Whether a layout names a part shown only while rows are selected. */
export function needsSelectedCapture(layout: Layout): boolean {
  return layoutWidths(layout).some((width) =>
    nestedParts(arrangementAt(layout, width)).some((part) => part.when === 'selected'),
  );
}
