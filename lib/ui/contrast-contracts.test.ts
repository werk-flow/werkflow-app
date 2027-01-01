// check:changed scans {app,components,lib}/**/*.{ts,tsx} app/globals.css
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Glob } from 'bun';
import ColorJS from 'colorjs.io';
import { parse as parseCss } from 'postcss';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { buttonVariants } from '@/components/ui/button';
import { TimeRing } from '@/components/shared/time-ring';
import { WeekChart } from '@/components/shared/week-chart';

// Tier 2: every pair of colours that the interface stacks, in both themes. There is no list of
// exceptions: a pair that fails gets another colour or another role. The rendered cascade and
// caller-specific surfaces remain browser work.
const root = join(import.meta.dir, '..', '..');
const stylesheet = readFileSync(join(root, 'app/globals.css'), 'utf8');
type Theme = Record<string, string>;

const HEX = /^#[\da-f]{6}$/i;
const ALIAS = /^var\(--([\w-]+)\)$/;
/** A token at part of its strength, which paints as that token with alpha over the surface below. */
const FADED = /^color-mix\(in oklab, var\(--([\w-]+)\) ([\d.]+)%, transparent\)$/;

function parseTheme(source: string): Theme {
  const theme: Theme = {};
  parseCss(source).walkDecls((declaration) => {
    if (!declaration.prop.startsWith('--')) return;
    const value = declaration.value.trim();
    if (!HEX.test(value) && !ALIAS.test(value) && !FADED.test(value))
      throw new Error(`The contract cannot measure ${declaration.prop}: ${value}`);
    theme[declaration.prop.slice(2)] = value;
  });
  return theme;
}

function readThemes(source: string): { light: Theme; dark: Theme } {
  const light = parseTheme(source.match(/:root\s*\{([^}]+)\}/)?.[1] ?? '');
  const overrides = parseTheme(
    source.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]+)\}/)?.[1] ?? '',
  );
  if (!Object.entries(overrides).some(([name, value]) => value !== light[name]))
    throw new Error('Missing distinct dark theme tokens; refusing to test the light palette twice.');
  return { light, dark: { ...light, ...overrides } };
}

/** What a token paints: its own value, or the value of the role it names. */
function hexOf(theme: Theme, token: string): string {
  const value = theme[token] ?? '';
  const target = ALIAS.exec(value)?.[1];
  if (target !== undefined) return hexOf(theme, target);
  if (!HEX.test(value)) throw new Error(`Expected an opaque token: ${token} ${value}`);
  return value;
}

/** `token` or `token@0.15/surface`, which is the token with alpha over that surface. */
function painted(theme: Theme, expression: string): ColorJS {
  const [, token, alpha, surface] = /^([\w-]+)@([\d.]+)\/([\w-]+)$/.exec(expression) ?? [];
  if (!token || !alpha || !surface) return new ColorJS(hexOf(theme, expression));
  const below = new ColorJS(hexOf(theme, surface));
  return below.mix(new ColorJS(hexOf(theme, token)), Number(alpha), { space: 'srgb' });
}

const apca = (foreground: ColorJS, background: ColorJS): number =>
  // APCA depends on the direction: colorjs.io takes the background first.
  Math.abs(ColorJS.contrast(background, foreground, 'APCA'));
const distance = (one: ColorJS, other: ColorJS): number => one.deltaE(other, 'OK') * 100;

/** Text and marks by WCAG 2.2 AA and APCA; a fill and a line by their distance (OKLab ΔE) from what they lie on. */
const FLOORS = {
  body: { wcag: 4.5, apca: 75 },
  label: { wcag: 4.5, apca: 60 },
  mark: { wcag: 3, apca: 45 },
} as const;
const DISTANCES = { fill: 3, line: 6 } as const;
type Kind = keyof typeof FLOORS | keyof typeof DISTANCES;

function failures(kind: Kind, foreground: ColorJS, background: ColorJS): string[] {
  if (kind === 'fill' || kind === 'line') {
    const apart = distance(foreground, background);
    return apart < DISTANCES[kind] ? [`ΔE ${apart.toFixed(1)}`] : [];
  }
  // Compare before rounding: 4.499 fails.
  const wcag = ColorJS.contrast(foreground, background, 'WCAG21');
  const lc = apca(foreground, background);
  return [
    ...(wcag < FLOORS[kind].wcag ? [`WCAG ${wcag.toFixed(2)}`] : []),
    ...(lc < FLOORS[kind].apca ? [`Lc ${lc.toFixed(1)}`] : []),
  ];
}

