// Rule test: theme tokens agree across platforms and cannot change the web app's layout.
// check:changed scans **/*.css
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Color from 'colorjs.io';
import { AtRule, Container, list, parse, Rule, type Declaration } from 'postcss';

// Tier 2: a colour role and a corner are the same in the phone app and the web app, in both themes.
// The phone app reads packages/design-tokens/tokens.css, the web app app/globals.css. A role is
// found by the name its class carries (`bg-card` is `--color-card`), wherever its line is.

const root = join(import.meta.dir, '..', '..');
const PACKAGE = 'packages/design-tokens/tokens.css';
const WEB = 'app/globals.css';
const packageCss = readFileSync(join(root, PACKAGE), 'utf8');
const webCss = readFileSync(join(root, WEB), 'utf8');

type Theme = 'light' | 'dark';
type Tokens = ReadonlyMap<string, string>;
const ROLE = /^--(?:color|radius)-[\w-]+$/;

/** The theme a declaration sets, `shared` for both, or undefined where it holds for a part of the page only. */
function scopeOf(declaration: Declaration): Theme | 'shared' | undefined {
  let scope: Theme | 'shared' = 'shared';
  for (let parent: unknown = declaration.parent; parent instanceof Container; parent = parent.parent) {
    if (parent instanceof Rule && parent.selector !== ':root') return undefined;
    if (!(parent instanceof AtRule)) continue;
    const condition = `${parent.name} ${parent.params}`;
    if (condition === 'variant light') scope = 'light';
    else if (/^(?:variant dark|media \(prefers-color-scheme: dark\))$/.test(condition)) scope = 'dark';
    else if (!/^(?:theme|layer)\b/.test(condition)) return undefined;
  }
  return scope;
}

/** Every custom property of a stylesheet as one theme sets it: the last value that applies to the theme. */
function tokensOf(css: string, theme: Theme): Tokens {
  const tokens = new Map<string, string>();
  parse(css).walkDecls(/^--/, (declaration) => {
    const scope = scopeOf(declaration);
    if (scope === 'shared' || scope === theme) tokens.set(declaration.prop, declaration.value.trim());
  });
  return tokens;
}

/** The value at the end of the names a role goes through. */
function resolved(tokens: Tokens, name: string): string {
  const value = tokens.get(name);
  const next = /^var\((--[\w-]+)\)$/.exec(value ?? '')?.[1];
  return next === undefined ? (value ?? 'nothing').toLowerCase() : resolved(tokens, next);
}

function isShadow(value: string): boolean {
  return list.comma(value).every((part) => {
    const colour = /^(?:inset\s+)?(?:(?:0|-?[\d.]+px)\s+){2,4}(.+)$/.exec(part)?.[1];
    return colour && Color.try(colour);
  });
}

