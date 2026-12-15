// check:changed scans {app,components}/**/*.tsx app/globals.css lib/ui/contrast-baseline.json
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buttonVariants } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import ts from 'typescript';
import ColorJS from 'colorjs.io';
import { parse as parseCss } from 'postcss';
import baseline from './contrast-baseline.json';

// Tier 2: actual theme tokens and shared control classes must preserve normal
// text contrast. Rendered cascade and caller-specific surfaces remain browser work.
const root = join(import.meta.dir, '..', '..');
const stylesheet = readFileSync(join(root, 'app/globals.css'), 'utf8');
type Color = readonly [number, number, number];
type Theme = Record<string, string>;

const ALIAS = /^var\(--([\w-]+)\)$/;
/** A token at part of its strength, which paints as that token with alpha over the surface below. */
const FADED = /^color-mix\(in oklab, var\(--([\w-]+)\) ([\d.]+)%, transparent\)$/;

/** The token that a role names, or the token itself when it has a value of its own. */
function aliasedToken(theme: Theme, token: string): string {
  const target = ALIAS.exec(theme[token] ?? '')?.[1];
  return target === undefined ? token : aliasedToken(theme, target);
}

function parseTheme(source: string): Theme {
  const theme: Theme = {};
  parseCss(source).walkDecls((declaration) => {
    if (!declaration.prop.startsWith('--')) return;
    const name = declaration.prop.slice(2);
    const value = declaration.value.trim();
    const supported = /^#[\da-f]{6}$/i.test(value);
    if (/^chart-\d+$/.test(name) && !supported) throw new Error(`Unsupported chart color ${name}: ${value}`);
    if (supported || ALIAS.test(value) || FADED.test(value)) theme[name] = value;
  });
  return theme;
}

function readThemePalettes(source: string): { light: Theme; dark: Theme } {
  const light = parseTheme(source.match(/:root\s*\{([^}]+)\}/)?.[1] ?? '');
  const overrides = parseTheme(
    source.match(/@media \(prefers-color-scheme: dark\)\s*\{\s*:root\s*\{([^}]+)\}/)?.[1] ?? '',
  );
  if (!Object.keys(light).length) throw new Error('Missing light theme tokens.');
  if (!Object.entries(overrides).some(([name, value]) => value !== light[name])) {
    throw new Error('Missing distinct dark theme tokens; refusing to test the light palette twice.');
  }
  return { light, dark: { ...light, ...overrides } };
}

const { light, dark } = readThemePalettes(stylesheet);
const surfaces = ['background', 'card', 'panel', 'muted', 'accent', 'hover'];

test('theme discovery rejects missing, empty and identical dark palettes', () => {
  for (const darkSource of [
    '',
    '@media (prefers-color-scheme: dark) { :root {} }',
    '@media (prefers-color-scheme: dark) { :root { --background: #ffffff; } }',
  ]) {
    expect(() => readThemePalettes(`:root { --background: #ffffff; } ${darkSource}`)).toThrow(
      'Missing distinct dark theme tokens',
    );
  }
});