const FAMILIES = ['neutral', 'info', 'ongoing', 'warning', 'success', 'destructive', 'parked'];
const CHART = Array.from({ length: 8 }, (_, index) => `chart-${index + 1}`);
const PAGE = ['background', 'card', 'popover', 'panel'];
const SURFACES = [...PAGE, 'muted', 'accent', 'hover', 'hover-ghost', 'secondary'];

type Pairs = readonly [kind: Kind, foregrounds: readonly string[], backgrounds: readonly string[]];
const PAIRS: readonly Pairs[] = [
  ['body', ['foreground', 'card-foreground', 'popover-foreground'], SURFACES],
  ['body', ['accent-foreground'], ['accent']],
  ['body', ['hover-foreground'], ['hover', 'hover-ghost', 'foreground@0.06/muted']],
  ['body', ['selection-foreground'], ['selection']],
  ['label', ['secondary-foreground'], ['secondary']],
  ['label', ['muted-foreground', 'primary-text', 'destructive'], SURFACES],
  // The main action. What stands on the orange is dark, and so is the mark of a ticked control: the mark
  // shows the state, so the fill needs no 3 : 1 against the page (WCAG 1.4.11 asks it of one of the two).
  ['label', ['primary-foreground'], ['primary', 'primary-hover', 'primary-active']],
  ['label', ['control-mark'], ['control']],
  ['label', ['destructive'], ['destructive@0.1/background', 'destructive@0.1/card']],
  // A pressed destructive menu item.
  ['label', ['destructive-soft-foreground'], ['destructive@0.05/destructive-soft']],
  // The chosen day or month, and today.
  ['label', ['background'], ['foreground', 'primary-text']],
  ['mark', ['input'], PAGE],
  ['mark', ['ring'], SURFACES],
  // `accent` and `hover` have no floor between them: the selected fill is the owner's, and grey against blue tells them apart.
  ['fill', ['panel', 'muted', 'accent', 'hover'], ['background']],
  // Dark `hover` is `panel`, so what lies on a panel answers the pointer with `hover-ghost`.
  ['fill', ['hover-ghost'], [...PAGE, 'hover']],
  ['line', ['border'], PAGE],
  ['line', ['scrollbar-thumb'], PAGE],
  // Marked text stays visible on every surface that holds text.
  ['line', ['selection'], SURFACES],
  ...FAMILIES.flatMap((family): Pairs[] => [
    ['body', ['foreground'], [`${family}-soft`]],
    ['label', [`${family}-soft-foreground`, 'muted-foreground'], [`${family}-soft`]],
    ['label', [family], [...PAGE, 'accent', 'hover']],
    ['mark', [`${family}-mid`], [...PAGE, 'accent', 'hover']],
    ['fill', [`${family}-soft`], [...PAGE, 'accent', 'hover']],
    ['line', [`${family}-line`], ['background', `${family}-soft`]],
  ]),
  ['label', ['info-text', 'warning-text', 'success-text'], SURFACES],
  // A field's error inside a warning.
  ['label', ['destructive'], ['warning-soft']],
  // A bar on its track: `Progress`, the password meter, the vacation days, and the time ring's overtime.
  ['mark', ['primary-text', 'success', 'warning', 'destructive', 'chart-1'], ['muted']],
  ['mark', ['status-overtime'], ['muted@0.4/background']],
  ['label', ['warning-foreground'], ['warning']],
  ['label', ['success-foreground'], ['success']],
  ['label', ['parked-soft'], ['parked']],
  ['label', ['destructive-foreground'], ['destructive', 'destructive-hover', 'destructive-active']],
  ['mark', CHART, PAGE],
  [
    'label',
    ['calendar-planning-foreground'],
    ['calendar-planning', 'calendar-planning-border@0.4/calendar-planning'],
  ],
  ['mark', ['calendar-planning-strong'], ['calendar-planning', 'background', 'calendar-cell-off']],
  ['label', ['calendar-note-foreground'], ['calendar-note']],
  ['mark', ['calendar-note-border', 'calendar-absence-pending-border'], ['background', 'calendar-cell-off']],
  ['label', ['calendar-absence-foreground'], ['calendar-absence', 'calendar-cell-off']],
  ['label', ['calendar-holiday-foreground'], ['calendar-holiday', 'calendar-cell-off']],
  ['label', ['calendar-actual-foreground'], ['calendar-actual']],
  ['label', ['calendar-actual-pending-foreground'], ['calendar-actual-pending']],
  ['label', ['calendar-break-foreground'], ['foreground@0.12/calendar-actual']],
  ['label', ['calendar-capacity-full-foreground'], ['calendar-capacity-full']],
  ['label', ['calendar-capacity-over-foreground'], ['calendar-capacity-over']],
  ['mark', ['calendar-now'], ['background', 'calendar-cell-off']],
  [
    'label',
    ['sidebar-foreground', 'sidebar-muted-foreground', 'sidebar-accent-foreground', 'sidebar-destructive'],
    ['sidebar'],
  ],
  ['label', ['sidebar-foreground', 'sidebar-accent-foreground'], ['sidebar-accent']],
  // A hovered entry is half the active one's fill.
  [
    'label',
    ['sidebar-foreground', 'sidebar-muted-foreground', 'sidebar-accent-foreground', 'sidebar-destructive'],
    ['sidebar-accent@0.5/sidebar'],
  ],
  // The search field's glyph.
  ['mark', ['sidebar-muted-foreground'], ['sidebar-accent']],
  // The count on the active entry.
  ['label', ['sidebar-primary'], ['sidebar']],
  ['mark', ['sidebar-primary'], ['sidebar', 'sidebar-accent']],
  ['mark', ['primary'], ['sidebar']],
  ['fill', ['sidebar-accent'], ['sidebar']],
  // The rail's own divider is the quietest line of all.
  ['fill', ['sidebar-border'], ['sidebar']],
];