/** Every stylesheet of the web app: those in its folders, and those they import from anywhere else. */
function webStylesheets(): string[] {
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !/^(?:\.|(?:node_modules|apps|packages)$)/.test(entry.name))
    .map(({ name }) => name);
  const files = new Set(
    [...new Bun.Glob(`{${folders.join(',')}}/**/*.css`).scanSync({ cwd: root })].map((file) =>
      join(root, file),
    ),
  );
  for (const file of files) {
    parse(readFileSync(file, 'utf8')).walkAtRules('import', ({ params }) => {
      const target = /^(?:url\(\s*)?['"]?(\.[^'")\s]+)/.exec(params)?.[1];
      if (target) files.add(join(dirname(file), target));
    });
  }
  return [...files];
}

// The skeleton sweep measures one theme. Follow aliases across stylesheets so even a
// colour token that invalidates a layout declaration in just one theme fails here.
test('a colour scheme can change only colour and shadow tokens outside layout calculations', () => {
  const css = webStylesheets()
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n');
  const sheet = parse(css);
  const tokens = tokensOf(css, 'dark');
  const themed = new Set<string>();
  const offenders = new Set<string>();
  sheet.walkAtRules((rule) => {
    if (!/prefers-color-scheme/i.test(rule.params) && !(rule.name === 'variant' && rule.params === 'dark'))
      return;
    // A conditional import and a named variant hold no declaration here, so nothing could judge them.
    if (!rule.nodes) offenders.add(rule.toString());
    rule.walkAtRules((nested) => {
      if (!nested.nodes) offenders.add(nested.toString());
    });
    rule.walkDecls((decl) => {
      const { prop, value } = decl;
      themed.add(prop);
      const alias = /^var\((--[\w-]+)\)$/.exec(value)?.[1];
      const paint = alias ? resolved(tokens, alias) : value;
      if (!prop.startsWith('--') || !(Color.try(paint) || (prop.startsWith('--shadow-') && isShadow(paint))))
        offenders.add(decl.toString());
    });
  });
  const dimensions =
    /^--(?:spacing|size|width|height|radius|font|text|leading|tracking|breakpoint|container)(?:-|$)/;
  const paintOnly =
    /^(?:.*-color|color|background|background-image|outline|box-shadow|text-shadow|fill|stroke)$/;
  let previous: number;
  do {
    previous = themed.size;
    sheet.walkDecls(({ prop, value }) => {
      if (![...value.matchAll(/var\(\s*(--[\w-]+)/g)].some(([, name]) => name && themed.has(name))) return;
      if (prop.startsWith('--')) themed.add(prop);
      if (/calc\(/i.test(value) || (!prop.startsWith('--') && !paintOnly.test(prop)))
        offenders.add(`${prop}: ${value}`);
    });
  } while (themed.size !== previous);
  expect([...offenders, ...[...themed].filter((name) => dimensions.test(name))]).toEqual([]);
});

/** One sentence for each role of the package that the web app does not paint the same way. */
function differences(phone: string, web: string): string[] {
  const names = new Set([...tokensOf(phone, 'light').keys(), ...tokensOf(phone, 'dark').keys()]);
  return (['light', 'dark'] as const).flatMap((theme) => {
    const [phoneTokens, webTokens] = [tokensOf(phone, theme), tokensOf(web, theme)];
    return [...names].flatMap((name) => {
      if (!ROLE.test(name)) return [];
      const [ours, theirs] = [resolved(phoneTokens, name), resolved(webTokens, name)];
      return ours === theirs
        ? []
        : [`${name} (${theme}): ${WEB} has ${theirs}, the phone app ${ours}. Change ${PACKAGE}.`];
    });
  });
}

test('every colour role and corner of the phone app has the value of the web app, in light and dark', () => {
  expect([...tokensOf(packageCss, 'dark').keys()].filter((name) => ROLE.test(name))).toContain('--radius-lg');
  expect(differences(packageCss, webCss)).toEqual([]);
});

// Two stylesheets as the real ones are built, so a planted breach needs no value of theirs.
const phoneSample = `@layer theme { :root {
    @variant light { --color-page: #ffffff; --color-panel: #eeeeee; }
    @variant dark { --color-page: #000000; --color-panel: #111111; }
  } }
  @theme static { --color-card: var(--color-page); --radius-*: initial; --radius-md: 8px; }`;
const webSample = `:root { --page: #FFFFFF; --panel: #eeeeee; --card: var(--page); }
  @theme { --radius-*: initial; --radius-md: 8px; }
  @theme inline {
    --color-page: var(--page); --color-panel: var(--panel); --color-card: var(--card);
  }
  @media (prefers-color-scheme: dark) { :root { --page: #000000; --panel: #111111; } }`;

/** A stylesheet with one text changed, which must be in it. */
function planted(css: string, before: string, after: string): string {
  expect(css).toContain(before);
  return css.replace(before, after);
}

test('a difference names the role, both values and the file to change', () => {
  expect(differences(phoneSample, webSample)).toEqual([]);
  expect(differences(phoneSample, planted(webSample, '--panel: #111111', '--panel: #222222'))).toEqual([
    '--color-panel (dark): app/globals.css has #222222, the phone app #111111. Change packages/design-tokens/tokens.css.',
  ]);
  expect(differences(phoneSample, planted(webSample, '--radius-md: 8px', '--radius-md: 10px'))).toEqual([
    '--radius-md (light): app/globals.css has 10px, the phone app 8px. Change packages/design-tokens/tokens.css.',
    '--radius-md (dark): app/globals.css has 10px, the phone app 8px. Change packages/design-tokens/tokens.css.',
  ]);
  // A role that gets a value of its own on the web no longer follows the role it shared.
  expect(differences(phoneSample, planted(webSample, '--card: var(--page)', '--card: #fafafa'))).toEqual([
    '--color-card (light): app/globals.css has #fafafa, the phone app #ffffff. Change packages/design-tokens/tokens.css.',
    '--color-card (dark): app/globals.css has #fafafa, the phone app #000000. Change packages/design-tokens/tokens.css.',
  ]);
});

test('a later value for both themes wins over the value of one theme', () => {
  expect(differences(phoneSample, `${webSample} :root { --panel: #333333; }`)).toEqual([
    '--color-panel (light): app/globals.css has #333333, the phone app #eeeeee. Change packages/design-tokens/tokens.css.',
    '--color-panel (dark): app/globals.css has #333333, the phone app #111111. Change packages/design-tokens/tokens.css.',
  ]);
});

test('a role the web app lost and a role one theme of the package lacks both fail', () => {
  expect(differences(phoneSample, planted(webSample, '--color-panel: var(--panel);', ''))).toEqual([
    '--color-panel (light): app/globals.css has nothing, the phone app #eeeeee. Change packages/design-tokens/tokens.css.',
    '--color-panel (dark): app/globals.css has nothing, the phone app #111111. Change packages/design-tokens/tokens.css.',
  ]);
  expect(differences(planted(phoneSample, '--color-panel: #eeeeee;', ''), webSample)).toEqual([
    '--color-panel (light): app/globals.css has #eeeeee, the phone app nothing. Change packages/design-tokens/tokens.css.',
  ]);
  expect(differences(planted(phoneSample, '--color-panel: #111111;', ''), webSample)).toEqual([
    '--color-panel (dark): app/globals.css has #111111, the phone app nothing. Change packages/design-tokens/tokens.css.',
  ]);
});

test('a new role, a new corner and a role recoloured in one part of the page fail nothing', () => {
  const web = `@theme { --radius-2xs: 5px; --text-sm: 1rem; }
    ${webCss}
    @theme inline { --color-new: var(--new); }
    :root { --new: #123456; }
    .narrow { --panel: #000000; }
    @media (min-width: 40rem) { :root { --radius-md: 9px; } }`;
  expect(differences(packageCss, web)).toEqual([]);
});