function color(hex: string | undefined): Color {
  if (hex === undefined || !/^#[\da-f]{6}$/i.test(hex)) throw new Error(`Expected opaque sRGB token: ${hex}`);
  const channel = (offset: number): number => parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return [channel(1), channel(3), channel(5)];
}

function tokenColor(theme: Theme, token: string): Color {
  return color(theme[aliasedToken(theme, token)]);
}

function composite(foreground: Color, background: Color, alpha: number): Color {
  const channel = (index: 0 | 1 | 2): number => foreground[index] * alpha + background[index] * (1 - alpha);
  return [channel(0), channel(1), channel(2)];
}

function luminance(value: Color): number {
  const linear = (channel: number): number =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  return linear(value[0]) * 0.2126 + linear(value[1]) * 0.7152 + linear(value[2]) * 0.0722;
}

function contrast(foreground: Color, background: Color): number {
  const lighter = Math.max(luminance(foreground), luminance(background));
  const darker = Math.min(luminance(foreground), luminance(background));
  return (lighter + 0.05) / (darker + 0.05);
}

function assertReadable(foreground: Color, background: Color): void {
  // Compare before rounding; 4.499 is a failure, not 4.5.
  expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
}

describe.each([
  ['light', light],
  ['dark', dark],
] as const)('%s semantic text contrast', (mode, theme) => {
  test('body, popup, muted, secondary and selected text use readable pairs', () => {
    for (const [foreground, background] of [
      ['foreground', 'background'],
      ['card-foreground', 'card'],
      ['popover-foreground', 'popover'],
      ['muted-foreground', 'muted'],
      ['accent-foreground', 'accent'],
      ['hover-foreground', 'hover'],
      ['muted-foreground', 'panel'],
      ['control-mark', 'control'],
      ['secondary-foreground', 'secondary'],
      ['selection-foreground', 'selection'],
    ] as const)
      assertReadable(tokenColor(theme, foreground), tokenColor(theme, background));
  });

  test('calendar surfaces keep their text readable: planning, note, absence, holiday, gutter, off day, today', () => {
    for (const [foreground, background] of [
      ['calendar-planning-foreground', 'calendar-planning'],
      ['calendar-note-foreground', 'calendar-note'],
      ['calendar-absence-foreground', 'calendar-absence'],
      ['calendar-absence-foreground', 'calendar-cell-off'],
      ['calendar-holiday-foreground', 'calendar-holiday'],
      ['calendar-holiday-foreground', 'calendar-cell-off'],
      ['muted-foreground', 'calendar-gutter'],
      ['muted-foreground', 'calendar-cell-off'],
      ['foreground', 'calendar-today'],
      ['muted-foreground', 'calendar-today'],
    ] as const)
      assertReadable(tokenColor(theme, foreground), tokenColor(theme, background));
    // The today marker and the board's linked-card ring carry white text on the strong planning tone.
    assertReadable(
      color(theme['calendar-planning-strong-foreground']),
      color(theme['calendar-planning-strong']),
    );
  });

  test('primary and destructive controls remain readable in every shared state', () => {
    for (const surface of surfaces) {
      for (const alpha of [1, 0.9, 0.8]) {
        assertReadable(
          color(theme['primary-foreground']),
          composite(color(theme.primary), tokenColor(theme, surface), alpha),
        );
      }
      for (const background of ['destructive', 'destructive-hover', 'destructive-active']) {
        assertReadable(color(theme['destructive-foreground']), tokenColor(theme, background));
      }
    }
  });

  test('readable orange text survives links and existing selected/count tints', () => {
    for (const surface of surfaces) {
      for (const foreground of ['primary-text', 'primary-text-hover', 'primary-text-active']) {
        for (const alpha of [0, 0.1, 0.15]) {
          assertReadable(
            tokenColor(theme, foreground),
            composite(color(theme.primary), tokenColor(theme, surface), alpha),
          );
        }
      }
    }
    // The filter counter deliberately reverses the filled primary pair.
    assertReadable(color(theme.primary), color(theme['primary-foreground']));
  });

  test('status families read on their fills, their tints and the neutral surfaces', () => {
    for (const family of ['success', 'warning', 'info']) {
      assertReadable(color(theme[`${family}-foreground`]), color(theme[family]));
      assertReadable(color(theme[`${family}-soft-foreground`]), color(theme[`${family}-soft`]));
      for (const surface of surfaces) {
        assertReadable(tokenColor(theme, `${family}-text`), tokenColor(theme, surface));
      }
    }
    assertReadable(color(theme['destructive-soft-foreground']), color(theme['destructive-soft']));
    assertReadable(color(theme['ongoing-soft-foreground']), color(theme['ongoing-soft']));
  });

  test('error text survives current tinted surfaces and destructive menu focus', () => {
    for (const surface of surfaces) {
      for (const alpha of [0, 0.05, 0.1]) {
        assertReadable(
          color(theme.destructive),
          composite(color(theme.destructive), tokenColor(theme, surface), alpha),
        );
      }
    }
    // Dark destructive menu focus is 20% on popover, not arbitrary surfaces.
    assertReadable(
      color(theme.destructive),
      composite(color(theme.destructive), color(theme.popover), mode === 'dark' ? 0.2 : 0.1),
    );
  });
});

// Tier 2: measure the colors as painted, including alpha fills. A baseline
// entry names one theme/kind/pair, never a whole token or a whole theme.
type PairKind = 'body' | 'label' | 'nontext';
type Pair = { kind: PairKind; foreground: string; background: string };
const floors = {
  body: { wcag: 4.5, apca: 75 },
  label: { wcag: 4.5, apca: 60 },
  nontext: { wcag: 3, apca: 45 },
};
// A role declared as `--hover: var(--accent)` paints the token it names, so its
// pairs are that token's pairs, and the baseline lists them once under that
// name. Once the role has a value of its own, its pairs carry its own name and
// no baseline entry excuses them.
function paintedName(theme: Theme, expression: string): string {
  return expression.replace(/[a-z][a-z-]*/g, (token) => aliasedToken(theme, token));
}

function measuredPairs(mode: string, theme: Theme): Pair[] {
  const pairs: Pair[] = [];
  const add = (kind: PairKind, foregroundRole: string, backgroundRole: string): void => {
    const foreground = paintedName(theme, foregroundRole);
    const background = paintedName(theme, backgroundRole);
    if (
      !pairs.some(
        (pair) => pair.kind === kind && pair.foreground === foreground && pair.background === background,
      )
    )
      pairs.push({ kind, foreground, background });
  };
  for (const surface of [...surfaces, 'popover']) add('body', 'foreground', surface);
  for (const [fg, bg] of [
    ['card-foreground', 'card'],
    ['popover-foreground', 'popover'],
    ['accent-foreground', 'accent'],
    ['hover-foreground', 'hover'],
    ['selection-foreground', 'selection'],
  ]) {
    if (fg && bg) add('body', fg, bg);
  }
  const [, ghost, strength] = FADED.exec(theme['hover-ghost'] ?? '') ?? [];
  for (const surface of surfaces)
    add('body', 'hover-foreground', ghost ? `${ghost}@${Number(strength) / 100}/${surface}` : 'hover-ghost');
  for (const surface of [...surfaces, 'popover', 'calendar-gutter', 'calendar-cell-off', 'calendar-today'])
    add('label', 'muted-foreground', surface);
  add('label', 'secondary-foreground', 'secondary');
  for (const surface of surfaces) {
    for (const alpha of [1, 0.9, 0.8])
      add('label', 'primary-foreground', alpha === 1 ? 'primary' : `primary@${alpha}/${surface}`);
    for (const fg of ['primary-text', 'primary-text-hover', 'primary-text-active'])
      for (const alpha of [0, 0.1, 0.15])
        add('label', fg, alpha === 0 ? surface : `primary@${alpha}/${surface}`);
    for (const alpha of [0, 0.05, 0.1])
      add('label', 'destructive', alpha === 0 ? surface : `destructive@${alpha}/${surface}`);
    for (const family of ['success', 'warning', 'info']) add('label', `${family}-text`, surface);
  }
  add('label', 'primary', 'primary-foreground');
  for (const bg of ['destructive', 'destructive-hover', 'destructive-active'])
    add('label', 'destructive-foreground', bg);
  add('label', 'destructive', `destructive@${mode === 'dark' ? 0.2 : 0.1}/popover`);
  for (const family of ['success', 'warning', 'info']) add('label', `${family}-foreground`, family);
  for (const family of ['success', 'warning', 'info', 'ongoing', 'destructive'])
    add('label', `${family}-soft-foreground`, `${family}-soft`);
  add('label', mode === 'dark' ? 'brand-purple-light' : 'brand-purple-dark', 'brand-purple@0.15/card');
  for (const [fg, bg] of [
    ['calendar-planning-foreground', 'calendar-planning'],
    ['calendar-note-foreground', 'calendar-note'],
    ['calendar-absence-foreground', 'calendar-absence'],
    ['calendar-absence-foreground', 'calendar-cell-off'],
    ['calendar-holiday-foreground', 'calendar-holiday'],
    ['calendar-holiday-foreground', 'calendar-cell-off'],
    ['foreground', 'calendar-today'],
    ['calendar-planning-strong-foreground', 'calendar-planning-strong'],
  ]) {
    if (fg && bg) add('label', fg, bg);
  }
  for (const pair of nontextPairs(theme)) add(pair.kind, pair.foreground, pair.background);
  return pairs;
}

function nontextPairs(theme: Theme): Pair[] {
  const pairs: Pair[] = [];
  const add = (foreground: string, background: string): void => {
    pairs.push({ kind: 'nontext', foreground, background });
  };
  for (const surface of ['background', 'card']) add('input', surface);
  // #982 paints this opaque neutral border/outline, with no ring alpha.
  // The control outline sits outside its fill, across a 2px gap.
  for (const surface of [...surfaces, 'popover', 'secondary']) add('focus-indicator', surface);
  for (const surface of ['background', 'card', 'accent']) add('primary', surface);
  // A ticked mark sits in a form, a card or a row that the pointer is on.
  for (const surface of ['background', 'card', 'hover']) add('control', surface);
  add('control-mark', 'control');
  for (const surface of ['background', 'calendar-cell-off']) add('calendar-now', surface);
  // WeeklyHoursChart stacks these fills without gaps. Any segment may be
  // absent, so every pair can touch. APCA also depends on the direction.
  const chartFills = ['success', 'warning', 'info'];
  for (const fill of chartFills)
    for (const adjacent of chartFills) if (fill !== adjacent) add(fill, adjacent);
  for (const token of [...chartFills, ...Object.keys(theme).filter((name) => /^chart-\d+$/.test(name))])
    add(token, 'card');
  return pairs;
}

function painted(theme: Theme, expression: string): Color {
  const match = /^([\w-]+)@([\d.]+)\/([\w-]+)$/.exec(expression);
  if (!match) return tokenColor(theme, expression);
  const [, token, alpha, surface] = match;
  if (!token || !alpha || !surface) throw new Error(`Invalid painted pair: ${expression}`);
  return composite(tokenColor(theme, token), tokenColor(theme, surface), Number(alpha));
}

function apca(foreground: Color, background: Color): number {
  // APCA is polarity-sensitive: colorjs.io takes background FIRST.
  return Math.abs(
    ColorJS.contrast(new ColorJS('srgb', [...background]), new ColorJS('srgb', [...foreground]), 'APCA'),
  );
}

type Metric = 'wcag' | 'apca';

function failedMetrics(kind: PairKind, foreground: Color, background: Color): Metric[] {
  const failed: Metric[] = [];
  if (contrast(foreground, background) < floors[kind].wcag) failed.push('wcag');
  if (apca(foreground, background) < floors[kind].apca) failed.push('apca');
  return failed;
}

function meetsFloors(kind: PairKind, foreground: Color, background: Color): boolean {
  return failedMetrics(kind, foreground, background).length === 0;
}

function contrastFailures(source: string): Record<string, Metric[]> {
  return Object.fromEntries(
    Object.entries(readThemePalettes(source))
      .flatMap(([mode, theme]) =>
        measuredPairs(mode, theme).flatMap(({ kind, foreground, background }) => {
          const metrics = failedMetrics(kind, painted(theme, foreground), painted(theme, background));
          return metrics.length ? [[`${mode}/${kind}/${foreground} on ${background}`, metrics]] : [];
        }),
      )
      .sort(([left], [right]) => String(left).localeCompare(String(right))),
  );
}

test('WCAG and APCA failures match the shrink-only baseline exactly; remove repaired metrics and pairs', () => {
  expect<Record<string, readonly string[]>>(contrastFailures(stylesheet)).toEqual(baseline);
});

test('focus utilities paint the opaque indicator measured by the contract', () => {
  const field = stylesheet.match(/@utility focus-field \{([\s\S]*?)\n\}/)?.[1];
  expect(field).toContain('border-color: var(--focus-indicator);');
  for (const utility of ['focus-control', 'focus-surface']) {
    const source = stylesheet.split(`@utility ${utility} {`)[1]?.split('\n}')[0];
    expect(source).toContain('opacity: 1;');
    expect(source).toContain('outline: 2px solid var(--focus-indicator);');
    expect(source).not.toContain('color-mix');
    expect(source).toContain(`outline-offset: ${utility === 'focus-control' ? 2 : -2}px;`);
  }
});

test('contrast floors reject known WCAG-only passes, invisible marks and alpha focus rings', () => {
  const white = color('#ffffff');
  const black = color('#000000');
  expect(apca(black, white)).toBeCloseTo(106.04, 1);
  expect(apca(white, black)).toBeCloseTo(107.88, 1);
  expect(meetsFloors('body', black, white)).toBe(true);
  expect(contrast(color('#1a1523'), color('#ff7900'))).toBeGreaterThan(4.5);
  expect(meetsFloors('label', color('#1a1523'), color('#ff7900'))).toBe(false);
  expect(meetsFloors('nontext', composite(color('#ff7900'), white, 0.5), white)).toBe(false);
  expect(meetsFloors('nontext', white, white)).toBe(false);
});

test('a baselined APCA gap cannot hide a new WCAG failure', () => {
  const failures = contrastFailures(
    stylesheet.replace('--brand-purple-light: #948ab3;', '--brand-purple-light: #5f5967;'),
  );
  expect(failures['dark/label/brand-purple-light on brand-purple@0.15/card']).toEqual(['wcag', 'apca']);
  expect(failures).not.toEqual(baseline);
});

test('a role that names another token shares its pairs only until it has a value of its own', () => {
  const failures = contrastFailures(
    stylesheet
      .replace('--hover: var(--accent);', '--hover: #5f5967;')
      .replace('--panel: var(--muted);', '--panel: #5f5967;')
      .replace('--control: var(--primary);', '--control: #ffd9b8;'),
  );
  for (const pair of [
    'light/body/accent-foreground on hover',
    'light/label/muted-foreground on panel',
    'light/nontext/control on card',
  ])
    expect(failures[pair], pair).toEqual(['wcag', 'apca']);
  expect(failures).not.toEqual(baseline);
});

test('the text of a ghost button is measured on its hover, faded or not', () => {
  const faded = '--hover-ghost: color-mix(in oklab, var(--hover) 50%, transparent);';
  expect(stylesheet).toContain(faded);
  const opaque = contrastFailures(stylesheet.replace(faded, '--hover-ghost: #d9d6e2;'));
  expect(opaque['dark/body/accent-foreground on hover-ghost']).toEqual(['wcag', 'apca']);
  const mixed = contrastFailures(stylesheet.replace(faded, faded.replace('--hover)', '--hover-foreground)')));
  expect(mixed['dark/body/accent-foreground on accent-foreground@0.5/card']).toEqual(['wcag', 'apca']);
});

test('the calendar now marker is measured against off-day rows', () => {
  const failures = contrastFailures(
    stylesheet.replace('--calendar-now: #dc2626;', '--calendar-now: #fe4848;'),
  );
  expect(failures['light/nontext/calendar-now on calendar-cell-off']).toContain('wcag');
  expect(failures['light/nontext/calendar-now on background']).toBeUndefined();
});

test('numbered series declarations cannot bypass measurement with unsupported CSS colors', () => {
  for (const value of ['rgb(255 255 255)', 'oklch(1 0 0)', 'var(--card)'])
    for (const declaration of [`--chart-1: ${value};`, `--chart-1/* first series */: ${value};`])
      expect(() => parseTheme(declaration)).toThrow('Unsupported chart color chart-1');
  expect(parseTheme('--chart-1/* first series */: #ffffff;')['chart-1']).toBe('#ffffff');
  const failures = contrastFailures(
    stylesheet.replace('--card: #ffffff;', '--card: #ffffff; --chart-1: #ffffff;'),
  );
  expect(failures['light/nontext/chart-1 on card']).toEqual(['wcag', 'apca']);
});

test('shared variants consume the measured semantic states', () => {
  const primary = buttonVariants({ variant: 'default' });
  for (const token of ['bg-primary', 'text-primary-foreground', 'hover:bg-primary/90', 'press-primary'])
    expect(primary.split(' ')).toContain(token);
  const destructive = buttonVariants({ variant: 'destructive' });
  const destructiveBadge = renderToStaticMarkup(createElement(Badge, { variant: 'destructive' }, 'Fehler'));
  for (const token of [
    'bg-destructive',
    'text-destructive-foreground',
    'hover:bg-destructive-hover',
    'active:bg-destructive-active',
  ]) {
    expect(destructive.split(' ')).toContain(
      token === 'active:bg-destructive-active' ? 'press-destructive' : token,
    );
    expect(destructiveBadge).toContain(token);
  }
  for (const token of [
    'text-primary-text',
    'hover:text-primary-text-hover',
    'active:text-primary-text-active',
  ]) {
    expect(buttonVariants({ variant: 'link' }).split(' ')).toContain(
      token === 'active:text-primary-text-active' ? 'press-link' : token,
    );
    expect(renderToStaticMarkup(createElement(Badge, { variant: 'link' }, 'Öffnen'))).toContain(token);
  }
  for (const name of [
    'primary-text',
    'primary-text-hover',
    'primary-text-active',
    'destructive-hover',
    'destructive-active',
  ]) {
    expect(stylesheet).toContain(`--color-${name}: var(--${name});`);
  }
  expect(stylesheet).toContain('--press-bg: color-mix(in oklab, var(--primary) 80%, transparent);');
  expect(stylesheet).toContain('--press-bg: var(--destructive-active);');
  expect(stylesheet).toContain('--press-fg: var(--primary-text-active);');
  expect(destructive).not.toContain('text-white');
  expect(destructive).not.toContain('dark:bg-destructive/');
});

test('known pre-repair primary and destructive pairs fail normal-text contrast', () => {
  const white = color('#ffffff');
  expect(contrast(white, color('#ff7900'))).toBeLessThan(4.5);
  expect(contrast(color('#ff7900'), color('#fefcfa'))).toBeLessThan(4.5);
  expect(contrast(white, composite(color('#dc2626'), white, 0.8))).toBeLessThan(4.5);
  expect(contrast(color('#fef2f2'), color('#dc2626'))).toBeLessThan(4.5);
  expect(contrast(white, composite(color('#f87171'), color('#13121a'), 0.9))).toBeLessThan(4.5);
});

function mayContainBrightPrimaryText(source: string): boolean {
  // Safe text/foreground tokens share this prefix but cannot match the AST rule.
  // Keep a broad right boundary so variants, opacity, JSX entities and escapes
  // still reach the parser. Every TSX file is read afresh on each census.
  return /text-primary(?![\w-])/.test(source);
}

// Orange marks actions, selection and focus, never decoration (AGENTS.md
// virtue 1). An icon in bright `text-primary` and an orange-tinted tile whose
// only content is an icon decorated the onboarding cards, the organization
// card and four settings panels (UI audit of 2026-10-15); a decorative icon
// is `text-muted-foreground` on `bg-muted`. The one bright text is the
// inverse filled-control pair. A tint behind text stays: that is a selected
// option or row. Only the tile's own background counts (also in dark mode):
// a hover or selected tint is an action state.
const ORANGE_TINT = /(?:^|\s)(?:dark:)?bg-primary\/\d+/;

/** `<Icon />`, `show && <Icon />` or `show ? <Icon /> : null`: content that renders only an icon. */
function rendersOnlyIcon(node: ts.Node, icons: ReadonlySet<string>, syntax: ts.SourceFile): boolean {
  if (ts.isParenthesizedExpression(node)) return rendersOnlyIcon(node.expression, icons, syntax);
  if (ts.isJsxSelfClosingElement(node)) return icons.has(node.tagName.getText(syntax));
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken)
    return rendersOnlyIcon(node.right, icons, syntax);
  if (ts.isConditionalExpression(node))
    return [node.whenTrue, node.whenFalse].every(
      (branch) => branch.kind === ts.SyntaxKind.NullKeyword || rendersOnlyIcon(branch, icons, syntax),
    );
  return false;
}