const PAIR_KINDS = PAIRS.flatMap(([kind, foregrounds, backgrounds]) =>
  foregrounds.flatMap((foreground) => backgrounds.map((background) => ({ kind, foreground, background }))),
);

function pairFailures(source: string): string[] {
  return Object.entries(readThemes(source)).flatMap(([mode, theme]) =>
    PAIR_KINDS.flatMap(({ kind, foreground, background }) => {
      const failed = failures(kind, painted(theme, foreground), painted(theme, background));
      return failed.length ? [`${mode} ${kind} ${foreground} on ${background}: ${failed.join(', ')}`] : [];
    }),
  );
}

const themes = readThemes(stylesheet);

test('every stacked pair of colours holds its floor in both themes', () => {
  expect(pairFailures(stylesheet)).toEqual([]);
});

describe.each(Object.entries(themes))('%s palette', (_mode, theme) => {
  /** Every two of the named tokens that sit closer together than the floor. */
  const tooClose = (tokens: readonly string[], floor: (one: string, other: string) => number): string[] =>
    tokens.flatMap((one, index) =>
      tokens.slice(index + 1).flatMap((other) => {
        const apart = distance(painted(theme, one), painted(theme, other));
        return apart < floor(one, other) ? [`${one} and ${other}: ΔE ${apart.toFixed(1)}`] : [];
      }),
    );

  test('two state families never read as one', () => {
    // People mixed these up, so they stay further apart.
    const mixedUp = ['ongoing success', 'neutral info'];
    expect(tooClose(FAMILIES, (one, other) => (mixedUp.includes(`${one} ${other}`) ? 20 : 15))).toEqual([]);
  });

  test('two chart series never read as one', () => {
    expect(tooClose(CHART, () => 4)).toEqual([]);
  });

  test('the main action is the only orange; the waiting family always comes with its word', () => {
    const oranges = Object.entries(theme).filter(([name, value]) => {
      if (!HEX.test(value) || name.startsWith('warning') || name.startsWith('primary')) return false;
      const [, chroma, hue] = new ColorJS(value).to('oklch').coords;
      return (chroma ?? 0) >= 0.07 && (hue ?? 0) >= 35 && (hue ?? 0) <= 75;
    });
    expect(oranges).toEqual([]);
  });
});

/** The ground an element's own classes give it at rest, such as `panel` or `success-soft`. */
const groundOf = (element: ts.JsxOpeningLikeElement): string | undefined =>
  /(?<![\w:-])bg-([a-z][\w-]*)/.exec(classesOf(element))?.[1];

function classesOf(element: ts.JsxOpeningLikeElement): string {
  const attribute = element.attributes.properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.getText() === 'className',
  );
  return attribute?.getText() ?? '';
}

/** Marks, hover fills and placeholders whose nearest ground in the same file is one they do not show on. */
function lostOnTheirGround(path: string, source: string): string[] {
  const lost: string[] = [];
  const visit = (node: ts.Node, ground: string | undefined): void => {
    const element = ts.isJsxElement(node)
      ? node.openingElement
      : ts.isJsxSelfClosingElement(node)
        ? node
        : null;
    let inner = ground;
    if (element) {
      const classes = classesOf(element);
      const mid = /(?<![\w:-])bg-([a-z]+-mid)|scheduleLampColor/.exec(classes)?.[0];
      if (mid && ground && /^(?:muted|hover-ghost|[a-z]+-soft)$/.test(ground))
        lost.push(`${path}: ${mid} on ${ground}`);
      const skeleton = element.tagName.getText() === 'Skeleton';
      if (skeleton && ground === 'muted' && !groundOf(element)) lost.push(`${path}: Skeleton on ${ground}`);
      inner = groundOf(element) ?? ground;
      if (/hover:bg-hover(?![\w-])/.test(classes) && /^(?:panel|calendar-cell-off)$/.test(inner ?? ''))
        lost.push(`${path}: hover on ${inner}`);
    }
    ts.forEachChild(node, (child) => visit(child, inner));
  };
  visit(ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX), undefined);
  return lost;
}

// A middle tone holds 3 : 1 on the page, not on a wash or on `muted`. Dark `hover` is `panel` itself.
test('no dot stands on a wash, no placeholder on its own fill, and nothing on a panel answers with the panel colour', () => {
  expect(
    lostOnTheirGround(
      'x',
      '<p className="bg-panel"><b className="hover:bg-hover" /><i className={cn("bg-info-soft")}><s className="bg-info-mid" /></i><u className="bg-muted"><Skeleton /></u></p>',
    ),
  ).toEqual(['x: hover on panel', 'x: bg-info-mid on info-soft', 'x: Skeleton on muted']);
  const files = [...new Glob('{app,components}/**/*.tsx').scanSync({ cwd: root })].filter(
    (path) => !path.includes('.test.'),
  );
  expect(files.flatMap((path) => lostOnTheirGround(path, readFileSync(join(root, path), 'utf8')))).toEqual(
    [],
  );
});

// The frame of a field or a box is measured on the page, so each brings the page colour along, wherever it lies.
test('whatever wears the field frame has a ground of its own', () => {
  const bare = [...new Glob('components/ui/*.tsx').scanSync({ cwd: root })].flatMap((path) =>
    [
      ...readFileSync(join(root, path), 'utf8').matchAll(
        /(['"])(?:(?!\1).)*(?<![\w:-])border-input(?![\w-])(?:(?!\1).)*\1/g,
      ),
    ]
      .map(([classes]) => classes)
      .filter((classes) => !/(?<![\w:-])bg-(?:background|card|muted)(?![\w-])/.test(classes))
      .map((classes) => `${path}: ${classes}`),
  );
  expect(bare).toEqual([]);
});

// Work, break and overtime are equally light, so each is read against the page, never against its neighbour.
test('the parts of a day are parted by the page colour', () => {
  const day = {
    date: '2026-12-15',
    label: 'Di',
    totalMinutes: 720,
    workMinutes: 480,
    breakMinutes: 60,
    overtimeMinutes: 180,
  };
  const chart = renderToStaticMarkup(
    createElement(WeekChart, {
      weekData: [day],
      todayIndex: 0,
      weekLabel: { dateRange: 'Diese Woche', kw: 'KW 51' },
    }),
  );
  const bar = /class="([^"]*flex-col-reverse[^"]*)">(.*?)<\/div><\/div>/.exec(chart);
  expect(bar?.[1]).toContain('gap-0.5');
  const heights = [...(bar?.[2] ?? '').matchAll(/height:([\d.]+)px/g)].map(([, height]) => Number(height));
  expect(heights).toHaveLength(3);
  // A day as long as the axis still fits into it with its gaps.
  expect(heights.reduce((sum, height) => sum + height, 0) + 2 * 2).toBeLessThanOrEqual(180);

  const ring = renderToStaticMarkup(createElement(TimeRing, { totalMinutes: 480, breakMinutes: 60 }));
  const arcs = [...ring.matchAll(/stroke="(var[^"]+)" stroke-dasharray="([\d.]+) /g)].map(
    ([, stroke, length]) => ({
      stroke,
      length: Number(length),
    }),
  );
  // Each coloured arc lies on a longer one in the page colour.
  expect(arcs.map(({ stroke }) => stroke)).toEqual([
    'var(--background)',
    'var(--status-break)',
    'var(--background)',
    'var(--status-work)',
  ]);
  for (const index of [0, 2])
    expect((arcs[index]?.length ?? 0) - (arcs[index + 1]?.length ?? 0)).toBeCloseTo(4);
});