function brightTextViolations(source: string, fileName: string): number[] {
  if (!mayContainBrightPrimaryText(source) && !source.includes('bg-primary/')) return [];
  const syntax = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const icons = new Set<string>();
  for (const statement of syntax.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== 'lucide-react'
    )
      continue;
    const bindings = statement.importClause?.namedBindings;
    if (bindings && ts.isNamedImports(bindings)) {
      for (const specifier of bindings.elements) icons.add(specifier.name.text);
    }
  }
  const violations: number[] = [];
  function visit(node: ts.Node): void {
    if (ts.isJsxAttribute(node) && node.name.getText(syntax) === 'className') {
      const classes: string[] = [];
      function collect(child: ts.Node): void {
        if (ts.isStringLiteralLike(child)) classes.push(child.text);
        ts.forEachChild(child, collect);
      }
      if (node.initializer) collect(node.initializer);
      const bright = classes.filter((value) => /(?:^|[\s:])text-primary(?=$|[\s/])/.test(value));
      const opening = node.parent.parent;
      if (ts.isJsxOpeningElement(opening) || ts.isJsxSelfClosingElement(opening)) {
        const line = syntax.getLineAndCharacterOfPosition(opening.getStart(syntax)).line + 1;
        const content = (child: ts.JsxChild): ts.Node | undefined =>
          ts.isJsxExpression(child) ? child.expression : child;
        const iconOnly =
          ts.isJsxOpeningElement(opening) &&
          ts.isJsxElement(opening.parent) &&
          opening.parent.children.some((child) => {
            const node = content(child);
            return node !== undefined && rendersOnlyIcon(node, icons, syntax);
          }) &&
          opening.parent.children.every((child) => {
            const node = content(child);
            return (
              node === undefined ||
              (ts.isJsxText(node) && node.text.trim() === '') ||
              rendersOnlyIcon(node, icons, syntax)
            );
          });
        const inverse = bright.every((value) => /(?:^|\s)bg-primary-foreground(?:$|\s)/.test(value));
        if (bright.length > 0 && !inverse) violations.push(line);
        else if (iconOnly && classes.some((value) => ORANGE_TINT.test(value))) violations.push(line);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(syntax);
  return violations;
}

test('bright primary text is limited to the inverse filled-control pair, and no orange tile decorates an icon', () => {
  const violations: string[] = [];
  function inspect(directory: string): void {
    for (const entry of readdirSync(join(root, directory), {
      withFileTypes: true,
    })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) inspect(path);
      else if (entry.name.endsWith('.tsx')) {
        const source = readFileSync(join(root, path), 'utf8');
        violations.push(...brightTextViolations(source, path).map((line) => `${path}:${line}`));
      }
    }
  }
  inspect('app');
  inspect('components');
  expect(violations).toEqual([]);
});

test('bright-text census refuses orange icons and icon tiles and keeps the inverse pair and selection tints', () => {
  const source = `import { Search } from 'lucide-react';
    const samples = <>
      <Search className="text-primary" />
      <div className="text-primary"><Search /></div>
      <span className="text-primary">Zu hell</span>
      <span className={active ? 'text-primary' : 'text-muted-foreground'}>Zu hell</span>
      <div className="text-primary"><Search />Suchtext</div>
      <div className="flex size-10 rounded-lg bg-primary/10"><Search className="text-muted-foreground" /></div>
      <span className="bg-primary-foreground text-primary">2</span>
      <span className="text-primary-text">Lesbar</span>
      <li className="bg-primary/10 text-primary-text">Ausgewählt</li>
      <div className="bg-muted"><Search className="text-muted-foreground" /></div>
      <div className="rounded-lg bg-primary/10">{show && <Search className="text-muted-foreground" />}</div>
      <div className="rounded-lg dark:bg-primary/20">{show ? <Search /> : null}</div>
      <div className="rounded-lg hover:bg-primary/10"><Search className="text-muted-foreground" /></div>
    </>`;
  expect(brightTextViolations(source, 'fixture.tsx')).toEqual([3, 4, 5, 6, 7, 8, 13, 14]);
});

test('bright-text prefilter skips semantic suffixes without losing variants, opacity or escapes', () => {
  for (const className of ['text-primary-text', 'hover:text-primary-text-hover', 'text-primary-foreground']) {
    const source = `<span className="${className}">Lesbar</span>`;
    expect(mayContainBrightPrimaryText(source)).toBe(false);
    expect(brightTextViolations(source, 'fixture.tsx')).toEqual([]);
  }
  for (const className of [
    'text-primary',
    'hover:text-primary',
    'text-primary/80',
    'sm:hover:text-primary/90',
  ]) {
    const source = `<span className="${className}">Zu hell</span>`;
    expect(mayContainBrightPrimaryText(source)).toBe(true);
    expect(brightTextViolations(source, 'fixture.tsx')).toHaveLength(1);
  }
  expect(mayContainBrightPrimaryText('<span className="text-primary&#32;font-medium">Text</span>')).toBe(
    true,
  );
  const escapedWhitespace = String.raw`<span className={'text-primary\u0020font-medium'}>Zu hell</span>`;
  expect(mayContainBrightPrimaryText(escapedWhitespace)).toBe(true);
  expect(brightTextViolations(escapedWhitespace, 'fixture.tsx')).toHaveLength(1);
});