test('only the main button wears the orange; a tick wears `control`', () => {
  const orange =
    /(?:^|[^\w-])((?:bg|text|border(?:-[a-z])?|ring|outline|fill|stroke|divide|shadow)-primary)(?![\w-])/;
  const found: string[] = [];
  for (const path of new Glob('{app,components,lib}/**/*.{ts,tsx}').scanSync({ cwd: root })) {
    if (path === 'components/ui/button.tsx' || path.includes('.test.') || path.startsWith('lib/testing/'))
      continue;
    if (orange.test(readFileSync(join(root, path), 'utf8'))) found.push(path);
  }
  expect(found).toEqual([]);
});

const utility = (name: string): string => stylesheet.split(`@utility ${name} {`)[1]?.split('\n}')[0] ?? '';

test('the main and the destructive button consume the measured states', () => {
  const classes = (variant: 'default' | 'destructive'): string[] => buttonVariants({ variant }).split(' ');
  for (const token of ['bg-primary', 'text-primary-foreground', 'hover:bg-primary-hover', 'press-primary'])
    expect(classes('default')).toContain(token);
  for (const token of ['bg-destructive', 'text-destructive-foreground', 'hover:bg-destructive-hover'])
    expect(classes('destructive')).toContain(token);
  expect(utility('press-primary')).toContain('--press-bg: var(--primary-active);');
  // The press moves immediately. Touch and mouse now share the same orange.
  expect(utility('press-primary')).not.toContain('--press-bg: var(--primary-hover);');
  expect(stylesheet).toContain('--press-bg: var(--destructive-active);');
  expect(stylesheet).toContain(
    '--press-default-bg: color-mix(in oklab, var(--foreground) 6%, var(--muted));',
  );
});

test('focus paints the opaque ring: a field its frame, a control and a surface an outline', () => {
  expect(utility('focus-field')).toContain('border-color: var(--field-edge, var(--ring));');
  expect(utility('focus-field')).toContain('box-shadow: var(--field-focus, inset 0 0 0 1px var(--ring));');
  // A refused field keeps its red edge and shows the opaque ring inside it.
  expect(utility('focus-field')).toContain('--field-edge: var(--destructive);');
  expect(utility('focus-field')).toContain(
    '--field-focus: inset 0 0 0 1px var(--destructive), inset 0 0 0 3px var(--ring);',
  );
  for (const [name, offset] of [
    ['focus-control', '2px'],
    ['focus-surface', '-2px'],
  ] as const) {
    expect(utility(name)).toContain('opacity: 1;');
    expect(utility(name)).toContain('outline: 2px solid var(--ring);');
    expect(utility(name)).toContain(`outline-offset: ${offset};`);
  }
});

describe('the contract itself', () => {
  test('refuses a theme it cannot measure', () => {
    for (const darkSource of [
      '',
      '@media (prefers-color-scheme: dark) { :root {} }',
      '@media (prefers-color-scheme: dark) { :root { --background: #ffffff; } }',
    ])
      expect(() => readThemes(`:root { --background: #ffffff; } ${darkSource}`)).toThrow(
        'Missing distinct dark theme tokens',
      );
    for (const value of ['rgb(255 255 255)', 'oklch(1 0 0)', '#fff'])
      expect(() => parseTheme(`--chart-1: ${value};`)).toThrow('cannot measure --chart-1');
  });

  test('rejects a pair that only WCAG passes, an invisible mark and a faded ring', () => {
    const [white, black, orange] = [new ColorJS('#ffffff'), new ColorJS('#000000'), new ColorJS('#ff7900')];
    expect(apca(black, white)).toBeCloseTo(106.04, 1);
    expect(apca(white, black)).toBeCloseTo(107.88, 1);
    expect(failures('body', black, white)).toEqual([]);
    expect(failures('label', new ColorJS('#1a1523'), orange)).toEqual([expect.stringContaining('Lc')]);
    expect(failures('mark', white, white)).toHaveLength(2);
    expect(failures('mark', white.mix(orange, 0.5, { space: 'srgb' }), white)).toHaveLength(2);
  });

  test('measures a role that takes a value of its own under its own name', () => {
    const failed = pairFailures(
      stylesheet
        .replace('--card: var(--background);', '--card: #5f5967;')
        .replace('--control: var(--primary);', '--control: #43351f;')
        .replace('--hover-ghost: var(--muted);', '--hover-ghost: #8a8594;'),
    ).join('\n');
    for (const pair of ['foreground on card', 'control-mark on control', 'hover-foreground on hover-ghost'])
      expect(failed).toContain(pair);
  });
});
